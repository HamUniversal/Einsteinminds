# Einstein Minds — production release source record

Production site: https://einsteinminds.com/
Supabase project: `fxxjainrhtdezyzbqynn` (`Einsteinminds`, `us-west-2`).

## Production state verified 2026-11-28

- The live root site is the newer Einstein Minds dashboard. It exposes Home, Explore Knowledge, Learning Games, Ask Einstein, Portfolio, Discover Me, Assessment, Focus & Wellbeing, Plans and Settings. The legacy workspace is linked separately at `/classic/index.html`.
- The live homepage does not expose a release/build identifier. The live browser check observed the dashboard in guest-preview mode with a 30-second preview gate.
- Supabase Edge Function `agent` is ACTIVE at version 46 with JWT verification enabled.
- Production `agent` source fingerprint: `fa735aaed10aab832df633ffb14dcfd7007bd89706fd308eb73eebd78efbd6c7`.
- `agent-tutor-preview` is ACTIVE at version 34 and has the same source fingerprint as production `agent`.
- `agent-rollback-v45` is ACTIVE at version 1 with JWT verification enabled. It stores the previous production agent implementation; fingerprint: `dff6f036496bdde1390669a246270cdad9e4ff73a623c077eb342d1ae18aa2f0`.
- The exact deployed production and rollback source files are archived in this branch under `supabase/functions/agent/index.ts` and `supabase/functions/agent-rollback-v45/index.ts`.

## Active Edge Functions observed

- `agent` v46 — authenticated adaptive AI tutor, with diagnostic/pathway/misconception-repair and bounded learning-state support.
- `agent-tutor-preview` v34 — same source fingerprint as production agent at time of verification.
- `agent-rollback-v45` v1 — preserved rollback copy of the previous production agent.
- `resource-search` v27.
- `resource-outbound` v18.
- `provider-introduction` v17.
- `platform-api` v8.
- `paypal-webhook` v11.
- `paypal-subscriptions` v14.
- `admin-diagnostics` v2.

No database schema or migration changes were made during this source synchronization.

## Resource network

The project contains the resource-network schema, RLS policies, 24 active knowledge domains, provider records, category mappings and provenance records. The frontend integration files in this release branch are:

- `einsteinminds-resource-network.js`
- `resource-network-core.js`
- `resource-network.css`
- `auth-route-guard.js`
- `.htaccess`

The frontend integration is preserved as an independent set of files; do not assume these files alone reproduce the live dashboard.

## Important release blocker — frontend source reconciliation

The GitHub file-content endpoint did not return the full `index.html` body during this audit. However, GitHub's branch comparison confirms that `index.html` is a substantive change on this release branch (13,241 additions and 2,561 deletions versus `main`), and `classic/index.html` is separately preserved. The live production dashboard was independently confirmed in a fresh browser session. The file body still needs a direct source review before merging.

Therefore:
- Keep this branch in draft review until the homepage source and CI checks have been reviewed.
- Do not trigger Hostinger auto-deployment from this branch.
- Do not replace the live Hostinger `public_html/index.html` with the empty branch file or the older prototype.
- First export the exact live `public_html/index.html` and all referenced assets from Hostinger, then reconcile them into this branch and run browser regression checks.
- Keep production Hostinger files and the Supabase v45 rollback function intact until the complete release has passed acceptance tests.

## Security

The archived Edge Function source reads credentials from Supabase-managed environment variables. Never commit actual secret values, service-role keys, provider API keys, or user credentials. Browser code must use only the Supabase publishable key.


## R42 network diagnostics

The R42 implementation branch adds a standalone read-only connectivity page at `/network-status.html` after deployment. It compares website-origin and route-fallback requests, Supabase Auth reachability, and A/AAAA/NS answers returned by Google and Cloudflare public DNS. It does not change DNS or hosting settings, collect telemetry, or prove access from every ISP. See `R42-GLOBAL-ACCESS-AND-NETWORK-RESILIENCE.md` for the diagnosis and safe infrastructure repair sequence. This page is not live until the R42 branch is reviewed, merged and deployed through the verified Hostinger path.


## Hostinger findings and next safe action (29 November 2026)

