import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { verifyAccountExportArchive } from "../supabase/functions/_shared/account-export-core.mjs";

const baseUrl = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const databaseUrl = process.env.SUPABASE_LOCAL_DB_URL;

for (const [name, value] of Object.entries({
  SUPABASE_LOCAL_URL: baseUrl,
  SUPABASE_LOCAL_ANON_KEY: anonKey,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: serviceKey,
  SUPABASE_LOCAL_DB_URL: databaseUrl,
})) {
  assert.ok(value, name + " is required for the isolated account-export HTTP test.");
}

// Fail closed unless both the API and direct SQL connection are the disposable
// localhost Supabase stack created by this CI workflow. Never target Acceptance
// or production from this script.
const api = new URL(baseUrl);
const database = new URL(databaseUrl);
assert.ok(["127.0.0.1", "localhost"].includes(api.hostname), "Account-export HTTP test must target local Supabase.");
assert.equal(database.hostname, "127.0.0.1", "Account-export SQL assertions must target local PostgreSQL.");
assert.equal(database.username, "postgres", "Unexpected local PostgreSQL user.");
assert.equal(database.pathname, "/postgres", "Unexpected local PostgreSQL database.");

async function jsonRequest(pathname, options = {}) {
  const response = await fetch(baseUrl + pathname, options);
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw: raw.slice(0, 500) }; }
  return { response, data };
}

function lifecycleCounts() {
  const query = `
    select
      (select count(*) from private.tenant_registry),
      (select count(*) from private.learning_principal_refs),
      (select count(*) from private.tenant_role_grants),
      (select count(*) from private.learner_relationships),
      (select count(*) from public.learning_evidence_events),
      (select count(*) from public.learning_record_consent_events),
      (select count(*) from public.learning_assessment_sessions),
      (select count(*) from private.learning_evidence_disclosure_events),
      (select count(*) from private.learning_evidence_identity_refs),
      (select count(*) from private.learning_evidence_tenant_event_refs),
      (select count(*) from private.learning_evidence_tutor_policy_provenance),
      (select count(*) from private.account_closure_operations),
      (select count(*) from private.account_closure_outbox),
      (select count(*) from private.account_closure_execution_evidence),
      (select count(*) from private.account_closure_tombstone_sidecars),
      (select count(*) from private.account_closure_completion_receipts);
  `;
  const result = spawnSync("psql", [
    databaseUrl,
    "--no-psqlrc",
    "--set=ON_ERROR_STOP=1",
    "--no-align",
    "--tuples-only",
    "--field-separator=|",
    "--command",
    query,
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, "Local lifecycle count query failed: " + result.stderr);
  const values = result.stdout.trim().split("|").map(value => Number(value.trim()));
  assert.equal(values.length, 16, "Expected 16 local lifecycle counts.");
  assert.ok(values.every(Number.isSafeInteger), "Local lifecycle count query returned invalid values.");
  return values;
}

async function createSyntheticUser() {
  const idempotency = randomUUID();
  const password = "Account-Export-Local-" + randomBytes(20).toString("hex") + "aA1!";
  const email = "account-export-preview-" + idempotency + "@example.test";
  const created = await jsonRequest("/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      app_metadata: {},
      user_metadata: {},
    }),
  });
  assert.equal(created.response.status, 200,
    "Synthetic local Auth user creation failed: " + JSON.stringify(created.data));
  assert.ok(typeof created.data?.id === "string" && created.data.id,
    "Local Auth did not return the synthetic user ID.");

  const signedIn = await jsonRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(signedIn.response.status, 200,
    "Synthetic local Auth sign-in failed: " + JSON.stringify(signedIn.data));
  assert.ok(typeof signedIn.data?.access_token === "string" && signedIn.data.access_token,
    "Local Auth did not return a bearer token.");
  return { id: created.data.id, accessToken: signedIn.data.access_token };
}

async function deleteSyntheticUser(id) {
  const result = await jsonRequest("/auth/v1/admin/users/" + encodeURIComponent(id), {
    method: "DELETE",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
    },
  });
  assert.ok([200, 204].includes(result.response.status),
    "Synthetic local Auth cleanup failed: " + result.response.status + " " + JSON.stringify(result.data));
}

function authenticatedHeaders(user) {
  return {
    apikey: anonKey,
    Authorization: "Bearer " + user.accessToken,
    "Content-Type": "application/json",
  };
}

const beforeCounts = lifecycleCounts();
let syntheticUser = null;
let testError = null;

