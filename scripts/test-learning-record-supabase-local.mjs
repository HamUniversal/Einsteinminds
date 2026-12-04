import assert from "node:assert/strict";
import { createHash, randomUUID, randomBytes } from "node:crypto";

const baseUrl = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const noticeHash = process.env.R42_LOCAL_NOTICE_SHA256;
const noticeText = process.env.R42_LOCAL_NOTICE_TEXT;

for (const [name, value] of Object.entries({
  SUPABASE_LOCAL_URL: baseUrl,
  SUPABASE_LOCAL_ANON_KEY: anonKey,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: serviceKey,
  R42_LOCAL_NOTICE_SHA256: noticeHash,
  R42_LOCAL_NOTICE_TEXT: noticeText,
})) {
  assert.ok(value, name + " is required for isolated Supabase integration tests.");
}

const policyVersion = "r42-learning-record-v1";
const eligibilityVersion = "r42-eligibility-v1";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function jsonRequest(path, options = {}) {
  const response = await fetch(baseUrl + path, options);
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw: raw.slice(0, 500) }; }
  return { response, data };
}

async function createTestUser(label, { trusted = true, userMetadata = {}, admin = false } = {}) {
  const id = randomUUID();
  const password = "R42-Local-" + randomBytes(16).toString("hex") + "aA1!";
  const appMetadata = trusted ? {
    account_type: "learner_minimum_age",
    learning_record_eligibility_verified: true,
    learning_record_eligibility_policy_version: eligibilityVersion,
    learning_record_eligibility_verified_at: new Date().toISOString(),
    learning_record_eligibility_reference: id,
    learning_record_consent_blocked: false,
    ...(admin ? { is_admin: true } : {}),
  } : {};
  const created = await jsonRequest("/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: "r42-" + label + "-" + id + "@example.test",
      password,
      email_confirm: true,
      app_metadata: appMetadata,
      user_metadata: userMetadata,
    }),
  });
  assert.equal(created.response.status, 200, "Local Auth admin user creation failed: " + JSON.stringify(created.data));
  const userId = created.data?.id;
  assert.ok(userId, "Local Auth did not return a user ID.");

  const signedIn = await jsonRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email: created.data.email, password }),
  });
  assert.equal(signedIn.response.status, 200, "Local Auth password sign-in failed: " + JSON.stringify(signedIn.data));
  assert.ok(signedIn.data?.access_token, "Local Auth did not issue an access token.");
  return { id: userId, token: signedIn.data.access_token, email: created.data.email };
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

async function consent(user, action, idempotencyKey, suppliedNoticeHash = noticeHash) {
  const body = { action };
  if (action === "grant") {
    body.confirmed = true;
    body.policy_version = policyVersion;
    body.notice_sha256 = suppliedNoticeHash;
  }
  return invoke("learning-record-consent", user, body, idempotencyKey);
}

async function eligibility(user, action, fields = {}, idempotencyKey) {
  return invoke("learning-record-eligibility", user, { action, ...fields }, idempotencyKey);
}

async function insertEvidence(userId, {
  concept,
  outcome = "correct",
  independence = "independent",
  supportLevel = "none",
  ageHours = 0,
  question,
}) {
  const assessmentKey = createHash("sha256").update(question).digest("hex");
  const event = {
    user_id: userId,
    thread_id: "ci-" + randomUUID(),
    subject_area: "mathematics",
    concept_key: "mathematics:" + concept.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    concept,
    event_type: "check_assessed",
    outcome,
    independence,
    independence_basis: independence === "independent" ? "server_assessment_lifecycle" : "unknown",
    support_level: supportLevel,
    assessment_key: assessmentKey,
    context_key: assessmentKey,
    attempt_key: randomUUID(),
    occurred_at: new Date(Date.now() - ageHours * 3600000).toISOString(),
    source: "tutor_check",
    schema_version: 1,
  };
  const result = await jsonRequest("/rest/v1/learning_evidence_events", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(event),
  });
  assert.ok(result.response.status === 201 || result.response.status === 204,
    "Service-role evidence append failed: " + JSON.stringify(result.data));
  return event;
}

async function learnerRecord(user, action) {
  return invoke("learning-record", user, { action });
}

function assertHttp(result, expected, label) {
  assert.equal(result.response.status, expected,
    label + " expected HTTP " + expected + " but received " + result.response.status + ": " + JSON.stringify(result.data));
}

const owner = await createTestUser("owner");
const other = await createTestUser("other");
const forgedMetadata = await createTestUser("forged-user-metadata", {
  trusted: false,
  userMetadata: { account_type: "learner_minimum_age", age_band: "adult" },
});
const supervised = await createTestUser("supervised", {
  trusted: true,
  userMetadata: { age_band: "parent_managed" },
});
const forgedAdmin = await createTestUser("forged-admin-metadata", {
  trusted: false,
  userMetadata: { role: "admin", roles: ["admin"], is_admin: true },
});

