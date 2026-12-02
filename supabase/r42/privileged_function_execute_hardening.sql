-- R42 privileged RPC access hardening.
--
-- These SECURITY DEFINER functions perform trusted backend work and accept
-- caller-supplied user identifiers. They must not be callable by anonymous or
-- authenticated Data API clients. The Agent invokes consume_ask_quota through
-- a server-side service-role client.
--
-- Revoke direct client access on the existing functions, then preserve only
-- the explicit backend service-role grant.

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
