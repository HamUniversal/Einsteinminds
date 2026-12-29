import assert from "node:assert/strict";
import fs from "node:fs";
import { createAccountClosureOutboxWorkerHandler } from "../supabase/functions/account-closure-outbox-worker-staging/_shared/account-closure-outbox-worker.mjs";
import { ACCOUNT_CLOSURE_CATEGORY_KEYS_V2 } from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

const canonicalEnvelopeModule = fs.readFileSync(
  "supabase/functions/_shared/account-tombstone-envelope-v2.mjs",
  "utf8",
);
const bundledEnvelopeModule = fs.readFileSync(
  "supabase/functions/account-closure-outbox-worker-staging/_shared/account-tombstone-envelope-v2.mjs",
  "utf8",
);
assert.equal(bundledEnvelopeModule, canonicalEnvelopeModule,
  "worker-bundled tombstone envelope validator must match canonical shared source");

const STAGING_URL = "https://vtxgzbpywzfsxuqrbcfn.supabase.co";
const SERVICE_KEY = "staging-test-service-role-key";
const SYNTHETIC_ID = "9a000000-0000-4000-8000-000000000001";
const SYNTHETIC_USER = {
  id: SYNTHETIC_ID,
  email: "closure-worker@example.invalid",
  email_confirmed_at: "2026-12-21T00:00:00.000Z",
};
const AUTH_HASH = "a".repeat(64);

