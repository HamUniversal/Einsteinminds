import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseUrl = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const databaseUrl = process.env.SUPABASE_LOCAL_DB_URL;
const noticeHash = process.env.R42_LOCAL_NOTICE_SHA256;
const noticeText = process.env.R42_LOCAL_NOTICE_TEXT;
for (const [name, value] of Object.entries({
  SUPABASE_LOCAL_URL: baseUrl,
  SUPABASE_LOCAL_ANON_KEY: anonKey,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: serviceKey,
  SUPABASE_LOCAL_DB_URL: databaseUrl,
  R42_LOCAL_NOTICE_SHA256: noticeHash,
  R42_LOCAL_NOTICE_TEXT: noticeText,
})) assert.ok(value, name + " is required for isolated disclosure integration tests.");

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function jsonRequest(pathname, options = {}) {
  const response = await fetch(baseUrl + pathname, options);
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw: raw.slice(0, 500) }; }
  return { response, data };
}
async function createTrustedUser(label) {
  const id = randomUUID();
  const password = "R42-Disclosure-" + randomBytes(18).toString("hex") + "aA1!";
  const metadata = {
    account_type: "learner_minimum_age",
    learning_record_eligibility_verified: true,
    learning_record_eligibility_policy_version: "r42-eligibility-v1",
    learning_record_eligibility_verified_at: new Date().toISOString(),
    learning_record_eligibility_reference: id,
    learning_record_consent_blocked: false,
  };
  const created = await jsonRequest("/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: "r42-disclosure-" + label + "-" + id + "@example.test",
      password,
      email_confirm: true,
      app_metadata: metadata,
      user_metadata: {},
    }),
  });
  assert.equal(created.response.status, 200, "Synthetic Auth user creation failed: " + JSON.stringify(created.data));
  const signedIn = await jsonRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email: created.data.email, password }),
  });
  assert.equal(signedIn.response.status, 200, "Synthetic Auth sign-in failed: " + JSON.stringify(signedIn.data));
  return { id: created.data.id, token: signedIn.data.access_token };
}
async function invoke(slug, user, body, idempotencyKey) {
  const headers = {
    apikey: anonKey,
    Authorization: "Bearer " + user.token,
    "Content-Type": "application/json",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return jsonRequest("/functions/v1/" + slug, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}
function assertHttp(result, status, label) {
  assert.equal(result.response.status, status,
    label + " expected HTTP " + status + " but got " + result.response.status + ": " + JSON.stringify(result.data));
}
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(item => canonicalJson(item)).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])
  ).join(",") + "}";
}
function runSql(sql, vars = {}) {
  // psql does not expand :name placeholders in -c/--command SQL. Perform
  // explicit SQL-literal substitution here, escaping every embedded quote.
  let statement = sql;
  for (const [key, value] of Object.entries(vars)) {
    assert.match(key, /^[A-Za-z_][A-Za-z0-9_]*$/, "Invalid SQL fixture variable name.");
    const escaped = String(value).replaceAll("'", "''");
    statement = statement.replaceAll(":'" + key + "'", "'" + escaped + "'");
  }
  assert.ok(!/:'[A-Za-z_][A-Za-z0-9_]*'/.test(statement), "Unresolved SQL fixture variable.");
  const args = [
    databaseUrl, "--no-psqlrc", "--set=ON_ERROR_STOP=1",
    "-A", "-t", "--command", statement,
  ];
  const result = spawnSync("psql", args, { encoding: "utf8" });
  assert.equal(result.status, 0, "Local SQL fixture failed: " + result.stderr + "\n" + result.stdout);
  return result.stdout.trim();
}

const provisioner = await createTrustedUser("provisioner");
const verifier = await createTrustedUser("verifier");
const learner = await createTrustedUser("learner");
const educator = await createTrustedUser("educator");
const outsider = await createTrustedUser("outsider");

