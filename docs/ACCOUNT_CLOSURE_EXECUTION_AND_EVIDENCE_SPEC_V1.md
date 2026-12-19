# Account Closure Execution and Evidence Specification v1

**Status:** architecture-only specification; not a production deletion implementation.
**Owner policy baseline:** `governance/account-closure-lifecycle-decisions-v1.json` (approved 16 December 2026).
**Authority boundary:** documentation and isolated synthetic design only. This document does not authorize production schema changes, Auth deletion, provider requests, billing actions, deployments, or account export activation.

## 1. Purpose and completion semantics

A verified account-closure request is a coordinated, idempotent, cross-system workflow. A Supabase Auth row deletion or database cascade is only one operation within that workflow and must never be treated as proof of complete account erasure.

The implementation must preserve a durable, privacy-minimized record of:
- the closure request and its verification;
- every in-scope data category and its disposition;
- access and authority revocation;
- billing-provider outcome;
- external-processor and operational-log outcomes;
- backup expiry and restore-protection status;
- the final scoped completion receipt.

A request is **not fully complete** while any required category is pending, retained without a documented approved basis, unverified, failed, or not addressable. A receipt must report those categories explicitly. A request being accepted, queued, timed out, or sent to a provider is not a deletion receipt.

## 2. Required state model

Use a state machine with monotonic transitions and no success-by-timeout:

1. `requested` — request accepted; no deletion has occurred.
2. `identity_verified` — account owner identity and authority to request closure verified.
3. `access_frozen` — new account-scoped sessions, writes, exports, and asynchronous work are blocked; active sessions/recovery mechanisms are revoked using the approved Auth/session procedure.
4. `billing_pending` — PayPal renewal cancellation requested where an active subscription exists. Keep the local provider linkage until provider confirmation. Cancellation is not a refund.
5. `authority_revocation_pending` — tenant roles, delegated capabilities, reviewer/operator authority and learner relationships receive their approved dispositions.
6. `first_party_disposition_pending` — application data is deleted, anonymized, or retained according to the owner-approved category rules and legal holds.
7. `processor_disposition_pending` — every active processor and relevant sink has an evidence-backed disposition; an unavailable provider or missing individual deletion mechanism remains pending/unverified.
8. `log_disposition_pending` — platform and external operational log sinks have been inventoried and categorized; retention/expiry evidence is recorded.
9. `backup_hold_pending` — pre-closure backups are identified, expiry dates recorded, and the independent tombstone is preserved through the last applicable expiry plus the approved 30-day buffer.
10. `reconciliation_pending` — all category outcomes and evidence references are reconciled; any mismatch returns the request to the relevant pending state.
11. `completed` — allowed only when every mandatory disposition has evidence and no unresolved category remains.
12. `completed_with_retention` — permitted only as an explicitly scoped lifecycle outcome if policy allows documented retained categories; must not be described as full erasure.
13. `blocked` / `failed` — preserves all evidence and stops destructive work until an authorized retry or resolution.

Each transition must be compare-and-set / versioned, timestamped, actor-attributed through an opaque identifier, and idempotent under retries. Replaying the same request key must return the same closure operation; it must not repeat provider cancellation, delete unrelated accounts, or create duplicate receipts.

## 3. Durable evidence components

The following are logical components, not an instruction to create them in production now:

### 3.1 Closure request ledger
An access-restricted record keyed by an opaque closure ID. It stores state, idempotency key hash, timestamps, policy version, minimal subject reference and per-category status. Avoid raw email, prompts, transcripts, provider tokens, or direct learner content.

### 3.2 Append-only closure event journal
Records state transitions and evidence references, not payload copies. Actor attribution uses a server-issued pseudonymous actor reference detached from `auth.users`. Do not retain prompts, transcripts, or tutor conversations as audit proof.

