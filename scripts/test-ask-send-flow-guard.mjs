import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync("einsteinminds-app.js", "utf8");
const index = fs.readFileSync("index.html", "utf8");
const start = app.indexOf("async function sendAsk() {");
const end = app.indexOf("\nfunction clearAskTimers()", start);
assert.ok(start >= 0 && end > start, "The production Ask send handler must exist.");
const sendAsk = app.slice(start, end);

assert.ok(sendAsk.includes("const isGpuR2BenchmarkCommand ="), "R2 benchmark command detection must remain intact.");
assert.ok(sendAsk.includes("__EM_IS_SAFE_GPU_BENCHMARK_RESPONSE__"), "Synthetic GPU benchmark response attestation must remain intact.");
assert.ok(sendAsk.includes("isAdminGpuBenchmarkResponse"), "R2 quota and persistence bypass must remain intact.");
assert.ok(sendAsk.includes("askRequestBusy = true;") && sendAsk.includes("finally {")
  && sendAsk.includes("askRequestBusy = false;"), "The send lifecycle must have a complete try/finally boundary.");
assert.ok(sendAsk.indexOf('pendingUserMessage = { role: "user", text: q };')
  < sendAsk.indexOf('runUi("conversation save", () => save())'),
  "The learner message must be retained before fallible persistence.");
for (const marker of [
  'runUi("workspace view update", () => askRenderWorkspaceView())',
  'runUi("conversation save", () => save())',
  'runUi("conversation render", () => paintChat())',
  'runUi("error-state render", () => paintChat())',
  'runUi("send-control reset", () => askUpdateSendControl())'
]) assert.ok(sendAsk.includes(marker), "Missing failure-isolation boundary: " + marker);
assert.ok(sendAsk.includes("await sb.functions.invoke(agentFunction"),
  "The guarded handler must still invoke the selected Agent function.");
assert.ok(sendAsk.includes("The request did not complete. No scripted answer was substituted."),
  "Request failures must be surfaced in the conversation.");
assert.ok(!sendAsk.includes("state.chat.pop();"),
  "An AI failure must never silently discard the learner's submitted message.");
assert.ok(sendAsk.includes("const pendingIndex = state.chat.lastIndexOf(pendingUserMessage)")
  && sendAsk.includes("if (pendingIndex >= 0) state.chat.splice(pendingIndex, 1)"),
  "Only explicit quota exhaustion may remove the pending learner message.");
assert.ok(index.includes('einsteinminds-app.js?v=20261228-owner-provider-diagnostics-1'),
  "The production root bundle must be cache-busted for the guarded handler.");

console.log("Ask send-flow guard passed: failure containment, submitted-message preservation, GPU R2 parity and finally cleanup.");
