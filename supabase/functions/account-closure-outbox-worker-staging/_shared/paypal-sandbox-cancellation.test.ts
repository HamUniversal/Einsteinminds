import { cancelPayPalSandboxSubscription } from "./paypal-sandbox-cancellation.mjs";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const SUBSCRIPTION = "I-TEST123456";
const MONTHLY_PLAN = "P-TESTMONTHLY";
const SANDBOX = "https://api-m.sandbox.paypal.com";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function env(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    PAYPAL_MODE: "sandbox",
    PAYPAL_CLIENT_ID: "sandbox-client-id",
    PAYPAL_CLIENT_SECRET: "sandbox-client-secret",
    PAYPAL_PLAN_MONTHLY_ID: MONTHLY_PLAN,
    PAYPAL_PLAN_YEARLY_ID: "P-TESTYEARLY",
    ...overrides,
  };
  return (name: string) => values[name];
}

function paypalSubscription(status: string, owner = OWNER, plan = MONTHLY_PLAN) {
  return new Response(JSON.stringify({
    id: SUBSCRIPTION,
    custom_id: owner,
    plan_id: plan,
    status,
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function tokenResponse() {
  return new Response(JSON.stringify({ access_token: "sandbox-access-token" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function sequenceFetch(responses: Response[]) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let cursor = 0;
  const fetchImpl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    const response = responses[cursor++];
    if (!response) throw new Error("unexpected_extra_provider_request");
    return response;
  };
  return { fetchImpl, calls };
}

Deno.test("PayPal adapter fails closed without explicit sandbox mode and sends no request", async () => {
  let calls = 0;
  const result = await cancelPayPalSandboxSubscription({
    env: env({ PAYPAL_MODE: "live" }),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: async () => {
      calls++;
      return new Response(null, { status: 500 });
    },
  });
  assert(!result.ok && result.code === "paypal_sandbox_mode_required", "Live mode must be rejected.");
  assert(calls === 0, "No provider request may be sent outside explicit sandbox mode.");
});

Deno.test("PayPal adapter requires sandbox credentials and mapped plan before OAuth", async () => {
  for (const settings of [
    { PAYPAL_CLIENT_ID: "" },
    { PAYPAL_CLIENT_SECRET: "" },
    { PAYPAL_PLAN_MONTHLY_ID: "" },
  ]) {
    let calls = 0;
    const result = await cancelPayPalSandboxSubscription({
      env: env(settings),
      subscriptionId: SUBSCRIPTION,
      ownerUserId: OWNER,
      planKey: "monthly",
      fetchImpl: async () => {
        calls++;
        return tokenResponse();
      },
    });
    assert(!result.ok && result.code === "paypal_sandbox_credentials_or_plan_missing", "Missing sandbox configuration must be blocked.");
    assert(calls === 0, "Missing credentials/plan must stop before OAuth.");
  }
});

Deno.test("PayPal adapter cancels only a matching synthetic sandbox subscription and verifies status after", async () => {
  const sequence = sequenceFetch([
    tokenResponse(),
    paypalSubscription("ACTIVE"),
    new Response(null, { status: 204 }),
    paypalSubscription("CANCELLED"),
  ]);
  const result = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });

  assert(result.ok, "A verified sandbox cancellation should succeed.");
  assert(result.provider === "paypal-sandbox", "The evidence provider must be explicitly sandbox.");
  assert(result.statusBefore === "ACTIVE" && result.statusAfter === "CANCELLED", "Remote status must be verified before and after cancellation.");
  assert(result.cancelAttempted === true, "The active sandbox subscription should be cancelled.");
  assert(sequence.calls.length === 4, "Expected OAuth, initial GET, cancel POST and verification GET.");
  assert(sequence.calls.every(call => call.url.startsWith(SANDBOX + "/")), "Every provider request must use the immutable sandbox host.");
  assert(sequence.calls[0].url === SANDBOX + "/v1/oauth2/token", "OAuth must use the PayPal sandbox token URL.");
  assert(sequence.calls[0].init.headers && (sequence.calls[0].init.headers as Record<string,string>).Authorization.startsWith("Basic "),
    "OAuth must use HTTP Basic client credentials.");
  assert((sequence.calls[1].init.headers as Record<string,string>).Authorization === "Bearer sandbox-access-token",
    "Subscription reads must use the returned bearer token.");
  assert(sequence.calls[2].url.endsWith("/" + SUBSCRIPTION + "/cancel"), "Cancellation must target the exact verified subscription.");
  assert(sequence.calls[2].init.method === "POST", "Cancellation must use POST.");
  assert(JSON.parse(String(sequence.calls[2].init.body)).reason.length > 0, "PayPal cancellation requires a bounded reason.");
  assert(!JSON.stringify(result).includes(SUBSCRIPTION), "The result must not expose the raw external subscription ID.");
  assert(typeof result.subscriptionSha256 === "string" && result.subscriptionSha256.length === 64,
    "The evidence result should contain only a SHA-256 subscription reference.");
});

Deno.test("PayPal adapter rejects external ownership mismatch before cancellation", async () => {
  const sequence = sequenceFetch([tokenResponse(), paypalSubscription("ACTIVE", OTHER)]);
  const result = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });
  assert(!result.ok && result.code === "paypal_subscription_owner_or_plan_mismatch", "A different custom_id must fail closed.");
  assert(sequence.calls.length === 2, "An ownership mismatch must never call the cancellation endpoint.");
});

Deno.test("PayPal adapter rejects unapproved plan IDs before cancellation", async () => {
  const sequence = sequenceFetch([tokenResponse(), paypalSubscription("ACTIVE", OWNER, "P-FOREIGNPLAN")]);
  const result = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });
  assert(!result.ok && result.code === "paypal_subscription_owner_or_plan_mismatch", "An unapproved plan ID must fail closed.");
  assert(sequence.calls.length === 2, "A plan mismatch must never call the cancellation endpoint.");
});

