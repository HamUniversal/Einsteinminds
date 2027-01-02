import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import {
  ACCOUNT_CLOSURE_DESTINATIONS,
  ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,
  ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1,
  ACCOUNT_EXPORT_SOURCE_IDS as INVENTORY_SOURCE_IDS,
  assessAccountDataLifecycleReadiness,
} from "../supabase/functions/_shared/account-data-lifecycle-inventory-v1.mjs";
import { ACCOUNT_EXPORT_SOURCE_IDS, buildAccountExportArchive, verifyAccountExportArchive } from "../supabase/functions/_shared/account-export-core.mjs";
import { ACCOUNT_EXPORT_POSTGRES_READ_SPECS } from "../supabase/functions/_shared/account-export-postgres-source-map.mjs";

const minimalArchive = await buildAccountExportArchive({
  authContext: { verified: true, subject: "10000000-0000-4000-8000-000000000001" },
  request: { exportRequestId: "synthetic-lifecycle-gate", generatedAt: "2026-12-25T00:00:00.000Z" },
  sourceResults: {
    auth_identity: {
      state: "loaded",
      records: [{ subject: "10000000-0000-4000-8000-000000000001", email: "learner@example.invalid", linkedProviders: ["email"] }],
    },
  },
});
assert.equal(minimalArchive.manifest.schemaVersion,"1.2.0");
assert.equal(minimalArchive.manifest.status,"incomplete");
assert.ok(minimalArchive.manifest.lifecycleExportCoverage.some(x=>x.sourceId==="runtime_logs"&&x.status!=="completed"));
assert.equal(await verifyAccountExportArchive(minimalArchive),true);
const forgedCompleteArchive={...minimalArchive,manifest:{...minimalArchive.manifest,status:"complete"}};
assert.equal(await verifyAccountExportArchive(forgedCompleteArchive),false,
  "The verifier must reject a complete label while any required lifecycle source is incomplete.");

const inv=ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1;
assert.equal(ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,"1.12.0");
assert.equal(inv.asOf,"2027-01-03");
assert.equal(inv.productionClosureSchemaFoundation.status,"verified_deployed");
assert.equal(inv.productionClosureSchemaFoundation.migrationVersion,"20261227170950");
assert.equal(inv.productionClosureSchemaFoundation.privateTables,14);
assert.equal(inv.productionClosureSchemaFoundation.privateTablesWithRls,14);
assert.equal(inv.productionClosureSchemaFoundation.invokerRightsFunctions,10);
assert.equal(inv.productionClosureSchemaFoundation.anonOrAuthenticatedTableGrants,0);
assert.equal(inv.productionClosureSchemaFoundation.closureOperations,0);
assert.equal(inv.productionClosureSchemaFoundation.unresolvedOutboxItems,0);
assert.equal(inv.productionClosureSchemaFoundation.completionReceipts,0);
assert.equal(inv.productionClosureSchemaFoundation.runtimeFlags.outboxWorkerEnabled,false);
assert.equal(inv.productionClosureSchemaFoundation.runtimeFlags.providerAdaptersEnabled,false);

