import { createMcpHandler, McpServer } from "npm:@modelcontextprotocol/server@2.6.0";
import * as z from "npm:zod@4.6.7";
import {
  getCurriculumOverview,
  getCurriculumProfile,
  getOriginalFoundationPathway,
  listCurriculumProfiles,
  listCurriculumSystems,
  searchCurriculumProgression,
} from "./catalogue.ts";
import type { ResourceSearchInput } from "./resources.ts";

type Dependencies = {
  searchResources: (input: ResourceSearchInput) => Promise<unknown>;
};

function asText(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function asError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

const subjectSchema = z.enum(["mathematics", "science", "english"]);
const learningLevelSchema = z.enum([
  "pre_k", "kindergarten", "primary", "middle", "secondary", "vocational",
  "undergraduate", "graduate", "doctoral", "professional", "entrepreneur",
  "lifelong", "unspecified",
]);

export function createEinsteinMcpHandler(dependencies: Dependencies) {
  return createMcpHandler(() => {
    const server = new McpServer({ name: "einstein-minds", version: "0.1.0" });

    server.registerTool("get_curriculum_overview", {
      description: "Get the current Einstein Minds Global Curriculum release version, coverage counts and review limitations.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({}),
    }, async () => asText(getCurriculumOverview()));

    server.registerTool("list_curriculum_systems", {
      description: "List registered education systems, jurisdiction boundaries and curriculum profiles. Optionally filter by mathematics, science or English.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({ subjectArea: subjectSchema.optional() }),
    }, async ({ subjectArea }) => asText(listCurriculumSystems(subjectArea)));

    server.registerTool("list_curriculum_profiles", {
      description: "List registered curriculum profiles with jurisdiction, grade scope, subject scope, coverage status and source provenance. This does not imply official alignment.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({
        systemCode: z.string().regex(/^[A-Z]{2,4}$/).optional(),
        subjectArea: subjectSchema.optional(),
      }),
    }, async ({ systemCode, subjectArea }) =>
      asText(listCurriculumProfiles(systemCode, subjectArea)));

    server.registerTool("get_original_foundation_pathway", {
      description: "Retrieve Einstein Minds' original, ungraded Mathematics foundation pathway and its draft outcomes. These are original drafts, not official jurisdiction standards or approved assessment items.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({}),
    }, async () => {
      const pathway = getOriginalFoundationPathway();
      return pathway ? asText(pathway) : asError("Original foundation pathway is not available.");
    });

    server.registerTool("get_curriculum_profile", {
      description: "Retrieve one curriculum profile, its source metadata and counts of available progression observations.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({ profileId: z.string().trim().min(1).max(120) }),
    }, async ({ profileId }) => {
      const result = getCurriculumProfile(profileId);
      return result ? asText(result) : asError("Curriculum profile not found.");
    });

    server.registerTool("search_curriculum_progression", {
      description: "Search source-linked progression observations by topic, jurisdiction, subject and grade label. Treat proposed/unverified mappings as candidates, not approved crosswalks.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({
        query: z.string().trim().max(160).optional(),
        systemCode: z.string().regex(/^[A-Z]{2,4}$/).optional(),
        subjectArea: subjectSchema.optional(),
        levelLabel: z.string().trim().max(80).optional(),
        limit: z.number().int().min(1).max(20).optional(),
      }),
    }, async (input) => asText(searchCurriculumProgression(input)));

    server.registerTool("search_learning_resources", {
      description: "Search only published public resources in the Einstein Minds directory. Results contain catalogue metadata, not learner records or private account information.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({
        query: z.string().trim().max(180).optional(),
        category: z.string().trim().regex(/^[a-z0-9-]{2,64}$/).optional(),
        learningLevel: learningLevelSchema.optional(),
        page: z.number().int().min(1).max(1000).optional(),
        pageSize: z.number().int().min(1).max(20).optional(),
        sort: z.enum(["name_asc", "name_desc", "recently_checked"]).optional(),
      }),
    }, async (input) => {
      try {
        return asText(await dependencies.searchResources(input));
      } catch {
        return asError("The published Einstein Minds resource catalogue is temporarily unavailable.");
      }
    });

    server.registerTool("get_learning_resource", {
      description: "Retrieve one published public Einstein Minds resource by its resource ID. Private, unpublished and learner-linked records are not accessible.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: z.object({
        resourceId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
      }),
    }, async ({ resourceId }) => {
      try {
        const result: any = await dependencies.searchResources({ resourceId, page: 1, pageSize: 1 });
        const item = result?.items?.[0];
        return item ? asText(item) : asError("Published learning resource not found.");
      } catch {
        return asError("The published Einstein Minds resource catalogue is temporarily unavailable.");
      }
    });

    return server;
  }, {
    legacy: "stateless",
    responseMode: "auto",
    maxRequestBodySize: 64 * 1024,
  });
}
