import assert from "node:assert/strict";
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
  assert.equal(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.schemaVersion, "1.2.0");
  const readiness = assessAccountDataLifecycleReadiness();
  assert.equal(readiness.deletion.ready, false);
  assert.equal(readiness.export.ready, false);
  assert.equal(readiness.recovery.ready, false);
  assert.ok(readiness.deletion.pendingCategories.length > 0);
  assert.ok(readiness.deletion.pendingAdapters.length > 0);
  assert.ok(readiness.deletion.pendingProcessors.length > 0);
  assert.ok(readiness.deletion.pendingFinalizers.length > 0);
  assert.ok(readiness.export.pendingSources.length > 0);
  assert.ok(readiness.recovery.pendingComponents.length > 0);
  assert.equal(PROCESSOR_DISPOSITION_TARGETS.length, 3);
});

test("Classic device-only storage sources are explicit required export and deletion gates", () => {
  const sources = new Map(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.accountSources.map(source => [source.sourceId, source]));
  for (const sourceId of ["classic_local_workspace_state", "classic_session_chat_history", "classic_legacy_archive"]) {
    assert.equal(sources.get(sourceId)?.requiredForExport, true, sourceId);
    assert.notEqual(sources.get(sourceId)?.exportReadiness, "complete", sourceId);
    assert.ok(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.closureCategories.some(category => category.categoryKey === sourceId), sourceId);
    assert.ok(ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1.closureDestinations.some(adapter => adapter.categoryKey === sourceId), sourceId);
  }
  const readiness = assessAccountDataLifecycleReadiness();
  for (const sourceId of ["classic_local_workspace_state", "classic_session_chat_history", "classic_legacy_archive"]) {
    assert.ok(readiness.export.pendingSources.includes(sourceId), sourceId);
    assert.ok(readiness.deletion.pendingCategories.includes(sourceId), sourceId);
  }
  assert.ok(readiness.deletion.pendingAdapters.includes("classic_local_workspace_disposition"));
  assert.ok(readiness.deletion.pendingAdapters.includes("classic_session_history_disposition"));
  assert.ok(readiness.deletion.pendingAdapters.includes("classic_legacy_archive_disposition"));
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
    verifiedAt: "2027-01-01T00:00:00.000Z",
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
