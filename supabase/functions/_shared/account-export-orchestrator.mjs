/**
 * Account export orchestration contract v1 — injected adapters only.
 *
 * The module performs no network, database, browser-storage or filesystem I/O
 * itself. The staging preview handler supplies authGateway.getVerifiedUser()
 * using Supabase Auth getUser() for the request bearer token and supplies
 * sourceGateway.readPage() with owner-scoped reads. This module derives every
 * owner filter from the returned verified Auth user.
 *
 * This adapter is used only by the default-off, staging-only preview route.
 * No production route or learner-facing export control is connected. Keep the
 * gate disabled until lifecycle, privacy and retention approvals are complete.
 * Synthetic tests continue to use in-memory adapters only.
 */

import { buildAccountExportArchive } from "./account-export-core.mjs";

export const ACCOUNT_EXPORT_PAGE_SIZE = 250;
export const ACCOUNT_EXPORT_MAX_PAGES_PER_COLLECTION = 1000;

const SOURCE_READS = Object.freeze([
  { sourceId: "profile", ownerField: "userId", collection: "records" },
  { sourceId: "cloud_workspace", ownerField: "userId", collection: "records" },
  { sourceId: "saved_resource_metadata", ownerField: "userId", collection: "records" },
  { sourceId: "ask_usage", ownerField: "userId", collection: "records" },
  { sourceId: "entitlements", ownerField: "userId", collection: "records" },
  { sourceId: "paypal_subscription_metadata", ownerField: "userId", collection: "records" },
  { sourceId: "institutional_access_request", ownerField: "userId", collection: "records" },
  { sourceId: "provider_directory_submission", ownerField: "ownerId", collection: "records" },
]);

const CONTRIBUTION_COLLECTIONS = Object.freeze([
  { collection: "submissions", ownerField: "contributorId" },
  { collection: "items", ownerField: null, requiresSubmissionIds: true },
  { collection: "audit", ownerField: null, requiresSubmissionIds: true },
]);