// The Agent provider-health action is reserved for server-trusted administrators.
for (const slug of ["agent", "agent-tutor-preview"]) {
  const ordinaryHealth = await invoke(slug, owner, { action: "health" });
  assertHttp(ordinaryHealth, 403, slug + " ordinary user's provider-health action");
  assert.equal(ordinaryHealth.data.code, "ADMIN_REQUIRED");

  const forgedAdminHealth = await invoke(slug, forgedAdmin, { action: "health" });
  assertHttp(forgedAdminHealth, 403, slug + " user-metadata self-promoted provider-health action");
  assert.equal(forgedAdminHealth.data.code, "ADMIN_REQUIRED");
}


 // R42 eligibility is a separate, reviewer-controlled process. A self-attestation
 // can request review but cannot mint trusted app_metadata or enable consent.
 const eligibilityLearner = await createTestUser("eligibility-review", {
   trusted: false,
   userMetadata: {
     account_type: "learner_minimum_age",
     age_band: "minimum_age_attested",
     age_self_attested_minimum_age: true,
     parental_supervision_ack: false,
   },
 });
 const eligibilityChild = await createTestUser("eligibility-supervised-child", {
   trusted: false,
   userMetadata: {
     account_type: "parent_managed_child",
     age_band: "parent_managed",
     parental_supervision_ack: true,
   },
 });
 const eligibilityAdmin = await createTestUser("eligibility-admin-reviewer", { trusted: true, admin: true });
 const requestKey = randomUUID();
 const eligibilityRequest = await eligibility(eligibilityLearner, "request", {}, requestKey);
 assertHttp(eligibilityRequest, 200, "Learner eligibility request");
 assert.equal(eligibilityRequest.data.status, "requested");
 const eligibilityStatus = await eligibility(eligibilityLearner, "status");
 assertHttp(eligibilityStatus, 200, "Learner eligibility status");
 assert.equal(eligibilityStatus.data.eligibility_verified, false);
 assert.equal(eligibilityStatus.data.status, "requested");
 const beforeEligibilityConsent = await consent(eligibilityLearner, "status");
 assertHttp(beforeEligibilityConsent, 200, "Consent status before eligibility review");
 assert.equal(beforeEligibilityConsent.data.consent_available, false);
 const childEligibilityRequest = await eligibility(eligibilityChild, "request", {}, randomUUID());
 assertHttp(childEligibilityRequest, 403, "Parent-managed child eligibility request");
 assert.equal(childEligibilityRequest.data.code, "SUPERVISED_ACCOUNT_BLOCKED");
 const ordinaryQueue = await eligibility(owner, "queue");
 assertHttp(ordinaryQueue, 403, "Non-admin eligibility review queue");
 assert.equal(ordinaryQueue.data.code, "REVIEWER_REQUIRED");
 const forgedQueue = await eligibility(forgedAdmin, "queue");
 assertHttp(forgedQueue, 403, "User-metadata forged reviewer queue");
 assert.equal(forgedQueue.data.code, "REVIEWER_REQUIRED");
 const pendingQueue = await eligibility(eligibilityAdmin, "queue");
 assertHttp(pendingQueue, 200, "Trusted administrator eligibility queue");
 assert.ok(pendingQueue.data.items.some(item => item.user_id === eligibilityLearner.id));
 const noProofApproval = await eligibility(eligibilityAdmin, "decide", {
   target_user_id: eligibilityLearner.id,
   decision: "verified",
   verification_method: "independent_age_assurance",
   jurisdiction_policy_reference: "CI-MINIMUM-AGE-POLICY-V1",
   verification_reference: "",
   confirmed_minimum_age: true,
 }, randomUUID());
 assertHttp(noProofApproval, 400, "Eligibility approval without provider reference");
 assert.equal(noProofApproval.data.code, "VERIFICATION_EVIDENCE_REQUIRED");
 const providerReference = "ci-age-assurance-" + randomUUID();
 const approveKey = randomUUID();
 const verifiedDecision = await eligibility(eligibilityAdmin, "decide", {
   target_user_id: eligibilityLearner.id,
   decision: "verified",
   verification_method: "independent_age_assurance",
   jurisdiction_policy_reference: "CI-MINIMUM-AGE-POLICY-V1",
   verification_reference: providerReference,
   confirmed_minimum_age: true,
 }, approveKey);
 assertHttp(verifiedDecision, 200, "Trusted administrator eligibility approval");
 assert.equal(verifiedDecision.data.eligibility_verified, true);
 const verifiedEligibilityStatus = await eligibility(eligibilityLearner, "status");
 assertHttp(verifiedEligibilityStatus, 200, "Verified learner eligibility status");
 assert.equal(verifiedEligibilityStatus.data.eligibility_verified, true);
 const verifiedConsentStatus = await consent(eligibilityLearner, "status");
 assertHttp(verifiedConsentStatus, 200, "Consent status after eligibility verification");
 assert.equal(verifiedConsentStatus.data.eligibility_verified, true);
 assert.equal(verifiedConsentStatus.data.consent_available, true);
 assert.equal(verifiedConsentStatus.data.enabled, false);
 const eligibilityAudit = await jsonRequest(
   "/rest/v1/learning_record_eligibility_events?select=event_type,verification_reference_sha256&user_id=eq." + encodeURIComponent(eligibilityLearner.id) + "&order=event_sequence.desc&limit=1",
   { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
 );
 assertHttp(eligibilityAudit, 200, "Service role eligibility audit read");
 assert.equal(eligibilityAudit.data[0].event_type, "verified");
 assert.equal(eligibilityAudit.data[0].verification_reference_sha256, createHash("sha256").update(providerReference).digest("hex"));
 assert.notEqual(eligibilityAudit.data[0].verification_reference_sha256, providerReference);
 const directEligibilityAuditRead = await jsonRequest("/rest/v1/learning_record_eligibility_events?select=id", {
   headers: { apikey: anonKey, Authorization: "Bearer " + eligibilityLearner.token },
 });
 assert.ok([401, 403].includes(directEligibilityAuditRead.response.status),
   "Authenticated browser clients must not read the eligibility audit directly.");
 const eligibilityGrant = await consent(eligibilityLearner, "grant", randomUUID());
 assertHttp(eligibilityGrant, 200, "Consent remains a separate learner decision after eligibility");
 assert.equal(eligibilityGrant.data.enabled, true);
 const revokedEligibility = await eligibility(eligibilityAdmin, "decide", {
   target_user_id: eligibilityLearner.id,
   decision: "revoked",
 }, randomUUID());
 assertHttp(revokedEligibility, 200, "Administrator eligibility revocation");
 assert.equal(revokedEligibility.data.eligibility_verified, false);
 const revokedConsentStatus = await consent(eligibilityLearner, "status");
 assertHttp(revokedConsentStatus, 200, "Consent status after eligibility revocation");
 assert.equal(revokedConsentStatus.data.enabled, false);
 assert.equal(revokedConsentStatus.data.eligibility_verified, false);

// A self-attested learner may request review, but only a trusted reviewer may
// create the server-controlled eligibility claim. This synthetic CI provider
// reference is never used for a hosted learner or production account.
const eligibilityLearner = await createTestUser("eligibility-review", {
  trusted: false,
  userMetadata: {
    account_type: "learner_minimum_age",
    age_band: "minimum_age_attested",
    age_self_attested_minimum_age: true,
    parental_supervision_ack: false,
  },
});
const eligibilityChild = await createTestUser("eligibility-supervised-child", {
  trusted: false,
  userMetadata: {
    account_type: "parent_managed_child",
    age_band: "parent_managed",
    parental_supervision_ack: true,
  },
});
const eligibilityAdmin = await createTestUser("eligibility-admin-reviewer", { trusted: true, admin: true });
const eligibilityRequest = await eligibility(eligibilityLearner, "request", {}, randomUUID());
assertHttp(eligibilityRequest, 200, "Learner eligibility request");
assert.equal(eligibilityRequest.data.status, "requested");
const eligibilityStatus = await eligibility(eligibilityLearner, "status");
assertHttp(eligibilityStatus, 200, "Learner eligibility status");
assert.equal(eligibilityStatus.data.eligibility_verified, false);
assert.equal(eligibilityStatus.data.status, "requested");
const beforeEligibilityConsent = await consent(eligibilityLearner, "status");
assertHttp(beforeEligibilityConsent, 200, "Consent status before eligibility review");
assert.equal(beforeEligibilityConsent.data.consent_available, false);
const childEligibilityRequest = await eligibility(eligibilityChild, "request", {}, randomUUID());
assertHttp(childEligibilityRequest, 403, "Parent-managed child eligibility request");
assert.equal(childEligibilityRequest.data.code, "SUPERVISED_ACCOUNT_BLOCKED");
const ordinaryQueue = await eligibility(owner, "queue");
assertHttp(ordinaryQueue, 403, "Non-admin eligibility review queue");
assert.equal(ordinaryQueue.data.code, "REVIEWER_REQUIRED");
const forgedQueue = await eligibility(forgedAdmin, "queue");
assertHttp(forgedQueue, 403, "User-metadata forged reviewer queue");
assert.equal(forgedQueue.data.code, "REVIEWER_REQUIRED");
const pendingQueue = await eligibility(eligibilityAdmin, "queue");
assertHttp(pendingQueue, 200, "Trusted administrator eligibility queue");
assert.ok(pendingQueue.data.items.some(item => item.user_id === eligibilityLearner.id));
const noProofApproval = await eligibility(eligibilityAdmin, "decide", {
  target_user_id: eligibilityLearner.id,
  decision: "verified",
  verification_method: "independent_age_assurance",
  jurisdiction_policy_reference: "CI-MINIMUM-AGE-POLICY-V1",
  verification_reference: "",
  confirmed_minimum_age: true,
}, randomUUID());
assertHttp(noProofApproval, 400, "Eligibility approval without provider reference");
assert.equal(noProofApproval.data.code, "VERIFICATION_EVIDENCE_REQUIRED");
const providerReference = "ci-age-assurance-" + randomUUID();
const verifiedDecision = await eligibility(eligibilityAdmin, "decide", {
  target_user_id: eligibilityLearner.id,
  decision: "verified",
  verification_method: "independent_age_assurance",
  jurisdiction_policy_reference: "CI-MINIMUM-AGE-POLICY-V1",
  verification_reference: providerReference,
  confirmed_minimum_age: true,
}, randomUUID());
assertHttp(verifiedDecision, 200, "Trusted administrator eligibility approval");
assert.equal(verifiedDecision.data.eligibility_verified, true);
const verifiedEligibilityStatus = await eligibility(eligibilityLearner, "status");
assertHttp(verifiedEligibilityStatus, 200, "Verified learner eligibility status");
assert.equal(verifiedEligibilityStatus.data.eligibility_verified, true);
const verifiedConsentStatus = await consent(eligibilityLearner, "status");
assertHttp(verifiedConsentStatus, 200, "Consent status after eligibility verification");
assert.equal(verifiedConsentStatus.data.eligibility_verified, true);
assert.equal(verifiedConsentStatus.data.consent_available, true);
assert.equal(verifiedConsentStatus.data.enabled, false);
const eligibilityAudit = await jsonRequest(
  "/rest/v1/learning_record_eligibility_events?select=event_type,verification_reference_sha256&user_id=eq." + encodeURIComponent(eligibilityLearner.id) + "&order=event_sequence.desc&limit=1",
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(eligibilityAudit, 200, "Service role eligibility audit read");
assert.equal(eligibilityAudit.data[0].event_type, "verified");
assert.equal(eligibilityAudit.data[0].verification_reference_sha256, createHash("sha256").update(providerReference).digest("hex"));
assert.notEqual(eligibilityAudit.data[0].verification_reference_sha256, providerReference);
const directEligibilityAuditRead = await jsonRequest("/rest/v1/learning_record_eligibility_events?select=id", {
  headers: { apikey: anonKey, Authorization: "Bearer " + eligibilityLearner.token },
});
assert.ok([401, 403].includes(directEligibilityAuditRead.response.status),
  "Authenticated browser clients must not read the eligibility audit directly.");
const eligibilityGrant = await consent(eligibilityLearner, "grant", randomUUID());
assertHttp(eligibilityGrant, 200, "Consent remains a separate learner decision after eligibility");
assert.equal(eligibilityGrant.data.enabled, true);
const revokedEligibility = await eligibility(eligibilityAdmin, "decide", {
  target_user_id: eligibilityLearner.id,
  decision: "revoked",
}, randomUUID());
assertHttp(revokedEligibility, 200, "Administrator eligibility revocation");
assert.equal(revokedEligibility.data.eligibility_verified, false);
const revokedConsentStatus = await consent(eligibilityLearner, "status");
assertHttp(revokedConsentStatus, 200, "Consent status after eligibility revocation");
assert.equal(revokedConsentStatus.data.enabled, false);
assert.equal(revokedConsentStatus.data.eligibility_verified, false);

// A fresh eligible account has no permission until an explicit consent event exists.
let status = await consent(owner, "status");
assertHttp(status, 200, "Initial consent status");
assert.equal(status.data.enabled, false);
assert.equal(status.data.decision, "none");
assert.equal(status.data.eligibility_verified, true);
assert.equal(status.data.consent_available, true);
assert.equal(status.data.consent_notice_text, noticeText);
assert.equal(status.data.consent_notice_sha256, noticeHash);
assert.equal(status.data.consent_policy_version, policyVersion);

const forgedStatus = await consent(forgedMetadata, "status");
assertHttp(forgedStatus, 200, "Forged user-metadata status");
assert.equal(forgedStatus.data.enabled, false);
assert.equal(forgedStatus.data.reason, "ELIGIBILITY_NOT_VERIFIED");
assert.equal(forgedStatus.data.eligibility_verified, false);
assert.equal(forgedStatus.data.consent_available, false);
assert.equal(forgedStatus.data.consent_notice_text, undefined);
const forgedGrant = await consent(forgedMetadata, "grant", randomUUID());
assertHttp(forgedGrant, 403, "Forged user-metadata grant");
assert.equal(forgedGrant.data.code, "ELIGIBILITY_NOT_VERIFIED");

const supervisedGrant = await consent(supervised, "grant", randomUUID());
assertHttp(supervisedGrant, 403, "Parent-managed account grant");
assert.equal(supervisedGrant.data.code, "ELIGIBILITY_NOT_VERIFIED");

const wrongNoticeUser = await createTestUser("wrong-notice");
const wrongNoticeGrant = await consent(wrongNoticeUser, "grant", randomUUID(), "0".repeat(64));
assertHttp(wrongNoticeGrant, 503, "Mismatched notice hash grant");
assert.equal(wrongNoticeGrant.data.code, "CONSENT_NOTICE_NOT_CONFIGURED");

// An explicit, server-configured local-only notice and consent event enable the test account.
const grantKey = randomUUID();
let granted = await consent(owner, "grant", grantKey);
assertHttp(granted, 200, "Consent grant");
assert.equal(granted.data.enabled, true);
assert.equal(granted.data.decision, "granted");

const replayedGrant = await consent(owner, "grant", grantKey);
assertHttp(replayedGrant, 200, "Consent grant idempotency replay");
assert.equal(replayedGrant.data.replayed, true);
assert.equal(replayedGrant.data.enabled, true);

// Insert evidence for two different users. The reader must use the caller JWT/RLS scope.
await insertEvidence(owner.id, { concept: "Addition", question: "5 plus 7", outcome: "correct", independence: "independent", supportLevel: "none" });
await insertEvidence(owner.id, { concept: "Addition", question: "8 plus 9", outcome: "correct", independence: "independent", supportLevel: "none" });
await insertEvidence(owner.id, { concept: "Multiplication", question: "3 times 4", outcome: "incorrect", independence: "unknown", supportLevel: "unknown", ageHours: 48 });
await insertEvidence(owner.id, { concept: "Division", question: "12 divided by 3", outcome: "incorrect", independence: "unknown", supportLevel: "unknown", ageHours: -12 });
await insertEvidence(other.id, { concept: "Fractions", question: "one half plus one quarter", outcome: "correct", independence: "independent", supportLevel: "none" });

const ownerSummary = await learnerRecord(owner, "summary");
assertHttp(ownerSummary, 200, "Owner summary");
assert.equal(ownerSummary.data.evidence_count, 4);
assert.equal(ownerSummary.data.history_complete, true);
assert.equal(ownerSummary.data.concepts.find(item => item.concept === "Addition")?.status, "secure",
  "Two distinct independent correct checks should secure the exact concept.");

const otherGranted = await consent(other, "grant", randomUUID());
assertHttp(otherGranted, 200, "Second user's consent grant");
assert.equal(otherGranted.data.enabled, true);
const otherSummary = await learnerRecord(other, "summary");
assertHttp(otherSummary, 200, "Other-user summary");
assert.equal(otherSummary.data.evidence_count, 1);
assert.equal(otherSummary.data.concepts[0]?.concept, "Fractions");

// Direct REST reads honor RLS; a cross-account filter cannot reveal another learner's rows.
const crossAccountRead = await jsonRequest(
  "/rest/v1/learning_evidence_events?select=user_id,concept&user_id=eq." + encodeURIComponent(other.id),
  { headers: { apikey: anonKey, Authorization: "Bearer " + owner.token } },
);
assertHttp(crossAccountRead, 200, "Cross-account evidence query");
assert.deepEqual(crossAccountRead.data, [], "RLS must hide other learners' evidence.");

const ownerReview = await learnerRecord(owner, "review_queue");
assertHttp(ownerReview, 200, "Review queue");
assert.ok(ownerReview.data.items.some(item => item.concept === "Multiplication"),
  "An overdue incorrect attempt should enter the due review queue.");
assert.ok(ownerReview.data.upcoming_items.some(item => item.concept === "Division"),
  "A review scheduled in the next 14 days should appear in the upcoming review queue.");
assert.equal(ownerReview.data.due_count, 1);
assert.ok(ownerReview.data.upcoming_items.some(item => item.concept === "Addition"),
  "A secure concept with its later scheduled review must appear in the upcoming queue.");
assert.equal(ownerReview.data.upcoming_count, 2);
assert.equal(ownerReview.data.review_horizon_days, 14);

const ownerExport = await learnerRecord(owner, "export");
assertHttp(ownerExport, 200, "Owner export");
assert.equal(ownerExport.data.total_records, 4);
assert.equal(ownerExport.data.records.length, 4);
assert.ok(ownerExport.data.records.every(row => row.user_id === undefined),
  "The export must not expose user IDs in the public evidence projection.");
const lifecycleVerifiedRows = ownerExport.data.records.filter(row => row.independence === "independent");
assert.equal(lifecycleVerifiedRows.length, 2);
assert.ok(lifecycleVerifiedRows.every(row => row.independence_basis === "server_assessment_lifecycle"),
  "Only server-lifecycle provenance may appear as independent mastery evidence.");
assert.ok(ownerExport.data.records.filter(row => row.independence === "unknown")
  .every(row => row.independence_basis === "unknown"),
  "Unknown independence must not be upgraded by export.");

// Browser roles cannot append evidence or read the consent ledger directly.
const directWrite = await jsonRequest("/rest/v1/learning_evidence_events", {
  method: "POST",
  headers: {
    apikey: anonKey,
    Authorization: "Bearer " + owner.token,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  },
  body: JSON.stringify({
    user_id: owner.id, thread_id: "browser-write", subject_area: "mathematics",
    concept_key: "mathematics:unauthorized", concept: "Unauthorized",
    event_type: "check_assessed", outcome: "correct", independence: "independent",
    support_level: "none", assessment_key: randomUUID(), attempt_key: randomUUID(),
    source: "tutor_check",
  }),
});
assert.ok(!directWrite.response.ok, "Authenticated browser clients must not append evidence directly.");

const directConsentRead = await jsonRequest("/rest/v1/learning_record_consent_events?select=id", {
  headers: { apikey: anonKey, Authorization: "Bearer " + owner.token },
});
assert.ok(!directConsentRead.response.ok, "Authenticated browser clients must not read the consent ledger directly.");

// Withdrawal blocks access before the append-only audit decision is read.
const withdrawalKey = randomUUID();
const withdrawn = await consent(owner, "withdraw", withdrawalKey);
assertHttp(withdrawn, 200, "Consent withdrawal");
assert.equal(withdrawn.data.enabled, false);
assert.equal(withdrawn.data.access_disabled, true);

const deniedAfterWithdrawal = await learnerRecord(owner, "summary");
assertHttp(deniedAfterWithdrawal, 403, "Learning-record access after withdrawal");
assert.equal(deniedAfterWithdrawal.data.code, "LEARNING_RECORD_NOT_ENABLED");

// Replaying the old grant must not undo a newer withdrawal.
const staleGrantReplay = await consent(owner, "grant", grantKey);
assertHttp(staleGrantReplay, 200, "Stale grant replay");
assert.equal(staleGrantReplay.data.enabled, false);
const stillDenied = await learnerRecord(owner, "summary");
assertHttp(stillDenied, 403, "Stale grant must not restore access");

// A new explicit grant can restore access; another user's authorization remains independent.
const regranted = await consent(owner, "grant", randomUUID());
assertHttp(regranted, 200, "New consent grant after withdrawal");
assert.equal(regranted.data.enabled, true);
const restoredSummary = await learnerRecord(owner, "summary");
assertHttp(restoredSummary, 200, "Learning-record access after new grant");
assert.equal(restoredSummary.data.evidence_count, 4);
const otherStillEnabled = await learnerRecord(other, "summary");
assertHttp(otherStillEnabled, 200, "Other user's independent consent");

async function verifyAssessmentRpcLifecycle(user, supported) {
  const latestConsent = await jsonRequest(
    "/rest/v1/learning_record_consent_events?select=id,decision&user_id=eq." + encodeURIComponent(user.id) + "&order=event_sequence.desc&limit=1",
    { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
  );
  assert.equal(latestConsent.response.status, 200, "Service role must read the latest consent event.");
  assert.equal(latestConsent.data?.[0]?.decision, "granted", "RPC test user must have current consent.");
  const threadId = "ci-assessment-" + randomUUID();
  const assessmentId = randomUUID();
  const fingerprint = value => createHash("sha256").update(value).digest("hex");
  const issued = await jsonRequest("/rest/v1/rpc/issue_learning_assessment", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_user_id: user.id,
      p_thread_id: threadId,
      p_assessment_id: assessmentId,
      p_consent_event_id: latestConsent.data[0].id,
      p_subject_area: "mathematics",
      p_concept_key: "mathematics:local-rpc-check",
      p_concept: "Local RPC check",
      p_path_id: "local-rpc-validation",
      p_question_sha256: fingerprint(randomUUID()),
      p_assessment_key: fingerprint(randomUUID()),
      p_context_key: fingerprint(randomUUID()),
      p_support_seen: supported,
      p_supersedes_assessment_id: null,
    }),
  });
  assert.equal(issued.response.status, 200, "Atomic assessment issuance RPC failed: " + JSON.stringify(issued.data));
  assert.equal(issued.data?.[0]?.issued, true, "Atomic assessment issuance must confirm the new session.");
  assert.equal(issued.data?.[0]?.assessment_id, assessmentId);

  const lockToken = randomUUID();
  const locked = await jsonRequest(
    "/rest/v1/learning_assessment_sessions?user_id=eq." + encodeURIComponent(user.id)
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
  assert.equal(locked.response.status, 200, "Service role must be able to claim the pending assessment in the isolated test.");
  assert.equal(locked.data?.length, 1, "The test assessment should receive exactly one request lease.");

  const attemptKey = fingerprint("r42-tutor-assessment|" + user.id + "|" + assessmentId);
  const completed = await jsonRequest("/rest/v1/rpc/complete_learning_assessment", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_user_id: user.id,
      p_thread_id: threadId,
      p_assessment_id: assessmentId,
      p_lock_token: lockToken,
      p_outcome: "correct",
      p_attempt_key: attemptKey,
    }),
  });
  assert.equal(completed.response.status, 200, "Atomic assessment completion RPC failed: " + JSON.stringify(completed.data));
  assert.equal(completed.data?.[0]?.completed, true, "Assessment completion must be confirmed.");
  assert.ok(completed.data?.[0]?.event_id, "Atomic completion must return the appended evidence ID.");

  const evidence = await jsonRequest(
    "/rest/v1/learning_evidence_events?select=id,independence,independence_basis,support_level&user_id=eq."
      + encodeURIComponent(user.id) + "&attempt_key=eq." + encodeURIComponent(attemptKey),
    { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
  );
  assert.equal(evidence.response.status, 200, "The atomic RPC evidence event should be readable by the server role.");
  assert.equal(evidence.data?.length, 1, "Atomic completion must append exactly one event.");
  assert.equal(evidence.data[0].id, completed.data[0].event_id);
  assert.equal(evidence.data[0].independence, supported ? "supported" : "independent");
  assert.equal(evidence.data[0].independence_basis, supported ? "unknown" : "server_assessment_lifecycle");
  assert.equal(evidence.data[0].support_level, supported ? "unknown" : "none");
}

