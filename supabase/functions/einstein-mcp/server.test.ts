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
