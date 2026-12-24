import { createAccountClosureOutboxWorkerHandler } from "./account-closure-outbox-worker.mjs";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const SUBSCRIPTION = "I-TEST123456";
const PLAN = "P-TESTMONTHLY";
const CLOSURE_ID = "clo_123456789012";
const SERVICE_KEY = "staging-service-role-token";
const SANDBOX = "https://api-m.sandbox.paypal.com";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function responseJson(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function makeFetch(statuses: string[], owner = OWNER) {
  const urls: string[] = [];
  let cursor = 0;
  const fetchImpl = async (input: RequestInfo | URL, _init: RequestInit = {}) => {
    const url = String(input);
    urls.push(url);
    if (url === SANDBOX + "/v1/oauth2/token") {
      return responseJson({ access_token: "synthetic-sandbox-token" });
    }
    if (url.endsWith("/cancel")) return new Response(null, { status: 204 });
    const status = statuses[cursor++] || statuses[statuses.length - 1];
    return responseJson({
      id: SUBSCRIPTION,
      custom_id: owner,
      plan_id: PLAN,
      status,
    });
  };
  return { fetchImpl, urls };
}

function makeWorker(options: {
  paypalMode?: string;
  fetchImpl?: typeof fetch;
  subscriptionId?: string;
  subscriptionOwner?: string;
  providerStatuses?: string[];
  missingCredentials?: boolean;
} = {}) {
  const queryCalls: string[] = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const evidence: Array<{ kind: string; body: Record<string, unknown> }> = [];
  const settlements: Array<Record<string, unknown>> = [];
  const dispositions: Array<Record<string, unknown>> = [];
  let claimed = false;

  const queryBuilder = {
    select() { return this; },
    eq() { return this; },
    limit() {
      return Promise.resolve({
        data: [{
          paypal_subscription_id: options.subscriptionId || SUBSCRIPTION,
          plan_key: "monthly",
          paypal_plan_id: PLAN,
          status: "ACTIVE",
        }],
        error: null,
      });
    },
  };

  const admin = {
    from(table: string) {
      queryCalls.push(table);
      return queryBuilder;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === "get_account_closure_worker_context_v1") {
        return { data: [{ auth_user_id: OWNER, closure_state: "verified" }], error: null };
      }
      if (name === "claim_account_closure_outbox_for_closure_v1") {
        if (claimed) return { data: [], error: null };
        claimed = true;
        return {
          data: [{
            closure_id: CLOSURE_ID,
            outbox_id: "out_123456789012",
            destination: "paypal_subscription_cancel",
            version: 1,
            attempts: 1,
            max_attempts: 5,
          }],
          error: null,
        };
      }
      if (name === "record_account_closure_execution_evidence_v1") {
        evidence.push({
          kind: String(args.p_evidence_kind),
          body: args.p_evidence_body as Record<string, unknown>,
        });
        return {
          data: [{
            evidence_ref: "evd_123456789012",
            evidence_sha256: "a".repeat(64),
          }],
          error: null,
        };
      }
      if (name === "get_account_closure_disposition_v1") {
        return { data: [{ status: "pending", revision: 1 }], error: null };
      }
      if (name === "set_account_closure_disposition_v1") {
        dispositions.push(args);
        return { data: [{ applied: true, duplicate: false, current_revision: 2 }], error: null };
      }
      if (name === "settle_account_closure_outbox_v1") {
        settlements.push(args);
        return { data: [{ settled: true }], error: null };
      }
      throw new Error("unexpected_rpc_" + name);
    },
    auth: {
      admin: {
        getUserById: async (userId: string) => userId === OWNER
          ? { data: { user: { id: OWNER, email: "synthetic@example.invalid", email_confirmed_at: "2026-12-01T00:00:00Z" } }, error: null }
          : { data: { user: null }, error: { status: 404 } },
      },
    },
  };

  const values: Record<string, string> = {
    SUPABASE_URL: "https://ndbqwonnbxhrcgzhnulb.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    PAYPAL_MODE: options.paypalMode || "sandbox",
    PAYPAL_CLIENT_ID: options.missingCredentials ? "" : "sandbox-client-id",
    PAYPAL_CLIENT_SECRET: options.missingCredentials ? "" : "sandbox-client-secret",
    PAYPAL_PLAN_MONTHLY_ID: PLAN,
    PAYPAL_PLAN_YEARLY_ID: "P-TESTYEARLY",
  };
  const handler = createAccountClosureOutboxWorkerHandler({
    env: (name: string) => values[name],
    createAdminClient: () => admin,
    fetchImpl: options.fetchImpl,
  });

  return {
    handler,
    queryCalls,
    rpcCalls,
    evidence,
    settlements,
    dispositions,
    async run() {
      return await handler(new Request("https://staging.invalid/closure-worker", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + SERVICE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "drain", closureId: CLOSURE_ID, maxTasks: 1 }),
      }));
    },
  };
}

