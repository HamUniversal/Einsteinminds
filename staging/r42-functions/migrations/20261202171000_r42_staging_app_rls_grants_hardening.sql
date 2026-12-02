-- Correct inherited default table privileges on the R42 staging-only tables.
-- Run only on project ndbqwonnbxhrcgzhnulb.
revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.user_workspaces from public, anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update on table public.user_workspaces to authenticated;
