-- Remove broad default privileges before allowing the minimum user-scoped operations.
revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.user_workspaces from public, anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update on table public.user_workspaces to authenticated;