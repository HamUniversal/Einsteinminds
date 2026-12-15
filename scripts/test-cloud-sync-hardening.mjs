"use strict";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = fs.readFileSync(path.join(__dirname, "..", "einsteinminds-app.js"), "utf8");
function section(startMarker, endMarker) {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, "Missing source section: " + startMarker);
  return app.slice(start, end).trim();
}

const platformSource = section(
  "async function emPlatform(action, fields = {}, options = {}) {",
  "\n\n\n/* Keep R42"
);
const byteCounterSource = section(
  "function emWorkspacePayloadBytes(payload) {",
  "\nfunction emResetGuestState()"
);
const autosaveSource = section(
  "function emScheduleCloudSave() {",
  "\nfunction save()"
);
const flushSource = section(
  "async function emFlushCloudBeforeSignOut() {",
  "\nasync function signOut()"
);

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function createHarness() {
  let sessionUserId = "user-a";
  let cachedSessionUserId = "user-a";
  let nextTimerId = 1;
  const timers = new Map();
  const calls = [];
  const responseQueue = [];
  const supabase = {
    auth: {
      async getSession() {
        return {
          data: { session: sessionUserId ? {
            user: { id: cachedSessionUserId }, access_token: "token-" + sessionUserId
          } : null },
          error: null
        };
      },
      async getUser(jwt) {
        const verifiedId = typeof jwt === "string" && jwt.startsWith("token-") ? jwt.slice(6) : null;
        return verifiedId
          ? { data: { user: { id: verifiedId } }, error: null }
          : { data: { user: null }, error: new Error("Invalid test access token") };
      }
    },
    functions: {
      async invoke(name, options) {
        const call = {
          name,
          authorization: options.headers && options.headers.Authorization,
          action: options.body && options.body.action,
          payload: options.body && options.body.state
        };
        calls.push(call);
        const handler = responseQueue.shift();
        return handler ? handler(call) : { data: { saved: true }, error: null };
      }
    }
  };

  const context = {
    console: { error() {}, warn() {}, log() {} },
    TextEncoder,
    Date,
    Intl,
    setTimeout(fn) { const id = nextTimerId++; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    emGetSupabase: async () => supabase,
    emTestSupabase: supabase
  };
  vm.createContext(context);
  vm.runInContext(`
    const EM_R35_REVIEW_MODE = false;
    let emCloudReady = true;
    let emCloudTimer = null;
    let emCloudBusy = false;
    let emCloudQueuedAuthId = null;
    let emLastAuthId = "user-a";
    let emLastCloudErrorAt = 0;
    let state = { user: { userId: "user-a" }, revision: 1, cloudSavedAt: null };
    function emWorkspacePayload() { return { revision: state.revision }; }
    function toast() {}
  `, context);
  vm.runInContext(
    platformSource + "\n" + byteCounterSource + "\n" + autosaveSource + "\n" + flushSource,
    context
  );

  async function waitFor(predicate, label) {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await new Promise(resolve => setImmediate(resolve));
    }
    throw new Error("Timed out waiting for " + label);
  }
  async function runNextTimer() {
    const first = timers.entries().next();
    assert.equal(first.done, false, "Expected a scheduled cloud-save timer");
    const [id, fn] = first.value;
    timers.delete(id);
    await fn();
  }
  function setOwner(userId, revision) {
    sessionUserId = userId;
    cachedSessionUserId = userId;
    vm.runInContext(
      "state.user = { userId: " + JSON.stringify(userId) + " }; " +
      "state.revision = " + Number(revision) + "; emLastAuthId = " + JSON.stringify(userId) + "; emCloudReady = true;",
      context
    );
  }
  function setTokenOwner(userId) { sessionUserId = userId; }
  function get(expression) { return vm.runInContext(expression, context); }

  return { context, calls, timers, responseQueue, waitFor, runNextTimer, setOwner, setTokenOwner, get };
}

