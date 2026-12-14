# Account Closure Impact Register v1

**Status:** Partial, read-only engineering inventory. Not an account-deletion implementation, retention approval, or legal determination.
**Observed:** 14 December 2026
**Machine-readable register:** governance/account-closure-impact-v1.json
**Schema:** schemas/account-closure-impact-v1.schema.json

## 1. Purpose and boundary

This register records what the current production and isolated R42 staging database catalogs say would happen to rows when a Supabase Auth user is deleted. It is deliberately separate from the narrow R42 delete_learning_record operation.

The inventory is a point-in-time catalog observation, not proof that all copies of a person's data are deleted. It does not inspect personal content. The 17/26 application-table counts cover only the application public/private schemas; Supabase-managed Auth tables are tracked separately in the machine-readable dependency map. Production had 17 application tables, all 17 with RLS enabled; staging had 26 application tables, all 26 with RLS enabled after the 14 December staging-parity rollout. Neither project had a custom trigger on auth.users in the catalog snapshot. Production had no Supabase Storage buckets; staging had one private r42-staging-callback bucket configured with a 1-byte upload limit and zero objects at the inspection snapshot. That point-in-time count does not establish future or external object disposition.

Production did not contain the R42 learning-evidence, consent or assessment-session tables at this observation. Those objects exist only in isolated staging.

## 2. Supabase-managed Auth dependencies

The catalog separately shows account deletion cascading to Supabase Auth identities, MFA factors/recovery-code sets, OAuth authorizations/consents, one-time tokens, sessions and WebAuthn challenges/credentials in both environments. The SCIM user reference is set to null rather than deleting the SCIM row. These are managed identity records, not part of the public/private application-table counts.

## 3. Critical findings

### Workspace deletion is a database cascade, not a complete erasure workflow

public.user_workspaces.user_id references auth.users with ON DELETE CASCADE in both projects. The workspace stores JSONB state; the existing workspace contract includes Ask-thread and tutor state. An Auth deletion therefore removes that database row. It does not remove downloaded exports, other devices, logs, backups, AI-provider copies or objects outside that row.

### PayPal cancellation must be reconciled before local account deletion

public.paypal_subscriptions.user_id uses ON DELETE CASCADE in both projects. Deleting the Auth account removes Einstein Minds' local subscription reference. That database cascade does not call PayPal, cancel a subscription, refund a payment or establish the provider-side disposition. A full closure process must resolve the provider subscription first and retain any required payment records under a separately approved policy.

### R42 consent audit is not retained across full Auth deletion

In staging, public.learning_record_consent_events references auth.users through both user_id and actor_user_id, each with ON DELETE CASCADE. The narrow PR #113 deletion routine preserves the consent ledger while the Auth account still exists; a subsequent full Auth deletion removes those consent events. Do not describe that ledger as retained after account closure.

### Eligibility reviewer references can block Auth deletion

In staging, public.learning_record_eligibility_events.reviewer_user_id references auth.users with NO ACTION. Deleting an account that is still referenced as a reviewer can fail. The reviewer attribution needs an approved disposition—such as an independently retained opaque actor reference or another reviewed policy—before a full deletion route is implemented. Do not silently drop the attribution or change the constraint for convenience.

### Tenant authority records have indirect cascade effects

In staging, deleting an Auth user cascades to its private learning_principal_refs mapping. That mapping is referenced by tenant role grants and learner relationships, which then cascade. Operator membership also cascades. The tenant_authority_events table stores actor_ref and subject_ref as opaque strings without a direct auth.users foreign key. Their principal mapping and post-account-closure audit attribution require separate review; no retention conclusion is inferred from the current foreign keys.

## 4. Account-owned production and staging dependencies

The production catalog shows Auth-linked cascades for daily Ask usage, the workspace, profile, institutional access requests, PayPal subscription references, entitlements, provider submissions and resource-contribution submissions. Some reviewer/actor columns use SET NULL, preserving the parent submission/audit row while removing direct actor attribution.

On 14 December, the isolated R42 staging project received production-derived definitions for the seven previously absent relations: `institutional_access_requests`, `provider_directory_submissions`, `resource_contribution_submissions`, `resource_contribution_items`, `resource_contribution_audit`, `resources` and `resource_categories`. All seven were created empty; no production/catalogue or learner rows were copied. The post-migration catalog reports 26 application tables and RLS enabled on all 26, with no custom `auth.users` deletion trigger.

The new staging Auth-linked effects are:

- `institutional_access_requests.user_id` CASCADE: the account's own contact request is removed.
- `provider_directory_submissions.owner_id` CASCADE: the account's own provider submission is removed; `reviewed_by` uses SET NULL.
- `resource_contribution_submissions.contributor_id` CASCADE: the account's own contribution submission is removed; `reviewed_by` uses SET NULL.
- `resource_contribution_audit.actor_id` uses SET NULL. When its parent contribution submission is deleted, the audit row remains but its `submission_id` becomes NULL.
- `resource_contribution_items` cascade with their parent submission and also cascade if a referenced shared resource or category is deleted. `resources` and `resource_categories` have no direct Auth-user ownership FK and are shared catalogue data, not account-owned export rows.

The machine-readable register records each observed direct and indirect relationship. This is a catalog map, not an approval to run those cascades.