assert.equal(inv.accountSources.length,26);
assert.equal(inv.closureCategories.length,22);
assert.deepEqual(inv.processorDispositionTargets.map(x=>x.providerKey),["groq","cloudflare_workers_ai","openai_realtime"]);
assert.ok(inv.processorDispositionTargets.every(x=>x.productionReady===false&&x.evidence===null));
assert.deepEqual(ACCOUNT_EXPORT_SOURCE_IDS,INVENTORY_SOURCE_IDS);
const ids=inv.accountSources.map(x=>x.sourceId);
assert.equal(new Set(ids).size,26);
for(const s of inv.accountSources){
  assert.ok(inv.closureCategories.some(c=>c.categoryKey===s.deletionCategory),s.sourceId+" has no deletion category mapping");
  assert.ok(inv.recoveryComponents.some(c=>c.component===s.recoveryComponent),s.sourceId+" has no recovery mapping");
}
const keys=inv.closureCategories.map(x=>x.categoryKey);
assert.equal(new Set(keys).size,22);
assert.deepEqual(keys,[
"age_assurance_records","ask_usage","auth_identity","cloud_workspace","device_unscoped_resource_state",
"entitlements","external_ai_processors","institutional_access_request","learning_evidence_and_consent",
"managed_auth_security_artifacts","ordinary_device_preferences","outbound_events","parent_managed_device_state",
"paypal_subscription_metadata","paypal_webhook_ledger","profile","provider_directory_submission",
"resource_contribution_submission","runtime_logs","shared_catalogue","storage_and_backups","tenant_relationships"
]);
assert.ok(inv.closureCategories.every(x=>x.required&&x.dispositionStatus==="not_verified"));
for(const spec of ACCOUNT_EXPORT_POSTGRES_READ_SPECS) assert.ok(ids.includes(spec.sourceId),"Uninventoried export read: "+spec.sourceId);
const worker=fs.readFileSync("supabase/functions/account-closure-outbox-worker-staging/_shared/account-closure-outbox-worker.mjs","utf8");
assert.ok(worker.includes('const STAGING_PROJECT_REF = "vtxgzbpywzfsxuqrbcfn";'));
assert.ok(worker.includes('endsWith("@example.invalid")'));
assert.ok(worker.includes("ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION"));
assert.ok(worker.includes("adapterReadiness: ACCOUNT_CLOSURE_DESTINATIONS.map"));
assert.ok(worker.includes("processorDispositionTargets: PROCESSOR_DISPOSITION_TARGETS.map"));
for(const provider of ["groq","cloudflare_workers_ai","openai_realtime"]) assert.ok(worker.includes("providerKey: target.providerKey"));
for(const a of ACCOUNT_CLOSURE_DESTINATIONS){
  assert.equal(a.productionReady,false);
  assert.ok(worker.includes(a.destination));
  if(a.destination!=="paypal_subscription_cancel") assert.ok(worker.includes(a.blockedCode));
}
assert.ok(worker.includes('task.destination === "auth_identity_delete"'));
const backup=fs.readFileSync("scripts/backup-supabase-free-tier.sh","utf8");
const backupTest=fs.readFileSync("scripts/test-backup-helper.sh","utf8");
assert.ok(backup.includes("account-data-lifecycle-inventory-v1.mjs"));
assert.ok(backup.includes("Storage object bytes are downloaded separately using the Storage API."));
assert.ok(backup.includes("Enter the production Supabase service-role secret key (input hidden):"));
assert.ok(backup.includes("A Supabase service-role secret key is required for Storage object backup."));
assert.ok(backup.includes("export SUPABASE_SERVICE_ROLE_KEY"));
assert.ok(backup.includes("hdiutil create -quiet -srcfolder"));
assert.ok(backup.includes("-format UDZO -encryption AES-256 -stdinpass"));
assert.ok(backup.includes("hdiutil verify -quiet"));
assert.ok(backup.includes("shasum -a 256 -c SHA256SUMS"));
assert.ok(backup.includes("Encrypted AES-256 Supabase recovery image created"));
assert.ok(backup.includes("This is NOT a complete platform backup"));
assert.ok(backupTest.includes("account-data-lifecycle-inventory-v1.mjs"));
const backupEvidence=JSON.parse(fs.readFileSync("supabase/releases/backup-evidence-2026-12-25.json","utf8"));
assert.equal(backupEvidence.hostingBackup.status,"completed");
assert.equal(backupEvidence.hostingBackup.snapshots.find(x=>x.type==="files").snapshotId,"80f3524a");
assert.equal(backupEvidence.hostingBackup.snapshots.filter(x=>x.type==="database").length,2);
assert.equal(backupEvidence.hostingBackup.mostRecentRestoreHistoryCount,0);
assert.equal(backupEvidence.hostingBackup.restorePerformed,false);
assert.equal(backupEvidence.dns.snapshotCount,6);
assert.equal(backupEvidence.hostingSettings.ssl.status,"active");
assert.equal(backupEvidence.disposition,"snapshot_inventory_verified_restore_not_rehearsed");
const deployedArchive=JSON.parse(fs.readFileSync("supabase/releases/production-edge-functions-2026-12-25/source-bundle.json","utf8"));
assert.equal(deployedArchive.projectRef,"fxxjainrhtdezyzbqynn");
assert.equal(deployedArchive.functionCount,12);
assert.equal(deployedArchive.distinctBundleCount,11);
assert.equal(deployedArchive.restoreStatus,"source_archived_restore_not_rehearsed");
const currentFunctionArchive=JSON.parse(fs.readFileSync("supabase/releases/production-edge-functions-2027-01-03/manifest.json","utf8"));
assert.equal(currentFunctionArchive.activeFunctionCount,18);
assert.equal(currentFunctionArchive.sourceFiles.length,3);
assert.equal(currentFunctionArchive.platformBaselineFile,"production-baseline.json");
const productionBaseline=JSON.parse(fs.readFileSync("supabase/releases/production-edge-functions-2027-01-03/production-baseline.json","utf8"));
assert.equal(productionBaseline.migrations.count,45);
assert.equal(productionBaseline.extensions.count,78);
assert.ok(productionBaseline.publishableKeyMetadata.keys.every(x=>!Object.hasOwn(x,"api_key")));
assert.equal(productionBaseline.hostinger.restoreHistoryCount,0);


