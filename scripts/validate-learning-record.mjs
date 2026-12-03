import assert from "node:assert/strict";
import { isTrustedAdmin } from "../supabase/functions/_shared/admin-auth.mjs";
const adminClaimUser = { id: "admin-1", app_metadata: { role: "admin" } };
const adminRolesUser = { id: "admin-2", app_metadata: { roles: ["learner", "ADMIN"] } };
const adminFlagUser = { id: "admin-3", app_metadata: { is_admin: true } };
const allowlistedAdminUser = {
  id: "admin-4",
  email: "Owner@Example.com",
  email_confirmed_at: "2026-12-01T12:00:00.000Z",
  app_metadata: {},
};
assert.equal(isTrustedAdmin(adminClaimUser, ""), true, "A trusted server app_metadata role grants administrator access.");
assert.equal(isTrustedAdmin(adminRolesUser, ""), true, "A trusted server app_metadata roles list grants administrator access.");
assert.equal(isTrustedAdmin(adminFlagUser, ""), true, "A trusted server app_metadata admin flag grants administrator access.");
assert.equal(isTrustedAdmin(allowlistedAdminUser, " owner@example.com, other@example.com "), true,
  "A confirmed email in the server-side ADMIN_EMAILS allowlist grants administrator access case-insensitively.");
assert.equal(isTrustedAdmin({ ...allowlistedAdminUser, email_confirmed_at: null }, "owner@example.com"), false,
  "An unconfirmed email cannot use the administrator allowlist.");
assert.equal(isTrustedAdmin({ ...allowlistedAdminUser, email: "other@example.com" }, "owner@example.com"), false,
  "A non-allowlisted email is not an administrator.");
assert.equal(isTrustedAdmin({ id: "self-promoted", user_metadata: { role: "admin", is_admin: true } }, ""), false,
  "User-editable user_metadata can never grant administrator access.");
assert.equal(isTrustedAdmin({ id: "ordinary-user", app_metadata: {}, user_metadata: { is_admin: true } }, ""), false,
  "A normal signed-in user remains denied even if user_metadata claims administrator status.");

import {
  buildTutorEvidenceEvent,
  fetchProjectionHistory,
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
  projectConcepts,
  reviewDueAt,
  normalizeConceptKey,
} from "../supabase/functions/_shared/learning-evidence.js";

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
assert.equal(event.independence, "independent");
assert.equal(event.independence_basis, "tutor_model_assessment",
  "The independence source is a tutor-model assessment, not independent human/server verification.");
assert.equal(event.support_level, "none");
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
assert.equal(partial.independence, "independent", "Independence is separate from correctness, including a partial result.");
assert.equal(partial.independence_basis, "tutor_model_assessment");
assert.equal(partial.support_level, "none");
const independentIncorrect = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, lastCheck: "incorrect", independentCheck: true } });
assert.equal(independentIncorrect.independence, "independent", "An unaided incorrect response remains independent evidence of the current learning state.");
assert.equal(independentIncorrect.independence_basis, "tutor_model_assessment");
assert.equal(independentIncorrect.support_level, "none");
const supported = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, independentCheck: false } });
assert.equal(supported.independence, "unknown", "Unknown support is not silently upgraded to supported or independent.");
assert.equal(supported.independence_basis, "unknown");

const at = "2026-11-30T00:00:00.000Z";
const make = (id, question, outcome, independence = "independent", thread = "thread-a", hours = 0) => {
  const occurredAt = new Date(Date.parse(at) + hours * 3600000).toISOString();
  return {
    id, user_id: "user-1", thread_id: thread, subject_area: "mathematics",
    concept_key: "mathematics:addition", concept: "Addition", event_type: "check_assessed",
    outcome, independence,
    independence_basis: independence === "independent" ? "tutor_model_assessment" : "unknown",
    support_level: independence === "independent" ? "none" : "unknown",
    assessment_key: question, context_key: question, attempt_key: id, source: "tutor_check",
    schema_version: 1, occurred_at: occurredAt, created_at: occurredAt,
  };
};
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
const adminAuthSource = fs.readFileSync("supabase/functions/_shared/admin-auth.mjs", "utf8");
const healthActionIndex = agentSource.indexOf('if(action==="health"){');
const healthAdminGuardIndex = agentSource.indexOf('if(!trustedAdmin)return respond({error:"Administrator access is required to check provider health."');
const healthProviderKeyIndex = agentSource.indexOf('const key=Deno.env.get("GROQ_API_KEY")||Deno.env.get("LLM_API_KEY");', healthActionIndex);
const healthProviderFetchIndex = agentSource.indexOf('fetch(base+"/models"');
assert.ok(agentSource.includes('import { isTrustedAdmin } from "../_shared/admin-auth.mjs";'),
  "The Agent must use the shared server-trusted administrator policy.");
assert.ok(adminAuthSource.includes("user?.app_metadata") && !adminAuthSource.includes("user?.user_metadata"),
  "Administrator authorization must rely on trusted app_metadata, never user-editable user_metadata.");
assert.ok(healthActionIndex >= 0 && healthAdminGuardIndex > healthActionIndex && healthProviderKeyIndex > healthAdminGuardIndex && healthProviderFetchIndex > healthProviderKeyIndex,
  "The health action must reject non-administrators before reading provider configuration or contacting the provider.");
