-- CI-only SECURITY DEFINER function fixtures.
-- These small stubs reproduce the exact R42 RPC signatures in an isolated
-- Supabase local stack; they are never deployed to hosted environments.

CREATE SCHEMA IF NOT EXISTS private;

CREATE FUNCTION public.consume_ask_quota(
  p_user_id uuid,
  p_usage_date date,
  p_limit integer DEFAULT 20
)
RETURNS TABLE(allowed boolean, used integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private'
AS $function$
  SELECT true, 1;
$function$;

-- issue_learning_assessment and complete_learning_assessment are created
-- by the R42 schema migration itself; test those real definitions rather than
-- creating duplicate stubs here.


-- CI-only mirror of the observed private Ask-usage table shape.
-- The hosted staging catalog confirms these column types, PK and Auth FK.
CREATE TABLE IF NOT EXISTS private.ask_usage_daily (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  prompts_used integer NOT NULL DEFAULT 0
    CHECK (prompts_used >= 0 AND prompts_used <= 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);
ALTER TABLE private.ask_usage_daily ENABLE ROW LEVEL SECURITY;

-- CI-only synthetic tables for the single-statement account-export snapshot.
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY, display_name text, created_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.user_workspaces (
  user_id uuid PRIMARY KEY, state jsonb, created_at timestamptz, updated_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.user_entitlements (
  user_id uuid PRIMARY KEY, plan_key text, billing_cycle text, status text,
  starts_at timestamptz, expires_at timestamptz, source text, note text,
  updated_at timestamptz, created_by uuid
);
CREATE TABLE IF NOT EXISTS public.paypal_subscriptions (
  id uuid PRIMARY KEY, user_id uuid, paypal_subscription_id text, paypal_plan_id text,
  plan_key text, status text, payer_email text, next_billing_time timestamptz,
  last_payment_at timestamptz, payment_status text, cancel_requested_at timestamptz,
  created_at timestamptz, updated_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.institutional_access_requests (
  id uuid PRIMARY KEY, user_id uuid, organization_name text, contact_email text,
  contact_role text, estimated_seats integer, message text, consent_to_contact boolean,
  status text, created_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.provider_directory_submissions (
  id uuid PRIMARY KEY, owner_id uuid, display_name text, provider_type text, website text,
  biography text, languages jsonb, subjects jsonb, learning_stages jsonb, status text,
  note text, reviewed_at timestamptz, reviewed_by uuid, created_at timestamptz, updated_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.resource_contribution_submissions (
  id uuid PRIMARY KEY, contributor_id uuid, name text, status text, records jsonb,
  record_count integer, note text, reviewed_at timestamptz, reviewed_by uuid,
  created_at timestamptz, updated_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.resource_contribution_items (
  submission_id uuid NOT NULL, resource_id uuid NOT NULL, category_id uuid NOT NULL,
  created_resource boolean, created_category_link boolean, created_at timestamptz,
  PRIMARY KEY (submission_id, resource_id, category_id)
);
CREATE TABLE IF NOT EXISTS public.resource_contribution_audit (
  id uuid PRIMARY KEY, submission_id uuid NOT NULL, actor_id uuid, action text,
  note text, affected_count integer, created_at timestamptz
);
GRANT SELECT ON TABLE
  public.profiles, public.user_workspaces, public.user_entitlements,
  public.paypal_subscriptions, public.institutional_access_requests,
  public.provider_directory_submissions, public.resource_contribution_submissions,
  public.resource_contribution_items, public.resource_contribution_audit
TO service_role;
