import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
const readText = relative => fs.readFileSync(path.join(root, relative), "utf8");

const register = readJson("governance/account-closure-impact-v1.json");
const schema = readJson("schemas/account-closure-impact-v1.schema.json");
const catalogSql = readText("scripts/account-closure-catalog-inventory.sql");
const doc = readText("docs/ACCOUNT_CLOSURE_IMPACT_REGISTER_V1.md");

assert.equal(schema.$id, "https://einsteinminds.com/schemas/account-closure-impact-v1.schema.json");
assert.equal(register.schemaVersion, "1.0.0");
assert.equal(register.inventoryId, "account-closure-impact");
assert.equal(register.observedAt, "2026-12-14");
assert.equal(register.inventoryStatus, "partial");
for (const required of schema.required) {
  assert.ok(Object.prototype.hasOwnProperty.call(register, required),
    "Account-closure register is missing schema-required property: " + required);
}
assert.equal(schema.additionalProperties, false);
assert.equal(schema.$defs.directDependency.additionalProperties, false);
assert.ok(schema.$defs.directDependency.properties.onDelete.enum.includes("NO ACTION"));

for (const environment of ["production", "staging"]) {
  const item = register.evidenceScope[environment];
  assert.ok(item, environment + " database inventory is required.");
  assert.equal(item.rlsEnabledTables, item.applicationTables,
    environment + " application tables must all have RLS enabled in the observation.");
  assert.equal(item.customAuthUserDeleteTriggers, 0,
    environment + " must not be described as having a custom Auth deletion orchestrator.");
}
assert.equal(register.evidenceScope.production.applicationTables, 17);
assert.equal(register.evidenceScope.staging.applicationTables, 26);
assert.ok(register.evidenceScope.production.applicationSchemaScope.includes("public/private"));
assert.ok(register.evidenceScope.staging.applicationSchemaScope.includes("public/private"));
assert.equal(register.evidenceScope.production.r42EvidenceTablesPresent, false);
assert.equal(register.evidenceScope.staging.r42EvidenceTablesPresent, true);
assert.deepEqual(register.evidenceScope.production.storageBuckets, []);
assert.equal(register.evidenceScope.staging.storageBuckets.length, 1);
assert.equal(register.evidenceScope.staging.storageBuckets[0].public, false);
assert.equal(register.evidenceScope.staging.storageBuckets[0].objectCountAtInspection, 0);

const dependency = (environment, table, column) =>
  register.authUserDeleteDependencies.find(x =>
    x.environment === environment && x.table === table && x.column === column
  );
