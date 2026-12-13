# Account Export Synthetic Contract Tests v1

**Status:** Source-only synthetic contract harness. Not a production export implementation.
**Date:** 13 December 2026
**Parent evidence:** `docs/ACCOUNT_EXPORT_COVERAGE_MATRIX_V1.md`
**Manifest schema:** `schemas/account-export-manifest-v1.schema.json`
**Synthetic fixture:** `governance/account-export-synthetic-fixtures-v1.json`

## Purpose

Exercise the account-export design against invented records before any authenticated export endpoint is implemented. The fixture is explicitly marked synthetic and uses reserved `.invalid` identities and test-only secret sentinels. The test reads no Supabase rows, Auth users, learner content or live provider data.

The test harness lives only under `scripts/`. It is a reference simulation for contract assertions, not a reusable production service, API handler, database query or deployed Edge Function.

## Required behavior demonstrated

1. **Identity authority:** the account scope comes from the verified synthetic Auth subject. A conflicting user-supplied account selector is rejected; it never changes the owner filter.
2. **Owner isolation:** profile, workspace, Ask usage, entitlement, subscription metadata, institutional requests, provider submissions, contribution submissions and contribution audit are filtered to the authenticated synthetic owner. A second synthetic user is present specifically to detect leakage.
3. **Third-party minimization:** the relationship projection retains only relationship and decision metadata. The learner's identity/contact fields and reviewer name are not serialized.
4. **Device reconciliation:** the current parent-managed device snapshot and cloud snapshot are preserved side by side. The simulation does not silently choose a winner. Missing or wrong-owner device state yields an incomplete receipt.
5. **Sync-size gate:** a workspace larger than the documented 430,000 JavaScript string-length limit cannot receive a complete receipt.
6. **Complete submission payloads:** the owner's provider biography, languages, subjects and learning stages are present; the contribution's original submitted `records` and owner-scoped audit are present.
7. **Secret exclusion:** password hashes, tokens, MFA material, provider/API credentials and service credentials are removed by key before serialization. Synthetic sentinel values assert that no such value leaks.
8. **Manifest and integrity:** all 21 matrix source categories receive an explicit status. The manifest records the verified identity source, declared completeness scope, category counts, exclusions/disclosures and SHA-256 checksums. Mutating a payload after manifest generation invalidates verification.
9. **Environment boundaries:** staging-only tenant, learning-record and age-assurance sources are not represented as production payload data. Shared, unattributable and global ledgers are disclosed as excluded.

## Manifest semantics

A `complete` status means the synthetic archive is complete only within the declared `application_controlled_account_data` scope: every required owner-scoped source is represented, applicable parent-managed device data is contributed, and the workspace is within the client sync limit.

The manifest separately lists staging-only, credential, shared/non-personal and externally unverified exclusions. A complete status does **not** assert that external AI providers, operational log sinks, backups or provider-held copies have been inventoried or deleted. Those disclosures remain visible and must not be hidden behind the in-scope completion label.

## Validation

Run:

```sh
node scripts/test-account-export-contract-synthetic.mjs
```

The release workflow runs this alongside the existing account-export coverage matrix test. The test is deterministic and offline; it requires no credentials, network calls, database, migrations or secrets.

## Explicit non-actions

- No export endpoint, UI, archive download or production application code.
- No Supabase or Auth queries, row reads, migrations or writes.
- No production/staging configuration, feature flag, secrets, billing, storage or account changes.
- No deployment and no account deletion.
- No owner-approved retention, external-provider or lifecycle policy is implied.

This harness is a pre-implementation safety gate only. Its synthetic “complete” result is not evidence that a real user archive currently exists or that the live platform is export-complete.
