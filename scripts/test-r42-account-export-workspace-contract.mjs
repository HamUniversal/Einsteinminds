import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1, inspectAccountExportWorkspaceV1 } from "../supabase/functions/_shared/account-export-workspace-schema-v1.mjs";
import { buildAccountExportArchive } from "../supabase/functions/_shared/account-export-core.mjs";
assert.equal(ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1, "1.1.0", "The expanded writer-traced workspace contract must have a new schema version.");

const app = readFileSync(new URL("../einsteinminds-app.js", import.meta.url), "utf8");
const exportCore = readFileSync(new URL("../supabase/functions/_shared/account-export-core.mjs", import.meta.url), "utf8");

function bodyBetween(startMarker, endMarker, label) {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start);
  assert(start >= 0 && end > start, label + " function boundaries must exist");
  return app.slice(start, end);
}

const parentState = bodyBetween(
  "function emStoreParentLocalState() {",
  "function emRestoreParentLocalState",
  "parent-managed local state",
);
assert(parentState.includes("delete copy.guestSaved;"),
  "Shared guest-saved resources must not be copied into a parent-managed account cache.");

const parentRestore = bodyBetween(
  "function emRestoreParentLocalState(userId, authenticatedUser) {",
  "function emWorkspacePayload()",
  "parent-managed device workspace hydration",
);
const restorePrefsAt = parentRestore.indexOf("const prefs = {");
const restoreMergeAt = parentRestore.indexOf("state = Object.assign({}, state, cached, prefs);");
assert(restorePrefsAt >= 0 && restoreMergeAt > restorePrefsAt,
  "Parent-managed hydration must apply device preferences after cached account data.");
const restorePrefs = parentRestore.slice(restorePrefsAt, parentRestore.indexOf(";", restorePrefsAt));
assert(restorePrefs.includes("guestSaved: Array.isArray(state.guestSaved) ? state.guestSaved : []"),
  "Older parent-local cache entries must not overwrite this device's shared guest-saved list.");

const cloudPayload = bodyBetween(
  "function emWorkspacePayload() {",
  "function emWorkspacePayloadBytes",
  "authenticated cloud workspace payload",
);
assert(cloudPayload.includes("delete copy.guestSaved;"),
  "Shared guest-saved resources must not be uploaded as authenticated account workspace data.");

const sessionApply = bodyBetween(
  "async function emApplySession(",
  "function emSanitizeSupervisedPrompt",
  "authenticated session hydration",
);
const devicePrefsAt = sessionApply.indexOf("const devicePrefs = {");
const mergeAt = sessionApply.indexOf("const merged = Object.assign({}, state, cloud, devicePrefs);");
assert(devicePrefsAt >= 0 && mergeAt > devicePrefsAt,
  "Device-only guest state must be kept separate from cloud hydration.");
const devicePrefs = sessionApply.slice(devicePrefsAt, sessionApply.indexOf(";", devicePrefsAt));
assert(devicePrefs.includes("guestSaved: Array.isArray(state.guestSaved) ? state.guestSaved : []"),
  "Cloud hydration must preserve only the current device's guest-saved list, never a prior account's remote copy.");

console.log("PASS: shared guest-saved state remains device-only across workspace save and account hydration.");


const validWorkspace = {
  personalization: {
    version: 1, enabled: true, responseStyle: "adaptive",
    explanationDetail: "balanced", exampleStyle: "mixed",
  },
  bookings: [{
    id: "bk_test_0001", person: "Synthetic coach", role: "teacher",
    service: 30, date: "2026-12-25", time: "09:30",
    tz: "America/Los_Angeles", note: "", at: 1766640000000, cancelled: false,
  }],
  audit: [{ at: 1766640000000, text: "Synthetic audit entry", kind: "info", by: "system" }],
  queue: [{
    id: "q_test_0001", fileName: "synthetic.csv", contributor: "Synthetic user",
    email: "synthetic@example.invalid", at: 1766640000000, status: "pending",
    priority: false, rows: [{
      id: "math:0", domain: "math", name: "Synthetic resource",
      url: "https://example.invalid/resource", desc: "", cats: ["MATH"],
      access: "free", level: "all", search: "synthetic resource math",
    }], note: "", linkHealth: "1/1",
  }],
  connections: {}, chats: {},
};
const validInspection = inspectAccountExportWorkspaceV1(validWorkspace);
for (const path of ["personalization", "bookings", "audit", "queue", "connections", "chats"]) {
  assert(validInspection.validatedPaths.includes(path),
    "A writer-traced valid " + path + " section must receive validation credit.");
}
assert(!validInspection.invalidPaths.some(path => ["personalization", "bookings", "audit", "queue"].includes(path)),
  "The synthetic valid sections must not be reported invalid.");

