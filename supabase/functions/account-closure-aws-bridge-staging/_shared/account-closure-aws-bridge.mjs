/**
 * Private R42 staging bridge: synthetic Supabase Auth -> scoped broker JWT -> AWS STS -> one Lambda.
 * No AWS access keys are stored in Supabase. STS credentials live only in memory.
 */
import { verifyTombstoneEnvelopeV2 } from "./account-tombstone-envelope-v2.mjs";

const PROJECT_REF = "vtxgzbpywzfsxuqrbcfn";
const REGION = "us-west-2";
const ROLE_ARN = "arn:aws:iam::809379394707:role/EinsteinMindsR42BridgeRuntimeRole";
const AWS_BROKER_SUBJECT = "0bc9586a-2981-4b2e-9659-bcfc3af2d766";
const FUNCTION_ARN = "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker";
const BUCKET = "einsteinminds-r42-recovery-809379394707-us-west-2";
const MAX_BODY_BYTES = 16 * 1024;
const MIN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* request already rejected */ }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function base64UrlJson(segment) {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(atob(padded));
}

function inspectSupabaseAccessToken(token, { issuer, now }) {
  if (typeof token !== "string" || token.length > 8192) throw new Error("identity_token_invalid");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("identity_token_invalid");
  const header = base64UrlJson(parts[0]);
  const claims = base64UrlJson(parts[1]);
  if (header?.alg !== "RS256" || typeof header?.kid !== "string" || header.kid.length < 1) {
    throw new Error("identity_token_rs256_required");
  }
  if (claims?.iss !== issuer ||
      claims?.aud !== "authenticated" ||
      claims?.role !== "authenticated" ||
      !UUID.test(claims?.sub || "") ||
      !Number.isInteger(claims?.exp) ||
      !Number.isInteger(claims?.iat) ||
      claims.exp < now + 30 ||
      claims.iat > now + 60) {
    throw new Error("identity_token_claims_invalid");
  }
  return claims;
}

function opaqueReference(value, prefix) {
  return typeof value === "string" &&
    new RegExp("^" + prefix + "_[A-Za-z0-9_-]{12,96}$").test(value);
}

function syntheticReference(value, prefix) {
  return typeof value === "string" && value.startsWith(prefix + "_synth_") &&
    value.length >= prefix.length + 19 && value.length <= 112;
}

function assertSyntheticEnvelope(envelope, nowMs) {
  if (!(verifyTombstoneEnvelopeV2 instanceof Function)) throw new Error("envelope_verifier_unavailable");
  if (!syntheticReference(envelope.tombstoneRef, "tmb") ||
      !opaqueReference(envelope.closureRef, "clo") ||
      !opaqueReference(envelope.subjectRef, "sub") ||
      !opaqueReference(envelope.backupInventoryEvidenceRef, "evd") ||
      !Array.isArray(envelope.backupSnapshotRefs) ||
      envelope.backupSnapshotRefs.some(ref => !opaqueReference(ref, "snap")) ||
      !Array.isArray(envelope.categoryDispositions) ||
      envelope.categoryDispositions.length !== 22 ||
      envelope.categoryDispositions.some(item => !opaqueReference(item?.evidenceRef, "evd"))) {
    throw new Error("synthetic_tombstone_references_required");
  }
  const retentionMs = Date.parse(envelope.retentionUntil);
  if (!Number.isFinite(retentionMs) || retentionMs < nowMs + MIN_RETENTION_MS) {
    throw new Error("retention_below_minimum");
  }
  if (!HASH.test(envelope.integritySha256 || "")) throw new Error("envelope_integrity_digest_required");
}

function validateWorkerResult(result, envelope) {
  if (!isRecord(result) ||
      result.ok !== true ||
      result.mode !== "synthetic-only" ||
      result.provider !== "aws-s3-object-lock" ||
      result.scope !== "synthetic-staging-only" ||
      result.region !== REGION ||
      result.bucketName !== BUCKET ||
      result.objectKey !== "staging/tombstones/" + envelope.tombstoneRef + ".json" ||
      typeof result.objectVersionId !== "string" ||
      result.objectVersionId.length === 0 ||
      result.objectVersionId === "null" ||
      result.encryptionAlgorithm !== "AES-256-GCM" ||
      result.encryptionKeyRef !== "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c" ||
      !HASH.test(result.ciphertextSha256 || "") ||
      !HASH.test(result.envelopeSha256 || "") ||
      !HASH.test(result.objectSha256 || "") ||
      result.immutableStorageVerified !== true ||
      result.readbackVerified !== true ||
      result.objectLockMode !== "COMPLIANCE" ||
      !Number.isInteger(result.categoryCount) ||
      result.categoryCount !== 22 ||
      result.personalDataFieldsStored !== 0 ||
      result.providerCalls !== 0 ||
      result.authDeletionCalls !== 0) {
    throw new Error("aws_worker_result_failed_verification");
  }
  const actualRetention = Date.parse(result.retentionUntil);
  if (!Number.isFinite(actualRetention) || actualRetention < Date.parse(envelope.retentionUntil)) {
    throw new Error("aws_worker_retention_readback_failed");
  }
  return Object.freeze({
    provider: result.provider,
    scope: result.scope,
    region: result.region,
    bucketName: result.bucketName,
    objectKey: result.objectKey,
    objectVersionId: result.objectVersionId,
    encryptionAlgorithm: result.encryptionAlgorithm,
    encryptionKeyRef: result.encryptionKeyRef,
    ciphertextSha256: result.ciphertextSha256,
    envelopeSha256: result.envelopeSha256,
    objectSha256: result.objectSha256,
    immutableStorageVerified: true,
    readbackVerified: true,
    objectLockMode: result.objectLockMode,
    retentionUntil: result.retentionUntil,
    categoryCount: result.categoryCount,
    personalDataFieldsStored: 0,
    providerCalls: 0,
    authDeletionCalls: 0,
    duplicate: result.duplicate === true,
  });
}