A read-only Hostinger account report confirms that the apex uses an ALIAS into Hostinger CDN and the public www CNAME points to `www.einsteinminds.com.cdn.hstgr.net`; the CDN is enabled. hPanel reports no separate www vhost/SSL entry, but Hostinger's current CDN documentation states that the CDN edge serves SSL for both apex and www when the Hostinger-managed www CNAME is used. Therefore, the separate panel entry is not by itself proof of a customer-facing www certificate defect. Test `https://www.einsteinminds.com/` directly in a browser and inspect the presented certificate and HTTP result. If it fails with the correct managed CNAME and CDN enabled, give Hostinger support the exact time and `x-hcdn-request-id` response header to inspect CDN mapping/edge-certificate provisioning. Do not create a duplicate website, disable CDN, or change DNS based only on the missing hPanel row.

The same report found incomplete Node.js deployment metadata (unset build/entry fields and no visible repository/commit mapping), but did not prove that this is the network-access cause. Do not guess those fields or redeploy until the actual Hostinger application configuration and source entry point are verified. Use the IPv4/IPv6 curl commands in `R42-GLOBAL-ACCESS-AND-NETWORK-RESILIENCE.md` from the affected network to isolate the remaining VPN-dependent behavior.


## Hostinger live connectivity follow-up (29 November 2026)

Hostinger's latest read-only test reports HTTP 200 for both apex and www, same page title/metadata/application content, and the www CDN route enabled. Its hPanel still labels www as not connected and exposes no separate www SSL row, but that control-panel metadata does not establish the cause of the user's VPN-only access problem. The Hostinger test did not expose response headers, so the absence of an `x-hcdn-request-id` in its report is not evidence that the header is absent.

The leading remaining hypothesis is user-network-specific DNS, IPv6 or CDN-edge routing/peering. The runbook now includes a macOS Terminal test to compare the local resolver with Cloudflare and Google public DNS, and to test both hostnames over IPv4 and IPv6 with response/status, edge IP, TLS verification, and HCDN request ID where available. Do not edit authoritative DNS, remove AAAA records, or change CDN settings until the affected-network output identifies the failing layer.


## Mac network test results (29 November 2026)

The user-provided Mac Terminal output showed the local router resolver `192.168.10.1` returning different A/AAAA address sets from Cloudflare and Google public DNS. The returned IPv4 prefixes checked in public ASN/registry data belong to Hostinger AS47583 (including Hostinger CDN-labelled ranges); resolver divergence alone therefore does not establish DNS poisoning. Hostinger should specifically confirm whether local answer `77.37.48.242` is an expected CDN address for this domain because its prefix is labelled HOSTINGER-HOSTING in public routing data.

The first HTTP test shown, apex `curl -4`, returned `HTTP/2 200`, `server: hcdn`, `x-hcdn-request-id: d262fad00180c01365819cf575b9eff8-nme-edge14`, and HCDN cache status `DYNAMIC`. If VPN was disconnected, apex IPv4 reached Hostinger CDN successfully from this Mac at that timestamp. The supplied output stops before the curl summary and the remaining apex-IPv6 / www-IPv4 / www-IPv6 tests. Do not infer those results. R42 runbook records the full DNS answers, source limits, and next diagnostic branches.


## Second Mac transport test (29 November 2026, 14:23–14:25 UTC)

The user's second Terminal run confirms the issue is not merely name resolution. Several apex/www requests to Hostinger CDN timed out during TLS/connect; other requests received HTTP/2 200 headers from server hcdn with ssl_verify=0 but the response body did not complete within curl's 20-second limit. Examples: apex IPv6 received 25,027 bytes with request ID 17c5501f7fb79d30ade72f796fd3ca30-nme-edge12; www IPv4 received 118,006 bytes with request ID 205ecbffd65cf92159c6e3c65989a30c-nme-edge12; an earlier www IPv6 request received 4,895 bytes with request ID 8065e3cb512071afb36eef94f60fd18f-nme-edge15. A later www IPv6 retry timed out during TLS. HTTP 200 headers do not mean the full document was received.

DNS answers differed among the Mac's local forwarder (192.168.10.1), Cloudflare and Google. The observed IPv4 ranges are Hostinger-announced; 77.37.48.0/24 is labelled HOSTINGER-HOSTING rather than explicitly CDN-labelled and should be confirmed by Hostinger for this domain. The WWW hostname appeared with shell-escaped dot notation in the pasted command/output; the next command uses the exact quoted hostname without backslashes. One Google WWW A query timed out, which is not NXDOMAIN. The runbook records complete results, HCDN request IDs, and clean HTTP/1.1 follow-up testing.

R42's browser diagnostic now consumes complete homepage and rewrite response bodies within a bounded 25-second timeout. It no longer treats response headers alone as proof that the website downloaded successfully, and distinguishes connection/TLS timeouts from body-transfer stalls.
