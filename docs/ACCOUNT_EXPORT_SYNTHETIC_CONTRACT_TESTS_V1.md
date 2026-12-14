# Account Export Synthetic Contract and Core v1

**Status:** Isolated reference core exercised only with synthetic fixtures. It is not connected to a production endpoint.
**Updated:** 13 December 2026
**Coverage inventory:** `docs/ACCOUNT_EXPORT_COVERAGE_MATRIX_V1.md`
**Manifest schema:** `schemas/account-export-manifest-v1.schema.json`
**Synthetic fixture:** `governance/account-export-synthetic-fixtures-v1.json`
**Core module:** `supabase/functions/_shared/account-export-core.mjs`

## Purpose

Move beyond a test-local simulation by exercising a reusable, deterministic export-core module against invented records. The fixture is explicitly marked synthetic and uses reserved `.invalid` identities and test-only secret sentinels. No Supabase rows, Auth users, learner content, live provider data or customer records are read.

## Core boundary

The module accepts a verified server-side Auth context, request metadata and source results that have already been fetched by an adapter. It performs no network requests, database reads, filesystem access, device-storage access, HTTP handling, archive download or writes.

The module is deliberately **not imported by any Edge Function** and is not registered as a route. The `verified` Auth flag represents a precondition the future server handler must establish using verified Auth—not a client-supplied claim. A future handler must query every source with owner-scoped predicates derived from that verified principal, supply explicit source-read states, and fail closed for unavailable or partial reads.

The core does not create a ZIP or sign a receipt. SHA-256 values detect accidental or post-generation payload changes; they are not digital signatures and do not independently prove the identity or completeness of the source reads.

## Enforced behavior

1. **Identity authority:** the account scope is derived only from the verified Auth subject. Export request metadata accepts only a request ID and timestamp; any client-supplied account subject or user selector is rejected.
2. **Owner isolation:** profiles, workspace, Ask usage, entitlements, subscription metadata, institutional requests, provider submissions and contribution submissions/items/audit are filtered by the source's owner field.
3. **Secret exclusion:** password hashes, tokens, MFA/WebAuthn material, provider/API/service credentials, authorization and cookie fields are stripped recursively before serialization.
4. **Third-party redaction:** reviewer, other-user and third-party identity fields are stripped from nested owner records. Tenant relationship records remain excluded because they were staging-only in the observed baseline.
5. **Device reconciliation:** current parent-managed device state and cloud state are preserved side by side without silently choosing a winner. Missing or wrong-owner device state produces an incomplete receipt.
6. **Sync-size gate:** a workspace larger than the documented 430,000 JavaScript string-length limit cannot receive a complete receipt.
7. **Partial-read behavior:** unavailable or failed required source adapters cannot be counted as complete. Contribution exports require all three owner-scoped collections—submissions, items and audit—to be marked loaded.
8. **Manifest coverage:** all 21 coverage-matrix source categories receive an explicit status. The manifest records its declared completeness scope, source counts, exclusions, disclosures and SHA-256 checksums.
9. **Environment boundaries:** staging-only tenant, learning-record and age-assurance sources are not represented as production personal data. Shared, unattributable and global ledgers are excluded. External processor, runtime-log and backup coverage remains explicitly unverified.

## Manifest semantics

A `complete` status means the injected source reads are complete only within `application_controlled_account_data`: every required owner-scoped source adapter was loaded, exactly one authenticated principal and cloud workspace row were present, applicable parent-managed device state was contributed, and the workspace was within the client sync limit.

A `complete` status does **not** assert that external AI providers, operational log sinks, backups or provider-held copies have been inventoried, exported or deleted. Those exclusions remain visible and must not be hidden behind the in-scope completion label.

## Validation

Run:

```sh
node scripts/test-account-export-contract-synthetic.mjs
deno check --no-config supabase/functions/_shared/account-export-core.mjs
```

The release workflow runs the Node synthetic contract and Deno type-check alongside the existing coverage-matrix test. The test is deterministic and offline; it requires no credentials, network calls, database, migrations or secrets.

## Explicit non-actions

- No export endpoint, UI, archive download, live source adapter or production application integration.
- No Supabase or Auth queries, row reads, migrations or writes.
- No production/staging configuration, feature flag, secrets, billing, storage or account changes.
- No deployment and no account deletion.
- No owner-approved retention, external-provider, logging, backup or lifecycle policy is implied.

This is an isolated pre-integration engineering core only. Its synthetic `complete` result is not evidence that a real user archive currently exists or that live account-export coverage is complete.
