import assert from "node:assert/strict";
import { createTombstoneEnvelopeV2, ACCOUNT_CLOSURE_CATEGORY_KEYS_V2 } from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";
import { replayTombstoneV2 } from "../supabase/functions/_shared/account-tombstone-replay-v2.mjs";

const ref = (prefix, n) => prefix + "_" + String(n).padStart(12, "0");
const manifestSha = "a".repeat(64);
const createdAt = "2026-12-19T00:00:00.000Z";
const categories = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map((category, i) => ({
  category,
  status: category === "shared_catalogue" ? "not_applicable" : "completed",
  evidenceRef: ref("evd", i + 1),
  retentionBasisCode: null,
  retentionUntil: null,
}));
const envelope = await createTombstoneEnvelopeV2({
  tombstoneRef: ref("tmb", 1),
  closureRef: ref("clo", 1),
  subjectRef: ref("sub", 1),
  closureEpoch: 7,
  policyVersion: "1.1.0",
  createdAt,
  retention: {
    verified: true,
    retentionUntil: "2027-06-01T00:00:00.000Z",
    bufferDays: 30,
    inventoryEvidenceRef: ref("evd", 99),
    backupSnapshotRefs: [ref("snap", 1), ref("snap", 2)],
  },
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions: categories,
});
const ciphertext = new TextEncoder().encode(JSON.stringify(envelope));
const iv = new Uint8Array(12);
const ciphertextDigest = await crypto.subtle.digest("SHA-256", ciphertext);
const ciphertextSha256 = Array.from(new Uint8Array(ciphertextDigest), byte => byte.toString(16).padStart(2, "0")).join("");
const trace = [];
let receipt = null;
let targetPrepared = 0;
let appliedCategories = 0;
let flowPurgeCount = 0;
let authDeleteCount = 0;
let writeCount = 0;

const adapters = {
  async getRestoreQuarantine({ restoreRef }) {
    trace.push("quarantine");
    return {
      restoreRef,
      snapshotRef: ref("snap", 1),
      state: "quarantined",
      trafficEnabled: false,
      providerEgressBlocked: true,
      sidecarManifestVerified: true,
      sidecarManifestSha256: manifestSha,
    };
  },
  async readEncryptedSidecar() {
    trace.push("read-sidecar");
    return {
      tombstoneRef: ref("tmb", 1),
      manifestSha256: manifestSha,
      envelopeSha256: envelope.integritySha256,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: "kms_test_key_0001",
      immutableStorageVerified: true,
      readbackVerified: true,
      ciphertextSha256,
      ciphertext,
      iv,
    };
  },
  async decryptSidecar({ ciphertext: bytes }) {
    trace.push("decrypt");
    return bytes; // Test adapter fixture only; no cryptography is performed here.
  },
  async prepareOrResumeReplayTarget() {
    trace.push("prepare-target");
    targetPrepared++;
    return {
      targetRef: ref("rpl", 1),
      subjectBindingDetached: true,
      temporaryAuthReferenceDurable: true,
      authDeletionState: "pending",
    };
  },
  async readReplayReceipt() {
    trace.push("read-receipt");
    return receipt;
  },
  async applyCategoryDisposition({ disposition }) {
    trace.push("apply:" + disposition.category);
    appliedCategories++;
    return { applied: true };
  },
  async verifyCategoryDisposition({ disposition }) {
    trace.push("verify:" + disposition.category);
    return { verified: true, evidenceRef: disposition.evidenceRef };
  },
  async applyManagedAuthSecurityDisposition() {
    trace.push("apply-managed-auth");
    return { applied: true };
  },
  async verifyManagedAuthSecurityDisposition({ disposition }) {
    trace.push("verify-managed-auth");
    return { verified: true, evidenceRef: disposition.evidenceRef };
  },
  async purgeAuthFlowState() {
    trace.push("purge-flow-state");
    flowPurgeCount++;
    return { verified: true, remainingRows: 0 };
  },
  async deleteAuthUser() {
    trace.push("delete-auth-user");
    authDeleteCount++;
    return { deleted: true, hardDelete: true };
  },
  async verifyPostconditions() {
    trace.push("verify-postconditions");
    return {
      subjectBindingDetached: true,
      authUserAbsent: true,
      sessionsRemaining: 0,
      refreshTokensRemaining: 0,
      flowStateRemaining: 0,
      providerEgressBlocked: true,
      categoryDispositionsVerified: true,
      categoryCountVerified: 22,
      overallStatusVerified: true,
      evidenceRef: ref("evd", 500),
    };
  },
  async writeReplayReceipt(args) {
    trace.push("write-receipt");
    writeCount++;
    receipt = {
      restoreRef: args.restoreRef,
      tombstoneRef: args.tombstoneRef,
      subjectRef: args.subjectRef,
      closureEpoch: args.closureEpoch,
      manifestSha256: args.manifestSha256,
      envelopeSha256: args.envelopeSha256,
      applied: true,
      evidenceRef: args.evidenceRef,
    };
    return { persisted: true };
  },
};

