import assert from "node:assert/strict";
import { createEinsteinMcpHandler } from "./server.ts";

Deno.test("MCP HTTP endpoint advertises only seven read-only learning tools", async () => {
  const handler = createEinsteinMcpHandler({
    searchResources: async () => ({ items: [], total: 0 }),
  });
  const response = await handler.fetch(new Request("https://example.org/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  }));
  const body = await response.text();
  assert.ok(response.status >= 200 && response.status < 300, body);
  for (const name of [
    "get_curriculum_overview", "list_curriculum_systems", "list_curriculum_profiles",
    "get_curriculum_profile", "search_curriculum_progression",
    "search_learning_resources", "get_learning_resource",
  ]) assert.match(body, new RegExp(name));
  assert.doesNotMatch(body, /delete_account|update_learner|billing|admin_action/i);
});
