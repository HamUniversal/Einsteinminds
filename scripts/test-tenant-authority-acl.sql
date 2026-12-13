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

  if (select count(*) from private.tenant_authority_operators) <> 0 then
    raise exception 'The migration must not seed a real authority operator';
  end if;
end
$test$;
