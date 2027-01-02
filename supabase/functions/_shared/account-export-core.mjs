import {
  ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
  inspectAccountExportWorkspaceV1,
} from "./account-export-workspace-schema-v1.mjs";
import {
  ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,
  ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1,
  ACCOUNT_EXPORT_SOURCE_IDS as LIFECYCLE_EXPORT_SOURCE_IDS,
} from "./account-data-lifecycle-inventory-v1.mjs";

/**
 * Account export core v1 — isolated, deterministic and I/O-free.
 *
 * This module does not authenticate requests, query Supabase, read device
 * storage, call providers, write files or create HTTP responses. The staging
 * preview handler supplies authContext from Supabase Auth getUser() and
 * owner-scoped source results through injected gateways.
 *
 * This core is used only by the default-off, staging-only preview handler.
 * Do not connect it to a production route or learner-facing export until the
 * outstanding privacy, retention, processor, logging, backup and lifecycle
 * policy gates are approved.
 */

const CLIENT_WORKSPACE_STRING_LENGTH_LIMIT = 430000;

const SOURCE_IDS = LIFECYCLE_EXPORT_SOURCE_IDS;

const CONDITIONAL_DEVICE_SOURCES = new Set([
  "parent_managed_device_state",
  "ordinary_device_preferences",
  "classic_local_workspace_state",
  "classic_session_chat_history",
]);

const STATIC_SOURCE_SCOPES = Object.freeze({
  age_assurance_records: "staging_only",
  shared_catalogue: "shared_nonpersonal",
  outbound_events: "shared_nonpersonal",
  paypal_webhook_ledger: "shared_nonpersonal",
  managed_auth_security_artifacts: "credential_exclusion",
  runtime_logs: "disclosed_exclusion",
  external_ai_processors: "disclosed_exclusion",
  storage_and_backups: "disclosed_exclusion",
  device_unscoped_resource_state: "disclosed_exclusion",
  classic_local_workspace_state: "conditional_device",
  classic_session_chat_history: "conditional_device",
  classic_legacy_archive: "disclosed_exclusion",
});

const FORBIDDEN_KEYS = new Set([
  "password",
  "passwordhash",
  "passwd",
  "passphrase",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "sessionsecret",
  "secret",
  "onetimetoken",
  "mfaseed",
  "mfarecoverycodes",
  "oauthbearertoken",
  "privatewebauthnmaterial",
  "apikey",
  "providerkey",
  "servicerolecredentials",
  "internalenvironmentsecrets",
  "authorization",
  "cookie",
  "setcookie",
]);

const THIRD_PARTY_IDENTITY_KEYS = new Set([
  "reviewer",
  "reviewername",
  "revieweremail",
  "reviewerphone",
  "revieweruserid",
  "otheruser",
  "otherusers",
  "otheruserspersonaldata",
  "thirdparty",
  "thirdpartyname",
  "thirdpartyemail",
  "thirdpartyphone",
  "thirdpartyuserid",
  "tenantmemberidentity",
]);

