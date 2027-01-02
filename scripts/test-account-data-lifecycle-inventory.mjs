import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1,
  PROCESSOR_DISPOSITION_TARGETS,
  assessAccountDataLifecycleReadiness,
} from "../supabase/functions/_shared/account-data-lifecycle-inventory-v1.mjs";

const verifiedEvidence = (environment, result, scope = {}) => ({
  verified: true,
  independentlyVerified: true,
  environment,
  reference: "evidence://synthetic-independent-receipt",
  sha256: "a".repeat(64),
  verifiedAt: "2026-12-25T12:00:00.000Z",
  result,
  ...scope,
});

function fullyEvidencedInventory() {
  const inventory = structuredClone(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1);

  for (const category of inventory.closureCategories) {
    category.dispositionStatus = "verified";
    category.evidence = verifiedEvidence("production", "deleted", {
      categoryKey: category.categoryKey,
      disposition: "deleted",
    });
  }

  for (const adapter of inventory.closureDestinations) {
    adapter.productionReady = true;
    adapter.evidence = verifiedEvidence("production", "completed", {
      destination: adapter.destination,
      categoryKey: adapter.categoryKey,
    });
  }

  for (const target of inventory.processorDispositionTargets) {
    // An owner must bind this to the exact provider organisation/project.
    target.providerAccountRef = "provider-account-ref:owner-confirmed-project";
    target.productionReady = true;
    target.evidence = verifiedEvidence("production", "deleted", {
      providerKey: target.providerKey,
      providerName: target.providerName,
      endpointHost: target.endpointHost,
      providerAccountRef: target.providerAccountRef,
      providerRequestId: "case-2026-verified",
      dataCategory: target.dataCategory,
      disposition: "deleted",
    });
  }

  for (const action of inventory.postCompletionActions) {
    action.productionReady = true;
    action.evidence = verifiedEvidence("production", "deleted_and_absence_verified", {
      action: action.action,
    });
  }

  for (const source of inventory.accountSources) {
    if (!source.requiredForExport) continue;
    source.exportReadiness = "complete";
    source.exportEvidence = verifiedEvidence("acceptance", "source_scope_verified", {
      sourceId: source.sourceId,
    });
  }

  for (const component of inventory.recoveryComponents) {
    component.restoreProofStatus = "verified";
    component.restoreEvidence = verifiedEvidence("isolated_recovery", "restore_verified", {
      component: component.component,
    });
  }

  return inventory;
}

test("the checked-in lifecycle inventory fails closed for deletion, export and recovery", () => {
  assert.equal(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.schemaVersion, "1.11.0");
  const readiness = assessAccountDataLifecycleReadiness();
  assert.equal(readiness.deletion.ready, false);
  assert.equal(readiness.export.ready, false);
  assert.equal(readiness.recovery.ready, false);
  assert.ok(readiness.deletion.pendingCategories.length > 0);
  assert.ok(readiness.deletion.pendingAdapters.length > 0);
  assert.ok(readiness.deletion.pendingProcessors.length > 0);
  assert.ok(readiness.deletion.pendingFinalizers.length > 0);
  assert.equal(readiness.export.pendingSources.length, 8);
  for (const sourceId of [
    "auth_identity", "profile", "saved_resource_metadata", "ask_usage", "entitlements",
    "paypal_subscription_metadata", "institutional_access_request",
    "provider_directory_submission", "resource_contribution_submission",
  ]) {
    assert.ok(!readiness.export.pendingSources.includes(sourceId), sourceId);
  }
  assert.ok(readiness.recovery.pendingComponents.length > 0);
  assert.equal(PROCESSOR_DISPOSITION_TARGETS.length, 3);
  assert.equal(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.asOf, "2027-01-02");
});

test("production-absent age assurance is excluded from required account export coverage", () => {
  const source = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources.find(item => item.sourceId === "age_assurance_records");
  const evidence = source?.exportEvidence;
  assert.equal(source?.requiredForExport, false);
  assert.equal(source?.exportReadiness, "not_applicable_production_absent");
  assert.equal(evidence?.verified, true);
  assert.equal(evidence?.independentlyVerified, true);
  assert.equal(evidence?.environment, "production");
  assert.equal(evidence?.result, "not_applicable");
  assert.equal(evidence?.sourceId, "age_assurance_records");
  assert.match(evidence?.reference || "", /Production catalog readback/);
  assert.equal(
    createHash("sha256").update(JSON.stringify(evidence.proofDescriptor)).digest("hex"),
    evidence.sha256,
  );
  assert.ok(!assessAccountDataLifecycleReadiness().export.pendingSources.includes("age_assurance_records"));
});

