import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");
const agent = read("supabase/functions/agent/index.ts");
const preview = read("supabase/functions/agent-tutor-preview/index.ts");
const evidence = read("supabase/functions/_shared/learning-evidence.js");
const record = read("supabase/functions/learning-record/index.ts");
const consentSql = read("supabase/r42/learning_evidence_consent_provenance.sql");
const disclosureSql = read("supabase/r42/universal_evidence_disclosure_resolver.sql");

assert.equal(agent, preview, "Production Agent and Tutor-preview source must remain byte-identical.");
assert.ok(agent.includes('import { resolveUniversalPersonalization } from "../_shared/universal-personalization.mjs";'), "Current UPE request policy must remain integrated.");
assert.ok(agent.includes("resolveTutorAdaptivePlan"), "Current adaptive Tutor policy must remain integrated.");
assert.ok(agent.includes('const TUTOR_POLICY_PROVENANCE_VERSION = "52.0.0";'));
assert.ok(agent.includes('const TUTOR_POLICY_PROVENANCE_REF = "tutor-policy-r52-adaptive-cadence";'));
assert.ok(agent.includes('serverDb.rpc("issue_learning_assessment_v2",{'));
assert.ok(agent.includes("p_consent_event_id:nextAssessment.consent_event_id,"));
assert.ok(agent.includes("p_tutor_policy_version:TUTOR_POLICY_PROVENANCE_VERSION,"));
assert.ok(agent.includes("p_tutor_policy_ref:TUTOR_POLICY_PROVENANCE_REF,"));
assert.ok(agent.includes("p_tutor_execution_ref:requestId"));
assert.ok(!/rpc\("issue_learning_assessment"\s*,/.test(agent), "The UPE Agent must use the provenance-aware issue RPC.");

assert.ok(evidence.includes('const LEARNING_EVENT_COLUMNS = "id,consent_event_id,'));
const builder = evidence.slice(evidence.indexOf("export async function buildServerVerifiedTutorEvidenceEvent"));
assert.ok(builder.includes("consent_event_id: assessment.consent_event_id,"));
assert.ok(builder.includes("!UUID_PATTERN.test(safeText(assessment.consent_event_id, 64))"));
assert.ok(record.includes('const EVENT_COLUMNS = "id,consent_event_id,'));

assert.ok(consentSql.includes("alter column consent_event_id set not null"));
assert.ok(consentSql.includes("learning_evidence_events_consent_event_user_fkey"));
assert.ok(consentSql.includes("exactly one prior same-user qualifying grant"));
assert.ok(consentSql.includes("Do not infer from the mutable one-row-per-thread assessment session."));

assert.ok(disclosureSql.includes("create or replace function public.issue_learning_assessment_v2("));
assert.ok(disclosureSql.includes("private.learning_evidence_tutor_policy_provenance"));
assert.ok(disclosureSql.includes("private.capture_tutor_policy_provenance()"));
assert.ok(disclosureSql.includes("p_tutor_execution_ref text"));

console.log("PASS: current UPE Agent and Tutor-preview remain byte-identical.");
console.log("PASS: R52 Tutor policy version/reference/execution provenance is stamped at assessment issue.");
console.log("PASS: source evidence and learner-record projections retain the exact consent event ID.");
console.log("PASS: consent backfill is same-learner, prior-event and fail-closed.");
console.log("PASS: Universal evidence captures immutable Tutor policy provenance.");
console.log("RESULT: PASS — GEA Tutor/consent provenance regression.");
