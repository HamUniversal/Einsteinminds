import assert from "node:assert/strict";
import { isTrustedAdmin } from "../supabase/functions/_shared/admin-auth.mjs";
import { resolvePrimaryProviderBaseUrl } from "../supabase/functions/_shared/ai-provider-url.mjs";
import {
  buildTutorEvidenceEvent,
  buildTutorAssessmentSession,
  buildServerVerifiedTutorEvidenceEvent,
  extractFinalTutorQuestion,
  hmacSha256,
  isExplicitTutorSupportRequest,
  shouldCarryTutorAssessmentSupport,
  shouldStartTutorAssessmentSupported,
  tutorAssessmentQuestionMatches,
  tutorAssessmentResultMatches,
  verifySimpleIntegerAdditionAssessment,
  fetchProjectionHistory,
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
  projectConcepts,
  reviewDueAt,
  normalizeConceptKey,
} from "../supabase/functions/_shared/learning-evidence.js";

const trustedAdminByRole = { id: "admin-role", app_metadata: { role: "admin" } };
const trustedAdminByRoles = { id: "admin-roles", app_metadata: { roles: ["learner", "ADMIN"] } };
const trustedAdminByFlag = { id: "admin-flag", app_metadata: { is_admin: true } };
const trustedAdminByEmail = {
  id: "admin-email",
  email: "Owner@Example.com",
  email_confirmed_at: "2026-12-01T12:00:00.000Z",
  app_metadata: {},
};
assert.equal(isTrustedAdmin(trustedAdminByRole, ""), true);
assert.equal(isTrustedAdmin(trustedAdminByRoles, ""), true);
assert.equal(isTrustedAdmin(trustedAdminByFlag, ""), true);
assert.equal(isTrustedAdmin(trustedAdminByEmail, "owner@example.com"), true);
assert.equal(isTrustedAdmin({ ...trustedAdminByEmail, email_confirmed_at: null }, "owner@example.com"), false);
assert.equal(isTrustedAdmin({ ...trustedAdminByEmail, email: "other@example.com" }, "owner@example.com"), false);
assert.equal(isTrustedAdmin({ id: "forged", user_metadata: { role: "admin", is_admin: true } }, ""), false);

const consentedAdult = {
  id: "11111111-1111-4111-8111-111111111111",
  app_metadata: {
    account_type: "learner_minimum_age",
    learning_record_eligibility_verified: true,
    learning_record_eligibility_policy_version: "r42-eligibility-v1",
    learning_record_eligibility_verified_at: "2026-11-29T00:00:00.000Z",
    learning_record_eligibility_reference: "33333333-3333-4333-8333-333333333333",
  },
  user_metadata: { account_type: "learner_minimum_age" },
};
const activeConsentEvent = {
  id: "22222222-2222-4222-8222-222222222222",
  user_id: consentedAdult.id,
  actor_user_id: consentedAdult.id,
  actor_type: "self",
  decision: "granted",
  purpose: "longitudinal_learning_evidence",
  consent_policy_version: "r42-learning-record-v1",
  notice_sha256: "a".repeat(64),
  eligibility_policy_version: "r42-eligibility-v1",
  eligibility_reference_id: consentedAdult.app_metadata.learning_record_eligibility_reference,
  schema_version: 1,
  created_at: "2026-11-30T00:00:00.000Z",
};
assert.equal(hasTrustedLearningRecordEligibility(consentedAdult), true, "Only a server-verified eligible account may request consent.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, activeConsentEvent), true, "An authenticated self-grant with matching consent and eligibility provenance enables the feature.");
assert.equal(hasTrustedLearningRecordConsent({
  ...consentedAdult,
  app_metadata: { ...consentedAdult.app_metadata, learning_record_consent_blocked: true },
}, activeConsentEvent), false, "A server-side withdrawal deny marker overrides an earlier grant.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, null), false, "Missing consent ledger event keeps the feature disabled.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, decision: "withdrawn",
}), false, "A later withdrawal disables the feature.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, user_id: "44444444-4444-4444-8444-444444444444",
}), false, "A consent event for another account cannot grant access.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, actor_user_id: "44444444-4444-4444-8444-444444444444",
}), false, "A mismatched actor cannot grant access.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, consent_policy_version: "obsolete",
}), false, "An obsolete consent notice version fails closed.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, notice_sha256: "invalid",
}), false, "A malformed consent notice hash fails closed.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, eligibility_reference_id: "44444444-4444-4444-8444-444444444444",
}), false, "Consent must reference the exact server-verified eligibility decision.");
assert.equal(hasTrustedLearningRecordConsent(consentedAdult, {
  ...activeConsentEvent, created_at: "not-a-timestamp",
}), false, "Consent timestamps must be valid server timestamps.");
assert.equal(hasTrustedLearningRecordEligibility({
  id: consentedAdult.id,
  user_metadata: {
    account_type: "learner_minimum_age",
    learning_record_eligibility_verified: true,
  },
}), false, "User-editable metadata cannot grant eligibility.");
assert.equal(hasTrustedLearningRecordConsent({
  ...consentedAdult,
  user_metadata: { account_type: "parent_managed_child", age_band: "parent_managed" },
}, activeConsentEvent), false, "A supervised-child signal vetoes consent.");
assert.equal(hasTrustedLearningRecordEligibility({
  ...consentedAdult,
  app_metadata: { ...consentedAdult.app_metadata, account_type: "parent_managed_child" },
}), false, "Parent-managed child accounts are never enabled by the adult/learner path.");
assert.equal(hasTrustedLearningRecordEligibility({
  ...consentedAdult,
  app_metadata: { ...consentedAdult.app_metadata, learning_record_eligibility_verified: false },
}), false, "Missing eligibility verification fails closed.");

function mockLatestConsentDb(event, error = null) {
  const calls = [];
  const db = {
    from(table) {
      assert.equal(table, "learning_record_consent_events");
      return {
        select(columns) {
          assert.ok(columns.includes("eligibility_reference_id"));
          assert.ok(columns.includes("event_sequence"));
          return {
            userId: null,
            orders: [],
            eq(field, value) { assert.equal(field, "user_id"); this.userId = value; return this; },
            order(field, options) { this.orders.push({ field, ascending: options.ascending }); return this; },
            limit(value) { assert.equal(value, 1); return this; },
            maybeSingle() {
              calls.push({ userId: this.userId, orders: this.orders });
              return Promise.resolve({ data: event, error });
            },
          };
        },
      };
    },
  };
  return { db, calls };
}
const activeConsentDb = mockLatestConsentDb(activeConsentEvent);
const activeConsentState = await getLatestLearningRecordConsent(activeConsentDb.db, consentedAdult);
assert.equal(activeConsentState.enabled, true, "Latest active ledger grant enables evidence.");
assert.equal(activeConsentDb.calls[0].userId, consentedAdult.id, "Consent history is scoped to the authenticated user.");
assert.deepEqual(activeConsentDb.calls[0].orders.map(item => item.field), ["event_sequence"]);
const withdrawnConsentDb = mockLatestConsentDb({ ...activeConsentEvent, decision: "withdrawn" });
const withdrawnConsentState = await getLatestLearningRecordConsent(withdrawnConsentDb.db, consentedAdult);
assert.equal(withdrawnConsentState.enabled, false, "The latest withdrawal wins.");
const failedConsentDb = mockLatestConsentDb(null, { code: "MOCK_CONSENT_DB_ERROR" });
const failedConsentState = await getLatestLearningRecordConsent(failedConsentDb.db, consentedAdult);
assert.equal(failedConsentState.enabled, false);
assert.equal(failedConsentState.error.code, "MOCK_CONSENT_DB_ERROR");