await verifyAssessmentRpcLifecycle(owner, false);

await verifyAssessmentRpcLifecycle(owner, true);

// Owner-requested deletion remains available after consent withdrawal/regrant,
// but requires an exact confirmation, rejects client-supplied owner IDs, blocks
// future collection first, and removes only this learner's evidence/session rows.
const ownerEvidenceBeforeDelete = await jsonRequest(
  "/rest/v1/learning_evidence_events?select=id&user_id=eq." + encodeURIComponent(owner.id),
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
const ownerSessionsBeforeDelete = await jsonRequest(
  "/rest/v1/learning_assessment_sessions?select=id&user_id=eq." + encodeURIComponent(owner.id),
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(ownerEvidenceBeforeDelete, 200, "Owner evidence before deletion");
assertHttp(ownerSessionsBeforeDelete, 200, "Owner assessment sessions before deletion");
assert.ok(ownerEvidenceBeforeDelete.data.length >= 6, "Deletion fixture must contain multiple learner evidence events.");
assert.ok(ownerSessionsBeforeDelete.data.length >= 2, "Deletion fixture must contain completed assessment sessions.");

const invalidDelete = await invoke("learning-record", owner, {
  action: "delete_record",
  confirmed: true,
  confirmation_phrase: "DELETE THE WRONG THING",
}, randomUUID());
assertHttp(invalidDelete, 400, "Deletion without the exact confirmation phrase");
assert.equal(invalidDelete.data.code, "DELETE_CONFIRMATION_REQUIRED");

const forgedDelete = await invoke("learning-record", owner, {
  action: "delete_record",
  confirmed: true,
  confirmation_phrase: "DELETE MY LEARNING RECORD",
  user_id: other.id,
}, randomUUID());
assertHttp(forgedDelete, 400, "Deletion with a client-supplied owner ID");
assert.equal(forgedDelete.data.code, "INVALID_REQUEST_FIELDS");

const otherEvidenceBeforeDelete = await jsonRequest(
  "/rest/v1/learning_evidence_events?select=id&user_id=eq." + encodeURIComponent(other.id),
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(otherEvidenceBeforeDelete, 200, "Other user's evidence before owner deletion");

const deletionKey = randomUUID();
const deletedOwnerRecord = await invoke("learning-record", owner, {
  action: "delete_record",
  confirmed: true,
  confirmation_phrase: "DELETE MY LEARNING RECORD",
}, deletionKey);
assertHttp(deletedOwnerRecord, 200, "Owner learning-record deletion");
assert.equal(deletedOwnerRecord.data.future_collection_disabled, true);
assert.equal(deletedOwnerRecord.data.deleted_evidence_events, ownerEvidenceBeforeDelete.data.length);
assert.equal(deletedOwnerRecord.data.deleted_assessment_sessions, ownerSessionsBeforeDelete.data.length);
assert.equal(deletedOwnerRecord.data.consent_audit_retained, true);

const ownerEvidenceAfterDelete = await jsonRequest(
  "/rest/v1/learning_evidence_events?select=id&user_id=eq." + encodeURIComponent(owner.id),
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
const ownerSessionsAfterDelete = await jsonRequest(
  "/rest/v1/learning_assessment_sessions?select=id&user_id=eq." + encodeURIComponent(owner.id),
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(ownerEvidenceAfterDelete, 200, "Owner evidence after deletion");
assertHttp(ownerSessionsAfterDelete, 200, "Owner assessment sessions after deletion");
assert.deepEqual(ownerEvidenceAfterDelete.data, [], "Deletion must remove all owner learning evidence.");
assert.deepEqual(ownerSessionsAfterDelete.data, [], "Deletion must remove all owner assessment sessions.");

const ownerConsentAfterDelete = await jsonRequest(
  "/rest/v1/learning_record_consent_events?select=decision,event_sequence&user_id=eq." +
    encodeURIComponent(owner.id) + "&order=event_sequence.desc&limit=1",
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(ownerConsentAfterDelete, 200, "Owner consent audit after deletion");
assert.equal(ownerConsentAfterDelete.data[0]?.decision, "withdrawn",
  "Deletion must preserve the append-only consent audit and record withdrawal.");

const ownerRecordAfterDelete = await learnerRecord(owner, "summary");
assertHttp(ownerRecordAfterDelete, 403, "Learning-record read after deletion");
assert.equal(ownerRecordAfterDelete.data.code, "LEARNING_RECORD_NOT_ENABLED");

const replayedDeletion = await invoke("learning-record", owner, {
  action: "delete_record",
  confirmed: true,
  confirmation_phrase: "DELETE MY LEARNING RECORD",
}, deletionKey);
assertHttp(replayedDeletion, 200, "Idempotent deletion replay");
assert.equal(replayedDeletion.data.deleted_evidence_events, 0);
assert.equal(replayedDeletion.data.deleted_assessment_sessions, 0);
assert.equal(replayedDeletion.data.consent_audit_retained, true);

const otherEvidenceAfterDelete = await jsonRequest(
  "/rest/v1/learning_evidence_events?select=id&user_id=eq." + encodeURIComponent(other.id),
  { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
);
assertHttp(otherEvidenceAfterDelete, 200, "Other user's evidence after owner deletion");
assert.equal(otherEvidenceAfterDelete.data.length, otherEvidenceBeforeDelete.data.length,
  "Deleting one learner's data must not touch another learner's evidence.");
const otherStillEnabledAfterDelete = await learnerRecord(other, "summary");
assertHttp(otherStillEnabledAfterDelete, 200, "Other user's independent record after owner deletion");


// Exercise the actual Agent Edge Function with isolated Auth/JWT, consent,
// assessment RPCs and a CI-only OpenAI-compatible mock provider.
const agentOwner = await createTestUser("agent-lifecycle", { admin: true });
const agentGrant = await consent(agentOwner, "grant", randomUUID());
assertHttp(agentGrant, 200, "Agent lifecycle consent grant");
assert.equal(agentGrant.data.enabled, true);

async function agentTurnFor(user, threadId, prompt, history = [], tutorState = null, slug = "agent") {
  return invoke(slug, user, {
    prompt,
    mode: "teach",
    intent: "check",
    thread_id: threadId,
    history,
    tutor_state: tutorState,
    time_zone: "UTC",
  });
}

async function agentTurn(threadId, prompt, history = [], tutorState = null) {
  return agentTurnFor(agentOwner, threadId, prompt, history, tutorState);
}

async function readAgentSession(threadId, user = agentOwner) {
  const result = await jsonRequest(
    "/rest/v1/learning_assessment_sessions?select=assessment_id,thread_id,subject_area,concept_key,concept,question_sha256,support_seen,status,request_lock_token&user_id=eq."
      + encodeURIComponent(user.id) + "&thread_id=eq." + encodeURIComponent(threadId),
    { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
  );
  assert.equal(result.response.status, 200, "Service role must inspect the server-owned Agent assessment session.");
  assert.equal(result.data?.length, 1, "The Agent must own exactly one current session per learner/thread.");
  return result.data[0];
}

async function readAgentEvidence(assessmentId, user = agentOwner) {
  const attemptKey = createHash("sha256")
    .update("r42-tutor-assessment|" + user.id + "|" + assessmentId)
    .digest("hex");
  const result = await jsonRequest(
    "/rest/v1/learning_evidence_events?select=id,thread_id,outcome,independence,independence_basis,support_level,attempt_key&user_id=eq."
      + encodeURIComponent(user.id) + "&attempt_key=eq." + encodeURIComponent(attemptKey),
    { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } },
  );
  assert.equal(result.response.status, 200, "Service role must read the Agent-appended evidence event.");
  return result.data;
}

const question = "What is 2 + 2?";
const baseHistory = reply => [{ role: "assistant", content: reply }];

// Unaided answer: verify server-issued question, atomic completion and independent provenance.
const independentThread = "agent-independent-" + randomUUID();
const independentIssue = await agentTurn(independentThread, "R42-CHECK-START");
assertHttp(independentIssue, 200, "Agent initial independent check");
assert.ok(independentIssue.data.reply.includes(question), "The actual Agent must return the final learner-facing check.");
const independentPending = await readAgentSession(independentThread);
assert.equal(independentPending.status, "active");
assert.equal(independentPending.support_seen, false);
assert.equal(independentPending.concept_key, "mathematics:addition");
const independentAnswer = await agentTurn(
  independentThread,
  "R42-CHECK-ANSWER 4",
  baseHistory(independentIssue.data.reply),
  independentIssue.data.learning_state,
);
assertHttp(independentAnswer, 200, "Agent independent answer");
assert.equal(independentAnswer.data.learning_state.independentCheck, true,
  "The mock deliberately claims independence; evidence provenance must still be server-derived.");
const independentEvidence = await readAgentEvidence(independentPending.assessment_id);
assert.equal(independentEvidence.length, 1, "The unaided Agent answer must append exactly one event.");
assert.equal(independentEvidence[0].outcome, "correct");
assert.equal(independentEvidence[0].independence, "independent");
assert.equal(independentEvidence[0].independence_basis, "server_assessment_lifecycle");
assert.equal(independentEvidence[0].support_level, "none");
const independentCompleted = await readAgentSession(independentThread);
assert.equal(independentCompleted.status, "completed");
assert.equal(independentCompleted.request_lock_token, null);
 
// A contradictory model grade and explanation must be overridden by the
// deterministic server check for a verified simple integer-addition question.
const arithmeticThread = "agent-arithmetic-guard-" + randomUUID();
const arithmeticIssue = await agentTurn(arithmeticThread, "R42-CHECK-ARITHMETIC-START");
assertHttp(arithmeticIssue, 200, "Agent deterministic arithmetic initial check");
assert.ok(arithmeticIssue.data.reply.includes("What is 4 + 3?"));
const arithmeticPending = await readAgentSession(arithmeticThread);
const arithmeticAnswer = await agentTurn(
  arithmeticThread,
  "7",
  baseHistory(arithmeticIssue.data.reply),
  arithmeticIssue.data.learning_state,
);
assertHttp(arithmeticAnswer, 200, "Agent deterministic arithmetic answer");
assert.equal(arithmeticAnswer.data.learning_state.lastCheck, "correct");
assert.equal(arithmeticAnswer.data.learning_state.assessedConcept, "Addition");
assert.ok(arithmeticAnswer.data.reply.includes("Correct. 4 + 3 = 7."));
assert.ok(!/4\s*\+\s*3\s+equals?\s+5/i.test(arithmeticAnswer.data.reply),
  "The Agent must not expose a contradictory model-authored sum.");
const arithmeticEvidence = await readAgentEvidence(arithmeticPending.assessment_id);
assert.equal(arithmeticEvidence.length, 1, "The deterministic answer must complete exactly one assessment event.");
assert.equal(arithmeticEvidence[0].outcome, "correct",
  "Persisted evidence must use the independently computed integer-addition outcome.");
assert.equal(arithmeticEvidence[0].independence, "independent");
assert.equal(arithmeticEvidence[0].independence_basis, "server_assessment_lifecycle");
assert.equal(arithmeticEvidence[0].support_level, "none");

 
// The preview route must execute the same R42 provenance lifecycle as the production route.
const previewThread = "agent-preview-parity-" + randomUUID();
const previewIssue = await agentTurnFor(
  agentOwner, previewThread, "R42-CHECK-START", [], null, "agent-tutor-preview",
);
assertHttp(previewIssue, 200, "Preview Agent initial check");
assert.ok(previewIssue.data.reply.includes(question));
const previewPending = await readAgentSession(previewThread);
assert.equal(previewPending.support_seen, false);
const previewAnswer = await agentTurnFor(
  agentOwner,
  previewThread,
  "R42-CHECK-ANSWER 4",
  baseHistory(previewIssue.data.reply),
  previewIssue.data.learning_state,
  "agent-tutor-preview",
);
assertHttp(previewAnswer, 200, "Preview Agent independent answer");
const previewEvidence = await readAgentEvidence(previewPending.assessment_id);
assert.equal(previewEvidence.length, 1);
assert.equal(previewEvidence[0].independence, "independent");
assert.equal(previewEvidence[0].independence_basis, "server_assessment_lifecycle");
assert.equal(previewEvidence[0].support_level, "none");

// Hint flow: the exact same question is reissued, so support must carry forward.
const supportedThread = "agent-supported-" + randomUUID();
const supportedIssue = await agentTurn(supportedThread, "R42-CHECK-START");
assertHttp(supportedIssue, 200, "Agent supported-flow initial check");
const supportedBeforeHint = await readAgentSession(supportedThread);
assert.equal(supportedBeforeHint.support_seen, false);
const hinted = await agentTurn(
  supportedThread,
  "R42-CHECK-HINT",
  baseHistory(supportedIssue.data.reply),
  supportedIssue.data.learning_state,
);
assertHttp(hinted, 200, "Agent hint request");
assert.ok(hinted.data.reply.includes(question), "The hint response must reissue the exact same final question.");
const supportedAfterHint = await readAgentSession(supportedThread);
assert.notEqual(supportedAfterHint.assessment_id, supportedBeforeHint.assessment_id,
  "The same-question retry must be a newly issued assessment session.");
assert.equal(supportedAfterHint.support_seen, true,
  "Support must carry forward when the exact same keyed question is reissued.");
const supportedAnswer = await agentTurn(
  supportedThread,
  "R42-CHECK-ANSWER 4",
  baseHistory(hinted.data.reply),
  hinted.data.learning_state,
);
assertHttp(supportedAnswer, 200, "Agent supported answer");
assert.equal(supportedAnswer.data.learning_state.independentCheck, true,
  "The mock deliberately emits a false independentCheck flag after a hint.");
const supportedEvidence = await readAgentEvidence(supportedAfterHint.assessment_id);
assert.equal(supportedEvidence.length, 1, "The supported Agent answer must append exactly one event.");
assert.equal(supportedEvidence[0].outcome, "correct");
assert.equal(supportedEvidence[0].independence, "supported");
assert.equal(supportedEvidence[0].independence_basis, "unknown");
assert.equal(supportedEvidence[0].support_level, "unknown");

// A first tutor check requested as a hint is supported from the outset.
const firstHintThread = "agent-first-hint-" + randomUUID();
const firstHint = await agentTurn(firstHintThread, "R42-CHECK-HINT");
assertHttp(firstHint, 200, "Agent first-turn hint request");
const firstHintSession = await readAgentSession(firstHintThread);
assert.equal(firstHintSession.support_seen, true,
  "A first assessment issued as part of an explicit hint request must start supported.");
const firstHintAnswer = await agentTurn(
  firstHintThread,
  "R42-CHECK-ANSWER 4",
  baseHistory(firstHint.data.reply),
  firstHint.data.learning_state,
);
assertHttp(firstHintAnswer, 200, "Agent first-turn supported answer");
const firstHintEvidence = await readAgentEvidence(firstHintSession.assessment_id);
assert.equal(firstHintEvidence.length, 1);
assert.equal(firstHintEvidence[0].independence, "supported");
assert.equal(firstHintEvidence[0].independence_basis, "unknown");
assert.equal(firstHintEvidence[0].support_level, "unknown");

// A genuinely new question starts a fresh provenance window even after a supported attempt.
const newQuestionThread = "agent-new-question-" + randomUUID();
const newQuestionIssue = await agentTurn(newQuestionThread, "R42-CHECK-START");
assertHttp(newQuestionIssue, 200, "Agent new-question initial check");
const oldSupported = await readAgentSession(newQuestionThread);
const sameQuestionHint = await agentTurn(
  newQuestionThread,
  "R42-CHECK-HINT",
  baseHistory(newQuestionIssue.data.reply),
  newQuestionIssue.data.learning_state,
);
assertHttp(sameQuestionHint, 200, "Agent same-question support hint");
const oldSupportedAfterHint = await readAgentSession(newQuestionThread);
assert.equal(oldSupportedAfterHint.support_seen, true);
const changedQuestionHint = await agentTurn(
  newQuestionThread,
  "R42-CHECK-HINT-NEW",
  baseHistory(sameQuestionHint.data.reply),
  sameQuestionHint.data.learning_state,
);
assertHttp(changedQuestionHint, 200, "Agent genuinely new question after hint");
assert.ok(changedQuestionHint.data.reply.includes("What is 3 + 2?"),
  "The model must issue a genuinely different final question.");
const freshQuestionSession = await readAgentSession(newQuestionThread);
assert.notEqual(freshQuestionSession.assessment_id, oldSupportedAfterHint.assessment_id);
assert.notEqual(freshQuestionSession.question_sha256, oldSupportedAfterHint.question_sha256);
assert.equal(freshQuestionSession.support_seen, false,
  "Support must not carry to a genuinely new question.");
const freshQuestionAnswer = await agentTurn(
  newQuestionThread,
  "R42-CHECK-ANSWER-NEW 5",
  baseHistory(changedQuestionHint.data.reply),
  changedQuestionHint.data.learning_state,
);
assertHttp(freshQuestionAnswer, 200, "Agent answer to genuinely new question");
const freshQuestionEvidence = await readAgentEvidence(freshQuestionSession.assessment_id);
assert.equal(freshQuestionEvidence.length, 1);
assert.equal(freshQuestionEvidence[0].outcome, "correct");
assert.equal(freshQuestionEvidence[0].independence, "independent");
assert.equal(freshQuestionEvidence[0].independence_basis, "server_assessment_lifecycle");
assert.equal(freshQuestionEvidence[0].support_level, "none");

// Withdrawal while the model is generating must stop evidence completion.
const withdrawalUser = await createTestUser("agent-withdrawal", { admin: true });
const withdrawalGrant = await consent(withdrawalUser, "grant", randomUUID());
assertHttp(withdrawalGrant, 200, "Agent withdrawal test consent grant");
assert.equal(withdrawalGrant.data.enabled, true);
const withdrawalThread = "agent-withdrawal-" + randomUUID();
const withdrawalIssue = await agentTurnFor(withdrawalUser, withdrawalThread, "R42-CHECK-START");
assertHttp(withdrawalIssue, 200, "Agent withdrawal initial check");
const withdrawalSession = await readAgentSession(withdrawalThread, withdrawalUser);
const inFlightAnswer = agentTurnFor(
  withdrawalUser,
  withdrawalThread,
  "R42-CHECK-WITHDRAW",
  baseHistory(withdrawalIssue.data.reply),
  withdrawalIssue.data.learning_state,
);
await new Promise(resolve => setTimeout(resolve, 250));
const withdrawnDuringGeneration = await consent(withdrawalUser, "withdraw", randomUUID());
assertHttp(withdrawnDuringGeneration, 200, "Consent withdrawal while Agent response is in flight");
assert.equal(withdrawnDuringGeneration.data.enabled, false);
const afterWithdrawalTurn = await inFlightAnswer;
assertHttp(afterWithdrawalTurn, 200, "Agent response after mid-flight consent withdrawal");
const withdrawalEvidence = await readAgentEvidence(withdrawalSession.assessment_id, withdrawalUser);
assert.equal(withdrawalEvidence.length, 0,
  "The Agent must not append an evidence event after the learner withdraws consent.");
const withdrawnSession = await readAgentSession(withdrawalThread, withdrawalUser);
assert.equal(withdrawnSession.status, "active",
  "The server assessment must remain incomplete after consent withdrawal.");
assert.equal(withdrawnSession.request_lock_token, null,
  "The request lease must be released when consent changes before completion.");

// Concurrent identical turns: one request owns the server lease, the competitor conflicts,
// and only the winning turn may append the evidence event.
const concurrentThread = "agent-concurrent-" + randomUUID();
const concurrentIssue = await agentTurn(concurrentThread, "R42-CHECK-START");
assertHttp(concurrentIssue, 200, "Agent concurrent-flow initial check");
const concurrentPending = await readAgentSession(concurrentThread);
const concurrentHistory = baseHistory(concurrentIssue.data.reply);
const concurrentResults = await Promise.all([
  agentTurn(concurrentThread, "R42-CHECK-PARALLEL", concurrentHistory, concurrentIssue.data.learning_state),
  agentTurn(concurrentThread, "R42-CHECK-PARALLEL", concurrentHistory, concurrentIssue.data.learning_state),
]);
const concurrentStatuses = concurrentResults.map(result => result.response.status).sort((a, b) => a - b);
assert.deepEqual(concurrentStatuses, [200, 409],
  "Only one concurrent Agent request may claim the same pending assessment.");
const concurrentEvidence = await readAgentEvidence(concurrentPending.assessment_id);
assert.equal(concurrentEvidence.length, 1, "Concurrent replay must append at most one evidence event.");
assert.equal(concurrentEvidence[0].independence, "independent");
assert.equal(concurrentEvidence[0].independence_basis, "server_assessment_lifecycle");

console.log("R42 local Supabase integration passed: Auth/JWT, trusted eligibility, consent withdrawal during model generation, RLS, append-only evidence, atomic RPCs, actual production and preview Agent HTTP integration, first-turn support, exact-question support carry-forward, new-question independence, forged AI independence claims and concurrent request leasing.");
