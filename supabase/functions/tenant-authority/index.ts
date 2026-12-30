import { createClient } from "npm:@supabase/supabase-js@2";
import { requireActiveGeaSession } from "../_shared/gea-session-guard.ts";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:5173",
  "http://localhost:8888",
  "http://127.0.0.1:5173",
]);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPAQUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;
const ROLE_KEYS = new Set(["learner", "educator", "tenant_admin", "integration_admin", "records_steward"]);
const SCOPE_TYPES = new Set(["tenant", "course", "class", "learner", "integration"]);
const TENANT_TYPES = new Set(["school", "district", "higher_education", "training_provider", "employer", "workforce_agency"]);
const VERIFICATION_METHODS = new Set(["institutional_idp", "signed_roster", "verified_admin_invitation", "manual_review"]);
const CAPABILITY_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_-]*){1,5}$/;

function safeText(value: unknown, max = 160): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function allowedOrigin(origin: string | null): boolean {
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && !url.port && url.hostname.endsWith(".hostingersite.com");
  } catch {
    return false;
  }
}
function headers(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}
function respond(data: Record<string, unknown>, status: number, origin: string | null, requestId: string) {
  return new Response(JSON.stringify({ ...data, request_id: requestId }), {
    status,
    headers: headers(origin),
  });
}
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function onlyKeys(body: Record<string, unknown>, keys: string[]): boolean {
  const allowed = new Set(["action", ...keys]);
  return Object.keys(body).every(key => allowed.has(key));
}
function opaque(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_PATTERN.test(value);
}
function stringArray(value: unknown, maxItems = 100): value is string[] {
  return Array.isArray(value)
    && value.length > 0
    && value.length <= maxItems
    && value.every(item => opaque(item))
    && new Set(value).size === value.length;
}
function failRpc(error: { code?: string } | null, requestId: string, origin: string | null) {
  console.error("Tenant authority RPC failed", { requestId, code: error?.code || "UNKNOWN" });
  const rejected = error?.code === "23514" || error?.code === "23505" || error?.code === "42501" || error?.code === "22P02";
  return respond({
    ok: false,
    code: rejected ? "AUTHORITY_REQUEST_REJECTED" : "AUTHORITY_SERVICE_UNAVAILABLE",
    error: rejected ? "The authority request did not pass server validation." : "The authority service is temporarily unavailable.",
  }, rejected ? 409 : 503, origin, requestId);
}

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("Origin");

  if (!allowedOrigin(origin)) {
    return respond({ ok: false, error: "Origin not allowed.", code: "ORIGIN_NOT_ALLOWED" }, 403, origin, requestId);
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") {
    return respond({ ok: false, error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, origin, requestId);
  }

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return respond({ ok: false, error: "Sign in to continue.", code: "AUTH_REQUIRED" }, 401, origin, requestId);
  }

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
      return respond({ ok: false, error: "The authority service is not configured.", code: "SERVICE_CONFIG" }, 503, origin, requestId);
    }

    const authDb = createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: authData, error: authError } = await authDb.auth.getUser(token);
    if (authError || !authData.user) {
      return respond({ ok: false, error: "Your session is invalid or expired.", code: "INVALID_SESSION" }, 401, origin, requestId);
    }
    const userId = authData.user.id;

    const raw = await req.text();
    if (raw.length > 10000) {
      return respond({ ok: false, error: "Request is too large.", code: "PAYLOAD_TOO_LARGE" }, 413, origin, requestId);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return respond({ ok: false, error: "Invalid JSON.", code: "INVALID_JSON" }, 400, origin, requestId);
    }
    if (!isObject(body)) {
      return respond({ ok: false, error: "A JSON object is required.", code: "INVALID_REQUEST" }, 400, origin, requestId);
    }

    const action = safeText(body.action, 32).toLowerCase();
    const serviceDb = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const sessionGate = await requireActiveGeaSession(serviceDb, token, userId);
    if (!sessionGate.ok) {
      return respond({ ok: false, error: sessionGate.message, code: sessionGate.code }, sessionGate.status, origin, requestId);
    }

    if (action === "authorize") {
      if (!onlyKeys(body, ["tenant_ref", "capability", "scope_type", "resource_ref"])) {
        return respond({ ok: false, error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin, requestId);
      }
      const tenantRef = safeText(body.tenant_ref);
      const capability = safeText(body.capability, 120);
      const scopeType = safeText(body.scope_type, 24);
      const resourceRef = safeText(body.resource_ref);
      if (!opaque(tenantRef) || !CAPABILITY_PATTERN.test(capability)
        || !SCOPE_TYPES.has(scopeType) || !opaque(resourceRef)
        || (scopeType === "tenant" && resourceRef !== tenantRef)) {
        return respond({ ok: false, error: "The authorization request is invalid.", code: "INVALID_AUTHORIZATION_REQUEST" }, 400, origin, requestId);
      }

      const { data, error } = await serviceDb.rpc("authorize_tenant_capability_v1", {
        p_subject_user_id: userId,
        p_tenant_ref: tenantRef,
        p_capability: capability,
        p_scope_type: scopeType,
        p_resource_ref: resourceRef,
        p_correlation_ref: requestId,
      });
      if (error) return failRpc(error, requestId, origin);
      if (!isObject(data)) {
        return respond({ ok: false, error: "The authority service returned an invalid decision.", code: "INVALID_AUTHORITY_RESPONSE" }, 503, origin, requestId);
      }
      return respond(data, 200, origin, requestId);
    }

    if (action === "provision_tenant") {
      if (!onlyKeys(body, ["tenant_type", "display_name", "jurisdiction", "policy_version", "idempotency_key"])) {
        return respond({ ok: false, error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin, requestId);
      }
      const tenantType = safeText(body.tenant_type, 32);
      const displayName = safeText(body.display_name, 160);
      const jurisdiction = safeText(body.jurisdiction, 120);
      const policyVersion = safeText(body.policy_version, 24);
      const idempotencyKey = safeText(body.idempotency_key, 36);
      if (!TENANT_TYPES.has(tenantType) || displayName.length < 1 || jurisdiction.length < 2
        || !/^\d+\.\d+\.\d+$/.test(policyVersion) || !UUID_PATTERN.test(idempotencyKey)) {
        return respond({ ok: false, error: "The tenant request is invalid.", code: "INVALID_TENANT_REQUEST" }, 400, origin, requestId);
      }
      const { data, error } = await serviceDb.rpc("provision_tenant_v1", {
        p_actor_user_id: userId,
        p_tenant_type: tenantType,
        p_display_name: displayName,
        p_jurisdiction: jurisdiction,
        p_policy_version: policyVersion,
        p_idempotency_key: idempotencyKey,
        p_correlation_ref: requestId,
      });
      if (error) return failRpc(error, requestId, origin);
      const result = isObject(data) ? data : { ok: false, reason_code: "invalid_response" };
      const status = result.ok === true ? 201 : 403;
      return respond(result, status, origin, requestId);
    }

    if (action === "verify_tenant") {
      if (!onlyKeys(body, ["tenant_ref", "verification_method", "verification_ref"])) {
        return respond({ ok: false, error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin, requestId);
      }
      const tenantRef = safeText(body.tenant_ref);
      const method = safeText(body.verification_method, 40);
      const verificationRef = safeText(body.verification_ref);
      if (!opaque(tenantRef) || !VERIFICATION_METHODS.has(method) || !opaque(verificationRef)) {
        return respond({ ok: false, error: "The verification request is invalid.", code: "INVALID_VERIFICATION_REQUEST" }, 400, origin, requestId);
      }
      const { data, error } = await serviceDb.rpc("verify_tenant_v1", {
        p_actor_user_id: userId,
        p_tenant_ref: tenantRef,
        p_verification_method: method,
        p_verification_ref: verificationRef,
        p_correlation_ref: requestId,
      });
      if (error) return failRpc(error, requestId, origin);
      const result = isObject(data) ? data : { ok: false, reason_code: "invalid_response" };
      return respond(result, result.ok === true ? 200 : 403, origin, requestId);
    }

    if (action === "issue_role_grant") {
      if (!onlyKeys(body, ["target_user_id", "tenant_ref", "role_key", "scope_type", "resource_refs", "capabilities", "verification_ref", "idempotency_key", "expires_at"])) {
        return respond({ ok: false, error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin, requestId);
      }
      const targetUserId = safeText(body.target_user_id, 36);
      const tenantRef = safeText(body.tenant_ref);
      const roleKey = safeText(body.role_key, 32);
      const scopeType = safeText(body.scope_type, 24);
      const resourceRefs = body.resource_refs;
      const capabilities = body.capabilities;
      const verificationRef = safeText(body.verification_ref);
      const idempotencyKey = safeText(body.idempotency_key, 36);
      const expiresAt = safeText(body.expires_at, 40);
      const expiryTime = Date.parse(expiresAt);
      if (!UUID_PATTERN.test(targetUserId) || !opaque(tenantRef)
        || !ROLE_KEYS.has(roleKey) || !SCOPE_TYPES.has(scopeType)
        || !stringArray(resourceRefs) || !stringArray(capabilities, 40)
        || !opaque(verificationRef) || !UUID_PATTERN.test(idempotencyKey)
        || !Number.isFinite(expiryTime) || expiryTime <= Date.now()) {
        return respond({ ok: false, error: "The role grant request is invalid.", code: "INVALID_ROLE_GRANT_REQUEST" }, 400, origin, requestId);
      }
      if (scopeType === "tenant" && (resourceRefs.length !== 1 || resourceRefs[0] !== tenantRef)) {
        return respond({ ok: false, error: "Tenant scope must name only the selected tenant.", code: "INVALID_ROLE_GRANT_SCOPE" }, 400, origin, requestId);
      }
      const { data, error } = await serviceDb.rpc("issue_tenant_role_grant_v1", {
        p_actor_user_id: userId,
        p_target_user_id: targetUserId,
        p_tenant_ref: tenantRef,
        p_role_key: roleKey,
        p_scope_type: scopeType,
        p_resource_refs: resourceRefs,
        p_capabilities: capabilities,
        p_verification_ref: verificationRef,
        p_idempotency_key: idempotencyKey,
        p_expires_at: new Date(expiryTime).toISOString(),
        p_correlation_ref: requestId,
      });
      if (error) return failRpc(error, requestId, origin);
      const result = isObject(data) ? data : { ok: false, reason_code: "invalid_response" };
      return respond(result, result.ok === true ? 201 : 403, origin, requestId);
    }

    if (action === "revoke_role_grant") {
      if (!onlyKeys(body, ["tenant_ref", "grant_id"])) {
        return respond({ ok: false, error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin, requestId);
      }
      const tenantRef = safeText(body.tenant_ref);
      const grantId = safeText(body.grant_id, 36);
      if (!opaque(tenantRef) || !UUID_PATTERN.test(grantId)) {
        return respond({ ok: false, error: "The revocation request is invalid.", code: "INVALID_REVOCATION_REQUEST" }, 400, origin, requestId);
      }
      const { data, error } = await serviceDb.rpc("revoke_tenant_role_grant_v1", {
        p_actor_user_id: userId,
        p_tenant_ref: tenantRef,
        p_grant_id: grantId,
        p_correlation_ref: requestId,
      });
      if (error) return failRpc(error, requestId, origin);
      const result = isObject(data) ? data : { ok: false, reason_code: "invalid_response" };
      return respond(result, result.ok === true ? 200 : 403, origin, requestId);
    }

    return respond({ ok: false, error: "Unsupported tenant authority action.", code: "INVALID_ACTION" }, 400, origin, requestId);
  } catch (error) {
    console.error("Tenant authority request failed", {
      requestId,
      error: error instanceof Error ? error.name : "UnknownError",
    });
    return respond({ ok: false, error: "Tenant authority request failed.", code: "INTERNAL_ERROR" }, 500, origin, requestId);
  }
});
