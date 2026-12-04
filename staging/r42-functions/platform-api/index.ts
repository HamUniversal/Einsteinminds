import { createClient } from "npm:@supabase/supabase-js@2";

const PROJECT_URL = "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const ALLOWED_ORIGINS = new Set(["https://einsteinminds.com", "https://www.einsteinminds.com", "http://localhost:8888"]);

function allowedOrigin(origin: string | null) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && !u.port && u.hostname.endsWith(".hostingersite.com");
  } catch { return false; }
}

function responseHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}

function reply(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}

function publicKey() {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY") || "";
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return String(parsed.default || legacy);
  } catch {
    return legacy;
  }
}

function clean(value: unknown, max = 500) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, max) : "";
}

function localDate(timeZone: string) {
  let zone = timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(new Date());
  } catch { zone = "UTC"; }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const get = (name: string) => parts.find(p => p.type === name)?.value || "00";
  return { date: get("year") + "-" + get("month") + "-" + get("day"), time_zone: zone };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: responseHeaders(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405, origin);

  const configuredUrl = Deno.env.get("SUPABASE_URL") || "";
  if (configuredUrl.replace(/\/+$/, "") !== PROJECT_URL) {
    return reply({ error: "This isolated staging service is not configured for the R42 staging project." }, 503, origin);
  }

  try {
    const raw = await req.text();
    if (raw.length > 500_000) return reply({ error: "The request is too large." }, 413, origin);
    let body: any;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid request." }, 400, origin); }
    const action = clean(body?.action, 48).toLowerCase();

    if (action === "provider_directory") {
      return reply({ items: [], staging_fixture: true }, 200, origin);
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const key = publicKey();
    if (!key || !token) return reply({ error: "A signed-in staging session is required." }, 401, origin);

    const auth = createClient(PROJECT_URL, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return reply({ error: "A valid signed-in staging session is required." }, 401, origin);

    // User-scoped client only. No service-role key, admin client, or privileged write path.
    const db = createClient(PROJECT_URL, key, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false }
    });

    if (action === "summary") {
      const [{ data: profile, error: profileError }, { data: workspace, error: workspaceError }] = await Promise.all([
        db.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
        db.from("user_workspaces").select("state,updated_at").eq("user_id", user.id).maybeSingle()
      ]);
      if (profileError || workspaceError) {
        return reply({ error: "The isolated staging account profile is unavailable." }, 503, origin);
      }
      const date = localDate(clean(body?.time_zone, 80));
      return reply({
        user: {
          id: user.id,
          email: clean(user.email, 254),
          email_verified: !!user.email_confirmed_at,
          name: clean(profile?.display_name, 80) || clean(user.user_metadata?.display_name, 80) || clean(user.email, 254).split("@")[0]
        },
        entitlement: {
          plan: "free",
          billing: "monthly",
          admin: false,
          unlimited: false,
          contribution: "none",
          staging_only: true
        },
        workspace: workspace?.state && typeof workspace.state === "object" ? workspace.state : null,
        staging_only: true,
        quota_note: "Staging quota is enforced by the isolated R42 Agent; this account summary does not read or copy production billing or quota records.",
        date: date.date,
        time_zone: date.time_zone
      }, 200, origin);
    }

    if (action === "profile_save") {
      const display_name = clean(body?.display_name, 80);
      if (!display_name) return reply({ error: "A display name is required." }, 400, origin);
      const { error } = await db.from("profiles").upsert(
        { id: user.id, display_name },
        { onConflict: "id" }
      );
      if (error) return reply({ error: "The staging profile could not be saved." }, 503, origin);
      return reply({ saved: true, staging_only: true }, 200, origin);
    }

    if (action === "workspace_save") {
      const state = body?.state;
      if (!state || typeof state !== "object" || Array.isArray(state) || JSON.stringify(state).length > 450_000) {
        return reply({ error: "Workspace data is invalid or too large." }, 400, origin);
      }
      const { error } = await db.from("user_workspaces").upsert(
        { user_id: user.id, state, updated_at: new Date().toISOString() },
        { onConflict: "user_id" }
      );
      if (error) return reply({ error: "The staging workspace could not be saved." }, 503, origin);
      return reply({ saved: true, staging_only: true }, 200, origin);
    }

    return reply({
      error: "This operation is intentionally disabled in isolated R42 staging.",
      code: "STAGING_OPERATION_DISABLED",
      staging_only: true
    }, 501, origin);
  } catch (error) {
    console.error("R42 staging platform-api error:", error);
    return reply({ error: "The staging account request could not be completed." }, 500, origin);
  }
});
