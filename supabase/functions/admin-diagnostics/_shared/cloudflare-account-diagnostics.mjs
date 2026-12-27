const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function accountReference(accountId) {
  const bytes = new TextEncoder().encode(accountId);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

async function readJson(fetchImpl, url, token, timeoutMs) {
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

export async function checkCloudflareAccountBinding({
  env = (_name = "") => "",
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
} = {}) {
  const accountId = String(env("CLOUDFLARE_ACCOUNT_ID") || "").trim();
  const token = String(env("CLOUDFLARE_AI_API_TOKEN") || "").trim();

  const result = (status, detail) => ({
    id: "cloudflare",
    label: "Cloudflare Workers AI account",
    status,
    detail,
  });

  if (!accountId || !token) {
    const missing = [
      !accountId ? "CLOUDFLARE_ACCOUNT_ID" : "",
      !token ? "CLOUDFLARE_AI_API_TOKEN" : "",
    ].filter(Boolean);
    return result("fail", "Missing server configuration: " + missing.join(", ") + ".");
  }
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    return result("fail", "The configured Cloudflare account reference is not a valid 32-character account ID.");
  }
  if (typeof fetchImpl !== "function") {
    return result("fail", "The Cloudflare diagnostic HTTP client is unavailable.");
  }

  const accountRef = await accountReference(accountId);
  const accountUrl = CLOUDFLARE_API + "/accounts/" + encodeURIComponent(accountId);
  try {
    const { response, body } = await readJson(fetchImpl, accountUrl, token, timeoutMs);
    if (response.ok && body?.success === true && isRecord(body.result)) {
      const returnedId = String(body.result.id || "").toLowerCase();
      const name = String(body.result.name || "").trim();
      if (returnedId !== accountId.toLowerCase() || !name) {
        return result("fail", "Cloudflare returned account details that did not match the configured account reference.");
      }
      return result(
        "pass",
        "Cloudflare account identity verified: " + name +
          ". Account reference SHA-256 prefix: " + accountRef +
          ". The raw account ID and API token are not returned.",
      );
    }

    if (response.status !== 403) {
      if (response.status === 401) {
        return result("fail", "Cloudflare rejected the configured API token. No credential values were returned.");
      }
      return result("fail", "Cloudflare account identity lookup failed with HTTP " + response.status + ".");
    }
  } catch {
    return result("fail", "Cloudflare account identity lookup could not be completed.");
  }

  // Account Details requires an account-metadata permission. A Workers AI
  // token may be correctly scoped to AI but intentionally lack that permission.
  // The model metadata read is non-billable and proves access to the exact
  // account/model used by Ask voice without sending prompts or synthesizing audio.
  const modelUrl = CLOUDFLARE_API + "/accounts/" + encodeURIComponent(accountId) +
    "/ai/models/@cf/deepgram/aura-2-en";
  try {
    const { response, body } = await readJson(fetchImpl, modelUrl, token, timeoutMs);
    if (response.ok && body?.success === true) {
      return result(
        "warn",
        "The token can read the Ask voice Workers AI model for account reference SHA-256 prefix " +
          accountRef +
          ", but Cloudflare denied account-name lookup. AI access is verified; branded account ownership still needs an account-details readback.",
      );
    }
    if (response.status === 401 || response.status === 403) {
      return result("fail", "Cloudflare denied both account details and the Ask voice model metadata read. Check token validity, account scope and Workers AI Read permission.");
    }
    return result("fail", "Cloudflare model metadata verification failed with HTTP " + response.status + ".");
  } catch {
    return result("fail", "Cloudflare model metadata verification could not be completed.");
  }
}
