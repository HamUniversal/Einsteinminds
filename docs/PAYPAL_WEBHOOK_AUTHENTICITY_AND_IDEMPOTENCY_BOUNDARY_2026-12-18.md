# PayPal webhook authenticity and idempotency boundary — 18 December 2026

## Verified production baseline

- The production webhook is `supabase/functions/paypal-webhook/index.ts`.
- It validates PayPal transmission headers through PayPal's `/v1/notifications/verify-webhook-signature` endpoint.
- The production table `public.paypal_webhook_events` has `event_id` as its primary key, which provides a unique event identifier.
- The handler previously queried that event ledger and returned `Already processed` **before** verifying the incoming signature. This ordering has been reversed in this draft: signature verification now occurs before any event-ledger lookup, duplicate acknowledgment, or business-event processing.
- A regression test protects that ordering and the full release validator requires both the source and test.

## Important residual limitation

The existing handler still applies subscription/payment-state updates before inserting the event ID into the ledger. Two concurrent deliveries of the same event can therefore both pass the initial lookup and perform those updates before one insert encounters the unique key.

The current handler's database operations are primarily state-setting upserts/updates and its subscription lookup is against PayPal's current state. That is a useful mitigation, but it is **not** a proof of atomic exactly-once processing or a transactional outbox.

Eliminating the concurrent-delivery window requires a durable claim/lease and business update to be coordinated transactionally (for example, a transaction-backed RPC and a replay-safe event state machine). The currently approved lifecycle baseline does not authorize a production schema migration. This draft therefore does not add tables, columns, RPCs, leases, retries, or external side effects. Keep the residual concurrency risk explicitly open until a separate owner-approved design permits the needed persistence layer.

## Safety and release state

- Source and regression-test change only.
- No production Edge Function was deployed.
- No production database/schema/data was changed.
- No PayPal setting, webhook registration, subscription, refund, cancellation, or payment was changed.
- This draft does not establish a full webhook idempotency guarantee and must not be used as authorization to merge or deploy while the production main-branch release gate remains absent.
