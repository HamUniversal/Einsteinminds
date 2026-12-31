-- Run against the disposable local Supabase database after the authority migration.
do $test$
declare
  v_function text;
begin
  if has_schema_privilege('anon', 'private', 'USAGE')
    or has_schema_privilege('authenticated', 'private', 'USAGE') then
    raise exception 'Browser roles must not use the private schema';
  end if;
  if not has_schema_privilege('service_role', 'private', 'USAGE') then
    raise exception 'Service role requires private schema usage';
  end if;

  -- These functions operate with the explicitly granted service_role rights;
  -- none may elevate to the owner or bypass RLS through SECURITY DEFINER.
  if exists (
    select 1
    from pg_catalog.pg_proc proc
    join pg_catalog.pg_namespace namespace on namespace.oid = proc.pronamespace
    where namespace.nspname in ('public','private')
      and proc.proname in (
        'active_tenant_authority_operator',
        'resolve_or_create_learning_principal_ref',
        'provision_tenant_v1',
        'verify_tenant_v1',
        'issue_tenant_role_grant_v1',
        'revoke_tenant_role_grant_v1',
        'authorize_tenant_capability_v1'
      )
      and proc.prosecdef
  ) then
    raise exception 'Tenant authority functions must use SECURITY INVOKER';
  end if;

  if has_function_privilege('anon', 'private.active_tenant_authority_operator(uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'private.active_tenant_authority_operator(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'private.resolve_or_create_learning_principal_ref(uuid,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'private.resolve_or_create_learning_principal_ref(uuid,text)', 'EXECUTE') then
    raise exception 'Browser role can execute internal authority helper';
  end if;
  if not has_function_privilege('service_role', 'private.active_tenant_authority_operator(uuid,text)', 'EXECUTE')
    or not has_function_privilege('service_role', 'private.resolve_or_create_learning_principal_ref(uuid,text)', 'EXECUTE') then
    raise exception 'Service role cannot execute internal authority helper';
  end if;

  foreach v_function in array array[
    'public.provision_tenant_v1(uuid,text,text,text,text,uuid,text)',
    'public.verify_tenant_v1(uuid,text,text,text,text)',
    'public.issue_tenant_role_grant_v1(uuid,uuid,text,text,text,text[],text[],text,uuid,timestamp with time zone,text)',
    'public.revoke_tenant_role_grant_v1(uuid,text,uuid,text)',
    'public.authorize_tenant_capability_v1(uuid,text,text,text,text,text)'
  ]
  loop
    if has_function_privilege('anon', v_function, 'EXECUTE')
      or has_function_privilege('authenticated', v_function, 'EXECUTE') then
      raise exception 'Browser role can execute privileged authority RPC: %', v_function;
    end if;
    if not has_function_privilege('service_role', v_function, 'EXECUTE') then
      raise exception 'Service role cannot execute authority RPC: %', v_function;
    end if;
  end loop;

  if has_table_privilege('anon', 'private.tenant_authority_operators', 'SELECT')
    or has_table_privilege('authenticated', 'private.tenant_authority_operators', 'SELECT')
    or has_table_privilege('anon', 'private.tenant_authority_events', 'SELECT')
    or has_table_privilege('authenticated', 'private.tenant_authority_events', 'SELECT') then
    raise exception 'Browser role has direct authority table access';
  end if;
  if not has_table_privilege('service_role', 'private.tenant_authority_operators', 'SELECT')
    or not has_table_privilege('service_role', 'private.tenant_authority_operators', 'INSERT')
    or not has_table_privilege('service_role', 'private.tenant_authority_operators', 'UPDATE') then
    raise exception 'Service role operator registry privileges are incomplete';
  end if;
  if has_table_privilege('service_role', 'private.tenant_authority_operators', 'DELETE')
    or has_table_privilege('service_role', 'private.tenant_authority_events', 'UPDATE')
    or has_table_privilege('service_role', 'private.tenant_authority_events', 'DELETE')
    or has_table_privilege('service_role', 'private.tenant_authority_events', 'TRUNCATE') then
    raise exception 'Service role has destructive authority registry or journal access';
  end if;

  if has_function_privilege('anon', 'public.gea_is_active_account_session_v1(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.gea_is_active_account_session_v1(uuid,uuid)', 'EXECUTE') then
    raise exception 'Browser role can execute the GEA active-session guard';
  end if;
  if not has_function_privilege('service_role', 'public.gea_is_active_account_session_v1(uuid,uuid)', 'EXECUTE') then
    raise exception 'Service role cannot execute the GEA active-session guard';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'gea_is_active_account_session_v1'
      and p.prosecdef
      and p.provolatile = 's'
      and p.proconfig @> array['search_path=""']::text[]
  ) then
    raise exception 'GEA active-session guard must be STABLE SECURITY DEFINER with an empty search_path';
  end if;

    if has_schema_privilege('anon', 'gea_internal', 'USAGE')
    or not has_schema_privilege('authenticated', 'gea_internal', 'USAGE') then
    raise exception 'Internal GEA helper schema must be unavailable to anon and usable by authenticated policy evaluation';
  end if;
  if has_function_privilege('anon', 'gea_internal.gea_request_session_is_active_v1()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'gea_internal.gea_request_session_is_active_v1()', 'EXECUTE') then
    raise exception 'Internal GEA RLS helper function privileges are incorrect';
  end if;
  if to_regprocedure('public.gea_request_session_is_active_v1()') is not null then
    raise exception 'The RLS helper must not remain callable in the exposed public schema';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'gea_internal'
      and p.proname = 'gea_request_session_is_active_v1'
      and p.prosecdef
      and p.provolatile = 's'
      and p.proconfig @> array['search_path=""']::text[]
  ) then
    raise exception 'Internal RLS helper must be STABLE SECURITY DEFINER with an empty search_path';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'gea_internal'
      and c.relkind in ('r','p','v','m')
  ) then
    raise exception 'The internal helper schema must not contain table or view objects';
  end if;
  if (
    select count(*)
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p') and c.relrowsecurity = true
  ) <> (
    select count(distinct p.polrelid)
    from pg_catalog.pg_policy p
    join pg_catalog.pg_class c on c.oid = p.polrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and p.polname = 'gea_active_auth_session_freeze_v1'
      and p.polpermissive = false
      and p.polcmd = '*'
      and 'authenticated'::regrole = any(p.polroles)
      and p.polqual is not null
      and p.polwithcheck is not null
      and pg_catalog.strpos(
        coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') ||
        coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), ''),
        'gea_internal.gea_request_session_is_active_v1'
      ) > 0
  ) then
    raise exception 'Restrictive active-session policy does not cover every public RLS table';
  end if;

  if (select count(*) from private.tenant_authority_operators) <> 0 then
    raise exception 'The migration must not seed a real authority operator';
  end if;
end
$test$;
