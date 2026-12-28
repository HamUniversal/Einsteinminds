import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { verifyTombstoneEnvelopeV2 } from "../../../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

export const R42_WORKER_ACCOUNT = "809379394707";
export const R42_WORKER_REGION = "us-west-2";
export const R42_WORKER_BUCKET = "einsteinminds-r42-recovery-809379394707-us-west-2";
export const R42_WORKER_KMS_KEY_ARN = "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";
export const R42_WORKER_FUNCTION_ARN = "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker";
export const R42_WORKER_LOCK_DAYS = 30;
export const R42_WORKER_OBJECT_PREFIX = "staging/tombstones/";
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EVENT_BYTES = 64 * 1024;
const EVENT_KEYS = new Set(["mode", "operation", "requestId", "envelope"]);
const KMS_ENCRYPTION_CONTEXT = Object.freeze({
  purpose: "einsteinminds-r42-tombstone-sidecar-v1",
  environment: "acceptance",
});
const ALLOWED_KMS_CONTEXT_KEYS = new Set(["purpose", "environment"]);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertOnlyKeys(value, allowed, code) {
  if (!isRecord(value)) fail(code);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(code);
  }
}

function assertSyntheticEnvelope(envelope) {
  const hasPrefix = (value, prefix) =>
    typeof value === "string" && value.startsWith(prefix + "_synth_");

  if (!hasPrefix(envelope.tombstoneRef, "tmb") ||
      !hasPrefix(envelope.closureRef, "clo") ||
      !hasPrefix(envelope.subjectRef, "sub") ||
      !hasPrefix(envelope.backupInventoryEvidenceRef, "evd")) {
    fail("synthetic_reference_required");
  }

  if (!Array.isArray(envelope.backupSnapshotRefs) ||
      envelope.backupSnapshotRefs.some(ref => !hasPrefix(ref, "snap"))) {
    fail("synthetic_snapshot_reference_required");
  }

  if (!Array.isArray(envelope.categoryDispositions) ||
      envelope.categoryDispositions.length !== 22 ||
      envelope.categoryDispositions.some(item => !hasPrefix(item?.evidenceRef, "evd"))) {
    fail("synthetic_category_evidence_required");
  }
}

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readObjectBytes(output) {
  if (output?.Body && typeof output.Body.transformToByteArray === "function") {
    return Buffer.from(await output.Body.transformToByteArray());
  }
  if (Buffer.isBuffer(output?.Body)) return Buffer.from(output.Body);
  if (output?.Body instanceof Uint8Array) return Buffer.from(output.Body);
  if (typeof output?.Body === "string") return Buffer.from(output.Body, "utf8");
  fail("s3_readback_body_missing");
}

function preconditionFailed(error) {
  return error?.name === "PreconditionFailed" ||
    error?.$metadata?.httpStatusCode === 412;
}

function assertRuntimeConfig(env) {
  if (env.EM_R42_MODE !== "synthetic-only") fail("worker_mode_not_synthetic_only");
  if (env.EM_R42_BUCKET !== R42_WORKER_BUCKET) fail("worker_bucket_not_allowlisted");
  if (env.EM_R42_KMS_KEY_ARN !== R42_WORKER_KMS_KEY_ARN) fail("worker_kms_key_not_allowlisted");
  if ((env.AWS_REGION || R42_WORKER_REGION) !== R42_WORKER_REGION) fail("worker_region_not_allowlisted");
}

function assertKmsAdapter(kms) {
  if (!kms || typeof kms.generateDataKey !== "function" || typeof kms.decrypt !== "function") {
    throw new TypeError("r42_worker_kms_adapter_required");
  }
}

function createAad(envelopeSha256, tombstoneRef, retentionUntil) {
  return Buffer.from(JSON.stringify({
    schemaVersion: "r42-tombstone-sidecar-aad-v1",
    tombstoneRef,
    retentionUntil,
    envelopeSha256,
  }), "utf8");
}

function validateRetention(envelope, currentTime) {
  const retentionMs = Date.parse(envelope.retentionUntil);
  const minRetentionMs = currentTime + R42_WORKER_LOCK_DAYS * DAY_MS;
  if (!Number.isFinite(retentionMs) || retentionMs < minRetentionMs) {
    fail("retention_below_backup_expiry_buffer");
  }
  return retentionMs;
}