function makeRequest(body = { action: "drain", closureId: "clo_1234567890abcdef" }, {
  authorization = "Bearer " + SERVICE_KEY,
  identityToken = null,
} = {}) {
  const headers = {
    Authorization: authorization,
    "Content-Type": "application/json",
  };
  if (identityToken) headers["x-r42-identity-token"] = identityToken;
  return new Request("https://worker.test/drain", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const TOMBSTONE_CLOSURE_ID = "clo_1234567890abcdef";
const TOMBSTONE_SUBJECT_REF = "sub_1234567890abcdef";
const TOMBSTONE_PAYLOAD = {
  closureId: TOMBSTONE_CLOSURE_ID,
  destination: "tombstone_publish",
  scope: "synthetic-staging-only",
  categoryDispositions: ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map((category, index) => ({
    category,
    status: category === "shared_catalogue" ? "not_applicable" : "completed",
    evidenceRef: "evd_" + String(index + 1).padStart(16, "0"),
    retentionBasisCode: null,
    retentionUntil: null,
  })),
  backupInventoryEvidenceRef: "evd_tombstone_inventory_0001",
  backupSnapshotRefs: ["snap_tombstone_snapshot_0001"],
  requiredRetentionUntil: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
};

function makeHarness({
  state = "requested",
  user = SYNTHETIC_USER,
  claims = [],
  paypalRows = [],
  prepareRows = [{ auth_user_id: SYNTHETIC_ID, auth_user_sha256: AUTH_HASH, already_deleted: false }],
  bindingRows = [{ subject_ref: "sub_1234567890abcdef", binding_state: "active", auth_user_id: SYNTHETIC_ID, closure_version: 10 }],
  getDispositionRows = [{ status: "pending", revision: 1, evidence_ref: null }],
  lookupErrors = [],
  projectUrl = STAGING_URL,
  allowLocal = false,
  identityUser = SYNTHETIC_USER,
  identityError = null,
  bridgeStatus = 200,
} = {}) {
  const calls = [];
  let authLookups = 0;
  let nextClaim = 0;
  let authUserDeleted = false;
  const rpc = async (name, args) => {
    calls.push(["rpc", name, args]);
    switch (name) {
      case "get_account_closure_worker_context_v1":
        return { data: [{
          subject_ref: "sub_1234567890abcdef",
          closure_state: state,
          closure_version: 10,
          auth_user_id: state === "closed_with_receipt" ? SYNTHETIC_ID : SYNTHETIC_ID,
          auth_deletion_state: null,
        }], error: null };
      case "enqueue_account_closure_workflow_v1":
        return { data: [{ enqueued: 4, duplicate: false }], error: null };
      case "prepare_account_auth_deletion_v1":
        return { data: prepareRows, error: null };
      case "get_account_closure_subject_binding_v1":
        return { data: bindingRows, error: null };
      case "detach_closed_account_subject_ref_v1":
      case "enqueue_account_auth_deletion_task_v1":
      case "mark_account_auth_deleted_v1":
      case "set_account_closure_disposition_v1":
        return { data: true, error: null };
      case "get_account_closure_tombstone_publish_payload_v1":
        return { data: [{
          subject_ref: TOMBSTONE_SUBJECT_REF,
          closure_version: 10,
          payload_body: TOMBSTONE_PAYLOAD,
          payload_sha256: "c".repeat(64),
        }], error: null };
      case "record_account_closure_execution_evidence_v1":
        return { data: [{
          evidence_ref: "evd_1234567890abcdef",
          evidence_sha256: "b".repeat(64),
        }], error: null };
      case "get_account_closure_disposition_v1":
        return { data: getDispositionRows, error: null };
      case "claim_account_closure_outbox_for_closure_v1":
        assert.equal(args.p_closure_id, "clo_1234567890abcdef");
        return { data: nextClaim < claims.length ? [claims[nextClaim++]] : [], error: null };
      case "settle_account_closure_outbox_v1":
        return { data: true, error: null };
      default:
        throw new Error("unexpected_rpc_" + name);
    }
  };

  const admin = {
    rpc,
    auth: {
      getUser: async token => {
        calls.push(["getUser", token]);
        return identityError
          ? { data: { user: null }, error: identityError }
          : { data: { user: identityUser }, error: null };
      },
      admin: {
        getUserById: async id => {
          authLookups++;
          calls.push(["getUserById", id]);
          const error = authUserDeleted
            ? { status: 404, code: "user_not_found", message: "User not found" }
            : lookupErrors[authLookups - 1];
          return error ? { data: { user: null }, error } : { data: { user }, error: null };
        },
        deleteUser: async id => {
          calls.push(["deleteUser", id]);
          authUserDeleted = true;
          return { data: { user: null }, error: null };
        },
      },
    },
    from: table => ({
      select: columns => ({
        eq: (column, value) => ({
          limit: async count => {
            calls.push(["select", table, columns, column, value, count]);
            return { data: paypalRows, error: null };
          },
        }),
      }),
    }),
  };

  const handler = createAccountClosureOutboxWorkerHandler({
    env: name => ({
      SUPABASE_URL: projectUrl,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      R42_ALLOW_LOCAL_TEST: allowLocal ? "true" : "false",
    })[name],
    createAdminClient: () => admin,
    invokeAwsBridge: async input => {
      calls.push(["invokeAwsBridge", input]);
      return {
        status: bridgeStatus,
        body: bridgeStatus === 200 ? {
          ok: true,
          databaseReceipt: {
            evidenceRef: "evd_1234567890abcdef",
            evidenceSha256: "d".repeat(64),
            tombstoneRef: input.body.envelope.tombstoneRef,
            verified: true,
            duplicate: false,
          },
        } : { error: "bridge_unavailable" },
      };
    },
  });
  return { handler, calls, admin };
}

function task(destination, version = 2) {
  return {
    outbox_id: "out_1234567890abcdef",
    closure_id: "clo_1234567890abcdef",
    destination,
    category_key: destination === "paypal_subscription_cancel"
      ? "paypal_subscription_metadata"
      : "external_ai_processors",
    version,
    attempts: 1,
    payload_ref: "wrk_1234567890abcdef",
  };
}

{
  const { handler } = makeHarness();
  const response = await handler(new Request("https://worker.test", { method: "GET" }));
  assert.equal(response.status, 405);
}

{
  const { handler, calls } = makeHarness();
  const response = await handler(makeRequest(undefined, { authorization: "Bearer wrong" }));
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHarness();
  const response = await handler(makeRequest({ action: "drain", closureId: "clo_1234567890abcdef" }, {
    authorization: "Bearer wrong",
  }));
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHarness({
    projectUrl: "http://127.0.0.1:54321",
    allowLocal: true,
  });
  const response = await handler(makeRequest());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.productionTouched, false);
  assert.equal(calls.some(call => call[1] === "enqueue_account_closure_workflow_v1"), true);
}

{
  const { handler, calls } = makeHarness({
    projectUrl: "http://kong:8000",
    allowLocal: true,
  });
  const response = await handler(makeRequest({ action: "drain", closureId: "clo_1234567890abcdef" }, {
    authorization: "Bearer wrong",
  }));
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHarness({
    projectUrl: "http://kong:8000",
    allowLocal: false,
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "staging_only");
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHarness({
    projectUrl: "https://ndbqwonnbxhrcgzhnulb.supabase.co",
    allowLocal: true,
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "staging_only");
  assert.equal(calls.length, 0);
}

{
  const { handler, calls } = makeHarness({
    projectUrl: "https://not-staging.supabase.co",
    allowLocal: true,
  });
  const response = await handler(makeRequest());
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "staging_only");
  assert.equal(calls.length, 0);
}

{
  const { handler } = makeHarness();
  const response = await handler(makeRequest({ action: "drain", closureId: "clo_bad", maxTasks: 1 }));
  assert.equal(response.status, 400);
}

{
  const { handler, calls } = makeHarness();
  const response = await handler(makeRequest(), {
    // URL is fixed in the harness and must be guarded before creating a client.
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.worker, "r42-staging-synthetic-only");
  assert.equal(body.productionTouched, false);
  assert.equal(body.claimed, 0);
  assert.equal(calls.some(call => call[1] === "enqueue_account_closure_workflow_v1"), true);
}

{
  const ordinary = { ...SYNTHETIC_USER, email: "real-learner@example.com" };
  const { handler, calls } = makeHarness({ user: ordinary });
  const response = await handler(makeRequest());
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "synthetic_identity_required");
  assert.equal(calls.some(call => call[1] === "enqueue_account_closure_workflow_v1"), false);
}

{
  const { handler, calls } = makeHarness({ claims: [task("paypal_subscription_cancel")] });
  const response = await handler(makeRequest());
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.claimed, 1);
  assert.equal(result.processed, 1);
  assert.equal(calls.some(call => call[1] === "set_account_closure_disposition_v1"), true);
  assert.equal(calls.some(call => call[1] === "settle_account_closure_outbox_v1" && call[2].p_outcome === "processed"), true);
}

{
  const { handler, calls } = makeHarness({ claims: [task("processor_disposition")] });
  const response = await handler(makeRequest());
  const result = await response.json();
  assert.equal(result.claimed, 1);
  assert.equal(result.retryScheduled, 1);
  const settlement = calls.find(call => call[1] === "settle_account_closure_outbox_v1");
  assert.equal(settlement[2].p_outcome, "retryable_failure");
  assert.equal(settlement[2].p_error_code, "processor_deletion_adapter_not_configured");
  assert.equal(calls.some(call => call[1] === "mark_account_auth_deleted_v1"), false);
}

{
  const { handler, calls } = makeHarness({
    state: "backup_expiry_pending",
    claims: [task("tombstone_publish")],
  });
  const response = await handler(makeRequest(undefined, {
    identityToken: "verified-synthetic-user-session",
  }));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.claimed, 1);
  assert.equal(result.processed, 1);
  assert.equal(result.tombstonePublish, "verified");
  const bridgeCall = calls.find(call => call[0] === "invokeAwsBridge");
  assert.ok(bridgeCall, "tombstone task must invoke the private AWS bridge");
  assert.equal(bridgeCall[1].accessToken, "verified-synthetic-user-session");
  assert.equal(bridgeCall[1].body.closureId, TOMBSTONE_CLOSURE_ID);
  assert.equal(bridgeCall[1].body.outboxId, "out_1234567890abcdef");
  assert.equal(bridgeCall[1].body.outboxVersion, 2);
  assert.equal(bridgeCall[1].body.envelope.categoryDispositions.length, 22);
  assert.equal(calls.some(call => call[1] === "settle_account_closure_outbox_v1"), false,
    "atomic bridge completion must not use the separate settlement RPC");
}

