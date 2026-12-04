const PROJECT_URL = "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const DESTINATIONS: Record<string, { url: string; host: string }> = {
  "11111111-1111-4111-8111-111111111111": { url: "https://example.org/", host: "example.org" },
  "22222222-2222-4222-8222-222222222222": { url: "https://example.com/", host: "example.com" }
};

function allowedOrigin(origin: string | null) {
  if (!origin) return true;
  if (origin === "https://einsteinminds.com" || origin === "https://www.einsteinminds.com" || origin === "http://localhost:8888") return true;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && !u.port && u.hostname.endsWith(".hostingersite.com");
  } catch { return false; }
}

function reply(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store"
    }
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": origin || "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin"
  }});
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405, origin);
  if ((Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "") !== PROJECT_URL) {
    return reply({ error: "This fixture service is only available in R42 staging." }, 503, origin);
  }

  try {
    const body: any = await req.json();
    const id = String(body?.resource_id || "");
    const fixture = DESTINATIONS[id];
    if (!fixture) return reply({ error: "Staging fixture resource not found." }, 404, origin);
    return reply({
      destination_url: fixture.url,
      provider_host: fixture.host,
      utm_applied: false,
      tracked: false,
      staging_fixture: true
    }, 200, origin);
  } catch {
    return reply({ error: "Invalid staging outbound request." }, 400, origin);
  }
});