const base = {
  userId: "user-1",
  threadId: "thread-a",
  prompt: "The answer is 12.",
  priorQuestion: "What is 5 + 7?",
  learningState: {
    subjectArea: "mathematics",
    assessedConcept: "Addition",
    lastCheck: "correct",
    independentCheck: true,
    evidence: "The learner's private response should not be persisted.",
  },
};
const event = await buildTutorEvidenceEvent(base);
assert.ok(event, "A valid assessed check creates an event.");
assert.equal(event.user_id, "user-1");
assert.equal(event.thread_id, "thread-a");
assert.equal(event.independence, "unknown", "An AI-authored independence marker is not provenance.");
assert.equal(event.independence_basis, "unknown");
assert.equal(event.support_level, "unknown");
assert.equal(event.outcome, "correct");
assert.ok(!("prompt" in event) && !("priorQuestion" in event) && !("evidence_note" in event), "Raw learner answer, tutor question and evidence prose are not stored.");
assert.equal(event.attempt_key.length, 64);
assert.equal(event.assessment_key.length, 64);
assert.equal(event.concept_key, "mathematics:addition");

const retry = await buildTutorEvidenceEvent(base);
assert.equal(retry.attempt_key, event.attempt_key, "Identical request retries are idempotent.");
assert.equal(retry.assessment_key, event.assessment_key);
const otherThread = await buildTutorEvidenceEvent({ ...base, threadId: "thread-b" });
assert.notEqual(otherThread.attempt_key, event.attempt_key, "A separate thread has a separate attempt identity.");
assert.equal(otherThread.assessment_key, event.assessment_key, "The same check is recognisable across threads.");
assert.equal(await buildTutorEvidenceEvent({ ...base, threadId: "" }), null, "Thread identity is required.");
assert.equal(await buildTutorEvidenceEvent({ ...base, priorQuestion: "" }), null, "A previous tutor question is required.");
assert.equal(await buildTutorEvidenceEvent({
  ...base,
  learningState: { ...base.learningState, assessedConcept: "— / !!!" },
}), null, "A concept that normalizes to an empty canonical key must be rejected.");
assert.equal(await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, lastCheck: "not_assessed" } }), null);

const partial = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, lastCheck: "partial", independentCheck: true } });
assert.equal(partial.independence, "unknown", "A model claim cannot prove an unaided partial response.");
assert.equal(partial.independence_basis, "unknown");
assert.equal(partial.support_level, "unknown");
const independentIncorrect = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, lastCheck: "incorrect", independentCheck: true } });
assert.equal(independentIncorrect.independence, "unknown", "A model claim cannot prove an unaided incorrect response.");
assert.equal(independentIncorrect.independence_basis, "unknown");
assert.equal(independentIncorrect.support_level, "unknown");
const supported = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, independentCheck: false } });
assert.equal(supported.independence, "unknown", "Unknown support is not silently upgraded to supported or independent.");
assert.equal(supported.independence_basis, "unknown");

const lifecycleUser = "11111111-1111-4111-8111-111111111111";
const lifecycleThread = "thread-lifecycle-1";
const lifecycleConsent = "22222222-2222-4222-8222-222222222222";
const lifecycleFingerprintKey = "isolated-test-fingerprint-key";
const firstQuestion = "What is 8 multiplied by 3?";
assert.equal(isExplicitTutorSupportRequest("Can I get a hint?"), true);
assert.equal(isExplicitTutorSupportRequest("Please show me the worked example."), true);
assert.equal(isExplicitTutorSupportRequest("I am stuck and don't understand."), true);
assert.equal(isExplicitTutorSupportRequest("I think the answer is 24. Is that right?"), false);
assert.equal(isExplicitTutorSupportRequest("I think it is 24 because 8 groups of 3 make 24."), false);
assert.equal(shouldStartTutorAssessmentSupported(true, null), true,
  "A check issued as part of a first explicit hint response must begin supported.");
assert.equal(shouldStartTutorAssessmentSupported(false, null), false,
  "An ordinary first check must not be marked supported.");
assert.equal(shouldStartTutorAssessmentSupported(true, { assessment_id: "prior" }), false,
  "Support for an existing question is tracked against that pending session.");
assert.equal(extractFinalTutorQuestion("A short explanation.\n" + firstQuestion), firstQuestion);
assert.equal(extractFinalTutorQuestion("A worked example without a check."), "");
assert.equal(extractFinalTutorQuestion("Question one?\nQuestion two?"), "");
assert.equal(extractFinalTutorQuestion('A short explanation quotes the word "why?" before the final check.\n' + firstQuestion), firstQuestion,
  "A quoted question mark in explanation prose must not suppress a clear final assessment question.");
assert.equal(extractFinalTutorQuestion("Question one? Another sentence continues here.\n" + firstQuestion), "",
  "A separate earlier question keeps the final assessment boundary ambiguous.");
assert.equal(extractFinalTutorQuestion("What changes? And what stays the same?"), "",
  "Two questions on the final line must remain ineligible for assessment issuance.");

const deterministicAddition = verifySimpleIntegerAdditionAssessment(
  "Addition practice.\nWhat is 4 + 3?",
  "7",
  "Correct! 4 + 3 equals 5, not 7.\nNow try another.\nWhat is 5 + 2?",
);
assert.deepEqual(
  {
    left: deterministicAddition?.left,
    right: deterministicAddition?.right,
    expected: deterministicAddition?.expected,
    submitted: deterministicAddition?.submitted,
    outcome: deterministicAddition?.outcome,
    feedback: deterministicAddition?.feedback,
  },
  {
    left: 4, right: 3, expected: 7, submitted: 7, outcome: "correct",
    feedback: "Correct. 4 + 3 = 7.\n\nWhat is 5 + 2?",
  },
  "Server arithmetic verification must correct a contradictory model response for a valid numeric answer.",
);
const incorrectAddition = verifySimpleIntegerAdditionAssessment(
  "What is 4 + 3?",
  "11",
  "That is not correct.\nWhat is 5 + 2?",
);
assert.equal(incorrectAddition?.expected, 7);
assert.equal(incorrectAddition?.outcome, "incorrect");
assert.equal(incorrectAddition?.feedback, "Not quite. 4 + 3 = 7.\n\nWhat is 5 + 2?");
assert.equal(verifySimpleIntegerAdditionAssessment("What is 4 + 3?", "seven"), null,
  "Unparsed verbal answers must fail closed to the existing tutor assessment path.");
