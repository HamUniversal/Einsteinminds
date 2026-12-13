# Institutional Tenancy, Learner Relationships and Authority Model v1

**Status:** Source-only architecture contract; not a deployed tenant or authorization service.  
**Version:** 1.0.0  
**Date:** 13 December 2026  
**Builds on:** Universal Learning Kernel Contract v1 and the R42 self-consent proposal.

## 1. Decision

Einstein Minds will use **explicit tenant boundaries plus independently verified relationships and time-bounded role grants**. A login authenticates an account. It does not prove that the account belongs to a school, that a person is a teacher, that a guardian has authority for a learner, or that an institution may read a learning record.

The design remains a modular monolith on the existing application and PostgreSQL/Supabase foundation. It adds a policy and data-contract boundary first; it does not add tables, Edge Functions, routes, integrations or production permissions in this milestone.

## 2. Four separate objects

| Object | What it establishes | What it does not establish |
|---|---|---|
| **Tenant** | A verified organisation and its own policy boundary | That any particular user belongs to it |
| **Membership / role grant** | A named principal's verified, scoped, expiring role in one tenant | Access outside the listed scope or after expiry |
| **Learner relationship** | A separately verified relationship to a learner (for example guardian or legal representative) | Consent, data access, tenant membership or authority for every purpose |
| **Purpose decision** | A current, explicit, purpose-specific authorization/consent decision | A universal right to reuse data for another purpose |

These objects must have separate identifiers, lifecycle states and audit histories. Combining them into a single role or boolean creates privilege escalation and makes withdrawal difficult to prove.

## 3. Tenant registry

The source contract is `schemas/tenant-registry-entry-v1.schema.json`.

Supported tenant types in v1 are school, district, higher education, training provider, employer and workforce agency. A tenant must have a stable opaque internal reference, a verified organisation identity, a jurisdiction, lifecycle state and policy version.

### Tenant lifecycle

- `pending_verification`: request received; no tenant authority or learner data access.
- `active`: institutional identity and authority verified; tenant-specific services may be enabled only under separate policy.
- `suspended`: block new tenant operations while retaining the information required for controlled resolution.
- `closed`: no new memberships or integrations; retention/deletion follow the approved closure schedule.

Parent/child tenant links represent organisation structure only. A district-to-school or parent-organisation-to-subsidiary link **never automatically inherits memberships, roles, consent or data access**. Each scope must be explicit and revalidated. Prevent cycles in the hierarchy.

External school, district or employer identifiers are always namespaced by the issuing authority and mapped to an opaque Einstein Minds tenant reference. External identifiers are not authorization tokens and must not be used as globally unique IDs without issuer context.

An institutional-access request is only a request. It is not a tenant registry entry, signed roster, verified identity provider or membership grant.

## 4. Role grants and capability checks

The source contract is `schemas/tenant-role-grant-v1.schema.json`. A grant is issued by a trusted server-side workflow after verification; the browser cannot author or elevate one. JWT identity establishes the caller. The current grant and current policy are checked on every protected operation; stale role claims in an old token are not sufficient.

| Tenant role | Intended capabilities | Explicit exclusions |
|---|---|---|
| `learner` | Own workspace, own learning data, own export/request flows and own purpose controls | Other learners, classes and tenant administration |
| `educator` | Assigned classes/courses, approved assignments, assigned work and scoped feedback | Whole-tenant learner records, unrelated classes, family details and bulk export by default |
| `tenant_admin` | Tenant membership administration, tenant policy metadata and service configuration | Automatic access to raw learner work, prompts or all learner evidence |
| `integration_admin` | Configure and monitor tenant connectors, credentials and mapping status | Reading learner content merely because an integration is configured |
| `records_steward` | Review specifically authorised record disclosure, correction, export and deletion workflows | Unrestricted teaching, billing or cross-tenant access |

The capability allowlist is part of the role-grant schema. The active server policy must also enforce **role-to-capability compatibility**; a schema-valid combination is not automatically permitted. No wildcard capability, unrestricted `admin` role or implicit descendant scope exists in v1.

Role scopes are explicit: tenant, course, class, learner or integration resource references. `includeDescendants` is fixed false. A parent tenant role does not silently include every school, class or learner below it.

Every grant has a verification reference, issuer, policy version, idempotency key, issue time, validity start and mandatory expiry. Pending, suspended, revoked and expired grants deny access. Revocation must invalidate cached authorization and active sessions within a measured, tested bound.

### Decision order for a protected request

1. Validate the Supabase JWT and obtain the authenticated principal from the token; ignore client-supplied actor IDs.
2. Resolve the active tenant and exact membership/role grant from trusted server state.
3. Verify status, verification, issuer, policy version, scope, capability and expiry.
4. Resolve the target learner/course/class through a server-authoritative relationship or roster mapping.
5. Evaluate the requested purpose, the applicable consent/authority decision and any jurisdiction or account eligibility gate.
6. Enforce the same ownership and tenant predicate in the database (RLS) and service layer.
7. Record a privacy-minimized audit event; deny by default on missing, conflicting or stale state.

Tenant identifiers supplied by the browser are selectors only. They never prove membership or confer permission. Service-role operations must be restricted to reviewed server functions that repeat the authorization checks.

## 5. Learner relationships: separate from tenant roles

