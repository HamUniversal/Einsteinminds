/**
 * Optional zero-cost GPU inference adapter for Ask Einstein Tutor.
 *
 * Cloudflare Workers AI runs open models on serverless GPUs. This adapter
 * remains disabled unless an administrator explicitly enables it AND
 * confirms that the Cloudflare account is on the Workers Free plan.
 *
 * The free-plan check is an operator attestation, not a remote billing-plan
 * verification. Never set it on a paid Workers account.
 */
export const EINSTEIN_GPU_DEFAULT_MODEL = "@cf/openai/gpt-oss-20b";

const EINSTEIN_GPU_ALLOWED_MODELS = new Set([
  "@cf/openai/gpt-oss-20b",
  "@cf/openai/gpt-oss-120b",
]);

const CLOUDFLARE_ACCOUNT_ID_PATTERN = /^[a-f0-9]{32}$/i;

const EINSTEIN_GPU_PILOT_COMMAND = "RUN EINSTEIN GPU PILOT BENCHMARK";

/**
 * Accept the exact pilot command both alone and after the Ask client’s
 * optional "Learner goals ... User request:" personalization prefix.
 */
export function isEinsteinGpuPilotCommand(value) {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === EINSTEIN_GPU_PILOT_COMMAND) return true;
  const userRequestMarker = "USER REQUEST:";
  const markerIndex = normalized.lastIndexOf(userRequestMarker);
  return markerIndex >= 0 &&
    normalized.slice(markerIndex + userRequestMarker.length).trim() === EINSTEIN_GPU_PILOT_COMMAND;
}

export function resolveEinsteinGpuConfig(env = {}) {
  const enabledFlag = env.enabled === "true";
  const freePlanConfirmed = env.freePlanConfirmed === "true";
  const benchmarkApproved = env.benchmarkApproved === "true";
  const pilotEnabled = env.pilotEnabled === "true";
  const isAdmin = env.isAdmin === true;
  const accountId = String(env.accountId || "").trim();
  const apiToken = String(env.apiToken || "").trim();
  const requestedModel = String(env.model || EINSTEIN_GPU_DEFAULT_MODEL).trim();
  const modelAllowed = EINSTEIN_GPU_ALLOWED_MODELS.has(requestedModel);
  let reason = "ready";

  if (!enabledFlag) reason = "disabled";
  else if (!freePlanConfirmed) reason = "free_plan_not_confirmed";
  else if (!CLOUDFLARE_ACCOUNT_ID_PATTERN.test(accountId)) reason = "invalid_account_id";
  else if (!apiToken) reason = "missing_api_token";
  else if (!modelAllowed) reason = "model_not_allowlisted";
  else if (!benchmarkApproved) {
    if (pilotEnabled && isAdmin) reason = "admin_pilot";
    else reason = pilotEnabled ? "pilot_admin_only" : "benchmark_not_approved";
  }

  return {
    enabled: reason === "ready" || reason === "admin_pilot",
    pilot: reason === "admin_pilot",
    reason,
    accountId: CLOUDFLARE_ACCOUNT_ID_PATTERN.test(accountId) ? accountId : "",
    apiToken: apiToken,
    model: modelAllowed ? requestedModel : EINSTEIN_GPU_DEFAULT_MODEL,
  };
}

/**
 * @param {{
 *   mode?: string,
 *   deepTutorTask?: boolean,
 *   structuredTutorTask?: boolean,
 *   tutorResponseStyle?: string
 * }} options
 */
export function shouldUseEinsteinGpu(options = {}) {
  const {
    mode = "",
    deepTutorTask = false,
    structuredTutorTask = false,
    tutorResponseStyle = "adaptive",
  } = options;
  return mode === "teach" && (
    deepTutorTask === true ||
    structuredTutorTask === true ||
    tutorResponseStyle === "worked_solution"
  );
}

/**
 * @param {{
 *   config?: { enabled: boolean, accountId: string, apiToken: string, model: string },
 *   model?: string,
 *   messages?: Array<{ role: string, content: string }>,
 *   maxTokens?: number,
 *   reasoningEffort?: string
 * }} options
 */
export function buildEinsteinGpuChatRequest(options = {}) {
  const {
    config,
    model = config?.model,
    messages = [],
    maxTokens = 1000,
    reasoningEffort = "low",
  } = options;
  if (!config?.enabled) {
    throw new Error("Einstein GPU inference is not enabled.");
  }
  if (!CLOUDFLARE_ACCOUNT_ID_PATTERN.test(String(config.accountId || ""))) {
    throw new Error("Einstein GPU account configuration is invalid.");
  }
  if (!String(config.apiToken || "").trim()) {
    throw new Error("Einstein GPU credentials are not configured.");
  }
  if (!EINSTEIN_GPU_ALLOWED_MODELS.has(model)) {
    throw new Error("Einstein GPU model is not on the zero-cost model allowlist.");
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Einstein GPU requires a non-empty messages array.");
  }

  const boundedMaxTokens = Math.max(128, Math.min(2800, Math.floor(Number(maxTokens) || 1000)));
  const body = {
    model,
    messages,
    temperature: 0.25,
    max_tokens: boundedMaxTokens,
    top_p: 0.9,
    stream: false,
    ...(model.startsWith("@cf/openai/gpt-oss-")
      ? { reasoning_effort: reasoningEffort === "medium" ? "medium" : "low" }
      : {}),
  };

  return {
    url: `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/v1/chat/completions`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiToken}`,
      },
      body: JSON.stringify(body),
    },
  };
}
