# Einstein Minds — Production Architecture: Current State and Target State

**Snapshot date:** 18 December 2026  
**Production domain:** https://einsteinminds.com/  
**Canonical repository:** https://github.com/HamUniversal/Einsteinminds  
**Production branch:** `main`  
**Production source commit observed on Hostinger:** `d9ceff6e5e5ed3230f8700819781984bee4c1d59`  
**Status:** Architecture record; documentation only. No production configuration, data, code, or service was changed to prepare this document.

---

## 1. Executive architecture

Einstein Minds is a browser-based learning platform delivered as a single-page application from Hostinger. The browser application is the presentation and interaction layer; Supabase provides identity, Postgres data, and server-side Edge Functions; external AI and payment providers are called from server-side functions rather than from public browser code.

The platform is not the earlier local-storage-only prototype described by the legacy root file `docs:ARCHITECTURE.md`. The current production system has a live Supabase-backed resource catalogue, authenticated workspaces, a server-side AI tutor, resource/provider APIs, payment integration points, and administrator diagnostics.

### Live request architecture

```text
Learner / educator / administrator browser
                 |
                 v
       Hostinger production site
  index.html + versioned application JS
     SPA routes, UI, client interactions
                 |
       Supabase Auth session
                 |
                 v
        Supabase Edge Functions
   +-------------+-------------+------------------+
   |             |             |                  |
   v             v             v                  v
 AI Agent    Resource APIs  PayPal APIs     Admin diagnostics
   |             |             |                  |
   v             v             v                  v
 Groq primary  Postgres     PayPal provider   restricted checks
 optional Cloudflare Workers AI only behind server-side gates
                 |
                 v
        Supabase Postgres 17
      public + private schemas
      RLS enabled on all 17 app tables
```

This is a logical architecture map, not a claim that every proposed platform capability is already enabled.

---

## 2. Production delivery and frontend

### Hosting and release path

- Hostinger hosts `einsteinminds.com`; the website is enabled and detected as a Node.js website.
- Runtime: Node.js 22, npm package manager, `app_type: other`, no custom Node entry file, no application build command, and no output directory.
- The Node.js runtime is the host's deployment/runtime envelope. The application itself is delivered as browser assets; do not infer that a custom Express/Next.js server exists.
- Hostinger Git auto-deployment is enabled for `HamUniversal/Einsteinminds`, branch `main`, repository root.
- Latest deployment observed: build `01a27aba-0b8f-7a10-85d8-bc68ab11a08f`, completed 15 December 2026 from commit `d9ceff6e5e5ed3230f8700819781984bee4c1d59`.
- The build ran `npm install`, published the repository files, and restarted the application. No `.env` file was present in that deployment.
- Hostinger reports SSL active, HTTP-to-HTTPS redirection enabled, CDN enabled, and server cache disabled.
- The Hostinger Node.js environment-variable listing was empty at the time of this snapshot. Server-side provider and Supabase secrets are expected to remain in their respective managed backend secret stores; do not place them in frontend assets or Git.

**Deployment invariant:** A merge to `main` triggers production auto-deployment. CI success is not itself a deployment approval. Feature branches and staging-only code must not be deployed directly to the live domain.

### Frontend shape

- `index.html` is the root application shell.
- `einsteinminds-app.js` is the same-origin browser application bundle. The shell loads it synchronously with a versioned URL; script order is part of the boot contract.
- The current main package version is `5.0.0`. The package declares `node-forge` 1.4.4; there is no frontend framework build step in the current Hostinger configuration.
- The older workspace remains separately available under `/classic/`. Keep its support files and route behavior until it is explicitly retired.
- The production dashboard has ten primary routes: Home, Explore, Ask, Games, Portfolio, Discover Me, Assessment, Focus, Pricing, and Settings.
- Home includes Einstein and Mira companions and the Ask composer. Explore contains 24 knowledge domains. The UI offers 14 locale options; translation depth varies by content and is not full dynamic translation of every resource or user-authored item.
- Ask Einstein uses the authenticated production Agent. The current root Ask composer is text-only; do not represent the older attachment pipeline or server-side compatibility code as a learner-visible upload feature.
- Portfolio, Focus/Wellbeing, pricing, account, appearance, notifications, language, data and administrator settings are present, with some functions dependent on account/plan state.
- The root dashboard and `/classic/` are distinct frontend surfaces. Do not use the legacy workspace as the production homepage source.

