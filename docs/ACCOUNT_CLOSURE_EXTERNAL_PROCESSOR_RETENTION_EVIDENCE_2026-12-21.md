# External processor retention evidence for R42 account closure — 21 December 2026

**Scope:** public policy/API review for the external AI, edge logging and billing processors identified by the R42 architecture.
**Account-specific verification:** not completed. No Groq, Cloudflare or PayPal user-console settings, credentials, project-level logs, subscription records or personal data were accessed or changed.
**Status:** provider-policy evidence only. The R42 outbox has no production provider adapters and must not infer per-learner deletion from policy pages.

## GroqCloud inference

The current Groq "Your Data" documentation distinguishes always-retained usage metadata from customer prompts/outputs. It says inference request customer data is not retained by default, except where a persistence feature requires it or for system-reliability/abuse investigation. The documented temporary reliability/abuse logs may be retained for up to 30 days, unless law requires longer. It also says all customers may enable Zero Data Retention (ZDR); when ZDR is enabled, Groq says it will not retain customer data for reliability/abuse monitoring and persistence-requiring features are disabled.

The public Services Agreement similarly says Groq may process Inputs/Outputs as necessary to provide services, comply with law, maintain reliability, or check AUP compliance; eligible customers can enable ZDR to prevent access for the latter reliability/AUP purposes. Its DPA describes retention as the time needed for processing purposes unless law requires longer.

**R42 interpretation:**
- Do not assume ZDR is enabled from prior informal screenshots or from public product availability. Require a current, timestamped account-level Data Controls read-back and organization-level scope evidence.
- Confirm batch, files, fine-tuning and LoRA/persistent features are disabled for the Einstein Minds organization before asserting inference-only ZDR.
- Record usage metadata separately from customer content. Public policy says usage metadata is always retained and excludes customer inputs/outputs; do not describe it as an individual prompt archive.
- A 30-day reliability/abuse retention period is the provider's published maximum without ZDR, not proof that any particular learner's data was retained or erased.
- No customer-specific deletion receipt or account-specific ZDR state was verified in this review.

Official references:
- https://console.groq.com/docs/your-data
- https://console.groq.com/settings/data-controls
- https://console.groq.com/docs/legal/services-agreement
- https://console.groq.com/docs/legal/customer-data-processing-addendum
- https://trust.groq.com/faq

## Cloudflare Workers Logs / Observability

Cloudflare's Workers Logs documentation, updated 16 December 2026, says logs are stored in the Cloudflare account, include invocation logs, custom logs, errors and uncaught exceptions, and can be exported through OpenTelemetry, Logpush or Tail Workers. It lists a maximum log-retention period of 7 days. The same page states that sampling defaults to 100% when unspecified, new Workers have observability enabled by default, and query-string redaction is a configurable option. It documents log persistence as enabled by default when the logs configuration is used, unless configured to export only to destinations.

The page also states that Workers Logs pricing/storage applies at account level and data location follows the account Customer Metadata Boundary when configured; otherwise logs may be stored in Cloudflare core data centers globally.

**R42 interpretation:**
- Treat the seven-day maximum as a published product boundary, not proof of the user's actual current settings or exact per-object expiry.
- Verify each Worker configuration's `observability.enabled`, sampling rate, invocation logs, persist/destinations, and `redact_query_string`. Confirm whether Logpush/OpenTelemetry destinations create separate retention copies.
- The default 100% sampling and optional query-string redaction make it especially important to avoid learner prompts, URL parameters, tokens and direct identifiers in application-generated logs.
- Account-level logs may be shared across invocations and tenants. Do not delete or clear shared logs to satisfy one learner; use provider expiry or a provider-supported scoped deletion operation with independent evidence.
- This review did not inspect the Cloudflare account's current Worker settings, customer metadata boundary, Logpush destinations, DPA acceptance or per-account retention evidence.

Official references:
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://www.cloudflare.com/cloudflare-customer-dpa/

## PayPal subscription cancellation

PayPal's current subscription API documents an authenticated cancellation endpoint and supports both immediate cancellation and cancellation at the end of the billing period. Its subscription webhook documentation lists `BILLING.SUBSCRIPTION.CANCELLED` as the event triggered by cancellation.

**R42 interpretation:**
- The cancellation adapter must use the account's verified subscription ID, the approved cancellation mode, and a server-side OAuth credential with least-privilege read/write scopes.
- Persist the API response and reconcile status using PayPal's subscription details endpoint and/or verified webhook. A client-side/local database update is not provider confirmation.
- Do not treat cancellation as a refund. Preserve the local linkage until provider status is confirmed, as required by the lifecycle policy.
- No PayPal cancellation was called, no live subscription was inspected, and no account-specific webhook/cancellation receipt was produced during this review.

Official references:
- https://developer.paypal.com/api/subscriptions/v1
- https://developer.paypal.com/api/usage-based-billing/v1/cancelsubscription/
- https://developer.paypal.com/subscriptions/webhooks

## Release gate summary

| Provider/source | Public policy boundary | Required account-specific proof still missing |
|---|---|---|
| Groq inference | No customer-content retention by default; up to 30 days for reliability/abuse logs without ZDR; ZDR toggle available. | Current ZDR read-back, persistence-feature disablement, organization scope, agreement/DPA acceptance, and any per-subject deletion/retention evidence. |
| Cloudflare Workers Logs | Maximum 7 days; sampling defaults to 100% when unspecified; observability enabled by default on newly created Workers; query-string redaction configurable. | Actual Worker configuration, plan/retention behavior, log destinations, data-boundary setting, DPA acceptance and independent expiry/deletion evidence. |
| PayPal subscriptions | Authenticated cancel API with immediate/end-of-period mode; cancellation webhook event documented. | Verified subscription mapping, production adapter, selected cancellation mode, live API result, webhook/status reconciliation and immutable receipt. |

These policy facts do not complete the external processor category. Until the account-specific configuration, data flow, and provider responses are independently verified, the relevant closure dispositions remain blocked/retryable and the account cannot receive a full-erasure completion receipt.
