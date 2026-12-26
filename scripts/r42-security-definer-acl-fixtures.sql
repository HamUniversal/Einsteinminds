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

-- This fixture is created after the production candidate's future-function
-- defaults are hardened. Grant only the intended backend role explicitly.
REVOKE ALL ON FUNCTION public.consume_ask_quota(uuid, date, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consume_ask_quota(uuid, date, integer)
  TO service_role;

-- issue_learning_assessment and complete_learning_assessment are created
-- by the R42 schema migration itself; test those real definitions rather than
-- creating duplicate stubs here.

