import { buildStagingAuthCallbackRedirect } from "../_shared/r42-auth-callback-redirect.mjs";

function jsonError(message: string, code: string, status: number) {
  return new Response(JSON.stringify({ error: message, code }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Vary": "Origin",
    },
  });
}

Deno.serve((req: Request) => {
  if (req.method !== "GET") {
    return jsonError("Method not allowed.", "METHOD_NOT_ALLOWED", 405);
  }

  const redirect = buildStagingAuthCallbackRedirect(req.url);
  if (!redirect.ok) {
    return jsonError("The Auth callback parameters are invalid.", redirect.code, redirect.status);
  }

  return new Response(null, {
    status: 302,
    headers: {
      "Location": redirect.location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
