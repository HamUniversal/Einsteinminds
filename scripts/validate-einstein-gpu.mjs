import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildEinsteinGpuChatRequest,
  isEinsteinGpuPilotCommand,
  EINSTEIN_GPU_DEFAULT_MODEL,
  resolveEinsteinGpuConfig,
  shouldUseEinsteinGpu,
} from "../supabase/functions/_shared/einstein-gpu.mjs";

const accountId = "0123456789abcdef0123456789abcdef";
const repoRoot = process.cwd();
const agentSource = fs.readFileSync(repoRoot + "/supabase/functions/agent/index.ts", "utf8");
const previewSource = fs.readFileSync(repoRoot + "/supabase/functions/agent-tutor-preview/index.ts", "utf8");
const classicSource = fs.readFileSync(repoRoot + "/classic/index.html", "utf8");
const rootAppSource = fs.readFileSync(repoRoot + "/einsteinminds-app.js", "utf8");
assert.equal(previewSource, agentSource, "Production and preview Tutor sources must remain byte-identical.");
assert.ok(agentSource.includes('../_shared/einstein-gpu.mjs'), "GPU adapter must be imported through the isolated shared helper.");
for (const envName of ["EINSTEIN_GPU_ENABLED", "EINSTEIN_GPU_FREE_PLAN_CONFIRMED", "EINSTEIN_GPU_BENCHMARK_APPROVED", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_AI_API_TOKEN"]) assert.ok(agentSource.includes(envName), "GPU config must require " + envName + ".");
assert.ok(agentSource.includes('const useGpu=shouldUseEinsteinGpu({mode,deepTutorTask,structuredTutorTask,tutorResponseStyle}) && gpuConfig.enabled && !gpuConfig.pilot;'), "Normal GPU routing must remain off during the admin-only pilot.");
assert.ok(agentSource.includes("isEinsteinGpuPilotCommand(prompt)"), "The agent must use normalized pilot-command matching.");
assert.ok(agentSource.includes('GPU_PILOT_ADMIN_REQUIRED'), "The GPU pilot command must enforce server-trusted admin authorization.");
assert.ok(agentSource.includes('EINSTEIN_GPU_PILOT_ENABLED'), "The isolated pilot must require its own explicit server-side flag.");
assert.ok(agentSource.includes('console.warn("Einstein GPU request rejected; using existing provider"'), "GPU HTTP failures must use the existing provider fallback.");
assert.ok(agentSource.includes("provider:activeProvider"), "Response envelope must report the actual provider.");
assert.ok(classicSource.includes("'groq','cloudflare-workers-ai'"), "Existing Ask Einstein client must explicitly allow the existing or GPU provider.");
assert.ok(classicSource.includes("provider:result.provider"), "Provider telemetry must report the provider actually used.");
assert.ok(classicSource.includes("apikey:SUPABASE_PUBLISHABLE_KEY"), "Raw Ask Einstein Edge Function requests must send the project publishable key in the apikey header.");
assert.ok(rootAppSource.includes('!["groq", "cloudflare-workers-ai"].includes(data.provider)'), "The live root Ask Einstein client must accept both Groq and the administrator-only Cloudflare GPU pilot provider.");
const sendAskStart = rootAppSource.indexOf("async function sendAsk() {");
const sendAskEnd = rootAppSource.indexOf("function clearAskTimers()", sendAskStart);
assert.ok(sendAskStart >= 0 && sendAskEnd > sendAskStart, "The live root Ask Einstein send handler must be present.");
const sendAskSource = rootAppSource.slice(sendAskStart, sendAskEnd);
assert.ok(sendAskSource.indexOf("try {") < sendAskSource.indexOf("askRequestBusy = true;"), "All Ask Einstein send setup must be inside the request error boundary.");
assert.ok(sendAskSource.includes('runUi("conversation save", () => save())'), "Conversation persistence failures must not silently prevent the AI request.");
assert.ok(sendAskSource.includes('await sb.functions.invoke(agentFunction'), "The guarded Ask Einstein send handler must invoke the selected AI Edge Function.");
assert.ok(sendAskSource.includes("finally {") && sendAskSource.includes('runUi("send-control reset", () => askUpdateSendControl())'), "The send control must always be released after success or failure.");
assert.ok(sendAskSource.includes('runUi("error-state render", () => paintChat())'), "Pre-request exceptions must be surfaced in the Ask Einstein conversation.");
assert.ok(!sendAskSource.includes("state.chat.pop();"), "A failed request must not silently discard the learner's submitted message.");

assert.equal(isEinsteinGpuPilotCommand("RUN EINSTEIN GPU PILOT BENCHMARK"), true);
assert.equal(isEinsteinGpuPilotCommand("  run einstein gpu pilot benchmark  "), true);
assert.equal(
  isEinsteinGpuPilotCommand("Learner goals (user-approved personalization): algebra. User request: RUN EINSTEIN GPU PILOT BENCHMARK"),
  true,
);
assert.equal(isEinsteinGpuPilotCommand("RUN EINSTEIN GPU PILOT BENCHMARK please"), false);
assert.equal(isEinsteinGpuPilotCommand("Please run Einstein GPU pilot benchmark"), false);

const apiToken = "test-only-cloudflare-token";

const disabledByDefault = resolveEinsteinGpuConfig({});
assert.equal(disabledByDefault.enabled, false);
assert.equal(disabledByDefault.reason, "disabled");

const requiresExplicitFreePlanLock = resolveEinsteinGpuConfig({
  enabled: "true",
  accountId,
  apiToken,
});
assert.equal(requiresExplicitFreePlanLock.enabled, false);
assert.equal(requiresExplicitFreePlanLock.reason, "free_plan_not_confirmed");

const missingCredentials = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  benchmarkApproved: "true",
});
assert.equal(missingCredentials.enabled, false);
assert.equal(missingCredentials.reason, "invalid_account_id");