## 5. Current account deletion path

The classic workspace has a disabled Delete My Account affordance; its handler reports that Auth deletion is not configured. Repository code search did not locate an application Auth-admin deletion handler. The current root SPA's end-to-end account-deletion path has not been certified by this inventory. Manual dashboard administration is outside this source search. The root Ask interface does provide owner-only export of one selected conversation as JSON (sanitized messages, tutor state, title and timestamps), and imports it as a new conversation. This is not a full workspace/account export. The reviewed root source also contains feature-scoped exports for one note (TXT/Markdown/HTML), saved resources (CSV), analytics (CSV) and the CV document (JSON). No consolidated account-wide export was located in the reviewed root SPA source.

No custom auth.users delete trigger was found in either database. Therefore, no platform-owned trigger currently coordinates billing, tenant roles, learner data, exports, downstream providers or backup expiry as part of Auth deletion.

## 6. Required closure sequence

Before a future account deletion can be considered complete, the system must:

1. Block new sessions and account-scoped processing.
2. Resolve active billing with the provider before deleting the local subscription reference.
3. Resolve tenant roles, learner relationships and authority-event attribution.
4. Apply separately approved retention/deletion rules to workspace, evidence, consent, eligibility and audit records.
5. Delete or de-identify primary database and object-storage data according to the approved scope.
6. Obtain or verify downstream-processor disposition and inspect actual operational log sinks.
7. Record backup expiry and inaccessible retained copies without promising immediate physical deletion from backups.
8. Return a scoped completion receipt identifying completed, pending and retained categories.

## 7. AI-provider, directory and log-processing snapshot

This is a source/configuration inventory, not approval of a provider or proof of its retention terms. Secret values were not read.

### Ask Einstein / Tutor inference

- The production Agent source uses a Groq-compatible OpenAI chat-completions route by default (`LLM_BASE_URL` defaults to `https://api.groq.com/openai/v1`; model selection is source-controlled). The deployed endpoint can be overridden by server configuration, which was not inspected.
- The Agent constructs provider messages from system instructions, the current learner prompt and bounded conversation/tutor context. Those message contents are sent to the selected external inference provider. Production Agent v86 and agent-tutor-preview v74 were retrieved from Supabase and their deployed index.ts contents exactly matched the tracked supabase/functions/agent/index.ts file.
- Cloudflare Workers AI is an optional server-side route. The helper requires explicit enablement, a Free-plan operator attestation, server-side credentials and an allowlisted model; deeper/structured teach turns are the intended use. The actual production flag and secret values were not read, so activation is not asserted. The browser does not receive the provider token.
- The administrator R2 comparison uses synthetic educational tasks and records aggregate provider metrics with `learnerDataUsed=false`; this is separate from ordinary learner inference.

Provider-side prompt retention, training use, processing region, contract/subprocessor terms and deletion handling remain unverified for both routes.

### Resource directory

- Production `resource-search` is ACTIVE v43 with gateway JWT verification disabled. The inspected deployed source queries the Supabase resource catalogue using bounded search/category/level/ID inputs; no third-party fetch is present in that function source. The deployed function SHA-256 is recorded in the machine register.
- Production `provider-introduction` is ACTIVE v33 with gateway JWT verification enabled. The inspected source accepts a resource ID, reads the published resource's stored canonical URL and official host, then performs an HTTPS GET on that same host. It enforces manual redirect handling (maximum two redirects), an 8.5-second timeout and a 600,000-byte response bound. It sends a fixed User-Agent and Accept header; the inspected outbound request does not forward the caller's bearer token or learner prompt. Extracted metadata is cached on the directory resource row for 30 days; unavailable results are cached for 24 hours.
- These two production directory-function sources were retrievable from Supabase and reviewed, but there is no matching `supabase/functions/resource-search` or `supabase/functions/provider-introduction` source directory in the repository. Their deployed versions and hashes therefore lack a tracked Git release baseline and source-history review.
- Staging `resource-search` v1 and `provider-introduction` v1 are isolated synthetic fixtures. The inspected staging source returns fixed example records and does not fetch real provider sites.

### Operational logging boundary

The inspected Agent and directory sources emit console-level request, error, resource-ID and benchmark/operational messages. The code review did not find an intentional full prompt/transcript argument in the specific console calls reviewed, but that is not proof about every runtime, gateway or provider log. Actual Supabase log access, emitted runtime fields, sink configuration, retention and expiry were not inspected.

## 8. Hard release gates

- Resolve the staging eligibility-reviewer NO ACTION reference with a tested, approved disposition.
- Decide whether consent and eligibility audit must survive full account closure; the current staging foreign keys cascade them.
- Verify provider-side subscription cancellation before local Auth deletion.
- Reconcile each feature-scoped export with all other workspace/account data; none is a full export. Also verify logs, storage objects, backups and downstream processors.
- Assign no retention duration or legal exception until the applicable policy and owner are approved.
- Keep account deletion unavailable as a self-service operation until the complete authenticated, idempotent, cross-system workflow and rollback/receipt semantics pass tests.

**Decision:** No account deletion implementation is authorized by this inventory. It documents verified dependencies and prevents the narrow R42 evidence deletion operation from being mistaken for complete account erasure.
