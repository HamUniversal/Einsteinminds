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
const exportCoverage = readJson("governance/account-export-coverage-v1.json");
const exportHandler = readText("supabase/functions/_shared/account-export-preview-handler.mjs");
const exportPreviewTest = readText("scripts/test-account-export-preview-adapter.mjs");
const appSource = readText("einsteinminds-app.js");
const coverageDoc = readText("docs/ACCOUNT_EXPORT_COVERAGE_MATRIX_V1.md");
const processorAudit = readText("docs/ACCOUNT_EXPORT_EXTERNAL_PROCESSOR_AUDIT_2026-12-14.md");

assert.equal(contract.schemaVersion, "1.1.0");
assert.equal(contract.contractId, "account-closure-lifecycle-decisions");
assert.equal(contract.contractDate, "2026-12-16");
assert.equal(contract.status, "approved");
assert.equal(contract.approvalState, "approved");
assert.equal(schema.additionalProperties, false);
for (const required of schema.required) {
  assert.ok(Object.hasOwn(contract, required), "Lifecycle decision contract is missing " + required);
}
assert.equal(contract.ownerAuthorization.source, "explicit_owner_authorization_in_chat");
assert.equal(contract.ownerAuthorization.approverRole, "account_owner");
assert.equal(contract.policyDecisions.length, 9);
assert.equal(new Set(contract.policyDecisions.map(x => x.id)).size, 9);

const expected = {
  consent_and_learning_audit: [90, "fixed"],
  eligibility_reviewer_attribution: [90, "fixed"],
  tenant_roles_and_authority_history: [365, "fixed"],
  account_wide_export: [7, "fixed"],
  paypal_subscription_cancellation: [null, "event_based"],
  ai_and_external_processors: [null, "event_based"],
  logs_and_telemetry: [1, "fixed"],
  backups_and_restore: [null, "event_based"],
  completion_receipt: [365, "fixed"],
};
for (const decision of contract.policyDecisions) {
  assert.equal(decision.state, "approved", decision.id + " must be owner-approved");
  assert.equal(decision.approvalRequired, false, decision.id + " must not remain approval-gated");
  assert.equal(decision.approvedBy, "account_owner");
  assert.equal(decision.approvedAt, "2026-12-16");
  assert.equal(decision.approvalBasis, "explicit_owner_authorization_in_chat");
  assert.ok(decision.approvedDecision, decision.id + " requires a recorded disposition");
  assert.ok(decision.retentionRule, decision.id + " requires an explicit retention trigger/rule");
  assert.ok(decision.implementationStatus, decision.id + " must expose implementation state");
  assert.ok(decision.evidence, decision.id + " must be evidence-linked");
  assert.ok(decision.acceptanceCriteria.length > 0, decision.id + " must be testable");
  assert.deepEqual([decision.retentionDurationDays, decision.retentionDurationState], expected[decision.id]);
}

