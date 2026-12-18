import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
const readText = relative => fs.readFileSync(path.join(root, relative), "utf8");

const matrix = readJson("governance/account-export-coverage-v1.json");
const schema = readJson("schemas/account-export-coverage-v1.schema.json");
const doc = readText("docs/ACCOUNT_EXPORT_COVERAGE_MATRIX_V1.md");

assert.equal(matrix.schemaVersion, "1.0.0");
assert.equal(matrix.matrixId, "account-export-coverage");
assert.equal(matrix.observedAt, "2026-12-14");
assert.equal(matrix.status, "incomplete", "The matrix must not claim a complete export exists.");
assert.equal(schema.additionalProperties, false);
for (const key of schema.required) assert.ok(Object.hasOwn(matrix, key), "Missing matrix field: " + key);

assert.equal(matrix.evidenceScope.production.applicationTables, 17);
assert.equal(matrix.evidenceScope.production.rlsEnabledTables, 17);
assert.equal(matrix.evidenceScope.staging.applicationTables, 26);
assert.equal(matrix.evidenceScope.staging.rlsEnabledTables, 26);
assert.equal(matrix.evidenceScope.production.r42LearningTablesPresent, false);
assert.equal(matrix.evidenceScope.production.tenantGovernanceTablesPresent, false);
assert.equal(matrix.evidenceScope.production.ageAssuranceTablesPresent, false);
assert.equal(matrix.evidenceScope.production.storageBuckets.length, 0);
assert.equal(matrix.evidenceScope.staging.r42LearningTablesPresent, true);
assert.equal(matrix.evidenceScope.staging.tenantGovernanceTablesPresent, true);
assert.equal(matrix.evidenceScope.staging.ageAssuranceTablesPresent, true);
assert.equal(matrix.evidenceScope.productionApplicationTables.length, 17);
assert.equal(matrix.evidenceScope.stagingApplicationTables.length, 26);
assert.equal(new Set(matrix.evidenceScope.productionApplicationTables).size, 17);
assert.equal(new Set(matrix.evidenceScope.stagingApplicationTables).size, 26);
for (const relation of [
  "public.resources","public.resource_categories","public.institutional_access_requests",
  "public.provider_directory_submissions","public.resource_contribution_submissions",
  "public.resource_contribution_items","public.resource_contribution_audit"
]) assert.ok(matrix.evidenceScope.stagingApplicationTables.includes(relation), "Missing staging parity relation: " + relation);
assert.equal(matrix.evidenceScope.staging.accountExportSchemaParity.allAddedRelationsHaveRls, true);
assert.equal(matrix.evidenceScope.staging.accountExportSchemaParity.newRelationsCreatedEmpty, true);
assert.equal(matrix.evidenceScope.staging.accountExportSchemaParity.productionRowsCopied, false);
const previewParity = matrix.evidenceScope.staging.accountExportSchemaParity;
assert.equal(previewParity.previewEdgeFunctionDeployed, true);
assert.equal(previewParity.previewEdgeFunctionVersion, 2);
assert.equal(previewParity.previewEdgeFunctionVerifyJwt, true);
assert.equal(previewParity.previewFeatureFlagEnabled, false);
assert.ok(schema.properties.evidenceScope.required.includes("staging"));
assert.ok(schema.properties.evidenceScope.required.includes("stagingApplicationTables"));
const previewParitySchema = schema.properties.evidenceScope.properties.staging.properties.accountExportSchemaParity;
assert.equal(previewParitySchema.properties.previewEdgeFunctionDeployed.const, true);
assert.equal(previewParitySchema.properties.previewEdgeFunctionVersion.const, 2);
assert.equal(previewParitySchema.properties.previewEdgeFunctionVerifyJwt.const, true);
assert.equal(previewParitySchema.properties.previewFeatureFlagEnabled.const, false);

assert.equal(matrix.existingFeatureExports.length, 7);
const exportIds = new Set(matrix.existingFeatureExports.map(x => x.id));
for (const id of ["ask_selected_thread","journal_selected_note","saved_resources",
  "analytics_aggregate","current_cv","selected_cv_text","single_booking"]) {
  assert.ok(exportIds.has(id), "Missing verified feature export: " + id);
}
assert.ok(matrix.existingFeatureExports.every(x => x.completeness !== "complete"),
  "Feature-scoped downloads must not be described as an account-wide export.");