### 3.3 Independent tombstone sidecar
A restore-independent, encrypted, append-only record of closed subject references and closure epochs. It must live outside the database backup being restored and have independent access control and integrity protection. Its retention end is the latest expiry of any pre-closure backup containing the subject's data, plus the approved 30-day safety buffer. A tombstone stored only inside the restored database is insufficient because an older restore could omit it. The v2 plaintext envelope must also carry the complete 22-category disposition manifest, including retention basis and expiry for retained categories, not only a digest; otherwise a restore can verify integrity but cannot reconstruct the approved per-category actions. The sidecar is encrypted before leaving the trusted environment and contains only opaque references, category statuses, evidence references, retention metadata and hashes.

### 3.4 Transactional outbox
Provider and external-system requests are created atomically with the state transition that requires them. Each message has an idempotency key, destination, minimized subject reference, attempt count, next-attempt time, and outcome. Secrets are resolved only at execution time from the server secret store. Never persist raw prompts, API keys, authorization headers, or full provider URLs.

### 3.5 Scoped completion receipt
An immutable receipt contains:
- closure ID and policy/schema version;
- request/verification/completion timestamps;
- category status and disposition;
- processor name and evidence reference, where applicable;
- retained category, reason, legal/policy basis and review/expiry date;
- backup snapshots covered and tombstone retention-until date;
- unresolved exceptions and an explicit overall status.

A receipt must not contain raw personal data or imply that a provider request is a provider deletion confirmation. The owner-approved receipt retention period is 365 days.

## 4. Ordered execution controls

1. Verify the account owner and request scope before any destructive operation.
2. Freeze new account work and revoke sessions/tokens/active access before data deletion.
3. Resolve PayPal renewal through the provider; retain the local subscription link until the provider confirms cancellation. If status is ambiguous or provider calls fail, preserve the link and stop completion.
4. Revoke tenant roles/delegated capabilities immediately. Close learner relationships unless a separately authorized successor is recorded. Preserve minimized authority events under the approved 365-day rule.
5. Apply the explicit disposition rules to workspaces, profiles, entitlements, access requests, provider/contribution submissions, evidence, consent and eligibility events. Resolve reviewer NO ACTION references without dropping unrelated attribution.
6. Delete or de-identify first-party application records and Storage objects only after their ownership and retention classification has been verified.
7. Record all active processors, outbound fields/purpose, route, applicable agreement, subprocessors, region, feature state and retention behavior. Obtain supported provider confirmation where available. If a provider does not expose an individual request/receipt, preserve that as a disclosed limitation; never invent confirmation.
8. Inspect and classify the actual operational log sinks. Source review and a zero-result query are bounded evidence, not proof that no other sink exists.
9. Record every backup containing pre-closure data. Do not claim physical backup erasure before provider expiry is known and confirmed. Apply the independent tombstone rule.
10. Reconcile category results and issue a scoped receipt. Do not report full erasure if any mandatory result remains pending, retained, unverified, or failed.

## 5. Restore quarantine and tombstone replay

Every restore from a backup that may predate a closure event must start in quarantine:
- block learner traffic, scheduled jobs, outbound provider calls, billing callbacks and external egress;
- verify backup identity, timestamp, scope, checksum and software/schema compatibility;
- load the independent tombstone sidecar from its separately protected source;
- replay all tombstones newer than the restored snapshot, applying the approved data-category disposition and revoking any restored identity/session/authority state;
- reconcile tombstone count, closure IDs, subject references and affected table/object categories;
- run auth, RLS, foreign-key, payment-link, export-disabled and provider-egress tests;
- keep the environment quarantined on any missing, mismatched, expired, or unverified tombstone;
- release traffic only after an authorized restore-validation receipt is signed.

A successful SQL import alone does not pass this gate. The 18 December 2026 local Supabase restore proved the application-managed logical schema/data can be imported into an isolated local stack, with 17 application tables and RLS enabled on all 17. That dump excludes managed Auth/Storage schemas, Storage object bytes, Edge Function source/config, secrets and project settings; it is not a full-platform restore. The Hostinger account archive passed archive listing/integrity checks, but no Hostinger isolated restore or production restore was performed.

## 6. Approved retention rules to encode (not infer)

The implementation must read the policy values from the approved machine-readable governance contract and refuse unknown/missing values. Current owner-approved rules include:

| Category | Approved rule |
|---|---|
| Consent/learning audit metadata | 90 days after the later of final consent event or verified closure; opaque pseudonymous actor reference; no prompts/transcripts |
| Eligibility reviewer attribution | 90 days from decision event; opaque reviewer reference; reviewer authority revoked immediately |
| Tenant authority events | 365 days after later of last event or verified closure; opaque actor/subject references; grants revoked immediately |
| Closure completion receipts | 365 days |
| Encrypted customer-managed backups | Maximum 30 days |
| Tombstone sidecar | Through expiry of all pre-closure backups plus 30 days |
| Future complete account archive | Maximum 7 days; no current complete learner export is authorized |
| PayPal | Provider cancellation confirmation before local unlinking; transaction/tax retention only as independently required |
| Groq learner inference | Global ZDR required; no batch/file persistence, fine-tuning or LoRA for learner content |
| Cloudflare Workers AI | Standard stateless inference only; no customer-content logging/caching/stateful storage before route approval |
| Platform / external logs | Do not presume the approved maximum is already enforced by the provider; record actual plan and retention evidence |

The approved JSON remains the source of policy truth. This table is a concise implementation checklist, not a new policy approval.

## 7. Required isolated test matrix

Use synthetic accounts and synthetic data only. Tests must not call a real provider, use a real learner account, send real email, cancel a real subscription, or operate against production.

- duplicate closure request: one closure record and one side effect per idempotency key;
- wrong/unverified caller: no transition and no side effect;
- freeze/session revocation occurs before data disposition;
- concurrent workers: only one lease owner advances a transition;
- provider timeout, 429, 5xx, malformed response and ambiguous status: pending/blocked, never complete;
- PayPal cancellation confirmed vs pending: local linkage removed only after provider confirmation;
- reviewer NO ACTION dependency: approved attribution migration is required; no silent data drop;
- cascade/SET NULL behavior: all expected rows are counted and unrelated records remain;
- RLS and tenant isolation: closed subject cannot read/write or retain authority;
- legal hold: only scoped records are held; expiry is reviewed and recorded;
- backup contains pre-closure state: restore quarantine and tombstone replay remove/retain exactly the approved categories before traffic;
- missing or corrupted tombstone sidecar: restore remains quarantined;
- stale worker/retry: no duplicate provider call or repeated deletion side effect;
- receipt generation: reflects completed, pending, retained, unverified and failed categories exactly;
- export gate: all paths remain unavailable to learners while export manifest is incomplete/non-deployable.

## 8. Release gates and explicit non-goals

Do not deploy a closure endpoint or enable self-service deletion until:
- each production/staging FK and data category is re-inventoried against the current schema;
- all retention and legal-hold rules are implemented and tested;
- Auth/session revocation and PayPal adapter tests pass;
- processor routes, agreements, actual account controls, telemetry sinks and deletion semantics are evidenced;
- independent tombstone storage, backup-expiry registry and restore-time replay are implemented and tested;
- all synthetic failure/retry/RLS/tenant-isolation tests pass;
- operators have a reviewed rollback and incident procedure;
- a separate owner-authorized release gate is satisfied.

Account export remains incomplete, non-deployable and unavailable to learners. This specification does not authorize an export control, a deletion button, a production schema migration, an Auth user deletion, a provider deletion request, a PayPal cancellation, a DPA acceptance, a backup restore over production, or a live deployment.

**Current conclusion:** the policy decisions exist, and the Supabase application-schema logical backup now has an isolated restore verification. The end-to-end account-closure workflow, independent tombstone sidecar, restore quarantine/replay, processor completion receipts and production deletion path remain implementation and evidence gaps.

## 9. Cloudflare account-level configuration audit — 18 December 2026

A read-only TinyFish browser audit was completed while signed into the Cloudflare account. No settings, subscriptions, routes, or data were changed.

