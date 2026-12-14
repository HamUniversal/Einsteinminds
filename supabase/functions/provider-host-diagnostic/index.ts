import { createClient } from "npm:@supabase/supabase-js@2";
import { isTrustedAdmin } from "../_shared/admin-auth.mjs";
import { buildPrimaryProviderHostDiagnostic } from "../_shared/provider-host-diagnostic.mjs";

const allowedOrigins = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);

function isAllowedOrigin(origin: string | null) {
  if (!origin || allowedOrigins.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:"
      && !parsed.port
      && parsed.hostname.endsWith(".hostingersite.com");
  } catch {
    return false;
  }
}

function headers(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && isAllowedOrigin(origin)
      ? origin
      : "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
}

function respond(data: Record<string, unknown>, status: number, origin: string | null) {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  if (!isAllowedOrigin(origin)) {
    return respond({ error: "Origin not allowed." }, 403, origin);
  }
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: headers(origin) });
  }
  if (request.method !== "POST") {
    return respond({ error: "Method not allowed." }, 405, origin);
  }

  try {
    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\\s+/i, "").trim();
    if (!/^eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(token)) {
      return respond({ error: "A valid signed-in session is required." }, 401, origin);
    }

    const projectUrl = Deno.env.get("SUPABASE_URL") || "";
    let publishableKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (!publishableKey) {
      try {
        publishableKey = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || "";
      } catch {
        publishableKey = "";
      }
    }
    if (!projectUrl || !publishableKey) {
      return respond({ error: "The authentication service is not configured." }, 503, origin);
    }

    const supabase = createClient(projectUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      return respond({ error: "The signed-in session is invalid or expired." }, 401, origin);
    }
    if (!isTrustedAdmin(user, Deno.env.get("ADMIN_EMAILS"))) {
      return respond({ error: "Administrator access is required." }, 403, origin);
    }

    // This diagnostic never contacts the provider and never reads provider keys.
    const result = buildPrimaryProviderHostDiagnostic(Deno.env.get("LLM_BASE_URL"));
    return respond(result, 200, origin);
  } catch {
    return respond({ error: "Provider configuration diagnostic failed." }, 500, origin);
  }
});
