-- Bind generic outbox enqueue to immutable R42 work-payload envelopes.
BEGIN;

CREATE OR REPLACE FUNCTION public.enqueue_account_closure_task_v1(
  p_closure_id text,
  p_category_key text,
  p_destination text,
  p_idempotency_key_hash text,
  p_payload_ref text,
  p_max_attempts integer DEFAULT 5
)
RETURNS TABLE(outbox_id text,duplicate boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_row private.account_closure_operations%rowtype;
  v_payload private.account_closure_work_payloads%rowtype;
  v_id text;
BEGIN
  IF p_closure_id IS NULL OR p_closure_id !~ '^clo_[A-Za-z0-9_-]{12,96}$'
    OR p_category_key IS NULL OR p_category_key !~ '^[a-z][a-z0-9_]{0,63}$'
    OR p_idempotency_key_hash IS NULL OR p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    OR p_payload_ref IS NULL OR p_payload_ref !~ '^wrk_[A-Za-z0-9_-]{12,96}$'
    OR p_destination NOT IN (
      'paypal_subscription_cancel','processor_disposition','log_disposition',
      'backup_inventory','tombstone_publish'
    )
    OR p_max_attempts IS NULL OR p_max_attempts NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='invalid_closure_outbox_task';
  END IF;

  SELECT * INTO v_row
  FROM private.account_closure_operations
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0002', MESSAGE='closure_not_found';
  END IF;
  IF v_row.state IN ('closed_with_receipt','failed','cancelled') THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='closure_outbox_is_terminal';
  END IF;

  SELECT * INTO v_payload
  FROM private.account_closure_work_payloads
  WHERE payload_ref=p_payload_ref
    AND closure_id=p_closure_id
    AND category_key=p_category_key
    AND destination=p_destination;
  IF NOT FOUND
    OR v_payload.payload_sha256 <>
      encode(extensions.digest(convert_to(v_payload.payload_body::text,'UTF8'),'sha256'),'hex') THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='immutable_closure_work_payload_required';
  END IF;

  SELECT o.outbox_id INTO v_id
  FROM private.account_closure_outbox o
  WHERE o.closure_id=p_closure_id
    AND o.destination=p_destination
    AND o.idempotency_key_hash=p_idempotency_key_hash;
  IF FOUND THEN
    outbox_id:=v_id;
    duplicate:=true;
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO private.account_closure_outbox(
    closure_id,subject_ref,category_key,destination,
    idempotency_key_hash,payload_ref,max_attempts
  ) VALUES (
    p_closure_id,v_row.subject_ref,p_category_key,p_destination,
    p_idempotency_key_hash,p_payload_ref,p_max_attempts
  ) RETURNING private.account_closure_outbox.outbox_id INTO outbox_id;

  duplicate:=false;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_account_closure_task_v1(text,text,text,text,text,integer)
TO service_role;

COMMIT;
