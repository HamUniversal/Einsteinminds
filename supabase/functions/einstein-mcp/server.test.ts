import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/client@2.6.0";
import { createEinsteinMcpHandler } from "./server.ts";

Deno.test("MCP endpoint lists and executes only the read-only Einstein learning tools", async () => {
  const handler = createEinsteinMcpHandler({
    searchResources: async () => ({ items: [], total: 0 }),
  });
  const transport = new StreamableHTTPClientTransport(new URL("https://test.local/functions/v1/einstein-mcp"), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client(
    { name: "einstein-mcp-contract-test", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );

  try {
    await client.connect(transport);
    const toolList = await client.listTools();
    const names = toolList.tools.map((tool: any) => tool.name).sort();
    assert.deepEqual(names, [
      "get_curriculum_overview",
      "get_curriculum_profile",
      "get_learning_resource",
      "get_original_foundation_pathway",
      "list_curriculum_profiles",
      "list_curriculum_systems",
      "search_curriculum_progression",
      "search_learning_resources",
    ]);

    const overviewResult = await client.callTool({
      name: "get_curriculum_overview",
      arguments: {},
    });
    assert.equal(overviewResult.isError, undefined);
    const textBlock = overviewResult.content.find((part: any) => part.type === "text");
    assert.ok(textBlock);
    const overview = JSON.parse(textBlock.text);
    assert.equal(overview.counts.educationSystems, 18);
    assert.equal(overview.counts.approvedCrosswalks, 0);
    assert.match(overview.coverageNotice, /not a complete international K–12 curriculum/i);
    const pathwayResult = await client.callTool({
      name: "get_original_foundation_pathway", arguments: {},
    });
    const pathwayBlock = pathwayResult.content.find((part: any) => part.type === "text");
    assert.ok(pathwayBlock);
    const pathway = JSON.parse(pathwayBlock.text);
    assert.equal(pathway.competencies.length, 5);
    assert.equal(pathway.lifecycle, "draft");
  } finally {
    await client.close();
    await handler.close();
  }
});

Deno.test("MCP server advertises modern stateless discovery and read-only tools", async () => {
  const handler = createEinsteinMcpHandler({
    searchResources: async () => ({ items: [], total: 0 }),
  });
  const url = new URL("https://test.local/functions/v1/einstein-mcp");
  const metadata = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": {
      name: "einstein-mcp-modern-contract-test",
      version: "1.0.0",
    },
    "io.modelcontextprotocol/clientCapabilities": {},
  };

  const request = async (id: string, method: string) => {
    const response = await handler.fetch(new Request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": method,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params: { _meta: metadata },
      }),
    }));
    const responseBody = await response.text();
    assert.equal(
      response.status,
      200,
      method + " returned HTTP " + response.status + ": " + responseBody.slice(0, 600),
    );
    const payload = JSON.parse(responseBody);
    assert.equal(payload.error, undefined, method + " must not return a JSON-RPC error.");
    return payload.result;
  };

  try {
    const discovery = await request("discover-1", "server/discover");
    assert.equal(discovery.resultType, "complete");
    assert.ok(discovery.supportedVersions.includes("2026-07-28"));
    assert.ok(discovery.capabilities.tools);
    assert.equal(discovery._meta["io.modelcontextprotocol/serverInfo"].name, "einstein-minds");
    assert.equal(discovery._meta["io.modelcontextprotocol/serverInfo"].version, "0.1.0");

    const listing = await request("tools-1", "tools/list");
    const tools = listing.tools;
    assert.deepEqual(tools.map((tool: any) => tool.name).sort(), [
      "get_curriculum_overview",
      "get_curriculum_profile",
      "get_learning_resource",
      "get_original_foundation_pathway",
      "list_curriculum_profiles",
      "list_curriculum_systems",
      "search_curriculum_progression",
      "search_learning_resources",
    ]);
    for (const tool of tools) {
      assert.ok(tool.description?.trim(), tool.name + " must have a usable description.");
      assert.equal(tool.annotations?.readOnlyHint, true, tool.name + " must be read-only.");
      assert.equal(tool.annotations?.destructiveHint, false, tool.name + " must be non-destructive.");
      assert.equal(tool.annotations?.openWorldHint, false, tool.name + " must not perform open-world actions.");
    }
  } finally {
    await handler.close();
  }
});
