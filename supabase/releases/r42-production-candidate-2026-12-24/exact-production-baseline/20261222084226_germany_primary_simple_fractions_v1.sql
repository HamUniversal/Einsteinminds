-- Global Curriculum Registry v0.6.0: narrowly scoped Germany end-of-primary simple fractions in measures.
-- KMK standards are a national reference; Land-specific curricula remain separately controlled.
update private.curriculum_profiles
set coverage_status='under_review',
 level_scope='KMK primary-level standards with the stated target at end of Jahrgangsstufe 4; each Land controls local curriculum and implementation',
 notes='One source-linked, proposed_unverified observation covers only common simple fractions in measurement contexts at the end of Jahrgangsstufe 4. The KMK standard is a national reference point; it is not a uniform grade-by-grade curriculum, and all 16 Länder curricula remain separate and unregistered.'
where profile_id='germany-kmk-mathematics-primary-standards';

update private.curriculum_sources
set title='Bildungsstandards für das Fach Mathematik — Primarbereich',
 source_type='national_education_standards_pdf',
 source_url='https://www.kmk.org/fileadmin/Dateien/veroeffentlichungen_beschluesse/2022/2022_06_23-Bista-Primarbereich-Mathe.pdf',
 version_label='KMK resolution 15 October 2004, revised edition adopted 23 June 2022',
 published_or_updated='Revised primary mathematics standards adopted 23 June 2022; defines target competences at end of Jahrgangsstufe 4',
 notes='Primary-level KMK educational standards; fractions are referenced in the end-of-Jahrgangsstufe-4 measurement strand as common simple fractions used with measures. This is a national reference; each Land controls local curricula. Only a short original paraphrase and exact locator are registered.'
where source_id='germany-kmk-maths-primary-2022';

insert into private.curriculum_progression_observations(
 progression_id,profile_id,source_id,subject_area,level_label,strand,candidate_references,
 observation_summary,mapping_status,source_locator,review_note
) values (
 'germany-maths-simple-fractions-measures-grade4',
 'germany-kmk-mathematics-primary-standards',
 'germany-kmk-maths-primary-2022',
 'mathematics',
 'Jahrgangsstufe 4',
 'Größen und Messen — einfache Brüche im Zusammenhang mit Größen',
 array['KMK Bildungsstandards Mathematik Primarbereich (2022), Leitidee Größen und Messen, Über Größenvorstellungen verfügen, end-of-Jahrgangsstufe-4 expectation','Source examples: 1/2 m; three-quarter hour; 1/4 l']::text[],
 'At the end of Jahrgangsstufe 4, understand common simple fractions when they describe familiar measures and quantities, for example one-half metre, three-quarters of an hour and one-quarter litre. This source observation covers measurement contexts only; it does not establish a general fractions operations sequence.',
 'proposed_unverified',
 'KMK Bildungsstandards für das Fach Mathematik — Primarbereich (resolution 15 October 2004, revised 23 June 2022), printed page 15, Leitidee Größen und Messen, section Über Größenvorstellungen verfügen, final bullet point.',
 'The standard describes target competences at the end of Jahrgangsstufe 4. The observation is limited to common simple fractions in measurement contexts, not a year-by-year teaching sequence or a Land-specific curriculum. Educator review and Land-level alignment remain outstanding.'
) on conflict (progression_id) do nothing;

insert into private.curriculum_crosswalks(
 crosswalk_id,outcome_id,profile_id,source_id,candidate_reference,mapping_status,review_note
) values (
 'xw-germany-maths-simple-fractions-measures-grade4',
 'math-fractions-whole-equal-parts',
 'germany-kmk-mathematics-primary-standards',
 'germany-kmk-maths-primary-2022',
 'KMK 2022 primary mathematics standards, end of Jahrgangsstufe 4, measurement strand — common simple fractions used with measures.',
 'proposed_unverified',
 'A narrow candidate relationship to everyday measurement fractions at the end of Jahrgangsstufe 4 only. No national per-grade sequence, Land curriculum alignment or approval is claimed.'
) on conflict (crosswalk_id) do nothing;

create or replace function public.curriculum_catalogue_preview_v1(p_system_code text default null)
returns jsonb language sql stable security definer set search_path = ''
as $function$
select jsonb_build_object(
 'release_id','global-curriculum-initial-release','release_version','0.6.0','environment','staging_preview',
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
