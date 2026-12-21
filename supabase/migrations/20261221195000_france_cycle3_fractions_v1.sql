-- Global Curriculum Registry v0.5.0: France Cycle 3 fractions progression by official level.
-- Current official implementation guidance confirms the 2025 programme is active at all three levels
-- from school year 2026-2027. Only original paraphrases and source locators are stored.
update private.curriculum_profiles
set coverage_status='under_review',
 notes='Cycle 3 only: CM1, CM2 and Sixième. The April 2025 mathematics programme is fully in application across all three levels from school year 2026–2027. Three source-linked fractions observations are registered separately by exact level and remain proposed_unverified. This national programme profile does not assert educator approval or complete local adaptation coverage.'
where profile_id='france-national-mathematics-cycle3';

update private.curriculum_sources
set published_or_updated='Phased in for CM1 and Sixième from 2025–26 and CM2 from 2026–27; all Cycle 3 levels in application in 2026–27 per current éduscol guidance.',
 notes='Arrêté of 10 April 2025, Bulletin officiel No. 16 of 17 April 2025. Article 3 defines the phased start dates; the official éduscol Cycle 3 page states the programme is in application at all levels from rentrée 2026–27.'
where source_id='france-cycle3-maths-decree-2025';

insert into private.curriculum_sources(
 source_id,profile_id,title,authority,source_type,source_url,version_label,
 published_or_updated,accessed_on,rights_state,extraction_state,notes
) values
('france-cycle3-maths-programme-pdf-2025','france-national-mathematics-cycle3','Programme de mathématiques pour le cycle 3','French Ministry of National Education — Bulletin officiel','official_mathematics_programme_pdf','https://www.education.gouv.fr/sites/default/files/Bulletin_officiel_MENJS_2025_04_17_BO16-1744875208.pdf','Bulletin officiel n° 16 du 17 avril 2025; arrêté du 10 avril 2025, NOR MENE2504620A','Official programme for CM1, CM2 and Sixième; current PDF checked 21 December 2026','2026-12-21','metadata_only_pending_rights_review','metadata_only','Official programme PDF, Annex on Mathematics Cycle 3. Fractions references are in the CM1, CM2 and Sixième subsections (printed pages 367, 372 and 376). Only short original paraphrases and locators are registered; no source text or exercises are copied.'),
('france-eduscol-cycle3-implementation-2026','france-national-mathematics-cycle3','Ressources d’accompagnement du programme de mathématiques au cycle 3','French Ministry of National Education — éduscol / DGESCO','official_curriculum_implementation_portal','https://eduscol.education.gouv.fr/5712/ressources-d-accompagnement-du-programme-de-mathematiques-au-cycle-3','Official Cycle 3 programme implementation guidance; December 2026 portal','Official portal states the April 2025 programme is in application at all Cycle 3 levels from school year 2026–2027','2026-12-21','metadata_only_pending_rights_review','metadata_only','Used to verify current rollout status, not as a substitute for the official programme PDF. The 2025 order phased in CM1 and Sixième in 2025–26 and CM2 in 2026–27; éduscol now states all Cycle 3 levels are covered from rentrée 2026–27.')
on conflict (source_id) do nothing;