test("unscoped browser caches and legacy archives are disclosed but excluded from account export", () => {
  const sources = new Map(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources.map(source => [source.sourceId, source]));
  for (const [sourceId, readiness] of [
    ["device_unscoped_resource_state", "excluded_unattributable_device_cache"],
    ["classic_legacy_archive", "excluded_unattributable_legacy_archive"],
  ]) {
    const source = sources.get(sourceId);
    assert.equal(source?.requiredForExport, false, sourceId);
    assert.equal(source?.exportReadiness, readiness, sourceId);
    assert.equal(source?.classification, "disclosed_exclusion", sourceId);
    assert.equal(source?.deletionCategory, "device_unscoped_resource_state", sourceId);
    assert.ok(!assessAccountDataLifecycleReadiness().export.pendingSources.includes(sourceId), sourceId);
  }
  assert.ok(assessAccountDataLifecycleReadiness().deletion.pendingCategories.includes("device_unscoped_resource_state"),
    "Excluding unscoped data from export must not waive the deletion/device-clearance gate.");
});

test("synthetic Auth identity export source has independent hosted Acceptance evidence", () => {
  const source = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources.find(item => item.sourceId === "auth_identity");
  const evidence = source?.exportEvidence;
  assert.equal(source?.exportReadiness, "complete");
  assert.equal(evidence?.verified, true);
  assert.equal(evidence?.independentlyVerified, true);
  assert.equal(evidence?.environment, "acceptance");
  assert.equal(evidence?.result, "source_scope_verified");
  assert.equal(evidence?.sourceId, "auth_identity");
  assert.equal(evidence?.reference, "https://github.com/HamUniversal/Einsteinminds/actions/runs/53296410194");
  assert.equal(evidence?.proofDescriptor?.acceptanceProjectRef, "vtxgzbpywzfsxuqrbcfn");
  assert.equal(evidence?.proofDescriptor?.integrationTestGitSha, "0f159005a6c2344842cc080aabb23600f73fa50c");
  assert.equal(evidence?.proofDescriptor?.verifiedAt, "2027-01-02T12:19:28.308Z");
  assert.equal(createHash("sha256").update(JSON.stringify(evidence.proofDescriptor)).digest("hex"), evidence.sha256);
});

test("production closure persistence is deployed without enabling deletion execution", () => {
  const foundation = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.productionClosureSchemaFoundation;
  assert.equal(foundation.status, "verified_deployed");
  assert.equal(foundation.migrationVersion, "20261227170950");
  assert.equal(foundation.privateTables, 14);
  assert.equal(foundation.privateTablesWithRls, 14);
  assert.equal(foundation.invokerRightsFunctions, 10);
  assert.equal(foundation.anonOrAuthenticatedTableGrants, 0);
  assert.equal(foundation.closureOperations, 0);
  assert.equal(foundation.unresolvedOutboxItems, 0);
  assert.equal(foundation.completionReceipts, 0);
  assert.equal(foundation.runtimeFlags.requestEndpointEnabled, false);
  assert.equal(foundation.runtimeFlags.outboxWorkerEnabled, false);
  assert.equal(foundation.runtimeFlags.providerAdaptersEnabled, false);
  assert.equal(foundation.runtimeFlags.authIdentityDeletionEnabled, false);
  const readiness = assessAccountDataLifecycleReadiness();
  assert.equal(readiness.deletion.ready, false, "Schema existence must not imply deletion readiness.");
  assert.ok(readiness.deletion.pendingAdapters.length > 0);
  assert.ok(readiness.deletion.pendingProcessors.length > 0);
});