async function createEncryptedSidecar({ kms, envelope, retentionUntil }) {
  const plaintext = Buffer.from(JSON.stringify(envelope), "utf8");
  const envelopeSha256 = sha256Hex(plaintext);
  const encryptionContext = { ...KMS_ENCRYPTION_CONTEXT };
  const aad = createAad(envelopeSha256, envelope.tombstoneRef, retentionUntil);
  const dataKey = await kms.generateDataKey({
    KeyId: R42_WORKER_KMS_KEY_ARN,
    KeySpec: "AES_256",
    EncryptionContext: encryptionContext,
  });

  if (!(dataKey?.Plaintext instanceof Uint8Array) || dataKey.Plaintext.byteLength !== 32 ||
      !(dataKey?.CiphertextBlob instanceof Uint8Array) || dataKey.CiphertextBlob.byteLength === 0) {
    fail("kms_generate_data_key_invalid_response");
  }

  const key = Buffer.from(dataKey.Plaintext);
  const iv = randomBytes(12);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    const ciphertextSha256 = sha256Hex(ciphertext);
    const sidecar = {
      schemaVersion: "r42-encrypted-tombstone-sidecar-v1",
      tombstoneRef: envelope.tombstoneRef,
      retentionUntil,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: R42_WORKER_KMS_KEY_ARN,
      encryptionContext,
      encryptedDataKey: Buffer.from(dataKey.CiphertextBlob).toString("base64"),
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      aad: aad.toString("base64"),
      aadSha256: sha256Hex(aad),
      ciphertext: ciphertext.toString("base64"),
      ciphertextSha256,
      envelopeSha256,
    };
    const body = Buffer.from(JSON.stringify(sidecar), "utf8");
    return {
      body,
      bodySha256: sha256Hex(body),
      ciphertextSha256,
      envelopeSha256,
    };
  } finally {
    key.fill(0);
    dataKey.Plaintext.fill(0);
    plaintext.fill(0);
  }
}

async function verifyEncryptedSidecar({ kms, body, expectedEnvelope, expectedRetentionUntil }) {
  let sidecar;
  try {
    sidecar = JSON.parse(body.toString("utf8"));
  } catch {
    fail("stored_sidecar_json_invalid");
  }

  if (!isRecord(sidecar) ||
      sidecar.schemaVersion !== "r42-encrypted-tombstone-sidecar-v1" ||
      sidecar.tombstoneRef !== expectedEnvelope.tombstoneRef ||
      sidecar.retentionUntil !== expectedRetentionUntil ||
      sidecar.encryptionAlgorithm !== "AES-256-GCM" ||
      sidecar.encryptionKeyRef !== R42_WORKER_KMS_KEY_ARN ||
      !isRecord(sidecar.encryptionContext) ||
      sidecar.encryptionContext.purpose !== KMS_ENCRYPTION_CONTEXT.purpose ||
      sidecar.encryptionContext.environment !== KMS_ENCRYPTION_CONTEXT.environment) {
    fail("stored_sidecar_contract_mismatch");
  }
  for (const name of Object.keys(sidecar.encryptionContext)) {
    if (!ALLOWED_KMS_CONTEXT_KEYS.has(name)) fail("stored_sidecar_kms_context_invalid");
  }

  const iv = Buffer.from(sidecar.iv || "", "base64");
  const tag = Buffer.from(sidecar.tag || "", "base64");
  const aad = Buffer.from(sidecar.aad || "", "base64");
  const ciphertext = Buffer.from(sidecar.ciphertext || "", "base64");
  const encryptedDataKey = Buffer.from(sidecar.encryptedDataKey || "", "base64");
  if (iv.byteLength !== 12 || tag.byteLength !== 16 || aad.byteLength === 0 ||
      ciphertext.byteLength === 0 || encryptedDataKey.byteLength === 0 ||
      sha256Hex(aad) !== sidecar.aadSha256 ||
      sha256Hex(ciphertext) !== sidecar.ciphertextSha256) {
    fail("stored_sidecar_integrity_metadata_invalid");
  }

  const expectedAad = createAad(
    sidecar.envelopeSha256,
    expectedEnvelope.tombstoneRef,
    expectedRetentionUntil,
  );
  if (!aad.equals(expectedAad)) fail("stored_sidecar_aad_mismatch");

  const decrypted = await kms.decrypt({
    KeyId: R42_WORKER_KMS_KEY_ARN,
    CiphertextBlob: encryptedDataKey,
    EncryptionContext: { ...KMS_ENCRYPTION_CONTEXT },
  });
  if (!(decrypted?.Plaintext instanceof Uint8Array) || decrypted.Plaintext.byteLength !== 32) {
    fail("kms_decrypt_data_key_invalid_response");
  }

  const key = Buffer.from(decrypted.Plaintext);
  let plaintext;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (sha256Hex(plaintext) !== sidecar.envelopeSha256) fail("stored_sidecar_envelope_checksum_mismatch");
    const decodedEnvelope = JSON.parse(plaintext.toString("utf8"));
    if (!(await verifyTombstoneEnvelopeV2(decodedEnvelope)) ||
        decodedEnvelope.tombstoneRef !== expectedEnvelope.tombstoneRef ||
        decodedEnvelope.retentionUntil !== expectedRetentionUntil ||
        JSON.stringify(decodedEnvelope) !== JSON.stringify(expectedEnvelope)) {
      fail("stored_sidecar_envelope_readback_mismatch");
    }
  } catch (error) {
    if (error?.code) throw error;
    fail("stored_sidecar_authenticated_decryption_failed");
  } finally {
    key.fill(0);
    decrypted.Plaintext.fill(0);
    plaintext?.fill(0);
  }

  return {
    ciphertextSha256: sidecar.ciphertextSha256,
    envelopeSha256: sidecar.envelopeSha256,
    encryptionAlgorithm: sidecar.encryptionAlgorithm,
    encryptionKeyRef: sidecar.encryptionKeyRef,
  };
}

