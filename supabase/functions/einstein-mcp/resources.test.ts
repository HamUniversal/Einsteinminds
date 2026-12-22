import assert from "node:assert/strict";
import {
  projectPublishedResource, projectResourceSearchResponse, safePublicHttpsUrl,
} from "./resources.ts";

Deno.test("public resource projection allowlists published catalogue metadata", () => {
  const projected = projectPublishedResource({
    id: "4c018c11-b7b9-4aae-91e8-8a6b15b8e1bd",
    name: "Open Learning Resource",
    canonical_url: "https://example.org/lesson",
    directory_description: "A public lesson.",
    original_language: "en",
    supported_languages: ["en", "es"],
    internal_admin_note: "must not escape",
    learner_email: "private@example.org",
  });
  assert.ok(projected);
  assert.equal(projected.name, "Open Learning Resource");
  assert.equal(projected.canonicalUrl, "https://example.org/lesson");
  assert.equal((projected as any).internal_admin_note, undefined);
  assert.equal((projected as any).learner_email, undefined);
});

Deno.test("unsafe URLs and malformed rows are excluded from public output", () => {
  assert.equal(safePublicHttpsUrl("http://example.org"), null);
  assert.equal(safePublicHttpsUrl("https://localhost/private"), null);
  assert.equal(safePublicHttpsUrl("https://127.0.0.1/private"), null);
  assert.equal(safePublicHttpsUrl("https://user:pass@example.org"), null);
  assert.equal(projectPublishedResource({ name: "missing id" }), null);

  const result = projectResourceSearchResponse({
    items: [
      { id: "4c018c11-b7b9-4aae-91e8-8a6b15b8e1bd", name: "Valid", canonical_url: "https://example.org" },
      { id: "bad", name: "Unsafe URL is not exposed", canonical_url: "http://example.org" },
      { internal_admin_note: "not a resource" },
    ],
    total: 3, page: 1, page_size: 10, match_type: "keyword",
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.items[1].canonicalUrl, null);
  assert.equal(result.source, "Einstein Minds published resource catalogue");
});
