-- Global Curriculum Registry v0.7.0: Japan elementary fractions, Grades 2–6.
-- Source remains MEXT's 2017 notification; the 2026 next-Course answer is still draft as of 21 Dec 2026.
-- Five level-specific original paraphrases; lower-secondary is not mapped in this migration.
update private.curriculum_profiles
set coverage_status='under_review',
 level_scope='Elementary mathematics fractions proposals for MEXT 第2学年 through 第6学年 under the 2017 notification; lower-secondary mathematics remains registered metadata-only and unmapped. Next Course of Study revision remains a draft as of 21 December 2026.',
 notes='Five level-specific, proposed_unverified fractions observations are registered for elementary 第2学年 through 第6学年 from the 2017 MEXT Course of Study and official commentary. Lower-secondary (中学1–3年) remains metadata-only and has no grade-level progression in this tranche. MEXT''s next Course of Study answer was still a draft on 21 December 2026; formally recheck after publication.'
where profile_id='japan-mext-mathematics-elementary-lower-secondary';

update private.curriculum_sources
set version_label='2017 Courses of Study (Heisei 29 Notification); current published elementary standard checked 21 December 2026',
 published_or_updated='Notification issued 31 March 2017; remains the latest promulgated elementary Course of Study identified in MEXT records as checked 21 December 2026. Next revision remains in answer-draft deliberation.',
 notes='Official elementary national curriculum. Grade-specific mathematics/算数 fraction outcomes for 第2学年 through 第6学年 are recorded as short original paraphrases in this release. MEXT published a next-Courses-of-Study answer draft on 18 December 2026; this is not a promulgated replacement. Recheck against the formal notice before pilot use.'
where source_id='japan-mext-elementary-course-2017';

insert into private.curriculum_sources(
 source_id,profile_id,title,authority,source_type,source_url,version_label,
 published_or_updated,accessed_on,rights_state,extraction_state,notes
) values
('japan-mext-elementary-maths-commentary-2017','japan-mext-mathematics-elementary-lower-secondary','小学校学習指導要領（平成29年告示）解説 算数編','Japan Ministry of Education, Culture, Sports, Science and Technology (MEXT)','official_curriculum_commentary_pdf','https://www.mext.go.jp/content/20211102-mxt_kyoiku02-100002607_04.pdf','MEXT commentary for the 2017 Elementary School Courses of Study — Mathematics/算数','Commentary dated July 2017; official explanatory edition accessed 21 December 2026','2026-12-21','metadata_only_pending_rights_review','metadata_only','MEXT''s official explanatory commentary provides grade-by-grade notes on fractions, including the Grade 2 simple-fraction foundation and subsequent meaning/representation progression. Only source locators and original paraphrases are stored.'),
('japan-mext-next-guidelines-answer-draft-2026','japan-mext-mathematics-elementary-lower-secondary','次期学習指導要領等の在り方及びその実現を支える方策等について（答申案）','Central Council for Education / MEXT','official_curriculum_revision_answer_draft_pdf','https://www.mext.go.jp/content/20261218-mxt_syoto02-000054068_2.pdf','Answer draft dated 18 December 2026; not a final or promulgated Course of Study','Draft distributed at the 156th Subdivision on 18 December 2026; status checked 21 December 2026','2026-12-21','metadata_only_pending_rights_review','metadata_only','This is a draft answer on the next Course of Study, not a formal replacement curriculum. Do not change the current 2017 grade-level progression from this draft without a later formal notice and subject-specific verification.'),
('japan-mext-next-guidelines-council-agenda-dec2026','japan-mext-mathematics-elementary-lower-secondary','中央教育審議会（第146回）の開催について','MEXT — Central Council for Education','official_curriculum_revision_council_agenda','https://www.mext.go.jp/b_menu/shingi/chukyo/chukyo0/kaisai/1415012_00037.html','146th Central Council meeting scheduled 24 December 2026','Meeting notice published 16 December 2026; agenda includes the next Course of Study answer draft','2026-12-21','metadata_only_pending_rights_review','metadata_only','The announced 24 December 2026 meeting is later than this registry''s 21 December 2026 source check. Its agenda lists the next Course of Study answer draft; meeting outcomes must not be anticipated or treated as completed.'),
('japan-mext-next-guidelines-public-comment-results-2026','japan-mext-mathematics-elementary-lower-secondary','「次期学習指導要領等に向けた審議まとめ」に関するパブリック・コメント結果','MEXT','official_public_comment_results','https://www.mext.go.jp/b_menu/houdou/mext_01705.html','Public-comment results published 25 November 2026','Results published 25 November 2026; 17,757 submissions reported','2026-12-21','metadata_only_pending_rights_review','metadata_only','Records the consultation stage for the next Courses of Study. The consultation response does not itself promulgate the new curriculum.')
on conflict (source_id) do nothing;