{
  const { handler, calls } = makeHarness({
    state: "backup_expiry_pending",
    claims: [task("tombstone_publish")],
    identityError: { status: 401, code: "invalid_token" },
  });
  const response = await handler(makeRequest());
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.claimed, 1);
  assert.equal(result.retryScheduled, 1);
  assert.equal(calls.some(call => call[0] === "invokeAwsBridge"), false);
  const settlement = calls.find(call => call[1] === "settle_account_closure_outbox_v1");
  assert.equal(settlement[2].p_outcome, "retryable_failure");
  assert.equal(settlement[2].p_error_code, "synthetic_identity_session_required");
}

{
  const { handler, calls } = makeHarness({
    state: "closed_with_receipt",
    claims: [task("auth_identity_delete")],
    bindingRows: [{ subject_ref: "sub_1234567890abcdef", binding_state: "active", auth_user_id: SYNTHETIC_ID, closure_version: 10 }],
  });
  const response = await handler(makeRequest());
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.authDeletion, "deleted_and_absence_verified");
  assert.equal(result.processed, 1);
  assert.equal(calls.some(call => call[1] === "detach_closed_account_subject_ref_v1"), true);
  assert.equal(calls.some(call => call[1] === "enqueue_account_auth_deletion_task_v1"), true);
  assert.equal(calls.some(call => call[0] === "deleteUser" && call[1] === SYNTHETIC_ID), true);
  assert.equal(calls.some(call => call[1] === "mark_account_auth_deleted_v1"), true);
  assert.equal(calls.some(call => call[1] === "settle_account_closure_outbox_v1" && call[2].p_outcome === "processed"), true);
}

{
  const notFound = { status: 404, code: "user_not_found", message: "User not found" };
  const { handler, calls } = makeHarness({
    state: "closed_with_receipt",
    claims: [task("auth_identity_delete")],
    bindingRows: [{ subject_ref: "sub_1234567890abcdef", binding_state: "detached", auth_user_id: null, closure_version: 10 }],
    lookupErrors: [notFound, notFound],
  });
  const response = await handler(makeRequest());
  const result = await response.json();
  assert.equal(result.authDeletion, "deleted_and_absence_verified");
  assert.equal(result.processed, 1);
  assert.equal(calls.some(call => call[0] === "deleteUser"), false);
  assert.equal(calls.some(call => call[1] === "mark_account_auth_deleted_v1"), true);
}

console.log("PASS: staging-only outbox worker authenticates service-role calls, verifies reserved synthetic identities, idempotently enqueues work, processes PayPal not-applicable cases with evidence, retries unsupported provider work, and hard-deletes Auth only after a verified receipt and subject detachment.");
