import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1, inspectAccountExportWorkspaceV1 } from "../supabase/functions/_shared/account-export-workspace-schema-v1.mjs";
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
    tz: "America/Los_Angeles", note: "", at: 1766640000000,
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
