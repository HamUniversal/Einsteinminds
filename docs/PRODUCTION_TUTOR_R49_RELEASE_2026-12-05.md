# Production Tutor R49 release — 5 December 2026

## Scope
Promote the R43–R49 Ask Einstein interaction refinements, already implemented and live-tested on staging, to the production `agent` and `agent-tutor-preview` functions. Both production functions must use byte-identical source and retain JWT verification.

Included:
- R43: truthful, non-manipulative interaction, active listening and adaptive tone.
- R46: deterministic acknowledgement of explicitly stated learner emotion before Tutor guidance, without an extra model call or persistent emotion profile.
- R47: answer ownership and non-redundant checks.
- R48: strict unanswered-check gate; Einstein does not reveal the answer to a question it is asking.
- R49: verify learner-supplied steps and progress to the next unresolved step rather than repeating completed questions.

## Release safeguards
- One minimal production Home asset correction is included: the initial Einstein mascot now uses the committed root-relative `einstein.webp` file instead of the missing `einstein.png`. No other frontend, CSS, routing, authentication or feature changes are included.
- No production database migration or schema change is included.
- R42 learner-record collection remains disabled in the production frontend. No learner-record, consent, eligibility or k-ID Edge Functions are deployed by this release.
- No k-ID credentials, payment configuration, billing rules, quotas, provider settings or user records are modified.
- No staging Supabase URL, publishable key or preview-only Netlify CORS origin is included.
- Production `index.html` retains its production Supabase backend configuration and keeps `EM_R42_LEARNING_RECORDS_ENABLED = false`.
- Existing production source for `agent` v63 and `agent-tutor-preview` v51 is archived below before replacement:
  - `supabase/releases/production-backup-2026-12-05/agent/index.ts`
  - `supabase/releases/production-backup-2026-12-05/agent-tutor-preview/index.ts`
- Archived production source SHA-256 fingerprint: `5a5baeaca3da22ddaaafe1ec1469cd29b9834d0609ac71473925ad3b864f43a2`.

## Acceptance evidence
- R43–R49 staging Tutor implementation was deployed and live-tested on 4–5 December 2026.
- Learner-supplied `2/6` and `1/6` advanced to `2 + 1` without repeating the denominator question or revealing the sum.
- Correct answer `3` advanced to simplification without revealing the simplified result.
- Correct simplified `1/2` advanced to a transfer task; `2/8` was correctly confirmed as `1/4`.
- `1/4 + 1/4` correctly prompted for the unsimplified `2/4`, then asked the learner to simplify without revealing `1/2`.
- Automated Tutor regression validator and helper tests are included in this pull request.
- Production deployment is not performed by GitHub Actions. Hostinger frontend deployment is separate.

## Deployment verification
After merge, deploy both identical function source files plus the shared helpers `admin-auth.mjs`, `learning-evidence.js`, and `tutor-interaction.mjs`. Keep `verify_jwt=true` for both functions and verify that their source fingerprints match after deployment.