assert.equal(verifySimpleIntegerAdditionAssessment("What is 4 x 3?", "12"), null,
  "The addition guard must not claim coverage for other operations.");
assert.equal(verifySimpleIntegerAdditionAssessment("Question one?\nQuestion two?", "7"), null,
  "Ambiguous question boundaries must not be deterministically graded.");


const issuedAssessment = await buildTutorAssessmentSession({
  userId: lifecycleUser,
  threadId: lifecycleThread,
  consentEventId: lifecycleConsent,
  fingerprintKey: lifecycleFingerprintKey,
  learningState: {
    subjectArea: "mathematics",
    currentConcept: "Multiplication",
    learningPath: { pathId: "path-multiplication" },
    assessedConcept: "",
    lastCheck: "not_assessed",
  },
  reply: "Multiplication means equal groups.\n" + firstQuestion,
});
assert.ok(issuedAssessment, "A server-generated final check question creates a pending assessment.");
assert.equal(issuedAssessment.status, "active");
assert.equal(issuedAssessment.support_seen, false);
assert.equal(issuedAssessment.concept_key, "mathematics:multiplication");
assert.equal(issuedAssessment.path_id, "path-multiplication");
assert.equal(issuedAssessment.assessment_key.length, 64);
assert.equal(issuedAssessment.question_sha256.length, 64);
assert.equal(
  await hmacSha256(lifecycleFingerprintKey, lifecycleUser + "|" + issuedAssessment.assessment_id + "|" + firstQuestion.toLowerCase()),
  issuedAssessment.question_sha256,
  "The stored question fingerprint is keyed with the server-side secret and the assessment nonce.",
);
assert.notEqual(
  await hmacSha256("different-test-key", lifecycleUser + "|" + issuedAssessment.assessment_id + "|" + firstQuestion.toLowerCase()),
  issuedAssessment.question_sha256,
  "A database-only fingerprint cannot be recomputed without the server key.",
);
assert.ok(!("question" in issuedAssessment) && !("prompt" in issuedAssessment), "The lifecycle stores only a question fingerprint, not raw question text.");
assert.equal(tutorAssessmentResultMatches(issuedAssessment, {
  subjectArea: "mathematics", assessedConcept: "Multiplication", lastCheck: "correct",
}), true);
assert.equal(tutorAssessmentResultMatches(issuedAssessment, {
  subjectArea: "mathematics", assessedConcept: "Division", lastCheck: "correct",
}), false);
assert.equal(tutorAssessmentResultMatches(issuedAssessment, {
  subjectArea: "mathematics", assessedConcept: "Multiplication", lastCheck: "not_assessed",
}), false);
assert.equal(await tutorAssessmentQuestionMatches(issuedAssessment, "A short explanation.\n" + firstQuestion, lifecycleFingerprintKey), true);
assert.equal(await tutorAssessmentQuestionMatches(issuedAssessment, "A short explanation.\n" + firstQuestion, "wrong-fingerprint-key"), false);
assert.equal(await shouldCarryTutorAssessmentSupport(
  issuedAssessment, "Multiplication means equal groups.\n" + firstQuestion,
  lifecycleFingerprintKey, true,
), true, "A repeated supported question carries its support state.");
assert.equal(await shouldCarryTutorAssessmentSupport(
  issuedAssessment, "Try a new example.\nWhat is 9 multiplied by 4?",
  lifecycleFingerprintKey, true,
), false, "A genuinely new question begins a fresh support window.");
assert.equal(await shouldCarryTutorAssessmentSupport(
  issuedAssessment, "Multiplication means equal groups.\n" + firstQuestion,
  lifecycleFingerprintKey, false,
), false, "An unsupported previous attempt does not inherit support.");
assert.equal(await tutorAssessmentQuestionMatches(issuedAssessment, "A short explanation.\nWhat is 8 divided by 3?", lifecycleFingerprintKey), false);
assert.equal(await tutorAssessmentQuestionMatches(issuedAssessment, "A short explanation without the issued check.", lifecycleFingerprintKey), false);

const verifiedIndependent = await buildServerVerifiedTutorEvidenceEvent({
  userId: lifecycleUser, threadId: lifecycleThread, assessment: issuedAssessment, outcome: "correct",
});
assert.ok(verifiedIndependent);
assert.equal(verifiedIndependent.independence, "independent");
assert.equal(verifiedIndependent.independence_basis, "server_assessment_lifecycle");
assert.equal(verifiedIndependent.support_level, "none");
assert.equal(projectConcepts([verifiedIndependent])[0].independent_correct_checks, 1,
  "Only a server-lifecycle basis contributes to independent mastery.");
assert.equal(verifiedIndependent.assessment_key, issuedAssessment.assessment_key);
assert.equal(verifiedIndependent.path_id, "path-multiplication");
assert.equal(verifiedIndependent.attempt_key.length, 64);
assert.ok(!("question" in verifiedIndependent) && !("prompt" in verifiedIndependent), "Verified evidence contains no raw learner response or tutor question.");

const assistedAssessment = { ...issuedAssessment, support_seen: true };
const verifiedSupported = await buildServerVerifiedTutorEvidenceEvent({
  userId: lifecycleUser, threadId: lifecycleThread, assessment: assistedAssessment, outcome: "correct",
});
assert.equal(verifiedSupported.independence, "supported");
assert.equal(verifiedSupported.independence_basis, "unknown");
assert.equal(verifiedSupported.support_level, "unknown");
assert.equal(await buildServerVerifiedTutorEvidenceEvent({
  userId: "33333333-3333-4333-8333-333333333333",
  threadId: lifecycleThread,
  assessment: issuedAssessment,
  outcome: "correct",
}), null, "A pending assessment cannot be replayed for another user.");
assert.equal(await buildServerVerifiedTutorEvidenceEvent({
  userId: lifecycleUser,
  threadId: "different-thread",
  assessment: issuedAssessment,
  outcome: "correct",
}), null, "A pending assessment cannot be replayed across threads.");
assert.equal(await buildServerVerifiedTutorEvidenceEvent({
  userId: lifecycleUser,
  threadId: lifecycleThread,
  assessment: { ...issuedAssessment, support_seen: undefined },
  outcome: "correct",
}), null, "Missing support provenance fails closed.");

const at = "2026-11-30T00:00:00.000Z";
const make = (id, question, outcome, independence = "independent", thread = "thread-a", hours = 0) => {
  const occurredAt = new Date(Date.parse(at) + hours * 3600000).toISOString();
  return {
    id, user_id: "user-1", thread_id: thread, subject_area: "mathematics",
    concept_key: "mathematics:addition", concept: "Addition", event_type: "check_assessed",
    outcome, independence,
    independence_basis: independence === "independent" ? "server_assessment_lifecycle" : "unknown",
    support_level: independence === "independent" ? "none" : "unknown",
    assessment_key: question, context_key: question, attempt_key: id, source: "tutor_check",
    schema_version: 1, occurred_at: occurredAt, created_at: occurredAt,
  };
};
const legacyTutorModelEvidence = make("legacy-model", "legacy-q", "correct");
legacyTutorModelEvidence.independence_basis = "tutor_model_assessment";
const legacyProjection = projectConcepts([legacyTutorModelEvidence]);
assert.equal(legacyProjection[0].independent_correct_checks, 0,
  "Legacy model-authored independence does not count toward verified mastery.");