---

## 3. Identity, authorization, and data

### Identity and access

Supabase Auth supplies authenticated sessions. Browser code must use only the intended public project key. Service-role keys, database credentials, provider API keys and webhook secrets belong only in managed server-side secrets.

The Edge Function gateway's `verify_jwt` setting is one control, not a complete authorization review. Functions with gateway JWT verification disabled must enforce the correct request-level authorization themselves; the PayPal webhook must validate provider signatures. Never infer that a route is safe or public solely from the gateway flag.

### Live database

- Production project: `fxxjainrhtdezyzbqynn` (`Einsteinminds`), region `us-west-2`.
- Postgres engine: major version 17 (reported version `17.11.0.018`).
- Schemas inspected: `public` and `private`.
- Production inventory: 17 application tables; RLS is enabled on all 17.
- No application-row contents were read for this architecture snapshot; the figures below are aggregate table counts returned by the database inventory.

| Catalogue or application area | Observed count |
|---|---:|
| Resource categories | 24 |
| Resources | 19,583 |
| Resource/category links | 23,823 |
| Resource source records | 24,362 |
| Resource verification evidence | 0 |
| User profiles | 4 |
| User workspaces | 4 |

The remaining application tables cover resource outbound events, PayPal subscriptions and webhook events, institutional access requests, entitlements, contribution submissions/items/audit, provider directory submissions, and private daily Ask usage. These figures are a point-in-time inventory, not a promise of completeness or data quality.

### Database guardrails

- RLS is enabled across every inventoried application table.
- Seven RLS-enabled/no-policy advisories were present. The previously recorded triage classifies the affected tables as backend-only/service-controlled; do not add broad client policies just to silence an informational notice.
- Eight unindexed-FK notices and seven unused-index notices were present in the performance advisory snapshot. They require query-plan and workload evidence before any index changes.
- The leaked-password-protection advisory was also present. It is recorded as an existing account-level warning and is outside this architecture-documentation change.
- RLS, role grants, function execute ACLs and server-side authorization must be assessed together. RLS enabled by itself is not proof that a table is safely exposed through the Data API.

---

## 4. Server-side capabilities

The production Supabase registry returned ten active Edge Functions on 18 December 2026:

| Function | Active version | Gateway JWT |
|---|---:|---|
| `agent` | 89 | Required |
| `agent-tutor-preview` | 77 | Required |
| `agent-rollback-v45` | 17 | Required |
| `provider-introduction` | 34 | Required |
| `resource-search` | 43 | Not required |
| `resource-outbound` | 34 | Not required |
| `platform-api` | 24 | Not required |
| `paypal-subscriptions` | 30 | Required |
| `paypal-webhook` | 27 | Not required |
| `admin-diagnostics` | 18 | Required |

The gateway flag is transcribed as observed. For the functions marked “Not required,” authorization and signature validation must be evaluated in the deployed handler source before assigning public access or trust.

### AI request path

1. The signed-in browser submits a request to the Supabase Agent.
2. The Agent verifies the authenticated request and applies server-side request/provider policy.
3. Groq is the default inference route.
4. Cloudflare Workers AI is an optional route in the Agent source, protected by explicit runtime readiness flags, model allowlisting, benchmark approval, and a non-pilot condition for general learner traffic.
5. If Cloudflare eligibility is not satisfied, the route falls back to Groq.

Groq's global and inference ZDR controls were read-only verified as enabled; Batch/file persistence and fine-tuning/LoRA persistence were disabled. Usage metadata is still collected. The production Cloudflare runtime secret values were not read, so actual Cloudflare route activation remains unverified. Do not describe ZDR as “zero metadata” or claim that Cloudflare is active/inactive without a sanitized runtime diagnostic.

### Resource and provider path

- `resource-search` serves directory search.
- `resource-outbound` handles outbound resource routing/events.
- `provider-introduction` handles provider introduction requests.
- `platform-api` provides platform API operations.
- Resource content is catalogued in Postgres and surfaced through the production app; external destinations are not the same thing as vetted content.

