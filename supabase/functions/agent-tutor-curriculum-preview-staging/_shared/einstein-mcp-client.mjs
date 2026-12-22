import { Client, StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/client@2.6.0";

function textPart(result: any): string {
  const part = Array.isArray(result?.content)
    ? result.content.find((item: any) => item?.type === "text")
    : null;
  if (!part || typeof part.text !== "string") throw new Error("MCP tool returned no text result.");
  if (result.isError) throw new Error(part.text.slice(0, 300));
  return part.text;
}

async function callJson(client: Client, name: string, args: Record<string, unknown>) {
  return JSON.parse(textPart(await client.callTool({ name, arguments: args })));
}

function cleanString(value: unknown, maximum = 500): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maximum)
    : "";
}

export async function loadCurriculumFromEinsteinMcp(
  endpoint: string,
  selection: { systemCode: string; subjectArea: "mathematics" | "science" | "english" },
  fetchImplementation: typeof fetch = fetch,
) {
  const endpointUrl = new URL(endpoint);
  if (endpointUrl.protocol !== "https:" &&
      !(["localhost", "127.0.0.1"].includes(endpointUrl.hostname) && endpointUrl.protocol === "http:")) {
    throw new Error("Einstein MCP endpoint must use HTTPS.");
  }

  const transport = new StreamableHTTPClientTransport(endpointUrl, {
    fetch: (input, init) => fetchImplementation(input, init),
  });
  const client = new Client(
    { name: "einstein-minds-tutor-staging", version: "0.1.0" },
    { versionNegotiation: { mode: "auto" } },
  );

  try {
    await client.connect(transport);
    const overview = await callJson(client, "get_curriculum_overview", {});
    const profiles = await callJson(client, "list_curriculum_profiles", {
      systemCode: selection.systemCode,
      subjectArea: selection.subjectArea,
    });
    const progressionResult = await callJson(client, "search_curriculum_progression", {
      systemCode: selection.systemCode,
      subjectArea: selection.subjectArea,
      limit: 20,
    });
    const pathway = selection.subjectArea === "mathematics"
      ? await callJson(client, "get_original_foundation_pathway", {})
      : null;

    if (!Array.isArray(profiles) || !Array.isArray(progressionResult?.items)) {
      throw new Error("Einstein MCP returned an invalid curriculum response.");
    }

    const normalizedProfiles = profiles.map((profile: any) => ({
      profile_id: cleanString(profile.profileId, 160),
      system_code: cleanString(profile.systemCode, 8),
      system_name: cleanString(profile.systemName, 120),
      title: cleanString(profile.title, 180),
      jurisdiction: cleanString(profile.jurisdiction, 120),
      level_scope: cleanString(profile.levelScope, 180),
      subject_scopes: Array.isArray(profile.subjectScopes) ? profile.subjectScopes : [],
      coverage_status: cleanString(profile.coverageStatus, 48),
      sources: (Array.isArray(profile.sources) ? profile.sources : []).slice(0, 8).map((source: any) => ({
        title: cleanString(source.title, 180),
        authority: cleanString(source.authority, 160),
        version_label: cleanString(source.versionLabel, 180),
        source_url: cleanString(source.sourceUrl, 500),
        rights_state: cleanString(source.rightsState, 64),
        extraction_state: cleanString(source.extractionState, 64),
      })),
    })).filter((profile: any) => profile.profile_id && profile.system_code);

    const progressionObservations = progressionResult.items.map((item: any) => ({
      profile_id: cleanString(item.profileId, 160),
      subject_area: cleanString(item.subjectArea, 40),
      level_label: cleanString(item.levelLabel, 96),
      strand: cleanString(item.strand, 160),
      candidate_references: Array.isArray(item.candidateReferences) ? item.candidateReferences.slice(0, 8) : [],
      observation_summary: cleanString(item.observationSummary, 600),
      mapping_status: cleanString(item.mappingStatus, 48),
      source_locator: cleanString(item.sourceLocator, 240),
      review_note: cleanString(item.reviewNote, 320),
    }));

    const starterOutcomes = Array.isArray(pathway?.competencies)
      ? pathway.competencies.slice(0, 12).map((item: any) => ({
          outcome_id: cleanString(item.outcomeId, 160),
          title: cleanString(item.title, 180),
          objective: cleanString(item.objective, 500),
          level_assignment: cleanString(pathway.levelAssignment, 80) || "ungraded_global_foundation",
          prerequisite_ids: Array.isArray(item.prerequisiteIds) ? item.prerequisiteIds.slice(0, 8) : [],
          review_status: "draft",
        }))
      : [];

    return {
      release_version: cleanString(overview.releaseVersion, 24) || "1.3.0",
      profiles: normalizedProfiles,
      starter_outcomes: starterOutcomes,
      progression_observations: progressionObservations,
      retrieval_provider: "einstein-mcp",
      retrieval_release_id: cleanString(overview.releaseId, 120),
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}
