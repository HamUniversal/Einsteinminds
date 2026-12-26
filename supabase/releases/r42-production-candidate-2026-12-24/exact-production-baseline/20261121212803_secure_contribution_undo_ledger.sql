
alter table public.resource_contribution_submissions
  drop constraint if exists resource_contribution_submissions_status_check;
alter table public.resource_contribution_submissions
  add constraint resource_contribution_submissions_status_check
  check (status in ('pending','in_review','accepted','needs_changes','rejected','undone'));

create table if not exists public.resource_contribution_items (
  submission_id uuid not null references public.resource_contribution_submissions(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  category_id uuid not null references public.resource_categories(id) on delete cascade,
  created_resource boolean not null default false,
  created_category_link boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(submission_id, resource_id, category_id)
);
alter table public.resource_contribution_items enable row level security;
revoke all on public.resource_contribution_items from public, anon, authenticated;
grant select, insert, update, delete on public.resource_contribution_items to service_role;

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
  v_created_resource boolean;
  v_created_link boolean;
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

  delete from public.resource_contribution_items where submission_id = p_submission_id;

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
    v_created_resource := false;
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
      v_created_resource := true;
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

    if v_resource_id is null then raise exception 'submission_resource_resolution_failed'; end if;

    v_created_link := false;
    if not exists (
      select 1 from public.resource_category_links
      where resource_id = v_resource_id and category_id = v_category_id
    ) then
      insert into public.resource_category_links(resource_id, category_id, mapping_source, mapping_review_status)
      values (v_resource_id, v_category_id, 'community_contribution', 'not_reviewed')
      on conflict (resource_id, category_id) do nothing;
      v_created_link := found;
    end if;

    insert into public.resource_contribution_items(
      submission_id,resource_id,category_id,created_resource,created_category_link
    ) values (
      p_submission_id,v_resource_id,v_category_id,v_created_resource,v_created_link
    )
    on conflict (submission_id,resource_id,category_id) do update set
      created_resource=public.resource_contribution_items.created_resource or excluded.created_resource,
      created_category_link=public.resource_contribution_items.created_category_link or excluded.created_category_link;
  end loop;

  update public.resource_contribution_submissions
  set status='accepted',reviewed_by=p_actor_id,reviewed_at=now(),updated_at=now()
  where id=p_submission_id;

  insert into public.resource_contribution_audit(submission_id,actor_id,action,affected_count,note)
  values(p_submission_id,p_actor_id,'accepted',v_inserted,
    'Accepted into the live index. Duplicate URLs were skipped; source category and level metadata were retained; records are not independently verified.');

  return jsonb_build_object('added',v_inserted,'duplicates',v_skipped,'processed',v_count);
end;
$$;
revoke all on function public.merge_resource_contribution(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_resource_contribution(uuid, uuid) to service_role;

create or replace function public.undo_resource_contribution(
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
  v_unpublished integer := 0;
  v_removed_links integer := 0;
begin
  select * into v_submission
  from public.resource_contribution_submissions
  where id=p_submission_id
  for update;

  if not found then raise exception 'submission_not_found'; end if;
  if v_submission.status <> 'accepted' then raise exception 'submission_not_accepted'; end if;

  delete from public.resource_category_links l
  using public.resource_contribution_items i
  where i.submission_id=p_submission_id
    and i.created_category_link=true
    and l.resource_id=i.resource_id
    and l.category_id=i.category_id
    and not exists (
      select 1
      from public.resource_contribution_items other_i
      join public.resource_contribution_submissions other_s on other_s.id=other_i.submission_id
      where other_i.resource_id=i.resource_id
        and other_i.category_id=i.category_id
        and other_i.submission_id<>p_submission_id
        and other_s.status='accepted'
    );
  get diagnostics v_removed_links = row_count;

  update public.resources r
  set is_published=false,updated_at=now()
  where r.id in (
    select i.resource_id
    from public.resource_contribution_items i
    where i.submission_id=p_submission_id and i.created_resource=true
      and not exists (
        select 1
        from public.resource_contribution_items other_i
        join public.resource_contribution_submissions other_s on other_s.id=other_i.submission_id
        where other_i.resource_id=i.resource_id
          and other_i.submission_id<>p_submission_id
          and other_s.status='accepted'
      )
  )
  and r.is_published=true;
  get diagnostics v_unpublished = row_count;

  update public.resource_contribution_submissions
  set status='undone',reviewed_by=p_actor_id,reviewed_at=now(),updated_at=now(),
      note='Accepted submission was undone by an administrator.'
  where id=p_submission_id;

  insert into public.resource_contribution_audit(submission_id,actor_id,action,affected_count,note)
  values(p_submission_id,p_actor_id,'undo',v_unpublished+v_removed_links,
    'Only resources and category links first created by this submission were withdrawn. Existing or shared catalogue entries were preserved.');

  return jsonb_build_object('unpublished_resources',v_unpublished,'removed_category_links',v_removed_links);
end;
$$;
revoke all on function public.undo_resource_contribution(uuid, uuid) from public, anon, authenticated;
grant execute on function public.undo_resource_contribution(uuid, uuid) to service_role;
