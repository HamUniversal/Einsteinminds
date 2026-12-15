# Account Closure Lifecycle Decision Contract v1

**Status:** Proposed engineering contract. All policy decisions remain pending owner approval.
**Date:** 13 December 2026
**Evidence baseline:** `docs/ACCOUNT_CLOSURE_IMPACT_REGISTER_V1.md`
**Machine-readable contract:** `governance/account-closure-lifecycle-decisions-v1.json`
**Schema:** `schemas/account-closure-lifecycle-decisions-v1.schema.json`

## 1. Purpose and limits

This specification converts the account-closure impact inventory into a safe, testable design target. It is not a legal determination, a retention schedule, an authorization to delete accounts, or proof that any provider deletes data.

It makes no retention-duration assumptions and does not assert unverified provider capabilities, contracts, regions, log sinks, backup schedules, or deletion APIs. Every policy choice listed below remains **pending owner approval**. No account-closure endpoint, Auth deletion handler, billing cancellation, schema migration, or production feature activation is introduced by this document.

## 2. Required policy decisions

| Decision | Current evidence / risk | Proposed direction (not approved) | Required approval / evidence |
|---|---|---|---|
| Consent and learning audit | Staging consent events cascade with Auth deletion through both user and actor references. | Decide whether each event class must be retained. Where retention is approved, detach retained audit identity from the Auth row and use a separately governed, minimized actor reference. Otherwise delete it according to the approved scope. | Privacy/product owner approves purpose, lawful basis, access controls, and retention period; engineering proves the result in isolated tests. |
| Eligibility reviewer attribution | Staging reviewer FK uses NO ACTION and can block Auth deletion. | Preserve the event and its integrity where approved, while decoupling the reviewer reference from the account row; never silently drop the event or make deletion fail indefinitely. | Data-governance owner approves the attribution model and retention; test reviewer closure, audit integrity and RLS. |
| Tenant roles and authority history | Principal-reference deletion cascades role grants and learner relationships; authority events retain opaque actor/subject references. | Revoke active authority first, preserve only approved audit evidence, and make relationship disposition explicit and reviewable. | Institutional/data-governance owner approves role, relationship and audit treatment. |
| Account-wide export | Reviewed root app provides feature-specific exports; no consolidated account export was located. | Build a manifest-driven export covering every confirmed account-owned category and source. Clearly separate included data from provider-held copies, logs and backups that cannot be exported. | Product/privacy owner approves export scope, formats, delivery controls and expiry; inventory proves completeness. |
| PayPal subscription | Local subscription reference cascades on Auth deletion; this does not cancel the provider subscription. | Default proposal: request cancellation of renewal through the provider and verify provider status before deleting the local linkage. Treat refunds and disputes as separate workflows. | Finance/product owner approves cancellation behavior, exceptions and customer messaging; provider response is captured and tested. |
| AI and other processors | Actual active inference route/configuration and provider retention, training, region, subprocessors and deletion terms remain unverified. | Maintain a processor register and obtain route-specific contractual/configuration evidence. Minimize/redact prompt data; submit deletion requests only where the provider supports them. Never represent a request as confirmed deletion. | Security/privacy owner verifies each active route, data fields, contract, region, retention, subprocessors and disposition evidence. |
| Logs and telemetry | A read-only 24-hour query on 13 December 2026 observed 1,995 events across 11 Supabase log sources. Metadata field names include auth identifiers, actor IDs, IP/request metadata, URLs, search parameters and JWT subject/session references; no individual values were read. The organization is on Free, whose documented platform log retention is 1 day; Supabase's separate log-query guide says its allowance/degraded-state enforcement is not yet active; actual project query usage and non-Supabase sinks remain unverified. | Review field-level values and sinks; minimize/redact identifiers, IP, URLs/search parameters and JWT metadata where not operationally necessary; apply approved access and retention controls. | Security owner approves log classes, retention, access, deletion/exception treatment and verification of external sinks. |
| Backups and restore | The connected organization is on Free. Supabase documents that Free projects do not receive downloadable automatic database backups. The repository has a manual logical-backup helper, but it excludes managed Auth/Storage schemas, Storage object bytes, Edge Function source/config, secrets and hosting/DNS; a current successful run, off-device copy, expiry and restore replay were not verified. | Inventory every manual and off-device copy; explicitly protect omitted Auth, Storage, function, secret and hosting assets; approve expiry and replay closure tombstones after restore. | Infrastructure/security owner verifies inventory, actual backup timestamps/copies, retention, restore procedure and replay tests. |
| Completion claims | Current evidence cannot prove immediate physical deletion from all downstream copies. | Issue a per-category receipt with completed, pending, retained, not-applicable and unverified states. Use “account access closed” separately from “all data erased”. | Product/privacy owner approves customer wording; test all partial/failure states. |

