import {
  buildAccountExportFromGateways,
  resolveAccountExportAccountType,
} from "./account-export-orchestrator.mjs";
import {
  getPostgresAccountExportReadSpec,
  projectPostgresAccountExportRows,
} from "./account-export-postgres-source-map.mjs";

// The retired R42 staging project is retained for reproducible historical tests.
 // Current Acceptance is the active synthetic-only project. Production is never
 // included in this allowlist, and the preview still requires an explicit flag.
const ALLOWED_STAGING_PROJECT_REFS = new Set([
  "ndbqwonnbxhrcgzhnulb",
  "vtxgzbpywzfsxuqrbcfn",
]);
const MAX_BODY_LENGTH = 480000;
const MAX_DEVICE_WORKSPACE_LENGTH = 430000;
const MAX_DEVICE_PREFERENCES_LENGTH = 24000;
const MAX_DEVICE_SESSION_HISTORY_LENGTH = 220000;
const MAX_DEVICE_SESSION_HISTORY_MESSAGES = 14;
const MAX_SUBMISSION_SCOPE = 5000;
const DEVICE_PREFERENCE_KEYS = new Set([
  "lang", "theme", "tsize", "sbMin", "uiDefaultsVersion", "sound",
  "notificationsEnabled", "notificationSound", "tsMig", "guestSaved",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value) {
  return utf8Encoder.encode(value).byteLength;
}

async function readUtf8BodyWithinLimit(request, maximumBytes) {
  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        try {
          await reader.cancel();
        } catch {
          // The request is already being rejected; cancellation is best-effort.
        }
        throw new Error("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore cleanup errors after the request has already failed.
    }
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin === "https://einsteinminds.com"
    || origin === "https://www.einsteinminds.com"
    || origin === "http://localhost:8888"
    || origin === "http://127.0.0.1:8888") return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:"
      && !parsed.port
      && parsed.hostname.endsWith(".hostingersite.com");
  } catch {
    return false;
  }
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin && isAllowedOrigin(origin)
      ? origin
      : "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}

function reply(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders(origin),
  });
}

function getPublicKey(env) {
  const direct = env("SUPABASE_ANON_KEY");
  if (typeof direct === "string" && direct) return direct;
  try {
    const keys = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : "";
  } catch {
    return "";
  }
}