### Account and plan snapshot
- Account displayed as `Default account`.
- Workers plan: Free, active.
- Observability plan: Free; dashboard displays 0.5 GB ingestion/day and 7-day retention.
- Billing page displayed Workers Free active and a separate R2 Paid subscription renewing 16 January 2027.
- Billable Usage page displayed R2 Data Storage only and $0.00 for the displayed January 2027 billing period. This is a dated dashboard snapshot, not a guarantee of future cost.
- Owner previously confirmed the existing `ham-designstudio-files` R2 bucket is unrelated to Einstein Minds. No Einstein-specific R2 bucket is required by the current production AI adapter.

### Workers AI / AI Gateway
- Workers AI is available on Free. The dashboard displayed 0/10k Neurons used today and no usage in the displayed period.
- The two Cloudflare Workers visible in the account, `winter-lab-9f58` and `restless-queen-0c0b`, each showed zero bindings. Neither displayed a Workers AI binding or Einstein Minds AI route. The production Agent adapter uses the Cloudflare account API directly if enabled; absence of a Worker binding does not by itself prove the server-side Agent flag is off.
- AI Gateway page was empty/uninitialized. No gateways were configured; no AI Gateway logging or caching was configured.
- This account-level review did not read Supabase Edge Function secret values or establish the production `CLOUDFLARE_WORKERS_AI_ENABLED` state. The Agent adapter remains a gated optional integration; Groq remains the primary production inference route. Cloudflare dashboard Neuron usage of zero is a snapshot, not proof that the route is technically impossible or permanently disabled.

### Account observability and external sinks
- Logpush: no jobs configured; page displayed an unavailable/upsell landing.
- OpenTelemetry: no destinations configured.
- Observability Settings showed one dataset named `Agent traces`; no sampling, destination or override was configured and the Enable action was not activated.
- Workers Logs and Workers Traces were disabled on both inspected Workers.
- The Observability Logs page was accessible and showed an HTTP request dataset selector; no external drain was configured.
- The account had no Cloudflare zones/domains, so zone-level log-drain configuration could not be inspected.
- Vectorize and Durable Objects showed no configured namespaces. Cloudflare Agents was not inspected in detail and is explicitly not certified by this audit.
- Cloudflare Observability plan's displayed seven-day retention is the plan-level period; it is not evidence that all Cloudflare product logs, service metadata, or all provider-side records share one retention period.

### DPA / agreement evidence
- Account Home displayed a banner announcing updated Enterprise Subscription Agreement, Self-Serve Subscription Agreement and Privacy Policy terms effective 15 January 2027. This is a notice of future terms, not account-specific acceptance evidence.
- Billing Subscriptions displayed plan/payment details only. No signed DPA, DPA acceptance checkbox, account-specific DPA effective date, or acceptance record was visible in the inspected account pages.
- The current public Cloudflare DPA v6.4 is effective 3 April 2026 and says it forms part of a Main Agreement; the DPA itself becomes effective when the customer signs or the parties otherwise agree to it. Public terms do not prove that this particular account/customer entity is covered or show its DPA Effective Date. The new SSA page found during public review is effective 15 January 2027 and therefore is a future document as of this audit date.
- Cloudflare Workers AI public data-usage policy, last updated 16 October 2026, states standard stateless inference inputs/outputs are not retained after processing/delivery and are not used to train models. The policy separately identifies storage/logging exceptions (R2/KV/Durable Objects/Vectorize, AI Gateway logging/cache, application logs, batch/asynchronous features and uploaded files/adapters) and operational metadata that may be retained.
- Accordingly, the observed empty AI Gateway, no Logpush/OTel destinations, disabled Workers Logs/Traces on the inspected Workers, and no Vectorize/Durable Object namespaces materially reduce visible Cloudflare content-persistence paths. They do not constitute a DPA acceptance record or prove absence of every application/platform log or external sink.

