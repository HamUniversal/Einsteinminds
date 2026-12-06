# Production platform status — 5 December 2026

This record describes the 5 December 2026 production audit baseline and records the 7 December 2026 release-candidate scope. It is not evidence that the candidate has deployed to production. It excludes the K-ID, PayPal and leaked-credential workstreams by design.

## Current baseline

- Application package: `5.0.0`.
- Production application source baseline: `0bc33cc373fd7c5a42fbf46751ef46b21b44c882` (master UI upgrade, 7 December 2026).
- Hostinger build completed and the application restarted successfully from `main` at this commit. This is the current production baseline for the separate 7 December release candidate.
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

The root Ask composer is text-only. Its attachment button, file input, extraction dependencies, status row and frontend extraction pipeline have been removed from the current production release candidate. The server Agent retains its bounded document-context compatibility for future approved use, but the root UI does not expose document attachment. Settings data import and owner-only transcript backup import remain separate features. The preserved `/classic/` workspace remains separate and is not the source of the root Ask implementation.

### Translation

The root interface has a built-in dictionary with 949 fixed UI keys across the 14 supported locales. Dynamic page content, live directory entries and learner-authored material are not automatically translated. Ask Einstein can handle an explicitly requested translation in a conversation using the existing server-managed AI service and normal Ask usage limits. Full application-wide dynamic translation is not enabled in this release candidate. Current provider research found one potentially useful zero-cost trial: DeepL API Developer advertises a total lifetime allowance of 1,000,000 translated characters; the allowance does not reset, and further use requires upgrading to its paid Growth plan. A new API account and API key are required, and none has been activated for Einstein Minds. Google Cloud Translation's first 500,000 characters/month are applied as a $10 credit, with paid usage beyond the allowance; this is not a no-billing guarantee. Self-hosting LibreTranslate would require a separate Python/Gunicorn or Docker service and its currently published catalogue must be tested against every required language pair. No provider key, paid service, account integration or billing activation has been added.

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

## 7 December release-candidate implementation note

This release candidate updates Home, Ask Einstein, Focus/Wellbeing, Settings, the primary sidebar order, notification preferences, mascot controls, 14-language labels and release validation. It does not change account/authentication services, billing, quotas, database schemas, Edge Functions or production R42 state.

The candidate branch has not been merged or deployed. Its PR and CI result must be recorded separately from the deployed production baseline above.

The DeepL API Developer free trial may be evaluated as the first low-cost path after the project owner creates/authorizes the provider account and supplies the key through Supabase-managed secrets. Before enabling it, implement a durable server-side lifetime character counter capped at 1,000,000 characters (with a safe concurrency strategy), per-user limits, payload limits, privacy disclosures and graceful provider-failure handling. Do not request the key in browser code or commit it to Git.

Full dynamic translation remains blocked on an approved provider and enforceable usage/cost boundary. Do not activate Google Cloud billing, subscribe to a paid DeepL plan or add an external hosted translation service without explicit approval. A self-hosted service must first be proven compatible with the actual Hostinger Node.js web-app runtime and memory budget, then verified against all 14 locale pairs and the application's privacy requirements.
