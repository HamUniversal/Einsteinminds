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
