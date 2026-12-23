-- Closure-scoped R42 outbox claim to prevent one worker invocation leasing another closure's work.
BEGIN;

CREATE OR REPLACE FUNCTION public.claim_account_closure_outbox_for_closure_v1(
  p_closure_id text,
  p_worker_ref text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF private.account_closure_outbox
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_outbox%rowtype;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_worker_ref IS NULL OR p_worker_ref !~ '^worker_[A-Za-z0-9_-]{12,96}$'
    OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 5 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_scoped_outbox_lease';
  END IF;

  UPDATE private.account_closure_outbox
  SET state='failed',lease_owner=NULL,lease_expires_at=NULL,
      last_error_code='lease_expired_max_attempts',
      version=version+1,updated_at=clock_timestamp()
  WHERE closure_id=p_closure_id AND state='leased'
    AND lease_expires_at<=clock_timestamp() AND attempts>=max_attempts;

  SELECT * INTO v_row
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id
    AND (
      (o.state IN ('pending','retryable_failure') AND o.next_attempt_at<=clock_timestamp())
      OR (o.state='leased' AND o.lease_expires_at<=clock_timestamp())
    )
    AND o.attempts<o.max_attempts
  ORDER BY o.next_attempt_at,o.created_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN RETURN; END IF;

  UPDATE private.account_closure_outbox
  SET state='leased',attempts=attempts+1,version=version+1,
      lease_owner=p_worker_ref,
      lease_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),
      updated_at=clock_timestamp()
  WHERE outbox_id=v_row.outbox_id
  RETURNING * INTO v_row;

  RETURN NEXT v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_account_closure_outbox_for_closure_v1(text,text,integer)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_account_closure_outbox_for_closure_v1(text,text,integer)
TO service_role;

COMMIT;
