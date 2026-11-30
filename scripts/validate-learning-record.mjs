import assert from "node:assert/strict";
import {
  buildTutorEvidenceEvent,
  projectConcepts,
  reviewDueAt,
  normalizeConceptKey,
} from "../supabase/functions/_shared/learning-evidence.js";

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
assert.equal(await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, lastCheck: "not_assessed" } }), null);

const partial = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, lastCheck: "partial", independentCheck: true } });
assert.equal(partial.independence, "unknown", "A partial result can never be independent evidence.");
const supported = await buildTutorEvidenceEvent({ ...base, learningState: { ...base.learningState, independentCheck: false } });
assert.equal(supported.independence, "unknown", "Unknown support is not silently upgraded to supported or independent.");

const at = "2026-11-30T00:00:00.000Z";
const make = (id, question, outcome, independence = "independent", thread = "thread-a", hours = 0) => ({
  id, user_id: "user-1", thread_id: thread, subject_area: "mathematics",
  concept_key: "mathematics:addition", concept: "Addition", event_type: "check_assessed",
  outcome, independence, support_level: independence === "independent" ? "none" : "unknown",
  assessment_key: question, context_key: question, attempt_key: id, source: "tutor_check",
  schema_version: 1, occurred_at: new Date(Date.parse(at) + hours * 3600000).toISOString(),
});
const secure = projectConcepts([
  make("1", "q1", "correct"),
  make("2", "q2", "correct", "independent", "thread-b", 0),
]);
assert.equal(secure[0].status, "secure", "Two distinct independent correct checks secure the concept.");
assert.equal(secure[0].current_independent_streak, 2);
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
assert.equal(reset[0].status, "developing", "A later incorrect result resets the current independent streak without deleting history.");
assert.equal(reset[0].current_independent_streak, 0);
assert.equal(reviewDueAt({ ...secure[0], current_independent_streak: 1 }), "2026-12-01T00:00:00.000Z");
assert.equal(reviewDueAt({ ...secure[0], current_independent_streak: 2 }), "2026-12-03T00:00:00.000Z");
const incorrect = projectConcepts([make("4", "q4", "incorrect", "unknown")])[0];
assert.equal(reviewDueAt(incorrect), "2026-11-30T04:00:00.000Z");
const partialConcept = projectConcepts([make("5", "q5", "partial", "unknown")])[0];
assert.equal(reviewDueAt(partialConcept), "2026-11-30T18:00:00.000Z");
assert.equal(normalizeConceptKey("unknown", "test"), "");
console.log("R42 learning evidence tests passed: privacy, idempotency, distinctness, mastery threshold, resets and review intervals.");

import fs from "node:fs";
const agentSource = fs.readFileSync("supabase/functions/agent/index.ts", "utf8");
const frontendSource = fs.readFileSync("index.html", "utf8");
const recordFunction = fs.readFileSync("supabase/functions/learning-record/index.ts", "utf8");
const schemaProposal = fs.readFileSync("supabase/r42/learning_evidence_events.sql", "utf8");
assert.ok(agentSource.includes('import { buildTutorEvidenceEvent } from "../_shared/learning-evidence.js";'));
assert.ok(agentSource.includes('threadId:body?.thread_id'));
assert.ok(agentSource.includes('serverDb.from("learning_evidence_events")'));
assert.ok(agentSource.includes('upsert(evidenceEvent,{onConflict:"user_id,attempt_key",ignoreDuplicates:true})'));
assert.ok(frontendSource.includes('thread_id: tutoring ? state.activeAskThreadId : undefined'));
assert.ok(recordFunction.includes('db.auth.getUser(token)'));
assert.ok(recordFunction.includes('.eq("user_id", user.id)'));
assert.ok(recordFunction.includes('["summary", "review_queue", "export"]'));
assert.ok(!recordFunction.includes('SUPABASE_SERVICE_ROLE_KEY'), "Learner-facing record reads must remain JWT/RLS scoped.");
assert.ok(schemaProposal.includes("enable row level security"));
assert.ok(schemaProposal.includes("using ((select auth.uid()) = user_id)"));
assert.ok(schemaProposal.includes("revoke insert, update, delete on public.learning_evidence_events from anon, authenticated"));
console.log("R42 integration guards passed: agent-side writes, per-thread identity, JWT/RLS reads and append-only access.");
