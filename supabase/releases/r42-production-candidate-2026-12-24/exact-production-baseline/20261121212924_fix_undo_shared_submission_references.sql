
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
  v_unpublished_ids uuid[] := array[]::uuid[];
  v_removed_links integer := 0;
begin
  select * into v_submission
  from public.resource_contribution_submissions
  where id=p_submission_id
  for update;

  if not found then raise exception 'submission_not_found'; end if;
  if v_submission.status <> 'accepted' then raise exception 'submission_not_accepted'; end if;

  -- Mark the selected contribution undone first. The ownership ledger is then
  -- evaluated against every remaining accepted contribution, regardless of
  -- which accepted contribution originally created the resource.
  update public.resource_contribution_submissions
  set status='undone',reviewed_by=p_actor_id,reviewed_at=now(),updated_at=now(),
      note='Accepted submission was undone by an administrator.'
  where id=p_submission_id;

  delete from public.resource_category_links l
  using public.resource_contribution_items i
  join public.resource_contribution_submissions origin_s on origin_s.id=i.submission_id
  where i.created_category_link=true
    and origin_s.status='undone'
    and l.resource_id=i.resource_id
    and l.category_id=i.category_id
    and not exists (
      select 1
      from public.resource_contribution_items other_i
      join public.resource_contribution_submissions other_s on other_s.id=other_i.submission_id
      where other_i.resource_id=i.resource_id
        and other_i.category_id=i.category_id
        and other_i.submission_id<>i.submission_id
        and other_s.status='accepted'
    );
  get diagnostics v_removed_links = row_count;

  with candidates as (
    select distinct i.resource_id
    from public.resource_contribution_items i
    join public.resource_contribution_submissions origin_s on origin_s.id=i.submission_id
    where i.created_resource=true
      and origin_s.status='undone'
      and not exists (
        select 1
        from public.resource_contribution_items other_i
        join public.resource_contribution_submissions other_s on other_s.id=other_i.submission_id
        where other_i.resource_id=i.resource_id
          and other_i.submission_id<>i.submission_id
          and other_s.status='accepted'
      )
  ), withdrawn as (
    update public.resources r
    set is_published=false,updated_at=now()
    from candidates c
    where r.id=c.resource_id and r.is_published=true
    returning r.id
  )
  select coalesce(array_agg(id),array[]::uuid[]) into v_unpublished_ids from withdrawn;

  insert into public.resource_contribution_audit(submission_id,actor_id,action,affected_count,note)
  values(p_submission_id,p_actor_id,'undo',coalesce(array_length(v_unpublished_ids,1),0)+v_removed_links,
    'Only resources and category links whose accepted contribution ownership has been fully withdrawn were removed. Existing or still-shared catalogue entries were preserved.');

  return jsonb_build_object(
    'unpublished_resources',coalesce(array_length(v_unpublished_ids,1),0),
    'unpublished_resource_ids',to_jsonb(v_unpublished_ids),
    'removed_category_links',v_removed_links
  );
end;
$$;
revoke all on function public.undo_resource_contribution(uuid, uuid) from public, anon, authenticated;
grant execute on function public.undo_resource_contribution(uuid, uuid) to service_role;