### Provider disposition
- Cloudflare account-level telemetry configuration: inspected for the specific pages above; no configured account Logpush or OpenTelemetry destinations were found.
- DPA applicability / effective acceptance date for the legal entity responsible for Einstein Minds: unverified.
- Supabase Agent optional Cloudflare route activation flag: unverified by this Cloudflare console review.
- Cloudflare Workers AI usage: dashboard showed zero Neuron use for displayed day; no active Workers binding was found. This does not independently establish historical/no usage across the full retention period.
- Individual provider deletion request / receipt: none exists; do not claim provider-held data deletion.
- Groq Global ZDR: independently verified enabled in the signed-in account on 18 December 2026; inference ZDR enabled, Batch off and fine-tuning/LoRA off. Groq DPA terms are publicly available, but account-specific Services Agreement acceptance, contracting entity and DPA effective date remain unverified.

**Disposition:** Cloudflare's visible Workers/Observability configuration is currently lean and no account-level log drains or AI Gateway persistence are configured. However, Cloudflare DPA applicability/acceptance and the production Agent route flag remain unverified. Keep the processor evidence gate open until those account-specific facts are established.

## 10. Groq account-level data controls audit — 18 December 2026

A read-only TinyFish browser audit of the signed-in Groq organization completed on 18 December 2026 (run: `6dcc7e59-9fde-4f87-b3d3-5c5cd4dbd1eb`). No settings, organization membership, model terms, billing, or data were changed.

### Directly observed Data Controls state

- **Global Zero Data Retention: Enabled.** The console toggle was checked/on and displayed: “Enabled – API specific settings are overridden.”
- **Inference API ZDR: Enabled.** The account opted out of input/output logging for system reliability and abuse monitoring.
- **Batch/file persistence: Off.** Batch processing/storage is disabled for the organization.
- **Fine-tuning and LoRA persistence: Off.** Fine-tuning and LoRA storage features are disabled for the organization.
- **Usage metadata:** Groq's documentation states usage metadata is always collected and does not contain customer inputs or outputs. ZDR is not zero-metadata retention.

### Documented retention behavior

Groq's current public “Your Data in GroqCloud” documentation says inference inputs/outputs may otherwise be retained for up to 30 days for reliability and abuse monitoring; batch input/output files may be retained for up to 30 days; and fine-tuning weights and training datasets may be retained until deleted. It describes Global ZDR as disabling input/output retention for reliability/abuse and disabling features that require data persistence. The account UI showed the relevant ZDR and persistence controls in the protective state described above.

### DPA and contractual evidence

- The public Groq Customer Data Processing Addendum states an effective date of **15 October 2025** and says Customer's electronic acceptance of the Groq Services Agreement constitutes Customer's signature to the DPA.
- The current Groq Services Agreement page is publicly available and was last modified **22 June 2026**.
- The account console audit did **not** expose an account-specific Services Agreement acceptance record, timestamp, contracting legal entity, or DPA effective date. Accordingly, the DPA's published effective date is not proof that this specific Einstein Minds customer entity accepted the agreement or that its DPA became effective for this account.
- Two third-party model terms were marked “Acceptance Required”; these are model-specific terms and are not evidence of DPA acceptance.
- Groq Audit Logs were locked behind a plan upgrade, so historical setting changes could not be reviewed.

### Provider disposition

- **Technical data-retention controls:** verified configured as required for the inspected Groq organization at audit time.
- **Historical control-change audit trail:** unavailable on the current plan.
- **Account-specific DPA / Services Agreement acceptance and effective date:** unverified; requires customer-side contract/acceptance evidence or written confirmation from Groq.
- **Provider deletion request/receipt:** not performed and not evidenced. ZDR prevents the covered content-retention paths going forward while enabled; it does not prove historical content deletion, provider backup expiry, or deletion of always-retained usage metadata.

**Disposition:** Groq's live Data Controls now satisfy the owner-approved ZDR and no-persistence configuration check. Keep the contractual evidence gate open until the Services Agreement acceptance and correct contracting entity are evidenced. Do not represent the account as having zero metadata or as having completed historical provider deletion.


## 11. Groq production credential-to-organization match — 18 December 2026

A second read-only console inspection checked the signed-in Groq API Keys page and organization context (TinyFish run: `ff401207-8552-4fea-99e0-779b7eb4cca1`). No key material was revealed, copied, created, rotated, revoked, or modified.

