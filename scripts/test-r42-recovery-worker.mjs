import assert from "node:assert/strict";
import { createR42RecoveryWorker, R42_WORKER_FUNCTION_ARN, R42_WORKER_BUCKET, R42_WORKER_KMS_KEY_ARN, R42_WORKER_LOCK_DAYS } from "../aws/lambda/r42-recovery-worker/worker.mjs";
import { ACCOUNT_CLOSURE_CATEGORY_KEYS_V2, createTombstoneEnvelopeV2 } from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

const BASE_TIME = Date.parse("2026-12-20T00:00:00.000Z");
const opaque = (prefix, synthetic = true) => prefix + (synthetic ? "_synth_" : "_fixture_") + "0123456789abcdef";
const env = {
  EM_R42_MODE: "synthetic-only",
  EM_R42_BUCKET: R42_WORKER_BUCKET,
  EM_R42_KMS_KEY_ARN: R42_WORKER_KMS_KEY_ARN,
  AWS_REGION: "us-west-2",
};
const context = { invokedFunctionArn: R42_WORKER_FUNCTION_ARN };

async function makeEnvelope({ synthetic = true, retentionDays = 14 } = {}) {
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

function makeMemoryS3(now = () => BASE_TIME) {
  const objects = new Map();
  const calls = { put: 0, head: 0, get: 0 };
  return {
    calls,
    objects,
    async headObject({ Bucket, Key }) {
      calls.head++;
      const stored = objects.get(Bucket + "/" + Key);
      if (!stored) {
        const error = new Error("NotFound");
        error.name = "NotFound";
        error.$metadata = { httpStatusCode: 404 };
        throw error;
      }
      return {
        ServerSideEncryption: "aws:kms",
        SSEKMSKeyId: R42_WORKER_KMS_KEY_ARN,
        ObjectLockMode: "COMPLIANCE",
        ObjectLockRetainUntilDate: stored.retainUntil,
      };
    },
    async putObject(input) {
      calls.put++;
      assert.equal(input.Bucket, R42_WORKER_BUCKET);
      assert.ok(input.Key.startsWith("staging/synthetic/"));
      assert.equal(input.ServerSideEncryption, "aws:kms");
      assert.equal(input.SSEKMSKeyId, R42_WORKER_KMS_KEY_ARN);
      assert.equal(input.IfNoneMatch, "*");
      const id = input.Bucket + "/" + input.Key;
      if (objects.has(id)) {
        const error = new Error("PreconditionFailed");
        error.name = "PreconditionFailed";
        error.$metadata = { httpStatusCode: 412 };
        throw error;
      }
      objects.set(id, {
        body: Buffer.from(input.Body),
        retainUntil: new Date(now() + R42_WORKER_LOCK_DAYS * 86400000),
      });
      return {};
    },
    async getObject({ Bucket, Key }) {
      calls.get++;
      const stored = objects.get(Bucket + "/" + Key);
      if (!stored) throw new Error("NoSuchKey");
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
  const handler = createR42RecoveryWorker({ s3, env, now: () => BASE_TIME });
  const result = await handler(makeEvent(await makeEnvelope()), context);
  assert.equal(result.ok, true);
  assert.equal(result.mode, "synthetic-only");
  assert.equal(result.categoryCount, 22);
  assert.equal(result.personalDataFieldsStored, 0);
  assert.equal(result.providerCalls, 0);
  assert.equal(result.authDeletionCalls, 0);
  assert.equal(result.objectLockMode, "COMPLIANCE");
  assert.ok(result.objectKey.startsWith("staging/synthetic/"));
  assert.equal(s3.calls.put, 1);
  assert.equal(s3.calls.get, 1);
  console.log("PASS synthetic envelope stored with SSE-KMS, COMPLIANCE retention, and read-back checksum");
}

{
  const s3 = makeMemoryS3();
  const handler = createR42RecoveryWorker({ s3, env, now: () => BASE_TIME });
  const event = makeEvent(await makeEnvelope());
  event.envelope = JSON.parse(JSON.stringify(event.envelope));
  event.envelope.integritySha256 = "0".repeat(64);
  await expectReject(handler(event, context), "tombstone_envelope_v2_invalid");
  assert.equal(s3.calls.put, 0);
  console.log("PASS tampered envelope rejected before storage");
}

{
  const s3 = makeMemoryS3();
  const handler = createR42RecoveryWorker({ s3, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope({ synthetic: false })), context), "synthetic_reference_required");
  assert.equal(s3.calls.put, 0);
  console.log("PASS non-synthetic subject/closure/tombstone references rejected");
}

{
  const s3 = makeMemoryS3();
  const handler = createR42RecoveryWorker({ s3, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope({ retentionDays: 45 })), context), "retention_exceeds_verified_staging_bucket_default");
  assert.equal(s3.calls.put, 0);
  console.log("PASS retention beyond the bucket's verified 30-day default rejected before storage");
}

{
  const s3 = makeMemoryS3();
  const handler = createR42RecoveryWorker({ s3, env, now: () => BASE_TIME });
  const event = makeEvent(await makeEnvelope());
  const first = await handler(event, context);
  const second = await handler(event, context);
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(s3.calls.put, 1);
  console.log("PASS repeated request is idempotent and does not overwrite the locked object");
}

{
  const s3 = makeMemoryS3();
  const handler = createR42RecoveryWorker({ s3, env, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope()), { invokedFunctionArn: "arn:aws:lambda:us-west-2:809379394707:function:other" }), "invoked_function_arn_not_allowlisted");
  assert.equal(s3.calls.put, 0);
  console.log("PASS wrong Lambda function identity rejected before storage");
}

{
  const s3 = makeMemoryS3();
  const handler = createR42RecoveryWorker({ s3, env: { ...env, EM_R42_MODE: "enabled" }, now: () => BASE_TIME });
  await expectReject(handler(makeEvent(await makeEnvelope()), context), "worker_mode_not_synthetic_only");
  assert.equal(s3.calls.put, 0);
  console.log("PASS worker remains disabled unless exact synthetic-only mode is configured");
}

console.log("PASS all R42 staging recovery worker synthetic tests");