### Payments

PayPal subscription and webhook functions exist in production, with subscription/webhook tables present in the database. Their existence does not alone prove the entire purchase, renewal, cancellation, refund, reconciliation, and entitlement lifecycle. Those scenarios require separate sandbox/live-safe evidence before being represented as fully complete.

---

## 5. Institutional and learner-evidence architecture: target, not production

The R42 workstream proposes a separate institutional/learner-evidence architecture with:

- private institutional tenancy foundations;
- learner authority and tenant-scoped capabilities;
- immutable consent provenance;
- a fail-closed Universal Learning Evidence adapter;
- tenant-specific disclosure resolution;
- educator-assigned, read-only evidence access;
- learner-controlled institution disclosure.

These capabilities are represented in open draft PRs #103–#112. They are not merged into production `main`. Staging foundations and previews must remain isolated from the production learner application until the end-to-end authorization, consent, disclosure, retention and support model is proven.

**Current production release boundary:** `EM_R42_LEARNING_RECORDS_ENABLED = false`. Do not represent durable R42 learner evidence or consent records as enabled on the live site. Do not expose institutional educator/learner controls from draft branches.

---

## 6. Account lifecycle, export, deletion, and recovery

The account-lifecycle workstream is also a target architecture, not a completed production capability.

The required target flow is:

```text
Authenticated account-closure request
              |
              v
  Revoke sessions and tenant authority
              |
              v
  Write durable closure journal + tombstone
              |
              v
  Transactional outbox to scoped processors
       |              |              |
       v              v              v
  Supabase data   External vendors   Managed backups
       |              |              |
       +--------------+--------------+
                      |
                      v
         Reconcile each data category
                      |
             unresolved / failed?
                /          \
              yes          no
              |             |
              v             v
      Keep pending;     Issue scoped
      do not claim      completion receipt
      complete erasure  only when proven
```

Production checks performed in the preceding architecture audit found no production closure ledger, independent tombstone sidecar, transactional outbox, restore quarantine/replay workflow, or scoped deletion-completion receipts. The account deletion control is not a working end-to-end deletion workflow. Direct Auth-user deletion would be unsafe as a substitute.

Account export remains explicitly `incomplete`, `deployable: false`, and unavailable to learners. The 22-category source map, preview handler and tests do not authorize learner-facing access or a production export route. Keep the export release gate closed until every source category is reconciled and all privacy, provider, backup and delivery conditions pass.

Backup evidence currently proves limited layers only:

- An isolated local Supabase logical restore succeeded for the 17 application tables, with RLS present on all 17.
- A Hostinger account archive and its Einstein Minds database archive passed integrity checks.
- These checks do not prove complete recovery of Supabase-managed Auth/Storage, object bytes, Edge Function secrets/configuration, Hostinger app/runtime settings, DNS, external sinks, backup expiry, or tombstone replay.
- Do not test restore-over-production. Full recovery proof requires a separate isolated target and a tested restore/reconciliation procedure.

The account-closure impact, scoped learning-record deletion and lifecycle execution/evidence specifications are represented in open draft PRs #113–#116. They are not production implementation or permission to execute account deletions.

---

## 7. Observability, security, and operational boundaries

- Hostinger's CDN is enabled; the server cache is disabled.
- Hostinger's environment-variable inventory was empty at this snapshot; the application build log reported no `.env` file.
- Cloudflare console review found no account Logpush jobs, no OpenTelemetry destinations, and no AI Gateway configuration in the inspected account. The actual live Cloudflare data path remains gated by unread runtime secrets.
- A missing log sink in an inspected account view is not proof that no vendor, platform or support telemetry exists elsewhere. Maintain external telemetry as unverified until each actual processing path is inventoried.
- The active repository `.htaccess` does not define an enforced Content-Security-Policy. Do not claim CSP enforcement based on another hosting provider's config.
- Production headers and the live public response should be verified independently after any release that changes routing or security headers.
- The latest production branch and Hostinger deployment are distinct from the R42 staging project and its feature branches.

---

## 8. Architecture work already in progress

Open draft pull requests at the snapshot date cover these layers:

