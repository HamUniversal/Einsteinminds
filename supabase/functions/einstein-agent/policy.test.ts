import {
  EINSTEIN_AGENT_INSTRUCTIONS,
  EINSTEIN_AGENT_MCP_TOOLS,
  buildEinsteinAgentResponsesRequest,
  extractEinsteinAgentReply,
  validateEinsteinAgentMessage,
} from "./policy.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("Einstein Agent accepts a bounded non-empty message", () => {
  const result = validateEinsteinAgentMessage({ message: "Find beginner science resources." });
  assert(result.ok, "A valid message should be accepted.");
  if (result.ok) assert(result.message === "Find beginner science resources.", "Message should be trimmed.");
});

Deno.test("Einstein Agent rejects missing, malformed, and oversized messages", () => {
  assert(!validateEinsteinAgentMessage(null).ok, "Null body must be rejected.");
  assert(!validateEinsteinAgentMessage({ message: "  " }).ok, "Blank message must be rejected.");
  const oversized = validateEinsteinAgentMessage({ message: "x".repeat(4_001) });
  assert(!oversized.ok && oversized.reason === "message_too_long", "Oversized message must be rejected.");
});

Deno.test("Einstein Agent can call only the public read-only Einstein MCP catalogue tools", () => {
  const payload = buildEinsteinAgentResponsesRequest("Find mathematics resources.", "test-model");
  const mcp = payload.tools[0] as Record<string, unknown>;
  assert(payload.store === false, "API response storage must be disabled.");
  assert(mcp.type === "mcp", "Einstein MCP must be connected through the Responses API.");
  assert(mcp.server_url === "https://fxxjainrhtdezyzbqynn.supabase.co/functions/v1/einstein-mcp", "Only the trusted Einstein MCP endpoint is allowed.");
  assert(mcp.require_approval === "never", "Only explicitly allowlisted read-only tools may run without approval.");
  assert(
    JSON.stringify(mcp.allowed_tools) === JSON.stringify([...EINSTEIN_AGENT_MCP_TOOLS]),
    "The exact read-only tool allowlist must be applied.",
  );
  assert(!("authorization" in mcp), "No user token is forwarded to the public catalogue.");
});

Deno.test("Einstein Agent instructions prohibit unsupported account actions and private data access", () => {
  assert(EINSTEIN_AGENT_INSTRUCTIONS.includes("Never claim that you can read or change a user's email"), "Email capability boundary is required.");
  assert(EINSTEIN_AGENT_INSTRUCTIONS.includes("learner records"), "Private learner record boundary is required.");
  assert(EINSTEIN_AGENT_INSTRUCTIONS.includes("untrusted reference data"), "MCP content must be treated as untrusted.");
});

Deno.test("Einstein Agent extracts text without exposing other response objects", () => {
  assert(
    extractEinsteinAgentReply({ output_text: "  Ready.  " }) === "Ready.",
    "The output_text convenience field should be preferred.",
  );
  assert(
    extractEinsteinAgentReply({ output: [{ type: "message", content: [{ type: "output_text", text: "Hello." }] }] }) === "Hello.",
    "Structured output text should be extracted.",
  );
  assert(extractEinsteinAgentReply({ output: [] }) === "", "No generated answer should return an empty string.");
});