async function verifyStoredObject({ s3, kms, bucket, key, versionId, expectedEnvelope, expectedRetentionMs }) {
  if (typeof versionId !== "string" || versionId.length === 0 || versionId === "null") {
    fail("s3_object_version_id_required");
  }
  const head = await s3.headObject({ Bucket: bucket, Key: key, VersionId: versionId });
  const retainedUntil = head.ObjectLockRetainUntilDate;
  if (head.VersionId !== versionId ||
      head.ServerSideEncryption !== "aws:kms" ||
      head.SSEKMSKeyId !== R42_WORKER_KMS_KEY_ARN ||
      head.ObjectLockMode !== "COMPLIANCE" ||
      !(retainedUntil instanceof Date) ||
      retainedUntil.getTime() < expectedRetentionMs) {
    fail("stored_object_security_postcondition_failed");
  }

  const stored = await s3.getObject({ Bucket: bucket, Key: key, VersionId: versionId });
  const bytes = await readObjectBytes(stored);
  const objectSha256 = sha256Hex(bytes);
  if (head.Metadata?.sha256 !== objectSha256) fail("stored_object_metadata_checksum_mismatch");
  const verifiedEncryption = await verifyEncryptedSidecar({
    kms,
    body: bytes,
    expectedEnvelope,
    expectedRetentionUntil: expectedEnvelope.retentionUntil,
  });

  return {
    objectSha256,
    objectVersionId: versionId,
    objectLockMode: head.ObjectLockMode,
    retainUntil: retainedUntil.toISOString(),
    ciphertextSha256: verifiedEncryption.ciphertextSha256,
    envelopeSha256: verifiedEncryption.envelopeSha256,
    encryptionAlgorithm: verifiedEncryption.encryptionAlgorithm,
    encryptionKeyRef: verifiedEncryption.encryptionKeyRef,
  };
}