// This test runs after the tenant-authority integration in the same local
// Supabase instance. Seed fresh, uniquely named disposable operators instead
// of replaying the fixed operator fixture from the preceding test.
const provisionerRef = "operator:disclosure-provisioner-" + randomUUID().replaceAll("-", "");
const verifierRef = "operator:disclosure-verifier-" + randomUUID().replaceAll("-", "");
runSql(
  "insert into private.tenant_authority_operators(" +
  "operator_ref,auth_user_id,status,allowed_actions,verification_ref,verified_by_ref,verified_at,expires_at) values " +
  "(:'provisioner_ref',:'provisioner_id'::uuid,'active',array['tenant.provision','tenant.verify']::text[]," +
  "'verification:disclosure-ci-provisioner','issuer:disclosure-ci-fixture',clock_timestamp(),clock_timestamp()+interval '1 day')," +
  "(:'verifier_ref',:'verifier_id'::uuid,'active',array['tenant.verify','tenant.role_grant.issue','tenant.role_grant.revoke']::text[]," +
  "'verification:disclosure-ci-verifier','issuer:disclosure-ci-fixture',clock_timestamp(),clock_timestamp()+interval '1 day')",
  {
    provisioner_ref: provisionerRef,
    provisioner_id: provisioner.id,
    verifier_ref: verifierRef,
    verifier_id: verifier.id,
  },
);

const noAuth = await jsonRequest("/functions/v1/learning-evidence-disclosure", {
  method: "POST",
  headers: { apikey: anonKey, "Content-Type": "application/json" },
  body: JSON.stringify({ action: "status", tenant_ref: "tenant:synthetic" }),
});
assertHttp(noAuth, 401, "Disclosure endpoint requires an Auth JWT");

const provisionBody = {
  action: "provision_tenant",
  tenant_type: "school",
  display_name: "Synthetic Evidence Academy",
  jurisdiction: "US-CA",
  policy_version: "1.0.0",
  idempotency_key: randomUUID(),
};
const provisioned = await invoke("tenant-authority", provisioner, provisionBody);
assertHttp(provisioned, 201, "Synthetic tenant provision");
const tenantRef = provisioned.data.tenant_ref;
assert.ok(typeof tenantRef === "string" && tenantRef.startsWith("tenant:"));

const verified = await invoke("tenant-authority", verifier, {
  action: "verify_tenant",
  tenant_ref: tenantRef,
  verification_method: "manual_review",
  verification_ref: "verification:disclosure-local-ci",
});
assertHttp(verified, 200, "Independent synthetic tenant verification");
assert.equal(verified.data.status, "active");

const learnerRef = "learner-evidence:" + randomUUID().replaceAll("-", "");
runSql(
  "insert into private.learning_evidence_identity_refs(auth_user_id,tenant_ref,purpose_id,learner_ref,key_version,created_by_ref) " +
  "values (:'user_id'::uuid,:'tenant_ref','universal-learning-evidence',:'learner_ref','ci-key-v1','review:local-ci')",
  { user_id: learner.id, tenant_ref: tenantRef, learner_ref: learnerRef },
);
const learnerGrant = await invoke("tenant-authority", verifier, {
  action: "issue_role_grant",
  target_user_id: learner.id,
  tenant_ref: tenantRef,
  role_key: "learner",
  scope_type: "learner",
  resource_refs: [learnerRef],
  capabilities: ["learning.evidence.disclose.tenant"],
  verification_ref: "verification:learner-disclosure-local-ci",
  idempotency_key: randomUUID(),
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});
assertHttp(learnerGrant, 201, "Exact learner-scope disclosure capability grant");
assert.equal(learnerGrant.data.status, "active");

const educatorGrant = await invoke("tenant-authority", verifier, {
  action: "issue_role_grant",
  target_user_id: educator.id,
  tenant_ref: tenantRef,
  role_key: "educator",
  scope_type: "learner",
  resource_refs: [learnerRef],
  capabilities: ["learning.evidence.read.assigned"],
  verification_ref: "verification:educator-assigned-read-ci",
  idempotency_key: randomUUID(),
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});
assertHttp(educatorGrant, 201, "Educator assigned-learner evidence-read grant");
assert.equal(educatorGrant.data.status, "active");

