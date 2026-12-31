import assert from "node:assert/strict";
import {
  ACCOUNT_CLOSURE_CATEGORY_KEYS_V2,
  createTombstoneEnvelopeV2,
  verifyTombstoneEnvelopeV2,
} from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

const ref = (prefix, n) => prefix + "_" + String(n).padStart(12, "0");
const createdAt = "2026-12-19T00:00:00.000Z";
const retentionUntil = "2027-03-01T00:00:00.000Z";

const completeCategories = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map((category, index) => ({
  category,
  status: category === "shared_catalogue" ? "not_applicable" : "completed",
  evidenceRef: ref("evd", index + 1),
  retentionBasisCode: null,
  retentionUntil: null,
}));

const retainedCategories = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map((category, index) => ({
  category,
  status: category === "shared_catalogue"
    ? "not_applicable"
    : category === "external_ai_processors"
      ? "retained"
      : "completed",
  evidenceRef: ref("evd", index + 1),
  retentionBasisCode: category === "external_ai_processors" ? "owner_approved_policy" : null,
  retentionUntil: category === "external_ai_processors" ? "2027-12-19T00:00:00.000Z" : null,
}));

const common = {
  tombstoneRef: ref("tmb", 1),
  closureRef: ref("clo", 1),
  subjectRef: ref("sub", 1),
  closureEpoch: 3,
  policyVersion: "1.1.0",
  createdAt,
  retention: {
    verified: true,
    retentionUntil,
    bufferDays: 30,
    inventoryEvidenceRef: ref("evd", 99),
    backupSnapshotRefs: [ref("snap", 99)],
  },
};

const completed = await createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: completeCategories,
});
assert.equal(completed.schemaVersion, 2);
assert.equal(completed.categoryDispositions.length, 22);
assert.equal(await verifyTombstoneEnvelopeV2(completed), true);

const retained = await createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: retainedCategories,
});
assert.equal(await verifyTombstoneEnvelopeV2(retained), true);
assert.equal(
  retained.categoryDispositions.find(item => item.category === "external_ai_processors").retentionBasisCode,
  "owner_approved_policy",
);

const tampered = {
  ...retained,
  categoryDispositions: retained.categoryDispositions.map(item =>
    item.category === "profile" ? { ...item, status: "not_applicable" } : item
  ),
};
assert.equal(await verifyTombstoneEnvelopeV2(tampered), false);

assert.equal(await verifyTombstoneEnvelopeV2({ ...retained, email: "raw@example.invalid" }), false);
assert.equal(await verifyTombstoneEnvelopeV2({ ...retained, categoryDispositions: retained.categoryDispositions.slice(1) }), false);
assert.equal(await verifyTombstoneEnvelopeV2({ ...retained, backupSnapshotRefs: [ref("snap", 99), ref("snap", 99)] }), false);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: completeCategories.slice(1),
}), /all_22_category_dispositions_are_required/);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: completeCategories.map((item, index) =>
    index === 0 ? { ...item, status: "pending" } : item
  ),
}), /terminal_disposition/);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: retainedCategories.map(item =>
    item.category === "external_ai_processors"
      ? { ...item, retentionBasisCode: "unapproved_basis" }
      : item
  ),
}), /approved_retention_basis/);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed",
  allDataErasedClaimAllowed: true,
  categoryDispositions: completeCategories,
}), /tombstone_sidecar_requires_completed_with_retention/);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: true,
  categoryDispositions: completeCategories,
}), /tombstone_sidecar_cannot_claim_all_data_erased/);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  retention: { ...common.retention, bufferDays: 29 },
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: completeCategories,
}), /independent_tombstone_retention_not_verified/);

await assert.rejects(() => createTombstoneEnvelopeV2({
  ...common,
  rawAuthUserId: "00000000-0000-4000-8000-000000000000",
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: completeCategories,
}), /unexpected_field/);

console.log("PASS: v2 tombstone manifest has all 22 category dispositions, approved retention metadata, opaque-only fields, and tamper-detected hashes.");