(async () => {
  // UTF-8 byte accounting must count multibyte characters, not UTF-16 code units.
  {
    const h = createHarness();
    const actual = h.get('emWorkspacePayloadBytes({ value: "😀" })');
    const expected = Buffer.byteLength(JSON.stringify({ value: "😀" }), "utf8");
    assert.equal(actual, expected);
    assert.ok(actual > JSON.stringify({ value: "😀" }).length);
  }

  // Concurrent edits during one save must enqueue a follow-up with the latest state.
  {
    const h = createHarness();
    const first = deferred();
    h.responseQueue.push(() => first.promise);
    h.get("emScheduleCloudSave")();
    const inFlight = h.runNextTimer();
    await h.waitFor(() => h.calls.length === 1, "first autosave request");
    h.get("state.revision = 2; emScheduleCloudSave()");
    assert.equal(h.get("emCloudQueuedAuthId"), "user-a");
    first.resolve({ data: { saved: true }, error: null });
    await inFlight;
    assert.equal(h.timers.size, 1, "A follow-up save must be scheduled after the first request completes.");
    await h.runNextTimer();
    assert.deepEqual(h.calls.map(call => call.payload.revision), [1, 2]);
    assert.equal(h.timers.size, 0);
  }

  // A delayed timer created for a former account must not write after an account switch.
  {
    const h = createHarness();
    h.get("emScheduleCloudSave")();
    h.setOwner("user-b", 7);
    await h.runNextTimer();
    assert.equal(h.calls.length, 0, "Stale account timers must be discarded before network access.");
  }

  // In-flight writes are pinned to the original JWT; a switch queues the new owner's state.
  {
    const h = createHarness();
    const first = deferred();
    h.responseQueue.push(() => first.promise);
    h.get("emScheduleCloudSave")();
    const inFlight = h.runNextTimer();
    await h.waitFor(() => h.calls.length === 1, "owner-A autosave request");
    h.setOwner("user-b", 22);
    h.get("emScheduleCloudSave")();
    assert.equal(h.get("emCloudQueuedAuthId"), "user-b");
    assert.equal(h.calls[0].authorization, "Bearer token-user-a");
    first.resolve({ data: { saved: true }, error: null });
    await inFlight;
    assert.equal(h.timers.size, 1, "The new owner's queued workspace must be scheduled.");
    await h.runNextTimer();
    assert.equal(h.calls[1].authorization, "Bearer token-user-b");
    assert.equal(h.calls[1].payload.revision, 22);
    assert.equal(h.calls.length, 2);
  }

  // Owner-pinned platform calls reject before sending if the active session is already different.
  {
    const h = createHarness();
    h.setOwner("user-b", 3);
    await assert.rejects(
      h.get("emPlatform")("workspace_save", { state: {} }, { expectedUserId: "user-a" }),
      /does not belong to this workspace owner/i
    );
    assert.equal(h.calls.length, 0);
  }

  // A tampered cached user object must not override the identity in the signed JWT.
  {
    const h = createHarness();
    h.setOwner("user-b", 3);
    // The cached session metadata claims B, but the actual signed JWT belongs to A.
    h.setTokenOwner("user-a");
    await assert.rejects(
      h.get("emPlatform")("workspace_save", { state: {} }, { expectedUserId: "user-b" }),
      /does not belong to this workspace owner/i
    );
    assert.equal(h.calls.length, 0, "The verified token owner must gate the write.");
  }

  // A manual flush must drain an edit that arrives during the first network write.
  {
    const h = createHarness();
    const first = deferred();
    h.responseQueue.push(() => first.promise);
    const flushing = h.get("emFlushCloudBeforeSignOut")();
    await h.waitFor(() => h.calls.length === 1, "manual flush request");
    h.get("state.revision = 2; emScheduleCloudSave()");
    first.resolve({ data: { saved: true }, error: null });
    await flushing;
    assert.deepEqual(h.calls.map(call => call.payload.revision), [1, 2]);
    assert.equal(h.timers.size, 0, "A completed manual flush must not leave a redundant timer.");
  }

  // A manual flush must stop on an account switch and hand only the new owner to autosave.
  {
    const h = createHarness();
    const first = deferred();
    h.responseQueue.push(() => first.promise);
    const flushing = h.get("emFlushCloudBeforeSignOut")();
    await h.waitFor(() => h.calls.length === 1, "owner-A manual flush");
    h.setOwner("user-b", 31);
    h.get("emScheduleCloudSave")();
    first.resolve({ data: { saved: true }, error: null });
    await assert.rejects(flushing, /account changed during cloud sync/i);
    assert.equal(h.timers.size, 1, "The new owner's pending workspace must be rescheduled.");
    await h.runNextTimer();
    assert.equal(h.calls[0].authorization, "Bearer token-user-a");
    assert.equal(h.calls[1].authorization, "Bearer token-user-b");
    assert.equal(h.calls[1].payload.revision, 31);
  }

  // UTF-8 size caps must reject oversized emoji-rich payloads before the network write.
  {
    const h = createHarness();
    h.get('emWorkspacePayload = () => ({ value: "😀".repeat(110000) })');
    await assert.rejects(h.get("emFlushCloudBeforeSignOut")(), /too large to sync/i);
    assert.equal(h.calls.length, 0);
  }

  console.log("Cloud sync hardening passed: UTF-8 byte limits, queued concurrent edits, stale timer rejection, owner-pinned JWTs, account-switch follow-up, and flush-drain ordering.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
