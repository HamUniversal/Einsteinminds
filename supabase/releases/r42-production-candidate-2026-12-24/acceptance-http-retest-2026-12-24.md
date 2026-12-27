# GEA acceptance HTTP retest record — 2026-12-24

## Credential verification
The GitHub Actions secret `SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY` is present. The hosted test was updated to accept either a legacy `service_role` JWT or a modern `sb_secret_...` API key. For the modern key, the test sends it only in the `apikey` header. The acceptance-project Auth Admin preflight returned the expected 404 for a fixed nonexistent UUID, confirming that the credential is recognized by the isolated acceptance project before test writes.

## Failures found and corrections
1. The first authenticated attempt confirmed the credential was valid and all four GEA functions rejected requests without a JWT (HTTP 401). Temporary Auth user creation then failed because its generated password exceeded Supabase's 72-character limit. The script now generates a 67-character random password.
2. A comment-only browser commit malformed list indentation in the workflow YAML. The six `pull_request.paths` entries and five `steps` entries have since been restored to their correct indentation and re-fetched for structural verification.

## Retest status
The corrected hosted acceptance HTTP test still needs a fresh successful Actions run. This note is evidence of the fixes, not a claim that the full authenticated test passed.

## Safety boundary
The test remains pinned to acceptance project `vtxgzbpywzfsxuqrbcfn`. It creates only temporary unprivileged Auth identities and attempts to delete and independently verify their absence. No production schema, flags, functions, or data are changed.