- The signed-in Groq organization is named **Personal**, with one **Default Project** and no team members listed.
- Three API key display entries were present. All are named `Einsteinminds` or `Einsteinminds 1`; none identifies an environment such as production or staging.
- Two entries were last used on 15 December 2026; one was last used on 18 November 2026. The dashboard showed zero calls in the last 24 hours for all three at audit time.
- These labels and timestamps do not map any specific key to the key configured in the production Supabase secret store. The dashboard cannot establish that the production credential is one of these keys or that it belongs to this same Personal organization.

**Disposition:** Groq ZDR configuration is verified for the inspected Personal organization, but its relationship to the actual production inference credential is **unverified**. Do not claim production-path ZDR compliance conclusively until the production secret is safely matched to an organization/key without exposing the secret, or the server-side production connection check returns trusted organization/key ownership metadata. Do not reveal or copy the secret into chat, logs, PR comments, or a browser automation transcript. Do not rotate credentials merely to close this evidence gap.


## 12. Groq contractual framework and owner-confirmed production account linkage — 18 December 2026

The owner confirmed in this conversation that the audited Groq **Personal** organization is the same Groq account used for the Einstein Minds production API connection. This is an owner attestation of account linkage; the production secret was not read or compared, and no key material was exposed.

### Public Services Agreement and DPA mechanics

The current public Groq Services Agreement (last modified 22 June 2026) states that the agreement is between the person or entity agreeing to it and the Groq Contracting Party. It says the Customer agrees by clicking “I agree,” accepting an Order Form, **or using the Cloud Services**. Its defined Effective Date is when the Agreement is entered into, whether by online acceptance, Order Form, or signature. It also defines the DPA as the then-current addendum to the Agreement. See https://console.groq.com/docs/legal/services-agreement.

The public Groq DPA (published effective date 15 October 2025) says it is incorporated into and made part of the Services Agreement. Annex I states that the Customer's electronic acceptance of the Services Agreement constitutes the Customer's signature to the DPA. Therefore the DPA is not dependent on a separate visible DPA checkbox if the Services Agreement was accepted by use, as its text expressly provides. See https://console.groq.com/docs/legal/customer-data-processing-addendum.

The read-only Groq console audit showed Einsteinminds-labelled API key entries with last-used events on 18 November and 15 December 2026. Combined with the owner's account-linkage confirmation and the Services Agreement's express use-based acceptance clause, this supports that the account used GroqCloud under the published agreement **no later than 15 December 2026**. The console did not establish an earlier first-use date or provide a separate acceptance timestamp. No offline negotiated agreement was surfaced; if one exists, the public-form agreement may not be the governing version.

### Contracting party and DPA effective date limits

The public Services Agreement selects the Groq Contracting Party by the Customer's domicile: Groq LLC for Customers outside the EEA, Switzerland, and Saudi Arabia; Groq UK Limited for Customers domiciled in the EEA or Switzerland; Groq Limited for Customers domiciled in Saudi Arabia; or Groq Public Sector, LLC if named on an Order Form. The Groq dashboard label **Personal** is an organization display name, not proof of the Customer's legal name or domicile. Accordingly, the specific contracting Groq entity and Customer legal entity remain to be confirmed against the business's legal domicile/registration or an Order Form. The public DPA's 15 October 2025 publication/effective date is not the customer's account-specific Services Agreement Effective Date; under the public-form mechanics, the DPA is incorporated with that Services Agreement.

### DPA deletion and backup terms relevant to lifecycle proof

DPA Section 10 permits a Customer, prior to or at termination of the Services Agreement, to request deletion of Personal Data in Groq's possession/control as soon as reasonably practicable and within a maximum of **180 days**, except for legally required retention and data archived on backup systems. Backup-archived Personal Data must be securely isolated and protected from further processing, except as required by law. This is a contractual deletion window, not proof that Einstein Minds has submitted a request or that Groq has completed deletion.

### Updated disposition

