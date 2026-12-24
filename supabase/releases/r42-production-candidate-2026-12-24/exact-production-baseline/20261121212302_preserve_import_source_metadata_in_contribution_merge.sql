create or replace function public.merge_resource_contribution(
  p_submission_id uuid,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_submission public.resource_contribution_submissions%rowtype;
  v_item jsonb;
  v_url text;
  v_host text;
  v_name text;
  v_description text;
  v_cost text;
  v_type text;
  v_slug text;
  v_categories text;
  v_level text;
  v_category_id uuid;
  v_resource_id uuid;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_count integer := 0;
begin
  select * into v_submission
  from public.resource_contribution_submissions
  where id = p_submission_id
  for update;

  if not found then raise exception 'submission_not_found'; end if;
  if v_submission.status not in ('pending','in_review') then raise exception 'submission_not_reviewable'; end if;
  if jsonb_typeof(v_submission.records) <> 'array' or jsonb_array_length(v_submission.records) < 1 then
    raise exception 'submission_records_invalid';
  end if;

  for v_item in select value from jsonb_array_elements(v_submission.records)
  loop
    v_count := v_count + 1;
    if v_count > 1500 then raise exception 'submission_limit_exceeded'; end if;

    v_name := left(btrim(coalesce(v_item->>'name', '')), 180);
    v_description := left(btrim(coalesce(v_item->>'description', '')), 4000);
    v_url := btrim(coalesce(v_item->>'url', ''));
    v_slug := lower(btrim(coalesce(v_item->>'category_slug', '')));
    v_categories := left(btrim(coalesce(v_item->>'categories', '')), 300);
    v_level := left(btrim(coalesce(v_item->>'level', '')), 80);

    if v_name = '' or v_url !~* '^https://[^[:space:]]+$' then raise exception 'submission_record_invalid'; end if;
    if v_url ~* '^http://' then v_url := regexp_replace(v_url, '^http://', 'https://', 'i'); end if;
    if v_url !~* '^https://[^[:space:]]+$' then raise exception 'submission_url_invalid'; end if;

    v_host := lower(split_part(split_part(v_url, '/', 3), ':', 1));
    v_host := regexp_replace(v_host, '^www\.', '');
    if v_host = '' or v_host !~ '^[a-z0-9.-]+$' then raise exception 'submission_host_invalid'; end if;

    select id into v_category_id from public.resource_categories
    where slug = v_slug and is_active = true limit 1;
    if v_category_id is null then raise exception 'submission_category_invalid'; end if;

    v_cost := lower(coalesce(v_item->>'access', 'unknown'));
    v_cost := case
      when v_cost in ('open','free') then 'free'
      when v_cost = 'freemium' then 'freemium'
      when v_cost = 'paid' then 'paid'
      else 'unknown'
    end;

    v_type := lower(coalesce(v_item->>'resource_type', 'website'));
    if v_type not in ('company','organization','website','application','software','school','college','university','research_institution','library','museum','course','database','community','professional_organization','nonprofit','government_service','other') then
      v_type := 'website';
    end if;

    v_resource_id := null;
    insert into public.resources(
      canonical_url, official_domain, name, resource_type, directory_description,
      cost_model, accessibility_metadata, licensing_metadata, evidence_status,
      source_status, editorial_status, is_published
    ) values (
      v_url, v_host, v_name, v_type, v_description, v_cost,
      jsonb_build_object(
        'source_category_codes', case when v_categories='' then '[]'::jsonb else to_jsonb(string_to_array(v_categories, '|')) end,
        'source_level_code', v_level,
        'contribution_submission_id', p_submission_id
      ),
      jsonb_build_object('usage_rights','not_assessed'),
      'not_reviewed', 'catalogue_entry', 'not_reviewed', true
    )
    on conflict (canonical_url) do nothing
    returning id into v_resource_id;

    if v_resource_id is not null then
      v_inserted := v_inserted + 1;
      insert into public.resource_sources(
        resource_id, provider_name, source_url, source_type, permitted_usage, source_notes
      ) values (
        v_resource_id, 'Community contribution', v_url, 'community_contribution',
        'not_assessed',
        'Submitted by contributor; source category codes: ' || coalesce(v_categories,'not supplied') ||
        '; source learning level: ' || coalesce(v_level,'not supplied') ||
        '; inclusion is not independent verification.'
      );
    else
      v_skipped := v_skipped + 1;
      select id into v_resource_id from public.resources where canonical_url = v_url limit 1;
    end if;

    if v_resource_id is not null then
      insert into public.resource_category_links(resource_id, category_id, mapping_source, mapping_review_status)
      values (v_resource_id, v_category_id, 'community_contribution', 'not_reviewed')
      on conflict (resource_id, category_id) do nothing;
    end if;
  end loop;

  update public.resource_contribution_submissions
  set status = 'accepted', reviewed_by = p_actor_id, reviewed_at = now(), updated_at = now()
  where id = p_submission_id;

  insert into public.resource_contribution_audit(submission_id, actor_id, action, affected_count, note)
  values (p_submission_id, p_actor_id, 'accepted', v_inserted,
    'Accepted into the live index. Duplicate URLs were skipped; source metadata was retained; records are not independently verified.');

  return jsonb_build_object('added', v_inserted, 'duplicates', v_skipped, 'processed', v_count);
end;
$$;
revoke all on function public.merge_resource_contribution(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_resource_contribution(uuid, uuid) to service_role;
