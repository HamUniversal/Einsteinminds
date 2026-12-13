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

-- CI-only fixtures for the production-mapped account-export snapshot.
-- The five source tables below reproduce the observed production columns,
-- NOT NULL/defaults, CHECK constraints, primary/foreign keys, indexes, RLS,
-- browser policies and service-role SELECT boundary.
--
-- resources and resource_categories are deliberately minimal FK-target
-- fixtures (UUID primary keys only), not production catalogue schema mirrors.
-- They exist only so contribution-item FK behavior can be tested locally.
CREATE TABLE IF NOT EXISTS public.resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.resources IS
  'CI-only minimal FK target for account-export contribution-item tests; not a production schema mirror.';

CREATE TABLE IF NOT EXISTS public.resource_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);
ALTER TABLE public.resource_categories ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.resource_categories IS
  'CI-only minimal FK target for account-export contribution-item tests; not a production schema mirror.';
REVOKE ALL ON public.resources, public.resource_categories FROM anon, authenticated;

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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_name text NOT NULL
    CHECK (char_length(btrim(organization_name)) >= 2 AND char_length(btrim(organization_name)) <= 160),
  contact_email text NOT NULL
    CHECK (contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' AND char_length(contact_email) <= 254),
  contact_role text NOT NULL
    CHECK (char_length(btrim(contact_role)) >= 2 AND char_length(btrim(contact_role)) <= 120),
  estimated_seats integer
    CHECK (estimated_seats IS NULL OR (estimated_seats >= 1 AND estimated_seats <= 1000000)),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  consent_to_contact boolean NOT NULL DEFAULT false CHECK (consent_to_contact = true),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status = ANY (ARRAY['submitted','in_review','contacted','closed'])),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS institutional_access_requests_user_created_idx
  ON public.institutional_access_requests (user_id, created_at DESC);
ALTER TABLE public.institutional_access_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own institutional requests"
  ON public.institutional_access_requests
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users can submit their own institutional requests"
  ON public.institutional_access_requests
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id AND consent_to_contact = true);
REVOKE ALL ON public.institutional_access_requests FROM anon, authenticated;
GRANT SELECT, INSERT ON public.institutional_access_requests TO authenticated;
GRANT SELECT ON public.institutional_access_requests TO service_role;

CREATE TABLE IF NOT EXISTS public.provider_directory_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL
    CHECK (char_length(btrim(display_name)) >= 2 AND char_length(btrim(display_name)) <= 160),
  provider_type text NOT NULL
    CHECK (provider_type = ANY (ARRAY['mentor','educator','organization','service_provider'])),
  website text
    CHECK (website IS NULL OR website ~ '^https://[^[:space:]]+$'),
  biography text NOT NULL DEFAULT '' CHECK (char_length(biography) <= 4000),
  languages text[] NOT NULL DEFAULT '{}'::text[],
  subjects text[] NOT NULL DEFAULT '{}'::text[],
  learning_stages text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'pending'
    CHECK (status = ANY (ARRAY['pending','in_review','approved','needs_changes','rejected'])),
  note text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.provider_directory_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_directory_submissions FROM anon, authenticated;
GRANT SELECT ON public.provider_directory_submissions TO service_role;

CREATE TABLE IF NOT EXISTS public.resource_contribution_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contributor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL
    CHECK (char_length(btrim(name)) >= 1 AND char_length(btrim(name)) <= 180),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status = ANY (ARRAY['pending','in_review','accepted','needs_changes','rejected','undone'])),
  records jsonb NOT NULL
    CHECK (jsonb_typeof(records) = 'array' AND jsonb_array_length(records) >= 1 AND jsonb_array_length(records) <= 1500),
  record_count integer NOT NULL CHECK (record_count >= 1 AND record_count <= 1500),
  note text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resource_contribution_submissions_contributor_created_idx
  ON public.resource_contribution_submissions (contributor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS resource_contribution_submissions_status_created_idx
  ON public.resource_contribution_submissions (status, created_at);
ALTER TABLE public.resource_contribution_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resource_contribution_submissions FROM anon, authenticated;
GRANT SELECT ON public.resource_contribution_submissions TO service_role;

CREATE TABLE IF NOT EXISTS public.resource_contribution_items (
  submission_id uuid NOT NULL
    REFERENCES public.resource_contribution_submissions(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL
    REFERENCES public.resources(id) ON DELETE CASCADE,
  category_id uuid NOT NULL
    REFERENCES public.resource_categories(id) ON DELETE CASCADE,
  created_resource boolean NOT NULL DEFAULT false,
  created_category_link boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (submission_id, resource_id, category_id)
);
ALTER TABLE public.resource_contribution_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resource_contribution_items FROM anon, authenticated;
GRANT SELECT ON public.resource_contribution_items TO service_role;

CREATE TABLE IF NOT EXISTS public.resource_contribution_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_id uuid
    REFERENCES public.resource_contribution_submissions(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL
    CHECK (action = ANY (ARRAY['submitted','review_started','accepted','needs_changes','rejected','undo'])),
  note text,
  affected_count integer NOT NULL DEFAULT 0 CHECK (affected_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.resource_contribution_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resource_contribution_audit FROM anon, authenticated;
GRANT SELECT ON public.resource_contribution_audit TO service_role;

GRANT SELECT ON TABLE
  public.profiles, public.user_workspaces, public.user_entitlements,
  public.paypal_subscriptions
TO service_role;
