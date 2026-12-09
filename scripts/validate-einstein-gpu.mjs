import assert from "node:assert/strict";
import {
  buildEinsteinGpuChatRequest,
  EINSTEIN_GPU_DEFAULT_MODEL,
  resolveEinsteinGpuConfig,
  shouldUseEinsteinGpu,
} from "../supabase/functions/_shared/einstein-gpu.mjs";

const accountId = "0123456789abcdef0123456789abcdef";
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
});
assert.equal(missingCredentials.enabled, false);
assert.equal(missingCredentials.reason, "invalid_account_id");

const config = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  accountId,
  apiToken,
});
assert.equal(config.enabled, true);
assert.equal(config.reason, "ready");
assert.equal(config.model, EINSTEIN_GPU_DEFAULT_MODEL);

const invalidAccount = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
  accountId: "not-an-account-id",
  apiToken,
});
assert.equal(invalidAccount.enabled, false);

const paidOnlyModel = resolveEinsteinGpuConfig({
  enabled: "true",
  freePlanConfirmed: "true",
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
