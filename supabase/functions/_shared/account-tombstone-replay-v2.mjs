/**
 * Trusted adapter orchestration contract for replaying a v2 account tombstone.
 *
 * This module performs no network, cryptographic-key, database, Auth or storage
 * operation itself. Every side effect is an injected adapter that must be
 * independently implemented and reviewed before this orchestrator is wired.
 *
 * Ordering: quarantine + sidecar verification -> durable target preparation
 * and subject-binding detachment -> category dispositions -> managed Auth
 * security-artifact disposition -> explicit flow_state purge -> GoTrue hard
 * delete -> postcondition verification -> append/read-back replay receipt.
 */

import { verifyTombstoneEnvelopeV2 } from "./account-tombstone-envelope-v2.mjs";

const REF = Object.freeze({
  restore: /^rst_[A-Za-z0-9_-]{12,96}$/,
  snapshot: /^snap_[A-Za-z0-9_-]{12,96}$/,
  tombstone: /^tmb_[A-Za-z0-9_-]{12,96}$/,
  subject: /^sub_[A-Za-z0-9_-]{12,96}$/,
  target: /^rpl_[A-Za-z0-9_-]{12,96}$/,
  evidence: /^evd_[A-Za-z0-9_-]{12,96}$/,
  sha256: /^[a-f0-9]{64}$/,
});

const REQUIRED_ADAPTERS = Object.freeze([
  "getRestoreQuarantine",
  "readEncryptedSidecar",
  "decryptSidecar",
  "prepareOrResumeReplayTarget",
  "readReplayReceipt",
  "applyCategoryDisposition",
  "verifyCategoryDisposition",
  "applyManagedAuthSecurityDisposition",
  "verifyManagedAuthSecurityDisposition",
  "purgeAuthFlowState",
  "deleteAuthUser",
  "verifyPostconditions",
  "writeReplayReceipt",
]);

function fail(code) {
  throw new Error(code);
}

function assertRecord(value, code) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(code);
}

function assertOpaque(value, pattern, code) {
  if (typeof value !== "string" || !pattern.test(value)) fail(code);
}

function assertAdapterSet(adapters) {
  assertRecord(adapters, "replay_adapters_required");
  for (const name of REQUIRED_ADAPTERS) {
    if (typeof adapters[name] !== "function") fail("replay_adapter_missing:" + name);
  }
}

function parsePlaintextEnvelope(value) {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      fail("decrypted_tombstone_json_invalid");
    }
  }
  if (value instanceof Uint8Array) {
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(value));
    } catch {
      fail("decrypted_tombstone_json_invalid");
    }
  }
  if (value instanceof ArrayBuffer) {
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(value)));
    } catch {
      fail("decrypted_tombstone_json_invalid");
    }
  }
  fail("decrypted_tombstone_plaintext_type_invalid");
}

function assertQuarantine(quarantine, input) {
  assertRecord(quarantine, "restore_quarantine_not_found");
  if (quarantine.restoreRef !== input.restoreRef ||
      quarantine.snapshotRef !== input.snapshotRef ||
      quarantine.state !== "quarantined" ||
      quarantine.trafficEnabled !== false ||
      quarantine.providerEgressBlocked !== true ||
      quarantine.sidecarManifestVerified !== true ||
      quarantine.sidecarManifestSha256 !== input.expectedManifestSha256) {
    fail("restore_quarantine_or_manifest_gate_failed");
  }
}

function toBytes(value, code) {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  fail(code);
}

