// R42 staging auth callback bridge.
// Route verified staging email links directly to the isolated staging app.
// Supabase Auth may return a URL fragment or PKCE authorization code in the
// browser redirect. The app's Supabase JS client has detectSessionInUrl enabled
// and its recovery handler supports auth=recovery / type=recovery.
// Staging only: never deploy this function to the production project.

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
      // Browser URL redirect processing inherits the original fragment when
      // the Location header does not specify one, allowing Supabase JS in the
      // staging app to process the verified session without exposing tokens.
      "Location": STAGING_APP_URL,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
