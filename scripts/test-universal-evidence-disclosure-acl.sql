-- Run immediately after the isolated R42 disclosure/resolver migration and before
-- local integration fixtures create any rows.
do $test$
declare
  v_table text;
  v_tables text[] := array[
    'learning_evidence_identity_refs',
    'learning_evidence_tenant_event_refs',
    'learning_evidence_disclosure_events',
    'learning_evidence_domain_packs',
    'learning_evidence_competency_crosswalks',
    'learning_evidence_purpose_policy_mappings',
    'learning_evidence_tutor_policy_provenance'
  ];
  v_function regprocedure;
  v_functions regprocedure[] := array[
    'public.append_learning_evidence_disclosure_decision_v1(uuid,text,text,text,text,text,uuid,text)'::regprocedure,
    'public.get_learning_evidence_disclosure_status_v1(uuid,text)'::regprocedure,
    'public.get_learning_evidence_disclosure_notice_v1(text)'::regprocedure,
    'public.resolve_r42_universal_evidence_inputs_v1(uuid,uuid,text)'::regprocedure,
    'public.resolve_tenant_assigned_evidence_sources_v1(uuid,text,text,integer)'::regprocedure,
    'public.issue_learning_assessment_v2(uuid,text,uuid,uuid,text,text,text,text,text,text,text,boolean,uuid,text,text,text)'::regprocedure,
    'private.clear_tutor_policy_on_assessment_reissue()'::regprocedure,
    'private.capture_tutor_policy_provenance()'::regprocedure
  ];
  v_count bigint;
begin
  foreach v_table in array v_tables loop
    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'private' and c.relname = v_table
        and c.relkind = 'r' and c.relrowsecurity
    ) then
      raise exception 'Disclosure registry % is missing or does not have RLS enabled', v_table;
    end if;
    if has_table_privilege('anon', format('private.%I', v_table), 'SELECT')
      or has_table_privilege('anon', format('private.%I', v_table), 'INSERT')
      or has_table_privilege('authenticated', format('private.%I', v_table), 'SELECT')
      or has_table_privilege('authenticated', format('private.%I', v_table), 'INSERT') then
      raise exception 'Browser role has direct access to private.%', v_table;
    end if;
  end loop;

  if not has_table_privilege('service_role', 'private.learning_evidence_identity_refs', 'SELECT')
    or not has_table_privilege('service_role', 'private.learning_evidence_identity_refs', 'INSERT')
    or not has_table_privilege('service_role', 'private.learning_evidence_identity_refs', 'UPDATE')
    or has_table_privilege('service_role', 'private.learning_evidence_identity_refs', 'DELETE') then
    raise exception 'Identity-map service-role privileges are not least-privilege';
  end if;

  foreach v_table in array array[
    'learning_evidence_tenant_event_refs',
    'learning_evidence_disclosure_events',
    'learning_evidence_tutor_policy_provenance'
  ] loop
    if not has_table_privilege('service_role', format('private.%I', v_table), 'SELECT')
      or not has_table_privilege('service_role', format('private.%I', v_table), 'INSERT')
      or has_table_privilege('service_role', format('private.%I', v_table), 'UPDATE')
      or has_table_privilege('service_role', format('private.%I', v_table), 'DELETE') then
      raise exception 'Append-only service-role privileges are incorrect for private.%', v_table;
    end if;
  end loop;

  foreach v_table in array array[
    'learning_evidence_domain_packs',
    'learning_evidence_competency_crosswalks',
    'learning_evidence_purpose_policy_mappings'
  ] loop
    if not has_table_privilege('service_role', format('private.%I', v_table), 'SELECT')
      or not has_table_privilege('service_role', format('private.%I', v_table), 'INSERT')
      or not has_table_privilege('service_role', format('private.%I', v_table), 'UPDATE')
      or has_table_privilege('service_role', format('private.%I', v_table), 'DELETE') then
      raise exception 'Reviewed-registry service-role privileges are incorrect for private.%', v_table;
    end if;
  end loop;

  foreach v_function in array v_functions loop
    if has_function_privilege('anon', v_function, 'EXECUTE')
      or has_function_privilege('authenticated', v_function, 'EXECUTE') then
      raise exception 'Browser role can execute protected RPC %', v_function;
    end if;
    if not has_function_privilege('service_role', v_function, 'EXECUTE') then
      raise exception 'Service role cannot execute protected RPC %', v_function;
    end if;
    if (select p.prosecdef from pg_proc p where p.oid = v_function) then
      raise exception 'Protected RPC % must be SECURITY INVOKER', v_function;
    end if;
  end loop;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'private'
      and indexname = 'learning_evidence_identity_refs_one_active_per_user_tenant_idx'
  ) then
    raise exception 'Purpose-specific learner pseudonym active-key uniqueness is missing';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.learning_evidence_events'::regclass
      and conname = 'learning_evidence_events_id_user_unique'
  ) then
    raise exception 'Evidence event/user composite key is missing for exact provenance FK';
  end if;

  select count(*) into v_count from private.learning_evidence_identity_refs;
  if v_count <> 0 then raise exception 'Local migration must not seed identity mappings'; end if;
  select count(*) into v_count from private.learning_evidence_tenant_event_refs;
  if v_count <> 0 then raise exception 'Local migration must not seed tenant projection event references'; end if;
  select count(*) into v_count from private.learning_evidence_disclosure_events;
  if v_count <> 0 then raise exception 'Local migration must not seed disclosure decisions'; end if;
  select count(*) into v_count from private.learning_evidence_domain_packs;
  if v_count <> 0 then raise exception 'Local migration must not seed domain packs'; end if;
  select count(*) into v_count from private.learning_evidence_competency_crosswalks;
  if v_count <> 0 then raise exception 'Local migration must not seed competency mappings'; end if;
  select count(*) into v_count from private.learning_evidence_purpose_policy_mappings;
  if v_count <> 0 then raise exception 'Local migration must not seed purpose-policy mappings'; end if;
  select count(*) into v_count from private.learning_evidence_tutor_policy_provenance;
  if v_count <> 0 then raise exception 'Local migration must not seed Tutor provenance'; end if;
end
$test$;

select 'PASS R42 disclosure registries are private, RLS-enabled, empty and least-privilege' as result;
select 'PASS disclosure RPCs are service-role-only SECURITY INVOKER boundaries' as result;
select 'PASS identity mapping enforces one active key per learner, tenant and purpose without destructive replacement' as result;
