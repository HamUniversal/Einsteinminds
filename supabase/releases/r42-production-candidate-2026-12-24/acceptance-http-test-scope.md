# R42 GEA hosted acceptance HTTP test

**Target:** isolated `Einsteinminds-R42-Acceptance` Supabase project (`vtxgzbpywzfsxuqrbcfn`). This test must never target production.

**Credential:** GitHub Actions repository secret `SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY`. The test accepts either the legacy `service_role` JWT or the modern Supabase `sb_secret_...` API key. Modern secret keys are sent only in the `apikey` header and are never printed.

**Covered checks:** verify the admin credential against the pinned acceptance project before any writes; require all four GEA Edge Functions to reject missing JWTs; create two temporary unprivileged Auth users; verify unregistered tenant provisioning is denied, unknown tenants fail closed, caller-supplied subject IDs are rejected, ineligible identities cannot grant consent, evidence disclosure remains held without current consent and eligibility, and unassigned/cross-identity learner evidence is inaccessible; delete the temporary Auth users and independently verify their absence.

**Explicit scope limit:** this is deny-by-default HTTP smoke coverage. It does not prove successful institution onboarding, dual-control provisioning, consent activation, learner evidence ingestion, positive assigned-learner disclosure, learner export, complete account deletion, provider deletion receipts, or full platform backup/restore. It does not seed tenant, consent, or learner-evidence rows and does not enable collection flags.

**Release boundary:** a passing test is necessary but not sufficient for production promotion. PR #181 remains a draft candidate until independent review and the remaining export, deletion, recovery, and production security gates are closed.
