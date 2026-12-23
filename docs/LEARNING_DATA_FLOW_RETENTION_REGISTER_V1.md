# Learning Data Flow and Retention Register v1

**Status:** Partial engineering inventory; not a retention approval or legal determination.  
**Version:** 1.0.0  
**As of:** 13 December 2026  
**Machine-readable register:** `governance/learning-data-flow-register-v1.json`  
**Schema:** `schemas/learning-data-flow-register-v1.schema.json`

## 1. Decision

Einstein Minds will maintain a versioned register for each data flow, not a single generic privacy statement. Each flow must identify the source, destination, data classes, purpose, authority boundary, tenant boundary, third-party processing, retention rule and deletion coverage.

This first inventory distinguishes production-current behavior from R42 staging, source-only contracts and integrations that do not yet exist. It is deliberately marked `partial`. It does **not** assign retention periods where the actual policy, contract or backup lifecycle has not been verified.

## 2. Data classification

| Class | Examples | Minimum handling rule |
|---|---|---|
| Public/reference | Published resource metadata, public domain-pack descriptions | Preserve source and licence provenance; avoid implying endorsement |
| Operational | Request IDs, status, security and diagnostic metadata | Minimize, redact, restrict and set a verified log schedule |
| Account/identity | Auth principal, account contact and authentication state | Keep in identity boundary; do not reuse as portable learner identity |
| Learner workspace/content | Ask threads, user prompts, tutor state and submitted work | Treat as learner content; purpose-limit model and support access |
| Learning evidence | Concept references, assessment outcomes, support/independence and timestamps | Optional, consent/purpose-gated, provenance-rich and subject to a specific retention schedule |
| Consent/authority | Consent decisions, notice/policy versions, eligibility and verified relationship references | Separate append-only decisions from role/relationship grants; least-privilege access |

Do not add disability, health, biometric, precise location, family or other sensitive-trait inference to the learning record as a convenience feature. If a legitimate future use case requires additional categories, it needs a separate purpose, necessity and risk review.

## 3. Current flow register

The machine-readable register tracks twelve flows. Their important distinctions are:

| Flow | Verified state | Boundary / issue |
|---|---|---|
| Supabase Auth identity | Production current | Authenticates a user; does not establish a tenant role |
| User workspace and Ask threads | Production current | User-owned workspace; not a cross-institution learner record |
| Tutor/model request | Production current | Server-side Agent with configured AI provider; vendor retention and logging need inventory |
| Resource discovery | Production current | Directory/search metadata; query logging and personalization need review |
| Institutional access requests | Production current | Request/contact workflow only; not a verified tenant or roster |
| R42 evidence and assessment sessions | Staging only | In isolated staging, all 18 existing evidence events are now linked to their exact same-learner prior self-consent grant; `learning-record` v18 exposes the event reference. No production collection; tenant scope and canonical competency mapping remain missing |
| R42 consent and eligibility ledgers | Staging only | Current path is self-only; no guardian authority flow |
| R42 tenant authority foundation | Staging only | Six private server-only tables; empty and not connected to a provisioning or request-authorization service |
| Domain-pack schemas/manifests | Source only | Not published as production curriculum or learner evidence |
| Institutional interoperability adapters | Not implemented | LTI, OneRoster, CASE, Caliper and credential exchange are future gates |
| Workspace export and backup | Production current | Existing owner flows are not a complete platform/learner-record export |
| Operational telemetry | Production current | Exact sinks, fields, access and retention need a read-only inventory |

### R42 production boundary

The root production frontend continues to set `EM_R42_LEARNING_RECORDS_ENABLED = false`. The R42 evidence, assessment, consent and eligibility work described here is staging/source scope, not production learner-record collection. Do not enable it or present it as a production capability through this architecture change. The institutional tenant-authority tables are also isolated-staging only, remain empty, and are not wired into the production application.

## 4. Retention schedule: no invented durations

The register deliberately uses `not_verified`, `not_approved` or `future_design` states and leaves `duration`, `trigger` and `policyRef` null where an approved rule has not been evidenced.

Before a data flow can move to a learner/institution pilot, an approved schedule must specify:

