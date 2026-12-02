const PROJECT_URL = "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const ALLOWED_ORIGINS = new Set(["https://einsteinminds.com", "https://www.einsteinminds.com", "http://localhost:8888"]);
const MATH_ID = "11111111-1111-4111-8111-111111111111";
const SCIENCE_ID = "22222222-2222-4222-8222-222222222222";

const FIXTURES: any[] = [
  {
    id: MATH_ID,
    canonical_url: "https://example.org/",
    official_domain: "example.org",
    name: "R42 Staging Sample — Mathematics",
    resource_type: "Synthetic test resource",
    directory_description: "Synthetic mathematics entry used only to test the R42 staging directory. This is not a real provider, reviewed source, or endorsement.",
    provider_introduction: "Synthetic staging-only metadata for the mathematics sample.",
    intro_status: "staging_fixture",
    intro_source_url: "https://example.org/",
    intro_language: "en",
    original_language: "en",
    supported_languages: ["en"],
    country_or_region: "Staging fixture",
    cost_model: "free",
    pricing_url: null,
    accessibility_metadata: { staging_fixture: true },
    licensing_metadata: { staging_fixture: true },
    privacy_url: "https://example.org/",
    evidence_status: "staging_only",
    source_status: "staging_fixture",
    editorial_status: "staging_only",
    learning_stages: ["primary", "middle"],
    learning_stage_evidence_url: null,
    learning_stage_reviewed_at: null,
    last_checked_at: "2026-12-02T00:00:00.000Z",
    last_successful_link_check: null,
    resource_category_links: [{
      category_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      resource_categories: { slug: "math", name: "Mathematics" }
    }]
  },
  {
    id: SCIENCE_ID,
    canonical_url: "https://example.com/",
    official_domain: "example.com",
    name: "R42 Staging Sample — Science",
    resource_type: "Synthetic test resource",
    directory_description: "Synthetic science entry used only to test R42 search, resource details, and outbound navigation. It is not a real provider, reviewed source, or endorsement.",
    provider_introduction: "Synthetic staging-only metadata for the science sample.",
    intro_status: "staging_fixture",
    intro_source_url: "https://example.com/",
    intro_language: "en",
    original_language: "en",
    supported_languages: ["en"],
    country_or_region: "Staging fixture",
    cost_model: "free",
    pricing_url: null,
    accessibility_metadata: { staging_fixture: true },
    licensing_metadata: { staging_fixture: true },
    privacy_url: "https://example.com/",
    evidence_status: "staging_only",
    source_status: "staging_fixture",
    editorial_status: "staging_only",
    learning_stages: ["primary", "middle"],
    learning_stage_evidence_url: null,
    learning_stage_reviewed_at: null,
    last_checked_at: "2026-12-02T00:00:00.000Z",
    last_successful_link_check: null,
    resource_category_links: [{
      category_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      resource_categories: { slug: "science", name: "Science" }
    }]
  }
];

const CATEGORIES = [
  { slug: "math", name: "Mathematics", actual_listings: 1 },
  { slug: "science", name: "Science", actual_listings: 1 }
];

function allowedOrigin(origin: string | null) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && !u.port && u.hostname.endsWith(".hostingersite.com");
  } catch { return false; }
}

function reply(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin && allowedOrigin(origin) ? origin : "https://einsteinminds.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store"
    }
  });
}

function mapRows(rows: any[]) {
  return rows.map(row => ({
    ...row,
    categories: (row.resource_category_links || []).map((link: any) => ({
      slug: link.resource_categories?.slug,
      name: link.resource_categories?.name
    })).filter((item: any) => item.slug)
  }));
}

function pageValue(value: unknown, fallback: number, max: number) {
  const n = Number(value);
  return Number.isInteger(n) ? Math.max(1, Math.min(max, n)) : fallback;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": origin || "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin"
  }});
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405, origin);
  if ((Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "") !== PROJECT_URL) {
    return reply({ error: "This isolated fixture service is only available in R42 staging." }, 503, origin);
  }

  try {
    const raw = await req.text();
    if (raw.length > 100_000) return reply({ error: "The request is too large." }, 413, origin);
    const body: any = JSON.parse(raw);
    const action = String(body?.action || "").trim().toLowerCase();
    if (action === "stats") {
      return reply({ categories: CATEGORIES, total: FIXTURES.length, staging_fixture: true }, 200, origin);
    }

    const q = typeof body?.query === "string" ? body.query.trim().toLowerCase().slice(0, 180) : "";
    const category = typeof body?.category === "string" ? body.category.trim().toLowerCase().slice(0, 64) : "";
    const level = typeof body?.learning_level === "string" ? body.learning_level : "all";
    if (category && !/^[a-z0-9-]{2,64}$/.test(category)) return reply({ error: "Invalid category." }, 400, origin);
    if (!["all", "unspecified", "pre_k", "kindergarten", "primary", "middle", "secondary", "vocational", "undergraduate", "graduate", "doctoral", "professional", "entrepreneur", "lifelong"].includes(level)) {
      return reply({ error: "Unsupported learning level." }, 400, origin);
    }

    const requestedId = typeof body?.resource_id === "string" ? body.resource_id : "";
    const ids = Array.isArray(body?.resource_ids) ? body.resource_ids.map(String).slice(0, 500) : null;
    const urls = Array.isArray(body?.resource_urls) ? body.resource_urls.map(String).slice(0, 500) : null;
    const page = pageValue(body?.page, 1, 100000);
    const isSnapshot = action === "snapshot";
    const pageSize = pageValue(body?.page_size, isSnapshot ? 1000 : 12, isSnapshot ? 1000 : 48);

    if ((ids || urls) && ids?.length === 0 && urls?.length === 0) {
      return reply({ items: [], total: 0, page, page_size: pageSize, staging_fixture: true }, 200, origin);
    }

    let rows = [...FIXTURES];
    if (requestedId) rows = rows.filter(row => row.id === requestedId);
    if (ids) rows = rows.filter(row => ids.includes(row.id));
    if (urls) rows = rows.filter(row => urls.includes(row.canonical_url));
    if (category) rows = rows.filter(row => row.resource_category_links.some((link: any) => link.resource_categories.slug === category));
    if (level === "unspecified") rows = rows.filter(row => !row.learning_stages?.length);
    else if (level !== "all") rows = rows.filter(row => row.learning_stages?.includes(level));
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      rows = rows.filter(row => {
        const haystack = [row.name, row.directory_description, row.provider_introduction, row.official_domain].join(" ").toLowerCase();
        return terms.some(term => haystack.includes(term));
      });
    }

    if (action === "recommendations") {
      return reply({
        items: mapRows(rows).slice(0, 6),
        total: rows.length,
        strategy: "synthetic_staging_fixture",
        category: category || null,
        staging_fixture: true
      }, 200, origin);
    }

    const sort = String(body?.sort || "name_asc");
    rows.sort((a, b) => sort === "name_desc"
      ? b.name.localeCompare(a.name)
      : sort === "recently_checked"
        ? Date.parse(b.last_checked_at || "") - Date.parse(a.last_checked_at || "")
        : a.name.localeCompare(b.name));

    const from = (page - 1) * pageSize;
    return reply({
      items: mapRows(rows.slice(from, from + pageSize)),
      total: rows.length,
      page,
      page_size: pageSize,
      staging_fixture: true
    }, 200, origin);
  } catch {
    return reply({ error: "Invalid staging catalogue request." }, 400, origin);
  }
});