try {
  // Verify handler-level Auth independently of the local gateway's
  // --no-verify-jwt setting used by the shared CI Edge Function server.
  const missingAuth = await jsonRequest("/functions/v1/account-export-preview", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(missingAuth.response.status, 401,
    "Missing Auth bearer token must be rejected by the preview handler.");

  syntheticUser = await createSyntheticUser();

  const forgedIdentity = await jsonRequest("/functions/v1/account-export-preview", {
    method: "POST",
    headers: authenticatedHeaders(syntheticUser),
    body: JSON.stringify({ userId: "20000000-0000-4000-8000-000000000002" }),
  });
  assert.equal(forgedIdentity.response.status, 400,
    "Caller-supplied account identity must be rejected.");
  assert.equal(forgedIdentity.data?.code, "unsupported_request_fields",
    "Caller-supplied identity rejection should use the documented error code.");

  const preview = await jsonRequest("/functions/v1/account-export-preview", {
    method: "POST",
    headers: authenticatedHeaders(syntheticUser),
    body: "{}",
  });
  assert.equal(preview.response.status, 200,
    "Authenticated local Acceptance-equivalent preview failed: " + JSON.stringify(preview.data));
  assert.equal(preview.data?.preview, true, "Response must be explicitly marked preview.");
  assert.equal(preview.data?.deployable, false, "Account export must remain non-deployable.");
  assert.equal(preview.data?.archive?.manifest?.status, "incomplete",
    "The account archive must remain incomplete until all source/device/retention gates pass.");
  assert.equal(preview.data?.archive?.manifest?.accountScope?.subjectRef, syntheticUser.id,
    "Archive identity must come only from the Auth-verified user.");
  assert.equal(preview.data?.archive?.manifest?.accountScope?.identitySource, "verified_auth_context_only",
    "Manifest must disclose its verified identity source.");
  assert.equal(preview.data?.archive?.payload?.authIdentity?.subject, syntheticUser.id,
    "Payload identity must match the verified Auth identity.");
  assert.ok(Array.isArray(preview.data?.archive?.payload?.tenantRelationships?.roleGrants),
    "GEA role grant collection must be present.");
  assert.ok(Array.isArray(preview.data?.archive?.payload?.tenantRelationships?.learnerRelationships),
    "GEA learner relationship collection must be present.");
  assert.ok(Array.isArray(preview.data?.archive?.payload?.learningEvidenceAndConsent?.evidenceEvents),
    "Learning evidence collection must be present.");
  assert.ok(Array.isArray(preview.data?.archive?.payload?.learningEvidenceAndConsent?.consentEvents),
    "Consent collection must be present.");
  for (const sourceId of ["tenant_relationships", "learning_evidence_and_consent"]) {
    const source = preview.data.archive.manifest.perSourceStatus.find(item => item.sourceId === sourceId);
    assert.equal(source?.status, "completed",
      "The GEA export source must be read and represented in the manifest: " + sourceId);
  }
  assert.equal(preview.data?.executionReceipt?.snapshotConsistency,
    "postgres_stable_function_statement_snapshot",
    "The preview must disclose its read-only snapshot consistency.");
  assert.equal(preview.data?.executionReceipt?.deviceSnapshotAttestation,
    "not_cryptographically_attested",
    "Unattested device state must remain explicitly disclosed.");
  assert.ok(typeof preview.data?.notice === "string" && preview.data.notice.includes("No data was written or deleted."),
    "The preview must disclose its no-write/no-delete boundary.");
  assert.equal(await verifyAccountExportArchive(preview.data.archive), true,
    "The returned preview archive must pass its payload checksum and source-coverage verification.");

  console.log("PASS: local Auth bearer verification and owner binding");
  console.log("PASS: request-supplied identity rejected");
  console.log("PASS: read-only Postgres snapshot includes owner-scoped GEA sources");
  console.log("PASS: archive remains incomplete and non-deployable");
  console.log("PASS: source checksums and no-write/no-delete disclosure");
} catch (error) {
  testError = error;
} finally {
  if (syntheticUser?.id) {
    try {
      await deleteSyntheticUser(syntheticUser.id);
      console.log("PASS: synthetic Auth identity and sessions cleaned up");
    } catch (cleanupError) {
      testError ??= cleanupError;
    }
  }
}

if (testError) throw testError;

const afterCounts = lifecycleCounts();
assert.deepEqual(afterCounts, beforeCounts,
  "The account-export preview changed GEA, evidence, consent or closure state; read-only invariant failed.");
console.log("PASS: lifecycle/evidence/consent/closure row counts unchanged after preview and cleanup");