- Data category and exact fields covered.
- Applicable purpose and jurisdiction(s).
- Retention trigger (for example account closure, relationship end, consent withdrawal, last activity, record supersession or contract end).
- Retention duration and calculation rule.
- Automated disposition action and accountable owner.
- Exceptions, legal holds and their review/expiry controls.
- Primary database, derived projections, object storage, caches, exports, operational logs, backups and each downstream processor.
- Deletion/expiry verification, backup expiry evidence and a user-facing completion/limitation receipt.
- Audit events retained after deletion, their separate purpose and their own approved duration.

A retention period must not be inferred from a database default, vendor default, subscription period, consent ledger sequence, or a convenient engineering TTL. No data category is "keep forever" by default. Until its schedule is approved, the relevant optional processing remains gated.

## 5. Purpose and minimization rules

1. Ordinary Ask/Tutor operation and optional longitudinal learning evidence are separate purposes.
2. A model request receives only the bounded context needed to answer the current request. Do not send a full learner record, all threads, institutional roster or unrelated profile fields by default.
3. A model-generated answer, confidence estimate or support classification is not a verified achievement or credential.
4. Do not use learning data for behavioural advertising, unrelated model training, cross-tenant profiling or partner monetization.
5. Institution connectors receive only the fields required for their named operation and tenant. Roster import is not blanket access to learner content; grade passback requires its own scope, idempotency and audit.
6. Resource catalogue data and a learner's private workspace/evidence must remain separate.
7. Support and platform operators have no standing content access. Any emergency access is separately approved, time-limited and audited.
8. Do not persist raw prompts, answers or documents as evidence by default. If a work sample is genuinely needed, store it in a separate protected object boundary with its own purpose, access and deletion schedule.

## 6. Lifecycle and deletion model

A complete lifecycle follows:

```text
Collect -> Validate identity/authority/purpose -> Minimize -> Process
   -> Store only when authorized -> Derive with provenance -> Share only by scope
   -> Review/Correct -> Export on authorized request -> Withdraw/Restrict
   -> Delete/Expire -> Verify replicas, backups and processors -> Retain only approved audit
```

Treat these operations as separate:
- **Consent withdrawal:** stops future purpose processing and new access; it is not itself proof that existing data has been erased.
- **Access restriction:** blocks reads/writes while a relationship, eligibility or authority conflict is resolved.
- **Correction:** corrects or supplements inaccurate data without silently changing an immutable evidence history. The record must show the correction and what it supersedes.
- **Export:** returns only the requesting subject's authorized scope, including metadata needed to interpret versions and provenance.
- **Deletion:** removes or irreversibly de-identifies records and derived state according to the approved schedule, with explicitly documented exceptions.
- **Account closure:** reconciles Auth, workspace, evidence, consent, exports and downstream processors; one table's foreign-key cascade is not proof of complete deletion.
- **Backup expiry:** documents when inaccessible backup copies age out; do not claim immediate backup erasure unless verified.

The current R42 staging deletion endpoint has a scoped learner-record operation and retains a consent audit trail by design. That does not prove that every workspace, log, processor, export and backup has been reconciled. The production app does not thereby have a complete cross-system learner-data deletion workflow.

## 7. Audit and operational controls

Every future data-flow entry must have an accountable owner and review date. Operational logs should capture correlation/request IDs, action, outcome, principal reference, tenant scope, policy version and failure class where appropriate—not raw prompts, answer text, access tokens or secrets. Before relying on this rule, inspect each real log sink and verify actual emitted fields.

Audit records must not become a hidden duplicate learner transcript. Keep access/audit metadata separated from educational evidence and apply a distinct approved retention schedule.

## 8. Release gates

No institutional or longitudinal learner-data pilot can proceed until:

1. The register is complete for the actual production and staging systems.
2. Every flow has an approved purpose and data owner.
3. Retention durations and triggers are approved for each data class and jurisdiction.
4. Provider/subprocessor processing and deletion terms are checked.
5. Export, correction, withdrawal, restriction, deletion and backup-expiry drills pass with synthetic identities.
6. Tenant isolation and guardian/learner authority paths pass negative tests.
7. R42-to-universal evidence mapping has no silent loss of consent, tenant or provenance fields.
8. Product/legal/privacy/security review and separate release approval are documented.

**No retention duration has been invented in v1.** This is a deliberate release hold, not a blank permission to retain records indefinitely.