const sourceIds = new Set(matrix.sources.map(x => x.id));
for (const id of ["auth_identity","profile","cloud_workspace","parent_managed_device_state",
  "ordinary_device_preferences","device_unscoped_resource_state","ask_usage","entitlements","paypal_subscription_metadata",
  "institutional_access_request","provider_directory_submission","resource_contribution_submission",
  "tenant_relationships","learning_evidence_and_consent","age_assurance_records","shared_catalogue",
  "outbound_events","paypal_webhook_ledger","managed_auth_security_artifacts","runtime_logs",
  "external_ai_processors","storage_and_backups"]) {
  assert.ok(sourceIds.has(id), "Missing source coverage row: " + id);
}
assert.equal(matrix.sources.length, 22);
for (const source of matrix.sources) {
  assert.ok(source.sourceObjects.length > 0, source.id + " must identify a source object.");
  assert.ok(source.ownerScope, source.id + " must state its ownership boundary.");
  assert.ok(source.existingCoverage, source.id + " must state current coverage.");
  assert.ok(source.requiredTreatment, source.id + " must state the required treatment.");
}
assert.equal(matrix.sources.find(x => x.id === "tenant_relationships").coverageStatus, "staging_only");
assert.equal(matrix.sources.find(x => x.id === "learning_evidence_and_consent").coverageStatus, "staging_only");
assert.equal(matrix.sources.find(x => x.id === "age_assurance_records").coverageStatus, "staging_only");
assert.equal(matrix.sources.find(x => x.id === "shared_catalogue").coverageStatus, "shared_not_personal");
assert.equal(matrix.sources.find(x => x.id === "outbound_events").coverageStatus, "unattributable");
assert.equal(matrix.sources.find(x => x.id === "managed_auth_security_artifacts").coverageStatus, "credential_excluded");
const externalAi = matrix.sources.find(x => x.id === "external_ai_processors");
assert.ok(externalAi.sourceObjects.some(value => value.includes("production Supabase Edge Function inventory")
  && value.includes("agent v86") && value.includes("agent-tutor-preview v74")));
assert.ok(externalAi.sourceObjects.some(value => value.includes("supabase/functions/agent/index.ts")));
assert.ok(externalAi.sourceObjects.some(value => value.includes("einstein-gpu.mjs") && value.includes("Cloudflare Workers AI")));
assert.ok(externalAi.sourceObjects.some(value => value.includes("Groq Your Data")));
assert.ok(externalAi.sourceObjects.some(value => value.includes("Cloudflare Workers AI data usage")));
assert.ok(externalAi.existingCoverage.includes("28,000 characters"));
assert.ok(externalAi.existingCoverage.includes("actual configured endpoint") && externalAi.existingCoverage.includes("were not accessible"));
assert.ok(externalAi.requiredTreatment.includes("external_unavailable")
  && externalAi.requiredTreatment.includes("Before any completeness or deletion claim"));
assert.equal(externalAi.coverageStatus, "external_unavailable");
assert.ok(externalAi.processorEvidence, "The processor route must have structured evidence.");
const processor = externalAi.processorEvidence;
assert.equal(processor.observedAt, "2026-12-14");
assert.equal(processor.deployedFunctions.agent.version, 86);
assert.equal(processor.deployedFunctions.agent.verifyJwt, true);
assert.equal(processor.deployedFunctions.agentTutorPreview.version, 74);
assert.equal(processor.deployedFunctions.agentTutorPreview.verifyJwt, true);
assert.equal(processor.deployedFunctions.bothBundlesMatchTrackedSource, true);
assert.equal(processor.normalInferenceRoute.actualConfiguredEndpointVerified, false);
assert.equal(processor.normalInferenceRoute.promptMaxCharacters, 6000);
assert.equal(processor.normalInferenceRoute.documentContextMaxCharacters, 28000);
assert.equal(processor.normalInferenceRoute.generalHistoryMaxMessages, 14);
const candidateUrlGuard = processor.candidateSourceControls;
assert.equal(candidateUrlGuard.observedAt, "2026-12-15");
assert.equal(candidateUrlGuard.status, "implemented_in_unreleased_architecture_candidate");
assert.equal(candidateUrlGuard.primaryAllowedHost, "api.groq.com");
assert.equal(candidateUrlGuard.requiredProtocol, "https:");
assert.equal(candidateUrlGuard.requiredBasePath, "/openai/v1");
assert.equal(candidateUrlGuard.providerRedirectPolicy, "error");
assert.equal(candidateUrlGuard.localMockExactUrlOnly, true);
assert.equal(candidateUrlGuard.productionDeploymentVerified, false);
assert.equal(candidateUrlGuard.productionDeploymentVersionRemains, "agent v86 and agent-tutor-preview v74");
assert.equal(candidateUrlGuard.adminHealthDiagnostic.access, "server-trusted-administrator-only");
assert.deepEqual(candidateUrlGuard.adminHealthDiagnostic.disclosedUrlComponents, ["hostname"]);
assert.deepEqual(candidateUrlGuard.adminHealthDiagnostic.excludedUrlComponents,
  ["username", "password", "port", "path", "query", "fragment"]);
