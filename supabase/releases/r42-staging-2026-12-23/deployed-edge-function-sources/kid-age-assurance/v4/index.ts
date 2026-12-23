import { createClient } from "npm:@supabase/supabase-js@2";
import {
  canGrantEligibility,
  classifyWidgetChallenge,
  normalizeAgeStatus,
  normalizeJurisdiction,
  normalizeWidgetStatus,
  trustedWidgetUrl,
  verifyWebhookSignature,
} from "../_shared/kid-age-assurance.mjs";

const PROJECT_URL = "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const SESSION_TABLE = "kid_age_assurance_sessions";
const EVENT_TABLE = "kid_age_assurance_events";
const REVOCATION_TABLE = "kid_age_assurance_revocations";
const ELIGIBILITY_TABLE = "learning_record_eligibility_events";
const ELIGIBILITY_POLICY_VERSION = "r42-eligibility-v1";
const ACCOUNT_TYPES = new Set(["learner_minimum_age", "adult_role_minimum_age"]);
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
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    (() => {
      try {
        return String(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || "");
      } catch {
        return "";
      }
    })();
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

function isSupervisedAccount(user: any) {
  const appMeta = user?.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  const userMeta = user?.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  return appMeta.account_type === "parent_managed_child" ||
    userMeta.account_type === "parent_managed_child" ||
    userMeta.age_band === "parent_managed" ||
    userMeta.parental_supervision_ack === true;
}

function requestedAccountType(user: any) {
  const userMeta = user?.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  const accountType = cleanString(userMeta.account_type || user?.app_metadata?.account_type, 64).toLowerCase();
  if (!ACCOUNT_TYPES.has(accountType)) return "";
  if (accountType === "learner_minimum_age" &&
      (userMeta.age_band !== "minimum_age_attested" || userMeta.age_self_attested_minimum_age !== true)) return "";
  return accountType;
}

function stableJson(value: any): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function policyReferenceForJurisdiction(jurisdiction: string) {
  const requirements = await kidRequest("/age-gate/get-requirements?jurisdiction=" + encodeURIComponent(jurisdiction));
  // shouldDisplay controls whether this jurisdiction needs the age-gate flow.
  // ageAssuranceRequired is only a Compliance Studio reporting field: it does not
  // start or predict Adaptive Access challenges and is not treated as proof.
  if (requirements?.shouldDisplay !== true) return null;
  const policyHash = await sha256Hex(stableJson(requirements));
  return {
    reference: "kid-age-gate:" + jurisdiction + ":" + policyHash.slice(0, 32),
    reportedAgeAssuranceRequired: requirements?.ageAssuranceRequired === true,
  };
}

async function getAccount(db: any, userId: string) {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data?.user) throw new Error("KID_ACCOUNT_LOOKUP_FAILED");
  return data.user;
}

function trustedEligibilityUser(user: any) {
  const meta = user?.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  const verifiedAt = cleanString(meta.learning_record_eligibility_verified_at, 64);
  const reference = cleanString(meta.learning_record_eligibility_reference, 64);
  return ACCOUNT_TYPES.has(cleanString(meta.account_type, 64)) &&
    meta.learning_record_eligibility_verified === true &&
    meta.learning_record_eligibility_policy_version === ELIGIBILITY_POLICY_VERSION &&
    Number.isFinite(Date.parse(verifiedAt)) &&
    new Date(verifiedAt).toISOString() === verifiedAt &&
    UUID_RE.test(reference) &&
    meta.learning_record_eligibility_pending !== true &&
    !isSupervisedAccount(user);
}

