# Hosted learner-record acceptance scope

**Acceptance target:** isolated Einsteinminds-R42-Acceptance (`vtxgzbpywzfsxuqrbcfn`). This evidence does not authorize production deployment.

The hosted acceptance environment has five active JWT-verified Edge Functions: `tenant-authority`, `learning-record-consent`, `learning-record`, `tenant-learning-evidence`, and `learning-evidence-disclosure`.

The hosted HTTP test requires a pinned HTTPS project URL, verifies the admin credential before test writes, and creates only two temporary unprivileged synthetic Auth identities. It checks missing-JWT rejection for all five functions, unknown-tenant deny-by-default, forged-subject rejection, ineligible consent and evidence denial, learner-record summary/review/export denial for ineligible accounts, and that learning-record deletion requires explicit confirmation. The test deletes both temporary identities and verifies they are absent.

The positive institutional provisioning, independent dual-control verification, scoped grant/revocation, evidence ingestion, consent, disclosure and withdrawal journeys are covered by the exact-head isolated local Supabase integration suite. They are not yet exercised end-to-end on the hosted acceptance project.

This does not implement complete account-wide export, whole-account closure, processor/log/backup deletion evidence, or full-platform restore. The staging-only account export preview remains `deployable: false`; the account-closure worker is pinned to the previous staging project and is not deployed to acceptance. No production flags are enabled.