const input = {
  restoreRef: ref("rst", 1),
  snapshotRef: ref("snap", 1),
  tombstoneRef: ref("tmb", 1),
  expectedManifestSha256: manifestSha,
};

const first = await replayTombstoneV2(input, adapters);
assert.equal(first.applied, true);
assert.equal(first.duplicate, false);
assert.equal(first.categoryCount, 22);
assert.equal(first.flowStateRemaining, 0);
assert.equal(first.providerEgressBlocked, true);
assert.equal(appliedCategories, 20);
assert.equal(flowPurgeCount, 1);
assert.equal(authDeleteCount, 1);
assert.equal(writeCount, 1);
assert.ok(trace.indexOf("purge-flow-state") < trace.indexOf("delete-auth-user"));
assert.ok(trace.indexOf("delete-auth-user") < trace.indexOf("verify-postconditions"));
assert.ok(trace.indexOf("verify-postconditions") < trace.indexOf("write-receipt"));

const second = await replayTombstoneV2(input, adapters);
assert.equal(second.applied, true);
assert.equal(second.duplicate, true);
assert.equal(writeCount, 1);
assert.equal(authDeleteCount, 1);
assert.equal(appliedCategories, 20);
assert.equal(flowPurgeCount, 1);

async function makeAdapters(overrides = {}) {
  const base = { ...adapters };
  return Object.assign(base, overrides);
}

const badQuarantine = await makeAdapters({
  async getRestoreQuarantine({ restoreRef }) {
    return {
      restoreRef,
      snapshotRef: ref("snap", 1),
      state: "released",
      trafficEnabled: true,
      providerEgressBlocked: false,
      sidecarManifestVerified: true,
      sidecarManifestSha256: manifestSha,
    };
  },
});
let sidecarReadAfterBadQuarantine = false;
badQuarantine.readEncryptedSidecar = async () => {
  sidecarReadAfterBadQuarantine = true;
  return adapters.readEncryptedSidecar();
};
await assert.rejects(() => replayTombstoneV2(input, badQuarantine), /restore_quarantine_or_manifest_gate_failed/);
assert.equal(sidecarReadAfterBadQuarantine, false);

const badSidecar = await makeAdapters({
  async readEncryptedSidecar() {
    return {
      tombstoneRef: ref("tmb", 1),
      manifestSha256: "c".repeat(64),
      envelopeSha256: envelope.integritySha256,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: "kms_test_key_0001",
      immutableStorageVerified: false,
      readbackVerified: true,
      ciphertextSha256,
      ciphertext,
      iv,
    };
  },
});
await assert.rejects(() => replayTombstoneV2(input, badSidecar), /encrypted_tombstone_sidecar_verification_failed/);

const corruptCiphertext = await makeAdapters({
  async readEncryptedSidecar() {
    return {
      tombstoneRef: ref("tmb", 1),
      manifestSha256: manifestSha,
      envelopeSha256: envelope.integritySha256,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: "kms_test_key_0001",
      immutableStorageVerified: true,
      readbackVerified: true,
      ciphertextSha256: "c".repeat(64),
      ciphertext,
      iv,
    };
  },
});
let decryptCalledForCorruptCiphertext = false;
corruptCiphertext.decryptSidecar = async () => {
  decryptCalledForCorruptCiphertext = true;
  return ciphertext;
};
await assert.rejects(() => replayTombstoneV2(input, corruptCiphertext), /encrypted_tombstone_ciphertext_hash_mismatch/);
assert.equal(decryptCalledForCorruptCiphertext, false);

