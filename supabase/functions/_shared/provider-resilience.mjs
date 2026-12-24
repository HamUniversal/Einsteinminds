export async function requestProviderSafely(request) {
  try {
    const response = await request();
    if (!response || typeof response.json !== "function") {
      return { response: null, error: "invalid_response_object" };
    }
    return { response, error: "" };
  } catch {
    return { response: null, error: "network_error" };
  }
}

export async function parseProviderCompletion(response, maximumLength = 18000) {
  if (!response || typeof response.json !== "function") {
    return { payload: null, reply: "", error: "malformed_json" };
  }
  try {
    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content;
    const reply = typeof content === "string"
      ? content.trim().slice(0, Math.max(1, Number(maximumLength) || 18000))
      : "";
    return {
      payload,
      reply,
      error: reply ? "" : "empty_completion",
    };
  } catch {
    return { payload: null, reply: "", error: "malformed_json" };
  }
}

export function hasLearnerFacingReply(providerText, cleanReply) {
  if (typeof providerText !== "string" || !providerText.trim() || typeof cleanReply !== "function") {
    return false;
  }
  try {
    const learnerText = cleanReply(providerText);
    return typeof learnerText === "string" && learnerText.trim().length > 0;
  } catch {
    return false;
  }
}

const PROVIDER_RATE_LIMIT_HEADERS = Object.freeze([
  "retry-after",
  "x-ratelimit-limit-requests",
  "x-ratelimit-remaining-requests",
  "x-ratelimit-reset-requests",
  "x-ratelimit-limit-tokens",
  "x-ratelimit-remaining-tokens",
  "x-ratelimit-reset-tokens",
]);

/**
 * Read only Groq's documented rate-limit headers for controlled diagnostics.
 * Values are bounded; request bodies, response bodies and credentials are never included.
 */
export function readProviderRateLimitMetadata(response) {
  if (!response || typeof response.headers?.get !== "function") return null;
  const metadata = {};
  for (const header of PROVIDER_RATE_LIMIT_HEADERS) {
    const value = response.headers.get(header);
    if (typeof value === "string" && value.trim()) {
      metadata[header] = value.trim().slice(0, 80);
    }
  }
  return Object.keys(metadata).length ? metadata : null;
}
