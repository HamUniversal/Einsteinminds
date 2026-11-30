import { createClient } from "npm:@supabase/supabase-js@2";
import { projectConcepts, reviewDueAt, safeText } from "../_shared/learning-evidence.js";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);
const EVENT_COLUMNS = "id,thread_id,path_id,subject_area,concept_key,concept,event_type,outcome,independence,support_level,assessment_key,context_key,source,schema_version,evidence_note,occurred_at,created_at";
const EXPORT_PAGE_SIZE = 250;
const PROJECTION_PAGE_SIZE = 500;
// Projections are returned only when the entire as-of history fits this bound.
// Larger histories fail closed instead of presenting misleading partial mastery.
const MAX_PROJECTION_EVENTS = 5000;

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

/**
 * Read a stable, bounded snapshot of the learner's complete evidence history.
 * created_at is server-generated; freezing it at request start prevents rows
 * added while the pages are being read from shifting offset pagination.
 * The newest records are fetched first when the safety bound is exceeded.
 */
async function fetchProjectionHistory(db: any, userId: string) {
  const snapshotAt = new Date().toISOString();
  const rows: any[] = [];
  let totalRecords = 0;
  let offset = 0;

  while (offset < MAX_PROJECTION_EVENTS) {
    const selection = offset === 0
      ? db.from("learning_evidence_events").select(EVENT_COLUMNS, { count: "exact" })
      : db.from("learning_evidence_events").select(EVENT_COLUMNS);
    const { data, error, count } = await selection
      .eq("user_id", userId)
      .lte("created_at", snapshotAt)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + PROJECTION_PAGE_SIZE - 1);

    if (error) return { rows: [], totalRecords, complete: false, snapshotAt, error };
    const page = data || [];
    if (offset === 0) totalRecords = count ?? page.length;
    rows.push(...page);
    offset += page.length;

    if (page.length < PROJECTION_PAGE_SIZE || rows.length >= totalRecords) break;
    if (!page.length) break;
  }

  return {
    rows,
    totalRecords,
    complete: rows.length >= totalRecords,
    snapshotAt,
    error: null,
  };
}

Deno.serve(async (req: Request) => {
  const requestId = crypto.randomUUID();
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return response({ error: "Origin not allowed.", code: "ORIGIN_NOT_ALLOWED" }, 403, origin, requestId);
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return response({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, origin, requestId);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "").trim();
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
    const raw = await req.text();
    if (raw.length > 8000) return response({ error: "Request is too large.", code: "PAYLOAD_TOO_LARGE" }, 413, origin, requestId);
    let body: any;
    try { body = JSON.parse(raw); } catch { return response({ error: "Invalid JSON.", code: "INVALID_JSON" }, 400, origin, requestId); }
    const action = safeText(body?.action, 32).toLowerCase();
    if (!["summary", "review_queue", "export"].includes(action)) return response({ error: "Unsupported learning-record action.", code: "INVALID_ACTION" }, 400, origin, requestId);

    if (action === "export") {
      const offset = Math.max(0, Math.min(100000, Number.isInteger(body?.offset) ? body.offset : 0));
      const { data: events, error, count } = await db.from("learning_evidence_events")
        .select(EVENT_COLUMNS, { count: "exact" })
        .eq("user_id", user.id)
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
        ok: true, schema_version: 1, records: rows,
        next_offset: nextOffset,
        total_records: count || 0,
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
      const queue = concepts.map(item => ({
        subject_area: item.subject_area,
        concept_key: item.concept_key,
        concept: item.concept,
        status: item.status,
        last_outcome: item.last_outcome,
        last_evidence_at: item.last_evidence_at,
        due_at: reviewDueAt(item),
      })).filter(item => item.due_at && Date.parse(item.due_at) <= now)
        .sort((a,b) => Date.parse(a.due_at) - Date.parse(b.due_at)).slice(0, 40);
      return response({
        ok: true,
        review_policy: "r42-baseline-v1",
        items: queue,
        evidence_count: history.totalRecords,
        history_complete: true,
        snapshot_at: history.snapshotAt,
      }, 200, origin, requestId);
    }

    const counts = { secure: 0, developing: 0, unassessed: 0 };
    for (const item of concepts) counts[item.status] = (counts[item.status] || 0) + 1;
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