assert.equal(legacyProjection[0].current_independent_streak, 0);
assert.equal(legacyProjection[0].review_status, "needs_review");

const secure = projectConcepts([
  make("1", "q1", "correct"),
  make("2", "q2", "correct", "independent", "thread-b", 0),
]);
assert.equal(secure[0].status, "secure", "Two distinct independent correct checks secure the concept.");
assert.equal(secure[0].current_independent_streak, 2);
const unverifiedIndependence = projectConcepts([
  make("unverified-1", "unverified-q1", "correct"),
  make("unverified-2", "unverified-q2", "correct", "independent", "thread-b", 0),
].map(event => ({ ...event, independence_basis: "unknown" })));
assert.equal(unverifiedIndependence[0].independent_correct_checks, 0,
  "An independent label without tutor-model provenance cannot count toward mastery.");
assert.equal(unverifiedIndependence[0].status, "developing");
assert.equal(secure[0].review_status, "scheduled");
const duplicate = projectConcepts([
  make("1", "q1", "correct"),
  make("2", "q1", "correct", "independent", "thread-b", 24),
]);
assert.equal(duplicate[0].attempts, 1, "The same assessment is not counted twice across threads.");
assert.equal(duplicate[0].status, "developing");
const reset = projectConcepts([
  make("1", "q1", "correct"),
  make("2", "q2", "correct", "independent", "thread-a", 24),
  make("3", "q3", "incorrect", "unknown", "thread-a", 48),
]);
assert.equal(reset[0].status, "secure", "A later incorrect result must not erase historical mastery from two distinct independent correct checks.");
assert.equal(reset[0].review_status, "needs_review", "The later incorrect result is tracked as a separate review state.");
assert.equal(reset[0].independent_correct_checks, 2);
assert.equal(reset[0].current_independent_streak, 0);
assert.equal(reviewDueAt({ ...secure[0], current_independent_streak: 1 }), "2026-12-01T00:00:00.000Z");
assert.equal(reviewDueAt({ ...secure[0], current_independent_streak: 2 }), "2026-12-03T00:00:00.000Z");
const incorrect = projectConcepts([make("4", "q4", "incorrect", "unknown")])[0];
assert.equal(reviewDueAt(incorrect), "2026-11-30T04:00:00.000Z");
const partialConcept = projectConcepts([make("5", "q5", "partial", "unknown")])[0];
assert.equal(reviewDueAt(partialConcept), "2026-11-30T18:00:00.000Z");
assert.equal(normalizeConceptKey("unknown", "test"), "");

// Timestamp ties must resolve by server-created time and then stable event ID,
// independent of the order in which the database response is supplied.
const tiedEarlier = { ...make("a", "q-earlier", "correct"), created_at: "2026-11-30T00:00:00.000Z" };
const tiedLater = { ...make("z", "q-later", "incorrect", "unknown"), created_at: "2026-11-30T00:00:01.000Z" };
const tiedForward = projectConcepts([tiedEarlier, tiedLater])[0];
const tiedReverse = projectConcepts([tiedLater, tiedEarlier])[0];
assert.equal(tiedForward.last_outcome, "incorrect");
assert.equal(tiedReverse.last_outcome, "incorrect");
assert.equal(tiedForward.current_independent_streak, 0);
assert.equal(tiedReverse.current_independent_streak, 0);

// Minimal Supabase-query mock exercises real page loops, ownership filters,
// as-of snapshot bounds, count handling, and fail-closed behavior.
function mockEvidenceDb(records, { errorAt = null, omitCount = false } = {}) {
  const calls = [];
  const db = {
    from(table) {
      assert.equal(table, "learning_evidence_events");
      return {
        select(columns, options) {
          assert.ok(columns.includes("created_at"));
          return {
            userId: null,
            snapshotAt: null,
            orders: [],
            eq(field, value) {
              assert.equal(field, "user_id");
              this.userId = value;
              return this;
            },
            lte(field, value) {
              assert.equal(field, "created_at");
              this.snapshotAt = value;
              return this;
            },
            order(field, options) {
              this.orders.push({ field, ascending: options.ascending });
              return this;
            },
            range(from, to) {
              calls.push({ from, to, userId: this.userId, snapshotAt: this.snapshotAt, orders: this.orders });
              if (from === errorAt) return Promise.resolve({ data: null, count: null, error: { code: "MOCK_DB_ERROR" } });
              return Promise.resolve({
                data: records.slice(from, to + 1),
                count: from === 0 && !omitCount ? records.length : null,
                error: null,
              });
            },
          };
        },
      };
    },
  };
  return { db, calls };
}
const historyRecords = Array.from({ length: 5 }, (_, index) => make(
  String(index + 1), "history-" + (index + 1), "correct", "independent", "thread-a", index,
)).reverse();
const historyDb = mockEvidenceDb(historyRecords);
const history = await fetchProjectionHistory(historyDb.db, "user-1", {
  pageSize: 2, maxRecords: 10, snapshotAt: "2026-11-30T01:00:00.000Z",
});
assert.equal(history.complete, true, "All pages are loaded before a projection is marked complete.");
assert.equal(history.totalRecords, 5);
assert.equal(history.rows.length, 5);
assert.deepEqual(historyDb.calls.map(call => call.from), [0, 2, 4]);
assert.ok(historyDb.calls.every(call => call.userId === "user-1"));
assert.ok(historyDb.calls.every(call => call.snapshotAt === "2026-11-30T01:00:00.000Z"));
assert.ok(historyDb.calls.every(call => call.orders[0].field === "created_at" && call.orders[0].ascending === false));
assert.ok(historyDb.calls.every(call => call.orders[1].field === "id" && call.orders[1].ascending === false));

const cappedDb = mockEvidenceDb(Array.from({ length: 6 }, (_, index) => make(
  String(index + 1), "cap-" + (index + 1), "correct",
)));
const capped = await fetchProjectionHistory(cappedDb.db, "user-1", {
  pageSize: 2, maxRecords: 4, snapshotAt: "2026-11-30T01:00:00.000Z",
});
assert.equal(capped.complete, false, "History beyond the configured cap is never called complete.");
assert.equal(capped.totalRecords, 6);
assert.equal(capped.rows.length, 4);

const failedDb = mockEvidenceDb(historyRecords, { errorAt: 2 });
const failed = await fetchProjectionHistory(failedDb.db, "user-1", {
  pageSize: 2, maxRecords: 10, snapshotAt: "2026-11-30T01:00:00.000Z",
});
assert.equal(failed.complete, false);
assert.equal(failed.rows.length, 0, "A page failure does not leak a misleading partial history.");
assert.equal(failed.error.code, "MOCK_DB_ERROR");

