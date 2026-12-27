-- Global Curriculum Catalogue v1: metadata-only, staging-first.
-- No learner records, copied standard text, textbook bodies or assessment answers are stored.
-- Fresh Supabase installations do not guarantee a private schema exists.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.curriculum_systems (
  system_code text primary key check (system_code ~ '^[A-Z]{2,4}$'),
  display_name text not null,
  jurisdiction_model text not null,
  scope_note text not null,
  not_included text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists private.curriculum_profiles (
  profile_id text primary key,
  system_code text not null references private.curriculum_systems(system_code),
  title text not null,
  jurisdiction text not null,
  level_scope text not null,
  subject_scopes text[] not null default '{}',
  structure text not null,
  coverage_status text not null check (coverage_status in ('reference_only','registered_metadata_only','under_review','approved','retired')),
  localization_languages text[] not null default '{}',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists private.curriculum_sources (
  source_id text primary key,
  profile_id text not null references private.curriculum_profiles(profile_id),
  title text not null,
  authority text not null,
  source_type text not null,
  source_url text not null unique check (source_url ~ '^https://'),
  version_label text not null,
  published_or_updated text not null default '',
  accessed_on date not null,
  rights_state text not null check (rights_state in ('metadata_only_pending_rights_review','licensed','public_domain_verified','restricted')),
  extraction_state text not null check (extraction_state in ('metadata_only','awaiting_rights_review','parsed_pending_review','approved_for_use')),
  notes text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists private.curriculum_outcomes (
  outcome_id text primary key,
  subject_area text not null,
  strand text not null,
  title text not null,
  objective text not null,
  level_assignment text not null default 'ungraded_global_foundation',
  prerequisite_ids text[] not null default '{}',
  origin text not null check (origin in ('einstein_minds_original','source_derived')),
  review_status text not null check (review_status in ('draft','unreviewed','educator_reviewed','approved')),
  rights_state text not null,
  created_at timestamptz not null default now()
);
create table if not exists private.curriculum_crosswalks (
  crosswalk_id text primary key,
  outcome_id text not null references private.curriculum_outcomes(outcome_id),
  profile_id text not null references private.curriculum_profiles(profile_id),
  source_id text not null references private.curriculum_sources(source_id),
  candidate_reference text,
  mapping_status text not null check (mapping_status in ('not_assessed','proposed_unverified','educator_reviewed','approved','rejected')),
  review_note text not null,
  created_at timestamptz not null default now(),
  unique (outcome_id, profile_id)
);
create table if not exists private.curriculum_ingestion_runs (
  ingestion_run_id bigint generated always as identity primary key,
  source_id text not null references private.curriculum_sources(source_id),
  status text not null check (status in ('queued','fetching','parsed','needs_review','completed','failed')),
  source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[a-f0-9]{64}$'),
  extracted_record_count integer not null default 0 check (extracted_record_count >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  safe_error_code text,
  notes text not null default ''
);

alter table private.curriculum_systems enable row level security;
alter table private.curriculum_profiles enable row level security;
alter table private.curriculum_sources enable row level security;
alter table private.curriculum_outcomes enable row level security;
alter table private.curriculum_crosswalks enable row level security;
alter table private.curriculum_ingestion_runs enable row level security;
revoke all on table private.curriculum_systems, private.curriculum_profiles, private.curriculum_sources,
  private.curriculum_outcomes, private.curriculum_crosswalks, private.curriculum_ingestion_runs
  from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on table private.curriculum_systems, private.curriculum_profiles,
  private.curriculum_sources, private.curriculum_outcomes, private.curriculum_crosswalks,
  private.curriculum_ingestion_runs to service_role;
grant usage, select on sequence private.curriculum_ingestion_runs_ingestion_run_id_seq to service_role;

insert into private.curriculum_systems(system_code,display_name,jurisdiction_model,scope_note,not_included) values
('US','United States','State and local authority','There is no federal national academic curriculum; Common Core is a standards reference, not one US curriculum.','State/district-specific standards and curricula.'),
('ENG','England','National curriculum with school-type qualifications','England only; national curriculum mathematics is organized by Key Stages.','Scotland, Wales, Northern Ireland and school-specific curricula.'),
('CAN','Canada','Provincial and territorial authority','13 provincial/territorial education jurisdictions; Ontario is the first sample only.','The other 12 provincial/territorial curricula.'),
('CHN','China','National compulsory education standards','Registers 2022 compulsory-education programme and subject standards; grade outcomes not extracted.','Upper-secondary and unverified local implementation.'),
('FIN','Finland','National core plus municipal and school curricula','National core is elaborated by municipalities and schools.','Municipal and school-specific overlays.'),
('SGP','Singapore','Ministry of Education subject syllabuses','Primary Mathematics 2021 syllabus updated October 2025; P1–P6 from 2026.','Secondary levels and other subjects.'),
('IND','India','National framework plus board/state curricula','NCF-SE 2023 plus CBSE Class IX Mathematics 2026–27 is one board sample.','Other grades, boards and state curricula.')
on conflict (system_code) do nothing;

insert into private.curriculum_profiles(profile_id,system_code,title,jurisdiction,level_scope,subject_scopes,structure,coverage_status,localization_languages,notes) values
('us-common-core-math-reference','US','Common Core Mathematics — standards reference','United States / multi-state reference','K–12 standards reference; starter outcomes ungraded',array['mathematics'],'Standards reference; states/local districts determine adopted standards and curricula.','reference_only',array['en'],'Do not label federal or universal.'),
('england-national-curriculum-maths','ENG','National Curriculum in England — Mathematics','England','Key Stages 1–4; starter outcomes ungraded',array['mathematics'],'National subject programmes of study organized by Key Stage and year.','registered_metadata_only',array['en'],'England is not a proxy for the whole UK.'),
('canada-ontario-maths-grades-1-8','CAN','Ontario Mathematics Curriculum, Grades 1–8','Ontario, Canada','Grades 1–8',array['mathematics'],'Provincial curriculum with grade-level learning expectations.','registered_metadata_only',array['en','fr'],'Ontario is one provincial sample, not Canadian national coverage.'),
('china-compulsory-education-2022','CHN','Compulsory Education Curriculum Plan and Subject Standards (2022)','Mainland China — compulsory education','Compulsory education; grade-level outcomes not yet extracted',array['mathematics','chinese-language','science'],'National curriculum plan and subject-specific standards.','registered_metadata_only',array['zh','en'],'English release is contextual metadata; Chinese standards require source review.'),
('finland-basic-education-national-core','FIN','National Core Curriculum for Basic Education','Finland','Basic education, Grades 1–9',array['mathematics','languages','science','humanities','arts'],'National core curriculum elaborated by municipalities and schools.','registered_metadata_only',array['fi','sv','en'],'Local curriculum variations are not included.'),
('singapore-primary-mathematics-p1-p6','SGP','MOE Primary Mathematics Syllabus 2021 (October 2025 edition)','Singapore','Primary 1–6; 2021 syllabus applies to Primary 6 from 2026',array['mathematics'],'MOE syllabus organized by content strands and level.','registered_metadata_only',array['en'],'Other subjects and secondary levels are excluded.'),
('india-cbse-secondary-mathematics-2026-27','IND','CBSE Secondary Mathematics — Class IX, 2026–27','India — CBSE board, Class IX','Class IX, academic year 2026–27',array['mathematics'],'Board-specific annual curriculum within the wider national/state framework landscape.','registered_metadata_only',array['en'],'CBSE is one board; do not present as the sole Indian curriculum.')
on conflict (profile_id) do nothing;

insert into private.curriculum_sources(source_id,profile_id,title,authority,source_type,source_url,version_label,published_or_updated,accessed_on,rights_state,extraction_state,notes) values
('us-common-core-math','us-common-core-math-reference','Mathematics Standards — Common Core State Standards Initiative','Common Core State Standards Initiative','official_standards_portal','https://corestandards.org/mathematics-standards/','Current web edition; verify state adoption','Check source edition before mapping','2026-12-21','metadata_only_pending_rights_review','metadata_only','US federal/state/local authority boundary must remain explicit.'),
('england-national-curriculum-maths','england-national-curriculum-maths','National curriculum in England: mathematics programmes of study','UK Department for Education','official_curriculum','https://www.gov.uk/government/publications/national-curriculum-in-england-mathematics-programmes-of-study/national-curriculum-in-england-mathematics-programmes-of-study','National Curriculum for England','Page updated 28 September 2021; verify current status','2026-12-21','metadata_only_pending_rights_review','metadata_only','Applicable to England only.'),
('canada-cmec-education-overview','canada-ontario-maths-grades-1-8','Education in Canada — Overview','Council of Ministers of Education, Canada','official_jurisdiction_overview','https://cmec.ca/680/Overview.html','Current web overview','Verify latest jurisdiction descriptions','2026-12-21','metadata_only_pending_rights_review','metadata_only','Confirms 13 provincial/territorial jurisdictions.'),
('canada-ontario-math-gr1-8','canada-ontario-maths-grades-1-8','Math curriculum for Grades 1–8','Ontario Ministry of Education','official_curriculum_portal','https://www.ontario.ca/page/math-curriculum-grades-1-8','Ontario Mathematics Curriculum 2020','Verify portal amendments','2026-12-21','metadata_only_pending_rights_review','metadata_only','Ontario first provincial sample.'),
('china-moe-2022-curriculum-release','china-compulsory-education-2022','MOE releases compulsory education curriculum program and standards','Ministry of Education of the People''s Republic of China','official_ministry_release','https://en.moe.gov.cn/news/press_releases/202205/t20220507_625532.html','2022 revised programme and standards','MOE release dated 22 April 2022','2026-12-21','metadata_only_pending_rights_review','metadata_only','English announcement; review Chinese primary source before mapping.'),
('china-moe-2022-curriculum-standard-pdf','china-compulsory-education-2022','Compulsory Education Mathematics Curriculum Standards (2022)','Ministry of Education of the People''s Republic of China','official_standard_pdf','https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582346895190.pdf','2022','Confirm edition when ingested','2026-12-21','metadata_only_pending_rights_review','metadata_only','No grade-specific mapping asserted.'),
('finland-national-core-basic-education','finland-basic-education-national-core','National core curriculum for primary and lower secondary (basic) education','Finnish National Agency for Education','official_national_core_curriculum_portal','https://www.oph.fi/en/education-and-qualifications/national-core-curriculum-primary-and-lower-secondary-basic-education','National Core Curriculum for Basic Education 2014','Portal describes national core and local curricula','2026-12-21','metadata_only_pending_rights_review','metadata_only','Local curricula needed for institutional precision.'),
('singapore-primary-maths-oct-2025','singapore-primary-mathematics-p1-p6','2021 Primary Mathematics Syllabus P1–P6 (updated October 2025)','Singapore Ministry of Education','official_syllabus_pdf','https://www.moe.gov.sg/-/media/files/primary/2021-primary-mathematics-syllabus-p1-to-p6-updated-october-2025.pdf','2021 syllabus; updated October 2025','P6 applicability from 2026','2026-12-21','metadata_only_pending_rights_review','metadata_only','Primary syllabus only.'),
('india-ncf-school-education-2023','india-cbse-secondary-mathematics-2026-27','National Curriculum Framework for School Education 2023','National Council of Educational Research and Training','official_framework_portal','https://ncf.ncert.gov.in/ncf-se-2023','NCF-SE 2023','Published 23 August 2023; portal updated 11 August 2026','2026-12-21','metadata_only_pending_rights_review','metadata_only','Framework reference; not one uniform board curriculum.'),
('india-cbse-2026-27-curriculum','india-cbse-secondary-mathematics-2026-27','CBSE Academic Curriculum 2026–27','Central Board of Secondary Education','official_board_curriculum_portal','https://cbseacademic.nic.in/curriculum_2027.html','Academic year 2026–27','2026–27 curriculum portal','2026-12-21','metadata_only_pending_rights_review','metadata_only','Board-specific; other boards/states need their own profiles.'),
('india-cbse-class9-maths-2026-27','india-cbse-secondary-mathematics-2026-27','CBSE Mathematics Class IX Syllabus 2026–27','Central Board of Secondary Education','official_board_syllabus_pdf','https://cbseacademic.nic.in/web_material/CurriculumMain27/SecPart1/Maths_SecP1IX_2026-27.pdf','Class IX, 2026–27','Academic year 2026–27','2026-12-21','metadata_only_pending_rights_review','metadata_only','The syllabus describes alignment to NEP 2020 and NCF-SE 2023.')
on conflict (source_id) do nothing;

insert into private.curriculum_outcomes(outcome_id,subject_area,strand,title,objective,level_assignment,prerequisite_ids,origin,review_status,rights_state) values
('math-fractions-whole-equal-parts','mathematics','number','The whole and equal parts','Represent a fraction as a quantity made from equal-sized parts of a defined whole using objects, area models and number lines.','ungraded_global_foundation',array[]::text[],'einstein_minds_original','draft','original wording; owner review pending'),
('math-fractions-numerator-denominator','mathematics','number','Numerator and denominator','Explain what the numerator counts and what the denominator specifies in a fraction, connecting symbols to equal-part representations.','ungraded_global_foundation',array['math-fractions-whole-equal-parts'],'einstein_minds_original','draft','original wording; owner review pending'),
('math-fractions-number-line','mathematics','number','Fractions as numbers','Locate and interpret simple fractions on a number line and explain their relationship to zero, one and equal intervals.','ungraded_global_foundation',array['math-fractions-whole-equal-parts'],'einstein_minds_original','draft','original wording; owner review pending'),
('math-fractions-equivalence','mathematics','number','Equivalent fractions','Generate and justify equivalent fractions using visual models and multiplicative relationships.','ungraded_global_foundation',array['math-fractions-numerator-denominator','math-fractions-number-line'],'einstein_minds_original','draft','original wording; owner review pending'),
('math-fractions-compare-order','mathematics','number','Compare and order fractions','Compare and order fractions using visual models, number lines, common units or equivalent forms, and explain the reasoning.','ungraded_global_foundation',array['math-fractions-equivalence'],'einstein_minds_original','draft','original wording; owner review pending')
on conflict (outcome_id) do nothing;

insert into private.curriculum_crosswalks(crosswalk_id,outcome_id,profile_id,source_id,candidate_reference,mapping_status,review_note) values
('xw-us-fractions-equal-parts','math-fractions-whole-equal-parts','us-common-core-math-reference','us-common-core-math','CCSS.MATH.CONTENT.3.NF.A.1','proposed_unverified','Candidate identifier only; verify text, state adoption, grade placement and equivalence.'),
('xw-eng-fractions-year3','math-fractions-whole-equal-parts','england-national-curriculum-maths','england-national-curriculum-maths','Year 3 — fractions as numbers; unit and non-unit fractions','proposed_unverified','Candidate topic only; verify exact programme statement and level equivalence.'),
('xw-can-ontario-fractions','math-fractions-whole-equal-parts','canada-ontario-maths-grades-1-8','canada-ontario-math-gr1-8','Ontario Grades 1–8 — Number strand, fractions','proposed_unverified','Candidate strand only; obtain exact grade expectation before alignment claim.'),
('xw-china-fractions-compulsory','math-fractions-whole-equal-parts','china-compulsory-education-2022','china-moe-2022-curriculum-standard-pdf',null,'not_assessed','Extract the official Chinese mathematics standard before proposing a grade/reference.'),
('xw-finland-fractions-basic','math-fractions-whole-equal-parts','finland-basic-education-national-core','finland-national-core-basic-education',null,'not_assessed','Subject-level outcomes and local variations have not been checked.'),
('xw-singapore-fractions-primary','math-fractions-whole-equal-parts','singapore-primary-mathematics-p1-p6','singapore-primary-maths-oct-2025','Primary Mathematics — Fractions strand; level allocation to be verified','proposed_unverified','Candidate strand only; do not infer cross-country grade equivalence.'),
('xw-india-cbse-fractions-secondary','math-fractions-whole-equal-parts','india-cbse-secondary-mathematics-2026-27','india-cbse-class9-maths-2026-27',null,'not_assessed','Class IX is not a substitute for foundational grade mapping; obtain earlier-stage/state/board sources.')
on conflict (crosswalk_id) do nothing;

create or replace function public.curriculum_catalogue_preview_v1(p_system_code text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'release_id', 'global-curriculum-initial-release',
    'release_version', '0.1.0',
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
      ) order by p.system_code)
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
    ), '[]'::jsonb)
  );
$function$;
revoke all on function public.curriculum_catalogue_preview_v1(text) from public, anon, authenticated;
grant execute on function public.curriculum_catalogue_preview_v1(text) to service_role;