async function sha256BytesHex(value) {
  const digest = await crypto.subtle.digest("SHA-256", value);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function assertSidecar(sidecar, input) {
  assertRecord(sidecar, "encrypted_tombstone_sidecar_missing");
  if (sidecar.tombstoneRef !== input.tombstoneRef ||
      sidecar.manifestSha256 !== input.expectedManifestSha256 ||
      sidecar.encryptionAlgorithm !== "AES-256-GCM" ||
      sidecar.immutableStorageVerified !== true ||
      sidecar.readbackVerified !== true ||
      typeof sidecar.ciphertextSha256 !== "string" ||
      !REF.sha256.test(sidecar.ciphertextSha256) ||
      typeof sidecar.encryptionKeyRef !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(sidecar.encryptionKeyRef)) {
    fail("encrypted_tombstone_sidecar_verification_failed");
  }

  const ciphertext = toBytes(sidecar.ciphertext, "encrypted_tombstone_ciphertext_missing");
  const iv = toBytes(sidecar.iv, "encrypted_tombstone_gcm_iv_missing");
  if (iv.byteLength !== 12 || ciphertext.byteLength < 16) {
    fail("encrypted_tombstone_aes_gcm_parameters_invalid");
  }
  const observedHash = await sha256BytesHex(ciphertext);
  if (observedHash !== sidecar.ciphertextSha256) {
    fail("encrypted_tombstone_ciphertext_hash_mismatch");
  }
  return Object.freeze({ ciphertext, iv });
}

function assertTarget(target) {
  assertRecord(target, "replay_target_preparation_failed");
  assertOpaque(target.targetRef, REF.target, "replay_target_reference_invalid");
  if (target.subjectBindingDetached !== true ||
      target.temporaryAuthReferenceDurable !== true ||
      !["pending", "completed"].includes(target.authDeletionState)) {
    fail("replay_target_not_durably_prepared");
  }
}

function assertEvidenceRef(value, code = "replay_evidence_reference_invalid") {
  assertOpaque(value, REF.evidence, code);
}

function assertPostconditions(result, expectedCategories) {
  assertRecord(result, "replay_postcondition_result_missing");
  if (result.subjectBindingDetached !== true ||
      result.authUserAbsent !== true ||
      result.sessionsRemaining !== 0 ||
      result.refreshTokensRemaining !== 0 ||
      result.flowStateRemaining !== 0 ||
      result.providerEgressBlocked !== true ||
      result.categoryDispositionsVerified !== true ||
      result.categoryCountVerified !== expectedCategories ||
      result.overallStatusVerified !== true) {
    fail("replay_postconditions_not_satisfied");
  }
  assertEvidenceRef(result.evidenceRef);
}

function assertPersistedReceipt(receipt, input, envelope) {
  assertRecord(receipt, "replay_receipt_readback_missing");
  if (receipt.restoreRef !== input.restoreRef ||
      receipt.tombstoneRef !== input.tombstoneRef ||
      receipt.subjectRef !== envelope.subjectRef ||
      receipt.closureEpoch !== envelope.closureEpoch ||
      receipt.manifestSha256 !== input.expectedManifestSha256 ||
      receipt.envelopeSha256 !== envelope.integritySha256 ||
      receipt.applied !== true) {
    fail("replay_receipt_readback_mismatch");
  }
  assertEvidenceRef(receipt.evidenceRef);
}

/**
 * Replay a single tombstone. Calls adapters only after each prior gate succeeds.
 * Adapters must implement their own DB transactions and idempotency guarantees.
 *
 * input:
 *   { restoreRef, snapshotRef, tombstoneRef, expectedManifestSha256 }
 *
 * Return values contain opaque references and counts only, never Auth IDs,
 * ciphertext, plaintext or provider payloads.
 */
export async function replayTombstoneV2(input, adapters) {
  assertRecord(input, "tombstone_replay_input_required");
  const inputKeys = Object.keys(input).sort();
  const expectedKeys = ["expectedManifestSha256", "restoreRef", "snapshotRef", "tombstoneRef"];
  if (JSON.stringify(inputKeys) !== JSON.stringify(expectedKeys)) {
    fail("tombstone_replay_input_has_unexpected_fields");
  }
  assertOpaque(input.restoreRef, REF.restore, "restore_reference_invalid");
  assertOpaque(input.snapshotRef, REF.snapshot, "snapshot_reference_invalid");
  assertOpaque(input.tombstoneRef, REF.tombstone, "tombstone_reference_invalid");
  assertOpaque(input.expectedManifestSha256, REF.sha256, "sidecar_manifest_hash_invalid");
  assertAdapterSet(adapters);

  const quarantine = await adapters.getRestoreQuarantine({ restoreRef: input.restoreRef });
  assertQuarantine(quarantine, input);

  const sidecar = await adapters.readEncryptedSidecar({
    restoreRef: input.restoreRef,
    snapshotRef: input.snapshotRef,
    tombstoneRef: input.tombstoneRef,
    expectedManifestSha256: input.expectedManifestSha256,
  });
  const verifiedCiphertext = await assertSidecar(sidecar, input);

  const plaintext = await adapters.decryptSidecar({
    ciphertext: verifiedCiphertext.ciphertext,
    iv: verifiedCiphertext.iv,
    encryptionAlgorithm: sidecar.encryptionAlgorithm,
    encryptionKeyRef: sidecar.encryptionKeyRef,
    restoreRef: input.restoreRef,
    tombstoneRef: input.tombstoneRef,
  });
  const envelope = parsePlaintextEnvelope(plaintext);

  if (!(await verifyTombstoneEnvelopeV2(envelope))) fail("tombstone_envelope_integrity_invalid");
  if (envelope.tombstoneRef !== input.tombstoneRef ||
      !envelope.backupSnapshotRefs.includes(input.snapshotRef) ||
      envelope.integritySha256 !== sidecar.envelopeSha256) {
    fail("tombstone_envelope_scope_or_checksum_mismatch");
  }

  const target = await adapters.prepareOrResumeReplayTarget({
    restoreRef: input.restoreRef,
    snapshotRef: input.snapshotRef,
    tombstoneRef: input.tombstoneRef,
    subjectRef: envelope.subjectRef,
    closureEpoch: envelope.closureEpoch,
    manifestSha256: input.expectedManifestSha256,
    envelopeSha256: envelope.integritySha256,
  });
  assertTarget(target);

  // A previous successful run is an idempotent no-op only after current
  // postconditions and quarantine are re-checked.
  const existingReceipt = await adapters.readReplayReceipt({
    restoreRef: input.restoreRef,
    tombstoneRef: input.tombstoneRef,
  });
  if (existingReceipt !== null && existingReceipt !== undefined) {
    assertPersistedReceipt(existingReceipt, input, envelope);
    const post = await adapters.verifyPostconditions({ targetRef: target.targetRef, envelope });
    assertPostconditions(post, envelope.categoryDispositions.length);
    const quarantineAfter = await adapters.getRestoreQuarantine({ restoreRef: input.restoreRef });
    assertQuarantine(quarantineAfter, input);
    return Object.freeze({
      applied: true,
      duplicate: true,
      evidenceRef: existingReceipt.evidenceRef,
      categoryCount: envelope.categoryDispositions.length,
      flowStateRemaining: 0,
      providerEgressBlocked: true,
    });
  }

  const authIdentity = envelope.categoryDispositions.find(item => item.category === "auth_identity");
  if (!authIdentity || !["completed", "not_applicable"].includes(authIdentity.status)) {
    fail("auth_identity_disposition_must_be_completed_or_not_applicable");
  }

  const managedAuth = envelope.categoryDispositions.find(
    item => item.category === "managed_auth_security_artifacts",
  );
  if (!managedAuth) fail("managed_auth_security_disposition_missing");

  // The two Auth-sensitive categories are processed by dedicated adapters.
  // All other categories are applied and verified one-by-one, in canonical order.
  const ordinary = envelope.categoryDispositions.filter(item =>
    !["auth_identity", "managed_auth_security_artifacts"].includes(item.category)
  );

  for (const disposition of ordinary) {
    const applied = await adapters.applyCategoryDisposition({
      targetRef: target.targetRef,
      restoreRef: input.restoreRef,
      tombstoneRef: input.tombstoneRef,
      disposition,
      idempotencyKey: input.restoreRef + ":" + input.tombstoneRef + ":" + disposition.category,
    });
    if (!applied || applied.applied !== true) {
      fail("category_disposition_apply_failed:" + disposition.category);
    }

    const verified = await adapters.verifyCategoryDisposition({
      targetRef: target.targetRef,
      restoreRef: input.restoreRef,
      tombstoneRef: input.tombstoneRef,
      disposition,
    });
    if (!verified || verified.verified !== true) {
      fail("category_disposition_verification_failed:" + disposition.category);
    }
    assertEvidenceRef(verified.evidenceRef, "category_replay_evidence_invalid");
  }

  const managedApplied = await adapters.applyManagedAuthSecurityDisposition({
    targetRef: target.targetRef,
    restoreRef: input.restoreRef,
    tombstoneRef: input.tombstoneRef,
    disposition: managedAuth,
    idempotencyKey: input.restoreRef + ":" + input.tombstoneRef + ":managed_auth_security_artifacts",
  });
  if (!managedApplied || managedApplied.applied !== true) {
    fail("managed_auth_security_disposition_apply_failed");
  }
  const managedVerified = await adapters.verifyManagedAuthSecurityDisposition({
    targetRef: target.targetRef,
    disposition: managedAuth,
  });
  if (!managedVerified || managedVerified.verified !== true) {
    fail("managed_auth_security_disposition_verification_failed");
  }
  assertEvidenceRef(managedVerified.evidenceRef, "managed_auth_replay_evidence_invalid");

  const flowPurge = await adapters.purgeAuthFlowState({
    targetRef: target.targetRef,
    restoreRef: input.restoreRef,
    tombstoneRef: input.tombstoneRef,
    idempotencyKey: input.restoreRef + ":" + input.tombstoneRef + ":auth_flow_state",
  });
  if (!flowPurge || flowPurge.verified !== true || flowPurge.remainingRows !== 0) {
    fail("auth_flow_state_purge_not_verified");
  }

  if (target.authDeletionState !== "completed") {
    const deleted = await adapters.deleteAuthUser({
      targetRef: target.targetRef,
      restoreRef: input.restoreRef,
      tombstoneRef: input.tombstoneRef,
      idempotencyKey: input.restoreRef + ":" + input.tombstoneRef + ":auth_user_delete",
    });
    if (!deleted || deleted.deleted !== true || deleted.hardDelete !== true) {
      fail("auth_admin_hard_delete_not_confirmed");
    }
  }

  const post = await adapters.verifyPostconditions({ targetRef: target.targetRef, envelope });
  assertPostconditions(post, envelope.categoryDispositions.length);

  const quarantineAfter = await adapters.getRestoreQuarantine({ restoreRef: input.restoreRef });
  assertQuarantine(quarantineAfter, input);

  const write = await adapters.writeReplayReceipt({
    restoreRef: input.restoreRef,
    tombstoneRef: input.tombstoneRef,
    subjectRef: envelope.subjectRef,
    closureEpoch: envelope.closureEpoch,
    manifestSha256: input.expectedManifestSha256,
    envelopeSha256: envelope.integritySha256,
    evidenceRef: post.evidenceRef,
    idempotencyKey: input.restoreRef + ":" + input.tombstoneRef,
  });
  if (!write || write.persisted !== true) fail("replay_receipt_write_not_confirmed");

  const receipt = await adapters.readReplayReceipt({
    restoreRef: input.restoreRef,
    tombstoneRef: input.tombstoneRef,
  });
  assertPersistedReceipt(receipt, input, envelope);
  if (receipt.evidenceRef !== post.evidenceRef) fail("replay_receipt_evidence_mismatch");

  return Object.freeze({
    applied: true,
    duplicate: false,
    evidenceRef: receipt.evidenceRef,
    categoryCount: envelope.categoryDispositions.length,
    flowStateRemaining: 0,
    providerEgressBlocked: true,
  });
}
