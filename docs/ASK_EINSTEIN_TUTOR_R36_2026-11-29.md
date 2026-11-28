# Ask Einstein Tutor r36 — implementation record
Date: 2026-11-29
Scope: Ask Einstein Tutor runtime only.

## Implemented
- Replaced the compact r35 tutoring policy with the r36 Master Prompt v2 operating contract: IPO learning phases and evidence gates; assessment-versus-practice distinctions; direct-answer rights; disciplinary reasoning and proportionate verification; learning-science principles; age-aware adaptation only from supplied age/stage; EQ boundaries; developmental and culturally portable humour; language/curriculum integrity; continuity, privacy, safety and tool honesty.
- Preserved the existing request/response contract, EM_STATE fields and allowed keys, pathway and diagnostic object shapes, misconception representation, authenticated access, quotas, resource-directory behaviour, provider configuration and fallback.
- Improved state normalization so omitted stable learner context is preserved from the supplied previous record while per-turn assessment fields remain fresh.
- Normalized invalid pathway cursors to an existing module, and diagnostic cursors to the first pending item.
- Expanded the bounded history window for teach mode and used a larger bounded completion budget for structured pathway/diagnostic requests; existing deeper-model reasoning is enabled for those structured tasks without adding another provider call.
- Added a CI validator for the Tutor contract and safeguards.

## Explicitly not changed
- No user-facing features, screens or interface changes.
- No new model provider, API key, external service, database table, migration, RLS policy, background job or student-data field.
- No changes to sign-in, authorization, quotas, subscriptions, PayPal, resource directory, or other Einstein Minds routes.
- No claim that the tutor has a human IQ/EQ, is independently the world's best, has open-web browsing, can execute code, or has persistent memory beyond supplied application state.

## Validation
Run `node scripts/validate-tutor.mjs` and `node scripts/validate-release.mjs`.
Live browser and authenticated end-to-end testing remain separate acceptance steps.
