import { createClient } from "npm:@supabase/supabase-js@2";
import {
  normalizeAgeStatus,
  normalizeJurisdiction,
  normalizeWidgetStatus,
  trustedWidgetUrl,
  verifyWebhookSignature,
} from "../_shared/kid-age-assurance.mjs";

const PROJECT_URL = "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const SESSION_TABLE = "kid_age_assurance_sessions";
const EVENT_TABLE = "kid_age_assurance_events";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_ORIGINS = new Set([
  "https://just-darkgray-otter-89.hostingersite.com",
  "https://deploy-preview-42--einsteinminds.netlify.app",
  "http://localhost:8888",
]);

function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin)
      ? origin
      : "https://just-darkgray-otter-89.hostingersite.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}

function reply(body: Record<string, unknown>, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify({ ok: status >= 200 && status < 300, ...body }), {
    status,
    headers: corsHeaders(origin),
  });
}

function apiBase() {
  const mode = (Deno.env.get("KID_API_MODE") || "").trim().toLowerCase();
  if (mode === "test") return "https://game-api.test.k-id.com/api/v1";
  if (mode === "live") return "https://game-api.k-id.com/api/v1";
  return "";
}

function providerConfigured() {
  return !!apiBase() && !!Deno.env.get("KID_API_KEY");
}

function getSupabaseConfig() {
  const url = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    (() => {
      try {
        return String(JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || "");
      } catch {
        return "";
      }
    })();
  return { url, serviceKey, publicKey };
}

function adminClient() {
  const { url, serviceKey } = getSupabaseConfig();
  if (url !== PROJECT_URL || !serviceKey) throw new Error("SERVICE_CONFIG");
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function authenticatedUser(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("AUTH_REQUIRED");
  const { url, publicKey } = getSupabaseConfig();
  if (url !== PROJECT_URL || !publicKey) throw new Error("SERVICE_CONFIG");
  const auth = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data?.user) throw new Error("INVALID_SESSION");
  return data.user;
}

async function kidRequest(path: string, init: RequestInit = {}) {
  const base = apiBase();
  const apiKey = Deno.env.get("KID_API_KEY") || "";
  if (!base || !apiKey) throw new Error("KID_PROVIDER_NOT_CONFIGURED");
  const response = await fetch(base + path, {
    ...init,
    headers: {
      "Authorization": "Bearer " + apiKey,
      "Accept": "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(12000),
  });
  const text = await response.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("KID_PROVIDER_INVALID_RESPONSE");
  }
  if (!response.ok) {
    if (path.startsWith("/session/get") && response.status === 400 && data?.error === "NOT_FOUND") {
      throw new Error("KID_SESSION_NOT_FOUND");
    }
    console.error("k-ID API request failed.", { status: response.status, code: String(data?.error || "PROVIDER_ERROR").slice(0, 80) });
    throw new Error("KID_PROVIDER_REQUEST_FAILED");
  }
  return data;
}

function cleanString(value: unknown, max = 120) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, max) : "";
}

