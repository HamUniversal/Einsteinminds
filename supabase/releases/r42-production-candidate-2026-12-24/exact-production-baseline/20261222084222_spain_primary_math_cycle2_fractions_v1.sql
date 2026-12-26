-- Global Curriculum v0.4.0: one source-traceable Spain national-minimum Cycle 2 fractions proposal.
-- Source text is not copied. Source rights remain pending; mapping is proposed_unverified.
update private.curriculum_profiles
set coverage_status='under_review',
 notes='National minimum only; one source-linked Cycle 2 fractions progression is proposed_unverified. Autonomous-community curricula and local school plans are not represented; local educator review is still required.'
where profile_id='spain-national-minimum-maths-primary';

insert into private.curriculum_progression_observations(
 progression_id,profile_id,source_id,subject_area,level_label,strand,candidate_references,
 observation_summary,mapping_status,source_locator,review_note
) values (
 'spain-maths-fractions-cycle2',
 'spain-national-minimum-maths-primary',
 'spain-rd-157-2022-primary',
 'mathematics',
 'Cycle 2 (Years 3–4)',
 'Number sense — quantity, operations and relationships',
 array[
  'Royal Decree 157/2022, Annex II — Mathematics — Second Cycle — A. Number Sense — 2. Quantity',
  'Royal Decree 157/2022, Annex II — Mathematics — Second Cycle — A. Number Sense — 4. Relationships'
 ],
 'Use proper fractions with denominators up to 12 in everyday contexts; develop mental-calculation strategies involving natural numbers and fractions; compare and order natural numbers and fractions in everyday situations.',
 'proposed_unverified',
 'Royal Decree 157/2022, Annex II, Mathematics, Second Cycle, Basic Knowledge, A. Number Sense, 2. Quantity and 4. Relationships; consolidated BOE HTML, accessed 21 December 2026.',
 'Primary education has three cycles of two academic years each; Cycle 2 covers Years 3–4. This is a national-minimum proposal only, not an autonomous-community, school-level or per-year curriculum alignment. Local educator review remains outstanding.'
) on conflict (progression_id) do nothing;

insert into private.curriculum_crosswalks(
 crosswalk_id,outcome_id,profile_id,source_id,candidate_reference,mapping_status,review_note
) values (
 'xw-spain-maths-fractions-cycle2',
 'math-fractions-whole-equal-parts',
 'spain-national-minimum-maths-primary',
 'spain-rd-157-2022-primary',
 'Royal Decree 157/2022, Annex II — Mathematics — Second Cycle — A. Number Sense — 2. Quantity; 4. Relationships',
 'proposed_unverified',
 'Candidate connection to Spain national-minimum Cycle 2 fractions content. Two-year-cycle reference only, not per-year or autonomous-community alignment; educator review required.'
) on conflict (crosswalk_id) do nothing;

create or replace function public.curriculum_catalogue_preview_v1(p_system_code text default null)
returns jsonb language sql stable security definer set search_path = ''
as $function$
select jsonb_build_object(
 'release_id','global-curriculum-initial-release','release_version','0.4.0','environment','staging_preview',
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
revoke all on function public.curriculum_catalogue_preview_v1(text) from public,anon,authenticated;
grant execute on function public.curriculum_catalogue_preview_v1(text) to service_role;
comment on table private.curriculum_profiles is 'Private education-system profiles. Metadata registration is not curriculum approval or complete jurisdiction coverage.';
comment on table private.curriculum_sources is 'Official-source metadata only; content remains un-ingested pending rights and educator review.';
