# Tutor Curriculum Context Contract v1

This layer attaches a selected, server-retrieved education-system profile and source-linked progression to Tutor-mode requests. It does not replace the existing R37–R52 Tutor foundation or R38 curriculum/assessment reasoning.

The optional \`curriculum_selection\` object contains:
- \`systemCode\`: US, ENG, CAN, CHN, FIN, SGP, IND, ESP, FRA, DEU, ITA, PRT, RUS, TUR, SAU, KOR, JPN or KEN.
- \`profileId\`: optional registered board/provincial/textbook profile; required when the system has multiple profiles and the grade does not uniquely identify one.
- \`subjectArea\`: mathematics only in this release. Seven of the 11 locale-expansion profiles remain metadata-only with no progression observations. Spain has one source-linked Cycle 2 proposal, France has three Cycle 3 level proposals, Germany has one end-of-Jahrgangsstufe-4 measurement-fractions proposal, and Japan has five MEXT elementary level proposals (第2学年–第6学年); all remain unverified.
- \`gradeLevel\`: optional jurisdiction-specific label such as Grade 4, Year 4, Primary 4, Stage 2 or Class 3. It is not cross-country grade equivalence or official placement.
- \`teachingLanguage\`: one of the 14 current interface locale codes.

Education system is explicit and is never inferred from language, nationality or location. When multiple profiles exist, the route resolves an unambiguous profile from the selected profile ID or exact level scope; otherwise it fails closed with a selection-required response.

The staging Tutor route reads the catalogue RPC server-side. Client-supplied outcomes, source URLs and standards text are not accepted. It places registered profile/source metadata, original Einstein Minds draft outcomes and matching source-linked paraphrased progression observations into the bounded tutor context. Progression observations are filtered to the selected profile and exact level/range; unrelated neighbouring levels are not substituted.

Sources remain metadata-only and have not been rights-cleared. Five initial outcomes are ungraded original drafts. Every progression record is proposed_unverified or not_assessed; no grade-specific official crosswalk is approved. The Tutor must not claim official alignment, invent standards identifiers, treat a profile as an entire country's curriculum, or quote protected source text. Unsupported subjects fail closed.

Only the separate staging Edge Function is changed. Production Agent, live preview, UI, learner evidence, quotas, auth configuration and provider routing remain unchanged.


## Global Curriculum Registry v0.3.0 — locale expansion

The registry now includes 18 education systems and 19 scoped profiles across the 14 independent interface locales. Added jurisdictions are Spain, France, Germany, Italy, Portugal, the Russian Federation, Türkiye, Saudi Arabia, South Korea, Japan and Kenya.

These 11 additions are metadata-only profiles. Each identifies its education authority, official source edition and scope boundary. They have no source-linked grade progression observations or approved crosswalks. A Tutor request may select the profile, but a selected grade with no exact observation returns `no_progression_for_selected_level`; no neighbouring system, grade or level is substituted.

Several profiles represent a federal/national baseline only (Germany and Spain), phased programme adoption (France and Italy), a bounded school stage (Russia, Türkiye, Portugal and Japan), or framework/study-plan metadata pending detailed grade documents (Saudi Arabia and Kenya). The teaching language remains independent from education-system selection.


## Spain national-minimum mathematics — v0.4.0

The Spain profile now includes one source-linked observation for Mathematics Cycle 2 (Years 3–4) from Royal Decree 157/2022, Annex II. The official source defines primary education as three cycles of two academic years and lists proper fractions with denominators up to 12 in everyday contexts within Second Cycle basic knowledge. It also identifies mental calculation with natural numbers and fractions, and comparison/order of natural numbers and fractions.

The observation is a short original paraphrase with status `proposed_unverified`. It is a two-year-cycle national-minimum reference only; it is not a per-year outcome, autonomous-community curriculum, school programme or official Einstein Minds grade crosswalk. Tutor may reuse this band for a learner-selected Year 3 or Year 4 only with the unverified status visible. Year 5 must return no progression and must not borrow the Cycle 2 observation. Local educator review and territorial curriculum verification remain outstanding.


## France Cycle 3 fractions — v0.5.0

The French 2025 mathematics programme for Cycle 3 defines separate fractions sections for CM1, CM2 and Sixième. Its implementation was phased: CM1 and Sixième from 2025–26, then CM2 from 2026–27. Current official éduscol guidance confirms all three levels are in application from school year 2026–27.

The staging catalogue stores separate source-linked, original paraphrase observations for:
- CM1: fractions greater than one, measurement/number-line meanings, unit-fraction operator, comparisons and operations; ordinary denominator limit 20 with decimal-fraction exception.
- CM2: consolidation, fraction-of-quantity use, comparison and operations; ordinary denominator limit 60 with decimal-fraction exceptions.
- Sixième: quotient meaning linked to division and problem solving, multiplicative/percentage use and comparison.

All three observations and the single profile-level crosswalk are `proposed_unverified`. Tutor selection uses exact French labels: CM1, CM2 and Sixième. Other levels, including 5e, receive no inherited Cycle 3 progression. Rights and local educator reviews remain outstanding.


## Germany primary mathematics — v0.6.0

The 2022 KMK Mathematics Educational Standards for the primary level set target competencies at the end of `Jahrgangsstufe 4`. The official printed page 15, in the “Größen und Messen” strand, states that learners should know and understand common simple everyday fractions in connection with measures. Examples include one-half metre, three-quarters of an hour and one-quarter litre.

The staging release registers one short original paraphrase for `Jahrgangsstufe 4` only. It does not claim a full fractions unit, fraction-operation progression or year-by-year school sequence. The profile represents a KMK national reference; the 16 Länder retain their own curricula and implementation requirements. Tutor retrieves only the exact `Jahrgangsstufe 4` observation; `Jahrgangsstufe 5` receives no inherited progression. The profile and its proposed crosswalk remain under review and unverified.


## Japan elementary fractions — v0.7.0

The MEXT 2017 Elementary School Courses of Study and official Mathematics commentary support five separate source-linked observations:
- 第2学年: simple fractions, including one-half and one-third.
- 第3学年: equal-part and unit-fraction meaning, and simple addition/subtraction cases.
- 第4学年: simple equivalent fractions and same-denominator addition/subtraction.
- 第5学年: equivalent fractions, fraction representation of division results, comparison, and unlike-denominator addition/subtraction.
- 第6学年: fraction multiplication and division.

The source records retain MEXT's exact Japanese school-year labels. Tutor must not translate them into an assumed foreign grade equivalence. The combined Japan profile still includes lower-secondary metadata, but lower-secondary mathematics (中学1–3年) remains unmapped in this tranche.

### Next Course of Study revision status

MEXT distributed an answer draft (答申案) on 18 December 2026; it is not a promulgated replacement. As of the 21 December source check, a Central Council meeting is scheduled for 24 December to consider the next Course of Study answer draft. The 2017 elementary standard remains the published baseline in this registry until a formal revised Course of Study is issued and checked. Recheck this source edition after the formal decision; do not teach from a draft as though it were already in force.

All five Japan progression observations and the profile-level crosswalk are `proposed_unverified`. The 2017 course and commentary source records remain metadata-only pending rights review. Local Japanese educator review is required before a learner pilot.


## Global Curriculum Science starter 1.2.0

Science is a bounded subject-specific starter, not a complete international K–12 Science curriculum. It registers eight profiles and eight official source metadata records across the United States (NGSS reference), England, Ontario, China, Finland, Singapore, CBSE India and Kenya. Eleven original short paraphrases cover selected NGSS Grade 4, Grade 5 and Grades 6–8; England Year 1 and Years 3–4; Ontario Grade 5; Singapore Primary 3 and Primary 5 Standard; and CBSE Class IX 2026–27. China, Finland and Kenya are metadata-only in this release.

The Tutor requires an explicit education system and subject. Science profiles are isolated from Mathematics profiles even within a shared jurisdiction. Science retrieval includes only matching subject-area observations for the chosen profile and exact selected level/band; a missing progression returns no_progression_for_selected_level with no neighbouring-grade substitution. The Science context contains no Mathematics foundation outcomes. Singapore Primary 5 reproduction content is Standard Science only. Canada refers to Ontario only; the United States refers to NGSS as a multi-state reference only; India refers to CBSE Science Standard (086), Class IX, 2026–27 only.

All Science sources remain metadata_only_pending_rights_review; all 11 mappings are proposed_unverified; zero are approved. Before learner pilot, complete source-rights review, local educator validation, grade-specific crosswalk review, assessment/safety review and language localization.


## Global Curriculum 1.3.0 — Science expansion and English starter

Science adds nine selected source-linked candidate observations: China compulsory-education Science stage bands Grades 3–4, 5–6 and 7–9; Finland Environmental Studies Grades 1–2 and 3–6 plus Physics Grades 7–9; and Kenya CBC Integrated Science Grade 7 only. Finland's integrated Environmental Studies and later discrete Physics subject structure is retained. China stage bands are not converted to individual grades. Kenya Grade 8 and Grade 9 outcomes are not inferred from Grade 7.

English registers eight profiles and nine official source metadata records: United States Common Core ELA reference, England, Ontario Language Grades 1–8, China English, Finland English A1, Singapore Primary English, CBSE India Class IX and Kenya CBC Grade 7. Thirteen source-linked candidate observations cover US Grades 2 and 5; England Year 1 and Years 3–4; China Grades 3–4, 5–6 and 7–9; Finland English A1 Grades 3–6 and 7–9; Singapore Primary 3–4 and 5–6; and Kenya Grade 7. Ontario and CBSE India English remain metadata-only.

Tutor curriculum subjects are Mathematics, Science and English. Profile selection is filtered by the requested subject before jurisdiction disambiguation. English context includes only English observations for its selected profile/level and explicitly excludes Mathematics and Science foundation outcomes. Exact-level gaps remain gaps; no neighbouring grade or stage is substituted. All new source records remain metadata_only_pending_rights_review and all new observations are proposed_unverified. Zero crosswalks are approved.
