-- Resume a prepared Auth-deletion target safely after a worker crash before subject detachment.
BEGIN;

CREATE OR REPLACE FUNCTION public.prepare_account_auth_deletion_v1(p_closure_id text)
RETURNS TABLE(auth_user_id uuid,auth_user_sha256 text,already_deleted boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_closure private.account_closure_operations%rowtype;
  v_subject private.account_subject_refs%rowtype;
  v_user_id uuid;
  v_hash text;
  v_email text;
  v_confirmed_at timestamptz;
  v_state text;
BEGIN
  SELECT * INTO v_closure
  FROM private.account_closure_operations
  WHERE closure_id=p_closure_id
  FOR UPDATE;
  IF NOT FOUND OR v_closure.state<>'closed_with_receipt'
    OR NOT EXISTS (
      SELECT 1 FROM private.account_closure_completion_receipts r
      WHERE r.closure_id=p_closure_id
    ) THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='verified_closure_receipt_required_before_auth_deletion';
  END IF;

  SELECT * INTO v_subject
  FROM private.account_subject_refs
  WHERE subject_ref=v_closure.subject_ref
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='account_subject_reference_missing';
  END IF;

  SELECT t.auth_user_id,t.auth_user_sha256,t.state
  INTO v_user_id,v_hash,v_state
  FROM private.account_closure_auth_deletion_targets t
  WHERE t.closure_id=p_closure_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_state='deleted' THEN
      auth_user_id:=NULL;
      auth_user_sha256:=v_hash;
      already_deleted:=true;
      RETURN NEXT;
      RETURN;
    END IF;

    IF v_state<>'pending' OR v_user_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='prepared_auth_deletion_target_invalid';
    END IF;

    IF v_subject.binding_state='active' THEN
      IF v_subject.auth_user_id IS DISTINCT FROM v_user_id THEN
        RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='prepared_auth_target_subject_mismatch';
      END IF;
      SELECT u.email,u.email_confirmed_at
      INTO v_email,v_confirmed_at
      FROM auth.users u
      WHERE u.id=v_user_id;
      IF NOT FOUND OR lower(coalesce(v_email,'')) NOT LIKE '%@example.invalid'
        OR v_confirmed_at IS NULL THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='synthetic_staging_identity_required';
      END IF;
    ELSIF v_subject.binding_state='detached' THEN
      IF v_subject.auth_user_id IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='detached_auth_subject_still_bound';
      END IF;
    ELSE
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='account_subject_binding_state_invalid';
    END IF;

    -- A pending prepared target is valid while the subject is either active
    -- (detachment not yet committed) or detached (ready for Auth deletion).
    -- The worker can now resume after a crash between these two durable steps.
    auth_user_id:=v_user_id;
    auth_user_sha256:=v_hash;
    already_deleted:=false;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_subject.binding_state<>'active' OR v_subject.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='active_synthetic_subject_binding_required';
  END IF;
  v_user_id:=v_subject.auth_user_id;
  SELECT u.email,u.email_confirmed_at
  INTO v_email,v_confirmed_at
  FROM auth.users u
  WHERE u.id=v_user_id;
  IF NOT FOUND OR lower(coalesce(v_email,'')) NOT LIKE '%@example.invalid'
    OR v_confirmed_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='synthetic_staging_identity_required';
  END IF;
  v_hash:=encode(extensions.digest(convert_to(v_user_id::text,'UTF8'),'sha256'),'hex');
  INSERT INTO private.account_closure_auth_deletion_targets(
    closure_id,auth_user_id,auth_user_sha256,state
  ) VALUES (p_closure_id,v_user_id,v_hash,'pending');

  auth_user_id:=v_user_id;
  auth_user_sha256:=v_hash;
  already_deleted:=false;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_account_auth_deletion_v1(text)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_account_auth_deletion_v1(text)
TO service_role;

COMMIT;