async function statusForUser(db: any, userId: string, origin: string | null) {
  const { data: row, error } = await db.from(SESSION_TABLE)
    .select("id,status,age_status,guardian_flow_status,jurisdiction,widget_id,widget_url,session_id,created_at,last_provider_poll_at,verified_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("KID_SESSION_LOOKUP_FAILED");
  if (!row) return reply({ status: "not_started", age_status: null, guardian_flow_status: "unknown", provider_configured: providerConfigured() }, 200, origin);
  if (!providerConfigured()) {
    return reply({
      status: row.status,
      age_status: row.age_status,
      guardian_flow_status: row.guardian_flow_status,
      jurisdiction: row.jurisdiction,
      verified_at: row.verified_at,
      provider_configured: false,
      widget_url: row.widget_url,
    }, 200, origin);
  }

  const lastPoll = row.last_provider_poll_at ? Date.parse(row.last_provider_poll_at) : 0;
  if (Number.isFinite(lastPoll) && Date.now() - lastPoll < 30000) {
    return reply({
      status: row.status,
      age_status: row.age_status,
      guardian_flow_status: row.guardian_flow_status,
      jurisdiction: row.jurisdiction,
      verified_at: row.verified_at,
      provider_configured: true,
      widget_url: row.widget_url,
    }, 200, origin);
  }

  const widget = await kidRequest("/widget/get-status?widgetId=" + encodeURIComponent(row.widget_id));
  const widgetStatus = normalizeWidgetStatus(widget?.status);
  if (!widgetStatus) throw new Error("KID_PROVIDER_INVALID_WIDGET_STATUS");

  const patch: Record<string, unknown> = {
    last_provider_poll_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (widgetStatus === "PENDING") patch.status = "pending";
  else if (widgetStatus === "IN_CHALLENGE") patch.status = "in_challenge";
  else if (widgetStatus === "PROHIBITED") patch.status = "prohibited";
  else if (widgetStatus === "FAILED") patch.status = "failed";
  else if (widgetStatus === "EXPIRED") patch.status = "expired";
  else if (widgetStatus === "PASS") {
    const sessionId = cleanString(widget?.sessionId, 64);
    if (!UUID_RE.test(sessionId)) throw new Error("KID_PROVIDER_SESSION_MISSING");
    let session: any;
    try {
      session = await kidRequest("/session/get?sessionId=" + encodeURIComponent(sessionId));
    } catch (error) {
      if (error instanceof Error && error.message === "KID_SESSION_NOT_FOUND") {
        patch.status = "revoked";
        patch.age_status = null;
        patch.session_id = null;
        patch.guardian_flow_status = "unknown";
        const { error: deleteError } = await db.from(SESSION_TABLE).update(patch).eq("id", row.id);
        if (deleteError) throw new Error("KID_SESSION_UPDATE_FAILED");
        return reply({ status: "revoked", age_status: null, guardian_flow_status: "unknown", jurisdiction: row.jurisdiction, verified_at: null, provider_configured: true }, 200, origin);
      }
      throw error;
    }
    const ageStatus = normalizeAgeStatus(session?.ageStatus);
    if (session?.status !== "ACTIVE" || !ageStatus) {
      patch.status = "incomplete";
    } else {
      patch.status = "completed";
      patch.session_id = sessionId;
      patch.age_status = ageStatus;
      patch.verified_at = new Date().toISOString();
      if (ageStatus === "LEGAL_ADULT") {
        patch.guardian_flow_status = "not_required";
      }
    }
  }

  const { error: updateError } = await db.from(SESSION_TABLE).update(patch).eq("id", row.id);
  if (updateError) throw new Error("KID_SESSION_UPDATE_FAILED");
  return reply({
    status: patch.status || row.status,
    age_status: patch.age_status ?? row.age_status,
    guardian_flow_status: patch.guardian_flow_status || row.guardian_flow_status,
    jurisdiction: row.jurisdiction,
    verified_at: patch.verified_at || row.verified_at,
    provider_configured: true,
    widget_url: (patch.status || row.status) === "created" || (patch.status || row.status) === "pending" || (patch.status || row.status) === "in_challenge" ? row.widget_url : null,
  }, 200, origin);
}

async function handleWebhook(req: Request) {
  const secret = Deno.env.get("KID_WEBHOOK_SECRET") || "";
  if (!secret) return reply({ error: "The age-assurance webhook is not configured.", code: "KID_WEBHOOK_NOT_CONFIGURED" }, 503);
  const timestamp = req.headers.get("X-Signature-Timestamp");
  const signature = req.headers.get("X-Signature-Hmac-Sha256");
  const rawBody = await req.text();
  if (rawBody.length > 16000) return reply({ error: "Webhook too large.", code: "PAYLOAD_TOO_LARGE" }, 413);
  const valid = await verifyWebhookSignature(rawBody, timestamp, signature, secret);
  if (!valid) return reply({ error: "Webhook signature is invalid or expired.", code: "INVALID_WEBHOOK_SIGNATURE" }, 401);

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return reply({ error: "Invalid webhook payload.", code: "INVALID_WEBHOOK_JSON" }, 400);
  }
  const eventType = cleanString(event?.eventType, 80);
  const data = event?.data && typeof event.data === "object" ? event.data : {};
  const providerEventId = cleanString(data?.id, 64);
  if (!eventType || !UUID_RE.test(providerEventId)) {
    return reply({ error: "Webhook event identifier is invalid.", code: "INVALID_WEBHOOK_EVENT" }, 400);
  }

  const db = adminClient();
  const widgetId = UUID_RE.test(cleanString(data?.widgetId, 64)) ? cleanString(data.widgetId, 64) : null;
  const sessionId = UUID_RE.test(cleanString(data?.sessionId, 64))
    ? cleanString(data.sessionId, 64)
    : ((eventType === "Session.Delete" || eventType === "Session.ChangePermissions") ? providerEventId : null);

  let query = db.from(SESSION_TABLE).select("id,user_id,widget_id,session_id,guardian_flow_status");
  if (widgetId) query = query.eq("widget_id", widgetId);
  else if (sessionId) query = query.eq("session_id", sessionId);
  else return reply({ received: true, matched: false }, 200);
  const { data: row, error } = await query.maybeSingle();
  if (error) throw new Error("KID_WEBHOOK_LOOKUP_FAILED");
  if (!row) return reply({ received: true, matched: false }, 200);

  const providerStatus = cleanString(data?.status, 40).toUpperCase();
  const { error: auditError } = await db.from(EVENT_TABLE).upsert({
    user_id: row.user_id,
    provider_event_id: providerEventId,
    event_type: eventType,
    provider_status: providerStatus,
    widget_id: widgetId || row.widget_id,
    session_id: sessionId || row.session_id,
  }, { onConflict: "event_type,provider_event_id,provider_status", ignoreDuplicates: true });
  if (auditError) throw new Error("KID_WEBHOOK_AUDIT_FAILED");

  const patch: Record<string, unknown> = {
    last_provider_event_type: eventType,
    last_provider_event_status: providerStatus || null,
    updated_at: new Date().toISOString(),
  };

  if (eventType === "Challenge.StateChange" && data?.type === "CHALLENGE_PARENTAL_CONSENT") {
    if (providerStatus === "PASS") patch.guardian_flow_status = "approved";
    else if (providerStatus === "FAIL") {
      patch.guardian_flow_status = "denied";
      patch.status = "failed";
    } else if (providerStatus === "IN_PROGRESS" || providerStatus === "PENDING") {
      patch.guardian_flow_status = "awaiting";
      patch.status = "in_challenge";
    }
    if (sessionId) patch.session_id = sessionId;
  } else if (eventType === "Session.ChangePermissions") {
    patch.status = "refresh_required";
    patch.last_provider_poll_at = null;
  } else if (eventType === "Session.Delete") {
    patch.status = "revoked";
    patch.age_status = null;
    patch.session_id = null;
    patch.guardian_flow_status = "unknown";
  } else if (eventType === "Session.ChangePermissions" || eventType === "Verification.Revoke") {
    patch.status = "refresh_required";
    if (sessionId) patch.session_id = sessionId;
  }

  const { error: updateError } = await db.from(SESSION_TABLE).update(patch).eq("id", row.id);
  if (updateError) throw new Error("KID_WEBHOOK_UPDATE_FAILED");
  return reply({ received: true, matched: true }, 200);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed.", code: "ORIGIN_NOT_ALLOWED" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, origin);

  // Webhooks have no Supabase user JWT. They are authenticated with k-ID's signed raw-body HMAC.
  if (req.headers.has("X-Signature-Hmac-Sha256")) {
    try {
      return await handleWebhook(req);
    } catch (error) {
      console.error("k-ID webhook processing failed.", { code: error instanceof Error ? error.message : "WEBHOOK_ERROR" });
      return reply({ error: "The signed webhook could not be processed.", code: "WEBHOOK_PROCESSING_FAILED" }, 503);
    }
  }

  try {
    const raw = await req.text();
    if (raw.length > 12000) return reply({ error: "Request is too large.", code: "PAYLOAD_TOO_LARGE" }, 413, origin);
    let body: any;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid JSON.", code: "INVALID_JSON" }, 400, origin); }
    const action = cleanString(body?.action, 24).toLowerCase();
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return reply({ error: "Sign in to continue.", code: "AUTH_REQUIRED" }, 401, origin);

    const authUser = await authenticatedUser(req);
    const db = adminClient();

    if (action === "start") {
      if (Object.keys(body).some((key) => !["action", "jurisdiction"].includes(key))) {
        return reply({ error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin);
      }
      if (!authUser.email_confirmed_at) {
        return reply({ error: "Confirm the account email before starting the age and family check.", code: "EMAIL_CONFIRMATION_REQUIRED" }, 403, origin);
      }
      if (!providerConfigured()) {
        return reply({ error: "The k-ID provider is not connected yet. A staging product, API key and webhook secret must be configured before a real verification can start.", code: "KID_PROVIDER_NOT_CONFIGURED" }, 503, origin);
      }
      const jurisdiction = normalizeJurisdiction(body?.jurisdiction);
      if (!jurisdiction) return reply({ error: "Enter a valid country or country-region code, such as US-CA or GB.", code: "JURISDICTION_REQUIRED" }, 400, origin);
      const idempotencyKey = req.headers.get("Idempotency-Key") || "";
      if (!UUID_RE.test(idempotencyKey)) return reply({ error: "A valid Idempotency-Key is required.", code: "IDEMPOTENCY_KEY_REQUIRED" }, 400, origin);

      const { data: prior, error: priorError } = await db.from(SESSION_TABLE)
        .select("id,status,widget_id,widget_url,created_at")
        .eq("user_id", authUser.id)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (priorError) throw new Error("KID_SESSION_LOOKUP_FAILED");
      if (prior) return reply({ status: prior.status, already_started: true, widget_url: prior.widget_url, resume_by_refresh: true }, 200, origin);

      const created = await kidRequest("/widget/generate-e2e-url", {
        method: "POST",
        body: JSON.stringify({ jurisdiction }),
      });
      const widgetId = cleanString(created?.widgetId, 64);
      const widgetUrl = trustedWidgetUrl(created?.url);
      if (!UUID_RE.test(widgetId) || !widgetUrl) throw new Error("KID_PROVIDER_INVALID_WIDGET");
      const { error: insertError } = await db.from(SESSION_TABLE).insert({
        user_id: authUser.id,
        idempotency_key: idempotencyKey,
        widget_id: widgetId,
        widget_url: widgetUrl,
        jurisdiction,
        status: "created",
      });
      if (insertError) throw new Error("KID_SESSION_CREATE_FAILED");
      return reply({ status: "created", widget_url: widgetUrl, jurisdiction, provider_configured: true }, 200, origin);
    }

    if (action === "status") {
      if (Object.keys(body).some((key) => key !== "action")) {
        return reply({ error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin);
      }
      return await statusForUser(db, authUser.id, origin);
    }

    return reply({ error: "Unsupported age-assurance action.", code: "INVALID_ACTION" }, 400, origin);
  } catch (error) {
    const code = error instanceof Error ? error.message : "KID_AGE_ASSURANCE_FAILED";
    const status = code === "AUTH_REQUIRED" || code === "INVALID_SESSION" ? 401
      : code === "EMAIL_CONFIRMATION_REQUIRED" ? 403
      : code === "KID_PROVIDER_NOT_CONFIGURED" || code === "SERVICE_CONFIG" ? 503
      : code === "JURISDICTION_REQUIRED" || code === "IDEMPOTENCY_KEY_REQUIRED" ? 400
      : code === "KID_SESSION_LOOKUP_FAILED" ? 503 : 500;
    console.error("k-ID age assurance request failed.", { code });
    return reply({ error: "The age and family check could not be completed. No eligibility or learning-record access was granted.", code }, status, origin);
  }
});