| PR range | Workstream | Production status |
|---|---|---|
| #103–#104 | Domain-pack validation; institutional tenancy, learner authority and data-governance contracts | Draft only |
| #105–#112 | R42 staging tenancy, consent provenance, authority, evidence bridge/disclosure, educator and learner controls | Draft only |
| #113–#116 | Scoped learning-record deletion, account-closure impact, production source baseline and lifecycle execution/evidence specification | Draft only |

These are separate dependent stacks/workstreams. Do not flatten, retarget, merge around, or deploy them as one bundle without checking each branch's base/head dependency and staging-only assumptions.

---

## 9. Recommended implementation sequence

1. **Freeze and document the live baseline.** Keep `main` and the currently deployed Hostinger commit identifiable; keep the production/staging project references separate.
2. **Close architecture-contract gaps.** Reconcile the data model, tenant boundaries, learner/guardian/educator authority, consent provenance and evidence-disclosure contracts before enabling R42 writes.
3. **Finish isolated staging integration.** Prove tenant isolation, request-time authorization, consent revocation, read-only educator assignment, learner disclosure controls and failure behavior using synthetic identities only.
4. **Build lifecycle primitives before deletion.** Implement and test the closure journal, tombstone sidecar, outbox, processor reconciliation, backup quarantine/replay and scoped receipts in isolation before exposing any destructive control.
5. **Complete provider and recovery evidence.** Verify actual route activation, data sinks, contract applicability, encrypted backup retention, full-platform isolated restore and tombstone replay.
6. **Prove end-to-end release gates.** Require exact-head CI, security/authorization tests, production migration plan, rollback path, user-facing behavior, and domain smoke tests.
7. **Promote deliberately.** Only reviewed, non-staging, independently validated slices move to `main`; Hostinger auto-deployment then publishes them. Export remains disabled until its own full release gate passes.

### Non-negotiable invariants

- Production `main` is the only source Hostinger auto-deploys.
- Never deploy an open feature branch or staging-only project reference.
- Never expose service-role keys, provider secrets, or webhook secrets to the browser or Git.
- Never give institutional users broad access to learner data; resolve authority and disclosure per request.
- Never run destructive account deletion before a durable tombstone, downstream reconciliation and recovery-safe process exist.
- Never claim a backup, provider deletion or full erasure is complete without its specific evidence.
- Keep learner export unavailable while `incomplete` or `deployable: false`.

---

## 10. Evidence references

- Production repository and current source: https://github.com/HamUniversal/Einsteinminds
- Production deployment: https://einsteinminds.com/
- Hostinger deployment configuration: [DEPLOYMENT-HOSTINGER.md](../DEPLOYMENT-HOSTINGER.md)
- Current production application map: [README.md](../README.md)
- Security implementation boundaries: [SECURITY.md](../SECURITY.md)
- Account-closure execution/evidence specification (draft): [ACCOUNT_CLOSURE_EXECUTION_AND_EVIDENCE_SPEC_V1.md](ACCOUNT_CLOSURE_EXECUTION_AND_EVIDENCE_SPEC_V1.md)
- Current draft workstreams: PRs #103–#116 in the repository.

This document is a dated operational architecture snapshot. Revalidate the live host, Supabase function registry, schema, provider runtime gates, and open PR dependency graph before treating it as the current state of a later release.


---

## 11. Production authorization and provider-hardening audit — 18 December 2026

This section records a read-only review of production function source, table grants, RLS policies, RPC ACLs and current Auth plan limits. It did not read learner records or change database settings.

### Edge Function source parity

- The deployed `agent` v89, `agent-tutor-preview` v77, `platform-api` v24, `resource-outbound` v34, `provider-introduction` v34, `paypal-subscriptions` v30, `paypal-webhook` v27, `admin-diagnostics` v18 and `agent-rollback-v45` v17 entrypoints byte-match their tracked `main` source at the snapshot.
- The eight shared Agent modules also byte-match tracked `main`.
- Deployed `resource-search` v43 differs from tracked `main` only in the previously documented source-only strict-TypeScript/null-return normalization; its query scope and response behavior are unchanged. This is an intentional documented source delta, not an unrecorded runtime feature.
- The `verify_jwt=false` routes are not all equivalent: public resource search/outbound operations use the public catalogue surface; `platform-api` verifies the bearer token inside its handler for private actions and exposes only the approved provider directory publicly; `paypal-webhook` validates PayPal's webhook signature. Gateway JWT flags must always be read together with deployed handler logic.

