import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const app = readFileSync(new URL("../einsteinminds-app.js", import.meta.url), "utf8");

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
