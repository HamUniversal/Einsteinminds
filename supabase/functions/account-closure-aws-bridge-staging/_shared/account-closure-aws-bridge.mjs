/**
 * Private R42 staging bridge: Supabase Auth RS256 -> AWS STS -> one Lambda.
 * No AWS access keys are stored in Supabase. STS credentials live only in memory.
 */
import { verifyTombstoneEnvelopeV2 } from "../../_shared/account-tombstone-envelope-v2.mjs";

const PROJECT_REF = "vtxgzbpywzfsxuqrbcfn";
const REGION = "us-west-2";
const ROLE_ARN = "arn:aws:iam::809379394707:role/EinsteinMindsR42BridgeRuntimeRole";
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

function secureEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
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

function inspectSupabaseAccessToken(token, { issuer, subject, now }) {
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
      claims?.sub !== subject ||
      !Number.isInteger(claims?.exp) ||
      !Number.isInteger(claims?.iat) ||
      claims.exp < now + 30 ||
      claims.iat > now + 60) {
    throw new Error("identity_token_claims_invalid");
  }
  return claims;
}

function syntheticReference(value, prefix) {
  return typeof value === "string" && value.startsWith(prefix + "_synth_") &&
    value.length >= prefix.length + 19 && value.length <= 112;
}

function assertSyntheticEnvelope(envelope, nowMs) {
  if (!(verifyTombstoneEnvelopeV2 instanceof Function)) throw new Error("envelope_verifier_unavailable");
  if (!syntheticReference(envelope.tombstoneRef, "tmb") ||
      !syntheticReference(envelope.closureRef, "clo") ||
      !syntheticReference(envelope.subjectRef, "sub") ||
      !syntheticReference(envelope.backupInventoryEvidenceRef, "evd") ||
      !Array.isArray(envelope.backupSnapshotRefs) ||
      envelope.backupSnapshotRefs.length < 1 ||
      envelope.backupSnapshotRefs.some(ref => !syntheticReference(ref, "snap")) ||
      !Array.isArray(envelope.categoryDispositions) ||
      envelope.categoryDispositions.length !== 22 ||
      envelope.categoryDispositions.some(item => !syntheticReference(item?.evidenceRef, "evd"))) {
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
  const fetchFn = dependencies.fetchFn || globalThis.fetch;
  const assumeRoleWithWebIdentity = dependencies.assumeRoleWithWebIdentity;
  const invokeRecoveryWorker = dependencies.invokeRecoveryWorker;

  return async function handleAccountClosureAwsBridge(request) {
    if (request.method !== "POST") return response({ error: "method_not_allowed" }, 405);
    const serviceRoleKey = env("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!serviceRoleKey ||
        !secureEqual(request.headers.get("Authorization") || "", "Bearer " + serviceRoleKey)) {
      return response({ error: "service_authorization_required" }, 401);
    }

    const url = env("SUPABASE_URL") || "";
    let projectUrl;
    try { projectUrl = new URL(url); } catch { return response({ error: "bridge_not_configured" }, 503); }
    if (projectUrl.protocol !== "https:" ||
        projectUrl.hostname !== PROJECT_REF + ".supabase.co" ||
        projectUrl.pathname !== "/") {
      return response({ error: "acceptance_project_required" }, 404);
    }

    const anonKey = env("SUPABASE_ANON_KEY") || "";
    const identityEmail = env("R42_AWS_OIDC_EMAIL") || "";
    const identityPassword = env("R42_AWS_OIDC_PASSWORD") || "";
    const expectedSubject = env("R42_AWS_OIDC_SUBJECT") || "";
    if (!anonKey || !identityEmail.toLowerCase().endsWith("@example.invalid") ||
        !identityPassword || !UUID.test(expectedSubject) ||
        typeof fetchFn !== "function" ||
        typeof assumeRoleWithWebIdentity !== "function" ||
        typeof invokeRecoveryWorker !== "function") {
      return response({ error: "bridge_not_configured" }, 503);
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
        Object.keys(body).sort().join(",") !== "action,envelope,requestId" ||
        body.action !== "publish_synthetic_tombstone" ||
        typeof body.requestId !== "string" ||
        !/^req_synth_[A-Za-z0-9_-]{12,96}$/.test(body.requestId) ||
        !isRecord(body.envelope)) {
      return response({ error: "invalid_bridge_request" }, 400);
    }

    try {
      const verifiedEnvelope = await verifyTombstoneEnvelopeV2(body.envelope);
      if (!verifiedEnvelope) return response({ error: "tombstone_envelope_verification_failed" }, 409);
      assertSyntheticEnvelope(body.envelope, Date.now());

      const tokenResponse = await fetchFn(
        projectUrl.origin + "/auth/v1/token?grant_type=password",
        {
          method: "POST",
          headers: {
            "apikey": anonKey,
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
          body: JSON.stringify({ email: identityEmail, password: identityPassword }),
        },
      );
      if (!tokenResponse?.ok) return response({ error: "runtime_identity_login_failed" }, 503);
      const tokenBody = await tokenResponse.json();
      const accessToken = tokenBody?.access_token;
      inspectSupabaseAccessToken(accessToken, {
        issuer: projectUrl.origin + "/auth/v1",
        subject: expectedSubject,
        now: Math.floor(Date.now() / 1000),
      });

      const sessionName = "emr42-" + crypto.randomUUID().replaceAll("-", "").slice(0, 30);
      const credentials = await assumeRoleWithWebIdentity({
        roleArn: ROLE_ARN,
        webIdentityToken: accessToken,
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
      let workerResult = invocation.payload;
      if (workerResult instanceof Uint8Array) {
        workerResult = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(workerResult));
      } else if (typeof workerResult === "string") {
        workerResult = JSON.parse(workerResult);
      }
      const verified = validateWorkerResult(workerResult, body.envelope);
      return response({ ok: true, result: verified });
    } catch {
      return response({ error: "runtime_federation_or_storage_verification_failed" }, 502);
    }
  };
}