- **Groq organization-level technical controls:** passed the read-only account check (Global ZDR on; inference ZDR on; Batch and fine-tuning/LoRA persistence off).
- **Production account linkage:** owner-attested to the inspected Personal organization; no secret/key-value matching performed.
- **Public contractual framework:** located and reviewed. The Services Agreement expressly treats use of Cloud Services as acceptance; the DPA is incorporated and electronic acceptance of the Agreement signs the DPA.
- **Use-based acceptance evidence:** account key last-used metadata and owner attestation support use no later than 15 December 2026. The exact first-use / acceptance timestamp and any offline side agreement are not established.
- **Correct legal parties:** customer legal name/domicile and resulting Groq Contracting Party remain unverified from the dashboard.
- **Provider deletion:** no request or completion receipt exists. The contractual 180-day ceiling (subject to its exceptions) does not close the deletion-evidence gate.

No new account settings, keys, data, or contracts were changed or accepted during this review. The owner confirmation is recorded as an attestation, not represented as cryptographic credential matching or legal advice.


## 13. Cloudflare self-serve agreement and DPA incorporation review — 18 December 2026

A fresh review of Cloudflare's public current (pre-15 January 2027) Self-Serve Subscription Agreement and DPA was completed after the read-only account audit.

### Public contract mechanics

- Cloudflare's current Self-Serve Subscription Agreement at https://www.cloudflare.com/terms/ says the agreement governs account-required cloud services and becomes effective when the customer clicks to accept, uses/accesses the services, or otherwise indicates acceptance. It says that if a person enters the agreement on behalf of an Entity, that person represents they have authority to bind that Entity.
- Section 6.1 says that where Customer Content includes covered EU/UK personal data or California personal information, Cloudflare acts as processor/subprocessor and handles that data under the Cloudflare DPA, which is incorporated by reference into the Self-Serve Agreement.
- The current public Cloudflare DPA is v6.4, effective 3 April 2026. It says it forms part of the Main Agreement, but also says its own DPA Effective Date is the date the Customer signed or the parties otherwise agreed to the DPA. See https://www.cloudflare.com/cloudflare-customer-dpa/.
- Cloudflare announced revised SSA/ESA and Privacy Policy terms on 14 December 2026, with the new versions effective 15 January 2027. The revised SSA page is a future-effective version as of this 18 December 2026 audit and is not substituted for the currently effective terms. See https://blog.cloudflare.com/terms-and-privacy-policy-update/ and https://www.cloudflare.com/terms-update/.

### Account-specific evidence and scope boundary

- The 18 December Cloudflare console audit showed a Workers Free subscription and a separate R2 Paid subscription. The existing `ham-designstudio-files` R2 bucket was owner-confirmed as unrelated to Einstein Minds; it is excluded from the Einstein Minds data/backup/deletion scope.
- The inspected Cloudflare account had no configured Cloudflare zones/domains, no AI Gateway, no account Logpush jobs or OpenTelemetry destinations, and no Workers AI binding on the two inspected Workers. The optional production Supabase Agent Cloudflare Workers AI direct-account route activation flag was not inspected and remains unknown.
- No account-specific Main Agreement acceptance event, Customer legal identity, signed DPA, DPA Effective Date, Order Form or offline agreement was surfaced in the inspected dashboard pages.
- Public contract structure establishes a use-based acceptance path for the current Self-Serve Agreement and incorporation-by-reference of the DPA where covered personal-data processing applies. It does **not**, by itself, prove which Customer entity accepted the terms, that the DPA was separately agreed/effective for this account, or that Einstein Minds production data was sent to Cloudflare.
- The new 15 January 2027 SSA/ESA terms have not yet taken effect as of this audit date; the account home banner announcing them is advance notice, not acceptance evidence.

### Updated disposition

- **Public Cloudflare contractual framework:** identified; current Self-Serve Agreement includes use-based acceptance and DPA incorporation by reference for covered personal-data processing.
- **Account acceptance / Customer entity / DPA effective date:** still unverified from account-specific evidence.
- **Einstein Minds Cloudflare processor use:** unverified because the production optional Workers AI route flag and actual route activity were not established. The current account-level audit shows no configured AI Gateway or Workers AI bindings and no visible account telemetry destinations; it does not certify all Cloudflare product-level telemetry or platform records.
- **Deletion request/receipt:** none exists. Do not infer an Einstein Minds provider deletion obligation or completion solely from the public agreement without proving that the relevant Einstein Minds data was processed by this Cloudflare account.