// These SPA sections are known to contain mixed-scope, operational, or other-person
// records. Do not place them in an account-holder workspace preview until each has
// an independently reviewed ownership and third-party minimization schema.
const MIXED_SCOPE_WORKSPACE_KEYS = Object.freeze([
  "accounts",
  "audit",
  "chat",
  "chats",
  "connections",
  "guestSaved",
  "queue",
  "referral.ledger",
  "referral.pending",
  "space.groups",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeKey(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isForbiddenKey(key, parentPath) {
  const normalized = normalizeKey(key);
  if (FORBIDDEN_KEYS.has(normalized)) return true;
  if (/^(access|refresh|id)?token$/.test(normalized)) return true;
  if (/^(api|provider|service|supabase)?key$/.test(normalized)) return true;
  if (normalized === "key" && parentPath.some(parent =>
    ["provider", "api", "auth", "service", "supabase", "credentials"].includes(normalizeKey(parent))
  )) return true;
  if (THIRD_PARTY_IDENTITY_KEYS.has(normalized)) return true;
  if (/^(reviewer|thirdparty|otheruser)(name|email|phone|userid|identity)$/.test(normalized)) return true;
  return false;
}

function sanitize(value, parentPath = []) {
  if (Array.isArray(value)) {
    return value.map(item => sanitize(item, parentPath));
  }
  if (!isRecord(value)) return value;

  const clean = {};
  for (const [key, child] of Object.entries(value)) {
    const normalized = normalizeKey(key);
    if (normalized === "proto" || normalized === "prototype" || normalized === "constructor") continue;
    if (isForbiddenKey(key, parentPath)) continue;
    clean[key] = sanitize(child, [...parentPath, key]);
  }
  return clean;
}

function sanitizeWorkspaceState(value) {
  const clean = sanitize(value);
  if (!isRecord(clean)) return { state: clean, excludedSections: [], excludedSensitivePaths: [] };

  const excludedSections = [];
  const excludedSensitivePaths = [];
  for (const key of MIXED_SCOPE_WORKSPACE_KEYS) {
    if (key === "space.groups" || key.startsWith("referral.")) continue;
    if (Object.hasOwn(clean, key)) {
      delete clean[key];
      excludedSections.push(key);
    }
  }

  if (isRecord(clean.user)) {
    for (const key of ["email", "userId", "isAdmin", "plan", "billing", "_ntMig"]) {
      if (Object.hasOwn(clean.user, key)) {
        delete clean.user[key];
        excludedSections.push("user." + key);
      }
    }
  }
  if (isRecord(clean.space) && Object.hasOwn(clean.space, "groups")) {
    delete clean.space.groups;
    excludedSections.push("space.groups");
  }

  // Portfolio note locks are local note-unlock metadata, not portable note
  // content. The SPA stores a password-derived salt/hash pair at
  // user.notes.notes[].locked. Keep each note and its content, but never put
  // that verifier material in the account-export preview.
  if (isRecord(clean.user) && isRecord(clean.user.notes)
    && Array.isArray(clean.user.notes.notes)) {
    for (const note of clean.user.notes.notes) {
      if (isRecord(note) && Object.hasOwn(note, "locked") && note.locked !== null) {
        delete note.locked;
        excludedSensitivePaths.push("user.notes[].locked");
      }
    }
  }
  if (isRecord(clean.referral)) {
    for (const key of ["ledger", "pending"]) {
      if (Object.hasOwn(clean.referral, key)) {
        delete clean.referral[key];
        excludedSections.push("referral." + key);
      }
    }
  }

  return {
    state: clean,
    excludedSections: [...new Set(excludedSections)].sort(),
    excludedSensitivePaths: [...new Set(excludedSensitivePaths)].sort(),
  };
}

function projectClassicSessionHistory(value) {
  if (!Array.isArray(value) || value.length > 14) return null;
  const output = [];
  for (const message of value) {
    if (!isRecord(message) || !["user", "assistant"].includes(message.role)
      || typeof message.content !== "string" || message.content.length < 1 || message.content.length > 12000) {
      return null;
    }
    const allowedKeys = message.role === "assistant"
      ? new Set(["role", "content", "resources", "resourceSearchUsed", "resourceSearchStatus", "model"])
      : new Set(["role", "content"]);
    if (Object.keys(message).some(key => !allowedKeys.has(key))) return null;
    const clean = { role: message.role, content: message.content };
    if (message.role === "assistant") {
      if (message.resources !== undefined) {
        if (!Array.isArray(message.resources) || message.resources.length > 8) return null;
        const resources = [];
        for (const resource of message.resources) {
          if (!isRecord(resource)
            || Object.keys(resource).some(key => !["title", "url", "description", "match_note"].includes(key))
            || typeof resource.title !== "string" || resource.title.length < 1 || resource.title.length > 240
            || typeof resource.url !== "string" || resource.url.length > 2048) return null;
          let parsed;
          try { parsed = new URL(resource.url); } catch { return null; }
          if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
          const projected = { title: resource.title, url: parsed.href };
          if (resource.description !== undefined) {
            if (typeof resource.description !== "string" || resource.description.length > 700) return null;
            projected.description = resource.description;
          }
          if (resource.match_note !== undefined) {
            if (typeof resource.match_note !== "string" || resource.match_note.length > 400) return null;
            projected.match_note = resource.match_note;
          }
          resources.push(projected);
        }
        clean.resources = resources;
      }
      if (message.resourceSearchUsed !== undefined) {
        if (typeof message.resourceSearchUsed !== "boolean") return null;
        clean.resourceSearchUsed = message.resourceSearchUsed;
      }
      if (message.resourceSearchStatus !== undefined) {
        if (typeof message.resourceSearchStatus !== "string" || message.resourceSearchStatus.length > 40) return null;
        clean.resourceSearchStatus = message.resourceSearchStatus;
      }
      if (message.model !== undefined) {
        if (typeof message.model !== "string" || message.model.length > 80) return null;
        clean.model = message.model;
      }
    }
    output.push(clean);
  }
  return output;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, canonicalize(value[key])])
  );
}

async function sha256(value) {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle || typeof TextEncoder !== "function") {
    throw new Error("Web Crypto SHA-256 is unavailable in this runtime.");
  }
  const serialized = JSON.stringify(canonicalize(value));
  const digest = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function requireText(value, label, maximumLength = 180) {
  if (typeof value !== "string" || !value.trim() || value.length > maximumLength) {
    throw new Error(label + " must be a non-empty string within the length limit.");
  }
  return value.trim();
}

function validateRequest(request) {
  if (!isRecord(request)) throw new Error("An export request metadata object is required.");
  const allowed = new Set(["exportRequestId", "generatedAt"]);
  for (const key of Object.keys(request)) {
    if (!allowed.has(key)) {
      throw new Error("Unexpected export request field: " + key + ". Account identity is never request-supplied.");
    }
  }
  const exportRequestId = requireText(request.exportRequestId, "exportRequestId");
  const generatedAt = requireText(request.generatedAt, "generatedAt", 64);
  if (!Number.isFinite(Date.parse(generatedAt)) || !/^\d{4}-\d{2}-\d{2}T/.test(generatedAt)) {
    throw new Error("generatedAt must be an ISO 8601 date-time.");
  }
  return { exportRequestId, generatedAt };
}

function readRows(sourceResults, sourceId) {
  const result = sourceResults[sourceId];
  if (!isRecord(result)) {
    return { ok: false, state: "missing", rows: [] };
  }
  if (result.state !== "loaded") {
    return { ok: false, state: result.state || "unavailable", rows: [] };
  }
  if (!Array.isArray(result.records)) {
    return { ok: false, state: "invalid", rows: [] };
  }
  return { ok: true, state: "loaded", rows: result.records };
}

function ownedRows(rows, ownerField, subject) {
  return rows.filter(row => isRecord(row) && row[ownerField] === subject).map(row => sanitize(row));
}

function sourceStatus(sourceId, scope, status, itemCount, disclosure = "") {
  return { sourceId, scope, status, itemCount, disclosure };
}

