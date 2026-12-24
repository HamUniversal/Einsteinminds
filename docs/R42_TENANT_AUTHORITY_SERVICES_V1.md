# R42 Tenant Authority Services v1

**Status:** Applied to isolated R42 staging after successful local CI; tenant-authority Edge Function v1 deployed with `verify_jwt=true`. Operator registry and tenant data remain empty. Source PR #107 remains draft; production is unchanged.  
**Version:** 1.0.0  
**Date:** 13 December 2026  
**Builds on:** R42 institutional tenancy foundation, event-level consent provenance and institutional data-governance contracts.

## 1. Scope and release boundary

This increment adds a server-side service boundary around the private tenant registries:

- **tenant-authority Edge Function:** validates the caller's Supabase JWT, rejects unsupported request fields, and invokes service-only database RPCs.
- **Tenant provisioning:** creates a pending_verification tenant only.
- **Independent tenant verification:** a second, separately registered operator supplies a verification reference before the tenant can become active.
- **Role-grant issue/revoke:** creates opaque principal references as needed, then issues only verified, expiring, explicitly scoped, role-compatible grants.
- **Request-time capability checks:** resolves current principal, tenant and grant state on every call; ignores browser-supplied actor identity and stale role claims.
- **Transactional authority journal:** each supported provisioning, verification, grant and authorization decision writes its minimal audit event in the same database transaction as the decision.

This is a modular extension to the existing Supabase/PostgreSQL architecture. The migration is recorded in isolated `Einsteinminds-R42-Staging` as `20261213052109_r42_tenant_authority_services_v1`, and the `tenant-authority` Edge Function is deployed there at v1 with JWT verification required. It does not alter Ask Einstein, Tutor, learner-record reads/writes, consent, billing, sign-in, UI, resource discovery or production routing. No operator, tenant, membership, grant, principal reference, learner relationship or authority event was created.

## 2. Trusted operator bootstrap

The private tenant_authority_operators registry is deliberately created empty. A login, app metadata field, email domain, tenant role, or user-supplied claim does not create platform operator authority.

A platform operator may be bootstrapped only through a separate, reviewed, service-role-only administrative process after identity and authority verification. This PR provides no bootstrap RPC or UI, so the registry remains empty until that independent process is designed and approved. Each operator entry has:

- an opaque operator reference and a private Auth user reference;
- an explicit allowlist of operations (tenant.provision, tenant.verify, tenant.role_grant.issue, tenant.role_grant.revoke);
- verification evidence and verifier references;
- a mandatory expiry and revocable lifecycle status.

There is no operator self-registration endpoint, browser table access or default operator. The local CI fixtures seed synthetic operators only into a disposable local Supabase database. They are not copied to hosted staging or production.

## 3. Tenant lifecycle and dual control

The provision_tenant_v1 operation creates an opaque tenant reference in pending_verification state. The operation is idempotent by operator and request key. Reuse of a key with different request data is denied.

The verify_tenant_v1 operation checks a current operator with the tenant.verify action and requires the verifier to differ from the original provisioner. It requires a verification method and opaque evidence reference, then activates the tenant and writes a transactional authority event.

A tenant cannot become active from a client claim, email domain, parent/child hierarchy link or the act of provisioning it. Suspended, closed, unverified or missing tenants fail closed.

## 4. Membership and scoped grants

The issue_tenant_role_grant_v1 operation accepts an authenticated target account only through a trusted operator action. It resolves that Auth account to a random opaque platform principal reference and returns only the opaque reference.

A grant is tied to one tenant, one defined role, one explicit scope and an allowlisted capability set. Wildcards and descendant inheritance are prohibited. Every grant is server-issued, verified and expiring. The database enforces role-to-capability compatibility and the current tenant/principal/grant lifecycle.

The initial service deliberately uses manual_review as the grant-verification method. It does not claim that an SSO, signed roster, identity provider or learning-management integration exists. The evidence reference must resolve to an independently maintained verification record under the institution's approved process.

Guardian/legal/support relationships remain separate from tenant membership, role grants and purpose-specific consent. No guardian, parent, educator or tenant administrator gains a learner-record permission merely from a relationship or role.

## 5. Request-time authorization

The authorize_tenant_capability_v1 operation evaluates the current database state for the authenticated principal:

1. Resolve the principal from the JWT-derived Auth user ID.
2. Require an active principal and an active, verified tenant.
3. Find a current, verified, non-revoked, non-expired role grant for that exact tenant.
4. Require the requested capability and an exact scope/resource match.
5. Deny if any item is absent, stale, conflicting or out of scope.
6. Append the allow/deny decision to the private tenant_authority_events journal in the same transaction.

A district/parent tenant does not inherit child tenant roles. A resource reference supplied by the browser is only a selector; it is not proof of authority. A guardian relationship is not a permission or consent decision.

**Important integration limit:** this endpoint is an authority-decision primitive. Existing learning-record, Agent/Tutor, workspace and export handlers are not yet wired to call it. It therefore does not yet enforce institutional isolation on existing learner data paths and must not be described as operational institutional access control.

## 6. Audit and privacy boundary

The new service records only opaque references, action, allow/deny decision, reason code, correlation reference and server timestamp. It does not put prompts, answers, email addresses, raw Auth UUIDs, uploaded identity documents or learner content in the authority journal.

The event insert is transactional with the authority operation. The journal remains append-only, including against service-role update/delete privileges. This gives transactional audit coverage for the operations implemented by these RPCs once the migration is applied. It does not claim complete auditing of unrelated database operations, external identity providers, logs, exports or future integrations.

## 7. Automated validation

The draft adds:

- PostgreSQL ACL tests for private-schema isolation, RLS, service-only RPC execution and least-privilege operator/journal grants;
- a local Supabase integration test with synthetic Auth users and disposable operators;
- negative tests for unregistered operators, self-verification, invalid role/capability combinations, out-of-scope resources, unmapped principals and revoked grants;
- idempotency replay checks for tenant provisioning and role-grant issuance;
- audit assertions for provisioning, independent verification, grant issue/revoke, allowed/denied authorization and raw Auth UUID exclusion;
- Deno type-checking for the Edge Function.

The GitHub Actions validation workflow passed, including the disposable Supabase migration, private-schema/RLS and RPC-grant checks, Deno type-check, and synthetic Auth/JWT/Edge Function integration cases. The migration and function were then applied only to isolated R42 staging and verified read-only. These checks do not establish production readiness or authorize a production deployment.

## 8. Explicit non-scope and remaining gates

Not included: operator-management UI, SSO, LTI, OneRoster, CASE, Caliper, grade passback, guardian/child access, tenant roster synchronization, institutional learner-record storage, existing route enforcement, retention/deletion schedules, credential exchange, cross-tenant sharing or production deployment.

Before this service can be deployed to hosted staging, review the migration and CI result, confirm the staging project and secret boundary, register no real operators until a controlled bootstrap process is approved, and run a read-only before/after privilege and data audit.

Before any institutional pilot or production release, additional work remains: bind every protected learner-data path to this authorization decision; add tenant-scoped database predicates and negative multi-tenant isolation tests; define verified identity and roster integrations; complete data-flow, processor, retention, deletion, backup and jurisdiction reviews; complete learner/guardian authority and purpose-specific consent design; and obtain an explicit release decision with rollback.

**Operating rule:** authenticate the caller; verify the operator or membership; check the current tenant and exact resource scope; prove purpose separately; record the decision transactionally; deny by default.
