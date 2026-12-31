-- Minimal backend-only Auth identity verification columns for R42 staging closure RPCs.
BEGIN;
GRANT SELECT (id, email, email_confirmed_at) ON TABLE auth.users TO service_role;
COMMIT;
