/**
 * Select a conservative Tutor capacity fallback.
 * Only the deep 120B model may step down to the already configured 20B model.
 * Capacity pressure on the 20B model must never escalate to the 120B model.
 */
export function selectTutorCapacityFallbackModel(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { modelUsed, economicalModel, deepModel, availableModels } = input;
  if (typeof modelUsed !== "string" ||
      typeof economicalModel !== "string" ||
      typeof deepModel !== "string" ||
      !Array.isArray(availableModels)) return null;
  if (modelUsed !== deepModel || !availableModels.includes(economicalModel)) return null;
  return economicalModel;
}

/**
 * Permit one retry only when the provider explicitly supplies a short Retry-After.
 * Longer throttles are returned as no-retry so the route fails closed rather than
 * holding a learner request open or creating repeated provider pressure.
 */
export function getTutorCapacityRetryDelayMs(retryAfter, nowMs = Date.now()) {
  if (typeof retryAfter !== "string" || !retryAfter.trim() || !Number.isFinite(nowMs)) return 0;
  const value = retryAfter.trim();
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    if (seconds <= 0 || seconds > 2) return 0;
    return Math.ceil(seconds * 1000);
  }
  const retryAt = Date.parse(value);
  if (!Number.isFinite(retryAt)) return 0;
  const delayMs = retryAt - nowMs;
  return delayMs > 0 && delayMs <= 2000 ? Math.ceil(delayMs) : 0;
}