### Table and schema grants

The production Postgres permission check confirmed:

- The `private` schema denies `USAGE` to both `anon` and `authenticated`; `private.ask_usage_daily` has no direct client table privileges and RLS is enabled.
- All seven public RLS-enabled/no-policy tables have no direct `anon` or `authenticated` table privileges: `paypal_webhook_events`, `provider_directory_submissions`, `resource_contribution_audit`, `resource_contribution_items`, `resource_contribution_submissions`, and `user_entitlements`, plus the private Ask usage table above.
- `profiles`, `user_workspaces`, `paypal_subscriptions` and `institutional_access_requests` have authenticated grants paired with `auth.uid()` ownership policies. The profile/workspace UPDATE policies include both `USING` and `WITH CHECK`.
- Catalogue read policies limit public access to active/published resources, categories, links and provenance; catalogue mutation policies are based on trusted `app_metadata.role` values. No authorization policy inspected here relies on user-editable `user_metadata`.
- `resource_outbound_events` accepts only minimal insert data whose resource is published and whose provider host equals the stored official domain. The public insert surface is intentionally limited; analytics integrity/rate-abuse controls remain a separate operational concern.

### RPC execute ACLs and default privileges

- The current public application RPCs `consume_ask_quota`, `merge_resource_contribution`, `read_ask_quota` and `undo_resource_contribution` are owned by `postgres`, are not SECURITY DEFINER, and have explicit EXECUTE grants to `service_role` only.
- `resource_category_counts()` is the only app-schema function found callable by `anon` and `authenticated`. It is STABLE, SECURITY INVOKER, uses `search_path=public`, and returns only active category names/slugs plus counts of published resources.
- The default function ACL for objects created by `postgres` is restricted to `postgres` and `service_role`; the observed application functions are owned by `postgres` and carry explicit ACLs.
- Supabase also reports a separate, broader default function ACL for objects created by `supabase_admin`. No current application RPC inspected is owned by that role. Future migrations must keep the actual object-creation role explicit and preserve least-privilege function defaults; do not assume the `postgres` defaults apply when a different owner executes DDL.

### Authentication plan limitation

- The production Supabase organization currently reports the **Free** plan.
- Supabase's current Password Security documentation states that leaked-password protection (HaveIBeenPwned Pwned Passwords API checks) is available on **Pro and above**: https://supabase.com/docs/guides/auth/password-security.
- The production security advisor reports leaked-password protection disabled. This is a known Auth hardening gap, not a database/RLS defect. Do not claim the control is enabled. No plan upgrade or paid change was made.
- Minimum password length and strength settings are separate from the Pro-only leaked-password feature and should be assessed independently in the hosted Auth configuration.

### CORS origin hardening

- The live source review found that eight active production function sources still accepted historical Hostinger preview origins or arbitrary `*.hostingersite.com` origins in their browser CORS allowlists. This does not bypass bearer-token authentication or replace server authorization, but it unnecessarily broadens which browser origins can invoke the API surface.
- Draft PR #143 removes that wildcard and retains only `https://einsteinminds.com`, `https://www.einsteinminds.com`, and `http://localhost:8888`; it adds a CI regression check for the eight active sources.
- PR #143 is source-only and unmerged. The deployed production functions still retain their current CORS policy until a reviewed deployment is separately approved.

No production function, Auth setting, database grant, table policy, provider key or website file was modified during this audit.


## 12. PayPal webhook delivery and idempotency — production source audit

The production `paypal-webhook` v27 handler calls PayPal's signature-verification API, but its deployed control flow has an important ordering gap: it first reads `public.paypal_webhook_events` by `event_id` and returns `Already processed` when a row exists **before** verifying the incoming signature. A forged request with a previously recorded event ID can therefore reach the duplicate-acknowledgment path without signature verification. A new event proceeds to signature verification before business processing. The production table has a unique primary key on `event_id`.