const invalidPersonalization = inspectAccountExportWorkspaceV1({
  personalization: {
    version: 1, enabled: true, responseStyle: "unsafe",
    explanationDetail: "balanced", exampleStyle: "mixed",
  },
});
assert(invalidPersonalization.invalidPaths.includes("personalization"),
  "Unknown personalization modes must fail closed.");

const invalidBooking = inspectAccountExportWorkspaceV1({
  bookings: [{
    id: "bk_bad", person: "Synthetic coach", role: "teacher",
    service: 45, date: "2026-12-25", time: "09:30",
    tz: "America/Los_Angeles", note: "", at: 1766640000000,
  }],
});
assert(invalidBooking.invalidPaths.includes("bookings"),
  "Unexpected booking durations must fail closed.");

const invalidQueue = inspectAccountExportWorkspaceV1({
  queue: [{
    id: "q_bad", fileName: "bad.csv", contributor: "Synthetic user",
    email: "synthetic@example.invalid", at: 1766640000000, status: "pending",
    priority: false, rows: [{
      id: "math:0", domain: "math", name: "Synthetic resource",
      url: "javascript:alert(1)", desc: "", cats: ["MATH"],
      access: "free", level: "all", search: "synthetic resource math",
    }], note: "", linkHealth: "1/1",
  }],
});
assert(invalidQueue.invalidPaths.includes("queue"),
  "Unsafe resource URLs in contribution queues must fail closed.");

const unresolvedThirdPartyState = inspectAccountExportWorkspaceV1({
  space: {
    autoTr: false,
    groups: { community: { messages: [{ from: "other person", text: "private message" }] } },
  },
  guestSaved: [],
});
assert(unresolvedThirdPartyState.unverifiedPaths.includes("space"),
  "Shared community messages must remain unverified until third-party export rights are defined.");
assert(unresolvedThirdPartyState.unverifiedPaths.includes("guestSaved"),
  "Device-only guest-saved state must not be silently claimed as account-exported.");
assert(unresolvedThirdPartyState.complete === false,
  "Any unverified workspace section must prevent a complete archive claim.");

console.log("PASS: traced personalization, booking, audit and queue sections validate; malformed values and unresolved third-party/device state fail closed.");


assert(exportCore.includes("const workspaceSchemaComplete = cloudWorkspaceSchema.complete === true"),
  "Cloud and device workspace validators must determine completeness; do not hard-code a partial status.");
assert(exportCore.includes("&& deviceWorkspaceSchema?.complete === true;"),
  "A complete account-workspace snapshot must require the separately supplied current device snapshot.");
assert(exportCore.includes('status: workspaceSchemaComplete ? "complete" : "partial"')
    && exportCore.includes("complete: workspaceSchemaComplete,"),
  "The archive must disclose the computed workspace validation result.");
console.log("PASS: workspace export completeness is derived from independently validated cloud and device snapshots.");


