import { buildAccountExportFromGateways } from "./account-export-orchestrator.mjs";
import {
  getPostgresAccountExportReadSpec,
  projectPostgresAccountExportRows,
} from "./account-export-postgres-source-map.mjs";

const STAGING_PROJECT_REF = "ndbqwonnbxhrcgzhnulb";
const MAX_BODY_LENGTH = 2048;
const MAX_SUBMISSION_SCOPE = 5000;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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
    return ["localhost", "127.0.0.1", "host.docker.internal"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function createPostgresSourceGateway(adminClient) {
  return {
    async readPage(query) {
      const spec = getPostgresAccountExportReadSpec(query.sourceId, query.collection);
      if (query.pageSize !== 250) throw new Error("invalid_page_size");

      if (typeof query.ownerSubject !== "string" || !query.ownerSubject.trim()) {
        throw new Error("invalid_owner_subject");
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

      if (spec.schema === "private") {
        if (spec.sourceId !== "ask_usage"
          || spec.collection !== "records"
          || spec.table !== "ask_usage_daily"
          || spec.accessMode !== "service_only_rpc"
          || spec.rpcName !== "account_export_ask_usage_page_v1"
          || query.ownerField !== spec.ownerField) {
          throw new Error("unsupported_private_source");
        }
        const { data, error } = await adminClient.rpc(spec.rpcName, {
          p_user_id: query.ownerSubject,
          p_offset: offset,
          p_limit: query.pageSize,
        });
        if (error || !Array.isArray(data)) throw new Error("source_query_failed");
        const records = projectPostgresAccountExportRows({
          sourceId: query.sourceId,
          collection: query.collection,
          rows: data,
          ownerSubject: query.ownerSubject,
        });
        return {
          records,
          nextCursor: data.length === query.pageSize
            ? String(offset + data.length)
            : null,
        };
      }

      if (spec.schema !== "public") throw new Error("unsupported_source_schema");

      let builder = adminClient
        .from(spec.table)
        .select(spec.selectColumns.join(","));

      if (spec.filterMode === "owner_eq") {
        if (query.ownerField !== spec.ownerField) throw new Error("owner_field_mismatch");
        builder = builder.eq(spec.ownerColumn, query.ownerSubject);
      } else if (spec.filterMode === "submission_id_in") {
        if (query.ownerField !== null) throw new Error("child_owner_field_must_be_null");
        const ids = query.relatedSubmissionIds;
        if (!Array.isArray(ids) || ids.length === 0) {
          throw new Error("submission_scope_required");
        }
        if (ids.length > MAX_SUBMISSION_SCOPE
          || new Set(ids).size !== ids.length
          || ids.some(id => typeof id !== "string" || !id.trim())) {
          throw new Error("submission_scope_invalid");
        }
        builder = builder.in(spec.relatedSubmissionColumn, ids);
      } else {
        throw new Error("unsupported_source_filter");
      }

      for (const column of spec.orderBy) {
        builder = builder.order(column, { ascending: true });
      }
      builder = builder.range(offset, offset + query.pageSize - 1);

      const { data, error } = await builder;
      if (error || !Array.isArray(data)) throw new Error("source_query_failed");

      const records = projectPostgresAccountExportRows({
        sourceId: query.sourceId,
        collection: query.collection,
        rows: data,
        ownerSubject: query.ownerSubject,
        relatedSubmissionIds: query.relatedSubmissionIds,
      });

      return {
        records,
        nextCursor: data.length === query.pageSize
          ? String(offset + data.length)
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
    if (!isLocalSupabase(url) && projectRef !== STAGING_PROJECT_REF) {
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
      raw = await req.text();
    } catch {
      return reply({ error: "Invalid request." }, 400, origin);
    }
    if (raw.length > MAX_BODY_LENGTH) return reply({ error: "Request too large." }, 413, origin);

    let body = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        return reply({ error: "Invalid request." }, 400, origin);
      }
    }
    if (!isRecord(body) || Object.keys(body).length !== 0) {
      return reply({ error: "The preview accepts no client-supplied account identity or source selectors." }, 400, origin);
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

    const accountType = isRecord(verifiedUser.app_metadata) ? verifiedUser.app_metadata.account_type : null;
    if (accountType !== "standard" && accountType !== "parent_managed_learner") {
      return reply({ error: "This account type is not eligible for preview export." }, 422, origin);
    }

    try {
      // The service-role client is created only after Auth and server-controlled
      // account-type verification. All source queries still require explicit
      // owner or parent-submission filters.
      const adminClient = createAdminClient(url, serviceRoleKey);
      const generatedAt = now().toISOString();
      const result = await buildAccountExportFromGateways({
        authGateway: {
          async getVerifiedUser() {
            return verifiedUser;
          },
        },
        sourceGateway: createPostgresSourceGateway(adminClient),
        request: {
          exportRequestId: randomUUID(),
          generatedAt,
        },
      });

      // Independent PostgREST/RPC page calls do not share one database snapshot.
      // Never issue a complete archive receipt until snapshot consistency and
      // current-device reconciliation are implemented and verified.
      const snapshotConsistency = "not_established_independent_database_reads";
      const snapshotDisclosure = "Snapshot consistency is not established: sources are read in independent database requests. This preview is therefore always incomplete.";
      result.archive.manifest.status = "incomplete";
      result.archive.manifest.disclosures = [
        ...new Set([...(result.archive.manifest.disclosures || []), snapshotDisclosure]),
      ];
      result.executionReceipt.snapshotConsistency = snapshotConsistency;

      return reply({
        preview: true,
        deployable: false,
        archive: result.archive,
        executionReceipt: result.executionReceipt,
        notice: "Preview only. The archive is always marked incomplete because independent reads do not establish one point-in-time snapshot. Parent-managed current-device state is not supplied. No data was written or deleted.",
      }, 200, origin);
    } catch {
      return reply({ error: "The preview could not be generated." }, 500, origin);
    }
  };
}
