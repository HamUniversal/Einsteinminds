import { createClient } from "npm:@supabase/supabase-js@2";
import {
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
} from "../_shared/learning-evidence.js";
import { prepareR42UniversalEvidenceEvent } from "../_shared/r42-universal-evidence-adapter.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPAQUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

function safeText(value: unknown, max = 160): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function allowedOrigin(origin: string | null): boolean {
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" && !parsed.port && parsed.hostname.endsWith(".hostingersite.com");
  } catch {
    return false;
  }
}
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(item => canonicalJson(item)).join(",") + "]";
  const record = value as Record<string, unknown>;
  return "{" + Object.keys(record).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalJson(record[key])
  ).join(",") + "}";
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
function response(
  data: Record<string, unknown>,
  status: number,
  origin: string | null,
  requestId: string,
): Response {
  return new Response(JSON.stringify({ ...data, request_id: requestId }), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
function fail(
  message: string,
  code: string,
  status: number,
  origin: string | null,
  requestId: string,
): Response {
  return response({ ok: false, error: message, code }, status, origin, requestId);
}

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return fail("Origin not allowed.", "ORIGIN_NOT_ALLOWED", 403, origin, requestId);
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: {
      "Access-Control-Allow-Origin": origin || "https://einsteinminds.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    },
  });
  if (req.method !== "POST") return fail("Method not allowed.", "METHOD_NOT_ALLOWED", 405, origin, requestId);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail("Sign in to manage institutional learning-evidence disclosure.", "AUTH_REQUIRED", 401, origin, requestId);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    let publicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (!publicKey) {
      try {
        publicKey = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || "";
      } catch {
        publicKey = "";
      }
    }
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !publicKey || !serviceKey) {
      return fail("The disclosure service is not configured.", "SERVICE_CONFIG", 503, origin, requestId);
    }

    // Verify the bearer JWT before any service-role operation. The request
    // body never supplies a subject identifier.
    const userDb = createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: authData, error: authError } = await userDb.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      return fail("Your session is invalid or expired.", "INVALID_SESSION", 401, origin, requestId);
    }
    const userId = authData.user.id;

    const raw = await req.text();
    if (raw.length > 8000) return fail("Request is too large.", "PAYLOAD_TOO_LARGE", 413, origin, requestId);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail("Invalid JSON.", "INVALID_JSON", 400, origin, requestId);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return fail("A JSON object is required.", "INVALID_REQUEST", 400, origin, requestId);
    }
    const input = body as Record<string, unknown>;
    const action = safeText(input.action, 24).toLowerCase();
    if (!["notice", "status", "grant", "withdraw", "prepare"].includes(action)) {
      return fail("Unsupported disclosure action.", "INVALID_ACTION", 400, origin, requestId);
    }

    const serviceDb = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: freshData, error: freshError } = await serviceDb.auth.admin.getUserById(userId);
    if (freshError || !freshData?.user) {
      return fail("Your current account status could not be verified.", "ACCOUNT_LOOKUP_FAILED", 503, origin, requestId);
    }
    const freshUser = freshData.user;
    const tenantRef = safeText(input.tenant_ref);
    if (!OPAQUE_PATTERN.test(tenantRef)) {
      return fail("A valid tenant reference is required.", "INVALID_TENANT_REF", 400, origin, requestId);
    }

    if (action === "notice") {
      if (Object.keys(input).some(key => !["action", "tenant_ref"].includes(key))) {
        return fail("Unsupported request fields.", "INVALID_REQUEST_FIELDS", 400, origin, requestId);
      }
      const { data, error } = await serviceDb.rpc("get_learning_evidence_disclosure_notice_v1", {
        p_tenant_ref: tenantRef,
      });
      if (error) {
        console.error("Disclosure notice lookup failed", { requestId, code: error.code });
        return fail("The approved disclosure notice could not be verified.", "DISCLOSURE_NOTICE_FAILED", 503, origin, requestId);
      }
      const notice = data && typeof data === "object" ? data as Record<string, unknown> : {};
      if (notice.ok !== true) {
        return response({ ok: false, notice: null, reason_code: notice.reason_code || "NO_APPROVED_DISCLOSURE_NOTICE" }, 404, origin, requestId);
      }
      const noticeText = typeof notice.noticeText === "string" ? notice.noticeText : "";
      const noticeHash = safeText(notice.noticeSha256, 64).toLowerCase();
      if (!OPAQUE_PATTERN.test(safeText(notice.sourcePolicyRef))
        || !SEMVER_PATTERN.test(safeText(notice.policyVersion, 24))
        || noticeText.length < 1 || noticeText.length > 20000 || !SHA256_PATTERN.test(noticeHash)
        || await sha256Hex(noticeText) !== noticeHash) {
        console.error("Approved disclosure notice failed integrity verification", { requestId });
        return fail("The approved disclosure notice failed its integrity check.", "DISCLOSURE_NOTICE_INTEGRITY_FAILED", 503, origin, requestId);
      }
      return response({ ok: true, notice: { ...notice, noticeText, noticeSha256: noticeHash } }, 200, origin, requestId);
    }

    if (action === "status") {
      if (Object.keys(input).some(key => !["action", "tenant_ref"].includes(key))) {
        return fail("Unsupported request fields.", "INVALID_REQUEST_FIELDS", 400, origin, requestId);
      }
      const { data, error } = await serviceDb.rpc("get_learning_evidence_disclosure_status_v1", {
        p_user_id: userId,
        p_tenant_ref: tenantRef,
      });
      if (error) {
        console.error("Disclosure status lookup failed", { requestId, code: error.code });
        return fail("Disclosure status could not be verified.", "DISCLOSURE_STATUS_FAILED", 503, origin, requestId);
      }
      return response({ ok: true, disclosure: data }, 200, origin, requestId);
    }

    if (action === "grant" || action === "withdraw") {
      const allowedKeys = action === "grant"
        ? ["action", "tenant_ref", "policy_ref", "policy_version", "notice_sha256"]
        : ["action", "tenant_ref"];
      if (Object.keys(input).some(key => !allowedKeys.includes(key))) {
        return fail("Unsupported request fields.", "INVALID_REQUEST_FIELDS", 400, origin, requestId);
      }
      const idempotencyKey = (req.headers.get("Idempotency-Key") || "").trim();
      if (!UUID_PATTERN.test(idempotencyKey)) {
        return fail("A valid Idempotency-Key is required.", "IDEMPOTENCY_KEY_REQUIRED", 400, origin, requestId);
      }

      const decision = action === "grant" ? "granted" : "withdrawn";
      let policyRef = "";
      let policyVersion = "";
      let noticeSha256 = "";
      if (action === "grant") {
        policyRef = safeText(input.policy_ref);
        policyVersion = safeText(input.policy_version, 24);
        noticeSha256 = safeText(input.notice_sha256, 64).toLowerCase();
        if (!OPAQUE_PATTERN.test(policyRef) || !SEMVER_PATTERN.test(policyVersion)
          || !SHA256_PATTERN.test(noticeSha256)) {
          return fail("The disclosure policy reference is invalid.", "INVALID_DISCLOSURE_POLICY", 400, origin, requestId);
        }
        const { data: approvedNoticeData, error: approvedNoticeError } = await serviceDb.rpc(
          "get_learning_evidence_disclosure_notice_v1",
          { p_tenant_ref: tenantRef },
        );
        if (approvedNoticeError) {
          return fail("The approved disclosure notice could not be verified.", "DISCLOSURE_NOTICE_FAILED", 503, origin, requestId);
        }
        const approvedNotice = approvedNoticeData && typeof approvedNoticeData === "object"
          ? approvedNoticeData as Record<string, unknown>
          : {};
        const approvedNoticeText = typeof approvedNotice.noticeText === "string"
          ? approvedNotice.noticeText
          : "";
        const calculatedNoticeHash = approvedNoticeText.length >= 1 && approvedNoticeText.length <= 20000
          ? await sha256Hex(approvedNoticeText)
          : "";
        if (approvedNotice.ok !== true
          || approvedNotice.sourcePolicyRef !== policyRef
          || approvedNotice.policyVersion !== policyVersion
          || approvedNotice.noticeSha256 !== noticeSha256
          || calculatedNoticeHash !== noticeSha256) {
          return fail("The grant must match the exact current approved notice shown to the learner.", "DISCLOSURE_NOTICE_MISMATCH", 409, origin, requestId);
        }
        const consentState = await getLatestLearningRecordConsent(serviceDb, freshUser);
        if (!consentState.enabled) {
          return fail("Current learner-controlled collection consent and eligibility are required first.", "COLLECTION_CONSENT_REQUIRED", 403, origin, requestId);
        }
      }

      const { data, error } = await serviceDb.rpc("append_learning_evidence_disclosure_decision_v1", {
        p_user_id: userId,
        p_tenant_ref: tenantRef,
        p_decision: decision,
        p_policy_ref: action === "grant" ? policyRef : null,
        p_policy_version: action === "grant" ? policyVersion : null,
        p_notice_sha256: action === "grant" ? noticeSha256 : null,
        p_idempotency_key: idempotencyKey,
        p_correlation_ref: requestId,
      });
      if (error) {
        console.error("Disclosure decision write failed", { requestId, code: error.code });
        return fail("The disclosure decision could not be safely recorded.", "DISCLOSURE_WRITE_FAILED", 503, origin, requestId);
      }
      const result = data && typeof data === "object" ? data as Record<string, unknown> : {};
      const status = result.ok === true ? 200 : 403;
      return response({ ok: result.ok === true, disclosure: result }, status, origin, requestId);
    }

    if (Object.keys(input).some(key => !["action", "tenant_ref", "event_id"].includes(key))) {
      return fail("Unsupported request fields.", "INVALID_REQUEST_FIELDS", 400, origin, requestId);
    }
    const eventId = safeText(input.event_id, 36);
    if (!UUID_PATTERN.test(eventId)) {
      return fail("A valid source event reference is required.", "INVALID_EVENT_REF", 400, origin, requestId);
    }

    const consentState = await getLatestLearningRecordConsent(serviceDb, freshUser);
    if (!consentState.enabled || !hasTrustedLearningRecordEligibility(freshUser)) {
      return response({
        ok: true,
        status: "held",
        reasonCodes: ["collection_consent_or_eligibility_not_current"],
        event: null,
      }, 200, origin, requestId);
    }

    const { data, error } = await serviceDb.rpc("resolve_r42_universal_evidence_inputs_v1", {
      p_user_id: userId,
      p_event_id: eventId,
      p_tenant_ref: tenantRef,
    });
    if (error) {
      console.error("Universal evidence preflight lookup failed", { requestId, code: error.code });
      return fail("Universal evidence eligibility could not be verified.", "EVIDENCE_PREFLIGHT_FAILED", 503, origin, requestId);
    }
    if (!data || data.found !== true) {
      return response({ ok: true, status: "held", reasonCodes: ["source_event_not_found"], event: null }, 200, origin, requestId);
    }

    const domainPack = data.domainPack && typeof data.domainPack === "object"
      ? data.domainPack
      : null;
    const domainPackHash = safeText(data.domainPackSha256, 64).toLowerCase();
    if (!domainPack || !SHA256_PATTERN.test(domainPackHash)
      || await sha256Hex(canonicalJson(domainPack)) !== domainPackHash) {
      return response({
        ok: true,
        status: "held",
        reasonCodes: ["domain_pack_manifest_integrity_invalid"],
        event: null,
      }, 200, origin, requestId);
    }

    const resolvedPolicy = data.purposePolicyMapping && typeof data.purposePolicyMapping === "object"
      ? data.purposePolicyMapping as Record<string, unknown>
      : {};
    const resolvedDisclosure = data.tenantDisclosure && typeof data.tenantDisclosure === "object"
      ? data.tenantDisclosure as Record<string, unknown>
      : {};
    const resolvedNoticeText = typeof resolvedPolicy.noticeText === "string"
      ? resolvedPolicy.noticeText
      : "";
    const resolvedNoticeHash = safeText(resolvedPolicy.noticeSha256, 64).toLowerCase();
    if (resolvedNoticeText.length < 1 || resolvedNoticeText.length > 20000
      || !SHA256_PATTERN.test(resolvedNoticeHash)
      || resolvedNoticeHash !== safeText(resolvedDisclosure.notice_sha256, 64).toLowerCase()
      || await sha256Hex(resolvedNoticeText) !== resolvedNoticeHash) {
      return response({
        ok: true,
        status: "held",
        reasonCodes: ["disclosure_notice_integrity_invalid"],
        event: null,
      }, 200, origin, requestId);
    }

    if (typeof data.projectionEventId !== "string" || !UUID_PATTERN.test(data.projectionEventId)) {
      console.error("Tenant-scoped projection ID gate failed", {
        requestId,
        checks: data.projectionChecks && typeof data.projectionChecks === "object"
          ? data.projectionChecks
          : null,
      });
    }

    const prepared = prepareR42UniversalEvidenceEvent({
      projectionEventId: data.projectionEventId,
      sourceEvent: data.sourceEvent,
      consentDecision: {
        ...data.consentDecision,
        eligibilityVerified: hasTrustedLearningRecordEligibility(freshUser),
      },
      identityMapping: data.identityMapping,
      tenantAuthority: data.tenantAuthority,
      tenantDisclosure: data.tenantDisclosure,
      domainPack: data.domainPack,
      competencyMapping: data.competencyMapping,
      purposePolicyMapping: data.purposePolicyMapping,
      tutorProvenance: data.tutorProvenance,
    });
    return response({
      ok: prepared.status === "ready",
      status: prepared.status,
      reasonCodes: prepared.reasonCodes,
      event: prepared.event,
    }, 200, origin, requestId);
  } catch (error) {
    console.error("Institutional evidence disclosure request failed", {
      requestId,
      error: String(error).slice(0, 180),
    });
    return fail("The disclosure request could not be completed safely.", "DISCLOSURE_UNAVAILABLE", 503, origin, requestId);
  }
});
