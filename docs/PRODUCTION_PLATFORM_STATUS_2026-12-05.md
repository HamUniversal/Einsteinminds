# Production platform status — 7 December 2026

This record describes the live production platform following the 7 December 2026 Home/Ask release and the subsequent production payload optimization. It records verified deployment facts and distinguishes implemented capabilities from remaining product boundaries.

## Current baseline

- Application package: `5.0.0`.
- Production source baseline: `2c0992306ea2e6e08825033dd233dd345bce0d07` (PR #72, 7 December 2026), following the master Home/Ask/Focus/Settings release in PR #61 (`17988b03259e857320bdf480cf03f0de49bc4fc2`).
- Hostinger production build `01a24fd8-4dd3-7366-a49d-745672e741f3` completed at `2026-12-07 09:31:55 UTC` from the exact `main` commit above; the Node.js 22 application restarted successfully.
- GitHub Actions post-merge release workflow run `47790867603` (run #326) passed its complete validation job.
- The deployed root HTML shell is 150,568 bytes; the extracted, unchanged app bundle is 1,491,714 bytes and is loaded synchronously at `/einsteinminds-app.js?v=20261207-1`. The root HTML shell is about 91% smaller than the pre-extraction production file.
- Production Supabase project: `fxxjainrhtdezyzbqynn` (`us-west-2`).
- Most recent verified production backend Agent readback (5 December 2026): `agent` v64 and `agent-tutor-preview` v52; both were active, source-matched and JWT verification enabled at the R49 baseline. PR #61 and PR #72 did not include backend deployments.
- Production R42 learning-record feature flag: `EM_R42_LEARNING_RECORDS_ENABLED = false`.

## Confirmed capabilities

- Ten primary dashboard routes: Home, Explore, Ask, Games, Portfolio, Discover Me, Assessment, Focus, Pricing and Settings.
- Explore includes 24 knowledge domains.
- The locale selector includes 14 languages. Translation coverage differs by feature.
- Ask Einstein supports general question-answering and specialist task modes; Einstein Tutor adds structured, adaptive teaching behavior.
- Owner-only conversation transcript backup import/export is available in Settings. It is not a full platform backup.
- Settings data import supports CSV, HTML, JSON and TXT. This import is not an Ask document-attachment workflow.
- The R43–R49 Tutor interaction changes are active in the production Agent source. They improve emotion acknowledgement, answer ownership, unanswered-check discipline and progression from learner-supplied steps.

## Current user-facing boundaries

### Document attachments in Ask Einstein

The root Ask composer is text-only. Its attachment button, file input, extraction dependencies, status row and frontend extraction pipeline were removed in the 7 December production release. The server Agent retains bounded document-context compatibility for future approved use, but the root UI does not expose document attachment. Settings data import and owner-only transcript backup import remain separate features. The preserved `/classic/` workspace remains separate and is not the source of the root Ask implementation.

### Translation

The root interface has a built-in dictionary with 949 fixed UI keys across the 14 supported locales. Selecting a locale updates those fixed strings and document language/direction; dynamic page content, live directory entries, conversation history and learner-authored material are not automatically translated. Ask Einstein's authenticated Agent can handle an explicitly requested translation task inside a conversation, subject to existing AI-service and usage limits. That is not automatic application-wide page translation. No dedicated dynamic page-translation interface, external translation provider, provider key or translation-specific project-wide usage ceiling is currently deployed. The per-user Ask quota does not itself establish a global translation-spend ceiling for all account types. Any future automatic translation must have an approved provider or self-hosted design, enforceable global and per-user limits, bounded payloads, privacy controls and graceful provider-failure handling. No translation provider, new hosting service or billing integration has been activated.

### Learning evidence

R42 learning-record collection is disabled in the production frontend. Do not represent persistent R42 learner evidence, mastery records or consent records as currently enabled production capabilities.

### Browser security headers

The repository's production `.htaccess` contains several response-header rules but does not set a Content-Security-Policy. Netlify configuration is not evidence of active Hostinger response headers. A CSP remains an implementation item and must not be added without testing the application's inline JavaScript/styles and service connections.

## Documentation alignment

- `package.json` remains the package-version authority (`5.0.0`).
- Root HTML release metadata and the release validator must use a matching production marker.
- The Tutor R49 note records a Tutor policy revision, not a separate package-version number.
- `README.md` is the production state summary.
- `DEPLOYMENT-HOSTINGER.md` documents the active Node.js 22 / connected GitHub / automatic deployment setup.
- `SECURITY.md` describes the actual Hostinger and Supabase deployment model and does not claim that Netlify headers are active.

## 7 December production release and remaining translation gate

PR #61 merged the Home, Ask Einstein, Focus/Wellbeing, Settings, sidebar, notification preference, mascot and 14-language fixed-interface updates into `main` at `17988b03259e857320bdf480cf03f0de49bc4fc2`. PR #72 then extracted the unchanged browser application script into a cache-versioned same-origin bundle without changing its content or its blocking end-of-document execution position. PR #72 merged at `2c0992306ea2e6e08825033dd233dd345bce0d07`, and Hostinger completed the production build from that exact commit.

The release and payload optimization did not change account/authentication services, billing, quotas, database schemas, production Edge Functions or production R42 learning-record state. R42 learning-record collection remains disabled in the production frontend.

Full dynamic page/content translation remains the major unimplemented application-wide translation capability. The fixed 14-locale dictionary and user-requested translation tasks in Ask remain available, but automatic dynamic-page translation is not deployed. Implementing it requires an approved provider or a validated self-hosted design, a project-wide hard usage ceiling, per-user/payload limits, a privacy-safe user-initiated data boundary and graceful failure handling. Do not activate a translation provider, add hosting, transmit private portfolio/journal content, change quotas or enable billing until these constraints are explicitly resolved and tested.