assert.equal(candidateUrlGuard.adminHealthDiagnostic.returnedWhenEndpointRejected, true);
assert.equal(candidateUrlGuard.adminHealthDiagnostic.noProviderRequestWhenEndpointRejected, true);

assert.equal(processor.normalInferenceRoute.urlValidation, "HTTPS-only; no provider hostname allowlist in the normal inference path");
assert.equal(processor.optionalWorkersAI.actualFlagsAndCredentialsVerified, false);
assert.equal(processor.optionalWorkersAI.fallbackToPrimaryProviderOnGpuFailure, true);
assert.equal(processor.loggingReview.productionRuntimeLogsInspected, false);
assert.equal(processor.publicPolicySnapshot.groq.zeroDataRetentionAvailable, true);
assert.equal(processor.publicPolicySnapshot.groq.accountZdrSettingVerified, false);
assert.equal(processor.publicPolicySnapshot.groq.reliabilityAndAbuseLogging.includes("30 days"), true);
assert.equal(processor.publicPolicySnapshot.cloudflareWorkersAI.statelessInference.includes("does not retain"), true);
assert.equal(processor.publicPolicySnapshot.cloudflareWorkersAI.dpaAcceptanceVerified, false);
assert.ok(matrix.crossCuttingRisks.some(x => x.id === "external_ai_endpoint_allowlist" && x.severity === "high"));
const agentSource = readText("supabase/functions/agent/index.ts");
const gpuSource = readText("supabase/functions/_shared/einstein-gpu.mjs");
assert.match(agentSource, /text\(body\?\.prompt,6000\)/);
assert.match(agentSource, /text\(body\?\.document_context,28000\)/);
assert.ok(agentSource.includes('resolvePrimaryProviderBaseUrl(Deno.env.get("LLM_BASE_URL")'));
assert.ok(agentSource.includes('Deno.env.get("ALLOW_LOCAL_LLM_BASE_URL") === "true"'));
assert.ok(agentSource.includes('redirect:"error"'));
const providerUrlSource = readText("supabase/functions/_shared/ai-provider-url.mjs");
assert.ok(providerUrlSource.includes('url.hostname.toLowerCase() !== "api.groq.com"'));
assert.ok(providerUrlSource.includes("host_not_allowlisted"));
assert.match(agentSource, /messages,\s*temperature:/);
assert.match(gpuSource, /https:\/\/api\.cloudflare\.com\/client\/v4\/accounts/);
assert.ok(!processor.normalInferenceRoute.urlValidation.includes("allowlisted"));


const unscopedDeviceResources = matrix.sources.find(x => x.id === "device_unscoped_resource_state");
assert.equal(unscopedDeviceResources.coverageStatus, "not_verified");
assert.equal(unscopedDeviceResources.environment, "device");
assert.equal(unscopedDeviceResources.ownerScope, "browser_wide_without_verified_authenticated_account_owner");
assert.ok(unscopedDeviceResources.sourceObjects.includes("browser localStorage:einsteinminds.saved-resource-cache.v1 (main-app resource metadata cache)"));
assert.ok(unscopedDeviceResources.sourceObjects.includes("browser localStorage:einsteinminds.resource-directory.saved.v1 (Classic resource-directory saved UUIDs)"));
assert.match(unscopedDeviceResources.existingCoverage, /Neither key is scoped to or verified against the authenticated account/i);
assert.match(unscopedDeviceResources.requiredTreatment, /Exclude both browser-wide resource-cache and saved-ID keys/i);



const sourceSchema = schema.$defs.source;
assert.ok(sourceSchema.additionalProperties === false);
assert.ok(!sourceSchema.required.includes("processorEvidence"),
  "Processor-only evidence must not be required on unrelated source categories.");