test("two-owner acceptance evidence completes GEA tenant/evidence export mappings while production remains empty and capture-disabled", () => {
  const sources = new Map(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources.map(source => [source.sourceId, source]));
  for (const sourceId of ["tenant_relationships", "learning_evidence_and_consent"]) {
    const source = sources.get(sourceId);
    const evidence = source?.exportEvidence;
    assert.equal(source?.exportReadiness, "complete");
    assert.equal(evidence?.verified, true);
    assert.equal(evidence?.independentlyVerified, true);
    assert.equal(evidence?.environment, "acceptance");
    assert.equal(evidence?.result, "source_scope_verified");
    assert.equal(evidence?.sourceId, sourceId);
    assert.equal(evidence?.reference, "https://github.com/HamUniversal/Einsteinminds/actions/runs/52841516597");
    assert.equal(evidence?.proofDescriptor?.runId, 52841516597);
    assert.equal(evidence?.proofDescriptor?.jobId, 163576100121);
    assert.equal(evidence?.proofDescriptor?.checksPassed, 121);
    assert.equal(evidence?.proofDescriptor?.sourceId, sourceId);
    assert.equal(
      createHash("sha256").update(JSON.stringify(evidence.proofDescriptor)).digest("hex"),
      evidence.sha256,
      sourceId + " evidence descriptor must match its recorded SHA-256."
    );
  }
  const readiness = assessAccountDataLifecycleReadiness();
  assert.equal(readiness.export.ready, false);
  assert.ok(!readiness.export.pendingSources.includes("tenant_relationships"));
  assert.ok(!readiness.export.pendingSources.includes("learning_evidence_and_consent"));
  assert.equal(readiness.export.pendingSources.length, 8);
  assert.ok(readiness.export.pendingSources.includes("cloud_workspace"));
  assert.ok(!readiness.export.pendingSources.includes("device_unscoped_resource_state"));
  const tenantScope = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.closureCategories.find(x=>x.categoryKey==="tenant_relationships");
  const evidenceScope = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.closureCategories.find(x=>x.categoryKey==="learning_evidence_and_consent");
  assert.equal(tenantScope?.environmentScope, "production_schema_empty");
  assert.equal(evidenceScope?.environmentScope, "production_schema_empty_capture_disabled");
});

test("recovery inventory reflects current backup presence without claiming a restore", () => {
  const components = new Map(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.recoveryComponents.map(component => [component.component, component]));
  assert.match(components.get("supabase_database")?.currentCoverage || "", /2026-12-27/);
  assert.match(components.get("supabase_database")?.currentCoverage || "", /auth-storage-data\.sql/);
  assert.match(components.get("supabase_database")?.currentCoverage || "", /storage object bytes/);
  assert.match(components.get("supabase_auth_data")?.currentCoverage || "", /auth-storage-data\.sql/);
  assert.match(components.get("supabase_storage_object_bytes")?.currentCoverage || "", /zero buckets and zero objects/);
  assert.match(components.get("supabase_database")?.currentCoverage || "", /not been successfully unlocked/);
  assert.match(components.get("supabase_database")?.currentCoverage || "", /auth-storage-data\\.sql/);
  assert.match(components.get("supabase_database")?.currentCoverage || "", /Storage object bytes/);
  assert.match(components.get("supabase_auth_data")?.currentCoverage || "", /auth-storage-data\\.sql/);
  assert.match(components.get("supabase_storage_object_bytes")?.currentCoverage || "", /zero buckets and zero objects/);
  assert.equal(components.get("supabase_database")?.restoreProofStatus, "encrypted_backup_present_not_unlocked_or_restored");
  assert.match(components.get("hostinger_application_files")?.currentCoverage || "", /2027-01-02/);
  assert.match(components.get("hostinger_application_files")?.currentCoverage || "", /6b35c310/);
  assert.match(components.get("hostinger_databases")?.currentCoverage || "", /e86286a8/);
  assert.match(components.get("hostinger_application_files")?.currentCoverage || "", /6b35c310/);
  assert.match(components.get("hostinger_databases")?.currentCoverage || "", /2027-01-02/);
  assert.match(components.get("hostinger_databases")?.currentCoverage || "", /e86286a8/);
  assert.equal(components.get("full_platform_restore_rehearsal")?.restoreProofStatus, "not_performed");
  const readiness = assessAccountDataLifecycleReadiness();
  assert.equal(readiness.recovery.ready, false);
  assert.ok(readiness.recovery.pendingComponents.includes("supabase_database"));
  assert.ok(readiness.recovery.pendingComponents.includes("full_platform_restore_rehearsal"));
});