### 2.1 Production operational evidence observed on 13 December 2026

The production Supabase project was reported `ACTIVE_HEALTHY` in `us-west-2`, on PostgreSQL `17.11.0.018`. The connected organization reports the **Free** plan.

A read-only unified-log query used the provider's default rolling 24-hour window. It returned 1,995 records across these 11 sources; per-source first/last timestamps are UTC:

| Log source | Events | First observed (UTC) | Last observed (UTC) |
|---|---:|---|---|
| auth_audit_logs | 22 | 2026-12-12 14:36:04 | 2026-12-13 13:06:45 |
| auth_logs | 250 | 2026-12-12 14:36:04 | 2026-12-13 13:14:24 |
| edge_logs | 562 | 2026-12-12 14:36:03 | 2026-12-13 13:14:24 |
| function_edge_logs | 521 | 2026-12-12 14:36:04 | 2026-12-13 13:14:25 |
| function_logs | 357 | 2026-12-12 14:36:04 | 2026-12-13 13:15:36 |
| pgbouncer_logs | 104 | 2026-12-12 14:40:57 | 2026-12-13 13:46:27 |
| postgres_logs | 89 | 2026-12-12 14:38:31 | 2026-12-13 13:18:32 |
| realtime_logs | 7 | 2026-12-12 17:32:45 | 2026-12-12 20:05:42 |
| storage_logs | 11 | 2026-12-12 17:32:40 | 2026-12-12 20:05:43 |
| supavisor_logs | 2 | 2026-12-13 02:30:53 | 2026-12-13 02:30:54 |
| workflow_run_logs | 70 | 2026-12-12 17:32:30 | 2026-12-12 20:05:43 |

The query inspected **attribute names and counts only**, not log messages or field values. The observed names include authentication actor/user identifiers; gateway request IP, user-agent, URL/path and `request.search`; authenticated-user and JWT subject/session references; function execution/request IDs; Postgres query/session identifiers; and Storage request/tenant metadata. This establishes that the log streams contain privacy-relevant metadata fields, not that learner prompts or transcript bodies were logged. Actual values, exact logging configuration, access controls, log drains outside Supabase, and downstream sink deletion were not inspected.

Supabase's current documentation lists 1-day API/database log retention for Free projects. The separate Logs Query usage guide (updated 23 October 2026) is explicitly marked **Not yet enforced**: it says query usage is tracked, but the allowance and degraded-state consequences have not begun and an enforcement timeline will be announced before they take effect. The guide describes a future degraded-state rule that would reduce Free-plan log retention to 1 hour after an allowance overage; that one-hour figure is therefore not an observed or currently enforced control. The organization's actual query usage/degraded state was not inspected. The observed rolling-window snapshot is not proof of complete provider-side deletion or of retention in other systems.

### 2.2 Backup evidence and omissions

The connected organization reports the Free plan. Supabase's current backup guide states that automatic daily backups are provided on Pro, Team and Enterprise plans, and recommends manual CLI exports for Free projects. The repository's `scripts/backup-supabase-free-tier.sh` creates private logical dumps of custom roles, application-managed schema and application-managed table data, and checksum files. It expressly excludes Supabase-managed Auth and Storage schemas, Storage object bytes, extension-created schemas, Edge Function source/configuration, project secrets, Auth provider settings, DNS and hosting files.