const noCountDb = mockEvidenceDb(historyRecords, { omitCount: true });
const noCount = await fetchProjectionHistory(noCountDb.db, "user-1", {
  pageSize: 2, maxRecords: 10, snapshotAt: "2026-11-30T01:00:00.000Z",
});
assert.equal(noCount.complete, false, "Missing exact counts fail closed.");
assert.equal(noCount.error.code, "COUNT_UNAVAILABLE");

console.log("R42 learning evidence tests passed: consent provenance, withdrawal, account isolation, privacy, idempotency, distinctness, mastery, review intervals, history pagination and fail-closed limits.");

import fs from "node:fs";
const agentSource = fs.readFileSync("supabase/functions/agent/index.ts", "utf8");
const previewAgentSource = fs.readFileSync("supabase/functions/agent-tutor-preview/index.ts", "utf8");
const frontendSource = fs.readFileSync("index.html", "utf8") + "\n" + fs.readFileSync("einsteinminds-app.js", "utf8");
const recordFunction = fs.readFileSync("supabase/functions/learning-record/index.ts", "utf8");
const consentFunction = fs.readFileSync("supabase/functions/learning-record-consent/index.ts", "utf8");
const evidenceSource = fs.readFileSync("supabase/functions/_shared/learning-evidence.js", "utf8");
const schemaProposal = fs.readFileSync("supabase/r42/learning_evidence_events.sql", "utf8");
const workflowSource = fs.readFileSync(".github/workflows/validate-release.yml", "utf8");
const postgresSetup = fs.readFileSync("scripts/learning-record-postgres-setup.sql", "utf8");
const postgresValidation = fs.readFileSync("scripts/learning-record-postgres-validation.sql", "utf8");
const postgresRunner = fs.readFileSync("scripts/test-learning-record-postgres.sh", "utf8");
const localIntegration = fs.readFileSync("scripts/test-learning-record-supabase-local.mjs", "utf8");
const mockProviderSource = fs.readFileSync("supabase/functions/mock-openai/index.ts", "utf8");
assert.ok(agentSource.includes("hasTrustedLearningRecordEligibility(user)"), "Agent event writes require server-trusted eligibility.");
assert.ok(agentSource.includes("getLatestLearningRecordConsent(serverDb,user)"), "Agent event writes read the latest consent ledger event.");
assert.ok(agentSource.includes("verifySimpleIntegerAdditionAssessment(priorAssessmentReply,prompt,initialReply)"),
  "A verified pending whole-number addition question must be checked against the learner's numeric answer.");
assert.ok(agentSource.includes("p_outcome:assessmentLearningState.lastCheck"),
  "Atomic evidence completion must use the server-corrected arithmetic outcome.");
assert.ok(agentSource.includes("lastCheck:arithmeticAssessment.outcome"),
  "A model-authored arithmetic outcome must not override the deterministic result.");

assert.ok(agentSource.includes('let learningStateUpdated = "updated" in extracted && extracted.updated === true;'), "Tutor update flag must use a safe discriminant check before the guarded fallback can set it.");
assert.ok(recordFunction.includes("hasTrustedLearningRecordEligibility(user)"), "Learning-record reads require server-trusted eligibility.");
assert.ok(recordFunction.includes("getLatestLearningRecordConsent(consentDb, user)"), "Learning-record reads verify the latest server-side consent event before querying learner evidence.");
assert.ok(recordFunction.includes('replace(/^Bearer\\s+/i, "")'), "Bearer token parsing must match normal Authorization headers.");
assert.ok(agentSource.includes("getLatestLearningRecordConsent"));
assert.ok(recordFunction.includes("getLatestLearningRecordConsent"));
assert.ok(consentFunction.includes('replace(/^Bearer\\s+/i, "")'), "Consent endpoint must strip the Bearer scheme before validating the session JWT.");
assert.ok(consentFunction.includes("adminDb.auth.getUser(token)"));
assert.ok(consentFunction.includes("adminDb.auth.admin.getUserById(userId)"));
assert.ok(consentFunction.includes('Deno.env.get("LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED") !== "true"'), "Consent grants remain disabled until an administrator enables the reviewed workflow.");
assert.ok(consentFunction.includes('Deno.env.get("LEARNING_RECORD_CONSENT_NOTICE_SHA256")'), "Grant requests must match the server-configured notice hash.");
assert.ok(consentFunction.includes('Deno.env.get("LEARNING_RECORD_CONSENT_NOTICE_TEXT")'), "The exact server-approved notice text must be configured before enrollment.");
assert.ok(consentFunction.includes("noticeTextHash === configuredNoticeHash"), "The status endpoint exposes enrollment only when the configured notice text matches its hash.");
assert.ok(consentFunction.includes("actualNoticeHash !== expectedNoticeHash"), "The grant endpoint independently verifies the server notice text/hash pair.");
assert.ok(consentFunction.includes("consent_available: consentAvailable"), "The frontend receives a server-authoritative enrollment availability flag.");
assert.ok(consentFunction.includes('decision: "withdrawn"'), "The authenticated owner can append a withdrawal event.");
assert.ok(consentFunction.includes("learning_record_consent_blocked: blocked"), "Auth metadata is used only for a fail-safe withdrawal deny marker.");
assert.ok(consentFunction.includes("auth.admin.updateUserById"), "Only the server-side consent function can write the fail-safe deny marker.");
assert.ok(consentFunction.includes("id: crypto.randomUUID()"), "Consent grant events receive a server-generated event ID.");
assert.ok(consentFunction.includes("priorRequest.consent_policy_version !== body.policy_version"), "An idempotency replay cannot change the consent policy version.");
assert.ok(consentFunction.includes("priorRequest.notice_sha256 !== suppliedNoticeHash"), "An idempotency replay cannot change the consent notice hash.");
assert.ok(consentFunction.includes("after.event?.id === event.id"), "A grant can clear a deny marker only when that exact grant is still the latest event.");
assert.ok(consentFunction.includes("refreshedAfterWrite"), "Consent state is re-read from Auth after the append before access is enabled.");
assert.ok(evidenceSource.includes("learning_record_consent_blocked !== true"), "The consent gate honors the server-controlled withdrawal deny marker.");
assert.ok(consentFunction.includes("CONSENT_WITHDRAWAL_AUDIT_FAILED"), "If the withdrawal event insert fails after blocking access, the response reports the blocked state.");
assert.ok(agentSource.includes("const threadId=text(body?.thread_id,128)"), "Assessment provenance is scoped to the application thread ID.");
assert.ok(agentSource.includes('.from("learning_assessment_sessions")'), "Tutor checks use the server-owned assessment session.");
assert.ok(agentSource.includes('rpc("issue_learning_assessment_v2"'), "New checks are issued through the atomic, consent-checked Tutor-provenance RPC.");
assert.ok(agentSource.includes("p_tutor_policy_version:TUTOR_POLICY_PROVENANCE_VERSION"), "Assessment issuance stamps the exact Tutor policy version.");
assert.ok(agentSource.includes("p_tutor_policy_ref:TUTOR_POLICY_PROVENANCE_REF"), "Assessment issuance stamps the exact Tutor policy reference.");
assert.ok(agentSource.includes("p_tutor_execution_ref:requestId"), "Assessment issuance binds the exact Tutor execution reference.");
assert.ok(agentSource.includes('rpc("complete_learning_assessment"'), "Evidence is appended only through atomic assessment completion.");
assert.ok(agentSource.includes("isExplicitTutorSupportRequest(prompt)"), "Explicit hint/solution requests cannot be counted as independent.");
assert.ok(agentSource.includes("priorAssessmentQuestionVerified"), "The prior assistant check must match the server-held keyed question fingerprint.");
assert.ok(agentSource.includes("shouldCarryTutorAssessmentSupport"), "Support carries forward only when the exact same question is reissued.");
assert.ok(agentSource.includes("learningStateUpdated && assessmentLearningState"), "A fresh tutor-state marker is required before issuing a new check.");
assert.ok(agentSource.includes('.eq("request_lock_token",activeAssessment.request_lock_token)'), "Support writes must own the current assessment lease.");
assert.ok(agentSource.includes('.gt("request_lock_expires_at",supportAt)'), "Support writes must hold an unexpired assessment lease.");
assert.ok(agentSource.includes("finalConsentState.event?.id!==assessmentConsentEventId"), "Consent is revalidated after model generation.");
assert.ok(!agentSource.includes('.from("learning_evidence_events").insert(evidenceEvent)'), "Tutor evidence is not appended outside the atomic completion RPC.");
assert.ok(frontendSource.includes('thread_id: tutoring ? state.activeAskThreadId : undefined'));
assert.ok(frontendSource.includes('consent_available:') === false, "The browser must not decide enrollment availability by authoring server response fields.");
assert.ok(frontendSource.includes('data.consent_available === true'), "The Settings enrollment UI must be gated by the server consent-availability decision.");
assert.ok(frontendSource.includes('emR42Consent.noticeText'), "The UI must render the exact notice text returned by the server.");
assert.ok(frontendSource.includes('checkbox.checked = false'), "The consent checkbox must never be preselected.");
assert.ok(frontendSource.includes('emR42IsSupervised()'), "Supervised child sessions must be excluded from R42 UI and requests.");
assert.ok(frontendSource.includes('askR42EvidenceBlock'), "Ask must render the cross-session record only in the gated mastery panel.");
assert.ok(frontendSource.includes('learning-record-consent'), "The frontend must call the server consent workflow rather than writing consent directly.");
assert.ok(frontendSource.includes('learning-record'), "The frontend must read summaries and review items through the dedicated service.");

