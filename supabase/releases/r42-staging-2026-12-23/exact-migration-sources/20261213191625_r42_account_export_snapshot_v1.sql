-- Single-command, owner-scoped account-export preview snapshot.
-- SECURITY INVOKER requires the caller to hold the narrow grants for these tables.
-- STABLE makes all internal SELECTs use the calling command's MVCC snapshot.
-- The private schema remains unexposed to the Supabase Data API.
CREATE OR REPLACE FUNCTION public.account_export_snapshot_v1(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_sources jsonb;
  v_query_limit constant integer := 5001;
  v_max_rows constant integer := 5000;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A verified account owner is required'
      USING ERRCODE = '22023';
  END IF;

  -- All mapped source collections are read inside this single SELECT statement.
  SELECT jsonb_build_object(
    'profile', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, display_name, created_at
          FROM public.profiles WHERE id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'cloud_workspace', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.user_id)
        FROM (
          SELECT user_id, state, created_at, updated_at
          FROM public.user_workspaces WHERE user_id = p_user_id
          ORDER BY user_id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'ask_usage', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.user_id, rows.usage_date)
        FROM (
          SELECT user_id, usage_date, prompts_used, updated_at
          FROM private.ask_usage_daily WHERE user_id = p_user_id
          ORDER BY user_id, usage_date LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'entitlements', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.user_id)
        FROM (
          SELECT user_id, plan_key, billing_cycle, status, starts_at,
                 expires_at, source, note, updated_at
          FROM public.user_entitlements WHERE user_id = p_user_id
          ORDER BY user_id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'paypal_subscription_metadata', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, user_id, paypal_subscription_id, paypal_plan_id, plan_key,
                 status, payer_email, next_billing_time, last_payment_at,
                 payment_status, cancel_requested_at, created_at, updated_at
          FROM public.paypal_subscriptions WHERE user_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'institutional_access_request', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, user_id, organization_name, contact_email, contact_role,
                 estimated_seats, message, consent_to_contact, status, created_at
          FROM public.institutional_access_requests WHERE user_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'provider_directory_submission', jsonb_build_object(
      'records', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, owner_id, display_name, provider_type, website, biography,
                 languages, subjects, learning_stages, status, note,
                 reviewed_at, created_at, updated_at
          FROM public.provider_directory_submissions WHERE owner_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    ),
    'resource_contribution_submission', jsonb_build_object(
      'submissions', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT id, contributor_id, name, status, records, record_count,
                 note, reviewed_at, created_at, updated_at
          FROM public.resource_contribution_submissions WHERE contributor_id = p_user_id
          ORDER BY id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb),
      'items', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.submission_id, rows.resource_id, rows.category_id)
        FROM (
          SELECT child.submission_id, child.resource_id, child.category_id,
                 child.created_resource, child.created_category_link, child.created_at
          FROM public.resource_contribution_items AS child
          WHERE child.submission_id IN (
            SELECT parent.id
            FROM public.resource_contribution_submissions AS parent
            WHERE parent.contributor_id = p_user_id
          )
          ORDER BY child.submission_id, child.resource_id, child.category_id
          LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb),
      'audit', COALESCE((
        SELECT jsonb_agg(to_jsonb(rows) ORDER BY rows.id)
        FROM (
          SELECT audit.id, audit.submission_id, audit.action,
                 audit.affected_count, audit.created_at
          FROM public.resource_contribution_audit AS audit
          WHERE audit.submission_id IN (
            SELECT parent.id
            FROM public.resource_contribution_submissions AS parent
            WHERE parent.contributor_id = p_user_id
          )
          ORDER BY audit.id LIMIT v_query_limit
        ) AS rows
      ), '[]'::jsonb)
    )
  ) INTO v_sources;

  -- Never return a silently truncated category: overflow invalidates the snapshot.
  IF jsonb_array_length(v_sources->'profile'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'cloud_workspace'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'ask_usage'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'entitlements'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'paypal_subscription_metadata'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'institutional_access_request'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'provider_directory_submission'->'records') > v_max_rows
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'submissions') > v_max_rows
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'items') > v_max_rows
    OR jsonb_array_length(v_sources->'resource_contribution_submission'->'audit') > v_max_rows THEN
    RAISE EXCEPTION 'Account export snapshot exceeds the per-collection row limit'
      USING ERRCODE = '54000';
  END IF;

  RETURN jsonb_build_object(
    'snapshot', jsonb_build_object(
      'owner_subject', p_user_id::text,
      'captured_at', statement_timestamp(),
      'consistency', 'postgres_stable_function_statement_snapshot'
    ),
    'sources', v_sources
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.account_export_snapshot_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.account_export_snapshot_v1(uuid)
  TO service_role;

COMMENT ON FUNCTION public.account_export_snapshot_v1(uuid) IS
  'Single STABLE server-only account export snapshot. SECURITY INVOKER, verified owner-scoped, unexposed private schema, 5,000 rows maximum per collection; excludes browser-device state.';