insert into private.curriculum_progression_observations(
 progression_id,profile_id,source_id,subject_area,level_label,strand,candidate_references,
 observation_summary,mapping_status,source_locator,review_note
) values
('france-maths-fractions-cm1','france-national-mathematics-cycle3','france-cycle3-maths-programme-pdf-2025','mathematics','CM1','Nombres, calcul et résolution de problèmes — fractions','array[''Bulletin officiel n°16 du 17 avril 2025, programme de mathématiques cycle 3, CM1 — Les fractions, objectifs d’apprentissage'',''CM1 fraction denominator scope: 20 maximum, except decimal fractions up to denominator 100'']::text[]','For CM1, extend fraction study beyond 1. Interpret fractions as equal parts of a whole, measures and numbers on a number line; use unit fractions as multiplicative operators on quantities. Read, represent and write fractions, decompose fractions greater than 1 into an integer plus a proper fraction, bound and locate fractions, compare them, add and subtract them, and determine a fraction of a quantity. Ordinary denominators are at most 20, except decimal fractions which may use denominator 100.','proposed_unverified','Bulletin officiel n°16, mathematics programme Cycle 3, CM1 section, Les fractions; printed PDF page 367, Annex — learning objectives table.','Exact CM1 programme subsection. The denominator bound excludes decimal fractions as stated in the source. This is a source-linked candidate, not a local teacher-reviewed lesson sequence or approved alignment.'),
('france-maths-fractions-cm2','france-national-mathematics-cycle3','france-cycle3-maths-programme-pdf-2025','mathematics','CM2','Nombres, calcul et résolution de problèmes — fractions','array[''Bulletin officiel n°16 du 17 avril 2025, programme de mathématiques cycle 3, CM2 — Les fractions, objectifs d’apprentissage'',''CM2 fraction denominator scope: 60 maximum; decimal fractions may use denominators 100 or 1,000'']::text[]','For CM2, consolidate the previous year''s meanings of fractions as equal parts, measures and numbers on a number line. Extend their multiplicative-operator role to finding fractions of quantities or measures. Read, represent and write fractions, decompose fractions greater than 1, bound and place them on a number line, compare, add and subtract fractions, calculate an integer times a fraction, and determine a fraction of a quantity. Ordinary denominators are at most 60; decimal fractions may use denominators 100 or 1,000.','proposed_unverified','Bulletin officiel n°16, mathematics programme Cycle 3, CM2 section, Les fractions; printed PDF page 372, Annex — learning objectives table.','Exact CM2 programme subsection. The denominator bound distinguishes ordinary fractions from decimal fractions. Do not infer a national school sequence beyond the official CM2 outcomes; educator review remains open.'),
('france-maths-fractions-sixieme','france-national-mathematics-cycle3','france-cycle3-maths-programme-pdf-2025','mathematics','Sixième','Nombres, calcul et résolution de problèmes — fractions','array[''Bulletin officiel n°16 du 17 avril 2025, programme de mathématiques cycle 3, Sixième — Les fractions'',''Sixième fractions: quotient meaning, problem solving, multiplication by an integer, comparison/equality, percentage operator'']::text[]','For Sixième, develop the quotient meaning of a fraction and connect it explicitly with division through equal-sharing representations and problem solving. Maintain earlier part-whole and measurement meanings, use fractions multiplicatively on numbers including percentage contexts, multiply a fraction by an integer, and compare fractions including equality. No general denominator ceiling is asserted by this observation.','proposed_unverified','Bulletin officiel n°16, mathematics programme Cycle 3, Sixième section, Les fractions; printed PDF page 376, Annex — quotient meaning and fraction objectives.','Exact Sixième subsection. The focus is the quotient interpretation and its connection to division; no denominator limit is inferred. This remains a source-linked candidate pending educator review.')
on conflict (progression_id) do nothing;

insert into private.curriculum_crosswalks(
 crosswalk_id,outcome_id,profile_id,source_id,candidate_reference,mapping_status,review_note
) values (
 'xw-france-maths-fractions-cycle3',
 'math-fractions-whole-equal-parts',
 'france-national-mathematics-cycle3',
 'france-cycle3-maths-programme-pdf-2025',
 '2025 Cycle 3 mathematics programme — CM1, CM2 and Sixième fractions subsections; see the three level-specific source-located progression observations.',
 'proposed_unverified',
 'Single profile-level crosswalk candidate for the Cycle 3 fractions pathway. Detailed CM1, CM2 and Sixième observations stay separate; no teacher-approved sequence or cross-country equivalence is claimed.'
) on conflict (crosswalk_id) do nothing;

create or replace function public.curriculum_catalogue_preview_v1(p_system_code text default null)
returns jsonb language sql stable security definer set search_path = ''
as $function$
select jsonb_build_object(
 'release_id','global-curriculum-initial-release','release_version','0.5.0','environment','staging_preview',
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
