-- Global Curriculum Progression v1. Adds source-traceable, short original paraphrases only.
-- No copied standards prose, textbook pages, assessment items, or learner data are stored.
create table if not exists private.curriculum_progression_observations (
  progression_id text primary key,
  profile_id text not null references private.curriculum_profiles(profile_id),
  source_id text not null references private.curriculum_sources(source_id),
  subject_area text not null,
  level_label text not null,
  strand text not null,
  candidate_references text[] not null default '{}',
  observation_summary text not null,
  mapping_status text not null check (mapping_status in ('not_assessed','proposed_unverified','educator_reviewed','approved','rejected')),
  source_locator text not null,
  review_note text not null,
  created_at timestamptz not null default now()
);
create index if not exists curriculum_progression_profile_subject_idx
  on private.curriculum_progression_observations(profile_id,subject_area,level_label);
alter table private.curriculum_progression_observations enable row level security;
revoke all on table private.curriculum_progression_observations from public, anon, authenticated;
grant select, insert, update on table private.curriculum_progression_observations to service_role;

insert into private.curriculum_profiles(
 profile_id,system_code,title,jurisdiction,level_scope,subject_scopes,structure,coverage_status,localization_languages,notes
) values (
 'india-ncert-foundational-math-class3','IND',
 'NCERT Maths Mela — Class 3 Mathematics textbook sample',
 'India — NCERT textbook sample','Class 3; textbook reference only',
 array['mathematics'],
 'NCERT textbook developed with reference to NEP 2020 and NCF-SE 2023; it is a national textbook sample and does not establish adoption by every board or state.',
 'registered_metadata_only',array['en'],
 'The About the Book page lists an introduction to fractions. The PDF is metadata-only; copyright prohibits storage/reproduction without prior permission.'
)
on conflict (profile_id) do nothing;

update private.curriculum_sources
set source_url='https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220510531636118932.pdf',
    notes='Official 2022 compulsory-education mathematics curriculum standard. Stage 2 covers Grades 3–4 and Stage 3 covers Grades 5–6; grade-band observations are paraphrased separately.'
where source_id='china-moe-2022-curriculum-standard-pdf';

insert into private.curriculum_sources(
 source_id,profile_id,title,authority,source_type,source_url,version_label,published_or_updated,
 accessed_on,rights_state,extraction_state,notes
) values
(
 'canada-ontario-g4-math-b1','canada-ontario-maths-grades-1-8',
 'Ontario Mathematics Curriculum — Grade 4, Strand B1 Number Sense',
 'Ontario Ministry of Education / DCP curriculum portal','official_curriculum_expectations_page',
 'https://www.dcp.edu.gov.on.ca/en/curriculum/elementary-mathematics/grades/g4-math/strand-b/b1',
 'Ontario Mathematics Curriculum, Grade 4 (2020 curriculum portal)',
 'Current DCP online curriculum page; access date recorded','2026-12-21',
 'metadata_only_pending_rights_review','metadata_only',
 'Current official portal identifies Grade 4 expectations B1.4–B1.6 on representing, comparing and counting fractions. Only metadata and short paraphrases are stored.'
),
(
 'india-ncert-maths-mela-class3-2026-27','india-ncert-foundational-math-class3',
 'Maths Mela — Textbook of Mathematics for Class 3',
 'National Council of Educational Research and Training (NCERT)','official_textbook_metadata',
 'https://www.ncert.nic.in/textbook/pdf/cemm1ps.pdf',
 'First edition April 2024; Reprint 2026–27',
 'First edition April 2024; current PDF states Reprint 2026–27','2026-12-21',
 'metadata_only_pending_rights_review','metadata_only',
 'The About the Book page lists an introduction to fractions. Copyright © NCERT 2024, all rights reserved; no textbook pages or exercises are copied or stored.'
)
on conflict (source_id) do nothing;