const logs = contract.operationalEvidence.logs;
assert.equal(contract.operationalEvidence.organizationPlan, "free");
assert.equal(contract.operationalEvidence.productionProject.status, "ACTIVE_HEALTHY");
assert.equal(logs.individualLogValuesRead, false);
assert.equal(logs.totalEvents, 1725);
assert.equal(logs.sourceCounts.length, 12);
assert.equal(logs.sourceCounts.reduce((sum, item) => sum + item.eventCount, 0), 1725);
assert.ok(logs.observedAttributeNameGroups.gatewayAndFunctionRequests.includes("request.search"));
assert.ok(logs.observedAttributeNameGroups.gatewayAndFunctionRequests.includes("request.sb.jwt.authorization.payload.subject"));
assert.equal(logs.nominalDocumentedFreePlanRetentionDays, 1);
assert.equal(logs.degradedQueryBudgetState, "not_checked");
assert.equal(logs.degradedStateEnforcement, "not_enforced");
assert.equal(logs.sinkPolicyEvidence.individualLogValuesRead, false);
assert.equal(logs.sinkPolicyEvidence.hostingerRuntimeLogs, "inspected_no_entries");
const hostingerLogs = logs.sinkPolicyEvidence.hostingerRuntimeEvidence;
assert.equal(hostingerLogs.inspectedAt, "2026-12-16");
assert.equal(hostingerLogs.inspectedPeriod, "1d");
assert.equal(hostingerLogs.nodeJsEnvironmentVariableNameCount, 0);
assert.equal(hostingerLogs.nodeJsRuntimeRawLines, 0);
assert.equal(hostingerLogs.nodeJsRuntimeLogEntries, 0);
assert.equal(hostingerLogs.nodeJsRuntimeErrorWarningEntries, 0);
assert.equal(hostingerLogs.webServerErrorLogLines, 0);
assert.equal(hostingerLogs.rawLogValuesRead, false);
assert.match(hostingerLogs.limitations, /hidden \.env files/i);
assert.equal(hostingerLogs.homeLevelAuxiliaryLogFiles.path, ".logs");
assert.equal(hostingerLogs.homeLevelAuxiliaryLogFiles.files.length, 2);
assert.equal(hostingerLogs.homeLevelAuxiliaryLogFiles.fileContentsRead, false);
assert.equal(hostingerLogs.homeLevelAuxiliaryLogFiles.scopeAttribution, "unverified");
assert.equal(hostingerLogs.homeRootAndSiteRootListings.envFileAtEitherRootLevelFound, false);
assert.equal(hostingerLogs.homeRootAndSiteRootListings.recursiveListingPerformed, false);
const pgLog = logs.databaseLoggingConfiguration;
assert.equal(pgLog.settings.log_statement, "ddl");
assert.equal(pgLog.settings.log_min_duration_statement, "-1");
assert.equal(pgLog.settings.log_parameter_max_length_on_error, "0");
assert.equal(pgLog.settings["pgaudit.log"], "none");
assert.equal(pgLog.rawDataOrLogMessagesRead, false);
const deployedLogs = logs.deployedFunctionLoggingReview;
assert.equal(deployedLogs.activeFunctionCount, 9);
assert.equal(deployedLogs.deployedConsoleCallSites, 87);
assert.equal(deployedLogs.uniqueSourceArtifactConsoleCallSites, 52);
assert.equal(deployedLogs.directPromptTranscriptOrCredentialLoggingFound, false);
assert.equal(deployedLogs.activeFunctions.length, 9);
const providerTerms = contract.operationalEvidence.providerTerms;
assert.equal(providerTerms.groq.inferenceCustomerDataDefault, "not_retained_by_default");
assert.equal(providerTerms.groq.reliabilityAndAbuseLoggingMaximumDays, 30);
assert.equal(providerTerms.groq.batchInputOutputRetentionDays, 30);
assert.equal(providerTerms.groq.globalZeroDataRetentionSettingInspected, false);
assert.equal(providerTerms.groqDpa.terminationDeletionMaximumDays, 180);
assert.equal(providerTerms.groqDpa.customerAcceptanceState, "unverified");
assert.equal(providerTerms.groqDpa.perUserClosureDeletionReceipt, "not_provided_by_public_terms");
assert.equal(providerTerms.cloudflare.lastUpdated, "2026-10-16");
assert.equal(providerTerms.cloudflareDpa.version, "6.4");
assert.equal(providerTerms.cloudflareDpa.acceptanceState, "unverified");
assert.equal(providerTerms.accountSpecificEvidence.providerDeletionRequestsSent, false);
assert.equal(providerTerms.accountSpecificEvidence.deletionReceiptsObtained, false);
assert.equal(logs.sinkPolicyEvidence.providerAndDownstreamLogs, "not_verified");

const backup = contract.operationalEvidence.backup;
assert.equal(backup.documentedFreePlanAutomatedDailyBackups, false);
assert.equal(backup.latestSuccessfulRunVerified, false);
assert.ok(backup.excludes.includes("Supabase-managed auth schema"));
assert.ok(backup.excludes.includes("Storage object bytes"));
assert.equal(backup.offDeviceCopyVerified, false);
assert.equal(backup.restoreTombstoneReplayVerified, false);
const hostinger = backup.hostingerEvidence;
assert.equal(hostinger.snapshotListingWindowDays, 49);
assert.equal(hostinger.latestScheduledSnapshotAt, "2026-12-15T08:34:05Z");
assert.equal(hostinger.restoreHistoryInspected, true);
assert.equal(hostinger.recentRestoreCount, 0);
assert.equal(hostinger.manualBackupRequestState, "completed");
assert.ok(hostinger.manualBackupArchiveId);
assert.equal(hostinger.manualBackupCompletedAt, "2026-12-15T17:44:10Z");
assert.equal(hostinger.expiryPolicyVerified, false);
assert.equal(hostinger.restoreTestExecuted, false);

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
assert.ok(contract.explicitNonActions.includes("no_account_export_release_until_all_22_categories_and_release_gates_pass"));
assert.ok(contract.explicitNonActions.includes("no_contract_acceptance_without_account_level_evidence"));
assert.ok(!contract.explicitNonActions.includes("no_retention_duration_assignment"));

