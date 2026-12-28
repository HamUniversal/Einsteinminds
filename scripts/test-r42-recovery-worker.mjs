import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  createR42RecoveryWorker,
  R42_WORKER_FUNCTION_ARN,
  R42_WORKER_BUCKET,
  R42_WORKER_KMS_KEY_ARN,
  R42_WORKER_LOCK_DAYS,
  R42_WORKER_OBJECT_PREFIX,
} from "../aws/lambda/r42-recovery-worker/worker.mjs";
import {
  ACCOUNT_CLOSURE_CATEGORY_KEYS_V2,
  createTombstoneEnvelopeV2,
} from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

const BASE_TIME = Date.parse("2026-12-20T00:00:00.000Z");
const opaque = (prefix, synthetic = true) =>
  prefix + (synthetic ? "_synth_" : "_fixture_") + "0123456789abcdef";
const env = {
  EM_R42_MODE: "synthetic-only",
  EM_R42_BUCKET: R42_WORKER_BUCKET,
  EM_R42_KMS_KEY_ARN: R42_WORKER_KMS_KEY_ARN,
  AWS_REGION: "us-west-2",
};
const context = { invokedFunctionArn: R42_WORKER_FUNCTION_ARN };

async function makeEnvelope({ synthetic = true, retentionDays = 45 } = {}) {
  const createdAt = new Date(BASE_TIME).toISOString();
  const categoryDispositions = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map(category => ({
    category,
    status: "not_applicable",
    evidenceRef: opaque("evd", synthetic),
    retentionBasisCode: null,
    retentionUntil: null,
  }));
  return createTombstoneEnvelopeV2({
    tombstoneRef: opaque("tmb", synthetic),
    closureRef: opaque("clo", synthetic),
    subjectRef: opaque("sub", synthetic),
    closureEpoch: 1,
    policyVersion: "1.1.0",
    createdAt,
    retention: {
      verified: true,
      retentionUntil: new Date(BASE_TIME + retentionDays * 86400000).toISOString(),
      bufferDays: 30,
      inventoryEvidenceRef: opaque("evd", synthetic),
      backupSnapshotRefs: [],
    },
    overallStatus: "completed_with_retention",
    allDataErasedClaimAllowed: false,
    categoryDispositions,
  });
}

function makeMemoryKms() {
  const keys = new Map();
  const calls = { generate: 0, decrypt: 0 };
  return {
    calls,
    async generateDataKey(input) {
      calls.generate++;
      assert.equal(input.KeyId, R42_WORKER_KMS_KEY_ARN);
      assert.equal(input.KeySpec, "AES_256");
      assert.deepEqual(input.EncryptionContext, {
        purpose: "einsteinminds-r42-tombstone-sidecar-v1",
        environment: "acceptance",
      });
      const plaintext = randomBytes(32);
      const encrypted = randomBytes(48);
      keys.set(encrypted.toString("base64"), {
        plaintext: Buffer.from(plaintext),
        context: JSON.stringify(input.EncryptionContext),
      });
      return {
        Plaintext: new Uint8Array(plaintext),
        CiphertextBlob: new Uint8Array(encrypted),
      };
    },
    async decrypt(input) {
      calls.decrypt++;
      assert.equal(input.KeyId, R42_WORKER_KMS_KEY_ARN);
      const entry = keys.get(Buffer.from(input.CiphertextBlob).toString("base64"));
      assert.ok(entry, "only a data key created by this KMS test adapter may decrypt");
      assert.equal(JSON.stringify(input.EncryptionContext), entry.context);
      return { Plaintext: new Uint8Array(entry.plaintext) };
    },
  };
}

function makeMemoryS3({ now = () => BASE_TIME, omitVersionId = false } = {}) {
  const objects = new Map();
  const calls = { put: 0, head: 0, get: 0 };
  return {
    calls,
    objects,
    async headObject({ Bucket, Key, VersionId }) {
      calls.head++;
      const stored = objects.get(Bucket + "/" + Key);
      if (!stored || (VersionId && VersionId !== stored.versionId)) {
        // S3 masks a missing-key HEAD as 403 when this role has no s3:ListBucket.
        const error = new Error("UnknownError");
        error.name = "UnknownError";
        error.$metadata = { httpStatusCode: 403 };
        throw error;
      }
      return {
        VersionId: stored.versionId,
        ServerSideEncryption: "aws:kms",
        SSEKMSKeyId: R42_WORKER_KMS_KEY_ARN,
        ObjectLockMode: "COMPLIANCE",
        ObjectLockRetainUntilDate: stored.retainUntil,
        Metadata: { ...stored.metadata },
      };
    },
    async putObject(input) {
      calls.put++;
      assert.equal(input.Bucket, R42_WORKER_BUCKET);
      assert.ok(input.Key.startsWith(R42_WORKER_OBJECT_PREFIX));
      assert.equal(input.ServerSideEncryption, "aws:kms");
      assert.equal(input.SSEKMSKeyId, R42_WORKER_KMS_KEY_ARN);
      assert.equal(input.ObjectLockMode, "COMPLIANCE");
      assert.ok(input.ObjectLockRetainUntilDate instanceof Date);
      assert.ok(input.ObjectLockRetainUntilDate.getTime() >= now() + R42_WORKER_LOCK_DAYS * 86400000);
      assert.equal(input.IfNoneMatch, "*");
      const id = input.Bucket + "/" + input.Key;
      if (objects.has(id)) {
        const error = new Error("PreconditionFailed");
        error.name = "PreconditionFailed";
        error.$metadata = { httpStatusCode: 412 };
        throw error;
      }
      const versionId = "version-r42-synthetic-0001";
      objects.set(id, {
        body: Buffer.from(input.Body),
        versionId,
        retainUntil: new Date(input.ObjectLockRetainUntilDate),
        metadata: { ...input.Metadata },
      });
      return { VersionId: omitVersionId ? undefined : versionId };
    },
    async getObject({ Bucket, Key, VersionId }) {
      calls.get++;
      const stored = objects.get(Bucket + "/" + Key);
      if (!stored || stored.versionId !== VersionId) throw new Error("NoSuchVersion");
      return { Body: { transformToByteArray: async () => new Uint8Array(stored.body) } };
    },
  };
}

