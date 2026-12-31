import assert from "node:assert/strict";
import { createAccountClosureStagingRequestHandler } from "../supabase/functions/account-closure-request-staging/_shared/account-closure-staging-request-handler.mjs";

const STAGING_URL = "https://vtxgzbpywzfsxuqrbcfn.supabase.co";
const SYNTHETIC_USER = {
  id: "9a000000-0000-4000-8000-000000000001",
  email: "closure-synthetic-owner@example.invalid",
  email_confirmed_at: "2026-12-21T00:00:00.000Z",
};
const envBase = {
  SUPABASE_URL: STAGING_URL,
  SUPABASE_ANON_KEY: "test-anon",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role",
};

function makeHandler({ env = envBase, user = SYNTHETIC_USER, rpcResult, rpcError } = {}) {
  const calls = [];
  const handler = createAccountClosureStagingRequestHandler({
    env: name => env[name],
    createAuthClient: () => ({
      auth: {
        getUser: async token => {
          calls.push(["getUser", token]);
          return { data: { user }, error: null };
        },
      },
    }),
    createAdminClient: () => ({
      rpc: async (name, args) => {
        calls.push(["rpc", name, args]);
        return rpcError
          ? { data: null, error: { message: rpcError } }
          : { data: rpcResult || [{
            closure_id: "clo_1234567890abcdef",
            subject_ref: "sub_1234567890abcdef",
            lifecycle_state: "requested",
            lifecycle_version: 1,
            duplicate: false,
          }], error: null };
      },
      functions: {
        invoke: async (name, args) => {
          calls.push(["invoke", name, args]);
          return { data: { worker: "r42-staging-synthetic-only", processed: 0 }, error: null };
        },
      },
    }),
  });
  return { handler, calls };
}

function makeRequest({
  token = "synthetic-jwt",
  key = "r42-test-idempotency-0001",
  body = { action: "request" },
} = {}) {
  return new Request("https://function.test/request", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Idempotency-Key": key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(makeRequest());
  const result = await response.json();
  assert.equal(response.status, 202);
  assert.equal(result.accepted, true);
  assert.equal(result.syntheticOnly, true);
  assert.equal(result.state, "requested");
  assert.equal(result.version, 1);
  assert.equal(calls.filter(call => call[0] === "rpc").length, 1);
  const rpc = calls.find(call => call[0] === "rpc");
  assert.equal(rpc[1], "create_account_closure_request_v1");
  assert.equal(rpc[2].p_auth_user_id, SYNTHETIC_USER.id);
  assert.match(rpc[2].p_idempotency_key_hash, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(result, "authUserId"), false);
  assert.equal(result.outboxWorkerStarted, true);
  assert.equal(result.outboxWorker.worker, "r42-staging-synthetic-only");
  const workerCall = calls.find(call => call[0] === "invoke");
  assert.equal(workerCall[1], "account-closure-outbox-worker-staging");
  assert.equal(workerCall[2].body.closureId, result.closureId);
  assert.equal(workerCall[2].headers["x-r42-identity-token"], "synthetic-jwt");
}

{
  const { handler, calls } = makeHandler({
    env: { ...envBase, SUPABASE_URL: "http://kong:8000", R42_ALLOW_LOCAL_TEST: "true" },
  });
  const response = await handler(new Request("https://function.test/request", {
    method: "POST",
    headers: { "Idempotency-Key": "r42-test-idempotency-0001", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "request" }),
  }));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, "authentication_required");
  assert.equal(calls.length, 0);
}

{
  const { handler } = makeHandler({
    env: { ...envBase, SUPABASE_URL: "http://kong:8000", R42_ALLOW_LOCAL_TEST: "false" },
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "staging_only");
}

{
  const ordinaryUser = { ...SYNTHETIC_USER, email: "learner@example.com" };
  const { handler, calls } = makeHandler({ user: ordinaryUser });
  const response = await handler(makeRequest());
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "synthetic_staging_identity_required");
  assert.equal(calls.some(call => call[0] === "rpc"), false);
}

{
  const { handler, calls } = makeHandler({
    env: { ...envBase, SUPABASE_URL: "https://ndbqwonnbxhrcgzhnulb.supabase.co" },
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "staging_only");
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHandler({
    env: { ...envBase, SUPABASE_URL: "https://fxxjainrhtdezyzbqynn.supabase.co" },
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "staging_only");
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(makeRequest({ body: { action: "request", authUserId: SYNTHETIC_USER.id } }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "unsupported_request");
  assert.equal(calls.some(call => call[0] === "rpc"), false);
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(makeRequest({ key: "short" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "valid_idempotency_key_required");
  assert.equal(calls.length, 0);
}

{
  const { handler } = makeHandler({
    rpcResult: [{
      closure_id: "clo_1234567890abcdef",
      subject_ref: "sub_1234567890abcdef",
      lifecycle_state: "requested",
      lifecycle_version: 1,
      duplicate: true,
    }],
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 202);
  assert.equal((await response.json()).duplicate, true);
}

{
  const { handler, calls } = makeHandler({ rpcError: "another_closure_request_is_open" });
  const response = await handler(makeRequest());
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "another_closure_request_is_open");
  assert.equal(calls.some(call => call[0] === "rpc"), true);
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(new Request("https://function.test/request", { method: "GET" }));
  assert.equal(response.status, 405);
  assert.equal(calls.length, 0);
}


{
  const { handler, calls } = makeHandler();
  const response = await handler(new Request("https://function.test/request", {
    method: "POST",
    headers: {
      Authorization: "Bearer synthetic-jwt",
      "Idempotency-Key": "r42-test-idempotency-0001",
      "Content-Type": "text/plain",
    },
    body: '{"action":"request"}',
  }));
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error, "application_json_required");
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHandler();
  const response = await handler(new Request("https://function.test/request", {
    method: "POST",
    headers: {
      Authorization: "Bearer synthetic-jwt",
      "Idempotency-Key": "r42-test-idempotency-0001",
      "Content-Type": "application/json",
    },
    body: "x".repeat(3000),
  }));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error, "request_too_large");
  assert.equal(calls.length, 0);
}

console.log("PASS: staging-only closure request adapter verifies JWT identity, accepts reserved synthetic accounts only, hashes idempotency keys, writes through the durable RPC, rejects production targets and caller-supplied identities, and never deletes accounts.");