const tutorPopoverIndex = frontendSource.indexOf('<div class="ask-tutor-popover" id="askTutorPopover"');
const toolsPanelIndex = frontendSource.indexOf('<div class="ask-tools-panel" id="askToolsPanel"', tutorPopoverIndex);
const toolsGridIndex = frontendSource.indexOf('<div class="ask-tools-grid">', toolsPanelIndex);
const askLogIndex = frontendSource.indexOf('<div class="ask-log" id="askLog">', toolsPanelIndex);
const composerIndex = frontendSource.indexOf('<div class="composer">', askLogIndex);
assert.ok(tutorPopoverIndex >= 0 && toolsPanelIndex > tutorPopoverIndex && toolsGridIndex > toolsPanelIndex, "Tutor popover must contain the learning-tools shell.");
for (const panelId of ["askMasteryPanel", "askInsightsPanel", "askPathwayPanel", "askDiagnosticPanel"]) {
  const panelIndex = frontendSource.indexOf('id="' + panelId + '"', toolsGridIndex);
  assert.ok(panelIndex > toolsGridIndex && panelIndex < askLogIndex, panelId + " must remain inside the Tutor popover learning-tools shell before the chat log.");
}
assert.ok(askLogIndex > toolsGridIndex && composerIndex > askLogIndex, "Chat log and composer must remain outside and after the Tutor popover learning-tools shell.");
assert.ok(frontendSource.includes(".ask-tools-grid{display:flex;flex-direction:column;gap:0;max-height:none;padding:0;overflow:visible}"), "Learning tools use a simple vertical accordion list.");
assert.ok(frontendSource.includes("max-height:min(70vh,620px);overflow:auto;"), "Tutor popover is bounded and scrollable.");
assert.ok(frontendSource.includes(".ask-mastery-panel summary{padding:.62rem .1rem;border-radius:0;font-size:.8rem}"), "Learning tool accordions use minimalist text rows.");

assert.ok(recordFunction.includes("db.auth.getUser(token)"));

const learnerDeletionStart = recordFunction.indexOf('if (action === "delete_record")');
const learnerDeletionEnd = recordFunction.indexOf('if (!hasTrustedLearningRecordEligibility(user))', learnerDeletionStart);
const learnerDeletionBlock = learnerDeletionStart >= 0 && learnerDeletionEnd > learnerDeletionStart
  ? recordFunction.slice(learnerDeletionStart, learnerDeletionEnd)
  : "";
assert.ok(learnerDeletionBlock.includes('"DELETE MY LEARNING RECORD"'), "Owner deletion requires the exact learner confirmation phrase.");
assert.ok(learnerDeletionBlock.includes('req.headers.get("Idempotency-Key")'), "Owner deletion requires an idempotency key.");
assert.ok(learnerDeletionBlock.includes("auth.admin.getUserById(user.id)"), "Owner deletion re-fetches the current Auth account before changing the block marker.");
assert.ok(learnerDeletionBlock.includes("learning_record_consent_blocked: true"), "Owner deletion blocks future learning-record collection first.");
assert.ok(learnerDeletionBlock.indexOf("auth.admin.updateUserById") < learnerDeletionBlock.indexOf('rpc("delete_learning_record"'), "The collection block must succeed before the deletion RPC is called.");
assert.ok(learnerDeletionBlock.includes("consent_audit_retained"), "Deletion returns whether the minimal consent audit was retained.");
assert.ok(learnerDeletionBlock.includes("future_collection_disabled: true"), "Deletion confirms that future learning-record capture is disabled.");
assert.ok(!learnerDeletionBlock.includes("auth.admin.deleteUser"), "Learner-record deletion must not delete the Auth account.");
const learnerDeletionSql = fs.readFileSync("supabase/r42/owner_requested_learning_record_deletion.sql", "utf8");
assert.ok(learnerDeletionSql.includes("create or replace function public.delete_learning_record"), "Owner deletion uses a dedicated transactional RPC.");
assert.ok(learnerDeletionSql.indexOf("from public.learning_assessment_sessions") < learnerDeletionSql.indexOf("from auth.users"), "Assessment sessions are locked before the Auth row to preserve the established lock order.");
assert.ok(learnerDeletionSql.includes("learning_record_consent_blocked"), "The deletion RPC verifies the Auth-side collection block.");
assert.ok(learnerDeletionSql.includes("v_latest.decision = 'granted'") && learnerDeletionSql.includes("p_user_id, p_user_id, 'self', 'withdrawn'"), "The deletion RPC appends one same-learner owner withdrawal when consent is still granted.");
assert.ok(learnerDeletionSql.includes("delete from public.learning_assessment_sessions"), "The deletion RPC removes the learner's pending assessment sessions.");
assert.ok(learnerDeletionSql.includes("delete from public.learning_evidence_events"), "The deletion RPC removes the learner's evidence.");
assert.ok(learnerDeletionSql.includes("revoke all on function public.delete_learning_record(uuid, uuid)"), "The deletion RPC is not callable by browser roles.");
assert.ok(learnerDeletionSql.includes("to service_role;"), "Only the server role can execute the deletion RPC.");
const ownerDeletionMigration = fs.readFileSync("supabase/migrations/20261224112109_r42_prod_owner_requested_learning_record_deletion_v1.sql", "utf8");
assert.ok(ownerDeletionMigration.includes("create or replace function public.delete_learning_record"), "The production-versioned migration contains the owner-deletion RPC.");
assert.ok(workflowSource.includes("supabase start"), "The disposable local Supabase stack applies tracked versioned migrations before integration testing.");
assert.ok(workflowSource.includes("scripts/r42-production-gea-migration-audit.sql"), "CI audits the complete production GEA schema and security grants before integration testing.");
assert.ok(workflowSource.includes("for slug in learning-record-consent learning-record"), "CI verifies that the learner-record Edge Function starts before the local deletion lifecycle test.");
assert.ok(localIntegration.includes("DELETE MY LEARNING RECORD"), "Local Auth/JWT integration tests the exact owner deletion confirmation.");
assert.ok(localIntegration.includes("Idempotent learner-record deletion retry"), "Local Auth/JWT integration tests deletion retry semantics.");
assert.ok(localIntegration.includes("The grant and one immutable withdrawal must remain in the consent audit."), "Local integration verifies the consent audit remains append-only and retained.");