export function createR42RecoveryWorker({ s3, kms, env = process.env, now = () => Date.now() } = {}) {
  if (!s3 || typeof s3.headObject !== "function" ||
      typeof s3.getObject !== "function" || typeof s3.putObject !== "function") {
    throw new TypeError("r42_worker_s3_adapter_required");
  }
  assertKmsAdapter(kms);

  return async function handler(event, context = {}) {
    assertRuntimeConfig(env);
    if (context.invokedFunctionArn !== R42_WORKER_FUNCTION_ARN) {
      fail("invoked_function_arn_not_allowlisted");
    }

    assertOnlyKeys(event, EVENT_KEYS, "worker_event_shape_invalid");
    if (event.mode !== "synthetic-only" ||
        event.operation !== "publish_synthetic_tombstone" ||
        typeof event.requestId !== "string" ||
        !/^req_synth_[A-Za-z0-9_-]{12,96}$/.test(event.requestId)) {
      fail("synthetic_worker_event_required");
    }

    const serialized = JSON.stringify(event);
    if (Buffer.byteLength(serialized, "utf8") > MAX_EVENT_BYTES) fail("worker_event_too_large");
    if (!(await verifyTombstoneEnvelopeV2(event.envelope))) fail("tombstone_envelope_v2_invalid");
    assertSyntheticEnvelope(event.envelope);

    const currentTime = now();
    const retentionMs = validateRetention(event.envelope, currentTime);
    const retentionUntil = new Date(retentionMs).toISOString();
    if (retentionUntil !== event.envelope.retentionUntil) fail("retention_timestamp_not_canonical");

    const bucket = R42_WORKER_BUCKET;
    const key = R42_WORKER_OBJECT_PREFIX + event.envelope.tombstoneRef + ".json";
    // Do not HEAD an absent key: without s3:ListBucket, S3 intentionally
    // masks a missing-object 404 as 403. Use a conditional create instead.
    // An existing object produces 412, after which HEAD is safe because the
    // key is known to exist and the object-level read permissions apply.
    let objectVersionId = null;
    let duplicate = false;
    const encrypted = await createEncryptedSidecar({
      kms, envelope: event.envelope, retentionUntil,
    });
    try {
      const written = await s3.putObject({
        Bucket: bucket,
        Key: key,
        Body: encrypted.body,
        ContentType: "application/vnd.einsteinminds.r42-encrypted-tombstone+json",
        ServerSideEncryption: "aws:kms",
        SSEKMSKeyId: R42_WORKER_KMS_KEY_ARN,
        ObjectLockMode: "COMPLIANCE",
        ObjectLockRetainUntilDate: new Date(retentionMs),
        IfNoneMatch: "*",
        Metadata: {
          sha256: encrypted.bodySha256,
          ciphertext_sha256: encrypted.ciphertextSha256,
          envelope_sha256: encrypted.envelopeSha256,
          encryption_algorithm: "AES-256-GCM",
        },
      });
      objectVersionId = written?.VersionId;
      if (typeof objectVersionId !== "string" || objectVersionId.length === 0 || objectVersionId === "null") {
        fail("s3_put_object_version_id_missing");
      }
    } catch (error) {
      if (!preconditionFailed(error)) throw error;
      const existing = await s3.headObject({ Bucket: bucket, Key: key });
      objectVersionId = existing.VersionId;
      duplicate = true;
    }

    const verified = await verifyStoredObject({
      s3, kms, bucket, key, versionId: objectVersionId,
      expectedEnvelope: event.envelope, expectedRetentionMs: retentionMs,
    });

    return Object.freeze({
      ok: true,
      mode: "synthetic-only",
      duplicate,
      provider: "aws-s3-object-lock",
      scope: "synthetic-staging-only",
      region: R42_WORKER_REGION,
      bucketName: bucket,
      objectKey: key,
      objectVersionId: verified.objectVersionId,
      encryptionAlgorithm: "AES-256-GCM",
      encryptionKeyRef: R42_WORKER_KMS_KEY_ARN,
      ciphertextSha256: verified.ciphertextSha256,
      envelopeSha256: verified.envelopeSha256,
      immutableStorageVerified: true,
      readbackVerified: true,
      objectSha256: verified.objectSha256,
      objectLockMode: verified.objectLockMode,
      retentionUntil: verified.retainUntil,
      categoryCount: 22,
      personalDataFieldsStored: 0,
      providerCalls: 0,
      authDeletionCalls: 0,
    });
  };
}
