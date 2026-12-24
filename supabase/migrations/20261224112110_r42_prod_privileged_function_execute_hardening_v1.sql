-- Production GEA candidate migration 20261224112110.
-- Derived from reviewed source module: supabase/r42/privileged_function_execute_hardening.sql
-- Source Git blob SHA-1: ea85c7ac19801e67119b798620834a96b5903d71
-- Explicit service-role-only RPC grants and safe future function EXECUTE defaults.
-- Existing production RPCs retain their declared and reviewed ACL contract.

REVOKE EXECUTE ON FUNCTION
  public.consume_ask_quota(uuid, date, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.consume_ask_quota(uuid, date, integer)
  TO service_role;

REVOKE EXECUTE ON FUNCTION
  public.issue_learning_assessment(
    uuid, text, uuid, uuid, text, text, text, text, text, text, text, boolean, uuid
  )
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.issue_learning_assessment(
    uuid, text, uuid, uuid, text, text, text, text, text, text, text, boolean, uuid
  )
  TO service_role;

REVOKE EXECUTE ON FUNCTION
  public.complete_learning_assessment(uuid, text, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.complete_learning_assessment(uuid, text, uuid, uuid, text, text)
  TO service_role;

-- PostgreSQL grants EXECUTE to PUBLIC on newly created functions unless the
-- global default is changed. A schema-local REVOKE cannot remove that global
-- default, so revoke PUBLIC globally for functions created by postgres.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Supabase's public-schema default ACL also grants new postgres-owned
-- functions directly to API roles. Revoke those defaults; future functions
-- must receive explicit grants for each intended role.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, service_role;
