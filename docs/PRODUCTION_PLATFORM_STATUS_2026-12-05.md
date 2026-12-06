# Production platform status — 5 December 2026

This record describes the 5 December 2026 production audit baseline and records the 7 December 2026 release-candidate scope. It is not evidence that the candidate has deployed to production. It excludes the K-ID, PayPal and leaked-credential workstreams by design.

## Current baseline

- Application package: `5.0.0`.
- Production application source baseline: `a724b1a` (Tutor R43–R49 release).
- Hostinger deployment was completed from `main`; the owner confirmed the live site loaded successfully.
- Production Supabase project: `fxxjainrhtdezyzbqynn` (`us-west-2`).
- Current production backend Agent: `agent` v64 and `agent-tutor-preview` v52; both active, source-matched and JWT verification enabled at the R49 baseline.
- Production R42 learning-record feature flag: `EM_R42_LEARNING_RECORDS_ENABLED = false`.

## Confirmed capabilities

- Ten primary dashboard routes: Home, Explore, Games, Ask, Portfolio, Discover Me, Assessment, Focus, Pricing and Settings.
- Explore includes 24 knowledge domains.
- The locale selector includes 14 languages. Translation coverage differs by feature.
- Ask Einstein supports general question-answering and specialist task modes; Einstein Tutor adds structured, adaptive teaching behavior.
- Owner-only conversation transcript backup import/export is available in Settings. It is not a full platform backup.
- Settings data import supports CSV, HTML, JSON and TXT. This import is not an Ask document-attachment workflow.
- The R43–R49 Tutor interaction changes are active in the production Agent source. They improve emotion acknowledgement, answer ownership, unanswered-check discipline and progression from learner-supplied steps.

## Current user-facing boundaries

### Document attachments in Ask Einstein

The root Ask page supports PDF, DOCX, TXT, Markdown and HTML attachments. Text is extracted in the browser and sent with the learner's prompt; the original file is not uploaded. Limits: 15 MB per file, PDF up to 40 pages, and extracted text capped at 26,000 characters. Scanned/image-only PDFs need OCR, which is not available. The attachment is held temporarily in page memory, is not added to the saved conversation transcript, and is cleared when leaving Ask, switching conversations or removing the file.

Settings data import and owner-only transcript backup import remain separate features. The preserved `/classic/` workspace also has a legacy attachment feature, but is not the source of the root Ask implementation.

### Translation

The Settings translation feature uses the built-in 14-language dictionary for fixed interface strings. It does not automatically translate all dynamic page content, live directory entries or learner-authored material. Ask Einstein can translate text a user explicitly enters into a conversation, using the configured AI service and existing usage limits. Full application-wide dynamic translation remains a separate provider integration requiring explicit cost and privacy approval.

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

## Review before future implementation

Any future Ask attachment or full-document translation implementation should be designed as a separate feature, with file-type and size limits, safe text extraction, clear privacy notices, accessibility checks, and regression tests. Do not imply that a feature exists because a legacy route or a data-import control accepts a similar file type.