insert into private.curriculum_crosswalks(
 crosswalk_id,outcome_id,profile_id,source_id,candidate_reference,mapping_status,review_note
) values (
 'xw-india-ncert-class3-fractions-intro','math-fractions-whole-equal-parts',
 'india-ncert-foundational-math-class3','india-ncert-maths-mela-class3-2026-27',
 'Class 3 Maths Mela — Introduction to Fractions chapter','proposed_unverified',
 'NCERT About the Book confirms an introduction-to-fractions chapter, but exact chapter objectives and alignment to this original outcome have not been educator-reviewed; textbook content remains rights restricted.'
)
on conflict (crosswalk_id) do nothing;

insert into private.curriculum_progression_observations(
 progression_id,profile_id,source_id,subject_area,level_label,strand,candidate_references,
 observation_summary,mapping_status,source_locator,review_note
) values
('us-math-fractions-grade-3','us-common-core-math-reference','us-common-core-math','mathematics','Grade 3','Number and Operations—Fractions',
 array['3.NF.A.1','3.NF.A.2','3.NF.A.3'],
 'Build the meaning of unit and non-unit fractions as equal parts of a whole; locate fractions on number lines; explain simple equivalence and compare fraction sizes.',
 'proposed_unverified','Common Core State Standards for Mathematics, Grade 3, 3.NF (PDF printed page 24)',
 'Source identifiers located. Einstein Minds outcome equivalence, local state adoption and grade placement need educator review.'),
('us-math-fractions-grade-4','us-common-core-math-reference','us-common-core-math','mathematics','Grade 4','Number and Operations—Fractions',
 array['4.NF.A.1','4.NF.A.2','4.NF.B.3','4.NF.B.4'],
 'Extend equivalence and ordering, compare different numerators and denominators while holding the whole constant, build fractions from unit fractions, add/subtract like denominators and multiply a fraction by a whole number.',
 'proposed_unverified','Common Core State Standards for Mathematics, Grade 4, 4.NF (PDF printed page 30)',
 'Candidate references are source-derived; adoption varies by state and official alignment has not been reviewed.'),
('us-math-fractions-grade-5','us-common-core-math-reference','us-common-core-math','mathematics','Grade 5','Number and Operations—Fractions',
 array['5.NF.A.1','5.NF.A.2','5.NF.B.3','5.NF.B.4'],
 'Use equivalent fractions to add and subtract unlike denominators; interpret a fraction as division; extend multiplication to fraction products and contextual problems.',
 'proposed_unverified','Common Core State Standards for Mathematics, Grade 5, 5.NF (PDF printed page 36)',
 'Candidate references are source-derived; adoption varies by state and official alignment has not been reviewed.'),
('england-maths-fractions-year-3','england-national-curriculum-maths','england-national-curriculum-maths','mathematics','Year 3','Number—fractions',
 array['Year 3 programme of study — Number, fractions'],
 'Count in tenths; recognise unit/non-unit fractions of sets and quantities; use fractions as numbers; recognise small-denominator equivalence; add/subtract same-denominator fractions within one whole; compare and order unit fractions and same-denominator fractions.',
 'proposed_unverified','National curriculum in England: mathematics programmes of study, Year 3, Number—fractions',
 'Paraphrased from the official England programme. Map to Einstein Minds outcomes and local school context before any alignment claim.'),
('england-maths-fractions-year-4','england-national-curriculum-maths','england-national-curriculum-maths','mathematics','Year 4','Number—fractions (including decimals)',
 array['Year 4 programme of study — Number, fractions'],
 'Recognise common equivalent-fraction families; calculate fractions of quantities; add/subtract same-denominator fractions; connect fractions with decimals and extend number-line reasoning.',
 'proposed_unverified','National curriculum in England: mathematics programmes of study, Year 4, Number—fractions',
 'Paraphrased from the official England programme; source statements are not reproduced.'),
