-- Verify the owner-deletion RPC is privileged, tightly scoped and callable only by service_role.
do $$
declare
  v_function oid;
begin
  select p.oid
  into v_function
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'delete_learning_record'
    and pg_get_function_identity_arguments(p.oid) = 'p_user_id uuid, p_idempotency_key uuid';

  if v_function is null then
    raise exception 'delete_learning_record(uuid, uuid) is missing';
  end if;

  if not (select p.prosecdef from pg_proc p where p.oid = v_function) then
    raise exception 'delete_learning_record must be SECURITY DEFINER';
  end if;

  if not coalesce((select p.proconfig from pg_proc p where p.oid = v_function), '{}'::text[])
       @> array['search_path=""']::text[] then
    raise exception 'delete_learning_record must set an empty search_path';
  end if;

  if has_function_privilege('anon', v_function, 'EXECUTE')
    or has_function_privilege('authenticated', v_function, 'EXECUTE')
    or not has_function_privilege('service_role', v_function, 'EXECUTE') then
    raise exception 'delete_learning_record must be executable only by service_role';
  end if;
end;
$$;

select 'R42 learning-record deletion RPC ACL/security checks passed.' as result;
