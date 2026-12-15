# Remaining production Edge Function source baseline — 15 December 2026

## Scope

This source-only baseline captures four active production Supabase Edge Functions that were deployed but not yet represented in the repository's `main` branch. Each source file was retrieved directly from the active Einsteinminds production project.

## Captured deployments

| Function | Active version | Gateway verify_jwt | Supabase source SHA-256 | Repository path |
|---|---:|---:|---|---|
| `resource-outbound` | 34 | false | `3e490d71a70e13f013658e64eca591fcec2979091c8a623d2c2a4996f57b418e` | `supabase/functions/resource-outbound/index.ts` |
| `admin-diagnostics` | 18 | true | `f207e9b2b21154df17aa66adf63d2830bfdacfe80c9ea2bc705371ac8dbe6e1a` | `supabase/functions/admin-diagnostics/index.ts` |
| `paypal-subscriptions` | 30 | true | `eb87b3ba8d741571f477351ca266420f40873fdcf2dc181820c96bff968deac6` | `supabase/functions/paypal-subscriptions/index.ts` |
| `paypal-webhook` | 27 | false | `52baa00bcb6c03fc1f47f14ed9274803bda6a70b269f7141dfdde539479ddafc` | `supabase/functions/paypal-webhook/index.ts` |

The Supabase deployment hash is retained as deployment provenance for each snapshot. The repository files are the captured `index.ts` deployment sources; they are not rewritten or behavior-adjusted in this PR.

## Authentication boundary

The gateway `verify_jwt` setting is recorded as deployment metadata, not treated as a substitute for handler-level authentication or provider signature verification. In particular, webhook endpoints may intentionally use `verify_jwt=false` because they authenticate provider event signatures in the handler. Any future change to these controls requires a separate security review.

## Related production functions already tracked elsewhere

- `platform-api` is now tracked on `main` (PR #130).
- `resource-search` and `provider-introduction` are included in the separately validated source-baseline stack (PR #115 and its dependencies); this PR avoids duplicating those source files.
- Agent and Tutor functions are tracked under `supabase/functions/agent` and `supabase/functions/agent-tutor-preview`.

## Release boundary

- No Edge Function is deployed or replaced by this PR.
- No database schema, data, RLS policy, environment variable or secret is changed.
- No frontend or Hostinger deployment artifact is modified.
- CI adds Deno type-checks for all four tracked production sources.

This PR only closes the source-of-truth and repeatable-validation gap.