const invalidIv = await makeAdapters({
  async readEncryptedSidecar() {
    return {
      tombstoneRef: ref("tmb", 1),
      manifestSha256: manifestSha,
      envelopeSha256: envelope.integritySha256,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: "kms_test_key_0001",
      immutableStorageVerified: true,
      readbackVerified: true,
      ciphertextSha256,
      ciphertext,
      iv: new Uint8Array(8),
    };
  },
});
await assert.rejects(() => replayTombstoneV2(input, invalidIv), /encrypted_tombstone_aes_gcm_parameters_invalid/);

const invalidKeyRef = await makeAdapters({
  async readEncryptedSidecar() {
    return {
      tombstoneRef: ref("tmb", 1),
      manifestSha256: manifestSha,
      envelopeSha256: envelope.integritySha256,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: "x",
      immutableStorageVerified: true,
      readbackVerified: true,
      ciphertextSha256,
      ciphertext,
      iv,
    };
  },
});
await assert.rejects(() => replayTombstoneV2(input, invalidKeyRef), /encrypted_tombstone_sidecar_verification_failed/);

const failedCategoryTrace = [];
const failedCategoryAdapters = await makeAdapters({
  async prepareOrResumeReplayTarget() {
    return {
      targetRef: ref("rpl", 2),
      subjectBindingDetached: true,
      temporaryAuthReferenceDurable: true,
      authDeletionState: "pending",
    };
  },
  async readReplayReceipt() { return null; },
  async applyCategoryDisposition({ disposition }) {
    failedCategoryTrace.push("apply:" + disposition.category);
    return { applied: false };
  },
  async deleteAuthUser() {
    failedCategoryTrace.push("delete-auth-user");
    return { deleted: true, hardDelete: true };
  },
  async writeReplayReceipt() {
    failedCategoryTrace.push("write-receipt");
    return { persisted: true };
  },
});
await assert.rejects(() => replayTombstoneV2(input, failedCategoryAdapters), /category_disposition_apply_failed/);
assert.equal(failedCategoryTrace.includes("delete-auth-user"), false);
assert.equal(failedCategoryTrace.includes("write-receipt"), false);

const unverifiedFlowPurge = await makeAdapters({
  async prepareOrResumeReplayTarget() {
    return {
      targetRef: ref("rpl", 3),
      subjectBindingDetached: true,
      temporaryAuthReferenceDurable: true,
      authDeletionState: "pending",
    };
  },
  async readReplayReceipt() { return null; },
  async purgeAuthFlowState() { return { verified: true, remainingRows: 1 }; },
});
await assert.rejects(() => replayTombstoneV2(input, unverifiedFlowPurge), /auth_flow_state_purge_not_verified/);

const wrongPostconditions = await makeAdapters({
  async prepareOrResumeReplayTarget() {
    return {
      targetRef: ref("rpl", 4),
      subjectBindingDetached: true,
      temporaryAuthReferenceDurable: true,
      authDeletionState: "pending",
    };
  },
  async readReplayReceipt() { return null; },
  async verifyPostconditions() {
    return {
      subjectBindingDetached: true,
      authUserAbsent: true,
      sessionsRemaining: 0,
      refreshTokensRemaining: 4,
      flowStateRemaining: 0,
      providerEgressBlocked: true,
      categoryDispositionsVerified: true,
      categoryCountVerified: 22,
      overallStatusVerified: true,
      evidenceRef: ref("evd", 501),
    };
  },
  async writeReplayReceipt() { return { persisted: true }; },
});
await assert.rejects(() => replayTombstoneV2(input, wrongPostconditions), /replay_postconditions_not_satisfied/);

console.log("PASS: tombstone replay orchestration enforces sidecar/quarantine verification, 22 idempotent category actions, flow_state purge before Auth hard-delete, postconditions before receipts, and retry-safe duplicate handling.");