Draft PR [#147](https://github.com/HamUniversal/Einsteinminds/pull/147) reverses this order so signature verification occurs before the event-ledger lookup, duplicate acknowledgment, or business processing. Its exact-head GitHub Actions run [50313257973](https://github.com/HamUniversal/Einsteinminds/actions/runs/50313257973) passed **60/60 steps** on 18 December 2026. The fix remains draft-only and has not been deployed; production v27 still has the original ordering until a separately approved release.

The current handler writes the deduplication ledger **after** the subscription mutation. Two identical deliveries arriving concurrently can both observe that the event is not yet in the ledger and both proceed. The unique key prevents two successful ledger rows, but it is not an atomic pre-processing claim. The reviewed event handlers primarily perform a subscription upsert or state update; this audit did not establish an additional external side effect or demonstrate a harmful duplicate outcome. Nevertheless, the event-claim boundary is weaker than the target standard for financial lifecycle processing.

### Target hardening

Before treating payment lifecycle reliability as fully proven, implement and test:

1. A server-side atomic event claim keyed by provider + event ID, with explicit states such as received, processing, processed, retryable failure and terminal failure.
2. A lease/claim rule so only one worker owns a given event at a time; expired processing claims can be safely retried.
3. A transactional outbox for any downstream entitlement or customer-notification side effect, with its own deterministic idempotency key.
4. Ordering protection for state transitions, based on authoritative provider event/resource timestamps and current provider state rather than arrival order alone.
5. Synthetic concurrent duplicate, late duplicate, out-of-order event, provider timeout, database timeout and retry tests.
6. A reconciliation path comparing local subscription state with the provider's current subscription state.

The existing unique event ID is a useful deduplication safeguard, not proof of exactly-once processing. Exactly-once delivery is not assumed; the target is at-least-once delivery with atomic idempotent processing and reconciliation. No live webhook, payment plan, subscription, or webhook ledger row was changed by this audit.


---

## 13. Production hosting and release-control re-verification — 18 December 2026

This section is based on read-only Hostinger, GitHub and repository-source inspection. No Hostinger setting, production file, secret, build, database or DNS record was changed.

### Exact production source/build parity

- Hostinger lists one enabled Node.js website for `einsteinminds.com`; its document root is `domains/einsteinminds.com/public_html`.
- Hostinger Git auto-deployment is enabled for `HamUniversal/Einsteinminds`, branch `main`, repository root.
- The current GitHub `main` head at the audit time is `d9ceff6e5e5ed3230f8700819781984bee4c1d59`. Hostinger's latest completed build `01a27aba-0b8f-7a10-85d8-bc68ab11a08f` reports that exact commit. Therefore the deployed source SHA and `main` match at this snapshot.
- Current build configuration: Node.js 22, npm, app type `other`, no application build command, no output directory and no custom Node entry file. The package declares only `node-forge@1.4.4`; the browser SPA is served from the root static files. The Node.js deployment wrapper is not evidence of a separate Express/Next.js application server.
- Hostinger's environment-variable listing returned zero keys, and the build log reported no `.env` file. The root browser application carries the Supabase project URL and public publishable key needed by the browser SDK. The AI and payment requests are routed through Supabase Edge Functions; provider/service credentials must stay in Supabase-managed server secrets. An empty Hostinger environment list is therefore not, by itself, a misconfiguration.
- Hostinger reports active SSL, HTTP-to-HTTPS redirect enabled, CDN enabled and server-side cache disabled.

### Production document-root privacy

The live Hostinger file listing shows the Git checkout and source/development files beneath `public_html`, including `.git`, `.github`, `docs/`, `scripts/`, `schemas/`, `supabase/`, `domain-packs/` and the build-installed `node_modules/` directory.

The deployed `.htaccess` currently configures:

- `Options -Indexes`;
- deny rules for `.git`, `.github`, `.svn`, `.env`, metadata and npm package manifests;
- deny rules for source/development directories, internal file extensions, Qwen artifacts and unapproved asset/build folders;
- approved Home mascot/logo/favicon allowlist entries before the broad assets-directory deny;
- `nosniff`, clickjacking, referrer, permissions and HSTS headers; and
- HTML no-cache directives plus bounded static-asset caching.

At the audit snapshot, `.htaccess` did **not** contain an explicit `node_modules/` deny rule even though that directory exists in the web root. Draft PR #145 adds this rule and a CI test to preserve the full web-root privacy policy. It does not affect Node.js server-side dependency loading.

The external HTTP status of `/.git/config`, `/node_modules/`, `/docs/`, `/scripts/` and `/supabase/` was not independently verified from the available network path. The rules above are observed configuration, not a claim that those URLs returned a specific HTTP status. External route probes are a required release check after PR #145 is promoted.

### GitHub-to-Hostinger promotion boundary

- Hostinger reacts to changes on `main`; merging or directly pushing to `main` can therefore trigger a production build.
- GitHub Actions PR validation and Hostinger auto-deployment are separate systems. Hostinger is not configured to wait for CI as a deployment gate. The safe gate is branch protection and the owner-approved PR merge process **before** `main` changes.
- The read-only GitHub `GET /branches/main` response reports `protected: false` and required-status-check enforcement `off`; the repository Rulesets API returns an empty list. This confirms that production `main` is currently unprotected. The detailed branch-protection settings endpoint returns HTTP 403 to the current integration because it lacks repository administration permission.
- Until branch protection is enabled, treat direct pushes to `main` as unsafe because they can start Hostinger deployment without an approved PR gate.
- The passing GitHub Actions job context is exactly `validate`. The owner must configure a `main` branch ruleset: require pull requests, require status check `validate`, block force pushes and branch deletion, and enforce the rule for administrators. Require an approving review only if a second maintainer account is available.
- The repository's current workflow validates PRs and pushes, but that does not create a deployment approval gate by itself.

### Release and rollback sequence

1. Keep feature work on a dedicated branch and require full exact-head CI on the PR.
2. Review production/staging references, migrations, permissions, provider routing, secret boundaries and file changes.
3. Confirm the `main` protection rule requires PR review and successful release validation before merge.
4. Merge only an approved, production-ready slice. The merge is the deployment trigger.
5. Read Hostinger deployment state and confirm the build's source SHA equals the approved merge commit.
6. Run external HTTPS/access-control probes plus safe Home, login/session, Ask Einstein, Explore/resource-search, Settings and changed-feature smoke tests.
7. Record build UUID, source SHA, completion state and smoke evidence.
8. For application rollback, create a reviewed revert/fix-forward PR to `main`; its merge starts the redeployment. A Git revert does not reverse Supabase migrations, Edge Function deployments, provider-side actions or external side effects. Never use a database restore to address a frontend-only regression.

A Hostinger history-based rollback/redeploy control was not independently verified in this audit and must not be assumed as the only rollback path.

### Target deployment architecture

The current deployment publishes the repository root to the web root and relies on `.htaccess` to hide internal source/build files. The target should be a curated, CI-produced static deployment artifact containing only:

- the root HTML shell;
- the exact browser JS/CSS modules referenced by the shell;
- explicitly approved public images, icons, fonts and other runtime assets;
- the production `.htaccess` file and other required public web-server routing metadata.

It should exclude Git metadata, CI files, tests, source migrations, server function source, internal docs, package manifests/lockfiles, development scripts, local backups and `node_modules/`. This artifact-only transition must first pass a file-reference completeness test, checksum/manifest test, asset and route smoke tests, and an isolated Hostinger preview. Do not change the active Hostinger auto-deployment directory or deploy type until that validation is complete.

### Documentation reconciliation

- `DEPLOYMENT-HOSTINGER.md` is the canonical production runbook and now records the 18 December deployment, current runtime settings, secret boundary and release/rollback requirements.
- `docs:DEPLOYMENT.md` now points to Hostinger as production and explicitly marks other hosts as preview/alternative only.
- The main HTML root release meta marker remains `5.0.0-production-2026-12-07` while the deployed source commit is 15 December. This is non-functional metadata drift; the next intentional frontend release should update it as part of the same reviewed release, not through a live hot patch.

No live hosting configuration was altered by this audit. The CORS and web-root hardening changes remain draft PRs and have not been deployed.