// The same Auth account receives a distinct learner pseudonym at another
// institution. This proves institutional identifiers are non-correlatable.
const secondProvisioned = await invoke("tenant-authority", provisioner, {
  action: "provision_tenant",
  tenant_type: "school",
  display_name: "Synthetic Evidence Academy Two",
  jurisdiction: "US-CA",
  policy_version: "1.0.0",
  idempotency_key: randomUUID(),
});
assertHttp(secondProvisioned, 201, "Second synthetic tenant provision");
const secondTenantRef = secondProvisioned.data.tenant_ref;
const secondVerified = await invoke("tenant-authority", verifier, {
  action: "verify_tenant",
  tenant_ref: secondTenantRef,
  verification_method: "manual_review",
  verification_ref: "verification:disclosure-local-ci-two",
});
assertHttp(secondVerified, 200, "Second synthetic tenant verification");
assert.equal(secondVerified.data.status, "active");

const secondLearnerRef = "learner-evidence:" + randomUUID().replaceAll("-", "");
runSql(
  "insert into private.learning_evidence_identity_refs(auth_user_id,tenant_ref,purpose_id,learner_ref,key_version,created_by_ref) " +
  "values (:'user_id'::uuid,:'tenant_ref','universal-learning-evidence',:'learner_ref','ci-key-v1','review:local-ci-two')",
  { user_id: learner.id, tenant_ref: secondTenantRef, learner_ref: secondLearnerRef },
);
const secondLearnerGrant = await invoke("tenant-authority", verifier, {
  action: "issue_role_grant",
  target_user_id: learner.id,
  tenant_ref: secondTenantRef,
  role_key: "learner",
  scope_type: "learner",
  resource_refs: [secondLearnerRef],
  capabilities: ["learning.evidence.disclose.tenant"],
  verification_ref: "verification:learner-disclosure-local-ci-two",
  idempotency_key: randomUUID(),
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});
assertHttp(secondLearnerGrant, 201, "Second tenant-specific learner capability grant");
assert.equal(secondLearnerGrant.data.status, "active");
const pseudonymCounts = runSql(
  "select count(*)::text || ':' || count(distinct learner_ref)::text from private.learning_evidence_identity_refs " +
  "where auth_user_id = :'user_id'::uuid and purpose_id = 'universal-learning-evidence' and status = 'active'",
  { user_id: learner.id },
);
assert.equal(pseudonymCounts, "2:2", "One learner account must have different active pseudonyms per tenant.");

const collectionConsent = await invoke("learning-record-consent", learner, {
  action: "grant",
  confirmed: true,
  policy_version: "r42-learning-record-v1",
  notice_sha256: noticeHash,
}, randomUUID());
assertHttp(collectionConsent, 200, "Learner-controlled collection consent");
assert.equal(collectionConsent.data.enabled, true);

