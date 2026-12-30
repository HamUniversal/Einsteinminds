import { createClient } from "npm:@supabase/supabase-js@2";
import { requireActiveGeaSession } from "../_shared/gea-session-guard.ts";
import {
  fetchProjectionHistory,
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
  MAX_PROJECTION_EVENTS,
  projectConcepts,
  reviewDueAt,
  safeText,
} from "../_shared/learning-evidence.js";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);
const EVENT_COLUMNS = "id,consent_event_id,thread_id,path_id,subject_area,concept_key,concept,event_type,outcome,independence,independence_basis,support_level,assessment_key,context_key,source,schema_version,evidence_note,occurred_at,created_at";
const EXPORT_PAGE_SIZE = 250;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}
function response(data: Record<string, unknown>, status: number, origin: string | null, requestId: string) {
  return new Response(JSON.stringify({ ...data, request_id: requestId }), { status, headers: headers(origin) });
}

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return response({ error: "Origin not allowed.", code: "ORIGIN_NOT_ALLOWED" }, 403, origin, requestId);
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return response({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, origin, requestId);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return response({ error: "Sign in to view your learning record.", code: "AUTH_REQUIRED" }, 401, origin, requestId);
  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    let publicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (!publicKey) {
      try { publicKey = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || ""; } catch {}
    }
    if (!url || !publicKey) return response({ error: "Learning record service is not configured.", code: "SERVICE_CONFIG" }, 503, origin, requestId);
    const db = createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return response({ error: "Your session is invalid or expired.", code: "INVALID_SESSION" }, 401, origin, requestId);
    const sessionGuardServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!sessionGuardServiceKey) return response({ error: "Learning record access is not configured.", code: "SESSION_GUARD_CONFIG" }, 503, origin, requestId);
    const sessionDb = createClient(url, sessionGuardServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const sessionGate = await requireActiveGeaSession(sessionDb, token, user.id);
    if (!sessionGate.ok) return response({ error: sessionGate.message, code: sessionGate.code }, sessionGate.status, origin, requestId);
    const raw = await req.text();
    if (raw.length > 8000) return response({ error: "Request is too large.", code: "PAYLOAD_TOO_LARGE" }, 413, origin, requestId);
    let body: any;
    try { body = JSON.parse(raw); } catch { return response({ error: "Invalid JSON.", code: "INVALID_JSON" }, 400, origin, requestId); }
    const action = safeText(body?.action, 32).toLowerCase();
    if (!["summary", "review_queue", "export", "delete_record"].includes(action)) return response({ error: "Unsupported learning-record action.", code: "INVALID_ACTION" }, 400, origin, requestId);

    if (action === "delete_record") {
          const allowedDeleteKeys = new Set(["action", "confirmed", "confirmation_phrase"]);
          if (Object.keys(body || {}).some(key => !allowedDeleteKeys.has(key))) {
            return response({ error: "Unsupported deletion request fields.", code: "INVALID_REQUEST_FIELDS" }, 400, origin, requestId);
          }
          if (body.confirmed !== true || safeText(body.confirmation_phrase, 64) !== "DELETE MY LEARNING RECORD") {
            return response({ error: "Type the exact confirmation phrase to delete this learning record.", code: "DELETE_CONFIRMATION_REQUIRED" }, 400, origin, requestId);
          }
          const idempotencyKey = (req.headers.get("Idempotency-Key") || "").trim();
          if (!UUID_PATTERN.test(idempotencyKey)) {
            return response({ error: "A valid Idempotency-Key is required.", code: "IDEMPOTENCY_KEY_REQUIRED" }, 400, origin, requestId);
          }
          const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
          if (!serviceKey) return response({ error: "Learning-record deletion is not configured.", code: "DELETE_SERVICE_CONFIG" }, 503, origin, requestId);
          const adminDb = createClient(url, serviceKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data: freshData, error: freshError } = await adminDb.auth.admin.getUserById(user.id);
          if (freshError || !freshData?.user) {
            return response({ error: "Your account status could not be verified for deletion.", code: "DELETE_ACCOUNT_LOOKUP_FAILED" }, 503, origin, requestId);
          }
          const { error: blockError } = await adminDb.auth.admin.updateUserById(user.id, {
            app_metadata: {
              ...(freshData.user.app_metadata || {}),
              learning_record_consent_blocked: true,
            },
          });
          if (blockError) {
            console.error("Learning record deletion safety block failed", { requestId });
            return response({ error: "Deletion could not be started safely. Please retry.", code: "DELETE_SAFETY_BLOCK_FAILED" }, 503, origin, requestId);
          }
          const { data: deletionRows, error: deletionError } = await adminDb.rpc("delete_learning_record", {
            p_user_id: user.id,
            p_idempotency_key: idempotencyKey,
          });
          if (deletionError) {
            console.error("Learning record deletion failed after access was blocked", { requestId, code: deletionError.code });
            return response({
              error: "Future learning-record access is blocked, but deletion could not be completed. Please retry with a new confirmation.",
              code: "DELETE_INCOMPLETE_ACCESS_BLOCKED",
              access_disabled: true,
            }, 503, origin, requestId);
          }
          const deletion = Array.isArray(deletionRows) ? deletionRows[0] : deletionRows;
          if (!deletion || typeof deletion !== "object") {
            return response({
              error: "Future learning-record access is blocked, but deletion confirmation was unavailable. Please retry.",
              code: "DELETE_RESULT_UNAVAILABLE",
              access_disabled: true,
            }, 503, origin, requestId);
          }
          const evidenceDeleted = Number(deletion.deleted_evidence_events) || 0;
          const sessionsDeleted = Number(deletion.deleted_assessment_sessions) || 0;
          const consentAuditRetained = deletion.consent_audit_retained === true;
          console.info("Learning record deletion completed", {
            requestId,
            deletedEvidenceEvents: evidenceDeleted,
            deletedAssessmentSessions: sessionsDeleted,
            consentAuditRetained,
          });
          return response({
            ok: true,
            scope: "learning_evidence_and_assessment_sessions",
            deleted_evidence_events: evidenceDeleted,
            deleted_assessment_sessions: sessionsDeleted,
            consent_audit_retained: consentAuditRetained,
            future_collection_disabled: true,
          }, 200, origin, requestId);
        }

    if (!hasTrustedLearningRecordEligibility(user)) {
      return response({
        error: "This account has not completed the required eligibility checks.",
        code: "LEARNING_RECORD_NOT_ELIGIBLE",
      }, 403, origin, requestId);
    }
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!serviceKey) return response({
      error: "Learning record authorization is not configured.",
      code: "CONSENT_SERVICE_CONFIG",
    }, 503, origin, requestId);
    const consentDb = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const consentState = await getLatestLearningRecordConsent(consentDb, user);
    if (consentState.error) {
      console.error("Learning record consent lookup failed", { requestId, code: consentState.error.code });
      return response({
        error: "Your learning-record permission could not be verified.",
        code: "CONSENT_STATUS_UNAVAILABLE",
      }, 503, origin, requestId);
    }
    if (!consentState.enabled) {
      return response({
        error: "Learning records are not enabled for this account.",
        code: "LEARNING_RECORD_NOT_ENABLED",
      }, 403, origin, requestId);
    }


    if (action === "export") {
      const offset = Math.max(0, Math.min(100000, Number.isInteger(body?.offset) ? body.offset : 0));
      let snapshotAt = new Date().toISOString();
      if (body?.snapshot_at !== undefined) {
        const snapshotTime = Date.parse(String(body.snapshot_at));
        if (!Number.isFinite(snapshotTime)) return response({ error: "Invalid export snapshot.", code: "INVALID_SNAPSHOT" }, 400, origin, requestId);
        snapshotAt = new Date(snapshotTime).toISOString();
      }
      const { data: events, error, count } = await db.from("learning_evidence_events")
        .select(EVENT_COLUMNS, { count: "exact" })
        .eq("user_id", user.id)
        .lte("created_at", snapshotAt)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + EXPORT_PAGE_SIZE - 1);
      if (error) {
        console.error("Learning record export failed", { requestId, code: error.code });
        return response({ error: "Your learning record is temporarily unavailable.", code: "RECORD_SERVICE_UNAVAILABLE" }, 503, origin, requestId);
      }
      const rows = events || [];
      const nextOffset = offset + rows.length < (count || 0) ? offset + rows.length : null;
      return response({
        ok: true,
        schema_version: 1,
        records: rows,
        next_offset: nextOffset,
        total_records: count || 0,
        snapshot_at: snapshotAt,
      }, 200, origin, requestId);
    }

    const history = await fetchProjectionHistory(db, user.id);
    if (history.error) {
      console.error("Learning record projection query failed", { requestId, code: history.error.code });
      return response({ error: "Your learning record is temporarily unavailable.", code: "RECORD_SERVICE_UNAVAILABLE" }, 503, origin, requestId);
    }
    if (!history.complete) {
      return response({
        ok: false,
        code: "HISTORY_LIMIT_EXCEEDED",
        error: "The learning history is larger than the safe projection limit. No partial mastery or review conclusions were generated.",
        total_records: history.totalRecords,
        maximum_supported_records: MAX_PROJECTION_EVENTS,
        history_complete: false,
        snapshot_at: history.snapshotAt,
      }, 413, origin, requestId);
    }

    const concepts = projectConcepts(history.rows);
    if (action === "review_queue") {
      const now = Date.now();
      const horizonDays = 14;
      const upcomingUntil = now + horizonDays * 24 * 60 * 60 * 1000;
      const dueItems = [];
      const upcomingItems = [];
      for (const item of concepts) {
        const dueAt = reviewDueAt(item);
        if (!dueAt) continue;
        const candidate = {
          subject_area: item.subject_area,
          concept_key: item.concept_key,
          concept: item.concept,
          status: item.status,
          review_status: item.review_status,
          last_outcome: item.last_outcome,
          last_evidence_at: item.last_evidence_at,
          due_at: dueAt,
        };
        const dueTime = Date.parse(dueAt);
        if (dueTime <= now) dueItems.push(candidate);
        else if (dueTime <= upcomingUntil) upcomingItems.push(candidate);
      }
      const sortByDue = (a: { due_at: string }, b: { due_at: string }) =>
        Date.parse(a.due_at) - Date.parse(b.due_at);
      dueItems.sort(sortByDue);
      upcomingItems.sort(sortByDue);
      return response({
        ok: true,
        review_policy: "r42-baseline-v1",
        review_horizon_days: horizonDays,
        items: dueItems.slice(0, 40),
        upcoming_items: upcomingItems.slice(0, 40),
        due_count: dueItems.length,
        upcoming_count: upcomingItems.length,
        evidence_count: history.totalRecords,
        history_complete: true,
        snapshot_at: history.snapshotAt,
      }, 200, origin, requestId);
    }

    const counts: Record<"secure" | "developing" | "unassessed", number> = {
      secure: 0, developing: 0, unassessed: 0,
    };
    for (const item of concepts) {
      if (item.status === "secure" || item.status === "developing" || item.status === "unassessed") {
        counts[item.status] += 1;
      }
    }
    return response({
      ok: true,
      schema_version: 1,
      calculation_version: "r42-projection-v1",
      evidence_count: history.totalRecords,
      evaluated_evidence_count: history.rows.length,
      concept_count: concepts.length,
      mastery: counts,
      concepts: concepts.slice(0, 80).map(({ last_event, ...item }) => item),
      history_complete: true,
      snapshot_at: history.snapshotAt,
    }, 200, origin, requestId);
  } catch (error) {
    console.error("Learning record request failed", { requestId, error: String(error).slice(0, 240) });
    return response({ error: "Learning record request failed.", code: "INTERNAL_ERROR" }, 500, origin, requestId);
  }
});
