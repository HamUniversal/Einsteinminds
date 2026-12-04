import { createClient } from "npm:@supabase/supabase-js@2";

const PROJECT_URL = "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const ELIGIBILITY_POLICY_VERSION = "r42-eligibility-v1";
const TABLE = "learning_record_eligibility_events";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACCOUNT_TYPES = new Set(["learner_minimum_age", "adult_role_minimum_age"]);
const VERIFICATION_METHOD = "independent_age_assurance";
const EVENT_COLUMNS = "id,event_sequence,user_id,event_type,requested_account_type,eligibility_policy_version,eligibility_reference_id,verification_method,jurisdiction_policy_reference,verification_reference_sha256,reviewer_user_id,idempotency_key,schema_version,created_at";
const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
  "https://just-darkgray-otter-89.hostingersite.com",
]);

function allowedOrigin(origin: string | null) {
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;
  return false;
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
function reply(body: Record<string, unknown>, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify({ ok: status >= 200 && status < 300, ...body }), { status, headers: headers(origin) });
}
function clean(value: unknown, max = 240) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, max) : "";
}
function isTrustedReviewer(user: any) {
  const appMeta = user?.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  const roles = Array.isArray(appMeta.roles) ? appMeta.roles.map((value: unknown) => String(value).toLowerCase()) : [];
  const role = String(appMeta.role || "").toLowerCase();
  const emailList = String(Deno.env.get("ELIGIBILITY_REVIEWER_EMAILS") || Deno.env.get("ADMIN_EMAILS") || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const verifiedEmail = !!user?.email_confirmed_at && !!user?.email &&
    emailList.includes(String(user.email).trim().toLowerCase());
  return appMeta.is_admin === true || role === "admin" || roles.includes("admin") || verifiedEmail;
}
function isSupervised(user: any) {
  const appMeta = user?.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  const userMeta = user?.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  return appMeta.account_type === "parent_managed_child" ||
    userMeta.account_type === "parent_managed_child" ||
    userMeta.age_band === "parent_managed" ||
    userMeta.parental_supervision_ack === true;
}
function accountTypeForRequest(user: any) {
  const userMeta = user?.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  const accountType = clean(userMeta.account_type, 64).toLowerCase();
  if (!ACCOUNT_TYPES.has(accountType)) return "";
  if (accountType === "learner_minimum_age" &&
      (userMeta.age_band !== "minimum_age_attested" || userMeta.age_self_attested_minimum_age !== true)) return "";
  return accountType;
}
function trustedEligibility(user: any) {
  const appMeta = user?.app_metadata && typeof user.app_metadata === "object" ? user.app_metadata : {};
  const verifiedAt = clean(appMeta.learning_record_eligibility_verified_at, 64);
  const reference = clean(appMeta.learning_record_eligibility_reference, 64);
  return ACCOUNT_TYPES.has(clean(appMeta.account_type, 64)) &&
    appMeta.learning_record_eligibility_verified === true &&
    appMeta.learning_record_eligibility_policy_version === ELIGIBILITY_POLICY_VERSION &&
    Number.isFinite(Date.parse(verifiedAt)) &&
    new Date(verifiedAt).toISOString() === verifiedAt &&
    UUID_PATTERN.test(reference) &&
    appMeta.learning_record_eligibility_pending !== true &&
    !isSupervised(user);
}
async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function validPolicyReference(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/.test(value);
}
function validVerificationReference(value: string) {
  return value.length >= 12 && value.length <= 160 && /^[A-Za-z0-9._:-]+$/.test(value);
}
async function latestEvent(db: any, userId: string) {
  const { data, error } = await db.from(TABLE).select(EVENT_COLUMNS)
    .eq("user_id", userId).order("event_sequence", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("ELIGIBILITY_STATUS_UNAVAILABLE");
  return data || null;
}
async function getUser(db: any, userId: string) {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data?.user) throw new Error("ACCOUNT_LOOKUP_FAILED");
  return data.user;
}
async function appendEvent(db: any, event: Record<string, unknown>) {
  const { data, error } = await db.from(TABLE).insert(event).select(EVENT_COLUMNS).single();
  if (error || !data) throw new Error(error?.code === "23505" ? "IDEMPOTENCY_KEY_REUSED" : "ELIGIBILITY_AUDIT_WRITE_FAILED");
  return data;
}
async function setEligibilityMetadata(db: any, target: any, event: any) {
  const current = target.app_metadata && typeof target.app_metadata === "object" ? target.app_metadata : {};
  const metadata = {
    ...current,
    account_type: event.requested_account_type,
    learning_record_eligibility_verified: true,
    learning_record_eligibility_pending: false,
    learning_record_eligibility_policy_version: ELIGIBILITY_POLICY_VERSION,
    learning_record_eligibility_verified_at: new Date(event.created_at).toISOString(),
    learning_record_eligibility_reference: event.eligibility_reference_id,
    learning_record_eligibility_event_id: event.id,
    // Eligibility never implies learning-record consent.
    learning_record_consent_blocked: true,
    learning_record_eligibility_source: "reviewer",
  };
  delete (metadata as Record<string, unknown>).learning_record_eligibility_policy_reference;
  delete (metadata as Record<string, unknown>).learning_record_eligibility_provider_session_hash;
  const { error } = await db.auth.admin.updateUserById(target.id, { app_metadata: metadata });
  if (error) throw new Error("ELIGIBILITY_ACTIVATION_FAILED");
}
async function clearEligibilityMetadata(db: any, target: any) {
  const current = target.app_metadata && typeof target.app_metadata === "object" ? target.app_metadata : {};
  const metadata: Record<string, unknown> = { ...current, learning_record_eligibility_verified: false, learning_record_eligibility_pending: false, learning_record_consent_blocked: true };
  delete metadata.learning_record_eligibility_verified_at;
  delete metadata.learning_record_eligibility_reference;
  delete metadata.learning_record_eligibility_event_id;
  delete metadata.learning_record_eligibility_policy_version;
  delete metadata.learning_record_eligibility_source;
  delete metadata.learning_record_eligibility_policy_reference;
  delete metadata.learning_record_eligibility_provider_session_hash;
  const { error } = await db.auth.admin.updateUserById(target.id, { app_metadata: metadata });
  if (error) throw new Error("ELIGIBILITY_REVOCATION_FAILED");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed.", code: "ORIGIN_NOT_ALLOWED" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, origin);

  // Supabase reserves SUPABASE_* variables in local Edge Function env files.
  // CI supplies equivalent credentials through non-reserved names, accepted only
  // when the explicit mock flag and exact localhost URL are both present.
  const localTestMode = Deno.env.get("R42_TEST_MOCK_PROVIDER") === "true";
  const localTestUrl = "http://kong:8000";
  const url = ((localTestMode ? Deno.env.get("R42_TEST_SUPABASE_URL") : "") ||
    Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const serviceKey = (localTestMode ? Deno.env.get("R42_TEST_SUPABASE_SERVICE_ROLE_KEY") : "") ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const localTestAllowed = localTestMode && url === localTestUrl;
  if ((url !== PROJECT_URL && !localTestAllowed) || !serviceKey) return reply({ error: "Eligibility service is not configured for this isolated staging project.", code: "SERVICE_CONFIG" }, 503, origin);

  try {
    const raw = await req.text();
    if (raw.length > 12000) return reply({ error: "Request is too large.", code: "PAYLOAD_TOO_LARGE" }, 413, origin);
    let body: any;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid JSON.", code: "INVALID_JSON" }, 400, origin); }
    const action = clean(body?.action, 32).toLowerCase();
    if (!["status", "request", "queue", "decide"].includes(action)) {
      return reply({ error: "Unsupported eligibility action.", code: "INVALID_ACTION" }, 400, origin);
    }
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return reply({ error: "Sign in to manage eligibility.", code: "AUTH_REQUIRED" }, 401, origin);

    const publicKey = (localTestMode ? Deno.env.get("R42_TEST_SUPABASE_ANON_KEY") : "") ||
      Deno.env.get("SUPABASE_ANON_KEY") || (() => {
        try { return String(JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || ""); } catch { return ""; }
      })();
    if (!publicKey) return reply({ error: "Eligibility authentication is not configured.", code: "SERVICE_CONFIG" }, 503, origin);

    const auth = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData?.user) return reply({ error: "Your session is invalid or expired.", code: "INVALID_SESSION" }, 401, origin);
    const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const actor = await getUser(adminDb, authData.user.id);
    const reviewer = isTrustedReviewer(actor);

    if (action === "status") {
      if (Object.keys(body).some(key => key !== "action")) return reply({ error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin);
      const latest = await latestEvent(adminDb, actor.id);
      const verified = trustedEligibility(actor);
      return reply({
        status: verified ? "verified" : (latest?.event_type || "not_requested"),
        eligibility_verified: verified,
        reviewer,
        account_type: clean(actor.user_metadata?.account_type || actor.app_metadata?.account_type, 64) || null,
        event_created_at: latest?.created_at || null,
      }, 200, origin);
    }

    if (action === "request") {
      if (Object.keys(body).some(key => key !== "action")) return reply({ error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin);
      const key = req.headers.get("Idempotency-Key") || "";
      if (!UUID_PATTERN.test(key)) return reply({ error: "A valid Idempotency-Key is required.", code: "IDEMPOTENCY_KEY_REQUIRED" }, 400, origin);
      if (!actor.email_confirmed_at) return reply({ error: "Confirm your account email before requesting review.", code: "EMAIL_CONFIRMATION_REQUIRED" }, 403, origin);
      if (isSupervised(actor)) return reply({ error: "Parent-managed accounts are not eligible for this workflow.", code: "SUPERVISED_ACCOUNT_BLOCKED" }, 403, origin);
      const requestedAccountType = accountTypeForRequest(actor);
      if (!requestedAccountType) return reply({ error: "This account has not completed the required account-age attestation. Eligibility cannot be inferred from a profile name or role.", code: "ACCOUNT_ATTESTATION_REQUIRED" }, 403, origin);
      if (trustedEligibility(actor)) return reply({ status: "verified", eligibility_verified: true, already_verified: true }, 200, origin);
      const { data: prior } = await adminDb.from(TABLE).select(EVENT_COLUMNS).eq("idempotency_key", key).maybeSingle();
      if (prior) {
        if (prior.user_id !== actor.id || prior.event_type !== "requested") return reply({ error: "This Idempotency-Key was already used.", code: "IDEMPOTENCY_KEY_REUSED" }, 409, origin);
        return reply({ status: "requested", replayed: true }, 200, origin);
      }
      const latest = await latestEvent(adminDb, actor.id);
      if (latest?.event_type === "requested") return reply({ status: "requested", already_pending: true }, 200, origin);
      const event = await appendEvent(adminDb, {
        user_id: actor.id, event_type: "requested", requested_account_type: requestedAccountType,
        eligibility_policy_version: ELIGIBILITY_POLICY_VERSION, idempotency_key: key, schema_version: 1,
      });
      return reply({ status: "requested", event_created_at: event.created_at }, 200, origin);
    }

    if (!reviewer) return reply({ error: "Only a trusted staging administrator can review eligibility.", code: "REVIEWER_REQUIRED" }, 403, origin);

    if (action === "queue") {
      if (Object.keys(body).some(key => key !== "action")) return reply({ error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin);
      const { data: events, error } = await adminDb.from(TABLE).select(EVENT_COLUMNS)
        .order("event_sequence", { ascending: false }).limit(250);
      if (error) throw new Error("ELIGIBILITY_QUEUE_UNAVAILABLE");
      const seen = new Set<string>();
      const pending = [];
      for (const event of events || []) {
        if (seen.has(event.user_id)) continue;
        seen.add(event.user_id);
        if (event.event_type !== "requested") continue;
        const subject = await getUser(adminDb, event.user_id);
        pending.push({
          user_id: event.user_id,
          email: clean(subject.email, 254),
          display_name: clean(subject.user_metadata?.display_name, 80),
          requested_account_type: event.requested_account_type,
          requested_at: event.created_at,
        });
        if (pending.length >= 50) break;
      }
      return reply({ items: pending, count: pending.length }, 200, origin);
    }

    const allowedKeys = new Set(["action", "target_user_id", "decision", "verification_method", "jurisdiction_policy_reference", "verification_reference", "confirmed_minimum_age"]);
    if (Object.keys(body).some(key => !allowedKeys.has(key))) return reply({ error: "Unsupported request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin);
    const key = req.headers.get("Idempotency-Key") || "";
    const targetId = clean(body?.target_user_id, 64);
    const decision = clean(body?.decision, 24).toLowerCase();
    if (!UUID_PATTERN.test(key) || !UUID_PATTERN.test(targetId)) return reply({ error: "A valid target and Idempotency-Key are required.", code: "INVALID_REQUEST" }, 400, origin);
    if (!["verified", "rejected", "revoked"].includes(decision)) return reply({ error: "Unsupported review decision.", code: "INVALID_DECISION" }, 400, origin);

    const { data: prior } = await adminDb.from(TABLE).select(EVENT_COLUMNS).eq("idempotency_key", key).maybeSingle();
    if (prior) {
      if (prior.user_id !== targetId || prior.reviewer_user_id !== actor.id) return reply({ error: "This Idempotency-Key was already used.", code: "IDEMPOTENCY_KEY_REUSED" }, 409, origin);
      const target = await getUser(adminDb, targetId);
      if (prior.event_type === "verified" && target.app_metadata?.learning_record_eligibility_verified !== true) {
        await setEligibilityMetadata(adminDb, target, prior);
      }
      return reply({ status: prior.event_type, replayed: true, eligibility_verified: trustedEligibility(await getUser(adminDb, targetId)) }, 200, origin);
    }

    const target = await getUser(adminDb, targetId);
    const latest = await latestEvent(adminDb, targetId);
    if (decision === "verified" && latest?.event_type !== "requested") {
      return reply({ error: "Only a pending eligibility request can be approved.", code: "NO_PENDING_REQUEST" }, 409, origin);
    }
    if (decision === "rejected" && latest?.event_type !== "requested") {
      return reply({ error: "Only a pending eligibility request can be rejected.", code: "NO_PENDING_REQUEST" }, 409, origin);
    }
    const requestedAccountType = latest?.requested_account_type || accountTypeForRequest(target);
    if (!ACCOUNT_TYPES.has(requestedAccountType) || isSupervised(target)) {
      return reply({ error: "This account is not eligible for independent-account review.", code: "ACCOUNT_NOT_ELIGIBLE" }, 403, origin);
    }
    if (decision === "verified" && accountTypeForRequest(target) !== requestedAccountType) {
      return reply({ error: "The account's age attestation changed after the review request. Submit a new request.", code: "ACCOUNT_ATTESTATION_CHANGED" }, 409, origin);
    }

    if (decision === "verified") {
      const method = clean(body?.verification_method, 64);
      const policyReference = clean(body?.jurisdiction_policy_reference, 128);
      const providerReference = clean(body?.verification_reference, 160);
      if (body?.confirmed_minimum_age !== true || method !== VERIFICATION_METHOD ||
          !validPolicyReference(policyReference) || !validVerificationReference(providerReference)) {
        return reply({
          error: "Approval requires explicit reviewer confirmation, an approved jurisdiction-policy reference, and an opaque independent age-assurance transaction reference. Do not enter a date of birth or identity-document number.",
          code: "VERIFICATION_EVIDENCE_REQUIRED",
        }, 400, origin);
      }
      // Keep only a hash of the provider transaction reference, never the reference or identity evidence itself.
      const verificationHash = await sha256(providerReference);
      const eligibilityReferenceId = crypto.randomUUID();
      const pendingMetadata = {
        ...(target.app_metadata || {}),
        account_type: requestedAccountType,
        learning_record_eligibility_verified: false,
        learning_record_eligibility_pending: true,
        learning_record_consent_blocked: true,
      };
      const { error: pendingError } = await adminDb.auth.admin.updateUserById(targetId, { app_metadata: pendingMetadata });
      if (pendingError) throw new Error("ELIGIBILITY_PREPARE_FAILED");
      const event = await appendEvent(adminDb, {
        user_id: targetId, event_type: "verified", requested_account_type: requestedAccountType,
        eligibility_policy_version: ELIGIBILITY_POLICY_VERSION,
        eligibility_reference_id: eligibilityReferenceId,
        verification_method: method, jurisdiction_policy_reference: policyReference,
        verification_reference_sha256: verificationHash,
        reviewer_user_id: actor.id, idempotency_key: key, schema_version: 1,
      });
      try {
        await setEligibilityMetadata(adminDb, target, event);
      } catch (error) {
        console.error("Eligibility decision recorded but activation is pending.", { targetId, eventId: event.id });
        return reply({ error: "The verification decision was audited, but activation is pending. Retry the same request with the same Idempotency-Key.", code: "ELIGIBILITY_ACTIVATION_PENDING" }, 503, origin);
      }
      return reply({ status: "verified", eligibility_verified: true, consent_still_required: true }, 200, origin);
    }

    if (decision === "rejected") {
      await clearEligibilityMetadata(adminDb, target);
      await appendEvent(adminDb, {
        user_id: targetId, event_type: "rejected", requested_account_type: requestedAccountType,
        eligibility_policy_version: ELIGIBILITY_POLICY_VERSION, reviewer_user_id: actor.id,
        idempotency_key: key, schema_version: 1,
      });
      return reply({ status: "rejected", eligibility_verified: false }, 200, origin);
    }

    if (decision === "revoked") {
      if (!trustedEligibility(target)) return reply({ error: "This account does not have an active verified eligibility decision.", code: "ELIGIBILITY_NOT_ACTIVE" }, 409, origin);
      await clearEligibilityMetadata(adminDb, target);
      await appendEvent(adminDb, {
        user_id: targetId, event_type: "revoked", requested_account_type: clean(target.app_metadata?.account_type, 64),
        eligibility_policy_version: ELIGIBILITY_POLICY_VERSION, reviewer_user_id: actor.id,
        idempotency_key: key, schema_version: 1,
      });
      return reply({ status: "revoked", eligibility_verified: false }, 200, origin);
    }

    return reply({ error: "Eligibility request could not be completed.", code: "ELIGIBILITY_REQUEST_FAILED" }, 500, origin);
  } catch (error) {
    const code = error instanceof Error ? error.message : "ELIGIBILITY_REQUEST_FAILED";
    const status = code === "IDEMPOTENCY_KEY_REUSED" ? 409 : code === "ACCOUNT_LOOKUP_FAILED" ? 404 : 503;
    console.error("R42 eligibility workflow error:", { code });
    return reply({ error: "Eligibility service could not complete the request. Try again later.", code }, status, origin);
  }
});