function resultStateToStatus(state) {
  if (state === "failed" || state === "invalid") return "failed";
  return "unverified";
}

function classifyStaticSource(sourceId) {
  return STATIC_SOURCE_SCOPES[sourceId] || "disclosed_exclusion";
}

function staticSourceStatus(sourceId) {
  const scope = classifyStaticSource(sourceId);
  if (sourceId === "classic_local_workspace_state") {
    return sourceStatus(sourceId, scope, "unverified", 0,
      "Classic stores owner-scoped workspace copies in localStorage keys em7_u:<hashed-user-scope>:<state-key> and uses workspace_dirty to flag unsynchronised changes. The cloud user_workspaces row is exported separately, but a device-side reconciliation handoff is not implemented; local-only or pending changes may therefore be absent.");
  }
  if (sourceId === "classic_local_workspace_state") {
    return sourceStatus(sourceId, scope, "unverified", 0,
      "Classic account workspace values are stored under em7_u:<hashed-user-scope>:<state-key>. The Classic device download includes the active account workspace, and the staging preview can accept it when the authenticated browser marks the Classic source. Local/cloud reconciliation and device provenance are not independently attested, so this source remains unverified.");
  }
  if (sourceId === "classic_legacy_archive") {
    return sourceStatus(sourceId, scope, "unverified", 0,
      "Classic migration may retain old unscoped localStorage values under em7_legacy_archive:<state-key> when account-scoped state already exists. These values have no trustworthy owner binding and remain excluded until ownership is independently resolved.");
  }
  if (sourceId === "classic_session_chat_history") {
    return sourceStatus(sourceId, scope, "unverified", 0,
      "Classic Ask Einstein history is read from sessionStorage under einsteinminds_ask_history:<authenticated-user-id> and can be supplied as up to 14 allowlisted messages through the authenticated staging preview. The server binds the handoff to the verified Auth subject, but browser storage provenance is not cryptographically attested; this source remains unverified.");
  }
  if (sourceId === "classic_legacy_archive") {
    return sourceStatus(sourceId, scope, "unverified", 0,
      "Classic migration can retain prior unscoped localStorage values under em7_legacy_archive:<state-key> when the target account already has scoped state. These values have no trustworthy owner binding; they must not be attributed to the current account without separate owner resolution.");
  }
  if (sourceId === "device_unscoped_resource_state") {
    return sourceStatus(sourceId, scope, "unverified", 0,
      "The browser-wide `einsteinminds.saved-resource-cache.v1` and Classic `einsteinminds.resource-directory.saved.v1` localStorage keys remain excluded because they are not account-scoped and may contain guest or other-account activity. Main-app saved IDs from the authenticated cloud workspace are exported separately with catalogue metadata reconstructed from the same owner-bound database snapshot; no browser-cache record is attributed to this account. Classic device-only saved state remains unverified until it is moved to per-user storage and shared-device isolation is tested.");
  }
  if (scope === "credential_exclusion") {
    return sourceStatus(sourceId, scope, "retained", 0,
      "Managed authentication and security credentials are deliberately excluded.");
  }
  if (scope === "staging_only") {
    const disclosure = sourceId === "learning_evidence_and_consent"
      ? "R42 evidence, assessment, consent and eligibility sources were present only in the observed staging catalog, absent from the production application catalog, and gated off in the production frontend. They are not represented as current production account data; reassess after an approved production migration and rollout."
      : sourceId === "age_assurance_records"
        ? "R42 k-ID age/family assurance sessions, webhook audit and verification-revocation records were present only in the observed staging catalog, absent from the production application catalog, and remain a separately governed sensitive category. They are not represented as current production account data."
        : "This source was staging-only in the observed baseline and is not represented as production account data.";
    return sourceStatus(sourceId, scope, "not_applicable", 0, disclosure);
  }
  if (scope === "shared_nonpersonal") {
    return sourceStatus(sourceId, scope, "not_applicable", 0,
      "Shared, unattributable or global records are outside the personal archive.");
  }
  return sourceStatus(sourceId, scope, "unverified", 0,
    "External processor, operational-log or backup coverage is not verified and is disclosed outside this archive.");
}

/**
 * Build a manifest-backed application-data archive from injected source results.
 *
 * @param {{
 *   authContext: { verified: boolean, subject: string },
 *   request: { exportRequestId: string, generatedAt: string },
 *   sourceResults: Record<string, any>,
 *   clientWorkspaceStringLengthLimit?: number
 * }} input
 */
