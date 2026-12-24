-- Additive Global Curriculum Mathematics expansion v0.8.0.
-- Inserts metadata-only, source-traceable observations. Existing profiles and learner data are untouched.
insert into private.curriculum_sources(
 source_id,profile_id,title,authority,source_type,source_url,version_label,published_or_updated,
 accessed_on,rights_state,extraction_state,notes
) values (
 'canada-ontario-g6-math-b1','canada-ontario-maths-grades-1-8','Ontario Mathematics Curriculum — Grade 6, Strand B1 Number Sense','Ontario Ministry of Education / DCP curriculum portal',
 'official_curriculum_expectations_page','https://www.dcp.edu.gov.on.ca/en/curriculum/elementary-mathematics/grades/g6-math/strand-b/b1','Ontario Mathematics Curriculum, Grade 6 (2020 curriculum portal)',
 'Ontario Mathematics Curriculum 2020; current DCP portal page','2026-12-22','metadata_only_pending_rights_review',
 'metadata_only','The official DCP Grade 6 B1 page identifies Number Sense and the Rational Numbers sub-strand. Only metadata and a short original paraphrase are stored; detailed expectation and local educator review remain outstanding.'
) on conflict (source_id) do nothing;

insert into private.curriculum_progression_observations(
 progression_id,profile_id,source_id,subject_area,level_label,strand,candidate_references,
 observation_summary,mapping_status,source_locator,review_note
) values
('us-math-rational-numbers-grade-6','us-common-core-math-reference','us-common-core-math','mathematics','Grade 6','The Number System — rational numbers',array['6.NS.C.5','6.NS.C.6','6.NS.C.7','6.NS.C.8']::text[],'Extend the number system to positive and negative rational quantities; locate rational numbers on number lines and in the coordinate plane; compare and order rational values; interpret absolute value and solve coordinate-plane distance problems.','proposed_unverified','Common Core State Standards for Mathematics, Grade 6, The Number System, 6.NS.C.5–8.','This is a rational-number continuation beyond the existing Grade 5 fractions entries, not a complete Grade 6 mathematics map. Common Core adoption and local sequencing vary by state; Einstein Minds alignment remains unreviewed.'),
('england-maths-fractions-year-2','england-national-curriculum-maths','england-national-curriculum-maths','mathematics','Year 2','Number — fractions',array['Year 2 programme of study — Number, fractions']::text[],'Develop part-whole understanding by finding one-third, one-quarter, two-quarters and three-quarters of shapes, lengths, sets and quantities; connect two-quarters with one-half; place simple fractions on number lines.','proposed_unverified','National curriculum in England: mathematics programmes of study, Year 2, Number — fractions.','The statutory programme is set out by year, but schools have flexibility in sequencing teaching across the key stage. This paraphrase is a source-linked candidate, not a school-specific teaching sequence or approved Einstein Minds alignment.'),
('england-maths-fractions-year-6','england-national-curriculum-maths','england-national-curriculum-maths','mathematics','Year 6','Number — fractions, decimals and percentages',array['Year 6 programme of study — Number, fractions']::text[],'Simplify fractions and use common factors or multiples to compare and calculate with different denominators; work with fractions greater than one and mixed numbers; add and subtract unlike-denominator fractions; multiply proper fractions and divide proper fractions by whole numbers; connect fractions with decimal representations.','proposed_unverified','National curriculum in England: mathematics programmes of study, Year 6, Number — fractions.','Short original paraphrase of the Year 6 programme. School sequencing may vary within the key stage; local educator validation and outcome mapping remain outstanding.'),
('canada-ontario-maths-grade-6-rational-numbers','canada-ontario-maths-grades-1-8','canada-ontario-g6-math-b1','mathematics','Grade 6','B1 Number Sense — Rational Numbers',array['Grade 6, Strand B1 — Number Sense (Rational Numbers)']::text[],'Extend number sense to rational numbers and connect their representations and uses in mathematical and everyday contexts.','proposed_unverified','Ontario DCP Mathematics Curriculum, Grade 6, Strand B1 Number Sense — Rational Numbers.','The official Grade 6 DCP page identifies the Rational Numbers sub-strand. This deliberately high-level paraphrase does not assert detailed expectations or code-level coverage not independently reviewed; Ontario educator validation remains outstanding.'),
('canada-ontario-maths-grade-7-rational-number-operations','canada-ontario-maths-grades-1-8','canada-ontario-math-gr1-8','mathematics','Grade 7','Number — rational numbers and fraction operations',array['Ontario Mathematics Curriculum 2020, Grade 7 — Number']::text[],'Develop rational-number fluency, including addition and subtraction of fractions by using equivalent representations and reasoning about common denominators.','proposed_unverified','Ontario Ministry of Education, Math curriculum for Grades 1–8, Grade 7 Number section.','Original summary from the Ontario Ministry''s curriculum overview. This is an Ontario-specific summary, not a Canada-wide curriculum statement or an approved mapping to Einstein Minds outcomes.'),
('canada-ontario-maths-grade-8-fraction-decimal-percent','canada-ontario-maths-grades-1-8','canada-ontario-math-gr1-8','mathematics','Grade 8','Number — fractions, decimals, percentages and proportional reasoning',array['Ontario Mathematics Curriculum 2020, Grade 8 — Number']::text[],'Connect fractions, decimals and percentages as equivalent representations and use proportional reasoning to solve contextual problems.','proposed_unverified','Ontario Ministry of Education, Math curriculum for Grades 1–8, Grade 8 Number section.','Original high-level summary from the Ontario Ministry curriculum overview. The observation is Ontario-specific; detailed DCP expectation mapping and local educator validation remain outstanding.'),
('china-maths-rational-numbers-stage-4','china-compulsory-education-2022','china-moe-2022-curriculum-standard-pdf','mathematics','Stage 4 (Grades 7–9)','Number and Algebra — rational numbers',array['2022 Mathematics Curriculum Standard — Stage 4 (Grades 7–9), Rational Numbers']::text[],'Extend number understanding to negative and rational numbers; represent, compare and order rational values; interpret opposites and absolute value; and calculate with rational numbers using the four operations and appropriate operation rules.','proposed_unverified','Compulsory Education Mathematics Curriculum Standards (2022), Mathematics, Stage 4 (Grades 7–9), Number and Algebra — Rational Numbers.','Paraphrased from the official Chinese-language 2022 standard. Translation accuracy, exact grade distribution within the three-year stage, local implementation and outcome equivalence require expert review; do not present this as a separate Grade 7, 8 or 9 sequence.'),
('singapore-maths-fractions-primary-5-standard','singapore-primary-mathematics-p1-p6','singapore-primary-maths-oct-2025','mathematics','Primary 5 (Standard)','Number and Algebra — Fractions (Standard Mathematics)',array['2021 Primary Mathematics Syllabus, Primary Five, Standard Mathematics — Fractions']::text[],'Connect fractions with division and decimal representations; work with mixed numbers; add and subtract mixed numbers; and extend multiplication to whole-number and fraction factors in contextual problems.','proposed_unverified','Singapore MOE, 2021 Primary Mathematics Syllabus (updated October 2025), Primary Five, Standard Mathematics, Fractions.','The level label explicitly specifies the Standard Mathematics track. Foundation-track content is not represented by this observation; learners must select the exact label rather than a generic Primary 5 label. Syllabus wording is not reproduced; educator and rights review remain open.'),
('singapore-maths-fractions-primary-6-standard','singapore-primary-mathematics-p1-p6','singapore-primary-maths-oct-2025','mathematics','Primary 6 (Standard)','Number and Algebra — Fractions (Standard Mathematics)',array['2021 Primary Mathematics Syllabus, Primary Six, Standard Mathematics — Fractions']::text[],'Extend fraction division, including dividing a proper fraction by a whole number and dividing a whole number or proper fraction by a proper fraction; connect fraction reasoning with ratio contexts.','proposed_unverified','Singapore MOE, 2021 Primary Mathematics Syllabus (updated October 2025), Primary Six, Standard Mathematics, Fractions.','The level label explicitly specifies the Standard Mathematics track. Foundation-track content is not represented by this observation; learners must select the exact label rather than a generic Primary 6 label. Syllabus wording is not reproduced; educator and rights review remain open.'),
('india-cbse-maths-rational-numbers-class-9-2026-27','india-cbse-secondary-mathematics-2026-27','india-cbse-class9-maths-2026-27','mathematics','Class IX (2026–27)','Number System — Rational Numbers',array['CBSE Mathematics Class IX 2026–27, Unit 1: Number System — Rational Numbers']::text[],'Develop understanding of rational numbers, represent them on the number line, reason about density by finding rational numbers between two rationals, and connect rational numbers with decimal representations.','proposed_unverified','CBSE Mathematics Class IX Syllabus 2026–27, Unit 1 — Number System, rational-number competencies.','This progression is CBSE Class IX-specific for academic year 2026–27, not an India-wide or NCERT Class IX alignment. The mapping to Einstein Minds outcomes remains unreviewed.')
on conflict (progression_id) do nothing;

-- Production RPC for the bounded Global Curriculum 0.8.0 Mathematics preview.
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
 'release_version','0.8.0',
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
'Returns the metadata-only Global Curriculum 0.8.0 production limited preview to the backend service role. Not official curriculum approval or complete national coverage.';