('england-maths-fractions-year-5','england-national-curriculum-maths','england-national-curriculum-maths','mathematics','Year 5','Number—fractions (including decimals and percentages)',
 array['Year 5 programme of study — Number, fractions'],
 'Compare/order fractions with denominators that are multiples of a common number; write equivalent fractions; work with mixed and improper forms; add/subtract same or related denominators; multiply proper and mixed fractions by whole numbers.',
 'proposed_unverified','National curriculum in England: mathematics programmes of study, Year 5, Number—fractions',
 'Paraphrased from the official England programme; source-to-outcome equivalence remains unreviewed.'),
('canada-ontario-maths-grade-4-fractions','canada-ontario-maths-grades-1-8','canada-ontario-g4-math-b1','mathematics','Grade 4','B1 Number Sense',
 array['B1.4','B1.5','B1.6'],
 'Represent halves through tenths with models and standard notation; explain numerator and denominator; compare/order equal-share fractions and count by unit fractions.',
 'proposed_unverified','Ontario DCP curriculum portal, Grade 4 Mathematics, Strand B1, specific expectations B1.4–B1.6',
 'Current official DCP portal checked. Mapping to Einstein Minds outcomes and any local implementation are not approved.'),
('china-maths-fractions-stage-2','china-compulsory-education-2022','china-moe-2022-curriculum-standard-pdf','mathematics','Stage 2 (Grades 3–4)','Number and Algebra — Numbers and Operations',
 array['2022 Mathematics Curriculum Standard — Stage 2 (Grades 3–4)'],
 'The stage outcome introduces decimals and fractions in contexts and expects simple addition/subtraction with decimals and fractions, alongside integer operations.',
 'proposed_unverified','Compulsory Education Mathematics Curriculum Standards (2022), Stage 2 (Grades 3–4)',
 'Paraphrased from the official Chinese-language standard. Translation, exact content requirements, school implementation and outcome equivalence need expert review.'),
('china-maths-fractions-stage-3','china-compulsory-education-2022','china-moe-2022-curriculum-standard-pdf','mathematics','Stage 3 (Grades 5–6)','Number and Algebra — Numbers and Operations',
 array['2022 Mathematics Curriculum Standard — Stage 3 (Grades 5–6)'],
 'The stage outcome deepens understanding of decimals and fractions and expects the four operations with them, with explicit attention to consistent units and operation reasoning.',
 'proposed_unverified','Compulsory Education Mathematics Curriculum Standards (2022), Stage 3 (Grades 5–6)',
 'Paraphrased from the official Chinese-language standard. Translation, exact content requirements, school implementation and outcome equivalence need expert review.'),
('finland-maths-fractions-local-curriculum-gap','finland-basic-education-national-core','finland-national-core-basic-education','mathematics','Grades 1–9 — national core and local curriculum overlay','Mathematics',
 array[]::text[],
 'The national core curriculum is the national framework and local municipalities/schools elaborate it. A grade-specific fractions progression has not yet been verified in the sources registered for this release.',
 'not_assessed','Finnish National Agency for Education, National Core Curriculum for Basic Education portal',
 'Do not infer specific fraction grade placement from the broad national-core page. Retrieve the relevant subject and local curriculum documents before mapping.'),
('singapore-maths-fractions-primary-3','singapore-primary-mathematics-p1-p6','singapore-primary-maths-oct-2025','mathematics','Primary 3','Number and Algebra — Fractions',
 array['Primary Three — Equivalent fractions','Primary Three — Addition and Subtraction'],
 'Work with equivalent fractions and simplest forms; compare/order unlike fractions with denominators up to 12; add/subtract related fractions within one whole with denominators up to 12.',
 'proposed_unverified','Singapore MOE 2021 Primary Mathematics Syllabus, updated October 2025, Primary Three (printed page 35)',
 'Official syllabus is copyright-protected. Only source IDs and original short paraphrase are stored; exact mapping and rights review remain open.'),