for (const item of register.authUserDeleteDependencies) {
  assert.ok(["production", "staging"].includes(item.environment));
  assert.ok(["CASCADE", "SET NULL", "NO ACTION", "RESTRICT", "SET DEFAULT"].includes(item.onDelete));
  assert.ok(item.schema && item.table && item.column && item.impact);
}
assert.equal(dependency("production", "user_workspaces", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "user_workspaces", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("production", "paypal_subscriptions", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "paypal_subscriptions", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "learning_record_consent_events", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "learning_record_consent_events", "actor_user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "learning_record_eligibility_events", "reviewer_user_id")?.onDelete, "NO ACTION");
assert.equal(dependency("production", "identities", "user_id")?.schema, "auth");
assert.equal(dependency("staging", "mfa_factors", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("production", "scim_users", "user_id")?.onDelete, "SET NULL");
assert.equal(dependency("staging", "webauthn_credentials", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "institutional_access_requests", "user_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "provider_directory_submissions", "owner_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "provider_directory_submissions", "reviewed_by")?.onDelete, "SET NULL");
assert.equal(dependency("staging", "resource_contribution_submissions", "contributor_id")?.onDelete, "CASCADE");
assert.equal(dependency("staging", "resource_contribution_submissions", "reviewed_by")?.onDelete, "SET NULL");
assert.equal(dependency("staging", "resource_contribution_audit", "actor_id")?.onDelete, "SET NULL");
assert.ok(register.indirectDependencies.some(x => x.parentObject === "public.resource_contribution_submissions" && x.childObject === "public.resource_contribution_items" && x.onParentDelete === "CASCADE"));
assert.ok(register.indirectDependencies.some(x => x.parentObject === "public.resource_contribution_submissions" && x.childObject === "public.resource_contribution_audit" && x.onParentDelete === "SET NULL"));

assert.ok(register.indirectDependencies.some(x =>
  x.parentObject === "private.learning_principal_refs" &&
  x.childObject === "private.tenant_role_grants" &&
  x.onParentDelete === "CASCADE"
));
assert.ok(register.unverifiedDispositions.some(x => x.toLowerCase().includes("backup")));
assert.ok(register.unverifiedDispositions.some(x => x.toLowerCase().includes("downstream")));
assert.ok(register.releaseGates.some(x => x.includes("eligibility reviewer NO ACTION")));
assert.ok(register.releaseGates.some(x => x.includes("active external subscription")));
assert.ok(register.releaseGates.some(x => x.includes("consent audit history")));
assert.ok(register.requiredAccountClosureSequence.length >= 7);
assert.equal(register.inventoryStatus, "partial",
  "Do not mark lifecycle complete while external processors, logs and backups remain unverified.");

assert.match(catalogSql, /begin transaction read only/i);
assert.match(catalogSql, /rollback;/i);
assert.match(catalogSql, /pg_constraint/i);
assert.match(catalogSql, /dst_ns\.nspname='auth'/i);
assert.match(catalogSql, /dst\.relname='users'/i);
assert.match(catalogSql, /storage\.buckets/i);
assert.doesNotMatch(catalogSql, /\b(insert|update|delete|drop|alter|truncate|create)\s+(into|table|schema|function|policy|trigger|view|index)?\b/i,
  "The catalog inventory must remain read-only.");

assert.ok(doc.toLowerCase().includes("not an account-deletion implementation"));
assert.ok(doc.includes("does not call PayPal"));
assert.ok(doc.includes("R42 consent audit is not retained"));
assert.ok(doc.includes("Eligibility reviewer references can block Auth deletion"));
assert.ok(doc.includes("No custom auth.users delete trigger"));
assert.ok(doc.includes("Supabase-managed Auth dependencies"));

assert.ok(doc.includes("actor_ref and subject_ref"));
assert.ok(doc.includes("No account deletion implementation is authorized"));
assert.equal(register.applicationPathFindings.rootConversationExport, "owner_only_selected_thread_json");
assert.ok(register.applicationPathFindings.rootConversationExportScope.includes("not a complete workspace/account archive"));
assert.equal(register.applicationPathFindings.rootConversationImport, "imports_as_new_conversation");
assert.ok(doc.includes("not a full workspace/account export"));
assert.equal(register.externalProcessorFlows.length, 6);
const flow = id => register.externalProcessorFlows.find(x => x.flowId === id);
assert.ok(flow("agent-groq-chat-completions").endpointOrRoute.includes("api.groq.com/openai/v1"));
assert.equal(flow("agent-groq-chat-completions").sourceTrackedInRepository, true);
assert.equal(flow("agent-groq-chat-completions").sourceSha256, "5cd2b1f350c38b969393e63a0e08093ef5d189c62b2610f72e153cb60120d63c");
assert.equal(register.applicationPathFindings.agentProductionSourceParity.includes("exact content matches"), true);
assert.ok(flow("agent-cloudflare-workers-ai-optional").activationOrGate.includes("EINSTEIN_GPU_ENABLED"));
assert.equal(flow("agent-cloudflare-workers-ai-optional").retentionStatus, "not_verified");
assert.equal(flow("production-resource-search").deployedFunctionVersion, 43);
assert.equal(flow("production-resource-search").deployedFunctionVerifyJwt, false);
assert.equal(flow("production-resource-search").sourceTrackedInRepository, false);
assert.equal(flow("production-provider-introduction").deployedFunctionVersion, 33);
assert.equal(flow("production-provider-introduction").deployedFunctionVerifyJwt, true);
assert.equal(flow("production-provider-introduction").sourceTrackedInRepository, false);
assert.ok(flow("production-provider-introduction").externalEgress.includes("30 days"));
assert.equal(flow("staging-resource-search-fixtures").retentionStatus, "not_applicable_synthetic_fixture");
assert.equal(flow("staging-provider-introduction-fixtures").retentionStatus, "not_applicable_synthetic_fixture");
assert.ok(register.unverifiedDispositions.some(x => x.includes("Groq endpoint configuration")));
assert.ok(register.unverifiedDispositions.some(x => x.includes("resource-search") && x.includes("provider-introduction")));
assert.ok(doc.includes("AI-provider, directory and log-processing snapshot"));
assert.ok(doc.includes("source-history review"));
assert.equal(register.applicationPathFindings.rootConsolidatedAccountExport, "not_found_in_reviewed_root_spa_source");
assert.ok(register.applicationPathFindings.rootFeatureScopedExports.some(x => x.feature === "Ask conversation" && x.format === "JSON"));
assert.ok(register.applicationPathFindings.rootFeatureScopedExports.some(x => x.feature === "Notes" && x.format === "TXT, Markdown or HTML"));
assert.ok(register.applicationPathFindings.rootFeatureScopedExports.some(x => x.feature === "Saved resources" && x.format === "CSV"));
assert.ok(register.applicationPathFindings.rootFeatureScopedExports.some(x => x.feature === "Analytics" && x.format === "CSV"));
assert.ok(register.applicationPathFindings.rootFeatureScopedExports.some(x => x.feature === "CV builder" && x.format === "JSON"));
assert.ok(doc.includes("No consolidated account-wide export was located"));

console.log("Account-closure impact contract passed: production/staging catalog scope, Auth cascades, reviewer blocker, consent-audit cascade, provider billing boundary, read-only inventory and incomplete external dispositions.");
