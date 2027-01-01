import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildEinsteinAgentResponsesRequest,
  extractEinsteinAgentReply,
  validateEinsteinAgentMessage,
} from "./policy.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const REQUEST_TIMEOUT_MS = 45_000;

function response(
  body: Record<string, unknown>,
  status: number,
  origin: string | null,
  requestId: string,
): Response {
  const allowedOrigin = origin && ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://www.einsteinminds.com";
  return new Response(JSON.stringify({ ...body, request_id: requestId }), {
    status,
    headers: {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function readLimitedBody(request: Request, maximumBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function bearerToken(request: Request): string | null {
  const value = request.headers.get("Authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(value);
  return match?.[1]?.trim() || null;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  const requestId = crypto.randomUUID();

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return response({ error: "origin_not_allowed" }, 403, origin, requestId);
  }
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin || "https://www.einsteinminds.com",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (request.method !== "POST") {
    return response({ error: "method_not_allowed" }, 405, origin, requestId);
  }

  // Fail closed: the feature is unavailable until an owner explicitly enables it.
  if (Deno.env.get("EINSTEIN_AGENT_ENABLED") !== "true") {
    return response({ error: "einstein_agent_not_enabled" }, 503, origin, requestId);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const openAiApiKey = Deno.env.get("OPENAI_API_KEY");
  const model = Deno.env.get("EINSTEIN_AGENT_MODEL");

  if (!supabaseUrl || !supabaseAnonKey || !openAiApiKey || !model) {
    return response({ error: "einstein_agent_not_configured" }, 503, origin, requestId);
  }

  const token = bearerToken(request);
  if (!token) return response({ error: "authentication_required" }, 401, origin, requestId);

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return response({ error: "invalid_session" }, 401, origin, requestId);
    }
  } catch {
    return response({ error: "authentication_unavailable" }, 503, origin, requestId);
  }

  let body: unknown;
  try {
    const rawBody = await readLimitedBody(request, 12_000);
    if (rawBody === null) return response({ error: "request_too_large" }, 413, origin, requestId);
    body = JSON.parse(rawBody);
  } catch {
    return response({ error: "invalid_json" }, 400, origin, requestId);
  }

  const validated = validateEinsteinAgentMessage(body);
  if (!validated.ok) {
    const status = validated.reason === "message_too_long" ? 413 : 400;
    return response({ error: validated.reason }, status, origin, requestId);
  }

  try {
    const openAiResponse = await fetch(OPENAI_RESPONSES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildEinsteinAgentResponsesRequest(validated.message, model)),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!openAiResponse.ok) {
      // Do not return provider response bodies or secret-bearing diagnostics to clients.
      console.error("Einstein Agent provider request failed", {
        requestId,
        status: openAiResponse.status,
      });
      const status = openAiResponse.status === 429 ? 429 : 502;
      return response({ error: status === 429 ? "agent_rate_limited" : "agent_provider_error" }, status, origin, requestId);
    }

    const payload = await openAiResponse.json();
    const reply = extractEinsteinAgentReply(payload);
    if (!reply) {
      return response({ error: "agent_empty_response" }, 502, origin, requestId);
    }

    return response({ reply }, 200, origin, requestId);
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    return response({ error: timedOut ? "agent_timeout" : "agent_unavailable" }, 502, origin, requestId);
  }
});
