/**
 * Select a conservative fallback after a provider capacity response.
 * Never escalate from the economical model to a larger model when capacity
 * is already constrained. Return null when there is no safe downgrade.
 */
export function selectTutorCapacityFallbackModel({
  modelUsed,
  economicalModel,
  deepModel,
  availableModels,
}) {
  if (typeof modelUsed !== "string" ||
      typeof economicalModel !== "string" ||
      typeof deepModel !== "string" ||
      !Array.isArray(availableModels)) {
    return null;
  }
  if (modelUsed !== deepModel || !availableModels.includes(economicalModel)) {
    return null;
  }
  return economicalModel;
}