Deno.test("PayPal adapter treats already-cancelled sandbox subscriptions idempotently", async () => {
  const sequence = sequenceFetch([tokenResponse(), paypalSubscription("CANCELLED")]);
  const result = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });
  assert(result.ok && result.alreadyInactive === true, "An already-cancelled provider record should be a verified no-op.");
  assert(result.cancelAttempted === false, "The cancel endpoint must not be called twice.");
  assert(sequence.calls.length === 2, "Only OAuth and a read-only subscription lookup should occur.");
});

Deno.test("PayPal adapter does not report success until the post-cancel GET reports CANCELLED", async () => {
  const sequence = sequenceFetch([
    tokenResponse(),
    paypalSubscription("ACTIVE"),
    new Response(null, { status: 204 }),
    paypalSubscription("ACTIVE"),
  ]);
  const result = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });
  assert(!result.ok && result.code === "paypal_cancellation_not_verified", "A pending provider state must remain unresolved.");
  assert(result.cancellationAccepted === true, "The response may disclose provider acceptance without claiming completion.");
});

Deno.test("PayPal adapter blocks non-cancellable unknown states and malformed IDs", async () => {
  const sequence = sequenceFetch([tokenResponse(), paypalSubscription("CUSTOM_STATUS")]);
  const result = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: SUBSCRIPTION,
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });
  assert(!result.ok && result.code === "paypal_subscription_status_not_cancellable", "Unknown remote statuses must not be cancelled.");
  assert(sequence.calls.length === 2, "Unknown status must stop before the cancel endpoint.");

  const invalidId = await cancelPayPalSandboxSubscription({
    env: env(),
    subscriptionId: "https://api-m.paypal.com/live-subscription",
    ownerUserId: OWNER,
    planKey: "monthly",
    fetchImpl: sequence.fetchImpl,
  });
  assert(!invalidId.ok && invalidId.code === "paypal_synthetic_subscription_reference_invalid",
    "Untrusted subscription references must be rejected before network access.");
});