The source contract is `schemas/learner-relationship-v1.schema.json`. It models a relationship such as `guardian_of`, `legally_authorized_representative_of` or `support_person_for`. The relationship has its own verifier, jurisdiction, evidence reference, status, policy version and expiry.

A relationship record contains **no capability list and no consent flag**. Even a verified guardian relationship is not a blanket permission to read a child's transcript, export a learning record, change account settings, or grant consent for every purpose.

Child/guardian processing requires a separate reviewed flow that establishes the applicable authority, gives the learner appropriate information and controls, records a distinct purpose-specific decision, supports objection/withdrawal and tests family isolation. The existing R42 path remains self-consent-only; parent-managed child records stay disabled. Do not infer a guardian relationship from an email address, shared device, payment, surname, user-editable metadata or model output.

## 6. Direct learners, educators and service principals

- A direct learner may use Einstein Minds without joining an institution. The user's own account boundary continues to apply.
- A learner affiliated with several institutions has separate memberships and scopes. One institution must not see another institution's data merely because the same learner account is used.
- Educator assignments are scoped to a verified class/course roster and effective dates. Roster removal suspends future access; historical work remains governed by the applicable record purpose and retention policy.
- Integration service principals have tenant-specific credentials, explicit operations, audience, scopes, expiry and rotation. They are not human users and must not inherit educator or tenant-admin rights.
- Platform operations are separate from tenant roles. Staff do not receive standing access to learner content by virtue of being platform operators. Any emergency access requires a distinct time-limited break-glass workflow, reason, independent approval where feasible, narrow scope, immutable audit and post-event review. This milestone does not create that workflow.

## 7. Database and API invariants before implementation

1. Every tenant-owned row must have a non-null tenant reference and a documented tenant-scoped ownership rule. User-owned data remains separately user-owned until an explicit, reviewed sharing relationship exists.
2. Every foreign key that crosses tenant-owned entities must prove that both records belong to the same tenant.
3. RLS must enforce tenant and user predicates; application filters alone are insufficient.
4. No cross-tenant query path, roster import, grade passback, export or webhook is enabled without connector-specific authorization and negative isolation tests.
5. A multi-institution learner requires explicit sharing edges; tenant A does not inherit tenant B's view.
6. Event writes are append-only and idempotent. Corrections, consent withdrawal and deletion are separate audited actions.
7. API contracts include versioning, issuer/audience, scopes, idempotency, pagination, rate limits, errors, audit references and deprecation rules.
8. External identifiers and learner references are pseudonymous at the integration boundary. Never expose raw `auth.users.id`, email, or display name as a portable learner identifier.
9. No institutional role is inferred from a workspace row, payment state, email domain, request form, resource contribution or Tutor conversation.

## 8. Threat cases that must fail closed

| Attempt | Required result |
|---|---|
| Learner sends `role=tenant_admin` in a request | Ignore/reject; only a verified server-issued grant counts |
| Teacher changes a class ID in the browser | Re-resolve the assignment and roster on the server; deny if unassigned |
| District admin queries a child school without explicit scope | Deny |
| A user belongs to two tenants | Isolate by the selected active membership and data-sharing rule |
| Revoked or expired teacher grant is cached in a token | Re-check grant state; deny and invalidate |
| Guardian relationship is verified but purpose consent is absent | Deny learner-record access |
| One tenant's integration supplies another tenant's external ID | Reject issuer/tenant mismatch |
| Tenant is suspended during a roster sync | Stop writes and quarantine the batch |
| Service principal attempts human-only consent action | Deny |
| Support staff use an ordinary admin role to read learner work | Deny; use separately governed break-glass only |

## 9. Compatibility with R42

R42 currently models a self-owned learner record with `user_id`, append-only evidence, a self-consent ledger and server-owned assessment sessions. The R42 design does not yet define tenant membership, tenant references or institutional roles. Do not retrofit institution access by treating `user_id` as a tenant key.

Before any institutional learner record is stored, add an additive, reviewed adapter and data model that can bind a user-owned learner record to an explicit tenant relationship without transferring ownership or weakening the existing self-consent and RLS rules. The detailed field mapping and blockers are in `docs/R42_TO_UNIVERSAL_EVIDENCE_MAPPING_V1.md`.

## 10. Implementation order and release gates

1. Approve the tenant vocabulary, role/capability matrix, jurisdiction and identity-verification rules.
2. Approve the learner/guardian relationship and child-specific policy separately.
3. Inventory current tables, auth claims, RLS, service-role functions, logs, exports and account deletion in the actual target environment.
4. Implement tenant registry and grant provisioning only in an isolated environment, with no real learner records.
5. Add negative tests for cross-tenant reads/writes, parent-child tenant inheritance, multiple memberships, expiry, revocation, SSO/roster spoofing, service principals and break-glass.
6. Complete the data-flow, purpose and retention schedule, including processors, backups and deletion evidence.
7. Reconcile R42 events to the universal envelope without silent field loss.
8. Run a full authenticated synthetic-data pilot and separate privacy/security/accessibility review.
9. Obtain an explicit production release decision. No step in this document authorizes production rollout.

**Operating rule:** authenticate identity; verify relationship; validate scoped authority; prove purpose; enforce the same boundary in the database.
