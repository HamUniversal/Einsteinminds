import assert from "node:assert/strict";
import { createEinsteinMcpHandler } from "../../einstein-mcp/server.ts";
import { loadCurriculumFromEinsteinMcp } from "./einstein-mcp-client.mjs";

Deno.test("staging Tutor retrieves curriculum and original outcomes through MCP", async () => {
  const handler = createEinsteinMcpHandler({
    searchResources: async () => ({ items: [], total: 0 }),
  });
  const catalogue = await loadCurriculumFromEinsteinMcp(
    "https://test.local/functions/v1/einstein-mcp",
    { systemCode: "SGP", subjectArea: "mathematics" },
    (url, init) => handler.fetch(new Request(url, init)),
  );
  assert.equal(catalogue.retrieval_provider, "einstein-mcp");
  assert.equal(catalogue.release_version, "1.3.0");
  assert.equal(catalogue.profiles.length, 1);
  assert.equal(catalogue.profiles[0].profile_id, "singapore-primary-mathematics-p1-p6");
  assert.equal(catalogue.starter_outcomes.length, 5);
  assert.ok(catalogue.progression_observations.length > 0);
  assert.ok(catalogue.progression_observations.every((item: any) =>
    item.subject_area === "mathematics" && item.profile_id === "singapore-primary-mathematics-p1-p6"
  ));
});

Deno.test("Science retrieval remains subject-isolated and has no borrowed Math outcomes", async () => {
  const handler = createEinsteinMcpHandler({
    searchResources: async () => ({ items: [], total: 0 }),
  });
  const catalogue = await loadCurriculumFromEinsteinMcp(
    "https://test.local/functions/v1/einstein-mcp",
    { systemCode: "KEN", subjectArea: "science" },
    (url, init) => handler.fetch(new Request(url, init)),
  );
  assert.equal(catalogue.starter_outcomes.length, 0);
  assert.ok(catalogue.progression_observations.every((item: any) => item.subject_area === "science"));
  assert.ok(catalogue.profiles.every((profile: any) => profile.subject_scopes.includes("science")));
});