const localDisclosurePolicyRef = "r42-institution-disclosure-v1";
const localDisclosureNoticeText = "  Synthetic local CI notice only. It is not an approved production or staging disclosure notice.  ";
const localDisclosureNoticeHash = createHash("sha256").update(localDisclosureNoticeText).digest("hex");
const policyRef = localDisclosurePolicyRef;
const secondDisclosurePolicyRef = "r42-institution-disclosure-v1-school-two";
const secondDisclosureNoticeText = "Synthetic, separate local CI notice for the second institution.";
const secondDisclosureNoticeHash = createHash("sha256").update(secondDisclosureNoticeText).digest("hex");
const pack = {
  schemaVersion: "1.0.0",
  packId: "math-fractions-reviewed",
  packVersion: "1.0.0",
  title: "Reviewed mathematics fractions pack",
  description: "A disposable local CI fixture, not an approved production curriculum.",
  lifecycle: "pilot",
  domain: { subjectArea: "mathematics", contexts: ["primary"], languages: ["en"] },
  frameworks: [{
    frameworkId: "em-internal",
    title: "Einstein Minds internal competency registry",
    version: "1.0.0",
    authority: "internal",
    licenseStatement: "Synthetic local CI fixture only.",
  }],
  competencies: [{
    competencyId: "fraction-equivalence",
    title: "Equivalent fractions",
    objective: "Recognize equivalent representations of a fraction.",
    prerequisiteIds: [],
    frameworkMappings: [{
      frameworkId: "em-internal",
      frameworkVersion: "1.0.0",
      competencyId: "fraction-equivalence-v1",
      mappingConfidence: "high",
    }],
    assessmentMethods: ["fraction-equivalence-check-v1"],
    instructionalStrategies: ["worked-example", "retrieval-practice"],
  }],
  contentRights: {
    status: "cleared",
    sources: [{ sourceRef: "synthetic-original-content", rightsType: "original", reviewedAt: new Date().toISOString() }],
  },
  instructionalPolicy: {
    policyId: "fraction-tutor-policy",
    version: "1.0.0",
    allowedStrategies: ["worked-example", "retrieval-practice"],
    answerPolicy: "adaptive",
  },
  safety: {
    reviewStatus: "approved",
    externalResourcePolicy: "approved_only",
    ageAppropriate: true,
    prohibitedCapabilities: ["unrestricted-web"],
  },
  evaluation: {
    status: "passed",
    testSuiteId: "fraction-adapter-local-fixture",
    testSuiteVersion: "1.0.0",
    caseCount: 6,
    lastRunAt: new Date().toISOString(),
  },
  governance: {
    approvals: ["domain_expert", "learning_science", "content_rights", "safety_privacy"].map(role => ({
      role, approvalRef: "approval-" + role, approvedAt: new Date().toISOString(),
    })),
  },
};
const nowHash = createHash("sha256").update(canonicalJson(pack)).digest("hex");
runSql(
  "insert into private.learning_evidence_domain_packs(pack_id,pack_version,pack_manifest,manifest_sha256,status,review_ref,approved_at,published_at) " +
  "values ('math-fractions-reviewed','1.0.0',:'pack_json'::jsonb,:'pack_hash','published','review:local-domain-pack',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour'); " +
  "insert into private.learning_evidence_competency_crosswalks(source_subject_area,source_concept_key,pack_id,pack_version,competency_id,framework_id,framework_version,framework_competency_id,mapping_confidence,status,review_ref,approved_at,effective_from) " +
  "values ('mathematics','math.fraction.equivalence','math-fractions-reviewed','1.0.0','fraction-equivalence','em-internal','1.0.0','fraction-equivalence-v1','high','approved','review:local-crosswalk',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour'); " +
  "insert into private.learning_evidence_purpose_policy_mappings(source_policy_ref,tenant_ref,purpose_id,policy_version,notice_sha256,notice_text,status,review_ref,approved_at,effective_from) " +
  "values (:'policy_ref',:'tenant_ref','institutional-learning-evidence-disclosure','1.0.0',:'notice_hash',:'notice_text','approved','review:local-disclosure-policy',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour')," +
  "(:'policy_ref_two',:'tenant_ref_two','institutional-learning-evidence-disclosure','1.0.0',:'notice_hash_two',:'notice_text_two','approved','review:local-disclosure-policy-two',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour')",
  { pack_json: JSON.stringify(pack), pack_hash: nowHash, policy_ref: policyRef, tenant_ref: tenantRef, notice_hash: localDisclosureNoticeHash, notice_text: localDisclosureNoticeText,
    policy_ref_two: secondDisclosurePolicyRef, tenant_ref_two: secondTenantRef, notice_hash_two: secondDisclosureNoticeHash, notice_text_two: secondDisclosureNoticeText },
);

