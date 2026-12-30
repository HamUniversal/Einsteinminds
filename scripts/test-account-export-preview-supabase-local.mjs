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
  assert.equal(values.length, 15, "Expected 15 local lifecycle counts.");
  assert.ok(values.every(Number.isSafeInteger), "Local lifecycle count query returned invalid values.");
  return values;
}

function runSql(statement, variables = {}) {
  let sql = statement;
  for (const [key, value] of Object.entries(variables)) {
    assert.match(key, /^[A-Za-z_][A-Za-z0-9_]*$/, "Invalid SQL fixture variable name.");
    const escaped = String(value).replaceAll("'", "''");
    sql = sql.replaceAll(":'" + key + "'", "'" + escaped + "'");
  }
  assert.ok(!/:'[A-Za-z_][A-Za-z0-9_]*'/.test(sql), "Unresolved SQL fixture variable.");
  const result = spawnSync("psql", [
    databaseUrl, "--no-psqlrc", "--set=ON_ERROR_STOP=1", "--command", sql,
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, "Synthetic GEA export fixture failed: " + result.stderr + "\n" + result.stdout);
}

function seedSyntheticLearningEvidence(userId, label, learnerUserId = null) {
  const suffix = randomUUID().replaceAll("-", "");
  const consentId = randomUUID();
  const consentIdempotency = randomUUID();
  const eligibilityRef = randomUUID();
  const evidenceId = randomUUID();
  const assessmentRowId = randomUUID();
  const assessmentId = randomUUID();
  const hash = randomBytes(32).toString("hex");
  const threadId = "r42-export-" + label + "-" + suffix;
  const conceptKey = "r42-export-" + label + "-" + suffix;
  const attemptKey = "r42-export-" + label + "-" + suffix;
  const noticeHash = randomBytes(32).toString("hex");
  const principalRef = "principal:r42-export-" + label + "-" + suffix + "-owner";
  const learnerPrincipalRef = learnerUserId
    ? "principal:r42-export-" + label + "-" + suffix + "-learner"
    : null;
  const tenantRef = learnerUserId ? "tenant:r42-export-" + label + "-" + suffix : null;
  const roleIdempotency = learnerUserId ? randomUUID() : null;

  const statement = [
    ...(learnerUserId ? [
      "insert into private.learning_principal_refs (principal_ref, auth_user_id) values",
      "(:'principal_ref', :'user_id'::uuid), (:'learner_principal_ref', :'learner_user_id'::uuid);",
      "insert into private.tenant_registry (tenant_ref, tenant_type, display_name, jurisdiction, policy_version)",
      "values (:'tenant_ref', 'school', 'Synthetic GEA export fixture', 'US-CA', '1.0.0');",
      "insert into private.tenant_role_grants (",
      "principal_ref, tenant_ref, role_key, scope_type, resource_refs, capabilities,",
      "issuer_ref, policy_version, idempotency_key, expires_at",
      ") values (",
      ":'principal_ref', :'tenant_ref', 'educator', 'tenant',",
      "array[:'tenant_ref']::text[], array['class.roster.read.assigned']::text[],",
      "'issuer:r42-gea-export-ci', '1.0.0', :'role_idempotency'::uuid, clock_timestamp() + interval '1 day'",
      ");",
      "insert into private.learner_relationships (",
      "principal_ref, learner_ref, tenant_ref, relationship_type, jurisdiction, policy_version, expires_at",
      ") values (",
      ":'principal_ref', :'learner_principal_ref', :'tenant_ref', 'guardian_of',",
      "'US-CA', '1.0.0', clock_timestamp() + interval '1 day'",
      ");",
    ] : []),
    "insert into public.learning_record_consent_events (",
    "id, user_id, actor_user_id, actor_type, decision, purpose,",
    "consent_policy_version, notice_sha256, eligibility_policy_version,",
    "eligibility_reference_id, idempotency_key",
    ") values (",
    ":'consent_id'::uuid, :'user_id'::uuid, :'user_id'::uuid, 'self', 'granted',",
    "'longitudinal_learning_evidence', 'r42-export-ci-v1', :'notice_hash',",
    "'r42-export-eligibility-ci-v1', :'eligibility_ref'::uuid, :'consent_idempotency'::uuid",
    ");",
    "insert into public.learning_evidence_events (",
    "id, user_id, consent_event_id, thread_id, subject_area, concept_key, concept,",
    "event_type, outcome, independence, independence_basis, support_level,",
    "assessment_key, context_key, attempt_key, source, evidence_note",
    ") values (",
    ":'evidence_id'::uuid, :'user_id'::uuid, :'consent_id'::uuid, :'thread_id',",
    "'mathematics', :'concept_key', 'Synthetic GEA export mapping fixture',",
    "'check_assessed', 'correct', 'unknown', 'unknown', 'unknown',",
    ":'hash', :'hash', :'attempt_key', 'tutor_check', 'Synthetic local CI fixture only'",
    ");",
    "insert into public.learning_assessment_sessions (",
    "id, user_id, thread_id, assessment_id, consent_event_id, subject_area,",
    "concept_key, concept, question_sha256, assessment_key, context_key,",
    "support_seen, status",
    ") values (",
    ":'assessment_row_id'::uuid, :'user_id'::uuid, :'thread_id',",
    ":'assessment_id'::uuid, :'consent_id'::uuid, 'mathematics',",
    ":'concept_key', 'Synthetic GEA export mapping fixture',",
    ":'hash', :'hash', :'hash', false, 'completed'",
    ");",
  ].join(" ");

  runSql(statement, {
    consent_id: consentId,
    user_id: userId,
    notice_hash: noticeHash,
    eligibility_ref: eligibilityRef,
    consent_idempotency: consentIdempotency,
    evidence_id: evidenceId,
    thread_id: threadId,
    concept_key: conceptKey,
    hash,
    attempt_key: attemptKey,
    assessment_row_id: assessmentRowId,
    assessment_id: assessmentId,
    ...(learnerUserId ? {
      principal_ref: principalRef,
      learner_principal_ref: learnerPrincipalRef,
      learner_user_id: learnerUserId,
      tenant_ref: tenantRef,
      role_idempotency: roleIdempotency,
    } : {}),
  });

  return {
    consentId, evidenceId, assessmentId, attemptKey, conceptKey,
    principalRef, learnerPrincipalRef, tenantRef,
  };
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

function deleteSyntheticTenant(tenantRef) {
  runSql("delete from private.tenant_registry where tenant_ref = :'tenant_ref'", { tenant_ref: tenantRef });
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
let outsiderUser = null;
let ownerFixture = null;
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
  outsiderUser = await createSyntheticUser();
  ownerFixture = seedSyntheticLearningEvidence(syntheticUser.id, "owner", outsiderUser.id);
  const outsiderFixture = seedSyntheticLearningEvidence(outsiderUser.id, "outsider");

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

  const tenancy = preview.data.archive.payload.tenantRelationships;
  assert.equal(tenancy.principals.length, 1,
    "The verified owner's non-empty GEA principal must be exported.");
  assert.equal(tenancy.principals[0].userId, syntheticUser.id,
    "Principal export must retain the verified owner binding.");
  assert.equal(tenancy.principals[0].principalRef, ownerFixture.principalRef,
    "Principal export must preserve the exact synthetic owner's principal.");
  assert.equal(tenancy.roleGrants.length, 1,
    "The verified owner's non-empty GEA role grant must be exported.");
  assert.equal(tenancy.roleGrants[0].userId, syntheticUser.id,
    "Role-grant export must retain the verified owner binding.");
  assert.equal(tenancy.roleGrants[0].tenantRef, ownerFixture.tenantRef,
    "Role-grant export must preserve the exact synthetic tenant reference.");
  assert.equal(tenancy.learnerRelationships.length, 1,
    "The verified owner's non-empty guardian/learner relationship must be exported.");
  assert.equal(tenancy.learnerRelationships[0].userId, syntheticUser.id,
    "Relationship export must retain the verified owner binding.");
  assert.equal(tenancy.learnerRelationships[0].accountPosition, "account_is_principal",
    "Relationship export must identify the verified account's position without exporting another user's identity.");
  const learning = preview.data.archive.payload.learningEvidenceAndConsent;
  assert.equal(learning.evidenceEvents.length, 1,
    "The verified owner's non-empty GEA evidence event must be exported.");
  assert.equal(learning.evidenceEvents[0].userId, syntheticUser.id,
    "Evidence export must retain the server-verified owner binding.");
  assert.equal(learning.evidenceEvents[0].attemptKey, ownerFixture.attemptKey,
    "Evidence export must preserve the exact synthetic owner's record.");
  assert.equal(learning.consentEvents.length, 1,
    "The verified owner's non-empty consent event must be exported.");
  assert.equal(learning.consentEvents[0].userId, syntheticUser.id,
    "Consent export must retain the server-verified owner binding.");
  assert.equal(learning.consentEvents[0].id, ownerFixture.consentId,
    "Consent export must preserve the exact synthetic owner's event.");
  assert.equal(learning.assessmentSessions.length, 1,
    "The verified owner's non-empty assessment session must be exported.");
  assert.equal(learning.assessmentSessions[0].userId, syntheticUser.id,
    "Assessment export must retain the server-verified owner binding.");
  assert.equal(learning.assessmentSessions[0].assessmentId, ownerFixture.assessmentId,
    "Assessment export must preserve the exact synthetic owner's session.");
  for (const collection of [
    learning.evidenceEvents, learning.consentEvents, learning.assessmentSessions,
    learning.disclosureEvents, learning.identityRefs, learning.tenantProjectionRefs,
    learning.tutorPolicyProvenance,
  ]) {
    assert.ok(collection.every(record => record.userId === syntheticUser.id),
      "GEA export leaked a record outside the verified owner scope.");
  }
  const exportedLearningJson = JSON.stringify(learning);
  assert.ok(!exportedLearningJson.includes(outsiderFixture.attemptKey),
    "A second synthetic account's evidence leaked into the first owner's export.");
  assert.ok(!exportedLearningJson.includes(outsiderFixture.consentId),
    "A second synthetic account's consent leaked into the first owner's export.");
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
  console.log("PASS: non-empty evidence, consent and assessment rows export for the verified synthetic owner only");
  console.log("PASS: second synthetic account's GEA records are excluded from the owner's archive");
  console.log("PASS: read-only Postgres snapshot includes owner-scoped GEA sources");
  console.log("PASS: archive remains incomplete and non-deployable");
  console.log("PASS: source checksums and no-write/no-delete disclosure");
} catch (error) {
  testError = error;
} finally {
  for (const user of [outsiderUser, syntheticUser]) {
    if (!user?.id) continue;
    try {
      await deleteSyntheticUser(user.id);
    } catch (cleanupError) {
      testError ??= cleanupError;
    }
  }
  if (ownerFixture?.tenantRef) {
    try {
      deleteSyntheticTenant(ownerFixture.tenantRef);
    } catch (cleanupError) {
      testError ??= cleanupError;
    }
  }
  if (syntheticUser?.id && outsiderUser?.id) {
    console.log("PASS: both disposable synthetic Auth identities and their GEA fixtures cleaned up");
  }
}

if (testError) throw testError;

const afterCounts = lifecycleCounts();
assert.deepEqual(afterCounts, beforeCounts,
  "The account-export preview changed GEA, evidence, consent or closure state; read-only invariant failed.");
console.log("PASS: lifecycle/evidence/consent/closure row counts unchanged after preview and cleanup");
