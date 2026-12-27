# Hosted positive tenant-authority acceptance test

**Target:** isolated `Einsteinminds-R42-Acceptance` Supabase project (`vtxgzbpywzfsxuqrbcfn`). Never run this flow in production.

The latest acceptance test branch adds a guarded service-role-only fixture to seed two reserved synthetic `.invalid` operator identities: one provisioner and one independent verifier. It then drives the actual `tenant-authority` HTTP function through pending tenant provisioning, idempotent replay, provisioner self-verification denial, independent verification, scoped educator grant, grant replay, exact-scope authorization, out-of-scope and unmapped-principal denial, role/capability mismatch denial, and grant revocation.

Cleanup removes the synthetic tenant and role grants and deletes/independently verifies all temporary Auth users. The append-only `tenant_authority_events` journal is intentionally retained as test audit evidence. The helper RPCs are created only in the acceptance project, restricted to `service_role`, and are not part of the production migration set.

This test does not seed real institution, guardian, educator or learner identities. It does not enable learner collection, create consent events, write learner evidence, or enable disclosure. The broader export, whole-account deletion/provider receipt and full-platform recovery gates remain separate and incomplete until independently proven.

**Retest status:** this note records the exact planned test scope. A successful hosted Actions run is required before claiming the hosted positive journey has passed.
