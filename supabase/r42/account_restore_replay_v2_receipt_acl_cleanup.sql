-- Remove the legacy direct-write path to restore tombstone replay receipts.
-- The v2 finalizer is the only permitted writer after verified postconditions.
BEGIN;

REVOKE INSERT ON private.account_restore_tombstone_replays FROM service_role;

COMMIT;
