# Production platform status — 7 December 2026

This record describes the production application after the 7 December 2026 master UI release. It excludes the K-ID, PayPal and leaked-password workstreams by design.

## Current baseline

- Application package: `5.0.0`.
- Production application source baseline: `17988b03259e857320bdf480cf03f0de49bc4fc2` (PR #61 master Home, Ask, Focus and Settings upgrade).
- Hostinger build `01a24ce3-fe02-733a-9a57-24db5a082885` completed from `main` at this exact commit; Node.js 22 published the source and restarted the application successfully at `2026-12-06 19:45:50 UTC`.
- GitHub Actions release workflow run `47693387225` completed successfully for this commit.
- Production Supabase project: `fxxjainrhtdezyzbqynn` (`us-west-2`).
- Current production backend Agent: `agent` v64 and `agent-tutor-preview` v52; both active, source-matched and JWT verification enabled at the R49 baseline.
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

The root Ask composer is text-only. Its attachment button, file input, extraction dependencies, status row and frontend extraction pipeline were removed in the 7 December production release. The server Agent retains its bounded document-context compatibility for future approved use, but the root UI does not expose document attachment. Settings data import and owner-only transcript backup import remain separate features. The preserved `/classic/` workspace remains separate and is not the source of the root Ask implementation.

### Translation

The root interface has a built-in dictionary with 949 fixed UI keys across the 14 supported locales. Selecting a locale updates those fixed strings and the document language/direction; it does not automatically translate dynamic page content, live directory entries, conversation history, or learner-authored material. Ask Einstein's existing authenticated Agent supports an explicit translation task inside a conversation, subject to the existing AI service and usage limits. That is not an application-wide page translation feature. No dedicated dynamic page translation interface, external translation provider, provider key or translation-specific global usage ceiling is currently deployed. The existing free-account Ask quota is per user; Pro/admin access can be unlimited, so it is not a hard global translation-spend cap. DeepL API Developer's advertised allowance is a one-time lifetime trial, not a recurring free tier; Google Cloud Translation's introductory credit does not prevent paid overages; and self-hosting LibreTranslate would require a separate Python/Gunicorn or Docker service and full locale-pair verification. No provider key, paid service, billing activation or additional hosting service has been introduced.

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

PR #61 merged the Home, Ask Einstein, Focus/Wellbeing, Settings, sidebar, notification preference, mascot and 14-language fixed-interface updates into `main` at `17988b03259e857320bdf480cf03f0de49bc4fc2`. Hostinger completed the production build from that exact commit and restarted the Node.js 22 application. GitHub Actions release workflow run `47693387225` passed its validation job, including the Tutor, mascot, UI, R42 guard, PostgreSQL/RLS and isolated Supabase integration checks.

The release did not change account/authentication services, billing, quotas, database schemas, production Edge Functions or production R42 learning-record state. The R42 staging preview PR #42 remains open and separate; it was not merged as part of this release. K-ID, PayPal and leaked-password workstreams were not changed.

Full dynamic page/content translation remains the sole major feature requirement from the master directive that is not implemented. The existing 14-locale dictionary covers 949 fixed UI keys, and the current Agent can translate text when a user explicitly requests it in Ask. There is no automatic whole-page translation or dynamic-content translate/restore UI. Activating such a feature safely requires either an explicitly approved existing-provider usage model plus a project-wide hard ceiling and user-initiated privacy boundary, or an approved zero-cost self-hosted design that is proven compatible with the current Hostinger Node.js environment. The current per-user Ask quota does not establish a project-wide ceiling for unlimited accounts. Do not activate a provider, add hosting, transmit private portfolio/journal content, change quotas, or enable billing until these constraints are resolved and tested.