insert into private.curriculum_progression_observations(
 progression_id,profile_id,source_id,subject_area,level_label,strand,candidate_references,
 observation_summary,mapping_status,source_locator,review_note
) values
('japan-maths-fractions-grade2-foundations','japan-mext-mathematics-elementary-lower-secondary','japan-mext-elementary-maths-commentary-2017','mathematics','第2学年','A 数と計算 — 簡単な分数','array[''2017 Elementary School Courses of Study, Mathematics, 第2学年, A(1)(カ) — simple fractions'',''MEXT commentary, Mathematics, Grade 2 simple-fraction foundation: 1/2 and 1/3 in relation to the original whole'']::text[]','For 第2学年, recognize simple fractions such as one-half and one-third by dividing an original whole into equal parts, and reason about the size of each fraction relative to that whole. Use familiar everyday contexts to make the size of a simple fraction meaningful.','proposed_unverified','MEXT 2017 Elementary School Courses of Study, Mathematics, 第2学年, A(1)(カ), printed page 69; official Mathematics commentary, note immediately before the Grade 3 fractions section, printed page 152.','This is the simple-fraction foundation only. The source does not assign a broad fraction calculation sequence to 第2学年. Original paraphrase, pending Japanese primary mathematics educator review.'),
('japan-maths-fractions-grade3-meaning-unit-fractions','japan-mext-mathematics-elementary-lower-secondary','japan-mext-elementary-course-2017','mathematics','第3学年','A 数と計算 — 分数とその表し方','array[''2017 Elementary School Courses of Study, Mathematics, 第3学年, A(6)(ア)–(ウ) — fraction meaning/representation and simple addition/subtraction'',''Unit-fraction representation and simple cases of fraction addition/subtraction'']::text[]','For 第3学年, use fractions to represent equal parts and fractional amounts, understand that a fraction is composed of repeated unit fractions, and read and express fractions using numerator and denominator. Compare sizes by considering the unit fraction, and understand and calculate simple cases of fraction addition and subtraction.','proposed_unverified','MEXT 2017 Elementary School Courses of Study, Mathematics, 第3学年, A(6), printed page 74; official Mathematics commentary, A(6) fraction meaning and representation, printed pages 152–153.','This is limited to equal-part, measure and unit-fraction meanings and simple cases of addition/subtraction. It does not import the later quotient/fraction-of-a-quantity interpretations. Original paraphrase, pending educator review.'),
('japan-maths-fractions-grade4-equivalence-same-denominator','japan-mext-mathematics-elementary-lower-secondary','japan-mext-elementary-course-2017','mathematics','第4学年','A 数と計算 — 分数とその加法及び減法','array[''2017 Elementary School Courses of Study, Mathematics, 第4学年, A(5)(ア)–(イ) — simple equivalent fractions and same-denominator addition/subtraction'',''第4学年 terminology list includes 真分数, 仮分数 and 帯分数'']::text[]','For 第4学年, recognize simple fractions that have the same value, and add and subtract fractions with the same denominator. The course vocabulary also introduces the distinctions among proper fractions, improper fractions and mixed numbers. Use the unit structure of fractions to find equivalent representations and explain same-denominator calculations.','proposed_unverified','MEXT 2017 Elementary School Courses of Study, Mathematics, 第4学年, A(5), printed page 79; terms of use and notation, printed page 82.','The official outcomes specify simple equivalence and same-denominator operations. The proposal does not claim unlike-denominator operations at 第4学年. Original paraphrase, pending educator review.'),
('japan-maths-fractions-grade5-equivalence-unlike-denominators','japan-mext-mathematics-elementary-lower-secondary','japan-mext-elementary-course-2017','mathematics','第5学年','A 数と計算 — 分数の意味と表し方／分数の加法及び減法','array[''2017 Elementary School Courses of Study, Mathematics, 第5学年, A(4) — integers/decimals as fractions, quotient as fraction, equivalent fractions and comparison'',''2017 Elementary School Courses of Study, Mathematics, 第5学年, A(5) — unlike-denominator addition and subtraction'']::text[]','For 第5学年, express integers and decimals as fractions and fractions as decimals where applicable; understand that the result of integer division can be represented as a fraction; generate equivalent fractions by multiplying or dividing numerator and denominator by the same number; compare fractions for equality and size; and add and subtract fractions with unlike denominators.','proposed_unverified','MEXT 2017 Elementary School Courses of Study, Mathematics, 第5学年, A(4) and A(5), printed pages 84–85.','This source band explicitly introduces quotient interpretation and unlike-denominator addition/subtraction. It is not a claim that fraction multiplication/division is taught here. Original paraphrase, pending educator review.'),
('japan-maths-fractions-grade6-multiplication-division','japan-mext-mathematics-elementary-lower-secondary','japan-mext-elementary-course-2017','mathematics','第6学年','A 数と計算 — 分数の乗法及び除法','array[''2017 Elementary School Courses of Study, Mathematics, 第6学年, A(1)(ア)–(ウ) — meanings and calculations for fraction multiplication/division'',''Includes integer or fraction multipliers/divisors and arithmetic properties'']::text[]','For 第6学年, understand the meanings of multiplying and dividing fractions, including cases where the multiplier or divisor is an integer or a fraction; calculate products and quotients of fractions; and understand that the same arithmetic relationships and laws used with integers also apply to fraction multiplication and division.','proposed_unverified','MEXT 2017 Elementary School Courses of Study, Mathematics, 第6学年, A(1), printed page 89.','This is the elementary fraction multiplication/division target. Lower-secondary mathematics is not mapped by this observation. Original paraphrase, pending educator review.')
on conflict (progression_id) do nothing;

insert into private.curriculum_crosswalks(
 crosswalk_id,outcome_id,profile_id,source_id,candidate_reference,mapping_status,review_note
) values (
 'xw-japan-maths-elementary-fractions-2017',
 'math-fractions-whole-equal-parts',
 'japan-mext-mathematics-elementary-lower-secondary',
 'japan-mext-elementary-course-2017',
 'MEXT 2017 Elementary School Courses of Study, Mathematics/算数, 第2学年–第6学年: staged fraction meaning, equivalent fractions and operations; five level-specific observations in the registry.',
 'proposed_unverified',
 'One profile-level candidate for the elementary fractions pathway only. The five grade observations remain separate. Lower-secondary is not included; the 2026 next-Course draft is not treated as an adopted curriculum.'
) on conflict (crosswalk_id) do nothing;

create or replace function public.curriculum_catalogue_preview_v1(p_system_code text default null)
returns jsonb language sql stable security definer set search_path = ''
as $function$
select jsonb_build_object(
 'release_id','global-curriculum-initial-release','release_version','0.7.0','environment','staging_preview',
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