assert.equal(deployedArchive.functions.find(x=>x.slug==="agent").bundleSha256,deployedArchive.functions.find(x=>x.slug==="agent-tutor-preview").bundleSha256);
for(const fn of deployedArchive.functions){
  assert.match(fn.bundleSha256,/^[a-f0-9]{64}$/);
  assert.ok(deployedArchive.bundles[fn.bundleSha256],"Missing deployed bundle "+fn.bundleSha256);
  for(const name of fn.files) assert.equal(typeof deployedArchive.bundles[fn.bundleSha256][name],"string","Missing archived source "+fn.slug+"/"+name);
}
const recoveryByComponent = new Map(inv.recoveryComponents.map(item => [item.component,item]));
assert.equal(recoveryByComponent.get("supabase_edge_function_source").restoreProofStatus,"current_source_archived_restore_not_rehearsed");

assert.match(recoveryByComponent.get("supabase_database").currentCoverage,/2026-12-27/);
assert.match(recoveryByComponent.get("supabase_database").currentCoverage,/auth-storage-data\.sql/);
assert.match(recoveryByComponent.get("supabase_database").currentCoverage,/storage object bytes/i);
assert.match(recoveryByComponent.get("supabase_auth_data").currentCoverage,/auth-storage-data\.sql/);
assert.match(recoveryByComponent.get("supabase_storage_object_bytes").currentCoverage,/zero buckets and zero objects/);
assert.equal(recoveryByComponent.get("supabase_database").restoreProofStatus,"encrypted_backup_present_not_unlocked_or_restored");
assert.match(recoveryByComponent.get("hostinger_application_files").currentCoverage,/2027-01-02/);
assert.match(recoveryByComponent.get("hostinger_application_files").currentCoverage,/6b35c310/);
assert.match(recoveryByComponent.get("hostinger_databases").currentCoverage,/2027-01-02/);
assert.match(recoveryByComponent.get("hostinger_databases").currentCoverage,/e86286a8/);
assert.equal(recoveryByComponent.get("full_platform_restore_rehearsal").restoreProofStatus,"not_performed");
const awsRecovery = recoveryByComponent.get("aws_recovery_infrastructure");
assert.equal(awsRecovery.restoreProofStatus,"staging_object_readback_only");
assert.match(awsRecovery.currentCoverage,/Acceptance workflow #23/);
assert.match(awsRecovery.currentCoverage,/53300221140/);
assert.equal(awsRecovery.restoreEvidence,null);
const readiness=assessAccountDataLifecycleReadiness(inv);
assert.equal(readiness.deletion.ready,false);
for(const code of ["processor_disposition","log_disposition","backup_inventory","tombstone_publish"]) assert.ok(readiness.deletion.pendingAdapters.includes(code));
assert.deepEqual(readiness.deletion.pendingProcessors,["groq","cloudflare_workers_ai","openai_realtime"]);
assert.equal(readiness.export.ready,false);
assert.ok(readiness.export.pendingSources.includes("cloud_workspace"));
assert.ok(!readiness.export.pendingSources.includes("classic_legacy_archive"));
assert.ok(!readiness.export.pendingSources.includes("tenant_relationships"));
assert.ok(!readiness.export.pendingSources.includes("learning_evidence_and_consent"));
assert.equal(readiness.export.pendingSources.length, 8);
for(const sourceId of ["profile","saved_resource_metadata","ask_usage","entitlements","paypal_subscription_metadata","institutional_access_request","provider_directory_submission","resource_contribution_submission"]) {
  assert.ok(!readiness.export.pendingSources.includes(sourceId),sourceId+" should have accepted Acceptance source-scope evidence.");
}

assert.ok(!readiness.export.pendingSources.includes("device_unscoped_resource_state"));
assert.equal(readiness.recovery.ready,false);
assert.ok(readiness.recovery.pendingComponents.includes("supabase_storage_object_bytes"));
assert.ok(readiness.recovery.pendingComponents.includes("full_platform_restore_rehearsal"));
assert.ok(readiness.recovery.pendingComponents.includes("aws_recovery_infrastructure"));

assert.ok(!readiness.export.pendingSources.includes("auth_identity"));
const authIdentitySource = inv.accountSources.find(item=>item.sourceId==="auth_identity");
const authIdentityEvidence = authIdentitySource?.exportEvidence;
assert.equal(authIdentitySource?.exportReadiness,"complete");
assert.equal(authIdentityEvidence?.verified,true);
assert.equal(authIdentityEvidence?.independentlyVerified,true);
assert.equal(authIdentityEvidence?.environment,"acceptance");
assert.equal(authIdentityEvidence?.result,"source_scope_verified");
assert.equal(authIdentityEvidence?.sourceId,"auth_identity");
assert.equal(authIdentityEvidence?.reference,"https://github.com/HamUniversal/Einsteinminds/actions/runs/53296410194");
assert.equal(authIdentityEvidence?.proofDescriptor?.acceptanceProjectRef,"vtxgzbpywzfsxuqrbcfn");
assert.equal(authIdentityEvidence?.proofDescriptor?.integrationTestGitSha,"0f159005a6c2344842cc080aabb23600f73fa50c");
assert.equal(authIdentityEvidence?.proofDescriptor?.verifiedAt,"2027-01-02T12:19:28.308Z");
assert.equal(createHash("sha256").update(JSON.stringify(authIdentityEvidence.proofDescriptor)).digest("hex"),authIdentityEvidence.sha256);

const acceptanceServerSourceIds = ["profile","saved_resource_metadata","ask_usage","entitlements","paypal_subscription_metadata","institutional_access_request","provider_directory_submission","resource_contribution_submission"];
for (const sourceId of acceptanceServerSourceIds) {
  const source = inv.accountSources.find(item=>item.sourceId===sourceId);
  const evidence = source?.exportEvidence;
  assert.equal(source?.exportReadiness,"complete",sourceId);
  assert.equal(evidence?.verified,true,sourceId);
  assert.equal(evidence?.independentlyVerified,true,sourceId);
  assert.equal(evidence?.environment,"acceptance",sourceId);
  assert.equal(evidence?.result,"source_scope_verified",sourceId);
  assert.equal(evidence?.sourceId,sourceId);
  assert.equal(evidence?.reference,"https://github.com/HamUniversal/Einsteinminds/blob/engineering/gea-export-server-sources-acceptance-20270102/scripts/test-gea-export-server-source-ownership.sql");
  assert.equal(evidence?.proofDescriptor?.acceptanceProjectRef,"vtxgzbpywzfsxuqrbcfn");
  assert.equal(evidence?.proofDescriptor?.integrationTestGitSha,"97f1245edfba74226922d946c08bd5b1161188c4");
  assert.equal(evidence?.proofDescriptor?.verifiedAt,"2027-01-02T11:59:40.454Z");
  assert.equal(createHash("sha256").update(JSON.stringify(evidence.proofDescriptor)).digest("hex"),evidence.sha256,
    sourceId+" Acceptance proof descriptor SHA-256 mismatch.");
}

const fixture=JSON.parse(JSON.stringify(inv));
const proof=(environment,reference,result)=>({verified:true,independentlyVerified:true,environment,reference,sha256:"a".repeat(64),verifiedAt:"2026-12-25T00:00:00.000Z",result});
fixture.closureCategories.forEach(x=>{
  x.dispositionStatus="verified";
  x.evidence=proof("production","provider-receipt:"+x.categoryKey,"deleted");
  x.evidence.categoryKey=x.categoryKey;
  x.evidence.disposition="deleted";
});
fixture.closureDestinations.forEach(x=>{
  x.productionReady=true;
  x.evidence=proof("production","adapter-receipt:"+x.destination,"completed");
  x.evidence.destination=x.destination;
  x.evidence.categoryKey=x.categoryKey;
});
fixture.processorDispositionTargets.forEach(x=>{
  x.productionReady=true;
  x.providerAccountRef="synthetic-provider-project:"+x.providerKey;
  x.evidence={
    ...proof("production","processor-receipt:"+x.providerKey,"non_retention_verified"),
    providerKey:x.providerKey,
    providerName:x.providerName,
    endpointHost:x.endpointHost,
    providerAccountRef:x.providerAccountRef,
    dataCategory:x.dataCategory,
    providerRequestId:"synthetic-provider-request:"+x.providerKey,
    disposition:"non_retention_verified"
  };
});
fixture.postCompletionActions.forEach(x=>{
  x.productionReady=true;
  x.evidence=proof("production","auth-delete-receipt:"+x.action,"deleted_and_absence_verified");
  x.evidence.action=x.action;
});
fixture.accountSources.filter(x=>x.requiredForExport).forEach(x=>{
  x.exportReadiness="complete";
  x.exportEvidence=proof("acceptance","export-test:"+x.sourceId,"source_scope_verified");
  x.exportEvidence.sourceId=x.sourceId;
});
fixture.recoveryComponents.forEach(x=>{
  x.restoreProofStatus="verified";
  x.restoreEvidence=proof("isolated_recovery","restore-test:"+x.component,"restore_verified");
  x.restoreEvidence.component=x.component;
});
const positive=assessAccountDataLifecycleReadiness(fixture);
assert.equal(positive.deletion.ready,true);
const swappedProviderReceipt=JSON.parse(JSON.stringify(fixture));
swappedProviderReceipt.processorDispositionTargets[0].evidence.providerKey="cloudflare_workers_ai";
const rejectedProviderReceipt=assessAccountDataLifecycleReadiness(swappedProviderReceipt);
assert.equal(rejectedProviderReceipt.deletion.ready,false,"A provider receipt must identify the exact provider target.");
const providerWithoutRequestId=JSON.parse(JSON.stringify(fixture));
providerWithoutRequestId.processorDispositionTargets[0].evidence.providerRequestId="";
assert.equal(assessAccountDataLifecycleReadiness(providerWithoutRequestId).deletion.ready,false,
  "A provider receipt without a request ID must not close the deletion gate.");
const retainedWithoutExpiry=JSON.parse(JSON.stringify(fixture));
retainedWithoutExpiry.processorDispositionTargets[0].evidence.result="retained";
retainedWithoutExpiry.processorDispositionTargets[0].evidence.disposition="retained";
retainedWithoutExpiry.processorDispositionTargets[0].evidence.retentionExpiryAt=null;
retainedWithoutExpiry.processorDispositionTargets[0].evidence.retentionBasisCode="legal_retention";
assert.equal(assessAccountDataLifecycleReadiness(retainedWithoutExpiry).deletion.ready,false,
  "A retained processor record must carry its retention expiry.");
assert.equal(positive.export.ready,true);
assert.equal(positive.recovery.ready,true);
const flagsWithoutEvidence=JSON.parse(JSON.stringify(fixture));
flagsWithoutEvidence.closureCategories.forEach(x=>x.evidence=null);
flagsWithoutEvidence.closureDestinations.forEach(x=>x.evidence=null);
flagsWithoutEvidence.processorDispositionTargets.forEach(x=>x.evidence=null);
flagsWithoutEvidence.postCompletionActions.forEach(x=>x.evidence=null);
flagsWithoutEvidence.accountSources.filter(x=>x.requiredForExport).forEach(x=>x.exportEvidence=null);
flagsWithoutEvidence.recoveryComponents.forEach(x=>x.restoreEvidence=null);
const rejectedFlags=assessAccountDataLifecycleReadiness(flagsWithoutEvidence);
assert.equal(rejectedFlags.deletion.ready,false,"Deletion flags without independently verified receipts must not pass.");
assert.equal(rejectedFlags.export.ready,false,"Export flags without Acceptance evidence must not pass.");
assert.equal(rejectedFlags.recovery.ready,false,"Recovery flags without isolated restore proofs must not pass.");
const sqlFixture=fs.readFileSync("scripts/test-r42-classic-saved-resource-snapshot.sql","utf8");
assert.ok(sqlFixture.includes("BEGIN;")&&sqlFixture.includes("ROLLBACK;"));
assert.ok(sqlFixture.includes("state.user")||sqlFixture.includes("'user', jsonb_build_object"));
assert.ok(sqlFixture.includes("'saved', jsonb_build_array(resource_a_classic::text, resource_a_main::text)"));
assert.ok(sqlFixture.includes("Owner A export leaked")&&sqlFixture.includes("Owner B export leaked"));
const core=fs.readFileSync("supabase/functions/_shared/account-export-core.mjs","utf8");
assert.ok(core.includes('from "./account-data-lifecycle-inventory-v1.mjs"'));
assert.ok(core.includes("lifecycleInventoryVersion: ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION"));
assert.ok(core.includes("manifest.lifecycleInventoryVersion !== ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION"));
assert.ok(core.includes("const lifecycleExportCoverage = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources"));
assert.ok(core.includes("&& lifecycleExportComplete &&"));
assert.ok(core.includes("source.readiness === \"complete\" && source.status === \"completed\""));
assert.ok(core.includes("item?.readiness !== \"complete\" || item?.status !== \"completed\""));
assert.ok(core.includes("manifest.lifecycleExportCoverage.some(item => item?.readiness !== \"complete\" || item?.status !== \"completed\")"));
assert.ok(fs.readFileSync("scripts/validate-release.mjs","utf8").includes("scripts/test-r42-data-lifecycle-inventory.mjs"));
console.log("PASS: 26 export sources map to 22 deletion categories and declared recovery components.");
console.log("PASS: deletion remains closed on four real adapters; PayPal/Auth remain synthetic staging-only.");
console.log("PASS: incomplete workspace/device/external data prevents complete export.");
console.log("PASS: missing Storage bytes/platform coverage/full restore keeps recovery blocked.");
console.log("PASS: one readiness evaluator enforces all three gates; positive fixture verifies gate semantics.");
