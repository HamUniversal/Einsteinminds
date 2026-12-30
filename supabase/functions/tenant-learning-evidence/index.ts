import { createClient } from "npm:@supabase/supabase-js@2";
import { requireActiveGeaSession } from "../_shared/gea-session-guard.ts";
import {
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
  safeText,
  UUID_PATTERN,
} from "../_shared/learning-evidence.js";
import { prepareR42UniversalEvidenceEvent } from "../_shared/r42-universal-evidence-adapter.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);
const OPAQUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;

function allowedOrigin(origin: string | null): boolean {
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" && !parsed.port
      && parsed.hostname.endsWith(".hostingersite.com");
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
      "Access-Control-Allow-Origin": origin && allowedOrigin(origin)
        ? origin
        : "https://einsteinminds.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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
function emptyResult(origin: string | null, requestId: string): Response {
  // No source count, hold reason or account identifier is returned. A missing
  // share, withdrawn disclosure or unmappable event is indistinguishable here.
  return response({ ok: true, schema_version: "1.1.0", items: [] }, 200, origin, requestId);
}

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) {
    return fail("Origin not allowed.", "ORIGIN_NOT_ALLOWED", 403, origin, requestId);
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin || "https://einsteinminds.com",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (req.method !== "POST") {
    return fail("Method not allowed.", "METHOD_NOT_ALLOWED", 405, origin, requestId);
  }

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail("Sign in to view assigned learning evidence.", "AUTH_REQUIRED", 401, origin, requestId);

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
      return fail("The institutional evidence service is not configured.", "SERVICE_CONFIG", 503, origin, requestId);
    }

    const authDb = createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: authData, error: authError } = await authDb.auth.getUser(token);
    if (authError || !authData?.user) {
      return fail("Your session is invalid or expired.", "INVALID_SESSION", 401, origin, requestId);
    }
    const actorUserId = authData.user.id;

    const raw = await req.text();
    if (raw.length > 4000) return fail("Request is too large.", "PAYLOAD_TOO_LARGE", 413, origin, requestId);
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
    if (safeText(input.action, 24).toLowerCase() !== "list"
      || Object.keys(input).some(key => !["action", "tenant_ref", "learner_ref", "limit"].includes(key))) {
      return fail("Unsupported institutional evidence request.", "INVALID_REQUEST_FIELDS", 400, origin, requestId);
    }

    const tenantRef = safeText(input.tenant_ref);
    const learnerRef = safeText(input.learner_ref);
    const requestedLimit = input.limit === undefined ? 25 : input.limit;
    if (!OPAQUE_PATTERN.test(tenantRef) || !OPAQUE_PATTERN.test(learnerRef)
      || !Number.isInteger(requestedLimit) || (requestedLimit as number) < 1
      || (requestedLimit as number) > 50) {
      return fail("A valid tenant, assigned learner reference and page limit are required.", "INVALID_REQUEST", 400, origin, requestId);
    }

    const serviceDb = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const sessionGate = await requireActiveGeaSession(serviceDb, token, actorUserId);
    if (!sessionGate.ok) {
      return fail(sessionGate.message, sessionGate.code, sessionGate.status, origin, requestId);
    }

    // This RPC performs the current teacher/educator capability check for the
    // exact tenant + learner pseudonym before returning any internal source refs.
    const { data: sourceData, error: sourceError } = await serviceDb.rpc(
      "resolve_tenant_assigned_evidence_sources_v1",
      {
        p_actor_user_id: actorUserId,
        p_tenant_ref: tenantRef,
        p_learner_ref: learnerRef,
        p_limit: requestedLimit,
      },
    );
    if (sourceError) {
      console.error("Assigned evidence authorization failed", { requestId, code: sourceError.code });
      return fail("Assigned learner access could not be verified.", "ASSIGNED_ACCESS_UNAVAILABLE", 503, origin, requestId);
    }
    if (!sourceData || sourceData.ok !== true || sourceData.found !== true
      || !UUID_PATTERN.test(String(sourceData.sourceUserId || ""))) {
      return response({ ok: false, error: "The requested learner is not available to this account.", code: "LEARNER_NOT_ACCESSIBLE" }, 404, origin, requestId);
    }
    if (!Array.isArray(sourceData.events)) {
      return fail("The evidence source could not be verified.", "EVIDENCE_SOURCE_INVALID", 503, origin, requestId);
    }

    const { data: learnerAuthData, error: learnerAuthError } =
      await serviceDb.auth.admin.getUserById(sourceData.sourceUserId);
    const learner = learnerAuthData?.user;
    if (learnerAuthError || !learner
      || !hasTrustedLearningRecordEligibility(learner)) {
      return emptyResult(origin, requestId);
    }
    const consentState = await getLatestLearningRecordConsent(serviceDb, learner);
    if (consentState.error) {
      console.error("Learner collection-consent lookup failed", { requestId, code: consentState.error.code });
      return fail("The learner's sharing eligibility could not be verified.", "LEARNER_CONSENT_UNAVAILABLE", 503, origin, requestId);
    }
    if (!consentState.enabled) return emptyResult(origin, requestId);

    const items: Record<string, unknown>[] = [];
    for (const candidate of sourceData.events as unknown[]) {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
      const source = candidate as Record<string, unknown>;
      const eventId = safeText(source.eventId, 36);
      if (!UUID_PATTERN.test(eventId)) {
        return fail("An evidence reference failed validation.", "EVIDENCE_SOURCE_INVALID", 503, origin, requestId);
      }

      const { data, error } = await serviceDb.rpc("resolve_r42_universal_evidence_inputs_v1", {
        p_user_id: learner.id,
        p_event_id: eventId,
        p_tenant_ref: tenantRef,
      });
      if (error) {
        console.error("Assigned evidence resolution failed", { requestId, code: error.code });
        return fail("The learner's shared evidence could not be verified.", "EVIDENCE_RESOLUTION_UNAVAILABLE", 503, origin, requestId);
      }
      if (!data || data.found !== true) continue;

      const pack = data.domainPack && typeof data.domainPack === "object" ? data.domainPack : null;
      const packHash = safeText(data.domainPackSha256, 64).toLowerCase();
      if (!pack || !SHA256_PATTERN.test(packHash)
        || await sha256Hex(canonicalJson(pack)) !== packHash) {
        continue;
      }
      const disclosure = data.tenantDisclosure && typeof data.tenantDisclosure === "object"
        ? data.tenantDisclosure as Record<string, unknown>
        : {};
      const policy = data.purposePolicyMapping && typeof data.purposePolicyMapping === "object"
        ? data.purposePolicyMapping as Record<string, unknown>
        : {};
      const noticeText = typeof policy.noticeText === "string" ? policy.noticeText : "";
      const noticeHash = safeText(policy.noticeSha256, 64).toLowerCase();
      if (policy.tenantRef !== tenantRef || disclosure.tenant_ref !== tenantRef
        || noticeText.length < 1 || noticeText.length > 20000
        || !SHA256_PATTERN.test(noticeHash)
        || noticeHash !== safeText(disclosure.notice_sha256, 64).toLowerCase()
        || await sha256Hex(noticeText) !== noticeHash) {
        continue;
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
          eligibilityVerified: hasTrustedLearningRecordEligibility(learner),
        },
        identityMapping: data.identityMapping,
        tenantAuthority: data.tenantAuthority,
        tenantDisclosure: data.tenantDisclosure,
        domainPack: data.domainPack,
        competencyMapping: data.competencyMapping,
        purposePolicyMapping: data.purposePolicyMapping,
        tutorProvenance: data.tutorProvenance,
      });
      if (prepared.status === "ready" && prepared.event) items.push(prepared.event);
    }

    // Revalidate all mutable permissions immediately before delivery so a
    // teacher revocation or learner withdrawal during a multi-event read wins.
    const { data: finalLearnerData, error: finalLearnerError } =
      await serviceDb.auth.admin.getUserById(learner.id);
    if (finalLearnerError || !finalLearnerData?.user
      || !hasTrustedLearningRecordEligibility(finalLearnerData.user)) {
      return emptyResult(origin, requestId);
    }
    const finalConsent = await getLatestLearningRecordConsent(serviceDb, finalLearnerData.user);
    if (finalConsent.error) {
      console.error("Final learner consent recheck failed", { requestId, code: finalConsent.error.code });
      return fail("The learner's latest sharing permission could not be verified.", "LEARNER_CONSENT_UNAVAILABLE", 503, origin, requestId);
    }
    if (!finalConsent.enabled) return emptyResult(origin, requestId);

    const [finalDisclosure, finalAuthority] = await Promise.all([
      serviceDb.rpc("get_learning_evidence_disclosure_status_v1", {
        p_user_id: learner.id,
        p_tenant_ref: tenantRef,
      }),
      serviceDb.rpc("authorize_tenant_capability_v1", {
        p_subject_user_id: actorUserId,
        p_tenant_ref: tenantRef,
        p_capability: "learning.evidence.read.assigned",
        p_scope_type: "learner",
        p_resource_ref: learnerRef,
        p_correlation_ref: requestId,
      }),
    ]);
    if (finalDisclosure.error || finalAuthority.error) {
      console.error("Final assigned evidence permission recheck failed", {
        requestId,
        disclosureCode: finalDisclosure.error?.code,
        authorityCode: finalAuthority.error?.code,
      });
      return fail("The latest assigned-evidence permissions could not be verified.", "FINAL_AUTHORIZATION_UNAVAILABLE", 503, origin, requestId);
    }
    if (finalDisclosure.data?.decision !== "granted") return emptyResult(origin, requestId);
    if (finalAuthority.data?.allowed !== true) {
      return response({ ok: false, error: "The requested learner is not available to this account.", code: "LEARNER_NOT_ACCESSIBLE" }, 404, origin, requestId);
    }

    return response({
      ok: true,
      schema_version: "1.1.0",
      items,
    }, 200, origin, requestId);
  } catch (error) {
    console.error("Institutional learning evidence request failed", {
      requestId,
      error: String(error).slice(0, 180),
    });
    return fail("The institutional evidence request could not be completed safely.", "EVIDENCE_UNAVAILABLE", 503, origin, requestId);
  }
});
