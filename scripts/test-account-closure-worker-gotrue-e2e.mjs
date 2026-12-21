import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const baseUrl = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const databaseUrl = process.env.SUPABASE_LOCAL_DATABASE_URL
  || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

for (const [name, value] of Object.entries({
  SUPABASE_LOCAL_URL: baseUrl,
  SUPABASE_LOCAL_ANON_KEY: anonKey,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: serviceKey,
  SUPABASE_LOCAL_DATABASE_URL: databaseUrl,
})) {
  assert.ok(value, name + " is required for the isolated local worker/GoTrue integration test.");
}
assert.match(baseUrl, /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/,
  "This destructive integration test is restricted to the isolated local Supabase loopback host.");

const request = async (path, options) => {
  const response = await fetch(baseUrl + path, options);
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  return { status: response.status, data, raw };
};

const adminHeaders = {
  apikey: serviceKey,
  Authorization: "Bearer " + serviceKey,
  "Content-Type": "application/json",
};

const sql = statement => execFileSync(
  "psql",
  [
    databaseUrl, "--no-psqlrc", "--quiet", "--set", "ON_ERROR_STOP=1",
    "--tuples-only", "--no-align", "--command", statement,
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
).trim();

const sqlAsServiceRole = statement =>
  sql("BEGIN; SET LOCAL ROLE service_role; " + statement + "; COMMIT;");

const sqlLiteral = value => "'" + String(value).replaceAll("'", "''") + "'";
const safeUuid = value => {
  assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  return sqlLiteral(value) + "::uuid";
};
const sha256 = value => createHash("sha256").update(value).digest("hex");

const authCounts = userId => {
  const id = safeUuid(userId);
  const idText = sqlLiteral(userId);
  const raw = sql(
    "SELECT " +
    "(SELECT count(*) FROM auth.users WHERE id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.identities WHERE user_id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.sessions WHERE user_id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.refresh_tokens WHERE user_id = " + idText + ")"
  );
  const values = raw.split("|").map(Number);
  assert.equal(values.length, 4);
  assert.ok(values.every(Number.isSafeInteger));
  return { users: values[0], identities: values[1], sessions: values[2], refreshTokens: values[3] };
};

let userId = null;
let closureId = null;
let email = null;

try {
  email = "closure-worker-e2e-" + randomUUID() + "@example.invalid";
  const password = "Local-Closure-" + randomBytes(24).toString("hex") + "aA1!";

  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { purpose: "local-ci-only-account-closure-worker-gotrue-e2e" },
    }),
  });
  assert.equal(created.status, 200, "Could not create the disposable local Auth user: " + created.raw);
  userId = created.data?.id;
  assert.ok(userId, "Auth Admin API did not return a synthetic Auth user ID.");
  safeUuid(userId);

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(signedIn.status, 200, "Could not create a disposable local Auth session: " + signedIn.raw);
  assert.ok(signedIn.data?.access_token);
  assert.ok(signedIn.data?.refresh_token);

  const before = authCounts(userId);
  assert.equal(before.users, 1);
  assert.equal(before.identities, 1);
  assert.ok(before.sessions >= 1);
  assert.ok(before.refreshTokens >= 1);

  const idempotencyKey = randomUUID() + "-closure-worker-e2e";
  const intake = await request("/functions/v1/account-closure-request-staging", {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + signedIn.data.access_token,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ action: "request" }),
  });
  assert.equal(intake.status, 202, "Authenticated closure request intake failed: " + intake.raw);
  assert.equal(intake.data?.accepted, true);
  assert.equal(intake.data?.syntheticOnly, true);
  assert.equal(intake.data?.outboxWorkerStarted, true, "Request intake did not invoke the local outbox worker.");
  assert.equal(intake.data?.outboxWorker?.productionTouched, false);
  assert.equal(intake.data?.outboxWorker?.providerDeletionClaimed, false);
  assert.equal(intake.data?.outboxWorker?.claimed, 5);
  closureId = intake.data?.closureId;
  const subjectRef = intake.data?.subjectRef;
  assert.match(closureId || "", /^clo_[A-Za-z0-9_-]{12,96}$/);
  assert.match(subjectRef || "", /^sub_[A-Za-z0-9_-]{12,96}$/);
  assert.deepEqual(authCounts(userId), before, "Initial request intake must not delete the synthetic Auth identity.");

  // This synthetic receipt is a test harness precondition used only to exercise
  // the downstream worker -> GoTrue Admin deletion path. It is NOT a valid
  // account-closure completion receipt and cannot be used outside disposable CI.
  const receiptRef = "rcpt_" + randomUUID().replaceAll("-", "");
  const receiptBody = JSON.stringify({
    testOnly: true,
    scope: "local-ci-worker-gotrue-integration",
    subjectRef,
    note: "Bypasses no external provider gate; isolates the post-receipt Auth deletion executor.",
  });
  const receiptHash = sha256(receiptBody);
  sql(
    "BEGIN; " +
    "UPDATE private.account_closure_operations " +
    "SET state='closed_with_receipt',version=version+1,closed_at=clock_timestamp(),updated_at=clock_timestamp() " +
    "WHERE closure_id=" + sqlLiteral(closureId) + " AND state='requested'; " +
    "INSERT INTO private.account_closure_completion_receipts (" +
      "receipt_ref,closure_id,overall_status,all_data_erased_claim_allowed," +
      "policy_version,category_count,receipt_body,receipt_sha256,expires_at" +
    ") VALUES (" +
      sqlLiteral(receiptRef) + "," + sqlLiteral(closureId) +
      ",'completed_with_retention',false,'1.1.0',22," +
      sqlLiteral(receiptBody) + "::jsonb," + sqlLiteral(receiptHash) +
      ",clock_timestamp()+interval '366 days'); " +
    "COMMIT;"
  );

  const preparedHash = sqlAsServiceRole(
    "SELECT auth_user_sha256 FROM public.prepare_account_auth_deletion_v1(" +
    sqlLiteral(closureId) + ")"
  );
  assert.equal(preparedHash, sha256(userId), "Prepared deletion target is not bound to the synthetic Auth ID.");

  const workerResponse = await request("/functions/v1/account-closure-outbox-worker-staging", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ action: "drain", closureId, maxTasks: 1 }),
  });
  assert.equal(
    workerResponse.status,
    200,
    "Local account-closure worker failed: HTTP " + workerResponse.status + " " + workerResponse.raw,
  );
  assert.equal(workerResponse.data?.worker, "r42-staging-synthetic-only");
  assert.equal(workerResponse.data?.productionTouched, false);
  assert.equal(workerResponse.data?.claimed, 1);
  assert.equal(workerResponse.data?.processed, 1);
  assert.equal(workerResponse.data?.authDeletion, "deleted_and_absence_verified");

  assert.deepEqual(authCounts(userId), {
    users: 0,
    identities: 0,
    sessions: 0,
    refreshTokens: 0,
  });

  const result = sql(
    "SELECT " +
    "(SELECT binding_state || '|' || coalesce(auth_user_id::text,'') " +
      " FROM private.account_subject_refs WHERE subject_ref=" + sqlLiteral(subjectRef) + ") || '|' || " +
    "(SELECT state || '|' || coalesce(auth_user_id::text,'') || '|' || auth_user_sha256 " +
      " FROM private.account_closure_auth_deletion_targets WHERE closure_id=" + sqlLiteral(closureId) + ") || '|' || " +
    "(SELECT state || '|' || coalesce(last_error_code,'') " +
      " FROM private.account_closure_outbox WHERE closure_id=" + sqlLiteral(closureId) +
      " AND destination='auth_identity_delete') || '|' || " +
    "(SELECT count(*)::text FROM private.account_closure_execution_evidence " +
      " WHERE closure_id=" + sqlLiteral(closureId) +
      " AND destination='auth_identity_delete' " +
      " AND evidence_kind='auth_user_deleted_verified' " +
      " AND evidence_body->>'verifiedAbsent'='true' " +
      " AND evidence_body->>'authUserSha256'=" + sqlLiteral(preparedHash) +
      " AND evidence_sha256=encode(extensions.digest(convert_to(evidence_body::text,'UTF8'),'sha256'),'hex'))"
  );
  const [bindingState, bindingUserId, targetState, targetUserId, targetHash,
    outboxState, outboxError, evidenceCount] = result.split("|");
  assert.equal(bindingState, "detached");
  assert.equal(bindingUserId, "");
  assert.equal(targetState, "deleted");
  assert.equal(targetUserId, "");
  assert.equal(targetHash, preparedHash);
  assert.equal(outboxState, "processed");
  assert.equal(outboxError, "");
  assert.equal(evidenceCount, "1");

  console.log(
    "PASS: local Edge Function worker executed a closure-scoped leased Auth deletion task, " +
    "called GoTrue Admin hard-delete, verified absence, cleared the raw Auth ID, stored hash-bound " +
    "evidence, settled the outbox, and removed the user's identity/session/refresh tokens. " +
    "All data was synthetic and local CI-only."
  );
} finally {
  if (userId) {
    try {
      await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
        method: "DELETE",
        headers: adminHeaders,
      });
    } catch {
      // Continue best-effort cleanup if the worker already deleted the synthetic user.
    }
  }
}
