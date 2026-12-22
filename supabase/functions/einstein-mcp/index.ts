import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  hostHeaderValidationResponse,
  originValidationResponse,
} from "npm:@modelcontextprotocol/server@2.6.0";
import { createEinsteinMcpHandler } from "./server.ts";
import { searchPublishedResources } from "./resources.ts";

const allowedOriginHostnames = [
  "einsteinminds.com",
  "www.einsteinminds.com",
];

const corsHeaders = (origin: string | null) => {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, mcp-protocol-version, mcp-session-id, last-event-id, accept",
    "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
};

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    return new Response(JSON.stringify({ error: "mcp_service_not_configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  let projectHost: string;
  try {
    projectHost = new URL(supabaseUrl).hostname;
  } catch {
    return new Response(JSON.stringify({ error: "mcp_service_not_configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const isLocalSupabase = ["localhost", "127.0.0.1", "kong"].includes(projectHost);
  const allowedHostnames = isLocalSupabase
    ? [projectHost, "localhost", "127.0.0.1", "kong", "supabase_edge_runtime_einsteinminds"]
    : [projectHost, "edge-runtime.supabase.com"];
  // Supabase's hosted Edge Runtime normalizes the in-function Host header to
  // edge-runtime.supabase.com. Allow that exact platform hostname, not a wildcard.
  const hostRejection = hostHeaderValidationResponse(request, allowedHostnames);
  if (hostRejection) return hostRejection;

  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      const localOrigin = parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1";
      if (parsedOrigin.protocol !== "https:" && !(localOrigin && parsedOrigin.protocol === "http:")) {
        return new Response(JSON.stringify({ error: "origin_not_allowed" }), {
          status: 403,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
    } catch {
      return new Response(JSON.stringify({ error: "origin_not_allowed" }), {
        status: 403,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
  }

  const originRejection = originValidationResponse(request, allowedOriginHostnames);
  if (originRejection) return originRejection;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  const handler = createEinsteinMcpHandler({
    searchResources: (input) => searchPublishedResources(input, { supabaseUrl, anonKey }),
  });

  try {
    const response = await handler.fetch(request);
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(origin))) headers.set(key, value);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return new Response(JSON.stringify({ error: "mcp_request_failed" }), {
      status: 500,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8" },
    });
  }
});
