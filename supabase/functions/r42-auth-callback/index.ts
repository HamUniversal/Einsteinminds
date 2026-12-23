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
  if (redirect.ok !== true || typeof redirect.location !== "string") {
    const errorCode = typeof redirect.code === "string" ? redirect.code : "INVALID_CALLBACK_URL";
    const errorStatus = typeof redirect.status === "number" ? redirect.status : 400;
    return jsonError("The Auth callback parameters are invalid.", errorCode, errorStatus);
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