No Cloudflare terms were accepted and no account settings, subscriptions, routes or data were changed during this review.


## 14. Production Cloudflare Workers AI route-gate source inspection — 18 December 2026

A read-only retrieval of the current production Supabase `agent` Edge Function confirmed version **89**, ACTIVE, with JWT verification enabled. The deployed bundle SHA-256 is `f6453024ff2cd157a66155b0c5b46bd67b8c64774f0ebf72c901eac58d3b7c15`. The deployed `agent-tutor-preview` v77 was previously observed with the same bundle SHA-256.

### Source-level route conditions

The deployed Agent source reads the following runtime secrets/environment values for the general Cloudflare Workers AI route:
- `EINSTEIN_GPU_ENABLED`
- `EINSTEIN_GPU_FREE_PLAN_CONFIRMED`
- `EINSTEIN_GPU_BENCHMARK_APPROVED`
- `EINSTEIN_GPU_PILOT_ENABLED`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_AI_API_TOKEN`
- `EINSTEIN_GPU_MODEL`

The shared source configuration resolver permits general readiness only when the enable flag is true, the Free-plan confirmation is true, the account ID is valid, an API token is present, the model is allowlisted, and benchmark approval is true. In administrator pilot mode (pilot true and benchmark approval false), the configuration is available only to the trusted administrator. The main Agent explicitly chooses Cloudflare for an eligible tutor task only when `gpuConfig.enabled && !gpuConfig.pilot`; otherwise it keeps Groq as the active provider. The explicit pilot/benchmark commands are separately administrator-gated and use synthetic cases.

This code inspection proves the source-level guard and that the learner route is fail-closed when any required general-availability condition is not met. It does **not** reveal the current production values of the secrets above. No Supabase secret value was read, copied, or changed, and no Cloudflare inference request was made in this audit.

### Updated disposition

- **Cloudflare production route implementation:** guarded and optional in deployed Agent v89; Groq remains the fallback/primary provider when the general Cloudflare gates do not all pass.
- **Current runtime flag values and actual route activation:** unverified. Do not claim Cloudflare is either active or definitively disabled in production based solely on source code.
- **Cloudflare account-level configuration:** no AI Gateway, Logpush jobs, OTel destinations, or Workers AI bindings were observed in the audited Cloudflare account. The direct account API adapter does not require a Worker binding.
- **Customer DPA applicability:** depends on actual Cloudflare processing of covered personal data. No production route activity or account-specific DPA acceptance/effective date was evidenced.

No production secret, source deployment, feature flag, request route, or account setting was changed.


## 15. Groq organization legal identity / domicile review — 18 December 2026

A final read-only inspection of the signed-in Groq console checked Settings → Organization → General, Settings → Profile, and Settings → Team (TinyFish run: `33f1b4c2-967c-4473-98c3-31e8ba0fd550`). Billing, payment methods, invoices, balances, API keys and financial detail pages were not opened.

- Organization General displays only the organization label **Personal** and an organization ID; no legal Customer name, country, domicile, billing entity or registered-office address is exposed.
- Profile displays an individual name/email and a developer-news toggle only; no legal entity or domicile.
- Team shows one owner and no additional contracting-entity context.

**Disposition:** the public Groq agreement's use-based acceptance mechanism and DPA incorporation are documented, and production account linkage is owner-attested. However, the Groq Contracting Party cannot be identified from the console because the Customer legal identity/domicile is not exposed. Leave the exact contracting-entity field open until matched against the legal entity and domicile of the Customer that owns Einstein Minds or an Order Form/offline agreement. Do not infer the contracting party from the user's browser location, organization display label, or email address.

No billing/financial details, credential material, or provider settings were accessed or changed.