assert.ok(sourceSchema.allOf.some(rule => rule.if?.properties?.id?.const === "external_ai_processors"
  && rule.then?.required?.includes("processorEvidence")),
  "The external processor row must require its structured evidence.");
assert.ok(sourceSchema.properties.processorEvidence.required.includes("deployedFunctions"));
assert.equal(schema.properties.deployedApiEvidence.properties.agent.properties.version.const, 86);
assert.equal(schema.properties.deployedApiEvidence.properties.agentTutorPreview.properties.version.const, 74);

assert.ok(sourceSchema.properties.coverageStatus.enum.includes("staging_only"));
assert.ok(sourceSchema.properties.coverageStatus.enum.includes("credential_excluded"));
assert.ok(sourceSchema.properties.environment.enum.includes("production"));
assert.ok(sourceSchema.properties.environment.enum.includes("staging_only"));
for (const source of matrix.sources) {
  assert.ok(sourceSchema.properties.coverageStatus.enum.includes(source.coverageStatus),
    source.id + " uses an unsupported coverage status.");
  assert.ok(sourceSchema.properties.environment.enum.includes(source.environment),
    source.id + " uses an unsupported environment.");
}

assert.equal(matrix.deployedApiEvidence.platformApi.version, 24);
assert.equal(matrix.deployedApiEvidence.platformApi.trackedInRepository, false);
assert.equal(matrix.deployedApiEvidence.platformApi.accountExportActionPresent, false);
assert.ok(matrix.deployedApiEvidence.platformApi.observedActions.includes("summary"));
assert.ok(matrix.deployedApiEvidence.platformApi.observedActions.includes("contribution_mine"));
assert.ok(matrix.deployedApiEvidence.platformApi.observedActions.includes("provider_mine"));

assert.equal(matrix.workspacePersistence.clientWorkspaceStringLengthLimit, 430000);
assert.equal(matrix.workspacePersistence.serverWorkspaceStringLengthLimit, 450000);
assert.equal(matrix.workspacePersistence.parentManagedLocalStateDeviceOnly, true);
assert.equal(matrix.workspacePersistence.parentManagedCloudCopyIsRestricted, true);
assert.match(matrix.workspacePersistence.unsyncedStateRisk, /cloud snapshot/i);
assert.ok(matrix.crossCuttingRisks.some(x => x.id === "cloud_device_divergence" && x.severity === "critical"));
assert.ok(matrix.crossCuttingRisks.some(x => x.id === "parent_local_only" && x.severity === "critical"));

for (const field of ["passwords","password_hashes","access_tokens","refresh_tokens",
  "session_secrets","mfa_seeds","mfa_recovery_codes","oauth_bearer_tokens",
  "private_webauthn_material","api_keys","provider_keys","service_role_credentials",
  "other_users_personal_data","global_system_logs","full_shared_resource_catalogue"]) {
  assert.ok(matrix.prohibitedExportFields.includes(field), "Missing prohibited field: " + field);
}
assert.ok(matrix.archiveContract.manifestRequired.includes("per_source_status"));
assert.ok(matrix.archiveContract.categoryStatuses.includes("unverified"));
assert.ok(matrix.releaseGates.length >= 10);
assert.ok(matrix.explicitNonActions.includes("no_user_data_download"));
assert.ok(matrix.explicitNonActions.includes("no_account_export_endpoint"));

assert.match(doc, /A complete account-wide export is not currently available/i);
assert.match(doc, /seven feature-scoped download paths/i);
assert.match(doc, /430,000 JavaScript string-length units/);
assert.match(doc, /parent-managed/i);
assert.ok(doc.includes("einsteinminds.resource-directory.saved.v1"));
assert.ok(doc.includes("einsteinminds.saved-resource-cache.v1"));
assert.match(doc, /Unscoped saved-resource state/);
assert.match(doc, /contribution_mine/i);
assert.match(doc, /not in production catalog/i);
assert.match(doc, /must never be exported/i);
assert.match(doc, /does not deploy or expose an export endpoint/i);

assert.match(doc, /initial read-only catalog snapshot from 13 December 2026 recorded 17 production application tables and 19 staging application tables/i);
assert.match(doc, /staging-only refresh on 14 December 2026 added seven empty production-derived relations, bringing the current staging catalog to 26 application tables/i);

console.log("Account export coverage contract passed: 17 production and 26 current staging tables, seven feature export paths, 22 source categories, workspace sync/local-only risks, provider/source coverage gaps, secret exclusions and incomplete status.");