assert.ok(evidenceSource.includes('.eq("user_id", userId)'));
assert.ok(recordFunction.includes("fetchProjectionHistory(db, user.id)"));
assert.ok(recordFunction.includes("projectConcepts(history.rows)"));
assert.ok(recordFunction.indexOf("if (!history.complete)") < recordFunction.indexOf("projectConcepts(history.rows)"), "Incomplete histories must be rejected before mastery projections.");
assert.ok(recordFunction.includes('code: "HISTORY_LIMIT_EXCEEDED"'));
assert.ok(recordFunction.includes('.lte("created_at", snapshotAt)'));
assert.ok(recordFunction.includes("snapshot_at: snapshotAt"));
assert.ok(recordFunction.includes("snapshot_at: history.snapshotAt"));
assert.ok(recordFunction.includes('Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")'), "A separate server client checks consent ledger permissions.");
assert.ok(recordFunction.includes('db.from("learning_evidence_events")'), "Actual learner evidence rows are still read through the caller's JWT/RLS-scoped client.");
assert.ok(evidenceSource.includes("while (offset < maxRecords)"));
assert.ok(evidenceSource.includes("!conceptKey"), "Events with empty canonical concept keys must be rejected before insert.");
assert.ok(evidenceSource.includes('{ count: "exact" }'));
assert.ok(evidenceSource.includes('.order("created_at", { ascending: false })'));
assert.ok(schemaProposal.includes("enable row level security"));
assert.ok(schemaProposal.includes("learning_evidence_events_independent_no_support"));
assert.ok(schemaProposal.includes("independence <> 'independent' or support_level = 'none'"));
assert.ok(schemaProposal.includes("learning_evidence_events_independence_basis_consistent"));
assert.ok(schemaProposal.includes("independence_basis in ('tutor_model_assessment','server_assessment_lifecycle','unknown')"));
assert.ok(!schemaProposal.includes("outcome = 'correct' and support_level = 'none'"), "Independent evidence must not be restricted to correct outcomes.");
assert.ok(schemaProposal.includes("learning_assessment_sessions"), "A private pending-assessment session is required.");
assert.ok(schemaProposal.includes("create or replace function public.issue_learning_assessment"), "Assessment issuance is transactionally serialized.");
assert.ok(schemaProposal.includes("create or replace function public.complete_learning_assessment"), "Evidence append and completion are atomic.");
assert.ok(schemaProposal.includes("learning_record_eligibility_verified_at')::timestamptz <= clock_timestamp()"), "Assessment RPCs reject future eligibility timestamps.");
assert.ok(schemaProposal.includes("pg_advisory_xact_lock"), "First-turn issuance is serialized per learner/thread.");
assert.ok(schemaProposal.includes("set search_path = ''"), "Security-definer RPCs use an empty search path.");
assert.ok(schemaProposal.includes("revoke all on function public.issue_learning_assessment"), "Assessment issuance is not callable by browser roles.");
assert.ok(schemaProposal.includes("revoke all on function public.complete_learning_assessment"), "Assessment completion is not callable by browser roles.");
assert.ok(schemaProposal.includes("learning_record_consent_events"));
assert.ok(schemaProposal.includes("grant select, insert on public.learning_evidence_events to service_role"));
assert.ok(schemaProposal.includes("revoke update, delete, truncate, references, trigger on public.learning_evidence_events from service_role"));
assert.ok(schemaProposal.includes("revoke update, delete, truncate, references, trigger on public.learning_record_consent_events from service_role"));
assert.ok(schemaProposal.includes("grant usage on sequence public.learning_record_consent_events_event_sequence_seq to service_role"), "Only the server role can allocate consent event sequence values.");
assert.ok(evidenceSource.includes('.order("event_sequence", { ascending: false })'), "Latest consent is ordered by the server-assigned event sequence.");
assert.ok(schemaProposal.includes("grant select, insert on public.learning_record_consent_events to service_role"));
assert.ok(schemaProposal.includes("grant select, insert on public.learning_evidence_events to service_role"));
assert.ok(schemaProposal.includes("revoke update, delete, truncate, references, trigger on public.learning_evidence_events from service_role"));
assert.ok(schemaProposal.includes("revoke update, delete, truncate, references, trigger on public.learning_record_consent_events from service_role"));
assert.ok(schemaProposal.includes("revoke all on public.learning_record_consent_events from public, anon, authenticated"));
assert.ok(schemaProposal.includes("learning_evidence_events_user_created_idx"), "History pagination must have a matching created_at index.");
assert.ok(schemaProposal.includes("using ((select auth.uid()) = user_id)"));
assert.ok(schemaProposal.includes("revoke insert, update, delete on public.learning_evidence_events from public, anon, authenticated"));
assert.ok(workflowSource.includes("node scripts/validate-learning-record.mjs"));
assert.ok(workflowSource.includes("deno check --no-config supabase/functions/learning-record/index.ts"), "CI must type-check the new learning-record Edge Function.");
assert.ok(workflowSource.includes("deno check --no-config supabase/functions/learning-record-consent/index.ts"), "CI must type-check the server-side consent Edge Function.");
assert.ok(workflowSource.includes("image: postgres:17"), "CI must use an isolated PostgreSQL 17 service for migration tests.");
assert.ok(workflowSource.includes("bash scripts/test-learning-record-postgres.sh"), "CI must execute the real PostgreSQL schema/RLS validation harness.");
assert.ok(postgresSetup.includes("create role service_role nologin bypassrls"), "The local harness must model the Supabase service role.");
assert.ok(postgresSetup.includes("create function auth.uid()"), "The local harness must supply the minimal Supabase Auth UID function.");
assert.ok(postgresValidation.includes("order by event_sequence desc"), "The local harness must verify newest consent-event ordering.");
assert.ok(postgresValidation.includes("Authenticated must have evidence SELECT only"), "The local harness must verify learner evidence is read-only for clients.");
assert.ok(postgresValidation.includes("Service role consent privileges are not append-only"), "The local harness must verify server-side consent writes are append-only.");
assert.ok(postgresValidation.includes("concurrent first-turn issuance must not overwrite"), "The database harness rejects competing first-turn issuance.");
assert.ok(postgresValidation.includes("stale supersedes ID must not replace"), "Assessment replacement requires the exact superseded assessment ID.");
assert.ok(postgresValidation.includes("withdrawn consent grant must not issue"), "Assessment issuance is denied after consent withdrawal.");
assert.ok(postgresValidation.includes("blocked learning-record account must not issue"), "Assessment issuance is denied when the server consent block is active.");
assert.ok(postgresValidation.includes("future eligibility timestamp must not authorize assessment issuance"), "Future eligibility timestamps block assessment issuance.");
assert.ok(postgresValidation.includes("future eligibility timestamp must not authorize assessment completion"), "Future eligibility timestamps block assessment completion.");
assert.ok(localIntegration.includes("/rest/v1/rpc/issue_learning_assessment"), "Local Supabase integration must call the assessment issuance RPC.");
assert.ok(localIntegration.includes("/rest/v1/rpc/complete_learning_assessment"), "Local Supabase integration must call atomic assessment completion.");
assert.ok(localIntegration.includes("server_assessment_lifecycle"), "Local Supabase integration must verify the server-only independence basis.");
assert.ok(localIntegration.includes('await verifyAssessmentRpcLifecycle(owner, false)') && localIntegration.includes('await verifyAssessmentRpcLifecycle(owner, true)'), "Local Supabase integration must verify independent and supported RPC outcomes.");
assert.ok(postgresRunner.includes("ON_ERROR_STOP=1"), "PostgreSQL harness errors must fail CI.");
assert.equal(previewAgentSource, agentSource, "The production and preview tutor entrypoints must remain byte-identical to prevent provenance drift.");
assert.ok(workflowSource.includes("deno check --no-config supabase/functions/agent-tutor-preview/index.ts"), "CI must type-check the preview tutor endpoint.");
assert.ok(localIntegration.includes('"agent-tutor-preview"'), "Local Supabase integration must exercise the preview tutor endpoint.");
assert.ok(agentSource.includes('Deno.env.get("ALLOW_LOCAL_LLM_BASE_URL") === "true"'), "Only an explicitly enabled local mock provider may use HTTP.");
assert.ok(agentSource.includes("resolvePrimaryProviderBaseUrl("), "Both Tutor paths must delegate provider approval to the shared URL allowlist.");
const approvedLocalMock = resolvePrimaryProviderBaseUrl("http://kong:8000/functions/v1/mock-openai", true);
assert.ok(approvedLocalMock.ok && approvedLocalMock.provider === "local_mock", "The exact internal mock route is allowed only with explicit CI opt-in.");
assert.equal(resolvePrimaryProviderBaseUrl("http://kong:8000/functions/v1/mock-openai").ok, false, "The internal mock route is rejected without explicit opt-in.");
for (const unsafeLocalMock of [
  "http://kong:8000/functions/v1/mock-openai/extra",
  "http://localhost:8000/functions/v1/mock-openai",
  "http://127.0.0.1:8000/functions/v1/mock-openai",
  "http://kong:8001/functions/v1/mock-openai",
]) {
  assert.equal(resolvePrimaryProviderBaseUrl(unsafeLocalMock, true).ok, false,
    "A non-exact local mock URL must be rejected: " + unsafeLocalMock);
}
assert.ok(localIntegration.includes('return invoke(slug, user'), "Local Supabase integration must call the real Agent Edge Function over HTTP with the selected route and test user's Auth/JWT token.");
assert.ok(localIntegration.includes("R42-CHECK-HINT") && localIntegration.includes("R42-CHECK-PARALLEL"), "Agent integration must cover hint carry-forward and concurrent request leasing.");
assert.ok(localIntegration.includes("R42-CHECK-HINT-NEW"), "Agent integration must prove a genuinely new question starts a new provenance window.");
assert.ok(localIntegration.includes("R42-CHECK-WITHDRAW"), "Agent integration must prove consent withdrawal during generation prevents evidence completion.");
assert.ok(mockProviderSource.includes("R42-CHECK-WITHDRAW") && mockProviderSource.includes("R42-CHECK-HINT-NEW"), "The deterministic provider must implement the new-question and delayed-withdrawal scenarios.");
assert.ok(mockProviderSource.includes("independentCheck: true"), "The mock must deliberately forge an AI-authored independence flag.");
assert.ok(localIntegration.includes("mock deliberately claims independence"), "The Agent integration must assert that forged model independence is ignored.");
assert.ok(workflowSource.includes("deno check --no-config supabase/functions/mock-openai/index.ts"), "CI must type-check the local mock provider.");
assert.ok(workflowSource.includes("ALLOW_LOCAL_LLM_BASE_URL=true"), "CI must explicitly opt in to the tightly scoped local mock provider.");
assert.ok(workflowSource.includes("supabase status --output-format json"), "Classic local Supabase CI must use status JSON rather than the experimental-stack-only --env flag.");
const adminAuthSource = fs.readFileSync("supabase/functions/_shared/admin-auth.mjs", "utf8");
const adminHealthGuard = 'if(!trustedAdmin)return respond({error:"Administrator access is required to check provider health.",code:"ADMIN_REQUIRED"},403,requestId);';
for (const [label, source] of [["Agent", agentSource], ["Preview Agent", previewAgentSource]]) {
  const healthActionIndex = source.indexOf('if(action==="health"){');
  const healthGuardIndex = source.indexOf(adminHealthGuard, healthActionIndex);
  const providerKeyIndex = source.indexOf('const key=Deno.env.get("GROQ_API_KEY")||Deno.env.get("LLM_API_KEY");', healthActionIndex);
  const providerFetchIndex = source.indexOf('fetch(base+"/models"', healthActionIndex);
  assert.ok(source.includes('import { isTrustedAdmin } from "../_shared/admin-auth.mjs";'), label + " must use the shared server-trusted administrator policy.");
  assert.ok(healthActionIndex >= 0 && healthGuardIndex > healthActionIndex && providerKeyIndex > healthGuardIndex && providerFetchIndex > providerKeyIndex,
    label + " must reject non-administrators before reading provider credentials or contacting the provider.");
}
assert.ok(adminAuthSource.includes("user?.app_metadata") && !adminAuthSource.includes("user?.user_metadata"),
  "Administrator authorization must use server-trusted app_metadata, never user-editable user_metadata.");

console.log("R42 integration guards passed: server-issued assessments, keyed question binding, support provenance, atomic evidence, mastery projection, JWT/RLS, consent and CI wiring.");