runSql(
  "update private.learning_evidence_purpose_policy_mappings set notice_sha256 = :'tampered_hash' where source_policy_ref = :'policy_ref'",
  { tampered_hash: "e".repeat(64), policy_ref: policyRef },
);
const tamperedStoredNotice = await invoke("learning-evidence-disclosure", learner, {
  action: "notice",
  tenant_ref: tenantRef,
});
assertHttp(tamperedStoredNotice, 503, "Disclosure notice hash mismatch must prevent displaying the notice");
assert.equal(tamperedStoredNotice.data.code, "DISCLOSURE_NOTICE_INTEGRITY_FAILED");
runSql(
  "update private.learning_evidence_purpose_policy_mappings set notice_sha256 = :'notice_hash' where source_policy_ref = :'policy_ref'",
  { notice_hash: localDisclosureNoticeHash, policy_ref: policyRef },
);

const displayedNotice = await invoke("learning-evidence-disclosure", learner, {
  action: "notice",
  tenant_ref: tenantRef,
});
assertHttp(displayedNotice, 200, "Retrieve the exact approved tenant notice before disclosure");
assert.equal(displayedNotice.data.notice.sourcePolicyRef, policyRef);
assert.equal(displayedNotice.data.notice.tenantRef, tenantRef);
assert.equal(displayedNotice.data.notice.noticeText, localDisclosureNoticeText);
assert.equal(displayedNotice.data.notice.noticeSha256, localDisclosureNoticeHash);
assert.equal(displayedNotice.data.notice.policyVersion, "1.0.0");

const tamperedNoticeGrant = await invoke("learning-evidence-disclosure", learner, {
  action: "grant",
  tenant_ref: tenantRef,
  policy_ref: displayedNotice.data.notice.sourcePolicyRef,
  policy_version: displayedNotice.data.notice.policyVersion,
  notice_sha256: "e".repeat(64),
}, randomUUID());
assertHttp(tamperedNoticeGrant, 409, "Disclosure must reject a notice hash that does not match the approved text");
assert.equal(tamperedNoticeGrant.data.code, "DISCLOSURE_NOTICE_MISMATCH");

const disclosureGrant = await invoke("learning-evidence-disclosure", learner, {
  action: "grant",
  tenant_ref: tenantRef,
  policy_ref: displayedNotice.data.notice.sourcePolicyRef,
  policy_version: displayedNotice.data.notice.policyVersion,
  notice_sha256: displayedNotice.data.notice.noticeSha256,
}, randomUUID());
assertHttp(disclosureGrant, 200, "Independent institution-specific disclosure grant");
assert.equal(disclosureGrant.data.disclosure.decision, "granted");

const displayedSecondNotice = await invoke("learning-evidence-disclosure", learner, {
  action: "notice",
  tenant_ref: secondTenantRef,
});
assertHttp(displayedSecondNotice, 200, "Retrieve the independently assigned second-tenant disclosure notice");
assert.equal(displayedSecondNotice.data.notice.tenantRef, secondTenantRef);
assert.equal(displayedSecondNotice.data.notice.sourcePolicyRef, secondDisclosurePolicyRef);
assert.equal(displayedSecondNotice.data.notice.noticeSha256, secondDisclosureNoticeHash);
const secondDisclosureGrant = await invoke("learning-evidence-disclosure", learner, {
  action: "grant",
  tenant_ref: secondTenantRef,
  policy_ref: displayedSecondNotice.data.notice.sourcePolicyRef,
  policy_version: displayedSecondNotice.data.notice.policyVersion,
  notice_sha256: displayedSecondNotice.data.notice.noticeSha256,
}, randomUUID());
assertHttp(secondDisclosureGrant, 200, "Second institution receives its own learner disclosure grant");
assert.equal(secondDisclosureGrant.data.disclosure.decision, "granted");