const makeEvent = envelope => ({
  mode: "synthetic-only",
  operation: "publish_synthetic_tombstone",
  requestId: opaque("req"),
  envelope,
});

async function expectReject(promise, code) {
  await assert.rejects(promise, error => error.code === code || error.message === code);
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  const event = makeEvent(await makeEnvelope());
  const result = await handler(event, context);
  assert.equal(result.ok, true);
  assert.equal(result.mode, "synthetic-only");
  assert.equal(result.categoryCount, 22);
  assert.equal(result.personalDataFieldsStored, 0);
  assert.equal(result.providerCalls, 0);
  assert.equal(result.authDeletionCalls, 0);
  assert.equal(result.objectLockMode, "COMPLIANCE");
  assert.equal(result.objectVersionId, "version-r42-synthetic-0001");
  assert.equal(result.encryptionAlgorithm, "AES-256-GCM");
  assert.equal(result.encryptionKeyRef, R42_WORKER_KMS_KEY_ARN);
  assert.match(result.ciphertextSha256, /^[a-f0-9]{64}$/);
  assert.match(result.envelopeSha256, /^[a-f0-9]{64}$/);
  assert.match(result.objectSha256, /^[a-f0-9]{64}$/);
  assert.equal(result.immutableStorageVerified, true);
  assert.equal(result.readbackVerified, true);
  assert.ok(result.objectKey.startsWith(R42_WORKER_OBJECT_PREFIX));
  assert.equal(result.retentionUntil, event.envelope.retentionUntil);
  assert.equal(s3.calls.put, 1);
  assert.equal(s3.calls.head, 1, "only the post-write version read-back should HEAD a key");
  assert.equal(s3.calls.get, 1);
  assert.equal(kms.calls.generate, 1);
  assert.equal(kms.calls.decrypt, 1);
  const stored = s3.objects.get(R42_WORKER_BUCKET + "/" + result.objectKey);
  const storedText = stored.body.toString("utf8");
  assert.equal(storedText.includes("subjectRef"), false);
  assert.equal(storedText.includes("sub_synth_"), false);
  assert.equal(storedText.includes("not_applicable"), false);
  console.log("PASS AES-256-GCM KMS data-key encryption, S3 VersionId, explicit COMPLIANCE retention, and authenticated read-back");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  const event = makeEvent(await makeEnvelope());
  event.envelope = JSON.parse(JSON.stringify(event.envelope));
  event.envelope.integritySha256 = "0".repeat(64);
  await expectReject(handler(event, context), "tombstone_envelope_v2_invalid");
  assert.equal(s3.calls.put, 0);
  assert.equal(kms.calls.generate, 0);
  console.log("PASS tampered envelope rejected before encryption or storage");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope({ synthetic: false })), context), "synthetic_reference_required");
  assert.equal(s3.calls.put, 0);
  assert.equal(kms.calls.generate, 0);
  console.log("PASS non-synthetic subject/closure/tombstone references rejected");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope({ retentionDays: 14 })), context), "retention_below_backup_expiry_buffer");
  assert.equal(s3.calls.put, 0);
  assert.equal(kms.calls.generate, 0);
  console.log("PASS insufficient retention rejected before encryption or storage");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  const event = makeEvent(await makeEnvelope());
  const first = await handler(event, context);
  const second = await handler(event, context);
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(s3.calls.put, 2, "each attempt uses an atomic conditional PutObject");
  assert.equal(s3.calls.head, 3, "HEAD is used only after a successful write or a known-existing 412");
  assert.equal(kms.calls.generate, 2);
  assert.equal(kms.calls.decrypt, 2);
  console.log("PASS repeated request is idempotent and authenticates the existing immutable object version");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope()), {
    invokedFunctionArn: "arn:aws:lambda:us-west-2:809379394707:function:other",
  }), "invoked_function_arn_not_allowlisted");
  assert.equal(s3.calls.put, 0);
  assert.equal(kms.calls.generate, 0);
  console.log("PASS wrong Lambda function identity rejected before encryption or storage");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({
    s3, kms, env: { ...env, EM_R42_MODE: "enabled" }, now: () => BASE_TIME,
  });
  await expectReject(handler(makeEvent(await makeEnvelope()), context), "worker_mode_not_synthetic_only");
  assert.equal(s3.calls.put, 0);
  assert.equal(kms.calls.generate, 0);
  console.log("PASS worker remains disabled unless exact synthetic-only mode is configured");
}

{
  const s3 = makeMemoryS3();
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  const event = makeEvent(await makeEnvelope());
  const first = await handler(event, context);
  const stored = s3.objects.get(R42_WORKER_BUCKET + "/" + first.objectKey);
  stored.body[0] ^= 1;
  await expectReject(handler(event, context), "stored_object_metadata_checksum_mismatch");
  console.log("PASS altered stored object rejected by independent versioned read-back checksum");
}

{
  const s3 = makeMemoryS3({ omitVersionId: true });
  const kms = makeMemoryKms();
  const handler = createR42RecoveryWorker({ s3, kms, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope()), context), "s3_put_object_version_id_missing");
  console.log("PASS missing S3 VersionId fails closed");
}

console.log("PASS all R42 staging recovery worker AES-256-GCM, immutable version, retention, idempotency and safety tests");
