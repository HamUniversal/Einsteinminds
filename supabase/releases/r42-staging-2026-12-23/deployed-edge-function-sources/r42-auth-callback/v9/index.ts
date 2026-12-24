// R42 staging auth callback bridge.
// Send verified staging email links directly to the staging app.
// Supabase Auth may return tokens in the URL fragment or a PKCE code in the
// query string. The app's Supabase JS client has detectSessionInUrl enabled,
// and its recovery handler recognizes auth=recovery / type=recovery.
// This bridge is staging-only; it must never be deployed to production.

const STAGING_APP_URL = "https://einsteinminds.com/r42-staging-app/";

Deno.serve((req: Request) => {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({
      error: "Method not allowed.",
      code: "METHOD_NOT_ALLOWED",
    }), {
      status: 405,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Allow": "GET",
      },
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      // When the redirect target omits a fragment, browsers inherit the
      // original fragment per URL redirect processing. This preserves the
      // verified Supabase session for the staging app to consume.
      "Location": STAGING_APP_URL,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
