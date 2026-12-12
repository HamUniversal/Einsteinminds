/* Bounded provider recovery and narrow answer-integrity checks for Ask Einstein.
 * Retries only transient transport/status failures and unusable completions.
 * Never changes provider selection, quota, learner state, or routing flags.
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

function isClearlyPresentedAsAnError(sentence) {
  return /\b(?:mistake|incorrect|incorrectly|wrong|wrongly|mistakenly|false|not true|not correct|isn't correct|is not correct|rather than|instead of|do not write|don't write|avoid writing)\b/i.test(sentence);
}

/**
 * Deterministically checks only simple integer equalities that can be evaluated
 * without interpreting general algebra or natural-language claims.
 */
export function validateSimpleIntegerArithmetic(content) {
  if (typeof content !== "string") return { valid: true, checked: 0, reason: "no_text" };
  const equality = /(?<![\w.])(-?\d{1,9})\s*([+−\-*×])\s*(-?\d{1,9})\s*=\s*(-?\d{1,12})(?![\w]|\.\d)/g;
  let checked = 0;
  for (const match of content.matchAll(equality)) {
    const before = content.slice(Math.max(0, match.index - 140), match.index);
    const sentence = before.split(/[.!?\n]/).pop() || "";
    if (isClearlyPresentedAsAnError(sentence)) continue;

    const left = BigInt(match[1]);
    const right = BigInt(match[3]);
    const actual = BigInt(match[4]);
    let expected;
    switch (match[2]) {
      case "+": expected = left + right; break;
      case "-":
      case "−": expected = left - right; break;
      case "*":
      case "×": expected = left * right; break;
      default: continue;
    }
    checked += 1;
    if (expected !== actual) {
      return { valid: false, reason: "integer_arithmetic_contradiction", checked, mismatch: true };
    }
  }
  return { valid: true, reason: checked ? "integer_arithmetic_verified" : "no_simple_integer_equalities", checked };
}

/**
 * Checks equivalence statements between two explicit, non-zero-denominator
 * integer fractions. It deliberately does not infer or verify arbitrary
 * fraction addition, algebra, percentages, or symbolic expressions.
 */
export function validateFractionEquivalences(content) {
  if (typeof content !== "string") return { valid: true, checked: 0, reason: "no_text" };
  const equality = /(?<![\w.])(\d{1,9})\s*\/\s*(\d{1,9})\s*=\s*(\d{1,9})\s*\/\s*(\d{1,9})(?![\w]|\.\d)/g;
  let checked = 0;
  for (const match of content.matchAll(equality)) {
    const before = content.slice(Math.max(0, match.index - 140), match.index);
    const sentence = before.split(/[.!?\n]/).pop() || "";
    if (isClearlyPresentedAsAnError(sentence)) continue;

    const a = BigInt(match[1]), b = BigInt(match[2]);
    const c = BigInt(match[3]), d = BigInt(match[4]);
    if (b === 0n || d === 0n) {
      return { valid: false, reason: "zero_fraction_denominator", checked, mismatch: true };
    }
    checked += 1;
    if (a * d !== c * b) {
      return { valid: false, reason: "fraction_equivalence_contradiction", checked, mismatch: true };
    }
  }
  return { valid: true, reason: checked ? "fraction_equivalences_verified" : "no_fraction_equivalences", checked };
}

export function validateChatCompletionPayload(payload, options = {}) {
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

  if (options.verifyMath === true) {
    const arithmetic = validateSimpleIntegerArithmetic(visible);
    if (!arithmetic.valid) return arithmetic;
    const fractions = validateFractionEquivalences(visible);
    if (!fractions.valid) return fractions;
  }
  return { valid: true, reason: "usable_completion" };
}

export async function validateChatCompletionResponse(response, options = {}) {
  if (!response || response.ok !== true || typeof response.clone !== "function") {
    return { valid: false, reason: "invalid_http_response" };
  }
  try {
    const payload = await response.clone().json();
    return validateChatCompletionPayload(payload, options);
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
