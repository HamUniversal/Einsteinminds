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

## Public DNS and Hostinger serving-layer evidence (third-party snapshot; not authoritative)

A third-party domain snapshot returned during the 29 November 2026 investigation (CuteStat, crawled approximately six days before the lookup) listed the following values:

| Record | Snapshot value | TTL |
| --- | --- | ---: |
| NS | `atlas.dns-parking.com` | 86,400 s |
| NS | `hyperion.dns-parking.com` | 86,400 s |
| A | `77.37.76.143` | 60 s |
| A | `147.79.120.111` | 60 s |
| AAAA | `2a02:4780:4e:8187:dcd1:bbbe:8354:a737` | 60 s |
| AAAA | `2a02:4780:51:4c24:7f9d:b55e:7842:4d67` | 60 s |
| www CNAME | `www.einsteinminds.com.cdn.hstgr.net` | 300 s |
| SOA primary | `atlas.dns-parking.com` | 3,600 s |

The snapshot's SOA mailbox was `dns.hostinger.com` and its serial was `2026111309`. It also captured an HTTP/2 200 response with headers identifying `platform: hostinger`, `panel: hpanel`, `server: hcdn`, `x-hcdn-cache-status: DYNAMIC`, and an edge request identifier ending in `phx-edge10`; the captured HTTP date was 16 November 2026.