const requiresBenchmarkApproval = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  accountId,
  apiToken,
});
assert.equal(requiresBenchmarkApproval.enabled, false);
assert.equal(requiresBenchmarkApproval.reason, "benchmark_not_approved");

const adminPilotConfig = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  benchmarkApproved: "false",
  pilotEnabled: "true",
  isAdmin: true,
  accountId,
  apiToken,
});
assert.equal(adminPilotConfig.enabled, true);
assert.equal(adminPilotConfig.pilot, true);
assert.equal(adminPilotConfig.reason, "admin_pilot");

const nonAdminPilotConfig = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  benchmarkApproved: "false",
  pilotEnabled: "true",
  isAdmin: false,
  accountId,
  apiToken,
});
assert.equal(nonAdminPilotConfig.enabled, false);
assert.equal(nonAdminPilotConfig.pilot, false);
assert.equal(nonAdminPilotConfig.reason, "pilot_admin_only");

const config = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  benchmarkApproved: "true",
  accountId,
  apiToken,
});
assert.equal(config.enabled, true);
assert.equal(config.reason, "ready");
assert.equal(config.model, EINSTEIN_GPU_DEFAULT_MODEL);

const invalidAccount = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  benchmarkApproved: "true",
  accountId: "not-an-account-id",
  apiToken,
});
assert.equal(invalidAccount.enabled, false);

const paidOnlyModel = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  benchmarkApproved: "true",
  accountId,
  apiToken,
  model: "@cf/moonshotai/kimi-k2.6",
});
assert.equal(paidOnlyModel.enabled, false);
assert.equal(paidOnlyModel.reason, "model_not_allowlisted");

assert.equal(shouldUseEinsteinGpu({ mode: "general", deepTutorTask: true }), false);
assert.equal(shouldUseEinsteinGpu({ mode: "teach" }), false);
assert.equal(shouldUseEinsteinGpu({ mode: "teach", deepTutorTask: true }), true);
assert.equal(shouldUseEinsteinGpu({ mode: "teach", structuredTutorTask: true }), true);
assert.equal(shouldUseEinsteinGpu({ mode: "teach", tutorResponseStyle: "worked_solution" }), true);

const request = buildEinsteinGpuChatRequest({
  config,
  messages: [
    { role: "system", content: "You are Einstein, an adaptive tutor." },
    { role: "user", content: "Explain why fractions need a common denominator." },
  ],
  maxTokens: 5000,
  reasoningEffort: "medium",
});
assert.equal(
  request.url,
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
);
assert.equal(request.init.method, "POST");
assert.equal(request.init.headers.Authorization, `Bearer ${apiToken}`);
const requestBody = JSON.parse(request.init.body);
assert.equal(requestBody.model, EINSTEIN_GPU_DEFAULT_MODEL);
assert.equal(requestBody.max_tokens, 2800);
assert.equal(requestBody.reasoning_effort, "medium");
assert.equal(requestBody.stream, false);

assert.throws(
  () => buildEinsteinGpuChatRequest({ config: disabledByDefault, messages: [{ role: "user", content: "test" }] }),
  /not enabled/,
);
assert.throws(
  () => buildEinsteinGpuChatRequest({ config, model: "@cf/moonshotai/kimi-k2.6", messages: [{ role: "user", content: "test" }] }),
  /not on the zero-cost model allowlist/,
);

console.log("Einstein GPU R1 validation passed: disabled-by-default, explicit free-plan guard, model allowlist, Tutor-only routing, bounded request size and secure Cloudflare request construction.");