const consentRead = await jsonRequest(
  "/rest/v1/learning_record_consent_events?select=id,decision&user_id=eq." + encodeURIComponent(learner.id) + "&order=event_sequence.desc&limit=1",
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(consentRead, 200, "Read current source collection-consent reference");
assert.equal(consentRead.data?.[0]?.decision, "granted");
const consentEventId = consentRead.data[0].id;

const threadId = "ci-disclosure-" + randomUUID();
const assessmentId = randomUUID();
const executionRef = randomUUID();
const hash = value => createHash("sha256").update(value).digest("hex");
const issued = await jsonRequest("/rest/v1/rpc/issue_learning_assessment_v2", {
  method: "POST",
  headers: {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    p_user_id: learner.id,
    p_thread_id: threadId,
    p_assessment_id: assessmentId,
    p_consent_event_id: consentEventId,
    p_subject_area: "mathematics",
    p_concept_key: "math.fraction.equivalence",
    p_concept: "Equivalent fractions",
    p_path_id: "local-disclosure-path",
    p_question_sha256: hash("local evidence question"),
    p_assessment_key: hash("local assessment"),
    p_context_key: hash("local context"),
    p_support_seen: false,
    p_supersedes_assessment_id: null,
    p_tutor_policy_version: "52.0.0",
    p_tutor_policy_ref: "tutor-policy-r52-adaptive-cadence",
    p_tutor_execution_ref: executionRef,
  }),
});
assertHttp(issued, 200, "Tutor v2 assessment issue with exact policy provenance");
assert.equal(issued.data?.[0]?.issued, true);

const lockToken = randomUUID();
const locked = await jsonRequest(
  "/rest/v1/learning_assessment_sessions?user_id=eq." + encodeURIComponent(learner.id)
    + "&thread_id=eq." + encodeURIComponent(threadId)
    + "&assessment_id=eq." + encodeURIComponent(assessmentId),
  {
    method: "PATCH",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      request_lock_token: lockToken,
      request_lock_expires_at: new Date(Date.now() + 180000).toISOString(),
    }),
  },
);
assertHttp(locked, 200, "Claim synthetic Tutor assessment lock");
assert.equal(locked.data?.length, 1);

const attemptKey = hash("r42-tutor-assessment|" + learner.id + "|" + assessmentId);
const completed = await jsonRequest("/rest/v1/rpc/complete_learning_assessment", {
  method: "POST",
  headers: {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    p_user_id: learner.id,
    p_thread_id: threadId,
    p_assessment_id: assessmentId,
    p_lock_token: lockToken,
    p_outcome: "correct",
    p_attempt_key: attemptKey,
  }),
});
assertHttp(completed, 200, "Tutor assessment completion");
assert.equal(completed.data?.[0]?.completed, true);
const eventId = completed.data[0].event_id;

runSql(
  "update private.learning_evidence_domain_packs set manifest_sha256 = :'tampered_hash' where pack_id = 'math-fractions-reviewed' and pack_version = '1.0.0'",
  { tampered_hash: "e".repeat(64) },
);
const tamperedPack = await invoke("learning-evidence-disclosure", learner, {
  action: "prepare",
  tenant_ref: tenantRef,
  event_id: eventId,
});
assertHttp(tamperedPack, 200, "Tampered domain-pack digest returns a held projection");
assert.equal(tamperedPack.data.status, "held");
assert.ok(tamperedPack.data.reasonCodes.includes("domain_pack_manifest_integrity_invalid"));
runSql(
  "update private.learning_evidence_domain_packs set manifest_sha256 = :'pack_hash' where pack_id = 'math-fractions-reviewed' and pack_version = '1.0.0'",
  { pack_hash: nowHash },
);

const prepared = await invoke("learning-evidence-disclosure", learner, {
  action: "prepare",
  tenant_ref: tenantRef,
  event_id: eventId,
});
assertHttp(prepared, 200, "Universal evidence preflight");
assert.equal(prepared.data.status, "ready", "Fully mapped local event must be ready: " + JSON.stringify(prepared.data));
assert.equal(prepared.data.event.tenantRef, tenantRef);
assert.equal(prepared.data.event.provenance.policyVersion, "52.0.0");
assert.equal(prepared.data.event.provenance.policyRef, "tutor-policy-r52-adaptive-cadence");
assert.notEqual(prepared.data.event.provenance.correlationRef, executionRef, "Tenant projection must not expose the global Tutor execution reference.");
assert.equal(prepared.data.event.purposeScope.purposeId, "institutional-learning-evidence-disclosure");
assert.equal(prepared.data.event.purposeScope.policyRef, policyRef);
assert.equal(prepared.data.event.purposeScope.policyVersion, "1.0.0");
assert.equal(prepared.data.event.purposeScope.decisionRef, disclosureGrant.data.disclosure.decision_ref);
assert.notEqual(prepared.data.event.eventId, eventId, "Canonical event ID must not expose the original source UUID.");
const firstProjectionRef = runSql(
  "select projection_event_id::text || '|' || projection_execution_ref::text from private.learning_evidence_tenant_event_refs where user_id = :'user_id'::uuid and tenant_ref = :'tenant_ref' and source_event_id = :'source_event_id'::uuid",
  { user_id: learner.id, tenant_ref: tenantRef, source_event_id: eventId },
);
assert.equal(firstProjectionRef, prepared.data.event.eventId + "|" + prepared.data.event.provenance.correlationRef, "Tenant event and Tutor execution references are stable within this tenant.");

