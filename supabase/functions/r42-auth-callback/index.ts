// Staging placeholder only. Supabase's standard Edge Function domain does not serve HTML pages.
Deno.serve((req: Request) => {
  if (req.method !== "GET") {
    return Response.json({ error: "Method not allowed." }, { status: 405, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({
    status: "not_ready",
    code: "STATIC_CALLBACK_HOST_REQUIRED",
    message: "The R42 staging sign-in page must be served from a dedicated static website host. This endpoint cannot serve HTML on the standard Supabase project domain. No authentication session has been changed by this page."
  }, {
    status: 503,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
  });
});