The helper's existence and passing mocked CI test do not prove that a current production backup has been executed, copied off-device, encrypted elsewhere, or assigned an approved expiry. It is a **partial logical backup**, not a complete platform backup. A deletion workflow must separately inventory and protect every excluded category and every copy.

**Official provider references (rechecked 14 December 2026):**
- [Supabase Logs in Studio — plan-based retention](https://supabase.com/docs/guides/observability/logs)
- [Supabase Manage Logs Query usage — degraded-state behavior](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query)
- [Supabase Database Backups — Free-plan manual export guidance](https://supabase.com/docs/guides/platform/backups)
- [Supabase Free-plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups)

### Retention is a policy input, not an engineering guess

No numeric duration is set in this contract. Before implementation, an authorized owner must approve the purpose, category, retention basis, period or event-based expiry, access policy, and exception handling for every retained category. Engineering must consume the approved policy as configuration/data, not hard-code an invented period.

## 3. Proposed lifecycle orchestration

The proposed workflow is a retryable, idempotent cross-system saga; it must not pretend that several independent providers and databases share one atomic transaction.

1. **Request and verify.** Create a closure request with a random request identifier and idempotency key. Verify account control and confirmation. Do not accept a client-supplied user ID as authority.
2. **Freeze new activity.** Once verified, block new sign-ins and new account-scoped processing through a server-enforced closure state. Revoke/expire active sessions using trusted server-side controls.
3. **Prepare export.** Generate the approved account-wide export (or record that it was declined/not requested where policy permits). Make its scope and exclusions visible before access is removed.
4. **Resolve billing.** Inspect provider state, request cancellation according to the approved behavior, and persist the provider response. Do not delete the local subscription reference while provider state is unknown. Do not imply cancellation or refund without provider confirmation.
5. **Apply primary-data dispositions.** Execute the approved per-category delete, retain, anonymize or unlink action. Handle tenant relationships, consent events, reviewer attribution and audit records explicitly.
6. **Dispatch processor dispositions.** Use a durable outbox and retryable workers. Record each processor request, response, timestamp and evidence. A timeout is pending/unknown, not success.
7. **Track log and backup disposition.** Apply approved log controls; record backup expiry state. On every restore, replay closure tombstones/suppression before exposing restored data or restarting processors.
8. **Issue an honest receipt.** Report the state of each data category and external system, including retained or pending data and any item that could not be verified.

Recommended state progression:

`requested → verified → activity_frozen → export_prepared → billing_resolved → primary_data_disposition → processor_disposition_pending → backup_expiry_pending → closed_with_receipt`

The implementation must also support retry, cancellation before irreversible processing where policy allows, and explicit blocked/failed/held states. A state name must never imply a stronger result than its verified evidence.

## 4. Required technical invariants

- **Server authority:** user identity comes from verified Auth/session context and trusted server-side records, never from a request-body owner ID.
- **Idempotency:** repeating the same request cannot duplicate cancellation, erase unrelated users' data, or create contradictory receipts.
- **Durability:** external work is recorded in a transactional outbox or equivalent durable queue before acknowledging the step.
- **Least privilege:** deletion and provider actions use narrowly scoped server-side credentials; no service-role credential reaches the browser.
- **Isolation:** every deletion query is owner-scoped and tested against same-tenant and cross-tenant records.
- **Audit integrity:** retained events have a documented actor-reference strategy; no silent cascade or attribution loss is accepted.
- **No false success:** timeouts, unavailable processors, unverified backups and pending provider responses remain pending/unknown.
- **Restore safety:** a restore must reapply deletion tombstones before data is served or sent to processors.
- **Billing correctness:** local subscription metadata is not evidence of provider cancellation; cancellation is not evidence of a refund.
- **Export integrity:** export has a manifest, category coverage, generation timestamp, integrity checks and explicit exclusions.
- **Privacy minimization:** prompts, transcripts, credentials and direct identifiers are excluded from logs/exports unless the approved scope requires them.
- **Fail closed:** incomplete inventory, missing policy approval or unknown external state blocks a claim of full erasure.

## 5. Minimum closure receipt

The receipt must identify the request and completion time, then report every relevant category independently:

- application workspace/profile and feature data;
- learning evidence, consent and eligibility audit;
- tenant relationships, roles and authority history;
- billing/subscription provider state;
- each AI and non-AI processor;
- operational logs and telemetry;
- primary object storage and other file stores;
- backups and restore-suppression state.

Allowed category states: `completed`, `pending`, `retained`, `not_applicable`, `unverified`, or `failed`. Each non-completed item needs a plain-language reason and, when known, the next review/expiry event. Do not expose internal secrets or unnecessary personal data in the receipt.

## 6. Release gates

A self-service account-closure implementation remains blocked until all of the following are true:

1. Every policy decision has an identified approver and an approved disposition; no retention duration is invented.
2. Production and staging data inventories include application tables, Auth dependencies, storage, exports, logs, backups and active processors.
3. Consent/eligibility retention and reviewer attribution have a tested disposition that does not silently destroy approved audit evidence or strand the Auth deletion.
4. Tenant roles, learner relationships and authority-event history have a tested lifecycle.
5. Account-wide export has demonstrated category coverage and honest exclusions.
6. Active billing cancellation is verified against the provider; failure and timeout behavior is covered.
7. Each active processor has verified route/configuration and documented deletion/retention behavior, or remains explicitly pending in customer disclosures.
8. Logs and backups have approved controls; restore replay of deletion tombstones is tested.
9. The orchestrator passes authenticated, cross-owner, idempotency, retry, timeout, partial-failure and receipt tests in isolated CI.
10. The product's closure-complete wording matches only the evidence actually obtained.

**Current decision:** proposal only. Account deletion remains unavailable; this document adds no permission to merge, migrate, deploy, cancel subscriptions, change retention, or erase production data.
### 2.3 Fresh production log inventory — 15 December 2026

A fresh read-only Supabase unified-log query over the rolling 24-hour window returned **1,577 events across 12 sources**. The observed first and last event timestamps were **14 December 2026 15:52:42.756787 UTC** and **15 December 2026 15:28:30.498000 UTC**. The query returned aggregate counts, source names and attribute-key names only; no individual log values, message bodies, prompts or user identifiers were read.

| Log source | Events |
|---|---:|
| auth_audit_logs | 18 |
| auth_logs | 222 |
| edge_logs | 469 |
| function_edge_logs | 292 |
| function_logs | 246 |
| pgbouncer_logs | 115 |
| postgres_logs | 74 |
| postgrest_logs | 7 |
| realtime_logs | 13 |
| storage_logs | 17 |
| supavisor_logs | 2 |
| workflow_run_logs | 102 |
| **Total** | **1,577** |

Attribute names observed include authentication actor/user identifiers; gateway request URL/path/search metadata, IP address and user-agent fields; authenticated-user and JWT subject/session references; function execution/request IDs and timing/memory metrics; PostgreSQL query/session metadata; Storage request/tenant metadata; Realtime trace metadata; and workflow/container identifiers. The Auth log sources also expose a generic `msg` field name. The existence of a key does not establish what its values contain.

The key-name inventory did not expose explicit `prompt`, `messages`, `request.body` or `content` attribute names in the inspected sources. This is **not proof** that prompt/document content is absent: no individual values were inspected, and `request.search`, `request.url` and generic `msg` values remain unreviewed. Production log values, Supabase query-budget/degraded state, non-Supabase sinks and downstream deletion remain unverified. The documented nominal Free-plan platform log retention remains one day; actual retention configuration was not independently tested in this query.

This snapshot supersedes the 13 December 2026 aggregate inventory as the latest observed window. It does not certify deletion, retention compliance or the absence of personal data in logs.

