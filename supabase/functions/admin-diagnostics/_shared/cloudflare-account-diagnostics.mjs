const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
const MODEL_ID = "@cf/deepgram/aura-2-en";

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

function successRecord(body) {
  return isRecord(body) && body.success === true && isRecord(body.result);
}

function matchesAura2(result) {
  const id = String(result?.model_id || result?.id || "");
  return id === MODEL_ID || id === "deepgram/aura-2-en";
}

export async function checkCloudflareAccountBinding({
  accountId = "",
  token = "",
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
} = {}) {
  accountId = String(accountId || "").trim();
  token = String(token || "").trim();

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
  const accountBase = CLOUDFLARE_API + "/accounts/" + encodeURIComponent(accountId);

  try {
    const { response, body } = await readJson(fetchImpl, accountBase, token, timeoutMs);
    if (response.ok && successRecord(body)) {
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
    if (response.status === 401) {
      return result("fail", "Cloudflare rejected the configured API token during account lookup.");
    }
    if (response.status !== 403 && response.status !== 404) {
      return result("fail", "Cloudflare account lookup failed with HTTP " + response.status + ".");
    }
  } catch {
    return result("fail", "Cloudflare account identity lookup could not be completed.");
  }

  // Account Details needs account metadata permission. A token scoped only to
  // Workers AI may lack it, so continue with model-specific read-only checks.
  const modelUrl = accountBase + "/ai/models/@cf/deepgram/aura-2-en";
  try {
    const { response, body } = await readJson(fetchImpl, modelUrl, token, timeoutMs);
    if (response.ok && successRecord(body)) {
      if (!matchesAura2(body.result)) {
        return result("fail", "Cloudflare returned model metadata that did not match the expected Ask voice model.");
      }
      return result(
        "warn",
        "Workers AI access to " + MODEL_ID + " is verified for account reference SHA-256 prefix " +
          accountRef +
          ", but account-name lookup is not permitted. AI model access is confirmed; branded account ownership still needs an account-details readback.",
      );
    }
    if (response.status === 401) {
      return result("fail", "Cloudflare rejected the configured API token for Workers AI model metadata.");
    }
    if (response.status === 403) {
      return result("fail", "Cloudflare denied Workers AI model metadata. Check Workers AI Read or Workers AI Metadata Read permission for the configured account.");
    }
    if (response.status !== 404) {
      return result("fail", "Cloudflare model metadata verification failed with HTTP " + response.status + ".");
    }
  } catch {
    return result("fail", "Cloudflare model metadata verification could not be completed.");
  }

  // Distinguish an unavailable single-model detail lookup from an account
  // that cannot list the model at all.
  const searchUrl = accountBase + "/ai/models/search?search=" +
    encodeURIComponent("aura-2-en") + "&per_page=20";
  let modelSearchStatus = 0;
  try {
    const { response, body } = await readJson(fetchImpl, searchUrl, token, timeoutMs);
    modelSearchStatus = response.status;
    if (response.ok && body?.success === true && Array.isArray(body.result)) {
      if (body.result.some(item => isRecord(item) && matchesAura2(item))) {
        return result(
          "warn",
          "Workers AI model search confirms access to " + MODEL_ID +
            " for account reference SHA-256 prefix " + accountRef +
            ", although the single-model metadata route returned 404 and account-name lookup is not permitted. Confirm the Cloudflare account name separately.",
        );
      }
    }
  } catch {
    modelSearchStatus = 0;
  }

  // Cloudflare has separate verification endpoints for user-owned and
  // account-owned API tokens. Record only active/not-active; never expose IDs.
  let userTokenActive = false;
  let accountTokenActive = false;
  try {
    const { response, body } = await readJson(
      fetchImpl,
      CLOUDFLARE_API + "/user/tokens/verify",
      token,
      timeoutMs,
    );
    userTokenActive = response.ok && body?.success === true && body?.result?.status === "active";
  } catch {}
  try {
    const { response, body } = await readJson(
      fetchImpl,
      accountBase + "/tokens/verify",
      token,
      timeoutMs,
    );
    accountTokenActive = response.ok && body?.success === true && body?.result?.status === "active";
  } catch {}

  if (accountTokenActive) {
    return result(
      "fail",
      "The Cloudflare API token is active for the configured account, but Workers AI model access was not found (model detail HTTP 404; model search HTTP " +
        (modelSearchStatus || "unavailable") +
        "). Add Workers AI Read or Workers AI Metadata Read to this account token, then rerun the check. Account reference SHA-256 prefix: " +
        accountRef + ".",
    );
  }
  if (userTokenActive) {
    return result(
      "fail",
      "The Cloudflare user API token is active, but the configured account reference did not expose the Ask voice model (model detail HTTP 404; model search HTTP " +
        (modelSearchStatus || "unavailable") +
        "). The account ID may refer to a different Cloudflare account, or the user token may not have Workers AI Read/Metadata Read access to it. Verify account membership and token scope. Account reference SHA-256 prefix: " +
        accountRef + ".",
    );
  }
  if (modelSearchStatus === 401 || modelSearchStatus === 403) {
    return result(
      "fail",
      "Cloudflare denied Workers AI model search (HTTP " + modelSearchStatus +
        "). The token is not confirmed as active for the configured account. Check whether it is user-owned or account-owned and whether it has Workers AI Read/Metadata Read permission.",
    );
  }

  return result(
    "fail",
    "Cloudflare could not verify this token as active for either a user or the configured account, and the Ask voice model was not found. The token may be expired, revoked, or paired with the wrong account reference. No credential values were returned.",
  );
}
