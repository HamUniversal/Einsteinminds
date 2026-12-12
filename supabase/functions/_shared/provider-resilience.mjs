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
