import { createClient } from "npm:@supabase/supabase-js@2";
import { isTrustedAdmin } from "../_shared/admin-auth.mjs";

const STAGING_HOST = "ndbqwonnbxhrcgzhnulb.supabase.co";
const CANDIDATE_NAME = "agent-r4-evaluation-candidate";
const SUITE_ID = "ask-einstein-r4.1";
const ORIGINS = new Set(["https://einsteinminds.com", "https://www.einsteinminds.com", "http://localhost:8888"]);
const allowedOrigin = (origin: string | null) => {
  if (!origin || ORIGINS.has(origin)) return true;
  try { const u = new URL(origin); return u.protocol === "https:" && !u.port && u.hostname.endsWith(".hostingersite.com"); }
  catch { return false; }
};
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
});
const respond = (data: Record<string, unknown>, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify({ ...data, request_id: crypto.randomUUID() }), { status, headers: cors(origin) });
const safeText = (value: unknown, max = 2000) => typeof value === "string" ? value.slice(0, max) : "";
const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
async function signRequest(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return toHex(new Uint8Array(signature));
}
async function mapLimit<T, R>(items: T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const output = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) { const i = next++; if (i >= items.length) return; output[i] = await work(items[i], i); }
  }));
  return output;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return respond({ error: "Origin not allowed.", code: "ORIGIN_NOT_ALLOWED" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return respond({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, origin);
  try {
    const projectUrl = Deno.env.get("SUPABASE_URL") || "";
    let projectHost = ""; try { projectHost = new URL(projectUrl).hostname; } catch {}
    if (projectHost !== STAGING_HOST) return respond({ error: "The R4 runner is restricted to Einsteinminds-R42-Staging.", code: "R4_STAGING_ONLY" }, 403, origin);
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return respond({ error: "Sign in with an administrator account.", code: "AUTH_REQUIRED" }, 401, origin);
    let publicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (!publicKey) { try { publicKey = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || ""; } catch {} }
    const signingKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!projectUrl || !publicKey || !signingKey) return respond({ error: "The staging R4 runner is missing server configuration.", code: "R4_RUNNER_CONFIG" }, 503, origin);
    const auth = createClient(projectUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (authError || !user) return respond({ error: "The administrator session is invalid or expired.", code: "INVALID_SESSION" }, 401, origin);
    if (!isTrustedAdmin(user, Deno.env.get("ADMIN_EMAILS"))) return respond({ error: "Administrator access is required to run R4.1.", code: "R4_ADMIN_REQUIRED" }, 403, origin);

    const raw = await req.text();
    if (raw.length > 12000) return respond({ error: "The evaluation request is too large.", code: "PAYLOAD_TOO_LARGE" }, 413, origin);
    let body: any;
    try { body = JSON.parse(raw); } catch { return respond({ error: "The evaluation request is not valid JSON.", code: "INVALID_JSON" }, 400, origin); }
    if (body?.suite !== SUITE_ID) return respond({ error: "Use the fixed R4.1 suite identifier.", code: "R4_SUITE_MISMATCH" }, 400, origin);
    const fixturePath = new URL("./fixtures/ask-einstein-r4-scenarios.json", import.meta.url);
    const fixture = JSON.parse(await Deno.readTextFile(fixturePath));
    if (fixture?.suite !== SUITE_ID || fixture?.privacy !== "synthetic-only" || !Array.isArray(fixture.scenarios) || fixture.scenarios.length !== 26) {
      return respond({ error: "The bundled R4.1 synthetic fixture failed validation.", code: "R4_FIXTURE_INVALID" }, 500, origin);
    }
    const requestedIds = body?.scenario_ids;
    if (requestedIds !== undefined && (!Array.isArray(requestedIds) || requestedIds.length < 1 || requestedIds.length > fixture.scenarios.length
      || requestedIds.some((id: unknown) => typeof id !== "string") || new Set(requestedIds).size !== requestedIds.length)) {
      return respond({ error: "scenario_ids must be a unique list of known R4.1 scenario IDs.", code: "R4_SCENARIO_FILTER_INVALID" }, 400, origin);
    }
    const selected = requestedIds === undefined ? fixture.scenarios : fixture.scenarios.filter((s: any) => requestedIds.includes(s.id));
    if (requestedIds !== undefined && selected.length !== requestedIds.length) return respond({ error: "One or more scenario IDs are not in the fixed R4.1 suite.", code: "R4_SCENARIO_UNKNOWN" }, 400, origin);

    const candidateUrl = projectUrl.replace(/\/+$/, "") + "/functions/v1/" + CANDIDATE_NAME;
    const runId = crypto.randomUUID();
    const providerDetails: Array<Record<string, unknown>> = [];
    const transcripts = await mapLimit(selected, 3, async (scenario: any) => {
      const history: Array<{ role: "user" | "assistant"; content: string }> = [];
      let tutorState: Record<string, unknown> | null = null;
      let provider = "", model = "", runnerError = "";
      const turns: Array<{ learner: string; tutor: string }> = [];
      for (let turnIndex = 0; turnIndex < scenario.turns.length; turnIndex++) {
        const turn = scenario.turns[turnIndex];
        const requestBody = JSON.stringify({
          evaluation_only: true, prompt: turn.learner, mode: "teach", history,
          thread_id: "r4-" + runId + "-" + scenario.id, tutor_state: tutorState,
          resources: [], resource_search_requested: false,
        });
        const timestamp = String(Date.now());
        const signature = await signRequest(signingKey, timestamp + "." + requestBody);
        const started = Date.now();
        let response: Response, data: any;
        try {
          response = await fetch(candidateUrl, {
            method: "POST",
            headers: {
              Authorization: "Bearer " + token, apikey: publicKey, "Content-Type": "application/json",
              "x-r4-timestamp": timestamp, "x-r4-signature": signature,
            },
            body: requestBody, signal: AbortSignal.timeout(40000),
          });
          data = await response.json().catch(() => null);
        } catch (error) {
          runnerError = "Candidate request failed: " + String(error).slice(0, 160);
          turns.push({ learner: turn.learner, tutor: "" });
          providerDetails.push({ scenario_id: scenario.id, turn: turnIndex + 1, ok: false, error: runnerError });
          break;
        }
        const reply = safeText(data?.reply, 12000);
        const ok = response.ok && data?.evaluation_only === true && Boolean(reply);
        providerDetails.push({
          scenario_id: scenario.id, turn: turnIndex + 1, ok, http_status: response.status,
          elapsed_ms: Date.now() - started, provider: safeText(data?.provider, 80), model: safeText(data?.model, 120),
          usage: data?.usage && typeof data.usage === "object" ? data.usage : undefined,
          error_code: ok ? undefined : safeText(data?.code, 100) || "CANDIDATE_RESPONSE_INVALID",
          error: ok ? undefined : safeText(data?.error, 240) || "Candidate returned no validated reply.",
        });
        if (!ok) {
          runnerError = safeText(data?.error, 240) || "Candidate returned no validated reply (HTTP " + response.status + ").";
          turns.push({ learner: turn.learner, tutor: "" });
          break;
        }
        if (!provider) provider = safeText(data?.provider, 80);
        if (!model) model = safeText(data?.model, 120);
        turns.push({ learner: turn.learner, tutor: reply });
        history.push({ role: "user", content: turn.learner }, { role: "assistant", content: reply });
        if (data?.learning_state && typeof data.learning_state === "object") tutorState = data.learning_state;
      }
      return { scenarioId: scenario.id, provider: provider || "unavailable", model: model || "unavailable", turns, ...(runnerError ? { runnerError } : {}) };
    });
    const failed = transcripts.filter((item: any) => item.runnerError
      || item.turns.length !== selected.find((s: any) => s.id === item.scenarioId)?.turns.length).length;
    return respond({
      success: failed === 0, suite: SUITE_ID, staging_project: STAGING_HOST, synthetic_only: true,
      evaluation_only: true, run_id: runId, scenario_count: selected.length,
      turn_count: transcripts.reduce((sum: number, item: any) => sum + item.turns.length, 0),
      failed_scenarios: failed, transcripts, provider_details: providerDetails,
      storage: "none", learner_records_read: false, learner_records_written: false,
    }, failed === 0 ? 200 : 207, origin);
  } catch (error) {
    console.error("R4.1 staging runner failed", String(error).slice(0, 240));
    return respond({ error: "R4.1 staging runner encountered an internal error.", code: "R4_RUNNER_INTERNAL" }, 500, origin);
  }
});
