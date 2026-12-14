import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("einsteinminds-app.js", "utf8");
const start = source.indexOf("/* Current-device account-export handoff.");
const persistStart = source.indexOf("function emStoreParentLocalState()", start);
const persistEnd = source.indexOf("\nfunction emRestoreParentLocalState", persistStart);
assert.ok(start >= 0 && persistStart > start && persistEnd > persistStart,
  "Current-device export helpers and the parent-local persistence boundary must remain adjacent.");
const helperSource = source.slice(start, persistEnd)
  + "\nglobalThis.__buildDeviceSnapshot = emBuildAccountExportDeviceSnapshot;"
  + "\nglobalThis.__requestExportPreview = emRequestAccountExportPreview;";

function createStorage(initial = {}, failWrites = false) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (failWrites) throw new Error("synthetic localStorage quota/write failure");
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); },
    values,
  };
}

function makeHarness({
  state,
  accountType,
  userAccountType = accountType === "parent_managed_learner" || accountType === null
    ? "parent_managed_child" : "adult_parent_guardian_educator",
  userAgeBand = accountType === "parent_managed_learner" || accountType === null
    ? "parent_managed" : "minimum_age_attested",
  sessionId,
  initialLocalStorage = {},
  failStorageWrites = false,
  flushError = null,
} = {}) {
  const localStorage = createStorage(initialLocalStorage, failStorageWrites);
  const captured = { invokes: [], syncs: 0, flushes: 0, order: [] };
  const syncActiveThread = () => {
    captured.syncs += 1;
    captured.order.push("ask_sync");
    const thread = Array.isArray(state.askThreads)
      ? state.askThreads.find(item => item && item.id === state.activeAskThreadId)
      : null;
    if (thread) thread.messages = Array.isArray(state.chat) ? JSON.parse(JSON.stringify(state.chat)) : [];
  };
  const session = {
    user: {
      id: sessionId,
      app_metadata: accountType === null ? {} : { account_type: accountType },
      user_metadata: {
        account_type: userAccountType,
        age_band: userAgeBand,
      },
    },
  };
  const client = {
    auth: {
      async getSession() { return { data: { session }, error: null }; },
    },
    functions: {
      async invoke(name, options) {
        captured.invokes.push({ name, options });
        return {
          data: {
            preview: true,
            deployable: false,
            archive: { manifest: { status: "incomplete" } },
          },
          error: null,
        };
      },
    },
  };
  const sandbox = {
    state,
    emCloudReady: true,
    emLastAuthId: sessionId,
    emGetSupabase: async () => client,
    emParentLocalKey: userId => "einsteinminds.parent-local." + String(userId || ""),
    askSyncActiveThread: syncActiveThread,
    async emFlushCloudBeforeSignOut() {
      captured.flushes += 1;
      captured.order.push("cloud_flush");
      // The real flush serializes emWorkspacePayload(), which synchronizes Ask once.
      syncActiveThread();
      if (flushError) throw flushError;
    },
    localStorage,
    console: { warn() {} },
    Date,
    JSON,
  };
  vm.runInNewContext(helperSource, sandbox, { timeout: 1000 });
  return {
    build: sandbox.__buildDeviceSnapshot.bind(sandbox),
    request: sandbox.__requestExportPreview.bind(sandbox),
    captured,
    localStorage,
    client,
  };
}

const standardId = "standard-owner";
const standardState = {
  user: { userId: standardId, email: "own@example.invalid", isAdmin: false, accountType: "general_learner" },
  lang: "en", theme: "dark", tsize: "M", sbMin: true, uiDefaultsVersion: 1,
  sound: false, notificationsEnabled: true, notificationSound: false, tsMig: true,
  guestSaved: [{ id: "guest-item" }],
  notes: [{ id: "note-1", body: "Unsaved in-memory note" }],
  accounts: { "other": { secret: "must-not-be-sent" } },
  provider: { name: "none", key: "provider-secret" },
};
const standard = makeHarness({
  state: standardState,
  accountType: "standard",
  sessionId: standardId,
});
const standardPreview = await standard.request();
assert.equal(standardPreview.preview, true);
assert.equal(standard.captured.flushes, 1, "Cloud workspace persistence must be flushed before the preview.");
assert.equal(standard.captured.syncs, 2, "Ask state is synchronized for the cloud flush and again before device capture.");
assert.deepEqual(standard.captured.order, ["cloud_flush", "ask_sync", "ask_sync"],
  "Cloud flush and its Ask synchronization must complete before device snapshot synchronization.");

assert.equal(standard.captured.invokes.length, 1);
const standardCall = standard.captured.invokes[0];
assert.equal(standardCall.name, "account-export-preview");
assert.deepEqual(Object.keys(standardCall.options.body), ["deviceSnapshot"]);
const standardDevice = standardCall.options.body.deviceSnapshot;
assert.equal(standardDevice.workspaceState.notes[0].body, "Unsaved in-memory note");
assert.equal(standardDevice.workspaceState.user.email, undefined);
assert.equal(standardDevice.workspaceState.user.userId, undefined);
assert.equal(standardDevice.workspaceState.accounts && Object.keys(standardDevice.workspaceState.accounts).length, 0);
assert.equal(standardDevice.workspaceState.provider.key, undefined);
assert.equal(standardDevice.preferences.lang, "en");
assert.equal(standardDevice.preferences.theme, "dark");
assert.equal(standardDevice.preferences.guestSaved.length, 1);
assert.equal(standardState.user.email, "own@example.invalid", "Snapshot preparation must not mutate the live workspace.");
assert.equal(standardState.provider.key, "provider-secret", "Snapshot preparation must not mutate provider settings.");

