import { createClient } from "npm:@supabase/supabase-js@2";
import { requireActiveGeaSession } from "../_shared/gea-session-guard.ts";
import {
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
  LEARNING_RECORD_CONSENT_POLICY_VERSION,
  LEARNING_RECORD_PURPOSE,
  UUID_PATTERN,
  sha256,
} from "../_shared/learning-evidence.js";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);
const CONSENT_COLUMNS = "id,user_id,actor_user_id,actor_type,decision,purpose,consent_policy_version,notice_sha256,eligibility_policy_version,eligibility_reference_id,idempotency_key,schema_version,created_at";

function allowedOrigin(origin: string | null) {
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && !url.port && url.hostname.endsWith(".hostingersite.com");
  } catch { return false; }
}
function headers(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}
function response(data: Record<string, unknown>, status: number, origin: string | null, requestId: string) {
  return new Response(JSON.stringify({ ...data, request_id: requestId }), { status, headers: headers(origin) });
}
function fail(error: string, code: string, status: number, origin: string | null, requestId: string) {
  return response({ ok: false, error, code }, status, origin, requestId);
}
function validHash(value: string) {
  return /^[0-9a-f]{64}$/i.test(value);
}

// This server-controlled deny bit is only a fail-safe for withdrawal. Consent
// itself remains governed by the append-only ledger, never by Auth metadata.
async function setConsentBlock(adminDb: any, userId: string, blocked: boolean) {
  const { data, error } = await adminDb.auth.admin.getUserById(userId);
  if (error || !data?.user) return { error: error || { code: "USER_NOT_FOUND" } };
  const appMetadata = {
    ...(data.user.app_metadata || {}),
    learning_record_consent_blocked: blocked,
  };
  const { error: updateError } = await adminDb.auth.admin.updateUserById(userId, {
    app_metadata: appMetadata,
  });
  return { error: updateError || null };
}

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return fail("Origin not allowed.", "ORIGIN_NOT_ALLOWED", 403, origin, requestId);
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return fail("Method not allowed.", "METHOD_NOT_ALLOWED", 405, origin, requestId);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail("Sign in to manage your learning-record permission.", "AUTH_REQUIRED", 401, origin, requestId);
  const idempotencyKey = (req.headers.get("Idempotency-Key") || "").trim();
  let raw = "";
  try { raw = await req.text(); } catch {
    return fail("Request body could not be read.", "INVALID_BODY", 400, origin, requestId);
  }
  if (raw.length > 4000) return fail("Request is too large.", "PAYLOAD_TOO_LARGE", 413, origin, requestId);
  let body: any;
  try { body = JSON.parse(raw); } catch {
    return fail("Invalid JSON.", "INVALID_JSON", 400, origin, requestId);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("Invalid request.", "INVALID_REQUEST", 400, origin, requestId);
  }
  const allowedKeys = new Set(["action", "confirmed", "policy_version", "notice_sha256"]);
  if (Object.keys(body).some(key => !allowedKeys.has(key))) {
    return fail("Unsupported request fields.", "INVALID_REQUEST_FIELDS", 400, origin, requestId);
  }
  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
  if (!["status", "grant", "withdraw"].includes(action)) {
    return fail("Unsupported consent action.", "INVALID_ACTION", 400, origin, requestId);
  }
  if (action !== "status" && !UUID_PATTERN.test(idempotencyKey)) {
    return fail("A valid Idempotency-Key is required.", "IDEMPOTENCY_KEY_REQUIRED", 400, origin, requestId);
  }

  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !serviceKey) {
    return fail("Consent service is not configured.", "SERVICE_CONFIG", 503, origin, requestId);
  }

  try {
    const adminDb = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await adminDb.auth.getUser(token);
    if (authError || !authData?.user) {
      return fail("Your session is invalid or expired.", "INVALID_SESSION", 401, origin, requestId);
    }
    const userId = authData.user.id;
    const sessionGate = await requireActiveGeaSession(adminDb, token, userId);
    if (!sessionGate.ok) {
      return fail(sessionGate.message, sessionGate.code, sessionGate.status, origin, requestId);
    }
    const { data: freshData, error: freshError } = await adminDb.auth.admin.getUserById(userId);
    if (freshError || !freshData?.user) {
      return fail("Your account eligibility could not be verified.", "ELIGIBILITY_LOOKUP_FAILED", 503, origin, requestId);
    }
    let user = freshData.user;
    const latest = await getLatestLearningRecordConsent(adminDb, user);
    if (latest.error) {
      console.error("Consent status lookup failed", { requestId, code: latest.error.code });
      return fail("Your learning-record permission could not be verified.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
    }

    if (action === "status") {
      const eligible = hasTrustedLearningRecordEligibility(user);
      const noticeText = Deno.env.get("LEARNING_RECORD_CONSENT_NOTICE_TEXT") || "";
      const configuredNoticeHash = (Deno.env.get("LEARNING_RECORD_CONSENT_NOTICE_SHA256") || "").trim().toLowerCase();
      const noticeTextHash = noticeText && noticeText.length <= 8000 ? await sha256(noticeText) : "";
      const consentAvailable = eligible
        && Deno.env.get("LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED") === "true"
        && validHash(configuredNoticeHash)
        && noticeTextHash === configuredNoticeHash;
      return response({
        ok: true,
        enabled: latest.enabled,
        decision: latest.event?.decision || "none",
        eligibility_verified: eligible,
        consent_available: consentAvailable,
        consent_notice_text: consentAvailable ? noticeText : undefined,
        consent_notice_sha256: consentAvailable ? configuredNoticeHash : undefined,
        consent_policy_version: consentAvailable ? LEARNING_RECORD_CONSENT_POLICY_VERSION : undefined,
        reason: user.app_metadata?.learning_record_consent_blocked === true
          ? "CONSENT_BLOCKED"
          : !eligible
            ? "ELIGIBILITY_NOT_VERIFIED"
            : latest.enabled ? "CONSENT_ACTIVE" : "CONSENT_NOT_ACTIVE",
      }, 200, origin, requestId);
    }

    const { data: priorRequest, error: priorError } = await adminDb
      .from("learning_record_consent_events")
      .select(CONSENT_COLUMNS)
      .eq("user_id", userId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (priorError) {
      console.error("Consent idempotency lookup failed", { requestId, code: priorError.code });
      return fail("Your consent request could not be verified.", "CONSENT_LOOKUP_FAILED", 503, origin, requestId);
    }
    if (priorRequest) {
      if (priorRequest.decision !== (action === "grant" ? "granted" : "withdrawn")) {
        return fail("This Idempotency-Key was already used for a different action.", "IDEMPOTENCY_KEY_REUSED", 409, origin, requestId);
      }
      if (action === "grant") {
        const suppliedNoticeHash = typeof body.notice_sha256 === "string" ? body.notice_sha256.trim().toLowerCase() : "";
        if (priorRequest.consent_policy_version !== body.policy_version
          || priorRequest.notice_sha256 !== suppliedNoticeHash
          || body.confirmed !== true) {
          return fail("This Idempotency-Key was reused with different consent details.", "IDEMPOTENCY_KEY_REUSED", 409, origin, requestId);
        }
      }
      if (action === "withdraw" && latest.event?.id === priorRequest.id
        && latest.event?.decision === "withdrawn"
        && user.app_metadata?.learning_record_consent_blocked !== true) {
        const blocked = await setConsentBlock(adminDb, userId, true);
        if (blocked.error) return fail("Withdrawal could not be confirmed. Please retry.", "CONSENT_WITHDRAWAL_BLOCK_FAILED", 503, origin, requestId);
        user.app_metadata = { ...(user.app_metadata || {}), learning_record_consent_blocked: true };
      }
      if (action === "grant" && latest.event?.id === priorRequest.id
        && latest.event?.decision === "granted"
        && user.app_metadata?.learning_record_consent_blocked === true) {
        const unblocked = await setConsentBlock(adminDb, userId, false);
        if (unblocked.error) return fail("Consent is recorded, but access remains disabled until the status update succeeds.", "CONSENT_RECORDED_BUT_DISABLED", 503, origin, requestId);
        const { data: refreshed, error: refreshError } = await adminDb.auth.admin.getUserById(userId);
        if (refreshError || !refreshed?.user) return fail("Consent is recorded, but access remains disabled until account status can be refreshed.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
        user = refreshed.user;
      }
      const replay = await getLatestLearningRecordConsent(adminDb, user);
      if (replay.error) return fail("Your learning-record permission could not be verified.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
      return response({ ok: true, replayed: true, enabled: replay.enabled, decision: replay.event?.decision || "none" }, 200, origin, requestId);
    }

    if (action === "grant") {
      if (Deno.env.get("LEARNING_RECORD_CONSENT_WORKFLOW_ENABLED") !== "true") {
        return fail("Consent enrollment has not been enabled by the administrator.", "CONSENT_ENROLLMENT_DISABLED", 503, origin, requestId);
      }
      if (!hasTrustedLearningRecordEligibility(user)) {
        return fail("This account has not completed the required eligibility checks.", "ELIGIBILITY_NOT_VERIFIED", 403, origin, requestId);
      }
      if (latest.enabled) {
        return response({ ok: true, enabled: true, already_enabled: true }, 200, origin, requestId);
      }
      const noticeText = Deno.env.get("LEARNING_RECORD_CONSENT_NOTICE_TEXT") || "";
      const expectedNoticeHash = (Deno.env.get("LEARNING_RECORD_CONSENT_NOTICE_SHA256") || "").trim().toLowerCase();
      const suppliedNoticeHash = typeof body.notice_sha256 === "string" ? body.notice_sha256.trim().toLowerCase() : "";
      const actualNoticeHash = noticeText && noticeText.length <= 8000 ? await sha256(noticeText) : "";
      if (!validHash(expectedNoticeHash) || actualNoticeHash !== expectedNoticeHash || suppliedNoticeHash !== expectedNoticeHash) {
        return fail("The approved consent notice is not configured or does not match.", "CONSENT_NOTICE_NOT_CONFIGURED", 503, origin, requestId);
      }
      if (body.confirmed !== true || body.policy_version !== LEARNING_RECORD_CONSENT_POLICY_VERSION) {
        return fail("Explicit consent to the current notice is required.", "CONSENT_CONFIRMATION_REQUIRED", 400, origin, requestId);
      }
      const event = {
        id: crypto.randomUUID(),
        user_id: userId,
        actor_user_id: userId,
        actor_type: "self",
        decision: "granted",
        purpose: LEARNING_RECORD_PURPOSE,
        consent_policy_version: LEARNING_RECORD_CONSENT_POLICY_VERSION,
        notice_sha256: expectedNoticeHash,
        eligibility_policy_version: user.app_metadata.learning_record_eligibility_policy_version,
        eligibility_reference_id: user.app_metadata.learning_record_eligibility_reference,
        idempotency_key: idempotencyKey,
        schema_version: 1,
      };
      const { error: insertError } = await adminDb
        .from("learning_record_consent_events")
        .insert(event);
      if (insertError) {
        console.error("Consent grant append failed", { requestId, code: insertError.code });
        return fail("Your consent could not be recorded. Learning records remain disabled.", "CONSENT_WRITE_FAILED", 503, origin, requestId);
      }
      const { data: refreshedAfterWrite, error: refreshAfterWriteError } = await adminDb.auth.admin.getUserById(userId);
      if (refreshAfterWriteError || !refreshedAfterWrite?.user) {
        return fail("Consent was recorded, but account status could not be refreshed. Please retry status.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
      }
      user = refreshedAfterWrite.user;
      let after = await getLatestLearningRecordConsent(adminDb, user);
      if (after.error) return fail("Consent was recorded but its status could not be verified. Please retry status.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
      if (after.event?.id === event.id && after.event?.decision === "granted"
        && user.app_metadata?.learning_record_consent_blocked === true) {
        const unblocked = await setConsentBlock(adminDb, userId, false);
        if (unblocked.error) {
          return response({
            ok: false, enabled: false, consent_recorded: true,
            error: "Consent is recorded, but access remains disabled until the account status update succeeds.",
            code: "CONSENT_RECORDED_BUT_DISABLED",
          }, 503, origin, requestId);
        }
        const { data: refreshed, error: refreshError } = await adminDb.auth.admin.getUserById(userId);
        if (refreshError || !refreshed?.user) {
          return fail("Consent is recorded, but its status could not be refreshed. Please retry status.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
        }
        user = refreshed.user;
        after = await getLatestLearningRecordConsent(adminDb, user);
        if (after.error) return fail("Consent is recorded but its status could not be verified. Please retry status.", "CONSENT_STATUS_UNAVAILABLE", 503, origin, requestId);
      }
      return response({ ok: true, enabled: after.enabled, decision: after.event?.decision || "none" }, 200, origin, requestId);
    }

    // Withdrawal does not depend on current eligibility or the current notice
    // hash. It is allowed for the authenticated owner whenever a grant exists.
    const latestEvent = latest.event;
    if (!latestEvent || latestEvent.decision !== "granted"
      || latestEvent.user_id !== userId || latestEvent.actor_user_id !== userId) {
      return response({ ok: true, enabled: false, already_withdrawn: true }, 200, origin, requestId);
    }
    if (user.app_metadata?.learning_record_consent_blocked !== true) {
      const blocked = await setConsentBlock(adminDb, userId, true);
      if (blocked.error) {
        console.error("Consent withdrawal safety block failed", { requestId });
        return fail("Withdrawal could not be confirmed. Please retry.", "CONSENT_WITHDRAWAL_BLOCK_FAILED", 503, origin, requestId);
      }
      user.app_metadata = { ...(user.app_metadata || {}), learning_record_consent_blocked: true };
    }
    const withdrawal = {
      user_id: userId,
      actor_user_id: userId,
      actor_type: "self",
      decision: "withdrawn",
      purpose: LEARNING_RECORD_PURPOSE,
      consent_policy_version: latestEvent.consent_policy_version,
      notice_sha256: latestEvent.notice_sha256,
      eligibility_policy_version: latestEvent.eligibility_policy_version,
      eligibility_reference_id: latestEvent.eligibility_reference_id,
      idempotency_key: idempotencyKey,
      schema_version: 1,
    };
    const { error: withdrawError } = await adminDb
      .from("learning_record_consent_events")
      .insert(withdrawal);
    if (withdrawError) {
      console.error("Consent withdrawal append failed", { requestId, code: withdrawError.code });
      return response({
        ok: false, enabled: false, access_disabled: true, consent_audit_recorded: false,
        error: "Access has been blocked, but the withdrawal audit event could not be recorded. Please retry or contact support.",
        code: "CONSENT_WITHDRAWAL_AUDIT_FAILED",
      }, 503, origin, requestId);
    }
    const after = await getLatestLearningRecordConsent(adminDb, user);
    if (after.error) {
      return response({
        ok: false, enabled: false, access_disabled: true, consent_audit_recorded: true,
        error: "Withdrawal was recorded and access is blocked, but the final status check failed. Please retry status.",
        code: "CONSENT_STATUS_UNAVAILABLE",
      }, 503, origin, requestId);
    }
    return response({ ok: true, enabled: false, access_disabled: true, decision: after.event?.decision || "withdrawn" }, 200, origin, requestId);
  } catch (error) {
    console.error("Learning-record consent request failed", { requestId, error: String(error).slice(0, 240) });
    return fail("Consent service temporarily unavailable.", "INTERNAL_ERROR", 500, origin, requestId);
  }
});
