export type ResourceSearchInput = {
  query?: string;
  category?: string;
  learningLevel?: string;
  page?: number;
  pageSize?: number;
  sort?: "name_asc" | "name_desc" | "recently_checked";
  resourceId?: string;
};

function stringValue(value: unknown, maxLength = 1000): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return clean ? clean.slice(0, maxLength) : null;
}

function stringArray(value: unknown, maxItems = 30): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === "string")
    .map((item) => item.trim().slice(0, 120)).filter(Boolean).slice(0, maxItems);
}

export function safePublicHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.port && url.port !== "443") return null;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return null;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[") || host.includes(":")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function jsonMetadata(value: unknown, maximum = 3000): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length > maximum) return null;
    return JSON.parse(serialized);
  } catch {
    return null;
  }
}

export function projectPublishedResource(row: any) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const id = stringValue(row.id, 64);
  const name = stringValue(row.name, 240);
  if (!id || !name) return null;
  return {
    id,
    name,
    canonicalUrl: safePublicHttpsUrl(row.canonical_url),
    officialDomain: stringValue(row.official_domain, 240),
    resourceType: stringValue(row.resource_type, 80),
    description: stringValue(row.directory_description, 1800),
    providerIntroduction: stringValue(row.provider_introduction, 1800),
    introductionStatus: stringValue(row.intro_status, 80),
    introductionSourceUrl: safePublicHttpsUrl(row.intro_source_url),
    introductionLanguage: stringValue(row.intro_language, 24),
    originalLanguage: stringValue(row.original_language, 24),
    supportedLanguages: stringArray(row.supported_languages, 30),
    countryOrRegion: stringValue(row.country_or_region, 120),
    costModel: stringValue(row.cost_model, 120),
    pricingUrl: safePublicHttpsUrl(row.pricing_url),
    accessibilityMetadata: jsonMetadata(row.accessibility_metadata),
    licensingMetadata: jsonMetadata(row.licensing_metadata),
    privacyUrl: safePublicHttpsUrl(row.privacy_url),
    evidenceStatus: stringValue(row.evidence_status, 80),
    sourceStatus: stringValue(row.source_status, 80),
    editorialStatus: stringValue(row.editorial_status, 80),
    learningStages: stringArray(row.learning_stages, 20),
    learningStageEvidenceUrl: safePublicHttpsUrl(row.learning_stage_evidence_url),
    learningStageReviewedAt: stringValue(row.learning_stage_reviewed_at, 80),
    lastCheckedAt: stringValue(row.last_checked_at, 80),
    lastSuccessfulLinkCheck: stringValue(row.last_successful_link_check, 80),
    categories: Array.isArray(row.categories)
      ? row.categories.filter((item: any) => item && typeof item === "object")
        .map((item: any) => ({
          slug: stringValue(item.slug, 64),
          name: stringValue(item.name, 120),
        }))
        .filter((item: any) => item.slug)
      : [],
  };
}

export function projectResourceSearchResponse(payload: any) {
  const items = Array.isArray(payload?.items)
    ? payload.items.map(projectPublishedResource).filter(Boolean)
    : [];
  return {
    items,
    total: Number.isFinite(payload?.total) ? Math.max(0, payload.total) : items.length,
    page: Number.isFinite(payload?.page) ? payload.page : 1,
    pageSize: Number.isFinite(payload?.page_size) ? payload.page_size : items.length,
    matchType: stringValue(payload?.match_type, 40),
    matchNote: stringValue(payload?.match_note, 600),
    source: "Einstein Minds published resource catalogue",
  };
}

export async function searchPublishedResources(
  input: ResourceSearchInput,
  configuration: { supabaseUrl: string; anonKey: string },
) {
  const endpoint = configuration.supabaseUrl.replace(/\/+$/, "") + "/functions/v1/resource-search";
  const body: Record<string, unknown> = {
    query: input.query || "",
    category: input.category || "",
    learning_level: input.learningLevel || "all",
    page: Math.max(1, Math.min(1000, Math.trunc(input.page || 1))),
    page_size: Math.max(1, Math.min(20, Math.trunc(input.pageSize || 10))),
    sort: input.sort || "name_asc",
  };
  if (input.resourceId) body.resource_id = input.resourceId;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      apikey: configuration.anonKey,
      Authorization: "Bearer " + configuration.anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error("Published resource catalogue request failed with status " + response.status);
  }
  return projectResourceSearchResponse(await response.json());
}
