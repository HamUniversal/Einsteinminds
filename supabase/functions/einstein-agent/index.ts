import { createClient } from "npm:@supabase/supabase-js@2";
import { Client, StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/client@2.6.0";
import { requireActiveGeaSession } from "../_shared/gea-session-guard.ts";
import { isTrustedAdmin } from "../_shared/admin-auth.mjs";
import { resolvePrimaryProviderBaseUrl } from "../_shared/ai-provider-url.mjs";
import {
  EINSTEIN_AGENT_INSTRUCTIONS,
  EINSTEIN_AGENT_MAX_TOOL_CALLS,
  EINSTEIN_AGENT_MCP_TOOLS,
  buildEinsteinAgentChatRequest,
  filterEinsteinAgentMcpTools,
  extractEinsteinAgentReply,
  parseEinsteinAgentToolArguments,
  validateEinsteinAgentMessage,
  EINSTEIN_AGENT_DAILY_PROMPT_LIMIT,
  parseEinsteinAgentQuotaResult,
  resolveEinsteinAgentUsageDate,
} from "./policy.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);
const MCP_URL = "https://fxxjainrhtdezyzbqynn.supabase.co/functions/v1/einstein-mcp";
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_TOOL_ROUNDS = 3;
const MAX_TOOL_OUTPUT_CHARS = 8_000;

function response(body: Record<string, unknown>, status: number, origin: string | null, requestId: string): Response {
  const allowedOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://www.einsteinminds.com";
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

function toolResultText(result: any): string {
  if (result?.isError) return "The public Einstein Minds catalogue lookup failed.";
  const textParts = Array.isArray(result?.content)
    ? result.content.filter((part: any) => part?.type === "text" && typeof part.text === "string").map((part: any) => part.text)
    : [];
  const structured = result?.structuredContent;
  const combined = textParts.join("\n") || (structured ? JSON.stringify(structured) : "The catalogue returned no content.");
  return combined.slice(0, MAX_TOOL_OUTPUT_CHARS);
}

async function runEinsteinAgent(message: string, configuration: { base: string; apiKey: string; model: string }) {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL));
  const mcp = new Client(
    { name: "einstein-agent", version: "0.1.0" },
    { versionNegotiation: { mode: "auto" } },
  );

  try {
    await mcp.connect(transport);
    const listed = await mcp.listTools();
    const allowed = new Set(EINSTEIN_AGENT_MCP_TOOLS);
    const tools = filterEinsteinAgentMcpTools(listed.tools);

    if (!tools.length) throw new Error("No approved read-only Einstein MCP tools are available.");

    const messages: any[] = [
      { role: "system", content: EINSTEIN_AGENT_INSTRUCTIONS },
      { role: "user", content: message },
    ];
    let toolCallCount = 0;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const controller = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const providerResponse = await fetch(configuration.base + "/chat/completions", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + configuration.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildEinsteinAgentChatRequest(messages, configuration.model, tools)),
        signal: controller,
        redirect: "error",
      });

      if (!providerResponse.ok) {
        const status = providerResponse.status === 429 ? 429 : 502;
        throw Object.assign(new Error(status === 429 ? "rate_limited" : "provider_error"), { status });
      }

      const payload = await providerResponse.json();
      const assistantMessage = payload?.choices?.[0]?.message;
      if (!assistantMessage) throw new Error("provider_empty_response");

      const calls = Array.isArray(assistantMessage.tool_calls) ? assistantMessage.tool_calls : [];
      if (!calls.length) {
        const reply = extractEinsteinAgentReply(payload);
        if (!reply) throw new Error("agent_empty_response");
        return reply;
      }

      messages.push(assistantMessage);
      for (const call of calls) {
        toolCallCount++;
        const name = call?.function?.name;
        const args = parseEinsteinAgentToolArguments(call?.function?.arguments);
        const callId = String(call?.id || "einstein-agent-tool-" + toolCallCount);

        if (toolCallCount > EINSTEIN_AGENT_MAX_TOOL_CALLS) {
          messages.push({ role: "tool", tool_call_id: callId, content: "Tool-call limit reached. Answer using the evidence already retrieved." });
          continue;
        }
        if (!allowed.has(name) || !args) {
          messages.push({ role: "tool", tool_call_id: callId, content: "That tool request was not permitted or had invalid arguments." });
          continue;
        }

        try {
          const result = await mcp.callTool({ name, arguments: args });
          messages.push({ role: "tool", tool_call_id: callId, content: toolResultText(result) });
        } catch {
          messages.push({ role: "tool", tool_call_id: callId, content: "The public catalogue lookup was unavailable." });
        }
      }
    }

    return "I could not complete that lookup within the safe tool-call limit. Please narrow the request and try again.";
  } finally {
    await mcp.close().catch(() => undefined);
  }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  const requestId = crypto.randomUUID();

  if (origin && !ALLOWED_ORIGINS.has(origin)) return response({ error: "origin_not_allowed" }, 403, origin, requestId);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin || "https://www.einsteinminds.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    }});
  }
  if (request.method !== "POST") return response({ error: "method_not_allowed" }, 405, origin, requestId);

  // Fail closed: unavailable until explicitly enabled by an owner-approved pilot.
  if (Deno.env.get("EINSTEIN_AGENT_ENABLED") !== "true") {
    return response({ error: "einstein_agent_not_enabled" }, 503, origin, requestId);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("GROQ_API_KEY") || Deno.env.get("LLM_API_KEY");
  const baseResult = resolvePrimaryProviderBaseUrl(Deno.env.get("LLM_BASE_URL"));
  const model = Deno.env.get("EINSTEIN_AGENT_MODEL") || "openai/gpt-oss-20b";

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey || !apiKey || !baseResult.ok) {
    return response({ error: "einstein_agent_not_configured" }, 503, origin, requestId);
  }

  const token = bearerToken(request);
  if (!token) return response({ error: "authentication_required" }, 401, origin, requestId);

  let verifiedUser: { id: string; email?: string; email_confirmed_at?: string; app_metadata?: Record<string, unknown> } | null = null;
  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return response({ error: "invalid_session" }, 401, origin, requestId);
    verifiedUser = data.user;
  } catch {
    return response({ error: "authentication_unavailable" }, 503, origin, requestId);
  }
  if (!verifiedUser) return response({ error: "invalid_session" }, 401, origin, requestId);

  const serverDb = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sessionGate = await requireActiveGeaSession(serverDb, token, verifiedUser.id);
  if (!sessionGate.ok) {
    return response({ error: sessionGate.message, code: sessionGate.code }, sessionGate.status, origin, requestId);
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
  if (!validated.ok) return response({ error: validated.reason }, validated.reason === "message_too_long" ? 413 : 400, origin, requestId);

  // Reuse Einstein Minds' existing server-side daily prompt counter. The pilot
  // shares the 20-request daily ceiling with Ask Einstein for non-admin users.
  if (!isTrustedAdmin(verifiedUser, Deno.env.get("ADMIN_EMAILS"))) {
    const usage = resolveEinsteinAgentUsageDate((body as Record<string, unknown>)?.time_zone);
    const { data: quotaData, error: quotaError } = await serverDb.rpc("consume_ask_quota", {
      p_user_id: verifiedUser.id,
      p_usage_date: usage.date,
      p_limit: EINSTEIN_AGENT_DAILY_PROMPT_LIMIT,
    });
    if (quotaError) {
      console.error("Einstein Agent quota enforcement failed", { requestId, error: quotaError.message });
      return response({ error: "usage_limit_unavailable" }, 503, origin, requestId);
    }
    const quota = parseEinsteinAgentQuotaResult(quotaData);
    if (!quota.allowed) {
      return response({
        error: "daily_quota_reached",
        quota: { used: quota.used, limit: EINSTEIN_AGENT_DAILY_PROMPT_LIMIT, remaining: 0, date: usage.date, time_zone: usage.timeZone },
      }, 429, origin, requestId);
    }
  }

  try {
    const reply = await runEinsteinAgent(validated.message, {
      base: baseResult.base,
      apiKey,
      model,
    });
    return response({ reply }, 200, origin, requestId);
  } catch (error) {
    const status = Number((error as any)?.status) === 429 ? 429 : 502;
    const code = error instanceof Error && ["rate_limited", "provider_error", "provider_empty_response", "agent_empty_response"].includes(error.message)
      ? error.message
      : "agent_unavailable";
    console.error("Einstein Agent request failed", { requestId, code });
    return response({ error: code }, status, origin, requestId);
  }
});
