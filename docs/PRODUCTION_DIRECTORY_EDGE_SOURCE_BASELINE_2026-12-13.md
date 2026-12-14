# Production Directory Edge Function Source Baseline

**Observed:** 13 December 2026  
**Project:** Einsteinminds production (`fxxjainrhtdezyzbqynn`)  
**Purpose:** Track the exact deployed source snapshots in Git. This does not deploy, modify, or activate either function.

| Function | Deployed version | Gateway JWT | Deployed source SHA-256 |
|---|---:|---|---|
| `resource-search` | 43 | disabled | `c4ca1479dd25ae0f4501cf7a28ae745c4ce003c50c4c35ec97efc10aaf5caf42` |
| `provider-introduction` | 33 | enabled | `dcb764e6898e719d46157e08316d581a2050120d551ad17a5df1a652c8026b16` |

## Source behavior captured

### resource-search v43

- Reads the published educational-resource directory through the Supabase anon client.
- Supports catalogue statistics, search, category/stage filtering, pagination, recommendations and bounded lookup by stored resource IDs/URLs.
- Uses a bounded query string (180 characters), a bounded set of supplied IDs/URLs, and bounded page sizes.
- The deployed function source reviewed here contains no outbound third-party `fetch()`; requests are served from the Supabase catalogue.
- Gateway JWT verification is disabled. The handler applies its own method and origin checks, but the endpoint should be treated as a public catalogue-query surface, not as an authenticated learner-record endpoint.

### provider-introduction v33

- Requires gateway JWT verification and accepts a published directory resource ID.
- Reads the stored canonical URL and official domain, requiring HTTPS and an exact host match before an outbound request.
- Follows redirects manually, with a maximum of two redirects, an 8.5-second timeout, and a 600,000-byte response bound.
- Sends a fixed User-Agent and Accept header to the provider host. The inspected outbound request does not forward the caller's Authorization header or learner prompt.
- Uses server-side Supabase service-role credentials only to update cached provider metadata in `public.resources`.
- Caches successful metadata for 30 days and unavailable results for 24 hours.
- This fetch is provider-page metadata retrieval, not independent verification of provider quality, safety, licensing or accreditation.

## Release controls

- The initial source files were captured from the deployed production Supabase Edge Functions and their deployed SHA-256 hashes are preserved above. The tracked `resource-search` file includes a small source-only strict-TypeScript normalization: explicit callback parameter types and null checks that preserve the prior generic HTTP 400 behavior for missing categories. It does not change query scope, output schema or the deployed function. The tracked candidate is therefore not byte-identical to the live deployment; the recorded SHA-256 identifies the original deployed snapshot.
- Keep the deployed version and SHA-256 metadata synchronized with any future approved deployment.
- Any behavior change must go through Git review and CI before a separate deployment approval.
- This PR does not deploy either function or change production function versions, gateway JWT settings, environment variables or data.

## Staging distinction

The R42 staging `resource-search` and `provider-introduction` v1 functions are separate synthetic fixture services. They are intentionally not copied into these production-source paths.
