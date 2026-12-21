import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPPORTED_SYSTEM_CODES = new Set([
  "US",
  "ENG",
  "CAN",
  "CHN",
  "FIN",
  "SGP",
  "IND",
  "ESP",
  "FRA",
  "DEU",
  "ITA",
  "PRT",
  "RUS",
  "TUR",
  "SAU",
  "KOR",
  "JPN",
  "KEN",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const authorization = req.headers.get("Authorization") || "";
  if (!/^Bearer\\s+\\S+$/i.test(authorization)) return json(401, { error: "authentication_required" });
  const accessToken = authorization.replace(/^Bearer\\s+/i, "").trim();

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json(503, { error: "catalogue_preview_not_configured" });

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !authData.user) return json(401, { error: "invalid_session" });

  let body: unknown;
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "invalid_request" });
  const systemCode = (body as Record<string, unknown>).systemCode;
  if (systemCode !== undefined && systemCode !== null &&
      (typeof systemCode !== "string" || !SUPPORTED_SYSTEM_CODES.has(systemCode))) {
    return json(400, { error: "unsupported_system_code" });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.rpc("curriculum_catalogue_preview_v1", {
    p_system_code: systemCode ?? null,
  });
  if (error) return json(500, { error: "catalogue_read_failed" });
  return json(200, { ok: true, catalogue: data });
});
