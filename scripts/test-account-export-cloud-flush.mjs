import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const app = fs.readFileSync("einsteinminds-app.js", "utf8");
const start = app.indexOf("async function emFlushCloudBeforeSignOut()");
const end = app.indexOf("\nasync function signOut()", start);
assert.ok(start >= 0 && end > start, "The production cloud-flush helper must remain present.");
const source = app.slice(start, end)
  + "\nglobalThis.__flushCloudBeforeSignOut = emFlushCloudBeforeSignOut;";

function harness({ ready = true, user = true, busy = false, timer = 17, saveError = null } = {}) {
  const calls = { cleared: [], platform: [], payloadReads: 0 };
  const state = { user: user ? { userId: "synthetic-owner", accountType: "general_learner" } : null };
  const sandbox = {
    state,
    emCloudReady: ready,
    emCloudBusy: busy,
    emCloudTimer: timer,
    clearTimeout(value) { calls.cleared.push(value); },
    emWorkspacePayload() {
      calls.payloadReads += 1;
      return { notes: [{ id: "note-a", body: "current synthetic note" }] };
    },
    async emPlatform(action, args) {
      calls.platform.push({ action, args });
      if (saveError) throw saveError;
      return { ok: true };
    },
    Date,
  };
  vm.runInNewContext(source, sandbox, { timeout: 1000 });
  return { flush: sandbox.__flushCloudBeforeSignOut, sandbox, calls, state };
}

const success = harness();
await success.flush();
assert.deepEqual(success.calls.cleared, [17], "The pending debounced cloud save must be cancelled before flushing.");
assert.equal(
  JSON.stringify(success.calls.platform),
  JSON.stringify([{
    action: "workspace_save",
    args: { state: { notes: [{ id: "note-a", body: "current synthetic note" }] } },
  }]),
  "The cloud save must receive the current owner workspace payload."
);
assert.equal(success.calls.payloadReads, 1);
assert.equal(success.sandbox.emCloudTimer, null);
assert.equal(success.sandbox.emCloudBusy, false);
assert.equal(typeof success.state.cloudSavedAt, "number", "A successful save records the cloud-save time.");

const busy = harness({ busy: true });
await assert.rejects(busy.flush(), /still syncing/i);
assert.deepEqual(busy.calls.cleared, [], "A concurrent save must not clear/replace the active save timer.");
assert.equal(busy.calls.platform.length, 0);
assert.equal(busy.calls.payloadReads, 0);

const failed = harness({ saveError: new Error("synthetic network failure") });
await assert.rejects(failed.flush(), /synthetic network failure/);
assert.deepEqual(failed.calls.cleared, [17]);
assert.equal(failed.calls.platform.length, 1);
assert.equal(failed.sandbox.emCloudTimer, null);
assert.equal(failed.sandbox.emCloudBusy, false, "The busy lock must always be released after a failed write.");
assert.equal(failed.state.cloudSavedAt, undefined, "A failed write must not advance the cloud-save timestamp.");

const unavailable = harness({ ready: false, user: false });
await unavailable.flush();
assert.deepEqual(unavailable.calls.cleared, []);
assert.equal(unavailable.calls.platform.length, 0);
assert.equal(unavailable.calls.payloadReads, 0);

// Exercise the real workspace serializer with the real flush helper for
// parent-managed learners. Only non-personal preferences may reach cloud storage.
const payloadStart = app.indexOf("function emWorkspacePayload()");
const payloadEnd = app.indexOf("\\nfunction ", payloadStart + 20);
assert.ok(payloadStart >= 0 && payloadEnd > payloadStart,
  "The production workspace payload serializer must remain present.");
const parentSource = app.slice(payloadStart, payloadEnd) + "\\n" + source;
const parentCalls = { platform: [], syncs: 0, cleared: [] };
const parentState = {
  user: { userId: "synthetic-parent-managed-owner", accountType: "parent_managed_child", email: "private@example.invalid" },
  lang: "es", theme: "dark", tsize: "M", sbMin: true, uiDefaultsVersion: 2,
  onboarded: true, domains: ["math", "reading"], lastDomain: "math",
  learnerNotes: [{ id: "private-note", body: "must stay device-local" }],
  chat: [{ role: "user", content: "private learner conversation" }],
  askThreads: [{ id: "thread-1", messages: [{ role: "user", content: "private thread" }] }],
  tutor: { history: ["private tutor state"] },
  accounts: { private: { token: "must-not-sync" } },
  provider: { key: "must-not-sync" },
};
const parentSandbox = {
  state: parentState,
  emCloudReady: true,
  emCloudBusy: false,
  emCloudTimer: 29,
  askSyncActiveThread() { parentCalls.syncs += 1; },
  askTutorCopy() { return { history: ["private tutor copy"] }; },
  clearTimeout(value) { parentCalls.cleared.push(value); },
  async emPlatform(action, args) {
    parentCalls.platform.push({ action, args });
    return { ok: true };
  },
  Date,
  JSON,
};
vm.runInNewContext(parentSource + "\\nglobalThis.__parentFlush = emFlushCloudBeforeSignOut;", parentSandbox, { timeout: 1000 });
await parentSandbox.__parentFlush();
const parentCloudState = parentCalls.platform[0].args.state;
const expectedParentCloudState = {
  lang: "es", theme: "dark", tsize: "M", sbMin: true, uiDefaultsVersion: 2,
  tsMig: true, onboarded: true, domains: ["math", "reading"], lastDomain: "math",
};
assert.equal(parentCalls.platform.length, 1);
assert.equal(parentCalls.platform[0].action, "workspace_save");
assert.equal(JSON.stringify(parentCloudState), JSON.stringify(expectedParentCloudState),
  "Parent-managed cloud saves must contain only the approved non-personal preference allowlist.");
assert.equal(parentCalls.syncs, 1);
assert.deepEqual(parentCalls.cleared, [29]);
for (const key of ["user", "learnerNotes", "chat", "askThreads", "tutor", "accounts", "provider"]) {
  assert.equal(Object.hasOwn(parentCloudState, key), false,
    "Parent-managed personal field must not enter cloud payload: " + key);
}

console.log("Account-export cloud flush passed: actual helper/serializer, current owner save, debounce cancellation, concurrent/failure handling, timestamp integrity, unavailable-session no-op, and parent-managed preferences-only cloud boundary.");