// Integration regression: owner-created bookings are preserved in both the
// owner-scoped cloud workspace and the authenticated current-device snapshot.
// Cross-user audit and admin contribution queues remain deliberately excluded.
const EXPORT_OWNER = "10000000-0000-4000-8000-000000000001";
const ownerBooking = {
  id: "bk_owner_0001",
  person: "Synthetic learning coach",
  role: "teacher",
  service: 30,
  date: "2026-12-25",
  time: "09:30",
  tz: "America/Los_Angeles",
  note: "Please use the side entrance.",
  at: 1766640000000,
  cancelled: true,
};
const ownerWorkspace = {
  lang: "en",
  theme: "dark",
  tsize: "M",
  uiDefaultsVersion: 1,
  tsMig: true,
  route: "home",
  bookings: [ownerBooking],
  audit: [{ at: 1766640000000, text: "Cross-user admin action", kind: "info", by: "system" }],
  queue: [{
    id: "q_other_0001", fileName: "shared.csv", contributor: "Another contributor",
    email: "other@example.invalid", at: 1766640000000, status: "pending",
    priority: false, rows: [], note: "", linkHealth: "0/0",
  }],
};
const sourceResults = {
  auth_identity: {
    state: "loaded",
    records: [{ subject: EXPORT_OWNER, email: "owner@example.invalid", linkedProviders: ["email"], accountType: "standard" }],
  },
  profile: { state: "loaded", records: [{ userId: EXPORT_OWNER }] },
  cloud_workspace: { state: "loaded", records: [{ userId: EXPORT_OWNER, revision: "cloud-r1", state: ownerWorkspace }] },
  ask_usage: { state: "loaded", records: [] },
  entitlements: { state: "loaded", records: [] },
  paypal_subscription_metadata: { state: "loaded", records: [] },
  institutional_access_request: { state: "loaded", records: [] },
  provider_directory_submission: { state: "loaded", records: [] },
  resource_contribution_submission: { state: "loaded", submissions: [], items: [], audit: [] },
  tenant_relationships: { state: "loaded", principals: [], role_grants: [], learner_relationships: [] },
  learning_evidence_and_consent: {
    state: "loaded",
    evidence_events: [],
    consent_events: [],
    assessment_sessions: [],
    disclosure_events: [],
    identity_refs: [],
    tenant_projection_refs: [],
    tutor_policy_provenance: [],
  },
  parent_managed_device_state: { state: "loaded", records: [] },
  ordinary_device_preferences: {
    state: "loaded",
    records: [{
      ownerSubject: EXPORT_OWNER,
      revision: "device-r1",
      preferences: { lang: "en", theme: "dark", tsize: "M" },
      currentWorkspaceState: ownerWorkspace,
    }],
  },
};
const bookingArchive = await buildAccountExportArchive({
  authContext: { verified: true, subject: EXPORT_OWNER },
  request: { exportRequestId: "owner-bookings-regression", generatedAt: "2026-12-25T00:00:00.000Z" },
  sourceResults,
});
for (const [sourceName, state] of [
  ["cloud", bookingArchive.payload.workspace.cloud.state],
  ["device", bookingArchive.payload.workspace.device.currentWorkspaceState],
]) {
  assert.deepEqual(state.bookings, [ownerBooking], sourceName + " export must preserve owner-created bookings, including cancellation state.");
  assert(!Object.hasOwn(state, "audit"), sourceName + " export must not include the mixed-scope audit trail.");
  assert(!Object.hasOwn(state, "queue"), sourceName + " export must not include the cross-contributor admin queue.");
}
assert(bookingArchive.payload.workspace.excludedMixedScopeSections.includes("audit"));
assert(bookingArchive.payload.workspace.excludedMixedScopeSections.includes("queue"));
assert(!bookingArchive.payload.workspace.excludedMixedScopeSections.includes("bookings"));
assert(bookingArchive.payload.workspace.schemaValidation.sources.cloud.validatedPaths.includes("bookings"));
assert(bookingArchive.payload.workspace.schemaValidation.sources.device.validatedPaths.includes("bookings"));

const invalidCancellationState = inspectAccountExportWorkspaceV1({
  bookings: [{
    ...ownerBooking,
    cancelled: "yes",
  }],
});
assert(invalidCancellationState.invalidPaths.includes("bookings"),
  "Malformed booking cancellation state must fail closed.");