assert.ok(agentSource.includes('code:"ADMIN_REQUIRED"'),
  "Unauthorized provider-health requests must return an explicit administrator-required response.");

const frontendSource = fs.readFileSync("index.html", "utf8");
const recordFunction = fs.readFileSync("supabase/functions/learning-record/index.ts", "utf8");
const consentFunction = fs.readFileSync("supabase/functions/learning-record-consent/index.ts", "utf8");
const evidenceSource = fs.readFileSync("supabase/functions/_shared/learning-evidence.js", "utf8");
const schemaProposal = fs.readFileSync("supabase/r42/learning_evidence_events.sql", "utf8");
const workflowSource = fs.readFileSync(".github/workflows/validate-release.yml", "utf8");
const postgresSetup = fs.readFileSync("scripts/learning-record-postgres-setup.sql", "utf8");
const postgresValidation = fs.readFileSync("scripts/learning-record-postgres-validation.sql", "utf8");
const postgresRunner = fs.readFileSync("scripts/test-learning-record-postgres.sh", "utf8");
assert.ok(agentSource.includes("hasTrustedLearningRecordEligibility(user)"), "Agent event writes require server-trusted eligibility.");
assert.ok(agentSource.includes("getLatestLearningRecordConsent(serverDb,user)"), "Agent event writes read the latest consent ledger event.");
assert.ok(agentSource.includes('const learningStateUpdated = "updated" in extracted'), "Tutor update flag must be safely narrowed for TypeScript.");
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
assert.ok(agentSource.includes("threadId:body?.thread_id"));
assert.ok(agentSource.includes('serverDb.from("learning_evidence_events")'));
assert.ok(agentSource.includes('.from("learning_evidence_events").insert(evidenceEvent)'), "Tutor writes use insert-only permissions.");
assert.ok(agentSource.includes('evidenceError.code !== "23505"'), "Duplicate attempts are safely ignored without UPDATE permission.");
assert.ok(frontendSource.includes('thread_id: tutoring ? state.activeAskThreadId : undefined'));
assert.ok(frontendSource.includes('consent_available:') === false, "The browser must not decide enrollment availability by authoring server response fields.");
assert.ok(frontendSource.includes('data.consent_available === true'), "The Settings enrollment UI must be gated by the server consent-availability decision.");
assert.ok(frontendSource.includes('emR42Consent.noticeText'), "The UI must render the exact notice text returned by the server.");
assert.ok(frontendSource.includes('checkbox.checked = false'), "The consent checkbox must never be preselected.");
assert.ok(frontendSource.includes('emR42IsSupervised()'), "Supervised child sessions must be excluded from R42 UI and requests.");
assert.ok(frontendSource.includes('askR42EvidenceBlock'), "Ask must render the cross-session record only in the gated mastery panel.");
assert.ok(frontendSource.includes('learning-record-consent'), "The frontend must call the server consent workflow rather than writing consent directly.");
assert.ok(frontendSource.includes('learning-record'), "The frontend must read summaries and review items through the dedicated service.");

const toolsPanelIndex = frontendSource.indexOf('<details class="ask-tools-panel" id="askToolsPanel"');
const toolsGridIndex = frontendSource.indexOf('<div class="ask-tools-grid">', toolsPanelIndex);
const askLogIndex = frontendSource.indexOf('<div class="ask-log" id="askLog">', toolsPanelIndex);
const composerIndex = frontendSource.indexOf('<div class="composer">', askLogIndex);
assert.ok(toolsPanelIndex >= 0 && toolsGridIndex > toolsPanelIndex, "Compact learning-tools shell must exist.");
for (const panelId of ["askMasteryPanel", "askInsightsPanel", "askPathwayPanel", "askDiagnosticPanel"]) {
  const panelIndex = frontendSource.indexOf('id="' + panelId + '"', toolsGridIndex);
  assert.ok(panelIndex > toolsGridIndex && panelIndex < askLogIndex, panelId + " must remain inside the learning-tools shell before the chat log.");
}
assert.ok(askLogIndex > toolsGridIndex && composerIndex > askLogIndex, "Chat log and composer must remain outside and after the bounded learning-tools grid.");
assert.ok(frontendSource.includes(".ask-tools-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))"), "Learning tools use the compact desktop grid.");
assert.ok(frontendSource.includes("max-height:min(34vh,18rem)"), "The learning-tools grid must stay vertically bounded.");
assert.ok(frontendSource.includes("@media(max-width:700px){.ask-tools-grid{grid-template-columns:minmax(0,1fr)"), "Learning tools collapse to one column on mobile.");

assert.ok(recordFunction.includes("db.auth.getUser(token)"));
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
assert.ok(schemaProposal.includes("independence_basis in ('tutor_model_assessment','unknown')"));
assert.ok(!schemaProposal.includes("outcome = 'correct' and support_level = 'none'"), "Independent evidence must not be restricted to correct outcomes.");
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
assert.ok(postgresRunner.includes("ON_ERROR_STOP=1"), "PostgreSQL harness errors must fail CI.");
console.log("R42 integration guards passed: agent writes, thread identity, complete-history projection, stable export snapshots, JWT/RLS reads, append-only access and CI wiring.");
