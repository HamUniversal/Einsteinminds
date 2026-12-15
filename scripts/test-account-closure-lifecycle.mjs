import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
const readText = relative => fs.readFileSync(path.join(root, relative), "utf8");

const contract = readJson("governance/account-closure-lifecycle-decisions-v1.json");
const schema = readJson("schemas/account-closure-lifecycle-decisions-v1.schema.json");
const doc = readText("docs/ACCOUNT_CLOSURE_LIFECYCLE_DECISIONS_V1.md");

assert.equal(contract.schemaVersion, "1.0.0");
assert.equal(contract.contractId, "account-closure-lifecycle-decisions");
assert.equal(contract.contractDate, "2026-12-13");
assert.equal(contract.status, "proposal");
assert.equal(contract.approvalState, "pending_owner_approval");
assert.equal(schema.additionalProperties, false);
for (const required of schema.required) {
  assert.ok(Object.hasOwn(contract, required), "Lifecycle decision contract is missing " + required);
}
assert.equal(contract.policyDecisions.length, 9);
assert.ok(contract.operationalEvidence, "Operational evidence snapshot is required.");
assert.equal(contract.operationalEvidence.organizationPlan, "free");
assert.equal(contract.operationalEvidence.productionProject.status, "ACTIVE_HEALTHY");
assert.equal(contract.operationalEvidence.logs.individualLogValuesRead, false);
assert.equal(contract.operationalEvidence.logs.totalEvents, 1577);
assert.equal(contract.operationalEvidence.logs.sourceCounts.length, 12);
assert.equal(contract.operationalEvidence.logs.sourceCounts.reduce((sum, item) => sum + item.eventCount, 0), 1577);
assert.ok(contract.operationalEvidence.logs.observedAttributeNameGroups.gatewayAndFunctionRequests.includes("request.search"));
assert.ok(contract.operationalEvidence.logs.observedAttributeNameGroups.gatewayAndFunctionRequests.includes("request.sb.jwt.authorization.payload.subject"));
assert.equal(contract.operationalEvidence.logs.nominalDocumentedFreePlanRetentionDays, 1);
assert.equal(contract.operationalEvidence.logs.degradedQueryBudgetState, "not_checked");
assert.equal(contract.operationalEvidence.logs.degradedStateEnforcement, "not_enforced");
assert.equal(contract.operationalEvidence.backup.documentedFreePlanAutomatedDailyBackups, false);
assert.equal(contract.operationalEvidence.backup.latestSuccessfulRunVerified, false);
assert.ok(contract.operationalEvidence.backup.excludes.includes("Supabase-managed auth schema"));
assert.ok(contract.operationalEvidence.backup.excludes.includes("Storage object bytes"));
assert.equal(contract.operationalEvidence.backup.offDeviceCopyVerified, false);
assert.equal(contract.operationalEvidence.backup.restoreTombstoneReplayVerified, false);
const logDecision = contract.policyDecisions.find(x => x.id === "logs_and_telemetry");
const backupDecision = contract.policyDecisions.find(x => x.id === "backups_and_restore");
assert.ok(logDecision.evidence.includes("1,577 events across 12 sources"));
assert.ok(contract.operationalEvidence.logs.sourceCounts.some(item => item.source === "postgrest_logs"));
assert.ok(backupDecision.evidence.includes("Free projects"));
assert.equal(new Set(contract.policyDecisions.map(x => x.id)).size, contract.policyDecisions.length);

for (const decision of contract.policyDecisions) {
  assert.equal(decision.approvalRequired, true, decision.id + " must remain approval-gated");
  assert.ok(decision.decisionOwner, decision.id + " must have an accountable owner role");
  assert.ok(decision.evidence, decision.id + " must be evidence-linked");
  assert.ok(decision.recommendedDirection, decision.id + " must have a proposed direction");
  assert.ok(decision.acceptanceCriteria.length > 0, decision.id + " must be testable");
  if (decision.retentionDurationState === "not_set") {
    assert.equal(decision.retentionDurationDays, null,
      decision.id + " must not invent a numeric retention duration");
  }
}
assert.ok(contract.policyDecisions.some(x => x.id === "consent_and_learning_audit"));
assert.ok(contract.policyDecisions.some(x => x.id === "eligibility_reviewer_attribution"));
assert.ok(contract.policyDecisions.some(x => x.id === "paypal_subscription_cancellation"));
assert.ok(contract.policyDecisions.some(x => x.id === "ai_and_external_processors"));
assert.ok(contract.policyDecisions.some(x => x.id === "logs_and_telemetry"));
assert.ok(contract.policyDecisions.some(x => x.id === "backups_and_restore"));

for (const state of ["requested", "verified", "activity_frozen", "export_prepared",
  "billing_resolved", "primary_data_disposition", "processor_disposition_pending",
  "backup_expiry_pending", "closed_with_receipt", "blocked", "failed"]) {
  assert.ok(contract.lifecycleStates.includes(state), "Missing lifecycle state " + state);
}
for (const invariant of [
  "server_derived_identity_only",
  "idempotent_cross_system_actions",
  "durable_outbox_for_external_work",
  "unknown_timeout_is_not_success",
  "restore_replays_tombstones_before_service",
  "provider_cancellation_is_not_refund",
  "fail_closed_on_unknown_policy_or_data_store"
]) {
  assert.ok(contract.engineeringInvariants.includes(invariant), "Missing invariant " + invariant);
}
for (const state of ["completed", "pending", "retained", "not_applicable", "unverified", "failed"]) {
  assert.ok(contract.receiptCategoryStates.includes(state), "Missing receipt state " + state);
}
assert.ok(contract.releaseGates.length >= 10);
assert.ok(contract.prohibitedClaims.some(x => x.includes("all_data_erased")));
assert.ok(contract.explicitNonActions.includes("no_auth_user_deletion"));
assert.ok(contract.explicitNonActions.includes("no_production_deployment"));
assert.ok(contract.explicitNonActions.includes("no_retention_duration_assignment"));

assert.match(doc, /Status:\*\* Proposed engineering contract/);
assert.match(doc, /pending owner approval/i);
assert.match(doc, /No numeric duration is set/);
assert.match(doc, /NO ACTION/);
assert.match(doc, /PayPal/);
assert.match(doc, /durable outbox/i);
assert.match(doc, /restore.*tombstone/i);
assert.match(doc, /closed_with_receipt/);
assert.match(doc, /Account deletion remains unavailable/);
assert.match(doc, /authorization to delete accounts/i);
assert.match(doc, /1,577 events across 12 sources/);
assert.match(doc, /request\.search/);
assert.match(doc, /no individual values were read/i);
assert.ok(doc.includes("explicitly marked **Not yet enforced**"));
assert.match(doc, /not an observed or currently enforced control/i);
assert.match(doc, /Free projects do not receive downloadable automatic database backups/i);
assert.match(doc, /scripts\/backup-supabase-free-tier\.sh/);
assert.match(doc, /Supabase-managed Auth and Storage schemas/);

console.log("Account-closure lifecycle contract passed: nine approval-gated decisions, no invented retention durations, tested state/receipt contract, idempotency, provider/billing boundaries, restore suppression and explicit no-production-action boundary.");