Source: [CuteStat domain and DNS snapshot](https://einsteinminds.com.cutestat.com/). It is a third-party cached observation, not an authoritative DNS query or current Hostinger account record. Treat the values as investigation leads only. The R42 browser check re-queries A/AAAA/NS through public resolvers, but the registrar delegation and authoritative zone still need verification before any edits.

**Updated working diagnosis (29 November 2026 Hostinger follow-up):** Hostinger's agent reports that both `https://einsteinminds.com/` and `https://www.einsteinminds.com/` return HTTP 200 and serve the same page title, metadata, and application content from its test environment. Hostinger also confirms the www CDN route is enabled and the managed CNAME is propagated. This demonstrates that the public apex and www HTTPS paths work from Hostinger's checking vantage point. The hPanel label `www not connected` and lack of a separate www certificate row are therefore a **control-panel metadata discrepancy**, not sufficient evidence of a public binding/SSL defect. The edge certificate SAN list remains unexposed by the account tools, but an HTTP 200 over HTTPS means the checking client completed TLS validation sufficiently to receive the response.

The user's direct connection without VPN still fails. The working hypothesis is now **network-specific access failure between the user's ISP/device and a Hostinger CDN edge**, with local ISP DNS, IPv6 routing, ISP peering/routing, or an edge-specific TLS path as the main candidates. None is proven until the user's failing network is tested. The Hostinger test does not establish which route or resolver the user's ISP selected.

## Hostinger account-side findings (read-only report supplied 29 November 2026)

The Hostinger account agent inspected the live account without changing configuration. These account-side findings are more current and more authoritative for the Hostinger zone and website binding than the older public snapshot above:

| Item | Hostinger account report |
| --- | --- |
| Authoritative nameservers | `atlas.dns-parking.com`, `hyperion.dns-parking.com` |
| Apex DNS-zone record | `@ ALIAS einsteinminds.com.cdn.hstgr.net`, TTL 300 |
| www DNS-zone record | `www CNAME www.einsteinminds.com.cdn.hstgr.net`, TTL 300 |
| Apex website binding | Connected; active vhost |
| www website binding | **Not connected**; not listed as a separate vhost |
| Apex SSL | Active lifetime certificate; HTTPS redirect enabled |
| www SSL | No active SSL entry / Hostinger returned no SSL status |
| CDN | Enabled |
| WAF / country / IP / challenge restrictions | Disabled or empty |
| Hosting status | Active; performance normal; no account suspension or hosting restriction reported |
| Node.js version / type | Node.js 22 / `other`; npm package manager; node runtime |
| Node.js root / output / build / entry fields | Reported as unset |
| Application directory | `/home/u715692369/domains/einsteinminds.com/public_html` |
| Deployment history | 18 completed deployments; latest completed 15 November 2026 at 07:48:11 UTC |
| Git/deploy mapping | Repository, branch, commit, and auto-deploy status not available in the account report |

The public `www` CNAME exists and was reported as propagated. **Do not delete or replace it just because Hostinger's website panel does not list a separate www vhost.** Hostinger's CDN documentation states that the CDN serves SSL for both the root domain and `www` when the www record is the CDN-managed CNAME. The reported target `www.einsteinminds.com.cdn.hstgr.net` matches the account-side CDN pattern. The separate website/vhost and origin-SSL view may not expose the CDN edge certificate state; verify the certificate actually presented to visitors before concluding that www has no SSL.

Hostinger reports the apex ALIAS as the zone's website record. Its public resolution produces multiple IPv4 and IPv6 CDN edge addresses which may vary by resolver location. This is not, by itself, evidence that an address is stale or wrong. The older third-party snapshot above showed different direct A/AAAA answers and is therefore a time-bound edge observation, not a source for current DNS edits.

The incomplete Node.js metadata is a separate verification gap, not a proven cause of VPN-dependent access. The report does not establish that a missing build or entry field is breaking the running application; a deployment mechanism may serve the current artifact without those fields. Do not populate them by guesswork or trigger a rebuild until the actual deployed package, entry point, environment variables, and Hostinger deployment model are reconciled.

## Updated diagnosis and safe correction order

1. **Verify the existing Hostinger CDN path before trying to create a website alias/subdomain.** Confirm the CDN is still enabled and the `www` CNAME remains the Hostinger-managed target `www.einsteinminds.com.cdn.hstgr.net`. Hostinger's CDN documentation says its edge certificate covers both the apex and `www`; the separate `www` vhost/SSL entry may not be a prerequisite for this CDN path. Do not repeat the rejected alias/subdomain actions unless Hostinger support identifies a specific product-side binding defect.
2. **Test the actual www edge certificate and route.** Open `https://www.einsteinminds.com/` directly in a fresh browser session and inspect the certificate/hostname result. If it fails while CDN is enabled and the correct managed CNAME is present, capture the exact time, browser error/status, final URL, and the `x-hcdn-request-id` response header (if present) from browser Developer Tools → Network → first document request. Hostinger documents this request ID as the way to identify a CDN-served request. Ask support to inspect the `www` hostname's CDN mapping and edge-certificate provisioning; do not alter DNS to work around an unverified panel status.
3. **Choose one canonical hostname only after both URLs work over HTTPS.** Keep `einsteinminds.com` as canonical and configure a single permanent `www → apex` redirect only after the www HTTPS path is verified. Avoid competing redirects at the application and hosting layers.
4. **Test IPv4 and IPv6 separately from a network where the site fails.** The browser diagnostics page cannot force separate IP families. Run:
   ```bash
   curl -4 -Iv --max-time 15 https://einsteinminds.com/
   curl -6 -Iv --max-time 15 https://einsteinminds.com/
   curl -4 -Iv --max-time 15 https://www.einsteinminds.com/
   curl -6 -Iv --max-time 15 https://www.einsteinminds.com/
   ```
   Then compare the affected network's own resolver answers:
   ```bash
   dig A einsteinminds.com
   dig AAAA einsteinminds.com
   dig CNAME www.einsteinminds.com
   ```
   A successful IPv4 test and failed IPv6 test would justify investigating IPv6 routing/CDN behavior; it does not justify deleting AAAA records without confirming the intended CDN configuration.
5. **Preserve the current DNS and email zone.** No change is presently justified to the apex ALIAS, www CNAME, nameservers, DNSSEC, CDN edge answers, or MX/SPF/DKIM/DMARC records.
6. **Reconcile Node.js deployment metadata separately.** Confirm the actual package scripts, server entry point (if any), Hostinger app root, build output, and currently served release before considering any deployment configuration change.

The Hostinger report could not independently verify external HTTPS responses from the affected ISP. The panel's missing separate www vhost/SSL entry is a confirmed account-display fact, but not yet a confirmed customer-facing TLS defect because Hostinger's CDN may serve the www certificate independently. The www TLS and HTTP response must be tested directly; the VPN-dependent symptom is not declared fixed until apex/www and IPv4/IPv6 tests pass from the affected network.

## Hostinger live connectivity follow-up (29 November 2026)

The second Hostinger read-only check reports:

| Test | Result from Hostinger's test environment |
| --- | --- |
| `https://einsteinminds.com/` | HTTP 200 |
| `https://www.einsteinminds.com/` | HTTP 200 |
| Same page title / metadata / application content | Confirmed |
| WWW CDN route | Enabled |
| WWW CNAME | Correct Hostinger-managed CDN target and propagated |
| Redirect | None |
| hPanel WWW website/SSL state | Still labelled `not_connected`; no separate www SSL row |
| Edge certificate SAN list | Not exposed by the Hostinger account tools |
| `x-hcdn-request-id` | Not returned by the Hostinger page-check tool because it did not expose response headers |

Interpretation: the hostname paths are serving the same production application from Hostinger's check vantage point. The hPanel `not_connected` state is an internal display/control-plane inconsistency, but is not demonstrated to be the cause of the user's VPN-dependent access failure. Hostinger states that CDN-served responses include `x-hcdn-request-id`; a tool that does not expose response headers cannot establish that the header is absent. The user must capture it from their own browser or local curl test.

### Highest-value next test: failing Mac / ISP connection

Run these checks in macOS Terminal **with VPN disconnected, on the same Wi-Fi/network where the website fails**. The tests do not change DNS or hosting settings. They compare the Mac's configured resolver with Cloudflare and Google public DNS, then test apex and www over IPv4 and IPv6 separately.

```bash
date -u
echo "=== Mac DNS resolvers ==="
scutil --dns | grep 'nameserver\[[0-9]*\]' | head -5

for host in einsteinminds.com www.einsteinminds.com; do
  echo "=== DNS: $host (local resolver) ==="
  dig +time=3 +tries=1 +short "$host" A
  dig +time=3 +tries=1 +short "$host" AAAA
  echo "=== DNS: $host (Cloudflare 1.1.1.1) ==="
  dig @1.1.1.1 +time=3 +tries=1 +short "$host" A
  dig @1.1.1.1 +time=3 +tries=1 +short "$host" AAAA
  echo "=== DNS: $host (Google 8.8.8.8) ==="
  dig @8.8.8.8 +time=3 +tries=1 +short "$host" A
  dig @8.8.8.8 +time=3 +tries=1 +short "$host" AAAA
done

for host in einsteinminds.com www.einsteinminds.com; do
  for family in -4 -6; do
    echo "=== HTTPS: $host $family ==="
    curl "$family" -sS --connect-timeout 8 --max-time 20 \
      -D - -o /dev/null \
      -w '\nRESULT http=%{http_code} remote_ip=%{remote_ip} ssl_verify=%{ssl_verify_result} error=%{errormsg}\n' \
      "https://$host/" 2>&1 | grep -Ei '^(HTTP/|location:|server:|x-hcdn-request-id:|x-hcdn-cache-status:|RESULT |curl:)'
  done
done
```

Interpretation:
- **Local DNS differs from 1.1.1.1 / 8.8.8.8:** likely local router/ISP resolver or DNS-path issue. Record exact differing A/AAAA results; do not edit authoritative DNS from this alone.
- **IPv4 succeeds and IPv6 fails for the same hostname:** likely IPv6 connectivity/routing on the device, ISP, or path to the CDN. Do not delete the site's AAAA/CDN records without Hostinger confirming the edge addresses and intended setup.
- **DNS answers agree, but both IP families time out:** investigate ISP routing/peering or CDN edge reachability. The remote IP and curl error identify the failed stage.
- **TLS verification fails while DNS and TCP reach the edge:** inspect the certificate error and hostname; give the timestamp, hostname, and edge IP to Hostinger.
- **HTTP response includes `x-hcdn-request-id`:** copy its full value and the exact UTC timestamp for Hostinger support. Their CDN documentation says the ID identifies the precise CDN request. If there is no response header because TLS never completes or the connection times out, that is expected and does not itself prove the response bypassed CDN.

Do not publish the full `scutil --dns` output or any unrelated terminal history. Only share the command output above; it does not include login credentials.

## User Mac / home-network results (29 November 2026, 14:09:35 UTC)

The user supplied Terminal output from a Mac. The configured resolver shown by `scutil --dns` is the local router `192.168.10.1` (listed twice in the resolver output). This identifies the Mac's immediate DNS forwarder, not necessarily the router's upstream ISP resolver.

### DNS answers captured

| Host / record | Local router resolver | Cloudflare 1.1.1.1 | Google 8.8.8.8 |
| --- | --- | --- | --- |
| Apex A | `179.61.189.137`, `77.37.48.242` | `2.57.91.27`, `84.32.84.187` | `179.61.189.75`, `91.108.100.58` |
| Apex AAAA | `2a02:4780:39:32b:8209:83cb:7280:f64b`, `2a02:4780:16:3908:f5d9:7d4d:5375:dc86` | `2a02:4780:84:4749:b7f8:7fcf:5521:222e`, `2a02:4780:84:8149:2b9c:b9ee:8939:9c96` | `2a02:4780:39:abb8:b4b1:cf18:30ea:7628`, `2a02:4780:38:c556:458e:3d19:9ae3:5082` |
| WWW A | `191.101.228.101`, `179.61.189.239` | CNAME target `www.einsteinminds.com.cdn.hstgr.net`; A `2.57.91.151`, `84.32.84.219` | CNAME target `www.einsteinminds.com.cdn.hstgr.net`; A `179.61.189.88`, `191.101.228.156` |
| WWW AAAA | CNAME target plus `2a02:4780:15:e61c:47c2:c5b2:b806:5c48`, `2a02:4780:16:8858:73b:680d:b0ec:1b0e` | CNAME target plus `2a02:4780:84:a3a0:d02:f375:5239:337f`, `2a02:4780:84:33a5:da0a:3315:4ed9:bc23` | CNAME target plus `2a02:4780:38:e0ee:93e1:6ce0:67a5:efba`, `2a02:4780:15:4a51:104f:930c:3f42:764f` |

The resolver answer sets differ, but the returned IPv4 ranges checked against current public routing/registry sources all belong to Hostinger's AS47583:
- `179.61.189.0/24` — Hostinger network / CDN-associated range.
- `77.37.48.0/24` — Hostinger network, registry-labelled `HOSTINGER-HOSTING` (not explicitly labelled CDN in the source consulted).
- `191.101.228.0/24` — announced by AS47583 / Hostinger.
- `2.57.91.0/24` — `HOSTINGER-CDN`, AS47583.
- `84.32.84.0/24` — AS47583; published network data associates it with Hostinger CDN.
- `91.108.100.0/24` — Hostinger-labelled `HOSTINGER-HOSTING`, AS47583.

This does **not** look like an obvious redirection to an unrelated provider or a simple DNS-poisoning result. Different CDN address answers can be legitimate because Hostinger manages CDN A/AAAA/www records and may return different edge addresses. However, this output alone does not prove the exact returned IPs are all currently authorised for this domain. In particular, Hostinger should confirm that `77.37.48.242` is an expected CDN edge/route for this hostname rather than a direct-origin or stale result. Compare against live answers from the authoritative nameservers before any DNS change.

### HTTP evidence from the same Mac

The output includes the beginning of the first HTTPS test only:

- Request: `https://einsteinminds.com/` using `curl -4`.
- Response: `HTTP/2 200`.
- Server: `hcdn`.
- Cache status: `DYNAMIC`.
- `x-hcdn-request-id`: `d262fad00180c01365819cf575b9eff8-nme-edge14`.

If VPN was disconnected during this test, it confirms that **the apex domain works over IPv4 from this Mac/network at that moment**, through Hostinger CDN. This is important counter-evidence to a complete IPv4 block.

The earlier 29 November 14:09 Terminal output ended before the remaining tests. The later 14:23–14:25 output is recorded in the complete results section below; it contains HTTP 200 headers on some requests but incomplete body transfers and intermittent TLS/connect timeouts.

### Interpretation and next diagnostic step

1. Resolver output differs, but the captured addresses are in Hostinger-announced networks. Treat this as potential CDN resolver/edge selection until authoritative evidence proves a mismatch, not as established DNS hijacking.
2. Apex IPv4 returned HTTP 200 with an HCDN request ID. The next highest-value distinction is whether apex IPv6 and either www address fail from the same Mac.
3. If apex IPv4 succeeds but IPv6 fails, investigate IPv6 routing/client preference. Do not remove DNS AAAA records: Hostinger controls them while CDN is enabled.
4. If www IPv4/IPv6 fail while apex IPv4 works, submit the exact hostname, UTC timestamp, and any HCDN request ID to Hostinger CDN support.
5. If all four curl tests succeed with VPN off but the browser still fails, focus on browser-specific DNS-over-HTTPS, cached DNS/connection state, extensions/content filters, or HTTP/3/QUIC rather than changing authoritative DNS.
6. Keep all DNS/CDN/SSL settings unchanged until the missing three tests and authoritative DNS answers are recorded.

Sources consulted for prefix attribution and Hostinger CDN behavior: Hostinger's current CDN DNS article; RIPE-derived / ASN-prefix records for the ranges above. IP geolocation or ASN ownership identifies the network operator but does not by itself establish that an individual address is a valid configured edge for this particular domain.

## Complete Mac / home-network test results (29 November 2026, 14:23–14:25 UTC)

The second Mac Terminal run contains decisive transport evidence.

### DNS results

The Mac's configured DNS forwarder remained 192.168.10.1. Resolver answers varied:

| Host / type | Local router | Cloudflare | Google |
| --- | --- | --- | --- |
| Apex A | 77.37.48.25, 191.101.228.251 | 88.222.222.135, 2.57.91.176 | 191.101.228.174, 179.61.189.222 |
| Apex AAAA | 2a02:4780:38:286b:b502:dbf2:3d12:7dda; 2a02:4780:39:9024:3be8:fc5a:1519:1e5e | 2a02:4780:84:9fa4:d7a0:37cb:531f:b291; 2a02:4780:84:d8b2:18c2:598:43f2:7452 | 2a02:4780:38:bf24:b80a:e878:6eca:a113; 2a02:4780:16:8470:9f6:22e5:c6c5:45d6 |
| WWW A | 191.101.228.217, 77.37.48.250 | CNAME plus 91.108.100.116, 191.101.228.80 | Query timed out; no usable answer |
| WWW AAAA | 2a02:4780:16:8858:73b:680d:b0ec:1b0e; 2a02:4780:15:e61c:47c2:b806:5c48 | CNAME plus 2a02:4780:38:f42e:9d16:4e96:182:709a; 2a02:4780:39:b90a:999d:65fe:4bc6:3148 | CNAME plus 2a02:4780:39:ada4:8609:843a:f32f:dbcc; 2a02:4780:16:7860:ef4a:875e:4ec1:612a |

The user transcript displays an escaped dot in some WWW command/output strings. This may simply be shell escaping, but the next test should use the exact quoted hostname www.einsteinminds.com with no backslash before dots to remove ambiguity. Google's WWW A query timed out; that is not an NXDOMAIN or proof the record is missing.

Public routing/registry sources associate the observed IPv4 ranges with Hostinger AS47583:
- 77.37.48.0/24 — Hostinger-hosting-labelled; not explicitly CDN-labelled, so Hostinger should confirm whether it is an expected CDN edge for this domain.
- 191.101.228.0/24 — AS47583 / Hostinger.
- 88.222.222.0/24 — HOSTINGER-CDN, AS47583.
- 2.57.91.0/24 — Hostinger CDN.
- 91.108.100.0/24 — Hostinger-announced.
These differences are consistent with resolver/location-dependent Hostinger CDN answers and do not establish DNS poisoning. ASN ownership does not prove that every individual IP is authorised for this particular domain.

### HTTPS transport results

Each curl request had a 20-second total time limit. The supplied output shows:

| Request | Result | Bytes / request ID |
| --- | --- | --- |
| Apex curl -4, first attempt | SSL connection timeout; no HTTP status | remote IP 191.101.228.251 |
| Apex curl -6, first loop attempt | Connection timeout after 8 seconds; no HTTP status | no remote IP |
| WWW curl -4, first loop attempt | SSL connection timeout; no HTTP status | remote IP 77.37.48.250 |
| WWW curl -6, first loop attempt | HTTP/2 200, then timed out after 20 seconds | 4,895 bytes; 8065e3cb512071afb36eef94f60fd18f-nme-edge15 |
| Apex curl -6, separate retry | HTTP/2 200, then timed out after 20 seconds | 25,027 bytes; 17c5501f7fb79d30ade72f796fd3ca30-nme-edge12 |
| WWW curl -4, separate retry | HTTP/2 200, then timed out after 20 seconds | 118,006 bytes; 205ecbffd65cf92159c6e3c65989a30c-nme-edge12 |
| WWW curl -6, separate retry | SSL connection timeout; no HTTP status | remote IP displayed as ::ffff:77.37.48.250 |

For successful HTTP 200 responses, headers identify server hcdn and cache DYNAMIC; curl reports ssl_verify=0, so certificate verification succeeded for those particular responses. The apex IPv6 and www IPv4 responses also reported x-hcdn-upstream-rt values of 0.193 and 0.206 seconds respectively. This indicates that HCDN received an upstream response quickly, but does not prove that the entire response was fetched or delivered at that speed. Curl returned error 28 because the full response had not finished by the 20-second limit. HTTP 200 headers alone do not mean the full page body arrived.

Two curl -6 results report IPv4-mapped remote addresses (::ffff:191.101.228.251 and ::ffff:77.37.48.250). This is not clean proof of a native IPv6 edge connection. A failed TLS handshake with no HTTP response is not proof of an invalid certificate; no completed certificate-validation result was obtained for those attempts.

### Updated diagnosis

This is not merely DNS lookup failure or a WWW binding issue. The concrete symptom is intermittent connection/TLS setup and incomplete response-body transfer, including requests that receive HTTP 200 headers from HCDN. The leading investigation area is the network path from this Mac/router/ISP to Hostinger CDN edges: resolver-selected edge, routing/peering, IPv4/IPv6 translation, and possibly HTTP/2 behavior. None is isolated yet. The request IDs allow Hostinger to trace the successful-header/stalled-body attempts.

### Clean next test

To remove ambiguity around the WWW hostname and compare HTTP/1.1 against earlier HTTP/2 attempts, run this from the same Mac/network with VPN disabled:

```bash
for host in "einsteinminds.com" "www.einsteinminds.com"; do
  for family in "-4" "-6"; do
    echo "=== $host $family HTTP/1.1 ==="
    curl "$family" --http1.1 -sS --connect-timeout 10 --max-time 60 \
      -D - -o /dev/null \
      -w '\nRESULT http=%{http_code} remote_ip=%{remote_ip} ssl_verify=%{ssl_verify_result} downloaded=%{size_download} speed=%{speed_download} start=%{time_starttransfer} total=%{time_total} error=%{errormsg}\n' \
      "https://$host/"
  done
done
```

Use this exact www.einsteinminds.com hostname; do not insert a backslash before its dots. The 60-second limit allows a slow transfer to finish, while --http1.1 helps distinguish an HTTP/2-specific problem from general connection/transfer trouble.

### Hostinger CDN support evidence

Ask Hostinger to inspect the exact request IDs:
- 8065e3cb512071afb36eef94f60fd18f-nme-edge15 — WWW, HTTP/2 200 headers, then incomplete 20-second transfer.
- 17c5501f7fb79d30ade72f796fd3ca30-nme-edge12 — apex, HTTP/2 200 headers, then incomplete transfer.
- 205ecbffd65cf92159c6e3c65989a30c-nme-edge12 — WWW, HTTP/2 200 headers, then incomplete transfer.

Provide the UTC window 29 Nov 2026 14:23–14:25, domain, hostname, request ID, and explain that some requests time out before TLS while others return HTTP 200 headers but stall before full-body completion. Ask Hostinger to confirm whether 77.37.48.0/24 is an authorised CDN edge for Einstein Minds and inspect edge logs for resets, slow origin fetches, flow-control problems, or peering-related retries. Keep DNS/CDN/SSL settings unchanged until support traces and the clean HTTP/1.1 test identify the failing layer.

## Interpreting the report

- **WWW shows no separate vhost/SSL row in hPanel:** if the Hostinger CDN is enabled and the `www` CNAME points to the managed `www.<domain>.cdn.hstgr.net` target, this panel display alone does not prove a customer-facing SSL problem. Hostinger documents that the CDN edge serves SSL for both apex and www. Verify the actual browser TLS certificate and request result.
- **A WWW request returns an HCDN response:** capture the `x-hcdn-request-id` header. Hostinger uses it to identify the specific edge request in support logs. If a correct managed CNAME and enabled CDN still produce TLS or routing failures, escalate the exact hostname and request ID to Hostinger support rather than creating another website or changing the CNAME.

Official Hostinger documentation used for this interpretation:
- [Hostinger CDN and your DNS records](https://www.hostinger.com/support/hostinger-cdn-and-your-dns-records/) — explains that the CDN manages the `www` CNAME and serves SSL for both the root domain and `www`.
- [Domain does not work with www at Hostinger](https://www.hostinger.com/support/1583410-domain-does-not-work-with-www-at-hostinger/) — says the `www` CNAME should point to the root domain or the CDN record when CDN is enabled.
- [Hostinger CDN: Troubleshooting website errors](https://www.hostinger.com/support/hostinger-cdn-troubleshooting-website-errors/) — explains how to identify CDN-served requests using `x-hcdn-request-id` and escalate the exact edge request.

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
- A third-party snapshot crawled about six days before this investigation lists Hostinger nameservers, two apex A records, two apex AAAA records, and a www CNAME into Hostinger's CDN hostname; the captured response identifies Hostinger's HCDN layer. These are leads only, not an authoritative current DNS answer.

**Conclusion:** R42 creates the diagnostic layer and release checks. It does not claim that the VPN-only symptom is fixed until the active DNS/hosting path is inspected and the affected networks pass direct tests.
