-- Production RPC for the bounded Global Curriculum 0.7.0 Mathematics preview.
-- Tables remain in private schema; this function is invoker-rights and service_role-only.
create or replace function public.curriculum_catalogue_v1(p_system_code text default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
select jsonb_build_object(
 'release_id','global-curriculum-initial-release',
 'release_version','0.7.0',
 'environment','production_limited_preview',
 'profiles',coalesce((select jsonb_agg(jsonb_build_object(
  'profile_id',p.profile_id,'system_code',p.system_code,'system_name',s.display_name,'title',p.title,
  'jurisdiction',p.jurisdiction,'level_scope',p.level_scope,'subject_scopes',p.subject_scopes,
  'coverage_status',p.coverage_status,'notes',p.notes,
  'sources',coalesce((select jsonb_agg(jsonb_build_object(
   'source_id',src.source_id,'title',src.title,'authority',src.authority,'source_url',src.source_url,
   'version_label',src.version_label,'rights_state',src.rights_state,'extraction_state',src.extraction_state
  ) order by src.source_id) from private.curriculum_sources src where src.profile_id=p.profile_id),'[]'::jsonb)
 ) order by p.system_code,p.profile_id) from private.curriculum_profiles p
 join private.curriculum_systems s on s.system_code=p.system_code
 where p_system_code is null or p.system_code=p_system_code),'[]'::jsonb),
 'starter_outcomes',coalesce((select jsonb_agg(jsonb_build_object(
  'outcome_id',o.outcome_id,'title',o.title,'objective',o.objective,'prerequisite_ids',o.prerequisite_ids,
  'level_assignment',o.level_assignment,'review_status',o.review_status
 ) order by o.outcome_id) from private.curriculum_outcomes o),'[]'::jsonb),
 'progression_observations',coalesce((select jsonb_agg(jsonb_build_object(
  'progression_id',po.progression_id,'profile_id',po.profile_id,'source_id',po.source_id,
  'subject_area',po.subject_area,'level_label',po.level_label,'strand',po.strand,
  'candidate_references',po.candidate_references,'observation_summary',po.observation_summary,
  'mapping_status',po.mapping_status,'source_locator',po.source_locator,'review_note',po.review_note
 ) order by po.profile_id,po.level_label) from private.curriculum_progression_observations po
 join private.curriculum_profiles p on p.profile_id=po.profile_id
 where p_system_code is null or p.system_code=p_system_code),'[]'::jsonb)
);
$function$;

revoke all on function public.curriculum_catalogue_v1(text) from public, anon, authenticated;
grant execute on function public.curriculum_catalogue_v1(text) to service_role;
comment on function public.curriculum_catalogue_v1(text) is
'Returns the metadata-only Global Curriculum 0.7.0 production limited preview to the backend service role. Not official curriculum approval or complete national coverage.';