const GEA_COLLECTIONS = Object.freeze({
  tenant_relationships: [
    "principals",
    "role_grants",
    "learner_relationships",
  ],
  learning_evidence_and_consent: [
    "evidence_events",
    "consent_events",
    "assessment_sessions",
    "disclosure_events",
    "identity_refs",
    "tenant_projection_refs",
    "tutor_policy_provenance",
  ],
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function resolveAccountExportAccountType(user) {
  const appMetadata = isRecord(user?.app_metadata) ? user.app_metadata : {};
  const userMetadata = isRecord(user?.user_metadata) ? user.user_metadata : {};
  const isParentManagedSignal = value => [
    "parent_managed_child",
    "parent_managed_learner",
    "parent_managed",
  ].includes(typeof value === "string" ? value.trim().toLowerCase() : "");
  const parentManaged = isParentManagedSignal(appMetadata.account_type)
    || isParentManagedSignal(userMetadata.account_type)
    || isParentManagedSignal(appMetadata.age_band)
    || isParentManagedSignal(userMetadata.age_band);

  // Auth identity still controls ownership. User-editable metadata can only
  // select the more restrictive device-local source; it cannot grant access.
  return parentManaged ? "parent_managed_learner" : "standard";
}

function requireText(value, label, maximumLength = 180) {
  if (typeof value !== "string" || !value.trim() || value.length > maximumLength) {
    throw new Error(label + " must be a non-empty string within the length limit.");
  }
  return value.trim();
}

function validateRequestMetadata(request) {
  if (!isRecord(request)) throw new Error("An export request metadata object is required.");
  const allowed = new Set(["exportRequestId", "generatedAt"]);
  for (const key of Object.keys(request)) {
    if (!allowed.has(key)) {
      throw new Error("Unexpected export request field: " + key + ". Account identity is never request-supplied.");
    }
  }
  requireText(request.exportRequestId, "exportRequestId");
  const generatedAt = requireText(request.generatedAt, "generatedAt", 64);
  if (!Number.isFinite(Date.parse(generatedAt)) || !/^\d{4}-\d{2}-\d{2}T/.test(generatedAt)) {
    throw new Error("generatedAt must be an ISO 8601 date-time.");
  }
}

function getAuthIdentity(user) {
  const appMetadata = isRecord(user.app_metadata) ? user.app_metadata : {};
  const identities = Array.isArray(user.identities) ? user.identities : [];
  const linkedProviders = [...new Set(identities
    .filter(identity => isRecord(identity) && typeof identity.provider === "string")
    .map(identity => identity.provider))];

  const accountType = resolveAccountExportAccountType(user);

  return {
    subject: user.id,
    ...(typeof user.email === "string" ? { email: user.email } : {}),
    linkedProviders,
    accountType,
  };
}

function recordIdentity(record) {
  for (const key of ["id", "itemId", "item_id", "eventId", "event_id", "submissionId", "submission_id", "requestId", "request_id"]) {
    if (typeof record[key] === "string" || typeof record[key] === "number") {
      return key + ":" + String(record[key]);
    }
  }
  return null;
}

function getSubmissionId(record) {
  for (const key of ["submissionId", "submission_id", "id"]) {
    if (typeof record[key] === "string" && record[key].length) return record[key];
  }
  return null;
}

async function readCollection({ sourceGateway, sourceId, collection, ownerField, ownerSubject, relatedSubmissionIds }) {
  if (!sourceGateway || typeof sourceGateway.readPage !== "function") {
    return {
      state: "unavailable",
      records: [],
      receipt: {
        sourceId, collection, status: "unverified", pagesRead: 0,
        itemCount: 0, partialDataDiscarded: false, errorCode: "adapter_unavailable",
      },
    };
  }

  if (Array.isArray(relatedSubmissionIds) && relatedSubmissionIds.length === 0) {
    return {
      state: "loaded", records: [],
      receipt: { sourceId, collection, status: "completed", pagesRead: 0, itemCount: 0, partialDataDiscarded: false },
    };
  }

  const records = [];
  const identities = new Set();
  const seenCursors = new Set();
  const allowedSubmissionIds = relatedSubmissionIds ? new Set(relatedSubmissionIds) : null;
  let cursor = null;
  let pagesRead = 0;

  try {
    while (true) {
      if (pagesRead >= ACCOUNT_EXPORT_MAX_PAGES_PER_COLLECTION) {
        throw new Error("page_limit");
      }

      const page = await sourceGateway.readPage({
        sourceId,
        collection,
        ownerField,
        ownerSubject,
        pageSize: ACCOUNT_EXPORT_PAGE_SIZE,
        cursor,
        ...(allowedSubmissionIds ? { relatedSubmissionIds: [...allowedSubmissionIds] } : {}),
      });

      if (!isRecord(page) || !Array.isArray(page.records)) throw new Error("invalid_page");
      if (page.records.length > ACCOUNT_EXPORT_PAGE_SIZE) throw new Error("page_size_exceeded");
      if (page.nextCursor !== null && (typeof page.nextCursor !== "string" || !page.nextCursor.trim())) {
        throw new Error("invalid_cursor");
      }
      if (page.records.length === 0 && page.nextCursor !== null) throw new Error("empty_page_with_cursor");

      for (const row of page.records) {
        if (!isRecord(row)) throw new Error("invalid_record");
        if (ownerField && row[ownerField] !== ownerSubject) throw new Error("owner_scope_violation");
        if (!ownerField && !allowedSubmissionIds) throw new Error("missing_source_scope");
        if (allowedSubmissionIds) {
          const submissionId = getSubmissionId(row);
          if (!submissionId || !allowedSubmissionIds.has(submissionId)) {
            throw new Error("submission_scope_violation");
          }
        }
        const identity = recordIdentity(row);
        if (identity && identities.has(identity)) throw new Error("duplicate_record");
        if (identity) identities.add(identity);
        // Child rows inherit normalized ownership only after passing the
        // verified owner's parent-submission allowlist. No owner column is
        // read from the physical contribution child table.
        const normalizedRow = !ownerField && allowedSubmissionIds
          ? { ...row, contributorId: ownerSubject }
          : row;
        records.push(normalizedRow);
      }

      pagesRead += 1;
      if (page.nextCursor === null) {
        return {
          state: "loaded",
          records,
          receipt: {
            sourceId, collection, status: "completed", pagesRead,
            itemCount: records.length, partialDataDiscarded: false,
          },
        };
      }
      if (seenCursors.has(page.nextCursor)) throw new Error("repeated_cursor");
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
    }
  } catch (error) {
    const errorCode = typeof error?.message === "string" && /^[a-z_]+$/.test(error.message)
      ? error.message
      : "adapter_error";
    return {
      state: "failed",
      records: [],
      receipt: {
        sourceId, collection, status: "failed", pagesRead,
        itemCount: 0, partialDataDiscarded: records.length > 0, errorCode,
      },
    };
  }
}

function buildDeviceSourceResults(deviceGateway, ownerSubject) {
  const results = {
    parent_managed_device_state: { state: "missing", records: [] },
    ordinary_device_preferences: { state: "missing", records: [] },
    classic_local_workspace_state: { state: "missing", records: [] },
    classic_session_chat_history: { state: "missing", records: [] },
  };
  const receipt = {
    sourceId: "current_device",
    status: "unverified",
    parentManagedState: "not_supplied",
    ordinaryPreferences: "not_supplied",
    classicLocalWorkspaceState: "not_supplied",
    classicSessionHistory: "not_supplied",
  };

  if (!deviceGateway || typeof deviceGateway.readCurrentDeviceState !== "function") {
    return { results, receipt };
  }

  return {
    results,
    receipt,
    read: async () => {
      try {
        const snapshot = await deviceGateway.readCurrentDeviceState({ ownerSubject });
        if (!isRecord(snapshot)) {
          results.parent_managed_device_state = { state: "failed", records: [] };
          results.ordinary_device_preferences = { state: "failed", records: [] };
          results.classic_local_workspace_state = { state: "failed", records: [] };
          results.classic_session_chat_history = { state: "failed", records: [] };
          receipt.status = "failed";
          receipt.parentManagedState = "invalid_snapshot";
          receipt.ordinaryPreferences = "invalid_snapshot";
          receipt.classicLocalWorkspaceState = "invalid_snapshot";
          receipt.classicSessionHistory = "invalid_snapshot";
          return;
        }
        if (snapshot.ownerSubject !== ownerSubject) {
          results.parent_managed_device_state = { state: "failed", records: [] };
          results.ordinary_device_preferences = { state: "failed", records: [] };
          results.classic_local_workspace_state = { state: "failed", records: [] };
          results.classic_session_chat_history = { state: "failed", records: [] };
          receipt.status = "failed";
          receipt.parentManagedState = "owner_scope_violation";
          receipt.ordinaryPreferences = "owner_scope_violation";
          receipt.classicLocalWorkspaceState = "owner_scope_violation";
          receipt.classicSessionHistory = "owner_scope_violation";
          return;
        }

        if (snapshot.kind === "parent_managed" && isRecord(snapshot.parentLocalState)) {
          results.parent_managed_device_state = {
            state: "loaded",
            records: [{
              ownerSubject,
              revision: snapshot.revision ?? null,
              parentLocalState: snapshot.parentLocalState,
            }],
          };
          receipt.parentManagedState = "completed";
        } else {
          results.parent_managed_device_state = { state: "loaded", records: [] };
          receipt.parentManagedState = "not_applicable_or_unavailable";
        }

        const hasWorkspaceSnapshot = snapshot.kind === "parent_managed"
          ? isRecord(snapshot.parentLocalState)
          : isRecord(snapshot.currentWorkspaceState);
        if (isRecord(snapshot.ordinaryPreferences)) {
          results.ordinary_device_preferences = {
            state: "loaded",
            records: [{
              ownerSubject,
              preferences: snapshot.ordinaryPreferences,
              ...(snapshot.kind !== "parent_managed" && isRecord(snapshot.currentWorkspaceState)
                ? { currentWorkspaceState: snapshot.currentWorkspaceState }
                : {}),
              ...(typeof snapshot.revision === "string" ? { revision: snapshot.revision } : {}),
            }],
          };
          receipt.ordinaryPreferences = hasWorkspaceSnapshot
            ? "completed" : "workspace_snapshot_missing";
        } else {
          results.ordinary_device_preferences = { state: "loaded", records: [] };
          receipt.ordinaryPreferences = "not_supplied";
        }
        if (snapshot.classicWorkspace === true && snapshot.kind !== "parent_managed"
          && isRecord(snapshot.currentWorkspaceState)) {
          results.classic_local_workspace_state = {
            state: "loaded",
            records: [{ ownerSubject, state: snapshot.currentWorkspaceState, revision: snapshot.revision ?? null }],
          };
          receipt.classicLocalWorkspaceState = "supplied";
        } else {
          results.classic_local_workspace_state = { state: "missing", records: [] };
          receipt.classicLocalWorkspaceState = "not_supplied";
        }
        if (Array.isArray(snapshot.sessionHistory)) {
          results.classic_session_chat_history = {
            state: "loaded",
            records: [{ ownerSubject, messages: snapshot.sessionHistory, revision: snapshot.revision ?? null }],
          };
          receipt.classicSessionHistory = "supplied";
        } else {
          results.classic_session_chat_history = { state: "missing", records: [] };
          receipt.classicSessionHistory = "not_supplied";
        }
        receipt.status = "completed";
      } catch {
        results.parent_managed_device_state = { state: "failed", records: [] };
        results.ordinary_device_preferences = { state: "failed", records: [] };
        results.classic_local_workspace_state = { state: "failed", records: [] };
        results.classic_session_chat_history = { state: "failed", records: [] };
        receipt.status = "failed";
        receipt.parentManagedState = "adapter_error";
        receipt.ordinaryPreferences = "adapter_error";
        receipt.classicLocalWorkspaceState = "adapter_error";
        receipt.classicSessionHistory = "adapter_error";
      }
    },
  };
}

/**
 * Build an account archive through injected, testable gateways.
 *
 * Contract:
 * - authGateway.getVerifiedUser() returns the user obtained by server-side
 *   Supabase Auth getUser() verification for the incoming bearer token.
 * - sourceGateway.readPage() must apply ownerField=ownerSubject on direct-owner
 *   sources. Contribution child collections have no physical owner column and
 *   must instead filter submission_id to the owner-scoped parent ID set.
 *   RLS remains mandatory defense in depth.
 * - Device state is supplied only by the currently authenticated device and
 *   is not cryptographically attested by this contract.
 * - Any failed/partial paginated source is discarded and marked failed.
 *
 * @param {{
 *   authGateway: { getVerifiedUser: () => Promise<object> },
 *   sourceGateway: { readPage: (query: object) => Promise<object> },
 *   deviceGateway?: { readCurrentDeviceState: (query: object) => Promise<object> },
 *   request: { exportRequestId: string, generatedAt: string }
 * }} input
 */
export async function buildAccountExportFromGateways(input = {}) {
  if (!isRecord(input)) throw new Error("An orchestration input object is required.");
  const allowedInputKeys = new Set(["authGateway", "sourceGateway", "deviceGateway", "request"]);
  for (const key of Object.keys(input)) {
    if (!allowedInputKeys.has(key)) throw new Error("Unsupported orchestration input: " + key);
  }
  validateRequestMetadata(input.request);

  if (!isRecord(input.authGateway) || typeof input.authGateway.getVerifiedUser !== "function") {
    throw new Error("A server-side verified Auth gateway is required.");
  }

  let user;
  try {
    user = await input.authGateway.getVerifiedUser();
  } catch {
    throw new Error("Server-side Auth verification failed.");
  }
  if (!isRecord(user) || typeof user.id !== "string" || !user.id.trim()) {
    throw new Error("Server-side Auth did not return a verified user.");
  }

  const identity = getAuthIdentity(user);
  const ownerSubject = identity.subject;
  const sourceResults = {
    auth_identity: { state: "loaded", records: [identity] },
  };
  const sourceReads = [];

  for (const definition of SOURCE_READS) {
    const read = await readCollection({
      sourceGateway: input.sourceGateway,
      sourceId: definition.sourceId,
      collection: definition.collection,
      ownerField: definition.ownerField,
      ownerSubject,
    });
    sourceResults[definition.sourceId] = { state: read.state, records: read.records };
    sourceReads.push(read.receipt);
  }

  const contributionReads = {};
  for (const definition of CONTRIBUTION_COLLECTIONS) {
    const relatedSubmissionIds = definition.requiresSubmissionIds
      ? (contributionReads.submissions?.records || []).map(getSubmissionId).filter(Boolean)
      : undefined;
    const read = await readCollection({
      sourceGateway: input.sourceGateway,
      sourceId: "resource_contribution_submission",
      collection: definition.collection,
      ownerField: definition.ownerField,
      ownerSubject,
      relatedSubmissionIds,
    });
    contributionReads[definition.collection] = read;
    sourceReads.push(read.receipt);
  }

  const contributionsComplete = CONTRIBUTION_COLLECTIONS.every(
    definition => contributionReads[definition.collection]?.state === "loaded"
  );
  if (contributionsComplete) {
    sourceResults.resource_contribution_submission = {
      state: "loaded",
      submissions: contributionReads.submissions.records,
      items: contributionReads.items.records,
      audit: contributionReads.audit.records,
    };
  } else {
    sourceResults.resource_contribution_submission = { state: "failed" };
  }

  // Read every GEA collection from the same server-side snapshot RPC. Each
  // row is independently checked against the verified Auth subject before
  // being admitted to the archive; a partial category is discarded as a unit.
  for (const [sourceId, collections] of Object.entries(GEA_COLLECTIONS)) {
    const categoryReads = {};
    for (const collection of collections) {
      const read = await readCollection({
        sourceGateway: input.sourceGateway,
        sourceId,
        collection,
        ownerField: "userId",
        ownerSubject,
      });
      categoryReads[collection] = read;
      sourceReads.push(read.receipt);
    }
    const complete = collections.every(name => categoryReads[name]?.state === "loaded");
    sourceResults[sourceId] = complete
      ? {
          state: "loaded",
          ...Object.fromEntries(collections.map(name => [name, categoryReads[name].records])),
        }
      : {
          state: "failed",
          ...Object.fromEntries(collections.map(name => [name, []])),
        };
  }

  const device = buildDeviceSourceResults(input.deviceGateway, ownerSubject);
  if (device.read) await device.read();
  Object.assign(sourceResults, device.results);
  const parentManaged = identity.accountType === "parent_managed_learner";
  sourceReads.push({
    sourceId: "parent_managed_device_state",
    collection: "current_device_snapshot",
    status: !parentManaged ? "not_applicable"
      : device.receipt.parentManagedState === "completed" ? "completed"
        : device.receipt.parentManagedState === "not_supplied" ? "unverified" : "failed",
    pagesRead: 1,
    itemCount: sourceResults.parent_managed_device_state.records.length,
    partialDataDiscarded: false,
    ...(device.receipt.parentManagedState.includes("error") ? { errorCode: "device_adapter_error" } : {}),
  });
  sourceReads.push({
    sourceId: "classic_local_workspace_state",
    collection: "local_storage_active_user_scope",
    status: sourceResults.classic_local_workspace_state.state === "loaded" ? "unverified"
      : sourceResults.classic_local_workspace_state.state === "failed" ? "failed" : "unverified",
    pagesRead: 1,
    itemCount: sourceResults.classic_local_workspace_state.records.length,
    partialDataDiscarded: false,
  });
  sourceReads.push({
    sourceId: "classic_session_chat_history",
    collection: "session_storage_account_key",
    status: sourceResults.classic_session_chat_history.state === "loaded" ? "unverified"
      : sourceResults.classic_session_chat_history.state === "failed" ? "failed" : "unverified",
    pagesRead: 1,
    itemCount: sourceResults.classic_session_chat_history.records.length,
    partialDataDiscarded: false,
  });
  sourceReads.push({
    sourceId: "ordinary_device_preferences",
    collection: "current_device_preferences",
    status: device.receipt.ordinaryPreferences === "completed" ? "completed"
      : ["not_supplied", "workspace_snapshot_missing"].includes(device.receipt.ordinaryPreferences) ? "unverified" : "failed",
    pagesRead: 1,
    itemCount: sourceResults.ordinary_device_preferences.records.length,
    partialDataDiscarded: false,
    ...(device.receipt.ordinaryPreferences.includes("error") ? { errorCode: "device_adapter_error" } : {}),
  });

  const archive = await buildAccountExportArchive({
    authContext: { verified: true, subject: ownerSubject },
    request: input.request,
    sourceResults,
  });

  return {
    archive,
    executionReceipt: {
      schemaVersion: "1.0.0",
      identitySource: "server_verified_auth_gateway",
      completenessScope: "application_controlled_account_data",
      archiveStatus: archive.manifest.status,
      pagination: {
        pageSize: ACCOUNT_EXPORT_PAGE_SIZE,
        maximumPagesPerCollection: ACCOUNT_EXPORT_MAX_PAGES_PER_COLLECTION,
        terminationRule: "nextCursor_must_be_null",
      },
      sourceReads,
      deviceSnapshotAttestation: "not_cryptographically_attested",
      note: "A complete archive receipt is limited to successfully read application-controlled sources; it does not prove adapter query correctness, RLS configuration, external processor coverage, log coverage or backup coverage.",
    },
  };
}