function getProjectRef(url) {
  try {
    const parsed = new URL(url);
    const match = parsed.hostname.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function isLocalSupabase(url) {
  try {
    const parsed = new URL(url);
    // Supabase CLI routes local Edge Functions to its internal Kong gateway.
    // This hostname is confined to the disposable local Docker network.
    return ["localhost", "127.0.0.1", "host.docker.internal", "kong"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function validateSessionHistory(value) {
  if (!Array.isArray(value) || value.length > MAX_DEVICE_SESSION_HISTORY_MESSAGES) {
    throw new Error("invalid_session_history");
  }
  const result = [];
  for (const message of value) {
    if (!isRecord(message)) throw new Error("invalid_session_history");
    const role = message.role;
    if (role !== "user" && role !== "assistant") throw new Error("invalid_session_history");
    const allowedKeys = role === "assistant"
      ? new Set(["role", "content", "resources", "resourceSearchUsed", "resourceSearchStatus", "model"])
      : new Set(["role", "content"]);
    if (Object.keys(message).some(key => !allowedKeys.has(key))) {
      throw new Error("unsupported_session_history_fields");
    }
    if (typeof message.content !== "string" || message.content.length < 1 || message.content.length > 12000) {
      throw new Error("invalid_session_history");
    }
    const clean = { role, content: message.content };
    if (role === "assistant") {
      if (message.resources !== undefined) {
        if (!Array.isArray(message.resources) || message.resources.length > 8) {
          throw new Error("invalid_session_history_resources");
        }
        clean.resources = message.resources.map(resource => {
          if (!isRecord(resource)) throw new Error("invalid_session_history_resources");
          const allowedResourceKeys = new Set(["title", "url", "description", "match_note"]);
          if (Object.keys(resource).some(key => !allowedResourceKeys.has(key))) {
            throw new Error("unsupported_session_history_resource_fields");
          }
          if (typeof resource.title !== "string" || resource.title.length < 1 || resource.title.length > 240
            || typeof resource.url !== "string" || resource.url.length > 2048) {
            throw new Error("invalid_session_history_resources");
          }
          let parsedUrl;
          try { parsedUrl = new URL(resource.url); } catch { throw new Error("invalid_session_history_resources"); }
          if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
            throw new Error("invalid_session_history_resources");
          }
          const item = { title: resource.title, url: parsedUrl.href };
          if (resource.description !== undefined) {
            if (typeof resource.description !== "string" || resource.description.length > 700) {
              throw new Error("invalid_session_history_resources");
            }
            item.description = resource.description;
          }
          if (resource.match_note !== undefined) {
            if (typeof resource.match_note !== "string" || resource.match_note.length > 400) {
              throw new Error("invalid_session_history_resources");
            }
            item.match_note = resource.match_note;
          }
          return item;
        });
      }
      if (message.resourceSearchUsed !== undefined) {
        if (typeof message.resourceSearchUsed !== "boolean") throw new Error("invalid_session_history");
        clean.resourceSearchUsed = message.resourceSearchUsed;
      }
      if (message.resourceSearchStatus !== undefined) {
        if (typeof message.resourceSearchStatus !== "string" || message.resourceSearchStatus.length > 40) {
          throw new Error("invalid_session_history");
        }
        clean.resourceSearchStatus = message.resourceSearchStatus;
      }
      if (message.model !== undefined) {
        if (typeof message.model !== "string" || message.model.length > 80) {
          throw new Error("invalid_session_history");
        }
        clean.model = message.model;
      }
    }
    result.push(clean);
  }
  if (utf8ByteLength(JSON.stringify(result)) > MAX_DEVICE_SESSION_HISTORY_LENGTH) {
    throw new Error("session_history_too_large");
  }
  return result;
}

function validateDeviceSnapshotBody(body) {
  if (!isRecord(body)) throw new Error("invalid_request_body");
  const bodyKeys = Object.keys(body);
  if (bodyKeys.length === 0) return null;
  if (bodyKeys.length !== 1 || bodyKeys[0] !== "deviceSnapshot" || !isRecord(body.deviceSnapshot)) {
    throw new Error("unsupported_request_fields");
  }

  const snapshot = body.deviceSnapshot;
  const allowedSnapshotKeys = new Set(["workspaceState", "preferences", "revision", "sessionHistory", "classicWorkspace"]);
  if (Object.keys(snapshot).some(key => !allowedSnapshotKeys.has(key))) {
    throw new Error("unsupported_device_snapshot_fields");
  }
  if (!isRecord(snapshot.workspaceState) || !isRecord(snapshot.preferences)) {
    throw new Error("invalid_device_snapshot");
  }

  let workspaceText, preferencesText;
  try {
    workspaceText = JSON.stringify(snapshot.workspaceState);
    preferencesText = JSON.stringify(snapshot.preferences);
  } catch {
    throw new Error("invalid_device_snapshot");
  }
  if (utf8ByteLength(workspaceText) > MAX_DEVICE_WORKSPACE_LENGTH
    || utf8ByteLength(preferencesText) > MAX_DEVICE_PREFERENCES_LENGTH) {
    throw new Error("device_snapshot_too_large");
  }
  if (Object.keys(snapshot.preferences).some(key => !DEVICE_PREFERENCE_KEYS.has(key))) {
    throw new Error("unsupported_device_preference");
  }
  for (const key of ["lang", "theme", "tsize"]) {
    if (snapshot.preferences[key] !== undefined
      && (typeof snapshot.preferences[key] !== "string" || snapshot.preferences[key].length > 24)) {
      throw new Error("invalid_device_preference");
    }
  }
  for (const key of ["sbMin", "sound", "notificationsEnabled", "notificationSound", "tsMig"]) {
    if (snapshot.preferences[key] !== undefined && typeof snapshot.preferences[key] !== "boolean") {
      throw new Error("invalid_device_preference");
    }
  }
  if (snapshot.preferences.uiDefaultsVersion !== undefined
    && (!Number.isFinite(snapshot.preferences.uiDefaultsVersion) || snapshot.preferences.uiDefaultsVersion < 0)) {
    throw new Error("invalid_device_preference");
  }
  if (snapshot.preferences.guestSaved !== undefined
    && (!Array.isArray(snapshot.preferences.guestSaved) || snapshot.preferences.guestSaved.length > 500)) {
    throw new Error("invalid_guest_saved_state");
  }
  if (snapshot.revision !== undefined
    && (typeof snapshot.revision !== "string" || snapshot.revision.length > 128)) {
    throw new Error("invalid_device_revision");
  }
  const sessionHistory = Object.hasOwn(snapshot, "sessionHistory")
    ? validateSessionHistory(snapshot.sessionHistory)
    : null;
  if (snapshot.classicWorkspace !== undefined && typeof snapshot.classicWorkspace !== "boolean") {
    throw new Error("invalid_classic_workspace_marker");
  }
  if (sessionHistory !== null && snapshot.classicWorkspace !== true) {
    throw new Error("classic_session_history_requires_classic_workspace_marker");
  }

  // Clone and remove duplicated identity/control fields. The account owner is
  // attached later from Auth.getUser(), never accepted from request input.
  const workspaceState = JSON.parse(workspaceText);
  workspaceState.accounts = {};
  if (isRecord(workspaceState.user)) {
    delete workspaceState.user.email;
    delete workspaceState.user.userId;
    delete workspaceState.user.isAdmin;
  }
  if (isRecord(workspaceState.provider)) delete workspaceState.provider.key;

  return {
    workspaceState,
    preferences: JSON.parse(preferencesText),
    revision: snapshot.revision || null,
    ...(sessionHistory ? { sessionHistory } : {}),
    ...(snapshot.classicWorkspace === true ? { classicWorkspace: true } : {}),
  };
}

function createPostgresSourceGateway(adminClient) {
  let snapshotPromise = null;
  let snapshotOwner = null;
  let snapshotMetadata = null;

  async function getSnapshot(ownerSubject) {
    if (snapshotOwner !== null && snapshotOwner !== ownerSubject) {
      throw new Error("snapshot_owner_mismatch");
    }
    if (!snapshotPromise) {
      snapshotOwner = ownerSubject;
      snapshotPromise = (async () => {
        const { data, error } = await adminClient.rpc("account_export_snapshot_v2", {
          p_user_id: ownerSubject,
        });
        if (error || !isRecord(data) || !isRecord(data.snapshot) || !isRecord(data.sources)) {
          throw new Error("snapshot_query_failed");
        }
        if (data.snapshot.owner_subject !== ownerSubject
          || data.snapshot.consistency !== "postgres_stable_function_statement_snapshot"
          || typeof data.snapshot.captured_at !== "string"
          || !Number.isFinite(Date.parse(data.snapshot.captured_at))) {
          throw new Error("invalid_snapshot_receipt");
        }
        snapshotMetadata = {
          ownerSubject,
          capturedAt: data.snapshot.captured_at,
          consistency: data.snapshot.consistency,
        };
        return data.sources;
      })();
    }
    return snapshotPromise;
  }

  return {
    getSnapshotMetadata() {
      return snapshotMetadata ? { ...snapshotMetadata } : null;
    },

    async readPage(query) {
      const spec = getPostgresAccountExportReadSpec(query.sourceId, query.collection);
      if (query.pageSize !== 250) throw new Error("invalid_page_size");
      if (typeof query.ownerSubject !== "string" || !query.ownerSubject.trim()) {
        throw new Error("invalid_owner_subject");
      }
      if (spec.filterMode === "owner_eq" && query.ownerField !== spec.ownerField) {
        throw new Error("owner_field_mismatch");
      }
      if (spec.filterMode === "submission_id_in") {
        if (query.ownerField !== null) throw new Error("child_owner_field_must_be_null");
        const ids = query.relatedSubmissionIds;
        if (!Array.isArray(ids) || ids.length === 0
          || ids.length > MAX_SUBMISSION_SCOPE
          || new Set(ids).size !== ids.length
          || ids.some(id => typeof id !== "string" || !id.trim())) {
          throw new Error("submission_scope_invalid");
        }
      }

      let offset = 0;
      if (query.cursor !== null) {
        if (typeof query.cursor !== "string" || !/^(0|[1-9][0-9]*)$/.test(query.cursor)) {
          throw new Error("invalid_cursor");
        }
        offset = Number(query.cursor);
      }
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) {
        throw new Error("invalid_cursor");
      }

      const snapshot = await getSnapshot(query.ownerSubject);
      const source = snapshot[query.sourceId];
      if (!isRecord(source)) throw new Error("snapshot_source_missing");
      const rows = source[query.collection] ?? source.records;
      if (!Array.isArray(rows)) throw new Error("snapshot_collection_missing");
      if (rows.length > 5000) throw new Error("snapshot_collection_limit_exceeded");

      const pageRows = rows.slice(offset, offset + query.pageSize);
      const records = projectPostgresAccountExportRows({
        sourceId: query.sourceId,
        collection: query.collection,
        rows: pageRows,
        ownerSubject: query.ownerSubject,
        relatedSubmissionIds: query.relatedSubmissionIds,
      });

      return {
        records,
        nextCursor: offset + pageRows.length < rows.length
          ? String(offset + pageRows.length)
          : null,
      };
    },
  };
}

export function createAccountExportPreviewHandler(dependencies = {}) {
  const env = typeof dependencies.env === "function"
    ? dependencies.env
    : () => undefined;
  const createAuthClient = dependencies.createAuthClient;
  const createAdminClient = dependencies.createAdminClient;
  const now = typeof dependencies.now === "function" ? dependencies.now : () => new Date();
  const randomUUID = typeof dependencies.randomUUID === "function"
    ? dependencies.randomUUID
    : () => crypto.randomUUID();

  return async function handleAccountExportPreview(req) {
    const origin = req.headers.get("Origin");
    if (!isAllowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
    if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405, origin);

    // Explicit opt-in and project allowlist protect against accidental deployment.
    if (env("ACCOUNT_EXPORT_PREVIEW_ENABLED") !== "true") {
      return reply({ error: "Not found." }, 404, origin);
    }

    const url = env("SUPABASE_URL") || "";
    const projectRef = getProjectRef(url);
    if (!isLocalSupabase(url) && !ALLOWED_STAGING_PROJECT_REFS.has(projectRef)) {
      return reply({ error: "Not found." }, 404, origin);
    }

    const publicKey = getPublicKey(env);
    const serviceRoleKey = env("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !publicKey || !serviceRoleKey
      || typeof createAuthClient !== "function"
      || typeof createAdminClient !== "function") {
      return reply({ error: "Preview service is not configured." }, 503, origin);
    }

    const authorization = req.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(\S+)$/i);
    if (!tokenMatch || tokenMatch[1].length > 8192) {
      return reply({ error: "A valid sign-in is required." }, 401, origin);
    }

    let raw;
    try {
      raw = await readUtf8BodyWithinLimit(req, MAX_BODY_LENGTH);
    } catch (error) {
      if (error?.message === "request_too_large") {
        return reply({ error: "Request too large." }, 413, origin);
      }
      return reply({ error: "Invalid request." }, 400, origin);
    }

    let verifiedUser;
    try {
      const authClient = createAuthClient(url, publicKey);
      const { data, error } = await authClient.auth.getUser(tokenMatch[1]);
      if (error || !isRecord(data?.user) || typeof data.user.id !== "string" || !data.user.id) {
        return reply({ error: "Sign-in could not be verified." }, 401, origin);
      }
      verifiedUser = data.user;
    } catch {
      return reply({ error: "Sign-in could not be verified." }, 401, origin);
    }

    let body = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        return reply({ error: "Invalid request." }, 400, origin);
      }
    }
    let deviceSnapshot;
    try {
      deviceSnapshot = validateDeviceSnapshotBody(body);
    } catch (error) {
      return reply({
        error: "The preview accepts only an optional current-device workspace/preferences snapshot; account identity and source selectors are server-derived.",
        code: error?.message || "invalid_device_snapshot",
      }, 400, origin);
    }

    const accountType = resolveAccountExportAccountType(verifiedUser);

    try {
      // The service-role client is created only after Auth and server-controlled
      // account-type verification. All source queries still require explicit
      // owner or parent-submission filters.
      const adminClient = createAdminClient(url, serviceRoleKey);
      const generatedAt = now().toISOString();
      const sourceGateway = createPostgresSourceGateway(adminClient);
      const parentManagedAccount = accountType === "parent_managed_learner";
      const deviceGateway = deviceSnapshot ? {
        async readCurrentDeviceState({ ownerSubject }) {
          return {
            ownerSubject,
            kind: parentManagedAccount ? "parent_managed" : "standard",
            ...(parentManagedAccount
              ? { parentLocalState: deviceSnapshot.workspaceState }
              : { currentWorkspaceState: deviceSnapshot.workspaceState }),
            ordinaryPreferences: deviceSnapshot.preferences,
            ...(Array.isArray(deviceSnapshot.sessionHistory) ? { sessionHistory: deviceSnapshot.sessionHistory } : {}),
            ...(deviceSnapshot.classicWorkspace === true ? { classicWorkspace: true } : {}),
            revision: deviceSnapshot.revision,
          };
        },
      } : undefined;
      const result = await buildAccountExportFromGateways({
        authGateway: {
          async getVerifiedUser() {
            return verifiedUser;
          },
        },
        sourceGateway,
        ...(deviceGateway ? { deviceGateway } : {}),
        request: {
          exportRequestId: randomUUID(),
          generatedAt,
        },
      });

      const snapshotMetadata = sourceGateway.getSnapshotMetadata();
      if (!snapshotMetadata || snapshotMetadata.ownerSubject !== verifiedUser.id) {
        throw new Error("database_snapshot_receipt_missing");
      }

      // Server sources share one PostgreSQL STABLE-function statement snapshot.
      // Device data is self-supplied by this authenticated browser, not
      // cryptographically attested and never trusted as account identity.
      const deviceDisclosure = deviceSnapshot
        ? "A current-device workspace/preferences snapshot was supplied under the verified Auth session, but its provenance is not cryptographically attested and user-authored content is not independently verified. Cloud and device versions are preserved separately without last-write-wins."
        : "Current-device state and unsaved in-memory changes were not supplied. The server snapshot alone is not a complete account archive.";
      result.archive.manifest.status = "incomplete";
      result.archive.manifest.disclosures = [
        ...new Set([...(result.archive.manifest.disclosures || []), deviceDisclosure]),
      ];
      result.executionReceipt.snapshotConsistency = snapshotMetadata.consistency;
      result.executionReceipt.snapshotCapturedAt = snapshotMetadata.capturedAt;
      result.executionReceipt.deviceSnapshotHandoff = deviceSnapshot
        ? "client_supplied_under_verified_auth_session"
        : "not_supplied";
      result.executionReceipt.deviceSnapshotAttestation = "not_cryptographically_attested";
      result.executionReceipt.sessionHistoryHandoff = Array.isArray(deviceSnapshot?.sessionHistory)
        ? "client_supplied_under_verified_auth_session"
        : "not_supplied";

      return reply({
        preview: true,
        deployable: false,
        archive: result.archive,
        executionReceipt: result.executionReceipt,
        notice: deviceSnapshot
          ? "Preview only. Server-side sources share one database statement snapshot and a current-device snapshot was supplied by the authenticated browser. Local workspace and session history are not independently attested, so the archive remains incomplete. No data was written or deleted."
          : "Preview only. Server-side sources share one database statement snapshot, but current-device and unsaved in-memory state were not supplied. The archive remains incomplete. No data was written or deleted.",
      }, 200, origin);
    } catch {
      return reply({ error: "The preview could not be generated." }, 500, origin);
    }
  };
}