console.log("PASS: owner-created bookings survive sanitized cloud/device export; admin queue and mixed-scope audit remain excluded; cancellation state is validated.");


const resourceNetwork = readFileSync(new URL("../einsteinminds-resource-network.js", import.meta.url), "utf8");
assert(resourceNetwork.includes("Auth.signedIn === true") && resourceNetwork.includes("S.saved"),
  "Authenticated Classic resource saves must use the active owner-scoped workspace state.");
assert(resourceNetwork.includes("if (typeof persist === 'function') persist();"),
  "Authenticated Classic resource saves must flow through account-local persistence and CloudState sync.");
assert(resourceNetwork.includes("GUEST_SAVED_KEY") && !resourceNetwork.includes("localStorage.getItem(SAVED_KEY)"),
  "Only anonymous saves may use the separate guest key; the legacy browser-wide key must not be read into an account.");
const classicSource = readFileSync(new URL("../classic/index.html", import.meta.url), "utf8");
assert(classicSource.includes("window.EinsteinmindsResourceNetwork.refresh()"),
  "Classic resource listings must refresh after account sign-in/sign-out state changes.");
console.log("PASS: authenticated Classic resource saves use per-account CloudState; legacy global storage is excluded.");

const snapshotSql = readFileSync(new URL("../supabase/r42/account_export_snapshot_v2_gea.sql", import.meta.url), "utf8");
assert(snapshotSql.includes("state'->'user'->'saved'") && snapshotSql.includes("state'->'saved'"),
  "The owner-scoped server snapshot must include both current-app and Classic workspace save arrays.");
assert(snapshotSql.includes("legacy browser-wide") && snapshotSql.includes("guest-only"),
  "The server snapshot must explicitly exclude browser-wide unscoped saves.");
console.log("PASS: server export reads Classic resource saves only from the owner's cloud workspace.");


// These Classic device sources are outside the current preview handoff. The archive
// must list their exact storage locations and stay incomplete rather than silently
// treating cloud workspace coverage as device/session coverage.
for (const [sourceId, expectedDisclosure] of [
  ["classic_local_workspace_state", "em7_u:"],
  ["classic_session_chat_history", "sessionStorage"],
  ["classic_legacy_archive", "em7_legacy_archive:"],
]) {
  const source = bookingArchive.manifest.perSourceStatus.find(item => item.sourceId === sourceId);
  assert(source, `Manifest must disclose ${sourceId}.`);
  assert.equal(source.status, "unverified", `${sourceId} must fail closed until a device adapter is implemented.`);
  assert(source.disclosure.includes(expectedDisclosure), `${sourceId} must describe the observed storage location.`);
  assert(bookingArchive.manifest.lifecycleExportCoverage.some(item => item.sourceId === sourceId && item.readiness !== "complete"),
    `${sourceId} must keep lifecycle export coverage incomplete.`);
}
console.log("PASS: Classic local workspace, session chat history and unscoped migration archives are explicit fail-closed export sources.");


const classicSourceWithExport = readFileSync(new URL("../classic/index.html", import.meta.url), "utf8");
assert(classicSourceWithExport.includes("sessionHistoryRead"),
  "Classic Ask history export must require a successful read of the active account's sessionStorage key.");
assert(classicSourceWithExport.includes("einsteinminds_ask_history:${ownerId}"),
  "Classic Ask history export must bind sessionStorage to the current authenticated user ID.");
assert(classicSourceWithExport.includes("classic_device_snapshot_only")
  && classicSourceWithExport.includes("current_browser_device_snapshot"),
  "The visible Classic export must identify itself as a partial device snapshot, not a complete account archive.");
assert(classicSourceWithExport.includes("classicWorkspace:true")
  && classicSourceWithExport.includes("workspaceState") && classicSourceWithExport.includes("sessionHistory"),
  "The Classic local export must hand off the active workspace and Ask history in the versioned device snapshot shape.");
console.log("PASS: Classic device download includes the account-scoped workspace and verifies Ask session history; the output is explicitly partial.");
