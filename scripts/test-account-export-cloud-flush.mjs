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

console.log("Account-export cloud flush passed: real helper cancels pending debounce, persists the current owner payload, rejects concurrent saves, releases its lock after failure, and never records a failed write as saved.");
