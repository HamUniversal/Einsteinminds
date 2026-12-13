# Account Closure Lifecycle Decision Contract v1

**Status:** Proposed engineering contract. All policy decisions remain pending owner approval.
**Date:** 13 December 2026
**Evidence baseline:** \`docs/ACCOUNT_CLOSURE_IMPACT_REGISTER_V1.md\`
**Machine-readable contract:** \`governance/account-closure-lifecycle-decisions-v1.json\`
**Schema:** \`schemas/account-closure-lifecycle-decisions-v1.schema.json\`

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
| Logs and telemetry | Runtime log sinks, fields, access and retention were not verified. | Inventory every sink; prevent prompt/transcript and direct-identifier logging unless explicitly approved; apply approved retention and access controls. | Security owner approves log classes, retention, access and deletion/exception treatment. |
| Backups and restore | Backup locations, retention and expiry were not verified. Primary-row deletion does not prove backup expiry. | Define backup expiry and a deletion-suppression/tombstone process that is replayed after restore, before restored data is made available. | Infrastructure/security owner verifies backup inventory, retention, restore procedure and replay tests. |
| Completion claims | Current evidence cannot prove immediate physical deletion from all downstream copies. | Issue a per-category receipt with completed, pending, retained, not-applicable and unverified states. Use “account access closed” separately from “all data erased”. | Product/privacy owner approves customer wording; test all partial/failure states. |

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

\`requested \u2192 verified \u2192 activity_frozen \u2192 export_prepared \u2192 billing_resolved \u2192 primary_data_disposition \u2192 processor_disposition_pending \u2192 backup_expiry_pending \u2192 closed_with_receipt\`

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

Allowed category states: \`completed\`, \`pending\`, \`retained\`, \`not_applicable\`, \`unverified\`, or \`failed\`. Each non-completed item needs a plain-language reason and, when known, the next review/expiry event. Do not expose internal secrets or unnecessary personal data in the receipt.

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
