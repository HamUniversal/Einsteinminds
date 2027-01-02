import { createAccountClosureStagingRequestHandler } from "./account-closure-staging-request-handler.mjs";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const IDEMPOTENCY_KEY = "closure-request-synthetic-0001";
const CLOSURE_ID = "clo_123456789012";
const SUBJECT_REF = "subj_synthetic_123456";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message + " Expected " + JSON.stringify(expected) + "; received " + JSON.stringify(actual));
  }
}

function syntheticUser(overrides: Record<string, unknown> = {}) {
  return {
    id: OWNER,
    email: "synthetic-learner@example.invalid",
    email_confirmed_at: "2026-12-24T00:00:00.000Z",
    ...overrides,
  };
}

function makeHarness(options: {
  url?: string;
  localTest?: boolean;
  user?: Record<string, unknown> | null;
  authError?: boolean;
  rpcError?: string;
  duplicate?: boolean;
  workerError?: boolean;
} = {}) {
  const values: Record<string, string> = {
    SUPABASE_URL: options.url || "http://127.0.0.1:54321",
    R42_ALLOW_LOCAL_TEST: options.localTest === false ? "false" : "true",
    SUPABASE_ANON_KEY: "ci-local-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "ci-local-service-role-key",
  };
  const calls = {
    authClient: 0,
    adminClient: 0,
    verifiedTokens: [] as string[],
    rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
    invoke: [] as Array<{ name: string; args: Record<string, unknown> }>,
  };

  const handler = createAccountClosureStagingRequestHandler({
    env: (name: string) => values[name],
    createAuthClient: (url: string, key: string) => {
      calls.authClient++;
      assert(url === values.SUPABASE_URL, "Auth must use the configured staging/local URL.");
      assert(key === values.SUPABASE_ANON_KEY, "Auth must use the configured publishable key.");
      return {
        auth: {
          getUser: async (token: string) => {
            calls.verifiedTokens.push(token);
            if (options.authError) return { data: { user: null }, error: new Error("invalid token") };
            return { data: { user: options.user === null ? null : options.user || syntheticUser() }, error: null };
          },
        },
      };
    },
    createAdminClient: (url: string, key: string) => {
      calls.adminClient++;
      assert(url === values.SUPABASE_URL, "The admin client must use the configured staging/local URL.");
      assert(key === values.SUPABASE_SERVICE_ROLE_KEY, "The admin client must use the configured service-role key.");
      return {
        rpc: async (name: string, args: Record<string, unknown>) => {
          calls.rpc.push({ name, args });
          if (options.rpcError) return { data: null, error: { message: options.rpcError } };
          return {
            data: [{
              closure_id: CLOSURE_ID,
              subject_ref: SUBJECT_REF,
              lifecycle_state: "requested",
              lifecycle_version: 1,
              duplicate: options.duplicate === true,
            }],
            error: null,
          };
        },
        functions: {
          invoke: async (name: string, args: Record<string, unknown>) => {
            calls.invoke.push({ name, args });
            if (options.workerError) throw new Error("local worker unavailable");
            return { data: { processed: 0, blockedCodes: ["synthetic_provider_task_pending"] }, error: null };
          },
        },
      };
    },
  });

  return { handler, calls };
}

function makeRequest(options: {
  method?: string;
  origin?: string;
  authorization?: string;
  contentType?: string;
  idempotencyKey?: string;
  body?: string;
} = {}) {
  return new Request("http://127.0.0.1:54321/functions/v1/account-closure-request-staging", {
    method: options.method || "POST",
    headers: {
      ...(options.authorization === null ? {} : {
        Authorization: options.authorization || "Bearer synthetic-access-token",
      }),
      ...(options.contentType === null ? {} : {
        "Content-Type": options.contentType || "application/json",
      }),
      ...(options.idempotencyKey === null ? {} : {
        "Idempotency-Key": options.idempotencyKey || IDEMPOTENCY_KEY,
      }),
      ...(options.origin === null ? {} : {
        Origin: options.origin || "http://localhost:8888",
      }),
    },
    body: options.body === undefined ? JSON.stringify({ action: "request" }) : options.body,
  });
}

