# R42 Learning-Record Deletion v1

**Status:** Source-tracked implementation candidate; local-CI validation required. Not a complete account-erasure workflow or retention approval.  
**Date:** 13 December 2026  
**Implementation:** `supabase/r42/learning_record_deletion.sql` and the authenticated `learning-record` Edge Function.

## Scope

The operation is deliberately narrow. It deletes only rows owned by the requesting account from:

- `public.learning_assessment_sessions`
- `public.learning_evidence_events`

When the latest consent decision is still `granted`, it appends one `withdrawn` decision before deleting those rows. Existing consent decisions remain append-only. Replaying the same request must not create a second withdrawal. The result reports counts for the two deleted tables and whether consent audit history remains.

The Edge Function authenticates the caller, requires the exact confirmation phrase and a UUID idempotency key, permits that header through browser CORS preflight, reloads the Auth account, blocks future R42 collection through trusted `app_metadata`, and only then invokes the service-only RPC. The RPC independently checks that the trusted deletion block is already set.

## Authorization and transaction safety

- The database RPC is `SECURITY DEFINER` with an empty `search_path`.
- `EXECUTE` is revoked from `PUBLIC`, `anon` and `authenticated`; it is granted only to `service_role`.
- The routine locks the learner's assessment sessions and Auth row before inspecting consent and deleting rows. It follows the same session-then-Auth lock ordering used by assessment completion.
- The user ID comes from the Edge Function's verified JWT, not a client-supplied actor field.
- If the access block succeeds but the database deletion fails, the API reports an incomplete operation and keeps future collection blocked.

## Explicit exclusions

This RPC does **not** delete or prove disposition of:

- Ask threads, user workspace state or uploaded objects.
- Derived data outside the two named R42 tables.
- Downloaded or previously generated exports.
- Browser, application, database or provider logs.
- Caches, replicas, snapshots or backups.
- Data already processed or retained by AI and other downstream providers.
- Institutional projections, records in another tenant system, or third-party copies.

No retention duration or backup-expiry claim is introduced here. Those items require separate source inventories, processor verification, approved policy and tested workflows. Consent withdrawal is not the same as deletion, and this narrow R42 action is not a substitute for a future account-closure/deletion orchestration.

## Required local-CI acceptance

The isolated local Supabase lifecycle must prove:

1. `anon` and `authenticated` cannot execute the RPC; `service_role` can.
2. Calling the RPC before the trusted deletion block is set fails.
3. A missing or incorrect confirmation phrase fails before access is blocked.
4. A valid owner request blocks future collection, appends withdrawal when required, and removes only that owner's sessions and evidence.
5. Another account's rows remain unchanged.
6. Replaying the same idempotency key does not append another withdrawal or delete another account's rows.
7. The consent audit remains available after the two data tables are cleared.
8. The API response names the narrow deletion scope and does not claim full account erasure.

**Release boundary:** This is source and disposable-local-CI work only. Do not apply a hosted migration, deploy a function, enable R42, change production data, or represent this routine as complete cross-system deletion based on these tests.
