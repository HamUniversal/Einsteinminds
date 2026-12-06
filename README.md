# Einstein Minds — production source and operations record

**Last reconciled:** 7 December 2026  
**Production:** https://einsteinminds.com/  
**www:** https://www.einsteinminds.com/  
**Repository:** https://github.com/HamUniversal/Einsteinminds  
**Production branch:** `main`

This repository is the source of truth for the production Einstein Minds application. The production app is the current single-page dashboard at the repository root (`index.html)); the older workspace remains separately preserved at `/classic/`.

## Current production baseline

- Application package version: `5.0.0` (`package.json`).
- Latest verified production application release before this candidate: master UI upgrade, merge commit `0bc33cc373fd7c5a42fbf46751ef46b21b44c882` (7 December 2026).
- Hostinger's last verified production deployment was completed from `main` at `0bc33cc373fd7c5a42fbf46751ef46b21b44c882`; the build completed and the application restarted successfully on 7 December 2026.
- Hostinger Git auto-deployment is enabled. A reviewed merge to `main` is therefore a production deployment event.
- Hostinger website runtime: Node.js 22, website type `other`; the repository root contains the application entry document, and no custom Node.js entry file or build command is configured.
- Production Supabase project: `fxxjainrhtdezyzbqynn` (`Einsteinminds`, region `us-west-2`).

The current application release marker in the root HTML is aligned to package version `5.0.0`. Tutor policy revisions such as R49 are recorded separately from the app package version.

## Production application map

The Home screen presents the title, Einstein and Mira companions, and the Ask composer as a centered vertical layout. The mascot loader prefers the original transparent green Einstein and orange Mira PNGs, with the same-origin WebP images retained as a fallback until those PNGs are uploaded to Hostinger. The mascots rotate through the existing 14-language greeting sequence. The centered “Recommended for you” tool cards remain below the composer. Home no longer displays the offline-snapshot banner, live-sync status label or former statistics strip; connection diagnostics remain available on Explore.

The dashboard's ten primary routes are:

1. Home
2. Explore
3. Ask
4. Games
5. Portfolio
6. Discover Me
7. Assessment
8. Focus
9. Pricing
10. Settings

Explore contains 24 knowledge domains. The interface has 14 locale options; the availability and depth of translation depend on the feature. The interface includes a built-in 14-language dictionary covering 949 fixed UI keys. Translation depth still varies by content type; full dynamic page translation is not enabled. Ask Einstein's existing translation task can translate text entered into a conversation, subject to the configured AI service and usage limits.

Ask Einstein supports general questions, explanation, research, writing, creation, analysis, coding, mathematics, teaching, translation, debate and summarization. Einstein Tutor applies the active tutoring rules and uses the authenticated production Agent function.

The root Ask composer is text-only. Its attachment button, input, extraction libraries and frontend attachment pipeline have been removed. The server Agent retains bounded document-context compatibility for future approved use; the current root Ask UI does not expose it.

Portfolio includes goals, journal and progress-oriented views, with some functionality dependent on account or plan state. Focus and Wellbeing share a responsive two-column workspace on desktop. Settings includes account, appearance, notifications, language, data, Review Queue for administrators, About immediately after the queue, and owner-only administration/backup controls.

## Production backend snapshot

The following production Edge Functions were confirmed active in the 5 December 2026 audit:

| Function | Version | JWT verification |
|---|---:|---|
| `agent` | 64 | enabled |
| `agent-tutor-preview` | 52 | enabled |
| `agent-rollback-v45` | 8 | enabled |
| `platform-api` | 15 | disabled at gateway; handler authorization must be evaluated for each action |
| `provider-introduction` | 24 | enabled |
| `resource-outbound` | 25 | disabled at gateway; handler authorization must be evaluated for each action |
| `resource-search` | 34 | disabled at gateway; handler authorization must be evaluated for each action |
| `admin-diagnostics` | 9 | enabled |

The production `agent` and `agent-tutor-preview` functions use byte-identical source at the R49 release baseline. Both are active and have JWT verification enabled. The R49 release archive preserves the previous production Agent sources.

## Tutor R43–R49 release

The current Tutor runtime includes:

- R43: truthful, non-manipulative human interaction, active listening and adaptive tone.
- R46: deterministic acknowledgement when a learner explicitly states an emotion, without an additional model call or persistent emotion profile.
- R47: recognition of answers and work already supplied by the learner.
- R48: no revealing the answer to an unanswered check in the same response.
- R49: verify learner-supplied work and continue from the next unresolved step instead of repeating completed questions.

The fraction-practice sequence was live-tested before promotion. The tutor recognized supplied equivalent fractions, moved to the next unresolved operation, waited for the learner's answer and did not reveal the result of its own unanswered check.

Release notes: [`docs/PRODUCTION_TUTOR_R49_RELEASE_2026-12-05.md`](docs/PRODUCTION_TUTOR_R49_RELEASE_2026-12-05.md).

## Validation and production safeguards

- GitHub Actions run `47379445473` (#257) completed successfully on 5 December 2026; all 31 validation steps passed.
- Validation covers release-file presence, root/classic JavaScript syntax, Tutor policy checks, mascot assets, R42 client-side disabled-state guards, isolated PostgreSQL/RLS fixtures and local Supabase Auth/JWT/Edge Function integration.
- The production frontend keeps `EM_R42_LEARNING_RECORDS_ENABLED = false`. Do not represent durable R42 learner evidence or consent records as enabled in production.
- No production database schema change was part of the R43–R49 application release.
- Staging PR #42 remains a separate draft R42 preview. Do not merge it as a production bundle or use it as the source of the live homepage.

## Known production boundaries

- The root Ask page does not expose a document-attachment control. Do not describe Settings data import, server-side document-context compatibility or owner-only conversation backup import as current Ask upload functionality.
- The built-in dictionary translates 949 fixed interface keys into all 14 supported locales; it does not automatically translate every live directory item, user-authored text or all dynamic page content. Full application-wide dynamic translation requires a separate provider, cost cap and privacy approval.
- R42 learning-record collection remains explicitly disabled in the production frontend.
- A Content-Security-Policy is not defined in the repository's active `.htaccess`. The Hostinger deployment must not be described as enforcing a CSP based solely on the repository's Netlify configuration.

These boundaries should be revisited only with an independently tested implementation and a matching documentation update.

## Hostinger deployment

See [`DEPLOYMENT-HOSTINGER.md`](DEPLOYMENT-HOSTINGER.md) for the active Node.js 22 / Git auto-deployment configuration, safe release procedure and rollback steps.

## Security

See [`SECURITY.md`](SECURITY.md). Never commit service-role keys, provider secrets, webhook secrets, private credentials or real user data. Browser code may use only the intended public Supabase key. Server-side credentials belong in managed server environment variables.