async function responseBody(response: Response) {
  return await response.json() as Record<string, unknown>;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

Deno.test("closure request intake is pinned to staging or an explicit local-CI URL", async () => {
  const production = makeHarness({ url: "https://fxxjainrhtdezyzbqynn.supabase.co" });
  const denied = await production.handler(makeRequest());
  assert(denied.status === 404, "A production project URL must be rejected as staging_only.");
  assertEquals(production.calls.authClient, 0, "Production must be rejected before an Auth client is created.");
  assertEquals(production.calls.adminClient, 0, "Production must be rejected before a service-role client is created.");

  const localWithoutOptIn = makeHarness({ localTest: false });
  const localDenied = await localWithoutOptIn.handler(makeRequest());
  assert(localDenied.status === 404, "A localhost URL must require the explicit local CI opt-in.");
});

Deno.test("closure request intake accepts active Acceptance and rejects the retired staging project", async () => {
  const active = makeHarness({
    url: "https://vtxgzbpywzfsxuqrbcfn.supabase.co",
    localTest: false,
  });
  const accepted = await active.handler(makeRequest());
  assert(accepted.status === 202, "The active synthetic Acceptance project must be accepted.");
  assertEquals(active.calls.rpc.length, 1, "Acceptance must create a durable closure request.");
  assertEquals(active.calls.invoke.length, 1, "Acceptance must start the outbox worker.");

  const retired = makeHarness({
    url: "https://ndbqwonnbxhrcgzhnulb.supabase.co",
    localTest: false,
  });
  const rejected = await retired.handler(makeRequest());
  assert(rejected.status === 404, "The retired inactive staging project must be rejected.");
  assertEquals(retired.calls.authClient, 0, "Retired project rejection must precede Auth.");
  assertEquals(retired.calls.adminClient, 0, "Retired project rejection must precede service-role client creation.");
});

Deno.test("closure request intake rejects unapproved origins and caller-supplied identity", async () => {
  const wrongOrigin = makeHarness();
  const originResponse = await wrongOrigin.handler(makeRequest({ origin: "https://attacker.example" }));
  assert(originResponse.status === 403, "Unapproved origins must be rejected.");
  assertEquals(wrongOrigin.calls.authClient, 0, "Origin rejection must precede Auth client creation.");
  assertEquals(wrongOrigin.calls.adminClient, 0, "Origin rejection must precede service-role client creation.");

  const injectedIdentity = makeHarness();
  const identityResponse = await injectedIdentity.handler(makeRequest({
    body: JSON.stringify({ action: "request", userId: OTHER, email: "owner@example.com", closureId: "attacker-choice" }),
  }));
  assert(identityResponse.status === 400, "The request body must reject caller-supplied identity or closure identifiers.");
  assertEquals(injectedIdentity.calls.authClient, 0, "Caller-supplied identity must not reach Auth or database clients.");
  assertEquals(injectedIdentity.calls.rpc.length, 0, "Caller-supplied identity must never reach the closure RPC.");
});

Deno.test("closure request requires a valid idempotency key before client creation", async () => {
  const harness = makeHarness();
  const response = await harness.handler(makeRequest({ idempotencyKey: "short" }));
  assert(response.status === 400, "Short idempotency keys must be rejected.");
  assertEquals(harness.calls.authClient, 0, "Invalid idempotency keys must be rejected before Auth.");
  assertEquals(harness.calls.adminClient, 0, "Invalid idempotency keys must be rejected before service-role client creation.");
});

Deno.test("closure request accepts only a confirmed synthetic Auth identity", async () => {
  const cases = [
    { label: "ordinary account", user: syntheticUser({ email: "learner@example.com" }), status: 403, error: "synthetic_staging_identity_required" },
    { label: "unconfirmed synthetic account", user: syntheticUser({ email_confirmed_at: null }), status: 403, error: "synthetic_staging_identity_required" },
    { label: "malformed Auth subject", user: syntheticUser({ id: "not-a-uuid" }), status: 403, error: "synthetic_staging_identity_required" },
    { label: "missing Auth user", user: null, status: 401, error: "authentication_failed" },
  ];
  for (const item of cases) {
    const harness = makeHarness({ user: item.user });
    const response = await harness.handler(makeRequest());
    const body = await responseBody(response);
    assert(response.status === item.status, item.label + " must be rejected with the correct authentication status.");
    assert(body.error === item.error, item.label + " must return the correct authentication/eligibility gate.");
    assertEquals(harness.calls.rpc.length, 0, item.label + " must never create a closure request.");
    assertEquals(harness.calls.invoke.length, 0, item.label + " must never start the worker.");
  }
});

Deno.test("closure request hashes idempotency and derives ownership only from verified Auth", async () => {
  const harness = makeHarness();
  const response = await harness.handler(makeRequest());
  const body = await responseBody(response);

  assert(response.status === 202, "A verified synthetic request should be accepted into the staging workflow.");
  assert(body.accepted === true && body.staging === true && body.syntheticOnly === true, "The response must preserve staging synthetic-only scope.");
  assert(body.state === "requested" && body.version === 1, "The response must report the persisted request state.");
  assert(body.closureId === CLOSURE_ID && body.subjectRef === SUBJECT_REF, "The response must use server-returned closure and pseudonymous subject references.");
  assert(body.outboxWorkerStarted === true, "A successful worker invocation should be reported.");
  assert(String(body.note).includes("no learner or production account was deleted"), "The response must not claim a deletion occurred.");

  assertEquals(harness.calls.verifiedTokens, ["synthetic-access-token"], "Auth.getUser must verify the bearer token.");
  assertEquals(harness.calls.rpc.length, 1, "Exactly one durable closure-request RPC should run.");
  assert(harness.calls.rpc[0].name === "create_account_closure_request_v1", "The handler must call only the request-creation RPC.");
  assertEquals(harness.calls.rpc[0].args.p_auth_user_id, OWNER, "The RPC owner must come from the Auth-verified user.");
  assertEquals(harness.calls.rpc[0].args.p_idempotency_key_hash, await sha256Hex(IDEMPOTENCY_KEY), "Only a SHA-256 hash of the idempotency key may be stored.");
  assertEquals(Object.keys(harness.calls.rpc[0].args).sort(), ["p_auth_user_id", "p_idempotency_key_hash"], "The closure RPC must receive no caller-selected identity or closure ID.");
  assertEquals(harness.calls.invoke.length, 1, "The worker should be invoked after the durable request.");
  assert(harness.calls.invoke[0].name === "account-closure-outbox-worker-staging", "Only the staging worker may be invoked.");
  assertEquals(harness.calls.invoke[0].args, {
    body: { action: "drain", closureId: CLOSURE_ID, maxTasks: 6 },
    headers: { "x-r42-identity-token": "synthetic-access-token" },
  }, "The worker must receive the server-generated closure ID, bounded drain request and separately authenticated identity token.");
});

Deno.test("closure request remains accepted and retryable when the worker is unavailable", async () => {
  const harness = makeHarness({ workerError: true });
  const response = await harness.handler(makeRequest());
  const body = await responseBody(response);

  assert(response.status === 202, "A worker outage must not erase a request already persisted.");
  assert(body.accepted === true && body.state === "requested", "The durable request should remain in requested state.");
  assert(body.outboxWorkerStarted === false && body.outboxWorker === null, "A failed worker invocation must not be reported as started.");
  assert(harness.calls.rpc.length === 1, "The request RPC must still have created the durable work record.");
});

Deno.test("closure request preserves duplicate/idempotent and open-request conflict outcomes", async () => {
  const duplicate = makeHarness({ duplicate: true });
  const duplicateResponse = await duplicate.handler(makeRequest());
  const duplicateBody = await responseBody(duplicateResponse);
  assert(duplicateResponse.status === 202 && duplicateBody.duplicate === true, "A duplicate request must remain a successful idempotent response.");

  const conflict = makeHarness({ rpcError: "another_closure_request_is_open" });
  const conflictResponse = await conflict.handler(makeRequest());
  const conflictBody = await responseBody(conflictResponse);
  assert(conflictResponse.status === 409 && conflictBody.error === "another_closure_request_is_open", "A separate open request must produce the conflict response.");
  assertEquals(conflict.calls.invoke.length, 0, "A conflicting request must not start the outbox worker.");
});
