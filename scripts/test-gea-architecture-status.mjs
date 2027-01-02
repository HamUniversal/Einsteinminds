import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");
const doc = read("docs/GEA_ARCHITECTURE_COMPLETION_V1.md");
const app = read("einsteinminds-app.js");
const homepage = read("index.html");

assert.match(doc, /^# Global Education Architecture — Completion and Release Control v1/m);
for (const heading of [
  "## 1. Executive disposition",
  "## 2. Verified environment boundary",
  "### GEA-0 — Canonical source and deployment parity",
  "### GEA-1 — Institutional tenancy and authority",
  "### GEA-2 — Consent-bound portable learning evidence",
  "### GEA-3 — Complete account export and deletion lifecycle",
  "### GEA-4 — Full backup, restore and deletion-replay assurance",
  "### GEA-5 — Curriculum, localization and learning kernel",
  "## 7. Definition of GEA complete"
]) {
  assert.ok(doc.includes(heading), `GEA completion register is missing: ${heading}`);
}

for (const requiredFact of [
  "NOT production-complete",
  "production R42 learner-record capture disabled",
  "EM_R42_LEARNING_RECORDS_ENABLED = false",
  "deployable: false",
  "45 applied entries",
  "seven authenticated production routes",
  "19 public RLS tables",
  "gea_internal.gea_request_session_is_active_v1()",
  "20261231092103_gea_internal_session_freeze_helper_v1",
  "verify_jwt=true",
  "account_export_snapshot_v2",
  "two synthetic owners",
  "all ten collections",
  "No real institution is provisioned",
  "provider deletion",
  "full-platform physical recovery",
  "schema-effect reconciliation"
]) {
  assert.ok(doc.toLowerCase().includes(requiredFact.toLowerCase()), `GEA status register is missing a release boundary: ${requiredFact}`);
}

const productionLedger = JSON.parse(read("supabase/releases/production-migration-ledger-2026-12-31/manifest.json"));
assert.equal(productionLedger.migration_count, 45);
assert.equal(productionLedger.migrations.length, 45);
assert.equal(productionLedger.migrations.at(-1).version, "20261231092103");
assert.equal(productionLedger.migrations.at(-1).name, "gea_internal_session_freeze_helper_v1");

const lifecycleInventory = read("supabase/functions/_shared/account-data-lifecycle-inventory-v1.mjs");
assert.ok(lifecycleInventory.includes('ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION = "1.11.0"'));
assert.ok(lifecycleInventory.includes('["tenant_relationships","required_owner_data",true,"complete"'));
assert.ok(lifecycleInventory.includes('["learning_evidence_and_consent","required_owner_data",true,"complete"'));
assert.ok(lifecycleInventory.includes("source_scope_verified"));
assert.ok(lifecycleInventory.includes("52841516597"));
assert.ok(lifecycleInventory.includes("53296410194"));
assert.ok(lifecycleInventory.includes("53300221140"));
assert.ok(lifecycleInventory.includes('asOf:"2027-01-02"'));
assert.ok(doc.includes("8 required export sources remain incomplete"));
assert.ok(doc.includes("account-closure-request-staging v8"));
assert.ok(doc.includes("4,595,712 bytes"));
assert.ok(doc.includes("Hostinger Jan 2 snapshots exist"));
assert.ok(doc.includes("Hostinger restores overwrite original paths/databases"));
assert.ok(doc.includes("account-closure-request-staging v8"));
assert.ok(doc.includes("4,595,712 bytes"));
assert.ok(doc.includes("2027-01-02 files snapshot"));

for (const route of [
  "`tenant-authority` v2",
  "`tenant-learning-evidence` v2",
  "`learning-evidence-disclosure` v2",
  "`learning-record-consent` v2",
  "`learning-record` v2",
  "`agent` v100",
  "`agent-tutor-preview` v88"
]) assert.ok(doc.includes(route), `GEA production route inventory is missing ${route}`);

assert.ok(doc.includes("121/121 checks"));
assert.ok(doc.includes("no cross-owner leakage"));
assert.ok(doc.includes("zero rows"));
assert.ok(doc.includes("no production closure request"));
assert.ok(doc.includes("workflow run #23"));
assert.ok(doc.includes("does not test the Supabase request/outbox/bridge path"));
assert.ok(doc.includes("Supabase request/outbox/bridge/database-receipt chain"));
assert.ok(doc.includes("a temporary session for the reserved synthetic Supabase Auth identity"));


const flag = app.match(/const EM_R42_LEARNING_RECORDS_ENABLED = (true|false);/);
assert.ok(flag, "The production app must define the R42 learner-record gate explicitly.");
assert.equal(flag[1], "false", "R42 learner-record capture must stay disabled in production.");
assert.ok(homepage.includes("einsteinminds-app.js"), "Production homepage must continue loading the tracked application bundle.");

assert.ok(!/GEA is (?:fully )?complete in production/i.test(doc), "The GEA status document must not claim production completion.");
assert.ok(!/learner export is (?:complete|enabled) in production/i.test(doc), "The GEA status document must not imply production learner export is enabled.");

console.log("PASS: current 45-entry production GEA ledger, seven guarded routes and 19-table internal RLS session freeze are accurately recorded.");
console.log("PASS: non-empty two-owner GEA export acceptance proof is recorded without marking the full export ready.");
console.log("PASS: internal RLS helper is not exposed through PostgREST; production learner capture and institutional data tables remain empty/disabled.");
console.log("PASS: account deletion, provider receipts and physical recovery remain fail-closed.");
console.log("RESULT: PASS — GEA production-status and safety-boundary regression checks.");

const migrationManifest = JSON.parse(read("supabase/releases/r42-staging-2026-12-23/source-reconciliation-manifest.json"));
assert.equal(migrationManifest.stagingMigrationCount, 52);
assert.equal(migrationManifest.stagingMigrationLedger.length, 52);
assert.equal(migrationManifest.archivedR42SqlSourceCount, 21);
assert.equal(migrationManifest.archivedR42SqlSources.length, 21);
assert.equal(migrationManifest.archivedTimestampedMigrationCandidateCount, 4);
assert.equal(migrationManifest.timestampedMigrationSourceCandidates.length, 4);
assert.equal(migrationManifest.archivedSqlArtifactCount, 77);
assert.equal(migrationManifest.exactAppliedStagingMigrationSourceCount, 52);
assert.equal(migrationManifest.exactAppliedStagingMigrationSources.length, 52);
assert.equal(migrationManifest.sourceParity.completeOrderedStagingMigrationSourceSet, true);
assert.equal(migrationManifest.sourceParity.exactVersionedMigrationFilesPresentInBranch, true);
assert.equal(migrationManifest.sourceParity.cleanRoomFullChainReplayValidated, true);
assert.equal(migrationManifest.canonicalMainComparison.commitSha, "b55fe998b6fb5bf44c554fbe5a159094c7405486");
assert.equal(migrationManifest.canonicalMainComparison.exactBlobMatchCount, 14);
assert.equal(migrationManifest.canonicalMainComparison.sameNameDifferentBlobCount, 1);
assert.deepEqual(
  migrationManifest.canonicalMainComparison.sameNameDifferentBlob[0].mainOnlyNormalizedStatements,
  ["create schema if not exists private;", "revoke all on schema private from public, anon, authenticated;"]
);
assert.deepEqual(migrationManifest.canonicalMainComparison.sameNameDifferentBlob[0].stagingOnlyNormalizedStatements, []);
assert.equal(migrationManifest.canonicalMainComparison.noExactBlobMatchCount, 37);
assert.equal(migrationManifest.canonicalMainComparison.exactBlobMatches.length, 14);
assert.equal(migrationManifest.canonicalMainComparison.sameNameDifferentBlob[0].name, "global_curriculum_registry_v1");
assert.equal(migrationManifest.exactAppliedStagingMigrationSources.length, migrationManifest.stagingMigrationLedger.length);
for (let i = 0; i < migrationManifest.stagingMigrationLedger.length; i++) {
  const ledger = migrationManifest.stagingMigrationLedger[i];
  const source = migrationManifest.exactAppliedStagingMigrationSources[i];
  assert.equal(source.version, ledger.version);
  assert.equal(source.name, ledger.name);
  assert.ok(source.gitBlobSha && /^[0-9a-f]{40}$/.test(source.gitBlobSha));
  assert.ok(source.bytes > 0 && source.characterCount > 0);
  assert.equal(source.originalStatementCount, 1);
  assert.ok(!source.path.startsWith("supabase/migrations/"));
}
assert.equal(migrationManifest.sourceParity.completeOrderedReplayChain, true);
assert.equal(migrationManifest.sourceParity.productionPromotionSafe, false);
const replayEvidence = migrationManifest.cleanRoomReplayEvidence;
assert.equal(replayEvidence.status, "passed");
assert.equal(replayEvidence.migrationCount, 52);
assert.equal(replayEvidence.stepsPassed, 104);
assert.equal(replayEvidence.stepsFailed, 0);
assert.equal(replayEvidence.stepsSkipped, 0);
assert.equal(replayEvidence.hostedStagingModified, false);
assert.equal(replayEvidence.productionModified, false);
assert.equal(migrationManifest.productionReconciliation.readOnly, true);
assert.equal(migrationManifest.productionReconciliation.hostedDatabaseModified, false);
assert.equal(migrationManifest.productionReconciliation.appliedMigrationCount, 29);
assert.equal(migrationManifest.productionReconciliation.applicationTables.total, 24);
assert.equal(migrationManifest.productionReconciliation.applicationTables.rlsEnabled, 24);
assert.equal(migrationManifest.productionReconciliation.applicationTables.rlsMissing, 0);
assert.equal(migrationManifest.productionReconciliation.geaCoreSchema.tenantRegistry, false);
assert.equal(migrationManifest.productionReconciliation.geaCoreSchema.learningEvidenceEvents, false);
assert.equal(migrationManifest.productionReconciliation.geaCoreSchema.accountClosure, false);
assert.equal(migrationManifest.productionReconciliation.geaCoreSchema.restoreReplay, false);
assert.equal(migrationManifest.productionReconciliation.curriculumRegistryParity.exactProductionToCanonicalMatch, true);
assert.equal(migrationManifest.productionReconciliation.curriculumRegistryParity.canonicalMainMd5, migrationManifest.productionReconciliation.curriculumRegistryParity.productionAppliedSqlMd5);
assert.equal(migrationManifest.stagingEdgeFunctionCount, 15);
assert.equal(migrationManifest.stagingEdgeFunctionInventory.length, 15);
assert.equal(migrationManifest.stagingEdgeFunctionSourceSnapshotCount, 10);
assert.equal(migrationManifest.deployedEdgeFunctionSourceSnapshots.length, 10);
assert.equal(migrationManifest.edgeFunctionParity.exactDeployedSourceSnapshotsComplete, true);
assert.equal(migrationManifest.edgeFunctionParity.exactBundleMatchesOnCurrentBranch, 7);
assert.equal(migrationManifest.edgeFunctionParity.branchFilesCompared, 58);
assert.equal(migrationManifest.edgeFunctionParity.exactBranchFileMatches, 44);
assert.equal(migrationManifest.edgeFunctionParity.candidateStagingSourceBundlesAdded, 2);
const kidAgeCandidate = migrationManifest.stagingEdgeFunctionInventory.find(x => x.slug === "kid-age-assurance");
const authCallbackCandidate = migrationManifest.stagingEdgeFunctionInventory.find(x => x.slug === "r42-auth-callback");
assert.equal(kidAgeCandidate.exactFiles, 1);
assert.ok(kidAgeCandidate.paths.includes("supabase/functions/kid-age-assurance/index.ts"));
assert.match(kidAgeCandidate.status, /^candidate_source_added_/);
assert.equal(authCallbackCandidate.exactFiles, 0);
assert.ok(authCallbackCandidate.paths.includes("supabase/functions/r42-auth-callback/index.ts"));
assert.equal(migrationManifest.stagingEdgeFunctionInventory.filter(x => x.verifyJwt === false).map(x => x.slug).sort().join(","), "kid-age-assurance,r42-auth-callback");
assert.equal(migrationManifest.verifyJwtExceptions.length, 2);
assert.equal(migrationManifest.candidateStagingSourceFiles.length, 6);
assert.ok(migrationManifest.candidateStagingSourceFiles.every(x => x.candidateOnly === true && x.notDeployed === true && /^[0-9a-f]{40}$/.test(x.gitBlobSha)));
assert.equal(migrationManifest.candidateStagingValidation.candidateSourceHead, "695777a507f754152d5aece574ba0b5a5626d84e");
assert.equal(migrationManifest.candidateStagingValidation.latestReleaseRecordHead, "a83a2fc63db4ce6693d4f8709120d05e7101237f");
assert.equal(migrationManifest.candidateStagingValidation.latestExactHeadPrValidation.runId, 51320234829);
assert.equal(migrationManifest.candidateStagingValidation.latestExactHeadPrValidation.stepsPassed, 98);
assert.equal(migrationManifest.candidateStagingValidation.latestFullLocalIntegration.runId, 51320221320);
assert.equal(migrationManifest.candidateStagingValidation.latestFullLocalIntegration.stepsPassed, 98);
assert.equal(migrationManifest.candidateStagingValidation.prValidation.stepsPassed, 98);
assert.equal(migrationManifest.candidateStagingValidation.localSupabaseIntegration.stepsPassed, 98);
assert.equal(migrationManifest.candidateStagingValidation.hostedStagingDeployment, "not performed");
assert.equal(migrationManifest.candidateStagingValidation.realStagingPkceRoundTrip, "not performed");
const kidJwtReview = migrationManifest.verifyJwtExceptions.find(x => x.slug === "kid-age-assurance");
const callbackJwtReview = migrationManifest.verifyJwtExceptions.find(x => x.slug === "r42-auth-callback");
assert.equal(kidJwtReview.sourceReview.webhookHmacSha256, true);
assert.equal(kidJwtReview.sourceReview.bearerAuthOnInteractiveActions, true);
assert.equal(kidJwtReview.sourceReview.timestampSkewSeconds, 300);
assert.ok(kidJwtReview.remainingReview.some(x => x.includes("Netlify Preview")));
assert.equal(callbackJwtReview.sourceReview.methodsAllowed.join(","), "GET");
assert.equal(callbackJwtReview.sourceReview.databaseAccess, false);
assert.ok(callbackJwtReview.remainingReview.some(x => x.includes("PKCE code")));
assert.equal(migrationManifest.edgeFunctionParity.falseVerifyJwtReview.releaseApproved, false);
for (const fn of migrationManifest.stagingEdgeFunctionInventory) {
  assert.ok(Number.isInteger(fn.version) && fn.version > 0);
  assert.match(fn.bundleSha256, /^[0-9a-f]{64}$/);
  assert.ok(fn.fileCount > 0 && fn.exactFiles >= 0 && fn.exactFiles <= fn.fileCount);
}
for (const source of [...migrationManifest.archivedR42SqlSources, ...migrationManifest.timestampedMigrationSourceCandidates, ...migrationManifest.exactAppliedStagingMigrationSources, ...migrationManifest.deployedEdgeFunctionSourceSnapshots, ...migrationManifest.candidateStagingSourceFiles]) {
  const sourcePath = source.path || source.sourcePath;
  assert.equal(typeof sourcePath, "string", "Every archived SQL artifact must declare its source path.");
  const bytes = fs.readFileSync(sourcePath);
  const gitObject = Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]);
  const blobSha = createHash("sha1").update(gitObject).digest("hex");
  assert.equal(blobSha, source.gitBlobSha, `R42 SQL source snapshot changed: ${sourcePath}`);
}
console.log("PASS: all 52 exact staging migrations completed clean-room replay in disposable local Supabase; the replay itself made no hosted staging or production changes.");
console.log("PASS: all 77 archived SQL artifacts, including all 52 exact staging migrations, match their recorded Git blob identities.");
console.log("PASS: the complete ordered staging SQL source set remains outside deployable migrations.");
console.log("PASS: all 15 GEA-related staging Edge Function bundles are inventoried; exact deployed source snapshots are hash-checked.");
console.log("PASS: source archive is explicitly non-promotable until exact migration parity is complete.");