Deno.test("closure worker never calls live PayPal when mode is not explicitly sandbox", async () => {
  let providerCalls = 0;
  const instance = makeWorker({
    paypalMode: "live",
    fetchImpl: async () => {
      providerCalls++;
      return responseJson({});
    },
  });
  const response = await instance.run();
  const body = await response.json();
  assert(response.status === 200, "A missing sandbox-only adapter must be handled as a retryable task, not crash the worker.");
  assert(providerCalls === 0, "The worker must not send a provider request outside explicit sandbox mode.");
  assert(body.blockedCodes.includes("paypal_sandbox_mode_required"), "The safe block reason should be returned.");
  assert(instance.evidence[0]?.kind === "paypal_cancellation_blocked", "The worker should retain a blocked synthetic-only evidence record.");
  assert(instance.settlements[0]?.p_outcome === "retryable_failure", "The task must remain retryable.");
  assert(instance.dispositions.length === 0, "An unverified provider result must not complete the PayPal disposition.");
});

Deno.test("closure worker completes PayPal disposition only after sandbox cancellation and readback verification", async () => {
  const fake = makeFetch(["ACTIVE", "CANCELLED"]);
  const instance = makeWorker({ fetchImpl: fake.fetchImpl });
  const response = await instance.run();
  const body = await response.json();

  assert(response.status === 200, "The staging worker should finish the synthetic task.");
  assert(fake.urls.length === 4, "The worker must obtain OAuth, read, cancel and verify the subscription.");
  assert(fake.urls.every(url => url.startsWith(SANDBOX + "/")), "All provider requests must remain on the immutable sandbox host.");
  assert(instance.evidence.length === 1, "The completed cancellation must have one evidence record.");
  assert(instance.evidence[0].kind === "paypal_subscriptions_cancelled_verified", "The evidence must identify verified provider cancellation.");
  assert(instance.evidence[0].body.allProviderStatusesVerified === true, "The evidence must prove provider readback.");
  assert(!JSON.stringify(instance.evidence[0].body).includes(SUBSCRIPTION), "Evidence must not store the raw PayPal subscription ID.");
  assert(!JSON.stringify(instance.evidence[0].body).includes(OWNER), "Evidence must not store the raw synthetic Auth user ID.");
  assert(instance.dispositions[0]?.p_status === "completed", "The PayPal category should complete only after verified cancellation.");
  assert(instance.settlements[0]?.p_outcome === "processed", "The outbox task should settle only after evidence and disposition.");
  assert(body.paypalCancellation === "sandbox_cancellation_verified", "The worker should report the sandbox cancellation proof state.");
});

Deno.test("closure worker retries when the provider subscription is owned by another account", async () => {
  const fake = makeFetch(["ACTIVE"], OTHER);
  const instance = makeWorker({ fetchImpl: fake.fetchImpl });
  const response = await instance.run();
  const body = await response.json();
  assert(response.status === 200, "The worker should contain the ownership failure.");
  assert(fake.urls.length === 2, "A foreign provider owner must stop before POST cancel.");
  assert(body.blockedCodes.includes("paypal_subscription_owner_or_plan_mismatch"), "The ownership mismatch should be explicit.");
  assert(instance.settlements[0]?.p_outcome === "retryable_failure", "The outbox task should remain unresolved.");
  assert(instance.dispositions.length === 0, "A foreign provider owner must never complete the closure disposition.");
});

Deno.test("closure worker treats an already-cancelled sandbox subscription as verified without cancelling again", async () => {
  const fake = makeFetch(["CANCELLED"]);
  const instance = makeWorker({ fetchImpl: fake.fetchImpl });
  await instance.run();
  assert(fake.urls.length === 2, "Already-cancelled subscriptions require only OAuth and a read-only lookup.");
  assert(instance.evidence[0]?.kind === "paypal_subscriptions_cancelled_verified", "The provider's existing cancelled state should be evidenced.");
  const outcomes = instance.evidence[0].body.verifiedCancellations as Array<Record<string, unknown>>;
  assert(outcomes[0]?.alreadyInactive === true, "The evidence should distinguish an already-inactive subscription.");
  assert(instance.dispositions[0]?.p_status === "completed", "A verified inactive subscription can complete the PayPal disposition.");
});

Deno.test("closure worker leaves PayPal disposition unresolved if cancellation readback is not CANCELLED", async () => {
  const fake = makeFetch(["ACTIVE", "ACTIVE"]);
  const instance = makeWorker({ fetchImpl: fake.fetchImpl });
  const response = await instance.run();
  const body = await response.json();
  assert(response.status === 200, "The worker should contain a failed readback.");
  assert(fake.urls.length === 4, "The worker should attempt the bounded cancellation and verification sequence.");
  assert(body.blockedCodes.includes("paypal_cancellation_not_verified"), "The verification failure should be reported.");
  assert(instance.settlements[0]?.p_outcome === "retryable_failure", "Unverified cancellation must remain retryable.");
  assert(instance.dispositions.length === 0, "Unverified cancellation must never mark the disposition complete.");
});