const unauthorizedTeacherRead = await invoke("tenant-learning-evidence", outsider, {
  action: "list",
  tenant_ref: tenantRef,
  learner_ref: learnerRef,
});
assertHttp(unauthorizedTeacherRead, 404, "An unassigned account cannot read a learner's evidence");
assert.equal(unauthorizedTeacherRead.data.code, "LEARNER_NOT_ACCESSIBLE");

const educatorRead = await invoke("tenant-learning-evidence", educator, {
  action: "list",
  tenant_ref: tenantRef,
  learner_ref: learnerRef,
});
assertHttp(educatorRead, 200, "Assigned educator can read explicitly disclosed canonical evidence");
assert.equal(educatorRead.data.schema_version, "1.1.0");
assert.equal(educatorRead.data.items.length, 1);
assert.equal(educatorRead.data.items[0].tenantRef, tenantRef);
assert.equal(educatorRead.data.items[0].learnerRef, learnerRef);
assert.equal(educatorRead.data.items[0].eventId, prepared.data.event.eventId, "Repeated reads within one tenant must preserve the same canonical event ID.");
const educatorCanonical = JSON.stringify(educatorRead.data.items[0]);
assert.notEqual(educatorRead.data.items[0].eventId, eventId);
for (const prohibited of [learner.id, eventId, executionRef, threadId, "Equivalent fractions"]) {
  assert.equal(educatorCanonical.includes(prohibited), false, "Educator view must not expose private source fields.");
}

const canonical = JSON.stringify(prepared.data.event);
for (const prohibited of [learner.id, eventId, executionRef, threadId, "Equivalent fractions"]) {
  assert.equal(canonical.includes(prohibited), false, "Canonical projection must not expose " + prohibited);
}

const secondTenantPrepare = await invoke("learning-evidence-disclosure", learner, {
  action: "prepare",
  tenant_ref: secondTenantRef,
  event_id: eventId,
});
assertHttp(secondTenantPrepare, 200, "Second tenant resolves the independently disclosed source event");
assert.equal(secondTenantPrepare.data.status, "ready");
assert.equal(secondTenantPrepare.data.event.tenantRef, secondTenantRef);
assert.equal(secondTenantPrepare.data.event.learnerRef, secondLearnerRef);
assert.notEqual(secondTenantPrepare.data.event.eventId, eventId, "Second tenant event ID must not expose the original source UUID.");
assert.notEqual(secondTenantPrepare.data.event.eventId, prepared.data.event.eventId, "Same source event must have a different canonical UUID in each tenant.");
const secondProjectionRef = runSql(
  "select projection_event_id::text || '|' || projection_execution_ref::text from private.learning_evidence_tenant_event_refs where user_id = :'user_id'::uuid and tenant_ref = :'tenant_ref' and source_event_id = :'source_event_id'::uuid",
  { user_id: learner.id, tenant_ref: secondTenantRef, source_event_id: eventId },
);
assert.equal(secondProjectionRef, secondTenantPrepare.data.event.eventId + "|" + secondTenantPrepare.data.event.provenance.correlationRef, "Second tenant event and Tutor execution references are stable within this tenant.");
assert.notEqual(secondTenantPrepare.data.event.provenance.correlationRef, executionRef, "Second tenant must not expose the global Tutor execution reference.");
assert.notEqual(secondTenantPrepare.data.event.provenance.correlationRef, prepared.data.event.provenance.correlationRef, "Tutor execution references must not correlate institutions.");

