// R42 staging auth callback bridge.
// Auth tokens are delivered in the URL fragment by Supabase Auth. The HTTP
// redirect deliberately omits a fragment; RFC 9110 requires the user agent
// to inherit the original fragment onto the redirect target.
const STATIC_CALLBACK_URL = "https://einsteinminds.com/r42-staging-callback/";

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
      "Location": STATIC_CALLBACK_URL,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
});