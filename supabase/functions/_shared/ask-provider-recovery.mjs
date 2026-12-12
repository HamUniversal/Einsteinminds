/* Bounded provider recovery for Ask Einstein.
 * Retries only transient transport/status failures and unusable completions.
 * It never changes provider selection, quota, learner state, or routing flags.
 */
const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

function abortError(signal) {
  return signal && signal.reason instanceof Error
    ? signal.reason
    : new DOMException("The provider request was aborted.", "AbortError");
}

function waitForRetry(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(abortError(signal));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function validateChatCompletionPayload(payload) {
  const choice = Array.isArray(payload?.choices) ? payload.choices[0] : null;
  const content = choice?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    return { valid: false, reason: "empty_or_missing_content" };
  }
  if (choice?.finish_reason === "length") {
    return { valid: false, reason: "truncated_completion" };
  }
  const visible = content
    .replace(/⟦EM_STATE⟧[\s\S]*?⟦\/EM_STATE⟧/g, "")
    .trim();
  if (!visible) return { valid: false, reason: "missing_learner_facing_content" };
  return { valid: true, reason: "usable_completion" };
}

export async function validateChatCompletionResponse(response) {
  if (!response || response.ok !== true || typeof response.clone !== "function") {
    return { valid: false, reason: "invalid_http_response" };
  }
  try {
    const payload = await response.clone().json();
    return validateChatCompletionPayload(payload);
  } catch {
    return { valid: false, reason: "invalid_json_payload" };
  }
}

/**
 * @param {() => Promise<Response>} request
 * @param {{signal?: AbortSignal, maxAttempts?: number, retryDelayMs?: number,
 *   validateResponse?: (response: Response) => Promise<{valid:boolean,reason?:string}>}} options
 */
export async function requestWithBoundedRecovery(request, options = {}) {
  if (typeof request !== "function") throw new TypeError("A provider request function is required.");
  const signal = options.signal;
  const maxAttempts = Math.max(1, Math.min(2, Math.floor(Number(options.maxAttempts) || 2)));
  const retryDelayMs = Math.max(0, Math.min(1000, Math.floor(Number(options.retryDelayMs) || 250)));
  const validateResponse = options.validateResponse || validateChatCompletionResponse;
  let lastResponse = null;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (signal?.aborted) throw abortError(signal);
    try {
      const response = await request(attempt);
      lastResponse = response;
      lastError = null;
      const retryableStatus = RETRYABLE_STATUSES.has(Number(response?.status));
      let unusable = false;
      if (response?.ok === true) {
        const validation = await validateResponse(response);
        unusable = validation?.valid !== true;
      }
      const shouldRetry = attempt < maxAttempts && (retryableStatus || unusable);
      if (!shouldRetry) return response;
      const delay = response?.status === 429 ? Math.min(750, retryDelayMs * 2) : retryDelayMs;
      await waitForRetry(delay, signal);
    } catch (error) {
      lastError = error;
      if (signal?.aborted || attempt >= maxAttempts) throw error;
      await waitForRetry(retryDelayMs, signal);
    }
  }
  if (lastError) throw lastError;
  if (lastResponse) return lastResponse;
  throw new Error("Provider recovery ended without a response.");
}
