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

-- Small base-table fixtures for the account-export snapshot. The seven
-- production-derived source and catalogue tables are created from
-- supabase/r42/account_export_staging_source_parity.sql in the next local
-- migration; they are intentionally not duplicated here.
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

GRANT SELECT ON TABLE
  public.profiles, public.user_workspaces, public.user_entitlements,
  public.paypal_subscriptions
TO service_role;