('singapore-maths-fractions-primary-4','singapore-primary-mathematics-p1-p6','singapore-primary-maths-oct-2025','mathematics','Primary 4','Number and Algebra — Fractions',
 array['Primary Four — Mixed Numbers and Improper Fractions','Primary Four — Fraction of a Set','Primary Four — Addition and Subtraction'],
 'Work with mixed/improper fractions and fractions of a set; add/subtract fractions with denominators up to 12, with no more than two different denominators; link fraction and decimal representations.',
 'proposed_unverified','Singapore MOE 2021 Primary Mathematics Syllabus, updated October 2025, Primary Four (printed pages 37–38)',
 'Official syllabus is copyright-protected. Only source IDs and original short paraphrase are stored; exact mapping and rights review remain open.'),
('india-ncert-maths-fractions-class-3','india-ncert-foundational-math-class3','india-ncert-maths-mela-class3-2026-27','mathematics','Class 3','Whole numbers and operations; Introduction to fractions',
 array['Maths Mela Class 3 — About the Book: introduction to fractions'],
 'The NCERT Class 3 textbook About the Book section lists an introduction to fractions among its chapter topics; chapter-level outcomes have not yet been extracted or educator-reviewed.',
 'not_assessed','NCERT Maths Mela, Textbook of Mathematics for Class 3, About the Book; PDF states Reprint 2026–27',
 'NCERT textbook has all-rights-reserved reproduction terms. Store metadata only; do not copy questions, chapter text or artwork.')
on conflict (progression_id) do nothing;

create or replace function public.curriculum_catalogue_preview_v1(p_system_code text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'release_id', 'global-curriculum-initial-release',
    'release_version', '0.2.0',
    'environment', 'staging_preview',
    'profiles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile_id', p.profile_id,
        'system_code', p.system_code,
        'system_name', s.display_name,
        'title', p.title,
        'jurisdiction', p.jurisdiction,
        'level_scope', p.level_scope,
        'subject_scopes', p.subject_scopes,
        'coverage_status', p.coverage_status,
        'notes', p.notes,
        'sources', coalesce((
          select jsonb_agg(jsonb_build_object(
            'source_id', src.source_id,
            'title', src.title,
            'authority', src.authority,
            'source_url', src.source_url,
            'version_label', src.version_label,
            'rights_state', src.rights_state,
            'extraction_state', src.extraction_state
          ) order by src.source_id)
          from private.curriculum_sources src
          where src.profile_id = p.profile_id
        ), '[]'::jsonb)
      ) order by p.system_code,p.profile_id)
      from private.curriculum_profiles p
      join private.curriculum_systems s on s.system_code = p.system_code
      where p_system_code is null or p.system_code = p_system_code
    ), '[]'::jsonb),
    'starter_outcomes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'outcome_id', o.outcome_id,
        'title', o.title,
        'objective', o.objective,
        'prerequisite_ids', o.prerequisite_ids,
        'level_assignment', o.level_assignment,
        'review_status', o.review_status
      ) order by o.outcome_id)
      from private.curriculum_outcomes o
    ), '[]'::jsonb),
    'progression_observations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'progression_id', po.progression_id,
        'profile_id', po.profile_id,
        'source_id', po.source_id,
        'subject_area', po.subject_area,
        'level_label', po.level_label,
        'strand', po.strand,
        'candidate_references', po.candidate_references,
        'observation_summary', po.observation_summary,
        'mapping_status', po.mapping_status,
        'source_locator', po.source_locator,
        'review_note', po.review_note
      ) order by po.profile_id,po.level_label)
      from private.curriculum_progression_observations po
      join private.curriculum_profiles p on p.profile_id = po.profile_id
      where p_system_code is null or p.system_code = p_system_code
    ), '[]'::jsonb)
  );
$function$;
revoke all on function public.curriculum_catalogue_preview_v1(text) from public, anon, authenticated;
grant execute on function public.curriculum_catalogue_preview_v1(text) to service_role;
comment on table private.curriculum_progression_observations is
  'Private source-traceable progression summaries. Paraphrased metadata only; mappings remain unapproved until educator and rights review.';
