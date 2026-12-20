import { verifyTombstoneEnvelopeV2 } from "../../../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

export const R42_WORKER_ACCOUNT = "809379394707";
export const R42_WORKER_REGION = "us-west-2";
export const R42_WORKER_BUCKET = "einsteinminds-r42-recovery-809379394707-us-west-2";
export const R42_WORKER_KMS_KEY_ARN = "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";
export const R42_WORKER_FUNCTION_ARN = "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker";
export const R42_WORKER_LOCK_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const SHA256 = /^[a-f0-9]{64}$/;
const EVENT_KEYS = new Set(["mode", "operation", "requestId", "envelope"]);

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

function readObjectBytes(output) {
  if (output?.Body && typeof output.Body.transformToByteArray === "function") {
    return output.Body.transformToByteArray().then(value => Buffer.from(value));
  }
  if (Buffer.isBuffer(output?.Body)) return Promise.resolve(output.Body);
  if (output?.Body instanceof Uint8Array) return Promise.resolve(Buffer.from(output.Body));
  if (typeof output?.Body === "string") return Promise.resolve(Buffer.from(output.Body, "utf8"));
  return Promise.reject(new Error("s3_readback_body_missing"));
}

function sha256Hex(bytes) {
  return globalThis.crypto.subtle.digest("SHA-256", bytes).then(digest =>
    Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
  );
}

function objectNotFound(error) {
  return error?.name === "NotFound" ||
    error?.name === "NoSuchKey" ||
    error?.$metadata?.httpStatusCode === 404;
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

async function readAndVerifyStoredObject({ s3, bucket, key, expectedBody, expectedSha256, expectedRetentionMs }) {
  const head = await s3.headObject({ Bucket: bucket, Key: key });
  if (head.ServerSideEncryption !== "aws:kms" ||
      head.SSEKMSKeyId !== R42_WORKER_KMS_KEY_ARN ||
      head.ObjectLockMode !== "COMPLIANCE" ||
      !(head.ObjectLockRetainUntilDate instanceof Date) ||
      head.ObjectLockRetainUntilDate.getTime() < expectedRetentionMs) {
    fail("stored_object_security_postcondition_failed");
  }

  const stored = await s3.getObject({ Bucket: bucket, Key: key });
  const bytes = await readObjectBytes(stored);
  const actualSha256 = await sha256Hex(bytes);
  if (actualSha256 !== expectedSha256 || !bytes.equals(expectedBody)) {
    fail("stored_object_readback_checksum_mismatch");
  }

  return {
    sha256: actualSha256,
    retentionMode: head.ObjectLockMode,
    retainUntil: head.ObjectLockRetainUntilDate.toISOString(),
  };
}

export function createR42RecoveryWorker({ s3, env = process.env, now = () => Date.now() } = {}) {
  if (!s3 || typeof s3.headObject !== "function" ||
      typeof s3.getObject !== "function" || typeof s3.putObject !== "function") {
    throw new TypeError("r42_worker_s3_adapter_required");
  }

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
    if (Buffer.byteLength(serialized, "utf8") > 64 * 1024) fail("worker_event_too_large");
    if (!(await verifyTombstoneEnvelopeV2(event.envelope))) fail("tombstone_envelope_v2_invalid");
    assertSyntheticEnvelope(event.envelope);

    const currentTime = now();
    const retentionMs = Date.parse(event.envelope.retentionUntil);
    if (!Number.isFinite(retentionMs) || retentionMs <= currentTime ||
        retentionMs > currentTime + R42_WORKER_LOCK_DAYS * DAY_MS) {
      fail("retention_exceeds_verified_staging_bucket_default");
    }

    const bucket = R42_WORKER_BUCKET;
    const key = "staging/synthetic/" + event.envelope.tombstoneRef + ".json";
    const body = Buffer.from(JSON.stringify(event.envelope), "utf8");
    const bodySha256 = await sha256Hex(body);
    const expectedRetentionMs = retentionMs;

    let exists = false;
    try {
      await s3.headObject({ Bucket: bucket, Key: key });
      exists = true;
    } catch (error) {
      if (!objectNotFound(error)) throw error;
    }

    if (!exists) {
      try {
        await s3.putObject({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: "application/json",
          ServerSideEncryption: "aws:kms",
          SSEKMSKeyId: R42_WORKER_KMS_KEY_ARN,
          IfNoneMatch: "*",
          Metadata: {
            sha256: bodySha256,
            request_id_sha256: await sha256Hex(Buffer.from(event.requestId, "utf8")),
          },
        });
      } catch (error) {
        if (!preconditionFailed(error)) throw error;
      }
    }

    const verified = await readAndVerifyStoredObject({
      s3, bucket, key, expectedBody: body,
      expectedSha256: bodySha256, expectedRetentionMs,
    });

    return Object.freeze({
      ok: true,
      mode: "synthetic-only",
      duplicate: exists,
      bucket,
      objectKey: key,
      sha256: verified.sha256,
      encryption: "aws:kms",
      kmsKeyArn: R42_WORKER_KMS_KEY_ARN,
      objectLockMode: verified.retentionMode,
      retainUntil: verified.retainUntil,
      categoryCount: 22,
      personalDataFieldsStored: 0,
      providerCalls: 0,
      authDeletionCalls: 0,
    });
  };
}
