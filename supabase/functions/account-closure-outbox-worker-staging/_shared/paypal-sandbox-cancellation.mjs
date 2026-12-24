/**
 * Strict sandbox-only PayPal subscription cancellation.
 *
 * This adapter can never send requests to api-m.paypal.com. It verifies the
 * external subscription's custom_id and plan_id against the synthetic Auth
 * owner and configured sandbox plan before cancelling, then reads the status
 * again and reports success only after PayPal returns CANCELLED.
 */
const PAYPAL_SANDBOX_API = "https://api-m.sandbox.paypal.com";
const SUBSCRIPTION_ID = /^I-[A-Z0-9]+$/i;
const AUTH_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAYPAL_PLAN_ID = /^P-[A-Z0-9]+$/i;
const CANCELLABLE_STATUSES = new Set([
  "APPROVAL_PENDING",
  "APPROVED",
  "ACTIVE",
  "SUSPENDED",
  "PAYMENT_FAILED",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(code, extra = {}) {
  return { ok: false, code, provider: "paypal-sandbox", ...extra };
}

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    throw new Error("crypto_unavailable");
  }
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function jsonBody(response) {
  try {
    const body = await response.json();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

function transient(status) {
  return status === 408 || status === 429 || status >= 500;
}

async function providerRequest(fetchImpl, url, options) {
  try {
    return { response: await fetchImpl(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) }), error: "" };
  } catch {
    return { response: null, error: "paypal_network_error" };
  }
}

/**
 * @param {{
 *   env: (name: string) => string | undefined,
 *   subscriptionId: string,
 *   ownerUserId: string,
 *   planKey: "monthly" | "yearly",
 *   fetchImpl?: typeof fetch
 * }} input
 */
export async function cancelPayPalSandboxSubscription(input = {}) {
  if (!isRecord(input) || typeof input.env !== "function") return fail("paypal_adapter_input_invalid");

  const env = input.env;
  if (env("PAYPAL_MODE") !== "sandbox") return fail("paypal_sandbox_mode_required");

  const subscriptionId = input.subscriptionId;
  const ownerUserId = input.ownerUserId;
  const planKey = input.planKey;
  if (typeof subscriptionId !== "string" || !SUBSCRIPTION_ID.test(subscriptionId)
    || typeof ownerUserId !== "string" || !AUTH_USER_ID.test(ownerUserId)
    || !["monthly", "yearly"].includes(planKey)) {
    return fail("paypal_synthetic_subscription_reference_invalid");
  }

  const clientId = env("PAYPAL_CLIENT_ID") || "";
  const clientSecret = env("PAYPAL_CLIENT_SECRET") || "";
  const expectedPlanId = env(planKey === "monthly" ? "PAYPAL_PLAN_MONTHLY_ID" : "PAYPAL_PLAN_YEARLY_ID") || "";
  if (!clientId || !clientSecret || !PAYPAL_PLAN_ID.test(expectedPlanId)) {
    return fail("paypal_sandbox_credentials_or_plan_missing");
  }

  const fetchImpl = typeof input.fetchImpl === "function" ? input.fetchImpl : globalThis.fetch;
  if (typeof fetchImpl !== "function") return fail("paypal_fetch_unavailable");

  let subscriptionHash;
  let planHash;
  try {
    [subscriptionHash, planHash] = await Promise.all([
      sha256Hex(subscriptionId),
      sha256Hex(expectedPlanId),
    ]);
  } catch {
    return fail("paypal_evidence_hash_unavailable");
  }

  let basicAuthorization;
  try {
    basicAuthorization = "Basic " + btoa(clientId + ":" + clientSecret);
  } catch {
    return fail("paypal_sandbox_credentials_invalid");
  }

  const tokenAttempt = await providerRequest(fetchImpl, PAYPAL_SANDBOX_API + "/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: basicAuthorization,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
  });
  if (!tokenAttempt.response) return fail(tokenAttempt.error);
  if (!tokenAttempt.response.ok) {
    return fail(transient(tokenAttempt.response.status) ? "paypal_oauth_temporarily_unavailable" : "paypal_oauth_rejected");
  }
  const tokenBody = await jsonBody(tokenAttempt.response);
  const accessToken = typeof tokenBody?.access_token === "string" ? tokenBody.access_token : "";
  if (!accessToken || accessToken.length > 8192) return fail("paypal_oauth_response_invalid");

  const subscriptionUrl = PAYPAL_SANDBOX_API + "/v1/billing/subscriptions/" + encodeURIComponent(subscriptionId);
  const getSubscription = async () => {
    const attempt = await providerRequest(fetchImpl, subscriptionUrl, {
      method: "GET",
      headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
    });
    if (!attempt.response) return fail(attempt.error);
    if (!attempt.response.ok) {
      return fail(transient(attempt.response.status) ? "paypal_subscription_lookup_temporarily_unavailable" : "paypal_subscription_lookup_rejected");
    }
    const body = await jsonBody(attempt.response);
    if (!body || body.id !== subscriptionId
      || body.custom_id !== ownerUserId
      || body.plan_id !== expectedPlanId
      || typeof body.status !== "string") {
      return fail("paypal_subscription_owner_or_plan_mismatch");
    }
    return { ok: true, status: body.status.toUpperCase() };
  };

  const before = await getSubscription();
  if (!before.ok) return before;
  if (before.status === "CANCELLED" || before.status === "EXPIRED") {
    return {
      ok: true,
      provider: "paypal-sandbox",
      subscriptionSha256: subscriptionHash,
      planSha256: planHash,
      planKey,
      statusBefore: before.status,
      statusAfter: before.status,
      cancelAttempted: false,
      alreadyInactive: true,
    };
  }
  if (!CANCELLABLE_STATUSES.has(before.status)) return fail("paypal_subscription_status_not_cancellable");

  const cancelAttempt = await providerRequest(fetchImpl, subscriptionUrl + "/cancel", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ reason: "Einstein Minds account closure requested" }),
  });
  if (!cancelAttempt.response) return fail(cancelAttempt.error, { cancelAttempted: true });
  if (cancelAttempt.response.status !== 204) {
    return fail(transient(cancelAttempt.response.status) ? "paypal_cancel_temporarily_unavailable" : "paypal_cancel_rejected", {
      cancelAttempted: true,
      providerStatus: cancelAttempt.response.status,
    });
  }

  const after = await getSubscription();
  if (!after.ok) return fail(after.code, { cancelAttempted: true, cancellationAccepted: true });
  if (after.status !== "CANCELLED") {
    return fail("paypal_cancellation_not_verified", {
      cancelAttempted: true,
      cancellationAccepted: true,
      statusBefore: before.status,
      statusAfter: after.status,
    });
  }

  return {
    ok: true,
    provider: "paypal-sandbox",
    subscriptionSha256: subscriptionHash,
    planSha256: planHash,
    planKey,
    statusBefore: before.status,
    statusAfter: after.status,
    cancelAttempted: true,
    alreadyInactive: false,
  };
}