export async function buildAccountExportArchive(input = {}) {
  if (!isRecord(input)) throw new Error("An export input object is required.");
  const supportedInputKeys = new Set(["authContext", "request", "sourceResults"]);
  const unsupportedInputKeys = Object.keys(input).filter(key => !supportedInputKeys.has(key));
  if (unsupportedInputKeys.length) {
    throw new Error("Unsupported export option: " + unsupportedInputKeys.join(", "));
  }
  const authContext = input.authContext;
  if (!isRecord(authContext) || authContext.verified !== true) {
    throw new Error("A verified server-side Auth context is required.");
  }
  const subject = requireText(authContext.subject, "authenticated subject", 256);
  const request = validateRequest(input.request);
  const sourceResults = input.sourceResults;
  if (!isRecord(sourceResults)) throw new Error("Injected source results are required.");
  const unsupportedSources = Object.keys(sourceResults).filter(sourceId => !SOURCE_IDS.includes(sourceId));
  if (unsupportedSources.length) {
    throw new Error("Unsupported account-export source: " + unsupportedSources.join(", "));
  }

  const workspaceLimit = CLIENT_WORKSPACE_STRING_LENGTH_LIMIT;

  const principalRead = readRows(sourceResults, "auth_identity");
  const principals = principalRead.ok
    ? principalRead.rows.filter(row => isRecord(row) && row.subject === subject)
    : [];
  const principal = principals.length === 1 ? principals[0] : null;
  const parentManaged = principal?.accountType === "parent_managed_learner";

  const payload = {};
  const statuses = new Map();

  // Identity is projected from the verified principal row. Credential and
  // request-controlled identity fields are never accepted into this object.
  if (!principalRead.ok || principals.length !== 1) {
    const identityStatus = principalRead.ok ? "failed" : resultStateToStatus(principalRead.state);
    statuses.set("auth_identity", sourceStatus(
      "auth_identity", "required_owner_data", identityStatus, 0,
      "Exactly one authenticated principal record is required."
    ));
    payload.authIdentity = null;
  } else {
    payload.authIdentity = sanitize({
      subject: principal.subject,
      email: principal.email,
      linkedProviders: principal.linkedProviders,
    });
    statuses.set("auth_identity", sourceStatus("auth_identity", "required_owner_data", "completed", 1));
  }

  const profileRead = readRows(sourceResults, "profile");
  const profiles = profileRead.ok ? ownedRows(profileRead.rows, "userId", subject) : [];
  payload.profile = profiles.length === 1 ? profiles[0] : profiles;
  statuses.set("profile", profileRead.ok
    ? sourceStatus("profile", "required_owner_data", "completed", profiles.length)
    : sourceStatus("profile", "required_owner_data", resultStateToStatus(profileRead.state), 0,
      "The authenticated profile source was not completely read."));

  const workspaceRead = readRows(sourceResults, "cloud_workspace");
  const workspaces = workspaceRead.ok ? workspaceRead.rows.filter(row => isRecord(row) && row.userId === subject) : [];
  let workspaceLength = 0;
  let workspaceStatus = "completed";
  let workspaceDisclosure = "";
  let cloudWorkspace = null;
  const excludedWorkspaceSections = new Set();
  const excludedSensitiveWorkspacePaths = new Set();
  if (!workspaceRead.ok) {
    workspaceStatus = resultStateToStatus(workspaceRead.state);
    workspaceDisclosure = "The authenticated cloud workspace source was not completely read.";
  } else if (workspaces.length !== 1) {
    workspaceStatus = "failed";
    workspaceDisclosure = "Exactly one owner-scoped cloud workspace row is required.";
  } else {
    const row = workspaces[0];
    try {
      workspaceLength = JSON.stringify(row.state ?? null).length;
    } catch {
      workspaceStatus = "failed";
      workspaceDisclosure = "The cloud workspace is not JSON serializable.";
    }
    if (workspaceStatus === "completed" && workspaceLength > workspaceLimit) {
      workspaceStatus = "failed";
      workspaceDisclosure = "Cloud workspace exceeds the client sync size limit; a complete receipt is blocked.";
    } else if (workspaceStatus === "completed") {
      workspaceStatus = "unverified";
      workspaceDisclosure = "Workspace schema v1 is deliberately partial. See workspace.schemaValidation for the exact validated, unverified, malformed and unknown paths for the cloud and device snapshots. Shape validation does not prove complete persistence, unsaved-state coverage, device provenance or full source coverage.";
    }
    const workspaceProjection = sanitizeWorkspaceState(row.state ?? null);
    for (const section of workspaceProjection.excludedSections) excludedWorkspaceSections.add(section);
    for (const path of workspaceProjection.excludedSensitivePaths) excludedSensitiveWorkspacePaths.add(path);
    cloudWorkspace = { revision: row.revision ?? null, state: workspaceProjection.state };
  }
  payload.workspace = {
    cloud: cloudWorkspace,
    device: null,
    reconciliation: "device_snapshot_not_supplied",
    excludedMixedScopeSections: [],
  };
  statuses.set("cloud_workspace", sourceStatus(
    "cloud_workspace", "required_owner_data", workspaceStatus,
    cloudWorkspace ? 1 : 0, workspaceDisclosure
  ));

  const savedResourceRead = readRows(sourceResults, "saved_resource_metadata");
  const savedWorkspaceIds = new Set(
    isRecord(cloudWorkspace?.state?.user) && Array.isArray(cloudWorkspace.state.user.saved)
      ? cloudWorkspace.state.user.saved.filter(id => typeof id === "string")
      : []
  );
  const savedResources = savedResourceRead.ok
    ? ownedRows(savedResourceRead.rows, "userId", subject).filter(row => savedWorkspaceIds.has(row.id))
    : [];
  payload.savedResources = savedResources;
  statuses.set("saved_resource_metadata", savedResourceRead.ok
    ? sourceStatus("saved_resource_metadata", "required_owner_data", "completed", savedResources.length)
    : sourceStatus("saved_resource_metadata", "required_owner_data", resultStateToStatus(savedResourceRead.state), 0,
      "Owner-scoped saved-resource catalogue records were not completely reconstructed from the authenticated account's saved IDs."));

  const askUsageRead = readRows(sourceResults, "ask_usage");
  const askUsage = askUsageRead.ok ? ownedRows(askUsageRead.rows, "userId", subject) : [];
  payload.askUsage = askUsage;
  statuses.set("ask_usage", askUsageRead.ok
    ? sourceStatus("ask_usage", "required_owner_data", "completed", askUsage.length)
    : sourceStatus("ask_usage", "required_owner_data", resultStateToStatus(askUsageRead.state), 0,
      "Daily Ask usage was not completely read."));

  const entitlementsRead = readRows(sourceResults, "entitlements");
  const entitlements = entitlementsRead.ok ? ownedRows(entitlementsRead.rows, "userId", subject) : [];
  payload.entitlements = entitlements;
  statuses.set("entitlements", entitlementsRead.ok
    ? sourceStatus("entitlements", "required_owner_data", "completed", entitlements.length)
    : sourceStatus("entitlements", "required_owner_data", resultStateToStatus(entitlementsRead.state), 0,
      "Owner-scoped entitlement records were not completely read."));

  const subscriptionRead = readRows(sourceResults, "paypal_subscription_metadata");
  const subscriptions = subscriptionRead.ok ? ownedRows(subscriptionRead.rows, "userId", subject) : [];
  payload.subscriptionMetadata = subscriptions;
  statuses.set("paypal_subscription_metadata", subscriptionRead.ok
    ? sourceStatus("paypal_subscription_metadata", "required_owner_data", "completed", subscriptions.length)
    : sourceStatus("paypal_subscription_metadata", "required_owner_data", resultStateToStatus(subscriptionRead.state), 0,
      "Owner-scoped local subscription metadata was not completely read."));

  const institutionalRead = readRows(sourceResults, "institutional_access_request");
  const institutionalRequests = institutionalRead.ok ? ownedRows(institutionalRead.rows, "userId", subject) : [];
  payload.institutionalRequests = institutionalRequests;
  statuses.set("institutional_access_request", institutionalRead.ok
    ? sourceStatus("institutional_access_request", "required_owner_data", "completed", institutionalRequests.length)
    : sourceStatus("institutional_access_request", "required_owner_data", resultStateToStatus(institutionalRead.state), 0,
      "Owner-scoped institutional access requests were not completely read."));

  const providerRead = readRows(sourceResults, "provider_directory_submission");
  const providers = providerRead.ok ? ownedRows(providerRead.rows, "ownerId", subject) : [];
  payload.providerSubmissions = providers;
  statuses.set("provider_directory_submission", providerRead.ok
    ? sourceStatus("provider_directory_submission", "required_owner_data", "completed", providers.length)
    : sourceStatus("provider_directory_submission", "required_owner_data", resultStateToStatus(providerRead.state), 0,
      "Complete owner-scoped provider submissions were not available."));

  const contributionResult = sourceResults.resource_contribution_submission;
  const contributionLoaded = isRecord(contributionResult)
    && contributionResult.state === "loaded"
    && Array.isArray(contributionResult.submissions)
    && Array.isArray(contributionResult.items)
    && Array.isArray(contributionResult.audit);
  const contributions = contributionLoaded ? {
    submissions: ownedRows(contributionResult.submissions, "contributorId", subject),
    items: ownedRows(contributionResult.items, "contributorId", subject),
    audit: ownedRows(contributionResult.audit, "contributorId", subject),
  } : { submissions: [], items: [], audit: [] };
  payload.resourceContributions = contributions;
  const contributionCount = contributions.submissions.length + contributions.items.length + contributions.audit.length;
  const contributionReadStatus = isRecord(contributionResult) && contributionResult.state === "loaded"
    ? "invalid"
    : contributionResult?.state;
  statuses.set("resource_contribution_submission", contributionLoaded
    ? sourceStatus("resource_contribution_submission", "required_owner_data", "completed", contributionCount)
    : sourceStatus("resource_contribution_submission", "required_owner_data",
      resultStateToStatus(contributionReadStatus), 0,
      "Complete owner-scoped contribution submissions, items and audit records were not all available."));

  function readGeaCollections(sourceId, collectionNames) {
    const result = sourceResults[sourceId];
    if (!isRecord(result) || result.state !== "loaded") {
      return { ok: false, collections: Object.fromEntries(collectionNames.map(name => [name, []])) };
    }
    const collections = {};
    for (const name of collectionNames) {
      if (!Array.isArray(result[name])) {
        return { ok: false, collections: Object.fromEntries(collectionNames.map(key => [key, []])) };
      }
      const rows = result[name];
      if (rows.some(row => !isRecord(row) || row.userId !== subject)) {
        return { ok: false, collections: Object.fromEntries(collectionNames.map(key => [key, []])) };
      }
      collections[name] = rows.map(row => sanitize(row));
    }
    return { ok: true, collections };
  }

  const tenantExport = readGeaCollections("tenant_relationships", [
    "principals", "role_grants", "learner_relationships",
  ]);
  payload.tenantRelationships = tenantExport.ok ? {
    principals: tenantExport.collections.principals,
    roleGrants: tenantExport.collections.role_grants,
    learnerRelationships: tenantExport.collections.learner_relationships,
  } : {
    principals: [], roleGrants: [], learnerRelationships: [],
  };
  const tenantCount = tenantExport.ok
    ? tenantExport.collections.principals.length
      + tenantExport.collections.role_grants.length
      + tenantExport.collections.learner_relationships.length
    : 0;
  statuses.set("tenant_relationships", sourceStatus(
    "tenant_relationships", "required_owner_data",
    tenantExport.ok ? "completed" : "failed", tenantCount,
    tenantExport.ok ? "" : "Owner-scoped GEA principal, role-grant or learner-relationship sources were not completely read."
  ));

  const evidenceExport = readGeaCollections("learning_evidence_and_consent", [
    "evidence_events", "consent_events", "assessment_sessions",
    "disclosure_events", "identity_refs", "tenant_projection_refs",
    "tutor_policy_provenance",
  ]);
  payload.learningEvidenceAndConsent = evidenceExport.ok ? {
    evidenceEvents: evidenceExport.collections.evidence_events,
    consentEvents: evidenceExport.collections.consent_events,
    assessmentSessions: evidenceExport.collections.assessment_sessions,
    disclosureEvents: evidenceExport.collections.disclosure_events,
    identityRefs: evidenceExport.collections.identity_refs,
    tenantProjectionRefs: evidenceExport.collections.tenant_projection_refs,
    tutorPolicyProvenance: evidenceExport.collections.tutor_policy_provenance,
  } : {
    evidenceEvents: [], consentEvents: [], assessmentSessions: [],
    disclosureEvents: [], identityRefs: [], tenantProjectionRefs: [],
    tutorPolicyProvenance: [],
  };
  const evidenceCount = evidenceExport.ok
    ? Object.values(evidenceExport.collections).reduce((total, rows) => total + rows.length, 0)
    : 0;
  statuses.set("learning_evidence_and_consent", sourceStatus(
    "learning_evidence_and_consent", "required_owner_data",
    evidenceExport.ok ? "completed" : "failed", evidenceCount,
    evidenceExport.ok ? "" : "Owner-scoped learning evidence, consent, assessment or disclosure sources were not completely read."
  ));

  const classicWorkspaceRead = readRows(sourceResults, "classic_local_workspace_state");
  if (!classicWorkspaceRead.ok) {
    statuses.set("classic_local_workspace_state", sourceStatus(
      "classic_local_workspace_state", "conditional_device",
      classicWorkspaceRead.state === "failed" || classicWorkspaceRead.state === "invalid" ? "failed" : "unverified", 0,
      "Classic local workspace values live under em7_u:<hashed-user-scope>:<state-key>. The active device snapshot was not supplied, so the server archive cannot claim local/cloud workspace reconciliation."
    ));
  } else {
    const rows = classicWorkspaceRead.rows;
    const owned = rows.filter(row => isRecord(row) && row.ownerSubject === subject && isRecord(row.state));
    if (owned.length !== 1 || rows.length !== 1) {
      statuses.set("classic_local_workspace_state", sourceStatus(
        "classic_local_workspace_state", "conditional_device", "failed", 0,
        "The supplied Classic local workspace failed owner or shape validation and was not attributed to this account."
      ));
    } else {
      statuses.set("classic_local_workspace_state", sourceStatus(
        "classic_local_workspace_state", "conditional_device", "unverified", 1,
        "The active account-scoped Classic local workspace was supplied under the verified Auth session and is preserved in workspace.device.currentWorkspaceState. Its browser-local provenance and reconciliation against the cloud row are not independently attested."
      ));
    }
  }

  const classicHistoryRead = readRows(sourceResults, "classic_session_chat_history");
  payload.classicSessionHistory = [];
  if (!classicHistoryRead.ok) {
    statuses.set("classic_session_chat_history", sourceStatus(
      "classic_session_chat_history", "conditional_device",
      classicHistoryRead.state === "failed" || classicHistoryRead.state === "invalid" ? "failed" : "unverified", 0,
      "Classic Ask Einstein history is stored in sessionStorage under einsteinminds_ask_history:<authenticated-user-id>. It was not supplied by the active authenticated browser, so the server archive cannot claim this device-only source is complete."
    ));
  } else {
    const rows = classicHistoryRead.rows;
    const owned = rows.filter(row => isRecord(row) && row.ownerSubject === subject);
    const projected = owned.length === 1 && rows.length === 1
      ? projectClassicSessionHistory(owned[0].messages)
      : null;
    if (!projected) {
      statuses.set("classic_session_chat_history", sourceStatus(
        "classic_session_chat_history", "conditional_device", "failed", 0,
        "The supplied session history failed owner, shape or field validation and was excluded from the archive."
      ));
    } else {
      payload.classicSessionHistory = projected;
      statuses.set("classic_session_chat_history", sourceStatus(
        "classic_session_chat_history", "conditional_device", "completed", projected.length,
        "The active account's own sessionStorage key was read only after the current Auth session matched that account, and the bounded allowlisted message set (up to 14) was attached to the server-verified subject. The owner supplied this current-device snapshot; browser storage is not cryptographically attested and older/expired sessionStorage content is outside this source."
      ));
    }
  }

  const deviceResult = sourceResults.parent_managed_device_state;
  const deviceRead = readRows(sourceResults, "parent_managed_device_state");
  const deviceRecords = deviceRead.ok
    ? deviceRead.rows.filter(row => isRecord(row) && row.ownerSubject === subject)
    : [];
  const deviceSnapshot = deviceRecords.length === 1 ? deviceRecords[0] : null;
  let deviceStatus;
  if (!parentManaged) {
    deviceStatus = sourceStatus("parent_managed_device_state", "conditional_device", "not_applicable", 0);
  } else if (deviceSnapshot && isRecord(deviceSnapshot.parentLocalState)) {
    const deviceProjection = sanitizeWorkspaceState(deviceSnapshot.parentLocalState);
    for (const section of deviceProjection.excludedSections) excludedWorkspaceSections.add(section);
    for (const path of deviceProjection.excludedSensitivePaths) excludedSensitiveWorkspacePaths.add(path);
    payload.workspace.device = {
      revision: deviceSnapshot.revision ?? null,
      parentLocalState: deviceProjection.state,
    };
    payload.workspace.reconciliation = "cloud_and_current_device_snapshots_preserved_without_last_write_wins";
    deviceStatus = sourceStatus(
      "parent_managed_device_state", "conditional_device", "unverified", 1,
      "Parent-managed device workspace passed only the partial v1 schema; untraced learner sections remain unverified."
    );
  } else {
    deviceStatus = sourceStatus("parent_managed_device_state", "conditional_device", "pending", 0,
      "Parent-managed device state was not contributed by the authenticated account device.");
  }
  statuses.set("parent_managed_device_state", deviceStatus);

  const preferencesRead = readRows(sourceResults, "ordinary_device_preferences", false);
  const preferences = preferencesRead.ok
    ? preferencesRead.rows.filter(row => isRecord(row) && row.ownerSubject === subject)
    : [];
  const devicePreferences = preferences.length === 1
    ? sanitize(preferences[0].preferences ?? null)
    : null;
  if (isRecord(devicePreferences) && Object.hasOwn(devicePreferences, "guestSaved")) {
    // guestSaved is shared browser-store state used only when no account is
    // signed in; it is not attributable to this verified account.
    delete devicePreferences.guestSaved;
    excludedWorkspaceSections.add("guestSaved");
  }
  payload.devicePreferences = devicePreferences;
  const currentDeviceProjection = !parentManaged && preferences.length === 1
    && isRecord(preferences[0].currentWorkspaceState)
    ? sanitizeWorkspaceState(preferences[0].currentWorkspaceState)
    : null;
  const currentWorkspaceState = currentDeviceProjection?.state ?? null;
  for (const section of currentDeviceProjection?.excludedSections || []) excludedWorkspaceSections.add(section);
  for (const path of currentDeviceProjection?.excludedSensitivePaths || []) excludedSensitiveWorkspacePaths.add(path);
  if (currentWorkspaceState) {
    payload.workspace.device = {
      ...(isRecord(payload.workspace.device) ? payload.workspace.device : {}),
      revision: preferences[0].revision ?? null,
      currentWorkspaceState,
    };
    payload.workspace.reconciliation = "cloud_and_current_device_snapshots_preserved_without_last_write_wins";
  }
  payload.workspace.excludedMixedScopeSections = [...excludedWorkspaceSections].sort();
  payload.workspace.excludedSensitivePaths = [...excludedSensitiveWorkspacePaths].sort();

  // Versioned workspace validation is deliberately partial. The validator
  // reports only writer-traced sections; it never mutates or drops payload
  // fields. Unknown and unvalidated learner content remains visible for review
  // but cannot upgrade the archive to complete.
  const cloudWorkspaceSchema = inspectAccountExportWorkspaceV1(cloudWorkspace?.state ?? null);
  // Validate the exact sanitized device projection that enters the payload.
  // Never use the raw parent-local snapshot here: it may still contain
  // password-derived note locks and cross-session guest-saved state removed above.
  const deviceWorkspaceState = parentManaged
    ? payload.workspace.device?.parentLocalState
    : currentWorkspaceState;
  const deviceWorkspaceSchema = isRecord(deviceWorkspaceState)
    ? inspectAccountExportWorkspaceV1(deviceWorkspaceState)
    : null;
  // Workspace completeness is earned only when both the cloud snapshot and
  // the separately supplied current-device snapshot pass the versioned schema.
  // Missing device state, excluded mixed-scope sections or unknown fields keep
  // the archive partial; this is not a provenance or source-read attestation.
  const workspaceSchemaComplete = cloudWorkspaceSchema.complete === true
    && deviceWorkspaceSchema?.complete === true;
  payload.workspace.schemaValidation = {
    schemaVersion: ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
    status: workspaceSchemaComplete ? "complete" : "partial",
    complete: workspaceSchemaComplete,
    sources: {
      cloud: cloudWorkspaceSchema,
      device: deviceWorkspaceSchema || {
        schemaVersion: ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
        status: "not_supplied",
        complete: false,
        validatedPaths: [],
        unverifiedPaths: ["workspace"],
        unknownPaths: [],
        unknownPathCount: 0,
        invalidPaths: [],
        invalidPathCount: 0,
      },
    },
  };

  if (preferencesRead.ok && preferences.length === 1 && isRecord(devicePreferences)) {
    statuses.set("ordinary_device_preferences", sourceStatus(
      "ordinary_device_preferences", "conditional_device", "completed", 1,
      "The active account supplied one current-device preference object under the verified Auth session. The server enforces an exact preference-key/type allowlist, removes shared guestSaved state, and binds the snapshot to the verified account. Browser storage is not cryptographically attested; the separate workspace schema remains partial and is reported independently."
    ));
  } else {
    statuses.set("ordinary_device_preferences", sourceStatus(
      "ordinary_device_preferences", "conditional_device",
      preferencesRead.state === "failed" || preferencesRead.state === "invalid" ? "failed" : "unverified", 0,
      "A valid owner-bound current-device preference object was not supplied by the active authenticated browser."
    ));
  }

  for (const sourceId of SOURCE_IDS) {
    if (statuses.has(sourceId)) continue;
    statuses.set(sourceId, staticSourceStatus(sourceId));
  }

  const perSourceStatus = SOURCE_IDS.map(sourceId => statuses.get(sourceId));
  const requiredComplete = perSourceStatus
    .filter(item => item.scope === "required_owner_data")
    .every(item => item.status === "completed");
  // A complete archive must satisfy every source classified as required by the
  // canonical lifecycle inventory, not only the subset currently tagged as
  // required_owner_data by the preview adapter. This keeps unverified device,
  // external processor, log and backup sources from being silently waived.
  const lifecycleExportCoverage = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources
    .filter(source => source.requiredForExport)
    .map(source => ({
      sourceId: source.sourceId,
      readiness: source.exportReadiness,
      status: statuses.get(source.sourceId)?.status || "missing",
    }));
  const lifecycleExportComplete = lifecycleExportCoverage.length > 0
    && lifecycleExportCoverage.every(source => source.readiness === "complete" && source.status === "completed");
  const deviceWorkspacePresent = parentManaged
    ? isRecord(deviceSnapshot?.parentLocalState)
    : currentWorkspaceState !== null;
  const deviceComplete = deviceWorkspacePresent && (!parentManaged || deviceStatus.status === "completed");
  const workspaceWithinLimit = workspaceStatus === "completed";
  const status = requiredComplete && lifecycleExportComplete && deviceComplete && workspaceWithinLimit
    ? "complete" : "incomplete";

  const itemCounts = {
    authIdentity: payload.authIdentity ? 1 : 0,
    profile: Array.isArray(payload.profile) ? payload.profile.length : payload.profile ? 1 : 0,
    workspace: payload.workspace.cloud ? 1 : 0,
    savedResources: savedResources.length,
    parentManagedDeviceState: isRecord(payload.workspace.device)
      && isRecord(payload.workspace.device.parentLocalState) ? 1 : 0,
    currentDeviceWorkspaceState: isRecord(payload.workspace.device)
      && isRecord(payload.workspace.device.currentWorkspaceState) ? 1 : 0,
    devicePreferences: payload.devicePreferences ? 1 : 0,
    classicLocalWorkspaceState: statuses.get("classic_local_workspace_state")?.itemCount || 0,
    classicSessionHistory: payload.classicSessionHistory.length,
    askUsage: payload.askUsage.length,
    entitlements: payload.entitlements.length,
    subscriptionMetadata: payload.subscriptionMetadata.length,
    institutionalRequests: payload.institutionalRequests.length,
    providerSubmissions: payload.providerSubmissions.length,
    resourceContributions: contributionCount,
    tenantRelationships: tenantCount,
    learningEvidenceAndConsent: evidenceCount,
  };

  const sha256Checksums = {};
  for (const [key, value] of Object.entries(payload)) {
    sha256Checksums[key] = await sha256(value);
  }

  const excludedCategories = perSourceStatus
    .filter(item => item.scope !== "required_owner_data" && item.scope !== "conditional_device")
    .map(item => item.sourceId);
  const disclosures = perSourceStatus
    .filter(item => item.disclosure)
    .map(item => item.sourceId + ": " + item.disclosure);

  const manifest = {
    schemaVersion: "1.2.0",
    lifecycleInventoryVersion: ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,
    exportRequestId: request.exportRequestId,
    generatedAt: request.generatedAt,
    accountScope: {
      identitySource: "verified_auth_context_only",
      subjectRef: subject,
      completenessScope: "application_controlled_account_data",
    },
    status,
    lifecycleExportCoverage,
    includedCategories: Object.keys(payload),
    excludedCategories,
    perSourceStatus,
    itemCounts,
    sha256Checksums,
    disclosures,
  };

  return { manifest, payload };
}

