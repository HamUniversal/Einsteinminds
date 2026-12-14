import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

const rootShell = read("index.html");
const app = read("einsteinminds-app.js");
const classicShell = read("classic/index.html");
const resourceNetwork = read("einsteinminds-resource-network.js");
const previewHandler = read("supabase/functions/_shared/account-export-preview-handler.mjs");
const exportCore = read("supabase/functions/_shared/account-export-core.mjs");
const matrix = JSON.parse(read("governance/account-export-coverage-v1.json"));

assert.match(app, /const STORE_KEY = "einsteinminds\.pure\.v1"/,
  "The shared root-app preference store must remain explicitly identified.");
assert.match(app, /const SESSION_KEY = "einsteinminds\.session\.v1"/,
  "The Auth remember/session-only marker must remain inventoried.");
assert.match(app, /einsteinminds\.parent-local\./,
  "The user-keyed parent-managed local workspace must remain inventoried.");
assert.match(app, /einsteinminds\.saved-resource-cache\.v1/,
  "The device-wide main-app resource metadata cache must remain inventoried.");
assert.match(app, /while \(keys\.length > 400\)/,
  "The main-app resource metadata cache limit must remain visible to the audit.");

const helperStart = app.indexOf("/* Current-device account-export handoff.");
const parentStoreStart = app.indexOf("function emStoreParentLocalState()", helperStart);
assert.ok(helperStart >= 0 && parentStoreStart > helperStart,
  "The current-device snapshot helper and parent-local persistence boundary must remain present.");
const snapshotHelper = app.slice(helperStart, parentStoreStart);
assert.match(snapshotHelper, /askSyncActiveThread\(\)/,
  "The active Ask conversation must be synchronized into the live thread before capture.");
const cloudFlushIndex = snapshotHelper.indexOf("await emFlushCloudBeforeSignOut();");
const askSyncIndex = snapshotHelper.indexOf("askSyncActiveThread()");
assert.ok(cloudFlushIndex >= 0 && askSyncIndex > cloudFlushIndex,
  "The authenticated cloud workspace flush must complete before current-device snapshot capture.");
assert.match(snapshotHelper, /workspaceState = JSON\.parse\(JSON\.stringify\(state\)\)/,
  "Ordinary signed-in export must capture the current in-memory workspace.");
assert.match(snapshotHelper, /localStorage\.getItem\(emParentLocalKey\(authId\)\)/,
  "Parent-managed export must read only the Auth-user keyed local workspace.");
assert.match(snapshotHelper, /emStoreParentLocalState\(\) !== true/,
  "Parent-managed export must fail closed when the current local workspace cannot be persisted.");
assert.match(snapshotHelper, /revision: String\(state\.cloudSavedAt \|\| Date\.now\(\)\)/,
  "The current time-like revision must remain explicitly documented as non-authoritative until redesigned.");
const persistenceAudit = read("docs/ACCOUNT_EXPORT_DEVICE_PERSISTENCE_AUDIT_2026-12-14.md");
assert.match(persistenceAudit, /Before device capture it calls `await emFlushCloudBeforeSignOut\(\)`/i);
assert.doesNotMatch(persistenceAudit, /cloud writer is not explicitly flushed by the preview helper/i);
assert.doesNotMatch(snapshotHelper,
  /einsteinminds\.saved-resource-cache\.v1|einsteinminds\.resource-directory\.saved\.v1/,
  "Unscoped resource caches must not be added to an account device snapshot.");

assert.match(app, /function emWorkspacePayload\(\)/);
const schedulerStart = app.indexOf("function emScheduleCloudSave()");
const schedulerEnd = app.indexOf("\\nfunction save()", schedulerStart);
assert.ok(schedulerStart >= 0 && schedulerEnd > schedulerStart,
  "The debounced cloud workspace scheduler must remain present.");
const schedulerSource = app.slice(schedulerStart, schedulerEnd);
assert.match(schedulerSource, /setTimeout\\(async \\(\\) => \\{[\\s\\S]*workspace_save[\\s\\S]*\\}, 900\\)/,
  "Cloud workspace persistence remains debounced; it is not an atomic browser/database snapshot.");
assert.match(app, /out\.askThreads = \[\]/,
  "The shared browser preference store must not retain the signed-in Ask workspace.");
assert.match(app, /out\.user = null/,
  "The shared browser preference store must not retain the signed-in account identity.");

assert.match(resourceNetwork,
  /const SAVED_KEY = 'einsteinminds\.resource-directory\.saved\.v1'/,
  "The separate resource-directory saved list key must remain explicitly identified.");
assert.match(resourceNetwork, /localStorage\.getItem\(SAVED_KEY/);
assert.match(resourceNetwork, /localStorage\.setItem\(SAVED_KEY/);
assert.match(resourceNetwork, /function toggleSave\(resourceId\)/,
  "The Classic resource directory's independent save path must remain inventoried.");
assert.match(classicShell, /src="\/einsteinminds-resource-network\.js/,
  "The Classic shell must continue to be recognized as a loader for the legacy resource-network module.");
assert.doesNotMatch(rootShell, /einsteinminds-resource-network\.js/,
  "Do not infer that the root shell directly loads the separate Classic resource-network module.");

const auditedBrowserFiles = [
  rootShell,
  app,
  read("ask-math-renderer.js"),
  read("ask-send-reliability.js"),
  resourceNetwork,
];
for (const [index, source] of auditedBrowserFiles.entries()) {
  assert.doesNotMatch(source,
    /\bindexedDB\b|\bcaches\.open\b|\bnavigator\.storage\b|\bnavigator\.serviceWorker\b|\bdocument\.cookie\b/,
    "New persistent browser storage APIs require a source-map update (file index " + index + ").");
}

const directLiteralKeys = [...app.matchAll(
  /\b(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\(\s*["']([^"']+)["']/g,
)].map(match => match[1]);
for (const key of directLiteralKeys) {
  assert.ok(
    key === "einsteinminds.saved-resource-cache.v1" || key === "sb-",
    "Unexpected new literal browser-storage key requires source-map review: " + key,
  );
}

assert.match(previewHandler, /deviceSnapshotAttestation = "not_cryptographically_attested"/,
  "The device snapshot must not be described as cryptographically attested.");
assert.match(exportCore, /device_unscoped_resource_state/,
  "Unscoped local resource state must have an explicit manifest source.");
const source = matrix.sources.find(item => item.id === "device_unscoped_resource_state");
assert.ok(source, "Coverage matrix must include the unscoped device-resource source.");
assert.equal(source.environment, "device");
assert.equal(source.ownerScope, "browser_wide_without_verified_authenticated_account_owner");
assert.equal(source.coverageStatus, "not_verified");
assert.ok(source.sourceObjects.some(value => value.includes("einsteinminds.saved-resource-cache.v1")));
assert.ok(source.sourceObjects.some(value => value.includes("einsteinminds.resource-directory.saved.v1")));

console.log("Account-export persistence provenance passed: root and Classic storage boundaries, live-memory and parent-local capture, unscoped resource-key exclusion, Auth credential boundary and future browser-storage API detection.");
