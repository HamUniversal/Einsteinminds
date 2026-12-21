-- Bring hosted R42 staging into parity with the reviewed v1 source hardening.
-- This legacy RPC accepted a caller-asserted disposition_applied boolean.
-- V2 replay receipts must be written only after verified Auth and category postconditions.
BEGIN;

DROP FUNCTION IF EXISTS public.record_account_restore_tombstone_replay_v1(
  text,text,text,bigint,boolean,text
);

COMMIT;