const parentId = "parent-managed-owner";
const parentState = {
  user: { userId: parentId, accountType: "parent_managed_child", email: "parent@example.invalid", isAdmin: true },
  lang: "es", theme: "dark", tsize: "M", sbMin: true, uiDefaultsVersion: 1,
  sound: false, notificationsEnabled: true, notificationSound: false, tsMig: true,
  guestSaved: [],
  learnerNotes: [{ id: "child-note", body: "Device-only learner data" }],
  activeAskThreadId: "parent-thread",
  chat: [{ role: "user", content: "Newest active Ask message" }],
  askThreads: [{ id: "parent-thread", messages: [{ role: "user", content: "Older saved Ask message" }] }],
  accounts: {},
  provider: { name: "none", key: "should-be-redacted" },
};
const parent = makeHarness({
  state: parentState,
  accountType: null,
  sessionId: parentId,
});
const parentPreview = await parent.request();
assert.equal(parentPreview.preview, true);
assert.equal(parent.captured.flushes, 1, "Parent-managed preview flushes its limited cloud preferences before device capture.");
assert.equal(parent.captured.syncs, 2, "Parent-managed Ask state is synchronized during cloud flush and before local capture.");
assert.deepEqual(parent.captured.order, ["cloud_flush", "ask_sync", "ask_sync"]);
const parentKey = "einsteinminds.parent-local." + parentId;
const parentCall = parent.captured.invokes[0];
const parentDevice = parentCall.options.body.deviceSnapshot;
assert.equal(parent.localStorage.getItem(parentKey) !== null, true);
assert.equal(parentDevice.workspaceState.learnerNotes[0].body, "Device-only learner data");
assert.equal(parentDevice.workspaceState.askThreads[0].messages[0].content, "Newest active Ask message",
  "The parent-local archive must capture current active Ask messages, not a stale thread copy.");
assert.equal(parentDevice.workspaceState.user.email, undefined);
assert.equal(parentDevice.workspaceState.user.userId, undefined);
assert.equal(parentDevice.workspaceState.user.isAdmin, undefined);
assert.equal(parentDevice.workspaceState.provider.key, undefined);

const mismatched = makeHarness({
  state: { user: { userId: "different-account", accountType: "general_learner" }, lang: "en" },
  accountType: "standard",
  sessionId: standardId,
});
await assert.rejects(mismatched.request(), /Sign in again/);
assert.equal(mismatched.captured.invokes.length, 0, "A different account's in-memory state must never be sent.");
assert.equal(mismatched.captured.flushes, 0, "Account mismatch must be rejected before cloud writes.");

const accountTypeMismatch = makeHarness({
  state: { user: { userId: standardId, accountType: "parent_managed_child" }, lang: "en" },
  accountType: "standard",
  sessionId: standardId,
});
await assert.rejects(accountTypeMismatch.request(), /account type does not match/i);
assert.equal(accountTypeMismatch.captured.invokes.length, 0);
assert.equal(accountTypeMismatch.captured.flushes, 0, "Account-type mismatch must be rejected before cloud writes.");

const busySync = makeHarness({
  state: {
    user: { userId: standardId, accountType: "general_learner" },
    lang: "en", theme: "dark", tsize: "M",
  },
  accountType: "standard",
  sessionId: standardId,
  flushError: new Error("Your latest changes are still syncing."),
});
await assert.rejects(busySync.request(), /still syncing/,
  "A busy/failed cloud flush must abort the preview.");
assert.equal(busySync.captured.flushes, 1);
assert.equal(busySync.captured.syncs, 1, "The failed flush must stop before the device snapshot is captured.");
assert.equal(busySync.captured.invokes.length, 0,
  "No account-export preview request may be sent when the cloud flush fails.");

const staleKey = "einsteinminds.parent-local." + parentId;
const staleSnapshot = {
  user: { userId: parentId, accountType: "parent_managed_child" },
  learnerNotes: [{ id: "stale-note", body: "STALE CACHED LEARNER CONTENT" }],
};
const staleParentLocal = makeHarness({
  state: {
    user: { userId: parentId, accountType: "parent_managed_child" },
    learnerNotes: [{ id: "fresh-note", body: "CURRENT IN-MEMORY LEARNER CONTENT" }],
  },
  accountType: "parent_managed_learner",
  sessionId: parentId,
  initialLocalStorage: { [staleKey]: JSON.stringify(staleSnapshot) },
  failStorageWrites: true,
});
await assert.rejects(staleParentLocal.request(), /could not be refreshed/i,
  "A failed refresh must not fall through to a prior cached parent-local snapshot.");
assert.equal(staleParentLocal.captured.invokes.length, 0,
  "No preview request may be sent when the current parent-local workspace could not be persisted.");
assert.equal(staleParentLocal.captured.flushes, 1);
assert.equal(staleParentLocal.captured.syncs, 2,
  "The cloud flush must finish before the failed parent-local refresh is attempted.");
assert.equal(JSON.parse(staleParentLocal.localStorage.getItem(staleKey)).learnerNotes[0].body,
  "STALE CACHED LEARNER CONTENT", "The test must retain the stale fixture to prove it was not read as current.");

console.log("Account-export device handoff passed: owner-matched Auth session, cloud-flush-before-device-capture ordering, busy/failed-sync abort, current standard workspace, exact parent-local key, parent cloud-sync boundary, preference allowlist, identity/credential redaction, no workspace mutation, and fail-closed mismatches.");