async function applyProviderEligibility(db: any, userId: string, row: any, sessionId: string, ageStatus: string) {
  if (!row.jurisdiction_policy_reference || !UUID_RE.test(sessionId) || !normalizeAgeStatus(ageStatus)) return false;

  const user = await getAccount(db, userId);
  if (isSupervisedAccount(user)) return false;
  const accountType = requestedAccountType(user);
  const independentAgeVerified = row.age_assurance_challenge_verified === true &&
    UUID_RE.test(cleanString(row.verification_id, 64));
  if (!accountType || !canGrantEligibility(
    accountType,
    ageStatus,
    true, // The server has already fetched an ACTIVE k-ID session.
    false,
    row.guardian_flow_status || "unknown",
    independentAgeVerified,
  )) return false;

  const livePolicy = await policyReferenceForJurisdiction(row.jurisdiction);
  if (!livePolicy || livePolicy.reference !== row.jurisdiction_policy_reference) {
    if (user.app_metadata?.learning_record_eligibility_source === "kid") {
      await revokeProviderEligibility(db, userId);
    }
    return false;
  }

  // For adult-role eligibility, hash the independent verification ID. For learner
  // accounts relying on a completed VPC/age-gate session, hash the opaque session ID.
  const evidenceId = independentAgeVerified ? cleanString(row.verification_id, 64) : sessionId;
  if (independentAgeVerified) {
    const { data: revoked, error: revokeLookupError } = await db.from(REVOCATION_TABLE)
      .select("verification_id")
      .eq("verification_id", evidenceId)
      .maybeSingle();
    if (revokeLookupError) throw new Error("KID_REVOCATION_STATUS_LOOKUP_FAILED");
    if (revoked) {
      await revokeProviderEligibility(db, userId);
      const { error: sessionRevokeError } = await db.from(SESSION_TABLE).update({
        status: "refresh_required",
        age_assurance_challenge_verified: false,
        verification_id: null,
        last_provider_poll_at: null,
        updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      if (sessionRevokeError) throw new Error("KID_REVOCATION_SESSION_UPDATE_FAILED");
      return false;
    }
  }
  const verificationHash = await sha256Hex(evidenceId);
  if (trustedEligibilityUser(user) && user.app_metadata?.account_type === accountType) {
    if (user.app_metadata?.learning_record_eligibility_source !== "kid" ||
        user.app_metadata?.learning_record_eligibility_policy_reference === row.jurisdiction_policy_reference) {
      return true;
    }
  }

  let event: any = null;
  const { data: prior, error: priorError } = await db.from(ELIGIBILITY_TABLE)
    .select("id,event_type,user_id,eligibility_reference_id,created_at,verification_reference_sha256,jurisdiction_policy_reference")
    .eq("idempotency_key", evidenceId)
    .maybeSingle();
  if (priorError) throw new Error("KID_ELIGIBILITY_AUDIT_LOOKUP_FAILED");
  if (prior) {
    if (prior.user_id !== userId || prior.event_type !== "provider_verified" ||
        prior.verification_reference_sha256 !== verificationHash ||
        prior.jurisdiction_policy_reference !== row.jurisdiction_policy_reference) {
      throw new Error("KID_ELIGIBILITY_IDEMPOTENCY_CONFLICT");
    }
    event = prior;
  } else {
    const { data, error } = await db.from(ELIGIBILITY_TABLE).insert({
      user_id: userId,
      event_type: "provider_verified",
      requested_account_type: accountType,
      eligibility_policy_version: ELIGIBILITY_POLICY_VERSION,
      eligibility_reference_id: crypto.randomUUID(),
      verification_method: independentAgeVerified
        ? "independent_age_assurance"
        : (ageStatus === "DIGITAL_MINOR" ? "k_id_vpc_age_gate" : "k_id_age_gate_session"),
      jurisdiction_policy_reference: row.jurisdiction_policy_reference,
      verification_reference_sha256: verificationHash,
      reviewer_user_id: null,
      idempotency_key: evidenceId,
      schema_version: 1,
    }).select("id,event_type,user_id,eligibility_reference_id,created_at").single();
    if (error || !data) throw new Error("KID_ELIGIBILITY_AUDIT_WRITE_FAILED");
    event = data;
  }

  const verifiedAt = new Date(event.created_at).toISOString();
  const appMeta = user.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  const metadata = {
    ...appMeta,
    account_type: accountType,
    learning_record_eligibility_verified: true,
    learning_record_eligibility_pending: false,
    learning_record_eligibility_policy_version: ELIGIBILITY_POLICY_VERSION,
    learning_record_eligibility_verified_at: verifiedAt,
    learning_record_eligibility_reference: event.eligibility_reference_id,
    learning_record_eligibility_event_id: event.id,
    learning_record_eligibility_source: "kid",
    learning_record_eligibility_policy_reference: row.jurisdiction_policy_reference,
    learning_record_eligibility_provider_session_hash: verificationHash,
    // Eligibility verification never implies optional learning-record consent.
    learning_record_consent_blocked: true,
  };
  const { error: updateError } = await db.auth.admin.updateUserById(userId, { app_metadata: metadata });
  if (updateError) throw new Error("KID_ELIGIBILITY_ACTIVATION_FAILED");
  return true;
}

async function revokeProviderEligibility(db: any, userId: string) {
  const user = await getAccount(db, userId);
  const appMeta = user.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  if (appMeta.learning_record_eligibility_source !== "kid") return false;

  const accountType = cleanString(appMeta.account_type, 64);
  const metadata: Record<string, unknown> = {
    ...appMeta,
    learning_record_eligibility_verified: false,
    learning_record_eligibility_pending: false,
    learning_record_consent_blocked: true,
  };
  delete metadata.learning_record_eligibility_verified_at;
  delete metadata.learning_record_eligibility_reference;
  delete metadata.learning_record_eligibility_event_id;
  delete metadata.learning_record_eligibility_policy_version;
  delete metadata.learning_record_eligibility_source;
  delete metadata.learning_record_eligibility_policy_reference;
  delete metadata.learning_record_eligibility_provider_session_hash;

  const { error: updateError } = await db.auth.admin.updateUserById(userId, { app_metadata: metadata });
  if (updateError) throw new Error("KID_ELIGIBILITY_REVOCATION_FAILED");

  if (ACCOUNT_TYPES.has(accountType)) {
    const { error: auditError } = await db.from(ELIGIBILITY_TABLE).insert({
      user_id: userId,
      event_type: "provider_revoked",
      requested_account_type: accountType,
      eligibility_policy_version: ELIGIBILITY_POLICY_VERSION,
      reviewer_user_id: null,
      idempotency_key: crypto.randomUUID(),
      schema_version: 1,
    });
    if (auditError) throw new Error("KID_ELIGIBILITY_REVOCATION_AUDIT_FAILED");
  }
  return true;
}

function resumableWidgetUrl(row: any) {
  return ["created", "pending", "in_challenge"].includes(String(row?.status || "")) ? row.widget_url : null;
}

async function statusForUser(db: any, userId: string, origin: string | null) {
  const { data: row, error } = await db.from(SESSION_TABLE)
    .select("id,status,age_status,guardian_flow_status,jurisdiction,age_assurance_required,age_assurance_challenge_verified,jurisdiction_policy_reference,widget_id,widget_url,session_id,verification_id,created_at,last_provider_poll_at,verified_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("KID_SESSION_LOOKUP_FAILED");

  const account = await getAccount(db, userId);
  let eligibilityVerified = trustedEligibilityUser(account);
  if (!row) {
    return reply({
      status: "not_started",
      age_status: null,
      guardian_flow_status: "unknown",
      provider_configured: providerConfigured(),
      eligibility_verified: eligibilityVerified,
    }, 200, origin);
  }

  if (!providerConfigured()) {
    return reply({
      status: row.status,
      age_status: row.age_status,
      guardian_flow_status: row.guardian_flow_status,
      jurisdiction: row.jurisdiction,
      verified_at: row.verified_at,
      provider_configured: false,
      eligibility_verified: eligibilityVerified,
      widget_url: resumableWidgetUrl(row),
    }, 200, origin);
  }

  const lastPoll = row.last_provider_poll_at ? Date.parse(row.last_provider_poll_at) : 0;
  if (Number.isFinite(lastPoll) && Date.now() - lastPoll < 30000) {
    if (row.status === "completed" && row.session_id && row.age_status) {
      eligibilityVerified = await applyProviderEligibility(db, userId, row, row.session_id, row.age_status) || eligibilityVerified;
    }
    return reply({
      status: row.status,
      age_status: row.age_status,
      guardian_flow_status: row.guardian_flow_status,
      jurisdiction: row.jurisdiction,
      verified_at: row.verified_at,
      provider_configured: true,
      eligibility_verified: eligibilityVerified,
      widget_url: resumableWidgetUrl(row),
    }, 200, origin);
  }

  const widget = await kidRequest("/widget/get-status?widgetId=" + encodeURIComponent(row.widget_id));
  const widgetStatus = normalizeWidgetStatus(widget?.status);
  if (!widgetStatus) throw new Error("KID_PROVIDER_INVALID_WIDGET_STATUS");

  const patch: Record<string, unknown> = {
    last_provider_poll_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  let sessionToApply: any = null;
  const challenge = classifyWidgetChallenge(widget?.challengeType, widget?.challengeStatus);
  if (widget?.challengeType === "CHALLENGE_AGE_GATE_AGE_ASSURANCE" ||
      widget?.challengeType === "CHALLENGE_SESSION_UPGRADE_BY_AGE_ASSURANCE") {
    if (widget?.challengeStatus) patch.age_assurance_challenge_verified = challenge.ageAssuranceChallengeVerified;
  } else if (widget?.challengeType === "CHALLENGE_PARENTAL_CONSENT" &&
      challenge.guardianFlowStatus !== "unknown") {
    patch.guardian_flow_status = challenge.guardianFlowStatus;
  }

  if (challenge.failed) patch.status = "failed";
  else if (challenge.pending && widgetStatus === "PASS") patch.status = "in_challenge";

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
        patch.verification_id = null;
        patch.age_assurance_challenge_verified = false;
        patch.guardian_flow_status = "unknown";
        await revokeProviderEligibility(db, userId);
        const { error: deleteError } = await db.from(SESSION_TABLE).update(patch).eq("id", row.id);
        if (deleteError) throw new Error("KID_SESSION_UPDATE_FAILED");
        return reply({
          status: "revoked",
          age_status: null,
          guardian_flow_status: "unknown",
          jurisdiction: row.jurisdiction,
          verified_at: null,
          provider_configured: true,
          eligibility_verified: false,
        }, 200, origin);
      }
      throw error;
    }
    const ageStatus = normalizeAgeStatus(session?.ageStatus);
    if (session?.status !== "ACTIVE" || !ageStatus) {
      patch.status = "incomplete";
    } else {
      if (!challenge.failed && !challenge.pending) patch.status = "completed";
      else if (challenge.failed) patch.status = "failed";
      else patch.status = "in_challenge";
      patch.session_id = sessionId;
      patch.age_status = ageStatus;
      patch.verified_at = new Date().toISOString();
      const verificationId = cleanString(session?.ageVerification?.verificationId, 64);
      patch.verification_id = UUID_RE.test(verificationId) ? verificationId : null;
      sessionToApply = { sessionId, ageStatus, verificationId: patch.verification_id };
      if (ageStatus === "LEGAL_ADULT") patch.guardian_flow_status = "not_required";
    }
  }

  const { error: updateError } = await db.from(SESSION_TABLE).update(patch).eq("id", row.id);
  if (updateError) throw new Error("KID_SESSION_UPDATE_FAILED");
  if (sessionToApply && !challenge.failed && !challenge.pending) {
    eligibilityVerified = await applyProviderEligibility(db, userId, {
      ...row,
      ...patch,
    }, sessionToApply.sessionId, sessionToApply.ageStatus) || eligibilityVerified;
  } else if (challenge.failed && row.status === "completed") {
    // Safe Start can keep the widget/session ACTIVE after a later guardian denial.
    // Never leave previously provider-granted eligibility active in that case.
    await revokeProviderEligibility(db, userId);
    eligibilityVerified = false;
  }

  const finalStatus = String(patch.status || row.status);
  return reply({
    status: finalStatus,
    age_status: patch.age_status ?? row.age_status,
    guardian_flow_status: patch.guardian_flow_status || row.guardian_flow_status,
    jurisdiction: row.jurisdiction,
    verified_at: patch.verified_at || row.verified_at,
    provider_configured: true,
    eligibility_verified: eligibilityVerified,
    widget_url: ["created", "pending", "in_challenge"].includes(finalStatus) ? row.widget_url : null,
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
  if (!eventType) return reply({ error: "Webhook event type is invalid.", code: "INVALID_WEBHOOK_EVENT" }, 400);

  const db = adminClient();

  // k-ID Verification.Revoke uses data.verifications[].id, not data.id. The
  // verification UUID is mapped to the owning learner session saved from
  // session.ageVerification.verificationId on the earlier ACTIVE session read.
  if (eventType === "Verification.Revoke") {
    const verifications = Array.isArray(data?.verifications) ? data.verifications : [];
    if (!verifications.length || verifications.length > 100) {
      return reply({ error: "Verification revocation payload is invalid.", code: "INVALID_VERIFICATION_REVOCATION" }, 400);
    }
    let matched = 0;
    for (const item of verifications) {
      const verificationId = cleanString(item?.id, 64);
      if (!UUID_RE.test(verificationId)) continue;
      const suppliedReason = cleanString(item?.reason, 80);
      const reason = suppliedReason === "fraudulent-activity-detected" || suppliedReason === "provider-reported-error"
        ? suppliedReason
        : "provider-reported-error";
      // Save the revocation even when its session webhook/mapping has not arrived yet.
      const { error: pendingError } = await db.from(REVOCATION_TABLE).upsert({
        verification_id: verificationId,
        reason,
      }, { onConflict: "verification_id", ignoreDuplicates: true });
      if (pendingError) throw new Error("KID_VERIFICATION_REVOCATION_PENDING_WRITE_FAILED");

      const { data: row, error } = await db.from(SESSION_TABLE)
        .select("id,user_id,widget_id,session_id,verification_id")
        .eq("verification_id", verificationId)
        .maybeSingle();
      if (error) throw new Error("KID_VERIFICATION_REVOCATION_LOOKUP_FAILED");
      if (!row) continue;

      const { error: auditError } = await db.from(EVENT_TABLE).upsert({
        user_id: row.user_id,
        provider_event_id: verificationId,
        event_type: eventType,
        provider_status: "REVOKED",
        widget_id: row.widget_id,
        session_id: row.session_id,
      }, { onConflict: "event_type,provider_event_id,provider_status", ignoreDuplicates: true });
      if (auditError) throw new Error("KID_VERIFICATION_REVOCATION_AUDIT_FAILED");

      // Revoke only eligibility sourced from k-ID; a distinct reviewer decision
      // is not silently overwritten by the provider's revocation.
      await revokeProviderEligibility(db, row.user_id);
      const { error: updateError } = await db.from(SESSION_TABLE).update({
        status: "refresh_required",
        age_assurance_challenge_verified: false,
        verification_id: null,
        last_provider_event_type: eventType,
        last_provider_event_status: "REVOKED",
        last_provider_poll_at: null,
        updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      if (updateError) throw new Error("KID_VERIFICATION_REVOCATION_UPDATE_FAILED");
      matched += 1;
    }
    return reply({ received: true, matched, pending: verifications.length - matched, event_type: eventType }, 200);
  }

  const providerEventId = cleanString(data?.id, 64);
  if (!UUID_RE.test(providerEventId)) {
    // Verification.Result is informational here. The authoritative challenge
    // webhook + ACTIVE session read supplies the account/session correlation.
    if (eventType === "Verification.Result") return reply({ received: true, matched: false }, 200);
    return reply({ error: "Webhook event identifier is invalid.", code: "INVALID_WEBHOOK_EVENT" }, 400);
  }

  const widgetId = UUID_RE.test(cleanString(data?.widgetId, 64)) ? cleanString(data.widgetId, 64) : null;
  const sessionId = UUID_RE.test(cleanString(data?.sessionId, 64))
    ? cleanString(data.sessionId, 64)
    : ((eventType === "Session.Delete" || eventType === "Session.ChangePermissions") ? providerEventId : null);

  let query = db.from(SESSION_TABLE).select("id,user_id,widget_id,session_id,verification_id,guardian_flow_status,status,jurisdiction,age_assurance_required,age_assurance_challenge_verified,jurisdiction_policy_reference");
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
    last_provider_poll_at: null,
  };

  if (eventType === "Challenge.StateChange") {
    if (data?.type === "CHALLENGE_AGE_GATE_AGE_ASSURANCE" || data?.type === "CHALLENGE_SESSION_UPGRADE_BY_AGE_ASSURANCE") {
      if (providerStatus === "PASS") patch.age_assurance_challenge_verified = true;
      else if (providerStatus === "FAIL") {
        patch.status = "failed";
        patch.age_assurance_challenge_verified = false;
        patch.verification_id = null;
      }
    }
    if (data?.type === "CHALLENGE_PARENTAL_CONSENT") {
      if (providerStatus === "PASS") patch.guardian_flow_status = "approved";
      else if (providerStatus === "FAIL") {
        patch.guardian_flow_status = "denied";
        patch.status = "failed";
      } else if (providerStatus === "IN_PROGRESS" || providerStatus === "PENDING") {
        patch.guardian_flow_status = "awaiting";
        patch.status = "in_challenge";
      }
    }
    if (sessionId) patch.session_id = sessionId;
    if (providerStatus === "PASS" && sessionId) {
      const session = await kidRequest("/session/get?sessionId=" + encodeURIComponent(sessionId));
      const ageStatus = normalizeAgeStatus(session?.ageStatus);
      if (session?.status === "ACTIVE" && ageStatus) {
        const verificationId = cleanString(session?.ageVerification?.verificationId, 64);
        patch.status = "completed";
        patch.session_id = sessionId;
        patch.age_status = ageStatus;
        patch.verified_at = new Date().toISOString();
        patch.verification_id = UUID_RE.test(verificationId) ? verificationId : null;
        if (ageStatus === "LEGAL_ADULT") patch.guardian_flow_status = "not_required";
        await applyProviderEligibility(db, row.user_id, {
          ...row,
          ...patch,
          guardian_flow_status: patch.guardian_flow_status || row.guardian_flow_status,
        }, sessionId, ageStatus);
      }
    }
  } else if (eventType === "Session.ChangePermissions") {
    patch.status = "refresh_required";
    if (sessionId) patch.session_id = sessionId;
  } else if (eventType === "Session.Delete") {
    patch.status = "revoked";
    patch.age_status = null;
    patch.session_id = null;
    patch.verification_id = null;
    patch.age_assurance_challenge_verified = false;
    patch.guardian_flow_status = "unknown";
    await revokeProviderEligibility(db, row.user_id);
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
      if (isSupervisedAccount(authUser)) {
        return reply({ error: "Parent-managed accounts must use their existing guardian-managed path; the independent account path is blocked.", code: "SUPERVISED_ACCOUNT_BLOCKED" }, 403, origin);
      }
      if (!requestedAccountType(authUser)) {
        return reply({ error: "This account has not completed the required account-type and minimum-age attestation. No provider check can be used to bypass that account gate.", code: "ACCOUNT_TYPE_REQUIRED" }, 403, origin);
      }
      if (!providerConfigured() || !Deno.env.get("KID_WEBHOOK_SECRET")) {
        return reply({ error: "The k-ID staging product, API key and webhook secret must all be configured before a real verification can start.", code: "KID_PROVIDER_NOT_CONFIGURED" }, 503, origin);
      }
      const jurisdiction = normalizeJurisdiction(body?.jurisdiction);
      if (!jurisdiction) return reply({ error: "Enter a valid country or country-region code, such as US-CA or GB.", code: "JURISDICTION_REQUIRED" }, 400, origin);
      const idempotencyKey = req.headers.get("Idempotency-Key") || "";
      if (!UUID_RE.test(idempotencyKey)) return reply({ error: "A valid Idempotency-Key is required.", code: "IDEMPOTENCY_KEY_REQUIRED" }, 400, origin);

      const { data: prior, error: priorError } = await db.from(SESSION_TABLE)
        .select("id,status,widget_id,widget_url,created_at,jurisdiction")
        .eq("user_id", authUser.id)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (priorError) throw new Error("KID_SESSION_LOOKUP_FAILED");
      if (prior) return reply({ status: prior.status, jurisdiction: prior.jurisdiction, already_started: true, widget_url: resumableWidgetUrl(prior), resume_by_refresh: true }, 200, origin);

      const { data: active, error: activeError } = await db.from(SESSION_TABLE)
        .select("id,status,widget_url,jurisdiction")
        .eq("user_id", authUser.id)
        .in("status", ["created", "pending", "in_challenge"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (activeError) throw new Error("KID_SESSION_LOOKUP_FAILED");
      if (active) {
        return reply({ status: active.status, jurisdiction: active.jurisdiction, already_started: true, widget_url: active.widget_url, resume_by_refresh: true }, 200, origin);
      }

      const jurisdictionPolicy = await policyReferenceForJurisdiction(jurisdiction);
      if (!jurisdictionPolicy) {
        return reply({
          error: "k-ID reports that no age gate should be shown for the selected jurisdiction. Configure the intended age-gate and Adaptive Access policy in the staging product before starting.",
          code: "KID_AGE_GATE_NOT_CONFIGURED",
        }, 409, origin);
      }
      const policyReference = jurisdictionPolicy.reference;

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
        age_assurance_required: jurisdictionPolicy.reportedAgeAssuranceRequired,
        jurisdiction_policy_reference: policyReference,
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
      : code === "EMAIL_CONFIRMATION_REQUIRED" || code === "SUPERVISED_ACCOUNT_BLOCKED" || code === "ACCOUNT_TYPE_REQUIRED" ? 403
      : code === "KID_PROVIDER_NOT_CONFIGURED" || code === "SERVICE_CONFIG" ? 503
      : code === "JURISDICTION_REQUIRED" || code === "IDEMPOTENCY_KEY_REQUIRED" ? 400
      : code === "KID_SESSION_LOOKUP_FAILED" || code === "KID_ACCOUNT_LOOKUP_FAILED" ? 503 : 500;
    console.error("k-ID age assurance request failed.", { code });
    return reply({ error: "The age and family check could not be completed. No eligibility or learning-record access was granted.", code }, status, origin);
  }
});
