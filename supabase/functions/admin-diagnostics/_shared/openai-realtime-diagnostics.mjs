const OPENAI_API = "https://api.openai.com/v1";

export async function checkOpenAIRealtimeBinding({
  apiKey = "",
  model = "gpt-realtime-2.1",
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
} = {}) {
  const key = String(apiKey || "").trim();
  const safeModel = String(model || "").trim();
  const result = (status, detail) => ({
    id: "openai-realtime",
    label: "OpenAI Realtime voice",
    status,
    detail,
  });

  if (!key) return result("fail", "OPENAI_API_KEY is not configured in the Edge Function environment.");
  if (!/^[a-zA-Z0-9._-]{2,120}$/.test(safeModel)) {
    return result("fail", "The configured OpenAI Realtime model identifier is invalid.");
  }
  if (typeof fetchImpl !== "function") return result("fail", "The OpenAI diagnostic HTTP client is unavailable.");

  try {
    const response = await fetchImpl(OPENAI_API + "/models/" + encodeURIComponent(safeModel), {
      method: "GET",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json().catch(() => null);
    if (response.ok && body && body.id === safeModel) {
      return result(
        "pass",
        "OpenAI accepted the server key and confirmed access to " + safeModel +
          ". This verifies model access only; organization retention controls and project-level ZDR/MAM settings are not queried.",
      );
    }
    if (response.status === 401 || response.status === 403) {
      return result("fail", "OpenAI rejected the configured API key or denied access to the Realtime model.");
    }
    if (response.status === 404) {
      return result("fail", "OpenAI could not find or expose the configured Realtime model to this project.");
    }
    return result("fail", "OpenAI Realtime model metadata check failed with HTTP " + response.status + ".");
  } catch {
    return result("fail", "Could not reach the OpenAI API within the diagnostic time limit.");
  }
}
