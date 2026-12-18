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
    emCloudSaveQueued: false,
    emCloudTimer: timer,
    emLastAuthId: "synthetic-owner",
    emScheduleCloudSave() { calls.requeued = (calls.requeued || 0) + 1; },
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
const payloadEnd = app.indexOf("\nfunction ", payloadStart + 20);
assert.ok(payloadStart >= 0 && payloadEnd > payloadStart,
  "The production workspace payload serializer must remain present.");
const parentSource = app.slice(payloadStart, payloadEnd) + "\n" + source;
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
  emCloudSaveQueued: false,
  emCloudTimer: 29,
  emLastAuthId: "synthetic-parent-managed-owner",
  emScheduleCloudSave() { parentCalls.requeued = (parentCalls.requeued || 0) + 1; },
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
vm.runInNewContext(parentSource + "\nglobalThis.__parentFlush = emFlushCloudBeforeSignOut;", parentSandbox, { timeout: 1000 });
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


// A workspace edit made while the manual flush is in flight must be saved in a
// second pass before the preview/sign-out handoff is allowed to continue.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const pendingManual = [];
let manualRevision = 1;
const manualState = { user: { userId: "synthetic-owner" }, cloudSavedAt: 0 };
const manualSandbox = {
  state: manualState,
  emCloudReady: true,
  emCloudBusy: false,
  emCloudSaveQueued: false,
  emCloudTimer: 44,
  emLastAuthId: "synthetic-owner",
  clearTimeout(value) { assert.equal(value, 44); },
  emScheduleCloudSave() {},
  emWorkspacePayload() { return { revision: manualRevision }; },
  emPlatform(action, args) {
    const request = deferred();
    pendingManual.push({ action, args, ...request });
    return request.promise;
  },
  Date,
  JSON,
};
vm.runInNewContext(source, manualSandbox, { timeout: 1000 });
const manualFlushPromise = manualSandbox.__flushCloudBeforeSignOut();
assert.equal(pendingManual.length, 1, "The first manual flush write must start immediately.");
manualRevision = 2;
manualSandbox.emCloudSaveQueued = true;
pendingManual[0].resolve({ ok: true });
await new Promise(resolve => setImmediate(resolve));
assert.equal(pendingManual.length, 2, "The flush must write again when a newer workspace change is queued.");
assert.equal(pendingManual[1].args.state.revision, 2, "The follow-up write must contain the newest workspace state.");
pendingManual[1].resolve({ ok: true });
await manualFlushPromise;
assert.equal(manualSandbox.emCloudSaveQueued, false);
assert.equal(manualSandbox.emCloudBusy, false);

// A manual flush must abort if the authenticated account changes before the
// original account's network write returns; it must not capture the new user's device state.
const switchPending = deferred();
const switchedDuringFlush = harness();
switchedDuringFlush.sandbox.emPlatform = () => switchPending.promise;
const switchedFlushPromise = switchedDuringFlush.flush();
switchedDuringFlush.state.user.userId = "other-account";
switchedDuringFlush.sandbox.emLastAuthId = "other-account";
switchedDuringFlush.sandbox.emCloudReady = false;
switchPending.resolve({ ok: true });
await assert.rejects(switchedFlushPromise, /account changed while syncing/i);
assert.equal(switchedDuringFlush.state.cloudSavedAt, undefined,
  "An old-account network response must not stamp the new account's workspace as saved.");
assert.equal(switchedDuringFlush.sandbox.emCloudBusy, false);

// Exercise the production debounce scheduler itself. A save request during an
// in-flight write must queue exactly one follow-up with the newest payload.
const scheduleStart = app.indexOf("function emScheduleCloudSave()");
const scheduleEnd = app.indexOf("\nfunction save()", scheduleStart);
assert.ok(scheduleStart >= 0 && scheduleEnd > scheduleStart, "The production cloud scheduler must remain present.");
const scheduleSource = app.slice(scheduleStart, scheduleEnd)
  + "\nglobalThis.__scheduleCloudSave = emScheduleCloudSave;";
function schedulerHarness() {
  const timers = new Map();
  const requests = [];
  let nextTimer = 1;
  const sandbox = {
    state: { user: { userId: "scheduler-owner" }, revision: 1 },
    EM_R35_REVIEW_MODE: false,
    emCloudReady: true,
    emCloudBusy: false,
    emCloudSaveQueued: false,
    emCloudTimer: null,
    emLastAuthId: "scheduler-owner",
    emLastCloudErrorAt: 0,
    setTimeout(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    emWorkspacePayload() { return { revision: sandbox.state.revision }; },
    emPlatform(action, args) {
      const request = deferred();
      requests.push({ action, args, ...request });
      return request.promise;
    },
    Date,
    JSON,
    console: { error() {} },
    toast() {},
  };
  vm.runInNewContext(scheduleSource, sandbox, { timeout: 1000 });
  return {
    sandbox, timers, requests,
    startTimer() {
      const id = sandbox.emCloudTimer;
      assert.notEqual(id, null, "A debounced cloud-save timer must be scheduled.");
      const timer = timers.get(id);
      assert.ok(timer, "The scheduled timer must be available in the harness.");
      timers.delete(id);
      return timer.fn();
    },
  };
}
const scheduled = schedulerHarness();
scheduled.sandbox.__scheduleCloudSave();
assert.equal(scheduled.timers.size, 1);
assert.equal(scheduled.timers.get(scheduled.sandbox.emCloudTimer).ms, 900);
const firstScheduledWrite = scheduled.startTimer();
assert.equal(scheduled.requests.length, 1);
assert.equal(scheduled.sandbox.emCloudBusy, true);
scheduled.sandbox.state.revision = 2;
scheduled.sandbox.__scheduleCloudSave();
assert.equal(scheduled.sandbox.emCloudSaveQueued, true);
assert.equal(scheduled.timers.size, 0, "A busy save must queue, not start a concurrent write.");
scheduled.requests[0].resolve({ ok: true });
await firstScheduledWrite;
assert.equal(scheduled.sandbox.emCloudBusy, false);
assert.equal(scheduled.sandbox.emCloudSaveQueued, false);
assert.equal(scheduled.timers.size, 1, "The queued update must be debounced into one follow-up write.");
const secondScheduledWrite = scheduled.startTimer();
assert.equal(scheduled.requests.length, 2);
assert.equal(scheduled.requests[1].args.state.revision, 2, "The follow-up write must contain the latest state.");
scheduled.requests[1].resolve({ ok: true });
await secondScheduledWrite;
assert.equal(scheduled.sandbox.emCloudBusy, false);
assert.equal(scheduled.timers.size, 0);

// A timer created for a prior account must not save through the next account's session.
const switched = schedulerHarness();
switched.sandbox.__scheduleCloudSave();
switched.sandbox.state.user.userId = "new-account";
switched.sandbox.emLastAuthId = "new-account";
switched.sandbox.emCloudBusy = true;
switched.sandbox.emCloudSaveQueued = true;
const staleTimer = switched.startTimer();
await staleTimer;
assert.equal(switched.requests.length, 0, "A stale account timer must never write through the new account session.");
assert.equal(switched.sandbox.emCloudBusy, true);
assert.equal(switched.sandbox.emCloudSaveQueued, true,
  "A stale timer must not erase a queued save belonging to the newly active account.");

console.log("Account-export cloud flush passed: actual helper/serializer, current owner save, debounce cancellation, concurrent/failure handling, timestamp integrity, unavailable-session no-op, and parent-managed preferences-only cloud boundary.");