test("Acceptance AWS worker readback does not certify full platform recovery", () => {
  const components = new Map(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.recoveryComponents.map(component => [component.component, component]));
  const aws = components.get("aws_recovery_infrastructure");
  assert.equal(aws?.restoreProofStatus, "staging_object_readback_only");
  assert.match(aws?.currentCoverage || "", /Acceptance workflow #23/);
  assert.match(aws?.currentCoverage || "", /53300221140/);
  assert.match(aws?.currentCoverage || "", /COMPLIANCE Object Lock/);
  assert.equal(aws?.restoreEvidence, null);
  const readiness = assessAccountDataLifecycleReadiness();
  assert.equal(readiness.recovery.ready, false);
  assert.ok(readiness.recovery.pendingComponents.includes("aws_recovery_infrastructure"));
  assert.ok(readiness.recovery.pendingComponents.includes("full_platform_restore_rehearsal"));
});

test("owner-bound device storage remains required while unscoped device archives remain deletion gates only", () => {
  const sources = new Map(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources.map(source => [source.sourceId, source]));
  for (const sourceId of ["classic_local_workspace_state", "classic_session_chat_history"]) {
    assert.equal(sources.get(sourceId)?.requiredForExport, true, sourceId);
    assert.notEqual(sources.get(sourceId)?.exportReadiness, "complete", sourceId);
    assert.equal(sources.get(sourceId)?.deletionCategory, "device_unscoped_resource_state", sourceId);
  }
  for (const sourceId of ["classic_legacy_archive", "device_unscoped_resource_state"]) {
    assert.equal(sources.get(sourceId)?.requiredForExport, false, sourceId);
    assert.equal(sources.get(sourceId)?.classification, "disclosed_exclusion", sourceId);
    assert.equal(sources.get(sourceId)?.deletionCategory, "device_unscoped_resource_state", sourceId);
  }
  const readiness = assessAccountDataLifecycleReadiness();
  for (const sourceId of ["classic_local_workspace_state", "classic_session_chat_history"]) {
    assert.ok(readiness.export.pendingSources.includes(sourceId), sourceId);
    assert.ok(readiness.deletion.pendingCategories.includes("device_unscoped_resource_state"), sourceId);
  }
  assert.ok(!readiness.export.pendingSources.includes("classic_legacy_archive"));
  assert.ok(!readiness.export.pendingSources.includes("device_unscoped_resource_state"));
});

test("all three gates can pass only with independent, environment-bound and scope-bound evidence", () => {
  const readiness = assessAccountDataLifecycleReadiness(fullyEvidencedInventory());
  assert.deepEqual(readiness, {
    deletion: {
      ready: true,
      pendingCategories: [],
      pendingAdapters: [],
      pendingProcessors: [],
      pendingFinalizers: [],
    },
    export: { ready: true, pendingSources: [] },
    recovery: { ready: true, pendingComponents: [] },
  });
});

test("a receipt for one deletion category cannot certify a different category", () => {
  const inventory = fullyEvidencedInventory();
  const [first, second] = inventory.closureCategories;
  second.evidence = { ...first.evidence };
  const readiness = assessAccountDataLifecycleReadiness(inventory);
  assert.equal(readiness.deletion.ready, false);
  assert.ok(readiness.deletion.pendingCategories.includes(second.categoryKey));
});

test("an adapter receipt must bind both the adapter destination and its category", () => {
  const inventory = fullyEvidencedInventory();
  const adapter = inventory.closureDestinations[0];
  adapter.evidence = {
    ...adapter.evidence,
    destination: "different_adapter",
  };
  const readiness = assessAccountDataLifecycleReadiness(inventory);
  assert.equal(readiness.deletion.ready, false);
  assert.ok(readiness.deletion.pendingAdapters.includes(adapter.destination));
});

test("provider evidence must match exact provider, endpoint and owner-confirmed account", () => {
  for (const [field, value] of [
    ["endpointHost", "attacker.example"],
    ["providerAccountRef", "a-different-provider-project"],
    ["providerName", "Different provider"],
    ["dataCategory", "different data category"],
  ]) {
    const inventory = fullyEvidencedInventory();
    const target = inventory.processorDispositionTargets[0];
    target.evidence = { ...target.evidence, [field]: value };
    const readiness = assessAccountDataLifecycleReadiness(inventory);
    assert.equal(readiness.deletion.ready, false, field);
    assert.ok(readiness.deletion.pendingProcessors.includes(target.providerKey), field);
  }

  const inventoryWithoutAccountBinding = fullyEvidencedInventory();
  const target = inventoryWithoutAccountBinding.processorDispositionTargets[0];
  target.providerAccountRef = null;
  const readiness = assessAccountDataLifecycleReadiness(inventoryWithoutAccountBinding);
  assert.equal(readiness.deletion.ready, false);
  assert.ok(readiness.deletion.pendingProcessors.includes(target.providerKey));
});

test("retained provider data requires a documented basis and exact expiry", () => {
  const invalidCases = [
    { retentionExpiryAt: "2027-01-30T00:00:00.000Z" },
    { retentionBasisCode: "legal_retention" },
  ];
  for (const missingField of invalidCases) {
    const inventory = fullyEvidencedInventory();
    const target = inventory.processorDispositionTargets[0];
    target.evidence = {
      ...target.evidence,
      result: "retained",
      disposition: "retained",
      ...missingField,
    };
    const readiness = assessAccountDataLifecycleReadiness(inventory);
    assert.equal(readiness.deletion.ready, false);
    assert.ok(readiness.deletion.pendingProcessors.includes(target.providerKey));
  }

  const inventory = fullyEvidencedInventory();
  const target = inventory.processorDispositionTargets[0];
  target.evidence = {
    ...target.evidence,
    result: "retained",
    disposition: "retained",
    retentionExpiryAt: "2027-01-30T00:00:00.000Z",
    retentionBasisCode: "legal_retention",
  };
  const readiness = assessAccountDataLifecycleReadiness(inventory);
  assert.equal(readiness.deletion.ready, true);
});

test("retained account deletion categories require an explicit retention basis and expiry", () => {
  const invalidExpiry = fullyEvidencedInventory();
  const first = invalidExpiry.closureCategories[0];
  first.evidence = {
    ...first.evidence,
    result: "retained",
    disposition: "retained",
  };
  const rejectedExpiry = assessAccountDataLifecycleReadiness(invalidExpiry);
  assert.equal(rejectedExpiry.deletion.ready, false);
  assert.ok(rejectedExpiry.deletion.pendingCategories.includes(first.categoryKey));

  const invalidBasis = fullyEvidencedInventory();
  const second = invalidBasis.closureCategories[1];
  second.evidence = {
    ...second.evidence,
    result: "retained",
    disposition: "retained",
    retentionExpiryAt: "2027-01-30T00:00:00.000Z",
  };
  const rejectedBasis = assessAccountDataLifecycleReadiness(invalidBasis);
  assert.equal(rejectedBasis.deletion.ready, false);
  assert.ok(rejectedBasis.deletion.pendingCategories.includes(second.categoryKey));

  const validRetained = fullyEvidencedInventory();
  const third = validRetained.closureCategories[2];
  third.evidence = {
    ...third.evidence,
    result: "retained",
    disposition: "retained",
    retentionExpiryAt: "2027-01-30T00:00:00.000Z",
    retentionBasisCode: "legal_retention",
  };
  assert.equal(assessAccountDataLifecycleReadiness(validRetained).deletion.ready, true);
});

test("source, finalizer and recovery receipts cannot be reused across unrelated scopes", () => {
  const inventory = fullyEvidencedInventory();

  inventory.accountSources[0].exportEvidence = {
    ...inventory.accountSources[1].exportEvidence,
  };
  inventory.postCompletionActions[0].evidence = {
    ...inventory.postCompletionActions[0].evidence,
    action: "different_finalizer",
  };
  inventory.recoveryComponents[0].restoreEvidence = {
    ...inventory.recoveryComponents[1].restoreEvidence,
  };

  const readiness = assessAccountDataLifecycleReadiness(inventory);
  assert.equal(readiness.export.ready, false);
  assert.ok(readiness.export.pendingSources.includes(inventory.accountSources[0].sourceId));
  assert.equal(readiness.deletion.ready, false);
  assert.ok(readiness.deletion.pendingFinalizers.includes(inventory.postCompletionActions[0].action));
  assert.equal(readiness.recovery.ready, false);
  assert.ok(readiness.recovery.pendingComponents.includes(inventory.recoveryComponents[0].component));
});

test("future-dated verification timestamps cannot close lifecycle gates", () => {
  const inventory = fullyEvidencedInventory();
  const category = inventory.closureCategories[0];
  category.evidence = {
    ...category.evidence,
    verifiedAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };

  const readiness = assessAccountDataLifecycleReadiness(inventory);
  assert.equal(readiness.deletion.ready, false);
  assert.ok(readiness.deletion.pendingCategories.includes(category.categoryKey));
});

test("an inventory status flag cannot replace its independently verifiable receipt", () => {
  const inventory = fullyEvidencedInventory();
  const category = inventory.closureCategories[0];
  category.dispositionStatus = "verified";
  category.evidence = {
    ...category.evidence,
    verified: false,
  };

  const readiness = assessAccountDataLifecycleReadiness(inventory);
  assert.equal(readiness.deletion.ready, false);
  assert.ok(readiness.deletion.pendingCategories.includes(category.categoryKey));
});