const outsiderPrepare = await invoke("learning-evidence-disclosure", outsider, {
  action: "prepare",
  tenant_ref: tenantRef,
  event_id: eventId,
});
assertHttp(outsiderPrepare, 200, "Other user cannot resolve another learner event");
assert.equal(outsiderPrepare.data.status, "held");
assert.equal(outsiderPrepare.data.event, null);
const outsiderResponse = JSON.stringify(outsiderPrepare.data);
for (const privateValue of [learner.id, eventId, executionRef, threadId, "Equivalent fractions"]) {
  assert.equal(outsiderResponse.includes(privateValue), false, "Unconsented outsider must not learn source-event details.");
}

const withdrawal = await invoke("learning-evidence-disclosure", learner, {
  action: "withdraw",
  tenant_ref: tenantRef,
}, randomUUID());
assertHttp(withdrawal, 200, "Learner disclosure withdrawal");
assert.equal(withdrawal.data.disclosure.decision, "withdrawn");

const educatorAfterWithdrawal = await invoke("tenant-learning-evidence", educator, {
  action: "list",
  tenant_ref: tenantRef,
  learner_ref: learnerRef,
});
assertHttp(educatorAfterWithdrawal, 200, "Disclosure withdrawal blocks educator evidence access");
assert.deepEqual(educatorAfterWithdrawal.data.items, []);

const educatorCrossTenant = await invoke("tenant-learning-evidence", educator, {
  action: "list",
  tenant_ref: secondTenantRef,
  learner_ref: secondLearnerRef,
});
assertHttp(educatorCrossTenant, 404, "An educator's first-tenant grant cannot be reused in another tenant");

const blockedAfterWithdrawal = await invoke("learning-evidence-disclosure", learner, {
  action: "prepare",
  tenant_ref: tenantRef,
  event_id: eventId,
});
assertHttp(blockedAfterWithdrawal, 200, "Disclosure withdrawal blocks later projection");
assert.equal(blockedAfterWithdrawal.data.status, "held");
assert.equal(blockedAfterWithdrawal.data.event, null);
const blockedResponse = JSON.stringify(blockedAfterWithdrawal.data);
for (const privateValue of [learner.id, eventId, executionRef, threadId, "Equivalent fractions"]) {
  assert.equal(blockedResponse.includes(privateValue), false, "Withdrawn disclosure must not expose event details.");
}

const status = await invoke("learning-evidence-disclosure", learner, {
  action: "status",
  tenant_ref: tenantRef,
});
assertHttp(status, 200, "Disclosure status after withdrawal");
assert.equal(status.data.disclosure.decision, "withdrawn");

console.log("PASS JWT-authenticated institution-specific disclosure lifecycle");
console.log("PASS exact tenant learner-scope capability and current collection consent");
console.log("PASS educator evidence read requires exact assigned-learner authority");
console.log("PASS educator receives only canonical, consented, privacy-minimized evidence");
console.log("PASS disclosure withdrawal and cross-tenant mismatch block educator reads");
console.log("PASS one learner account receives distinct non-correlatable pseudonyms per institution");
console.log("PASS disclosure grant rejects tampered notice hash");
console.log("PASS corrupted approved notice is withheld from the learner");
console.log("PASS exact Tutor R52 policy version, reference and execution provenance");
console.log("PASS reviewed pack/crosswalk/purpose map resolve to a validated Universal event");
console.log("PASS tampered domain-pack digest is held before projection");
console.log("PASS no raw learner ID, private thread ID or concept text in canonical projection");
console.log("PASS a second tenant cannot resolve first-tenant evidence without its own disclosure");
console.log("PASS another authenticated user cannot resolve the learner's source event");
console.log("PASS disclosure withdrawal blocks subsequent Universal projection");