/**
 * Recompute every payload checksum and verify exact, unique source coverage.
 * This detects accidental or post-generation modification; it is not a
 * digital signature and does not establish authenticity of the source reads.
 */
export async function verifyAccountExportArchive(archive) {
  if (!isRecord(archive) || !isRecord(archive.manifest) || !isRecord(archive.payload)) return false;
  const manifest = archive.manifest;
  if (manifest.schemaVersion !== "1.2.0"
    || manifest.lifecycleInventoryVersion !== ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION
    || manifest.accountScope?.identitySource !== "verified_auth_context_only"
    || !Array.isArray(manifest.lifecycleExportCoverage)
    || manifest.accountScope?.completenessScope !== "application_controlled_account_data"
    || !Array.isArray(manifest.perSourceStatus)
    || !isRecord(manifest.sha256Checksums)) return false;

  const expectedRequiredSources = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources
    .filter(source => source.requiredForExport).map(source => source.sourceId);
  const coverageIds = manifest.lifecycleExportCoverage.map(item => item?.sourceId);
  if (coverageIds.length !== expectedRequiredSources.length
    || new Set(coverageIds).size !== coverageIds.length
    || expectedRequiredSources.some(sourceId => !coverageIds.includes(sourceId))) return false;
  if (manifest.status === "complete"
    && manifest.lifecycleExportCoverage.some(item => item?.readiness !== "complete" || item?.status !== "completed")) return false;

  const sourceIds = manifest.perSourceStatus.map(item => item?.sourceId);
  if (sourceIds.length !== SOURCE_IDS.length
    || new Set(sourceIds).size !== SOURCE_IDS.length
    || SOURCE_IDS.some(sourceId => !sourceIds.includes(sourceId))) return false;

  const payloadKeys = Object.keys(archive.payload).sort();
  const checksumKeys = Object.keys(manifest.sha256Checksums).sort();
  if (payloadKeys.length !== checksumKeys.length
    || payloadKeys.some((key, index) => key !== checksumKeys[index])) return false;

  for (const key of payloadKeys) {
    const expected = manifest.sha256Checksums[key];
    if (typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected)) return false;
    if (await sha256(archive.payload[key]) !== expected) return false;
  }
  return true;
}

export const ACCOUNT_EXPORT_SOURCE_IDS = SOURCE_IDS;
