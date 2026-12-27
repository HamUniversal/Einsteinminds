import { Client, StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/client@2.6.0";

const endpoint = "https://vtxgzbpywzfsxuqrbcfn.supabase.co/functions/v1/einstein-mcp";
const url = new URL(endpoint);
if (url.protocol !== "https:" || url.hostname !== "vtxgzbpywzfsxuqrbcfn.supabase.co") {
  throw new Error("Safety stop: the MCP smoke must use the active Acceptance project only.");
}

function parseTextResult(result, label) {
  const part = Array.isArray(result?.content)
    ? result.content.find((item) => item?.type === "text")
    : null;
  if (!part || typeof part.text !== "string" || result.isError) {
    throw new Error(label + " returned no usable text result.");
  }
  return JSON.parse(part.text);
}

const client = new Client(
  { name: "einstein-minds-acceptance-smoke", version: "1.0.0" },
  { versionNegotiation: { mode: "auto" } },
);
const transport = new StreamableHTTPClientTransport(url);

try {
  await client.connect(transport);

  const overview = parseTextResult(
    await client.callTool({ name: "get_curriculum_overview", arguments: {} }),
    "Curriculum overview",
  );
  if (overview.releaseVersion !== "1.3.0") {
    throw new Error("Unexpected curriculum release version: " + overview.releaseVersion);
  }
  if (!Array.isArray(overview.supportedSubjects)
      || !["mathematics", "science", "english"].every(x => overview.supportedSubjects.includes(x))) {
    throw new Error("MCP overview did not expose the three supported subject catalogues.");
  }

  const profiles = parseTextResult(
    await client.callTool({
      name: "list_curriculum_profiles",
      arguments: { systemCode: "SGP", subjectArea: "mathematics" },
    }),
    "Singapore Mathematics profiles",
  );
  if (!Array.isArray(profiles)
      || !profiles.some(x => x.profileId === "singapore-primary-mathematics-p1-p6")) {
    throw new Error("MCP did not return the expected Singapore Mathematics profile.");
  }

  const progression = parseTextResult(
    await client.callTool({
      name: "search_curriculum_progression",
      arguments: { systemCode: "SGP", subjectArea: "mathematics", limit: 20 },
    }),
    "Singapore Mathematics progression",
  );
  if (!Array.isArray(progression?.items) || progression.items.length === 0) {
    throw new Error("MCP did not return source-linked Singapore Mathematics progression observations.");
  }

  console.log("PASS: active Acceptance MCP initialized using Streamable HTTP.");
  console.log("PASS: Global Curriculum release " + overview.releaseVersion + " overview returned.");
  console.log("PASS: Singapore Mathematics profile returned.");
  console.log("PASS: " + progression.items.length + " Singapore Mathematics progression observations returned.");
  console.log("SCOPE: read-only public curriculum metadata only; no learner records or provider inference calls.");
} finally {
  await client.close().catch(() => undefined);
}
