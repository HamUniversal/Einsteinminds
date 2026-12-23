# R42 Institutional Tenancy Staging Provisioning v1

**Status:** Applied to isolated staging only; no production deployment or institutional pilot is authorized.  
**Version:** 1.0.0  
**Date:** 13 December 2026  
**Builds on:** Universal Learning Kernel Contract v1, Institutional Tenancy and Learner Relationships v1, and R42 self-consent evidence.

## 1. Purpose and boundary

This increment adds private database foundations for institutional authority while preserving the existing individual learner product. It is a modular addition to the existing Supabase/PostgreSQL architecture, not a new app, tenant-facing route, SSO integration, roster sync, or school rollout.

The migration was applied to the isolated Einsteinminds-R42-Staging project as migration `20261213034410_r42_institutional_tenancy_v1` after the latest branch CI passed. It must not be copied to or applied against the production project. Verification confirmed all six tables have RLS enabled and zero rows: **no real or synthetic tenants, memberships, learner relationships, or institutional data shares were provisioned**.

## 2. Private tables

| Table | Purpose | Data boundary |
|---|---|---|
| `private.learning_principal_refs` | Maps an Auth principal to a random opaque platform principal reference | Raw Auth UUID remains server-internal |
| `private.tenant_registry` | Verified organisation identity, jurisdiction, policy version and lifecycle | No roster or learner content |
| `private.tenant_hierarchy_links` | Explicit organisation parent/child structure | Structure only; never inherited access |
| `private.tenant_role_grants` | Verified, expiring role, explicit resource scope and role-compatible capabilities | Server-issued; exact tenant and resource scope |
| `private.learner_relationships` | Separately verified guardian / legal representative / support relationship | No capability list and no consent flag |
| `private.tenant_authority_events` | Minimal authority decision metadata | Append-only; no prompts, answers, email or raw Auth UUID; no event writer is connected yet |

All six tables have row-level security enabled. Direct `anon` and `authenticated` table privileges are revoked. Access is granted only to the server's service role; audit events are insert/select only and protected by an append-only database trigger. The new tables live in the existing non-API `private` schema; this increment does not change schema-wide privileges or any existing table grants. The event journal is a storage primitive only: no tenant-provisioning API or transactional authority-event writer has been connected, so it is not yet complete audit coverage.

## 3. Enforcement invariants

- A tenant can become active only after verification evidence, verifier, method and timestamp are present.
- A role grant must identify an opaque principal, one tenant, an explicit scope, a role-compatible capability allowlist, issuer, verification evidence, idempotency key and mandatory expiry.
- Descendant scope is fixed false. Tenant hierarchy links are serialized and cycle-checked in the database.
- An active grant requires an active principal, active verified tenant, completed verification and a current validity window.
- Guardian/legal/support relationships are separate from membership, role grants and purpose decisions. A verified relationship is not consent and grants no learner-record permission.
- Principal references are pseudonymous. Raw Auth UUIDs are not used as portable learner or institutional identifiers.
- Tenant suspension, grant revocation/expiry and relationship expiry must be checked by every future server authorization path. The table foundation alone does not authorize a request.
- Missing, conflicting, stale or unverifiable state must fail closed.

## 4. Deliberate non-features

This source increment does not add tenant routes, UI, Edge Functions, SSO, OneRoster, LTI, CASE, Caliper, grade passback, cross-tenant sharing, guardian/child record access, exports, credentials, or production permissions. It does not change Ask Einstein, Tutor routing, billing, K-ID, PayPal, resource discovery, or existing learner behavior.

The guardian/child flow remains disabled. R42 remains self-consent-only. The production R42 feature flag remains off.

## 5. Validation and rollout gates

The release workflow runs the DDL and synthetic fixtures against a disposable PostgreSQL 17 database and a local Supabase stack. Tests cover tenant verification, role/capability mismatch, expiry, hierarchy cycles, no inherited child access, verified relationship separation, RLS, direct client denial, service-role least privilege and append-only audit protection.

The exact migration was applied only after branch CI passed. Staging verification confirmed the six tables exist, all six have RLS enabled, `anon` and `authenticated` have no direct table privileges, the service role has only the intended table privileges, the audit journal has no update/delete privilege, and all six tables contain zero rows.

Any later production proposal requires separate privacy, security, jurisdiction, learner-rights, retention, integration, accessibility and operational review; negative multi-tenant isolation tests; an explicit production change decision; and an approved rollback plan. Passing this CI suite or creating staging tables is not production approval.