export function createAccountClosureAwsBridgeHandler(dependencies = {}) {
  const env = typeof dependencies.env === "function" ? dependencies.env : () => undefined;
  const verifyClosureIdentity = dependencies.verifyClosureIdentity;
  const mintAwsBrokerToken = dependencies.mintAwsBrokerToken;
  const assumeRoleWithWebIdentity = dependencies.assumeRoleWithWebIdentity;
  const invokeRecoveryWorker = dependencies.invokeRecoveryWorker;
  const completeTombstonePublish = dependencies.completeTombstonePublish;

  return async function handleAccountClosureAwsBridge(request) {
    if (request.method !== "POST") return response({ error: "method_not_allowed" }, 405);
    const url = env("SUPABASE_URL") || "";
    let projectUrl;
    try { projectUrl = new URL(url); } catch { return response({ error: "bridge_not_configured" }, 503); }
    if (projectUrl.protocol !== "https:" ||
        projectUrl.hostname !== PROJECT_REF + ".supabase.co" ||
        projectUrl.pathname !== "/") {
      return response({ error: "acceptance_project_required" }, 404);
    }

    const expectedSubject = env("R42_AWS_OIDC_SUBJECT") || "";
    if (expectedSubject !== AWS_BROKER_SUBJECT ||
        typeof verifyClosureIdentity !== "function" ||
        typeof mintAwsBrokerToken !== "function" ||
        typeof assumeRoleWithWebIdentity !== "function" ||
        typeof invokeRecoveryWorker !== "function" ||
        typeof completeTombstonePublish !== "function") {
      return response({ error: "bridge_not_configured" }, 503);
    }

    // Supabase's Edge Gateway verifies this user's JWT before the request
    // reaches the function. AWS STS uses a separate, short-lived Einstein Minds
    // broker JWT minted server-side from the service-only signing key.
    const authorization = request.headers.get("Authorization") || "";
    const bearerParts = authorization.split(" ");
    const accessToken = bearerParts.length === 2 && bearerParts[0] === "Bearer" ? bearerParts[1] : "";
    let identityClaims;
    try {
      identityClaims = inspectSupabaseAccessToken(accessToken, {
        issuer: projectUrl.origin + "/auth/v1",
        now: Math.floor(Date.now() / 1000),
      });
    } catch {
      return response({ error: "synthetic_identity_required" }, 401);
    }

    let body;
    try {
      const declaredLength = Number(request.headers.get("Content-Length") || "0");
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        return response({ error: "request_too_large" }, 413);
      }
      body = JSON.parse(await readBody(request));
    } catch (error) {
      return response({
        error: error?.message === "request_too_large" ? "request_too_large" : "invalid_json",
      }, error?.message === "request_too_large" ? 413 : 400);
    }

    if (!isRecord(body) ||
        Object.keys(body).sort().join(",") !== "action,closureId,envelope,outboxId,outboxVersion,payloadSha256,requestId,workerRef" ||
        body.action !== "publish_synthetic_tombstone" ||
        typeof body.requestId !== "string" ||
        !/^req_synth_[A-Za-z0-9_-]{12,96}$/.test(body.requestId) ||
        typeof body.closureId !== "string" ||
        !/^clo_[A-Za-z0-9_-]{12,96}$/.test(body.closureId) ||
        typeof body.outboxId !== "string" ||
        !/^out_[A-Za-z0-9_-]{12,96}$/.test(body.outboxId) ||
        typeof body.workerRef !== "string" ||
        !/^worker_[A-Za-z0-9_-]{12,96}$/.test(body.workerRef) ||
        !Number.isSafeInteger(body.outboxVersion) || body.outboxVersion < 1 ||
        typeof body.payloadSha256 !== "string" || !HASH.test(body.payloadSha256) ||
        !isRecord(body.envelope) ||
        body.envelope.closureRef !== body.closureId ||
        !opaqueReference(body.envelope.subjectRef, "sub") ||
        !syntheticReference(body.envelope.tombstoneRef, "tmb")) {
      return response({ error: "invalid_bridge_request" }, 400);
    }

    // Bind the caller to this exact closure and its internal subject reference.
    // The verifier checks Supabase Auth and the service-role-only closure context;
    // only confirmed @example.invalid synthetic test identities are accepted.
    let closureIdentityVerified = false;
    try {
      closureIdentityVerified = await verifyClosureIdentity({
        accessToken,
        authUserId: identityClaims.sub,
        closureId: body.closureId,
        subjectRef: body.envelope.subjectRef,
      }) === true;
    } catch {
      closureIdentityVerified = false;
    }
    if (!closureIdentityVerified) {
      return response({ error: "synthetic_identity_required" }, 403);
    }

    let failureStage = "envelope_verification";
    try {
      const verifiedEnvelope = await verifyTombstoneEnvelopeV2(body.envelope);
      if (!verifiedEnvelope) return response({ error: "tombstone_envelope_verification_failed" }, 409);

      failureStage = "synthetic_envelope_assertion";
      assertSyntheticEnvelope(body.envelope, Date.now());

      failureStage = "aws_broker_token_mint";
      const brokerToken = await mintAwsBrokerToken({
        issuer: "https://www.einsteinminds.com",
        audience: "r42-acceptance-bridge",
        subject: expectedSubject,
        lifetimeSeconds: 300,
      });
      if (typeof brokerToken !== "string" || brokerToken.length < 100 || brokerToken.length > 8192) {
        throw new Error("aws_broker_token_invalid");
      }

      failureStage = "aws_sts_assume_role";
      const sessionName = "emr42-" + crypto.randomUUID().replaceAll("-", "").slice(0, 30);
      const credentials = await assumeRoleWithWebIdentity({
        roleArn: ROLE_ARN,
        webIdentityToken: brokerToken,
        roleSessionName: sessionName,
        durationSeconds: 900,
      });
      if (!isRecord(credentials) ||
          typeof credentials.accessKeyId !== "string" ||
          typeof credentials.secretAccessKey !== "string" ||
          typeof credentials.sessionToken !== "string" ||
          !(credentials.expiration instanceof Date) ||
          credentials.expiration.getTime() <= Date.now()) {
        return response({ error: "runtime_federation_failed" }, 503);
      }

      failureStage = "aws_lambda_invoke";
      const event = {
        mode: "synthetic-only",
        operation: "publish_synthetic_tombstone",
        requestId: body.requestId,
        envelope: body.envelope,
      };
      const invocation = await invokeRecoveryWorker({
        functionArn: FUNCTION_ARN,
        credentials,
        event,
      });
      if (!isRecord(invocation) ||
          invocation.statusCode !== 200 ||
          invocation.functionError != null) {
        return response({ error: "aws_worker_invocation_failed" }, 502);
      }

      failureStage = "aws_worker_result_verification";
      let workerResult = invocation.payload;
      if (workerResult instanceof Uint8Array) {
        workerResult = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(workerResult));
      } else if (typeof workerResult === "string") {
        workerResult = JSON.parse(workerResult);
      }
      const verified = validateWorkerResult(workerResult, body.envelope);

      failureStage = "supabase_receipt_persistence";
      const evidenceBody = Object.freeze({
        ...verified,
        closureRef: body.closureId,
        subjectRef: body.envelope.subjectRef,
        tombstoneRef: body.envelope.tombstoneRef,
        requestId: body.requestId,
        payloadSha256: body.payloadSha256,
      });
      const persisted = await completeTombstonePublish({
        closureId: body.closureId,
        outboxId: body.outboxId,
        expectedVersion: body.outboxVersion,
        workerRef: body.workerRef,
        subjectRef: body.envelope.subjectRef,
        tombstoneRef: body.envelope.tombstoneRef,
        evidenceBody,
      });
      const receipt = Array.isArray(persisted) ? persisted[0] : persisted;
      if (!isRecord(receipt) ||
          !/^evd_[A-Za-z0-9_-]{12,96}$/.test(receipt.evidenceRef || "") ||
          !HASH.test(receipt.evidenceSha256 || "") ||
          receipt.tombstoneRef !== body.envelope.tombstoneRef ||
          receipt.verified !== true) {
        throw new Error("supabase_tombstone_receipt_unverified");
      }
      return response({
        ok: true,
        result: verified,
        databaseReceipt: {
          evidenceRef: receipt.evidenceRef,
          evidenceSha256: receipt.evidenceSha256,
          tombstoneRef: receipt.tombstoneRef,
          verified: true,
          duplicate: receipt.duplicate === true,
        },
      });
    } catch {
      // Log only a fixed stage label. Never log the JWT, envelope, credentials,
      // AWS SDK exception text, request body, or any user/provider data.
      console.error(JSON.stringify({
        event: "r42_bridge_internal_failure",
        stage: failureStage,
      }));
      return response({ error: "runtime_federation_or_storage_verification_failed" }, 502);
    }
  };
}
