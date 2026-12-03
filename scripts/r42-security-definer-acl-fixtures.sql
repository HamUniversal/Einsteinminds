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

CREATE FUNCTION public.issue_learning_assessment(
  p_user_id uuid,
  p_thread_id text,
  p_assessment_id uuid,
  p_consent_event_id uuid,
  p_subject_area text,
  p_concept_key text,
  p_concept text,
  p_path_id text,
  p_question_sha256 text,
  p_assessment_key text,
  p_context_key text,
  p_support_seen boolean,
  p_supersedes_assessment_id uuid
)
RETURNS TABLE(issued boolean, assessment_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT true, p_assessment_id;
$function$;

CREATE FUNCTION public.complete_learning_assessment(
  p_user_id uuid,
  p_thread_id text,
  p_assessment_id uuid,
  p_lock_token uuid,
  p_outcome text,
  p_attempt_key text
)
RETURNS TABLE(event_id uuid, completed boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p_assessment_id, true;
$function$;