assert.equal(exportCoverage.status, "incomplete");
assert.equal(exportCoverage.sources.length, 22);
assert.match(exportHandler, /ACCOUNT_EXPORT_PREVIEW_ENABLED/);
assert.match(exportHandler, /STAGING_PROJECT_REF/);
assert.match(exportHandler, /manifest\.status = "incomplete"/);
assert.match(exportHandler, /deployable:\s*false/);
assert.match(exportPreviewTest, /productionBlocked\.status, 404/);
assert.match(exportPreviewTest, /result\.deployable, false/);
assert.match(exportPreviewTest, /result\.archive\.manifest\.status, "incomplete"/);
const previewHelperReferences = appSource.match(/emRequestAccountExportPreview\s*\(/g) || [];
assert.equal(previewHelperReferences.length, 1,
  "The account-export helper must remain a declaration-only preview helper with no learner-facing call site.");
assert.doesNotMatch(appSource, /window\.emRequestAccountExportPreview/);

assert.match(doc, /Owner-approved policy decisions/);
assert.match(doc, /90 days/);
assert.match(doc, /365 days/);
assert.match(doc, /Global ZDR/);
assert.match(doc, /1,725 events across 12 Supabase log sources/);
assert.match(doc, /account backup request completed/);
assert.match(doc, /restore was performed/);
assert.match(doc, /account-wide export remains incomplete and unavailable/i);
assert.match(doc, /account deletion remains unavailable/i);

assert.match(doc, /Production account-closure runtime audit/);
assert.match(doc, /17 tables/);
assert.match(doc, /No account-closure request, tombstone, outbox or completion-receipt table exists/);
assert.match(doc, /zero.*deletion, closure, tombstone, receipt or retention/i);
assert.match(doc, /22 foreign keys targeting `auth\.users`/);
assert.match(doc, /17 use `ON DELETE CASCADE` and 5 use `ON DELETE SET NULL`/);
assert.match(doc, /restore-safe tombstone sidecar or quarantine\/replay mechanism/);
assert.match(doc, /hard release blocker/);
assert.match(doc, /Groq Global ZDR.*unverified/);
assert.match(doc, /Cloudflare DPA acceptance.*unverified/);
assert.match(doc, /archive has not been verified off-device/);
assert.match(doc, /provider protection, recoverability and deletion completion are not proven/);

assert.match(doc, /Source-level provider routing controls/);
assert.match(doc, /only `https:\/\/api\.groq\.com\/openai\/v1`/);
assert.match(doc, /redirect: "error"/);
assert.match(doc, /administrator-only and uses synthetic tasks/);
assert.match(doc, /cannot prove Groq Global ZDR is enabled/);


assert.match(doc, /not a legal determination/i);
assert.match(doc, /no individual log values/i);
assert.match(doc, /Supabase.*Free projects.*automatic daily database backups|Free projects.*automatic daily database backups/i);
assert.match(doc, /scripts\/backup-supabase-free-tier\.sh/);
assert.match(coverageDoc, /Owner-approved release hold/);
assert.match(coverageDoc, /unavailable to learners/);
assert.match(coverageDoc, /declaration-only helper/);
assert.match(processorAudit, /connected Groq account.s setting was not inspected/);
assert.match(processorAudit, /Cloudflare account.s DPA acceptance.*were not inspected/);
assert.match(processorAudit, /No restore was executed/);
assert.match(processorAudit, /No current encrypted off-device Supabase dump was verified/);
assert.match(processorAudit, /no DPA accepted/i);
assert.match(processorAudit, /maximum 180-day completion period/);
assert.match(processorAudit, /30 days.*notice|30 days.*advance notice/i);
assert.match(processorAudit, /10-day objection window/);
assert.match(processorAudit, /error_log_thesupertalent_welovepin_com/);
assert.match(processorAudit, /mail[.]log/);
assert.match(processorAudit, /No log contents or raw secret values were read/i);
assert.match(processorAudit, /87 console call sites/);

console.log("Account-closure lifecycle v1.1 passed: all nine policy decisions owner-approved, retention rules and triggers locked, privacy evidence current, Hostinger backup receipt recorded, Supabase/off-device restore gaps remain explicit, and account export is still incomplete/non-deployable.");
