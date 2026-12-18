# R42 staging Agent/Tutor deployed-source snapshot

- **Captured:** 15 December 2026 (read-only Supabase function-source retrieval)
- **Project:** `ndbqwonnbxhrcgzhnulb` (isolated R42 staging)
- **Functions:** `agent` v38 and `agent-tutor-preview` v33
- **Status:** both ACTIVE
- **Supabase gateway JWT verification:** enabled for both
- **Deployed bundle SHA-256:** `12f02935db5c30c382e93f7ad4bace710475445cf810670defd58e66fee85b50` for both functions
- **Deployment metadata:** Agent created 2026-12-01T11:08:46.868Z; Agent updated 2026-12-15T09:48:00.482Z
- **File parity:** all six deployed files were compared between both functions and matched byte-for-byte.
- **Secrets scan:** no Groq-style API key, OpenAI-style API key or JWT-shaped hard-coded value was detected by the limited source scan. This is not a complete secret scanner.

## File mapping

Supabase bundle file `source/index.ts` is stored as `index.ts` below. The `_shared` files are preserved at the same relative paths.

| Deployed bundle file | Snapshot path | Characters |
|---|---|---:|
| `source/index.ts` | `supabase/releases/r42-staging-2026-12-15/agent/index.ts` | 343199 |
| `_shared/tutor-interaction.mjs` | `supabase/releases/r42-staging-2026-12-15/agent/_shared/tutor-interaction.mjs` | 14094 |
| `_shared/tutor-quality-guard.mjs` | `supabase/releases/r42-staging-2026-12-15/agent/_shared/tutor-quality-guard.mjs` | 5976 |
| `_shared/admin-auth.mjs` | `supabase/releases/r42-staging-2026-12-15/agent/_shared/admin-auth.mjs` | 839 |
| `_shared/ai-provider-url.mjs` | `supabase/releases/r42-staging-2026-12-15/agent/_shared/ai-provider-url.mjs` | 3671 |
| `_shared/learning-evidence.js` | `supabase/releases/r42-staging-2026-12-15/agent/_shared/learning-evidence.js` | 23868 |

This is an immutable provenance snapshot of the source returned by the staging deployment inventory. It is not a reconstruction of the original Git commit or proof that the source was built from any currently tracked branch. The staging Agent/Tutor entrypoint is not byte-identical to the current production `main` entrypoint.

## Known difference requiring review

The deployed `_shared/learning-evidence.js` selects learning-event projection columns without `consent_event_id`; the current tracked helper adds that column. Both versions construct server-verified evidence events with consent IDs, and the deployed Agent binds active assessment sessions to the current consent event. The effect of the missing projection field on historical evidence aggregation remains unverified.

Track the source and behavior review in [issue #139](https://github.com/HamUniversal/Einsteinminds/issues/139). Do not deploy this snapshot. Do not overwrite the current tracked production source with these older staging files.


## R42 staging learning-record v18 provenance snapshot

- **Function:** `learning-record` v18, ACTIVE, gateway JWT verification enabled.
- **Bundle SHA-256:** `6ada42a24bb65540f9d33cc2912c6ccc086cdd34751fd4f94d80af3da7323c03`.
- **Deployed source entrypoint characters:** 14032.
- **Shared helper:** deployed `_shared/learning-evidence.js` is byte-identical to the architecture branch helper (23936 characters), including the `consent_event_id` projection column.
- **Entrypoint diff:** the only line difference from the tracked architecture source is that the deployed `Access-Control-Allow-Headers` omits `idempotency-key`, while the tracked source includes it. The deployed handler supports `delete_record` and requires a UUID `Idempotency-Key`, so a cross-origin browser deletion request will fail CORS preflight until the deployed allowlist is corrected.
- **Client-call evidence:** no active frontend call site was located in the repository search; do not infer that learners currently invoke the route.
- **Follow-up:** [issue #141](https://github.com/HamUniversal/Einsteinminds/issues/141). No deletion request was invoked and no learner record was altered.

The exact deployed entrypoint is preserved at `supabase/releases/r42-staging-2026-12-15/learning-record/index.ts`. This is a deployment-source snapshot, not a deployment command or approval.
