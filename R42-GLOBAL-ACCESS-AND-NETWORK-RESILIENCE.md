# R42 — Global Access, Network Resilience and Connectivity Diagnostics

Status: implementation branch only; not deployed to production.
Base: `main` at `332b42cebb46c7d1849173a723c839ac039856e6` (R41 merge).
Production domain: https://einsteinminds.com/

## What R42 adds

- A self-contained, read-only `network-status.html` page with no third-party JavaScript, CSS or font dependencies.
- Browser checks for the public website origin, Hostinger's existing-file passthrough and SPA rewrite fallback, and the Supabase Auth health endpoint.
- Parallel A, AAAA and NS lookups for `einsteinminds.com` and an A lookup for `www.einsteinminds.com` through Google Public DNS and Cloudflare DNS-over-HTTPS.
- Advisory availability checks for the existing Supabase JS SDK CDN and its current unpkg fallback.
- A copyable local report. The page does not send the report to Einstein Minds, retain diagnostic results, read or submit IP/location/account data to Einstein Minds, or require sign-in. Google and Cloudflare receive standard request metadata, including the user's public IP, when their public DNS endpoints are queried.
- A Node-based release validator wired into the pull-request workflow.

After deployment, the page will be available at:

`https://einsteinminds.com/network-status.html`

## Important scope and verification limits

A successful fetch of the homepage from one crawler or one network does not prove that every ISP, country, DNS resolver, or browser can reach the domain. The browser DNS checks query public resolvers from the user's browser and do not query their ISP's resolver. An unavailable DNS-over-HTTPS endpoint is classified as a warning, not proof that Einstein Minds DNS is broken.

The existing root app already loads the Supabase JS SDK from jsDelivr and falls back to unpkg; the diagnostics page checks those endpoints but does not change that existing loader. The root document itself is a static HTML page and can render its local preview without successful Supabase Auth initialization.

This implementation does **not** change:
- Registrar, authoritative nameservers, A/CNAME/AAAA/CAA/TXT/MX records, DS records or DNSSEC.
- Hostinger origin IP, website plan, routing, CDN/proxy, WAF, firewall, TLS mode or SSL certificate.
- Supabase Auth settings, project region, Edge Functions, function secrets, RLS or payment configuration.
- The R41 tutor runtime, root homepage design or user data.

These controls are outside the connected GitHub/Supabase actions. Changing them without the actual active DNS zone and Hostinger origin values could interrupt the website or email.

## Interpreting the report

1. **A/NS answers differ between public resolvers:** capture the exact A, AAAA, NS and TTL values. Verify the registrar's authoritative nameservers and the DNS zone at that provider before touching records.
2. **A record returns NXDOMAIN/SERVFAIL or no address:** inspect the active authoritative zone and DNSSEC delegation. Do not assume Hostinger is the DNS provider solely because it hosts the website.
3. **AAAA differs or points to an old origin:** verify whether the current Hostinger plan supports the published IPv6 address. Remove or correct an invalid AAAA only after confirming the authoritative record and impact.
4. **Public DNS answers agree but the site fails on one ISP:** compare direct ISP DNS with Google/Cloudflare answers, then compare TCP 443, TLS and HTTP reachability to the resolved destination from that ISP. This points toward ISP routing, IP reputation/filtering, or an intermediate network control rather than an application route.
5. **Origin passes but rewrite fails:** inspect Hostinger's active `.htaccess` path, mod_rewrite availability, deployment root and actual production file set.
6. **Website passes but Supabase fails:** investigate access to `fxxjainrhtdezyzbqynn.supabase.co` from the affected network and Supabase service status separately.
7. **SDK CDN checks fail:** verify jsDelivr and unpkg access from the target ISP. A failed browser fetch can also be a CORS issue, so compare with a direct browser navigation or network trace.

## Safe infrastructure repair sequence

1. Establish the registrar, authoritative nameservers and active DNS provider from live NS/DS answers and registrar configuration.
2. Record the current DNS zone before edits. Keep MX, SPF, DKIM, DMARC and all unrelated TXT/CNAME records intact.
3. Confirm the exact origin IP / hostname shown in the active Hostinger site details. Do not copy IPs from an old setup guide or another site.
4. Correct only proven incorrect apex and `www` records. Avoid simultaneous A, AAAA or CNAME conflicts.
5. Check certificate coverage and HTTPS redirects for both apex and `www`; test TLS after the DNS change.
6. If DNS is correct but a specific ISP cannot route to the origin, evaluate the hosting provider's supported CDN or an appropriately configured CDN/proxy as a separate infrastructure change. A CDN is not a universal guarantee of access in every country or ISP.
7. Verify from independent networks in North America, Europe, East Asia, Southeast Asia, South Asia and Oceania. Record resolver, ISP/ASN, A/AAAA answer, TLS outcome, HTTP status and latency. Do not claim global success from a single location.
8. Keep a known-good DNS export and Hostinger file backup for rollback.

## Production release gate

- GitHub pull-request validation passes, including the R42 diagnostics syntax and privacy checks.
- Tiny Fish is not required for these repository checks; real regional browser/ISP tests remain a separate acceptance step.
- Back up Hostinger `public_html` before any deployment. Verify the connected Hostinger Git branch and deployment root in hPanel; the repository documentation says not to assume automatic deployment.
- Deploy the reviewed `main` commit through the approved Hostinger path, then verify root, `#/home`, `/network-status.html`, `/classic/index.html`, sign-in, Ask Einstein, resources, and payments.
- Keep R41 and the current production Hostinger files available for rollback.

## Verified in this implementation session

- GitHub `main` head was `332b42cebb46c7d1849173a723c839ac039856e6`.
- The web retrieval service successfully fetched the public homepage from its own environment. This is a single vantage point only.
- The connected Supabase project reported `ACTIVE_HEALTHY`.
- The isolated execution container could not resolve `einsteinminds.com`; this container-level failure is not attributed to public DNS because it differs from the successful web retrieval and may be caused by the execution environment's resolver.
- No authoritative NS/A/AAAA answer, target-ISP trace, Hostinger DNS zone, CDN configuration or production deployment was available for direct inspection.

**Conclusion:** R42 creates the diagnostic layer and release checks. It does not claim that the VPN-only symptom is fixed until the active DNS/hosting path is inspected and the affected networks pass direct tests.
