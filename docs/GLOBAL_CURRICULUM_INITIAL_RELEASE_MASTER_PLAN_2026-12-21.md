# Einstein Minds — Global Curriculum Initial Release Master Plan

**Release:** Global Curriculum Engine v0.2.0  
**Execution window:** 24-hour initial MVP  
**Date started:** 21 December 2026  
**Target environment:** isolated Supabase staging + GitHub validation  
**Production:** explicitly out of scope for this release

## 1. Delivery objective

Deliver a working, source-traceable international curriculum catalogue that Einstein Tutor can query through an authenticated staging preview API. The 24-hour release registers seven education systems across eight scoped profiles (including separate NCERT Class 3 and CBSE Class IX India samples), separates language from jurisdiction, provides five original mathematics fractions outcomes, and records 13 source-linked progression observations plus eight unapproved crosswalk candidates.

This is a working initial release, not full national K–12 coverage, complete textbook ingestion, certified curriculum equivalence, or production rollout.

## 2. Scope for the first 24 hours

| System | MVP profile | Explicit boundary |
|---|---|---|
| United States | Common Core Mathematics reference | No federal national curriculum; state/local standards and curricula must be layered in. |
| England | National Curriculum Mathematics | England only; not Scotland, Wales or Northern Ireland. |
| Canada | Ontario Mathematics, Grades 1–8 | One of 13 jurisdictions; not a national Canadian curriculum. |
| China | 2022 compulsory-education curriculum and subject standards | Metadata registered; grade-specific outcomes still need review. |
| Finland | National Core Curriculum for Basic Education | Municipal and school overlays remain necessary. |
| Singapore | MOE Primary Mathematics P1–P6, October 2025 edition | Primary Mathematics only; current P6 application from 2026 recorded. |
| India | NCF-SE 2023, NCERT Class 3 Maths Mela sample and CBSE Class IX 2026–27 sample | Distinct national textbook and board samples; neither represents all state/board curricula. |

### First instructional pathway

The five original outcomes in the global curriculum manifest:
1. The whole and equal parts.
2. Numerator and denominator.
3. Fractions as numbers on a number line.
4. Equivalent fractions.
5. Compare and order fractions.

The pathway is intentionally ungraded and jurisdiction-neutral until source-level educator review supports grade placement. The existing 60-competency English reading/vocabulary draft pack remains an existing reusable asset; its existing review gates are not bypassed. The nine-competency technical fractions pack remains separately draft-only in PR #103.

### Source-checked fractions progression

| System | Registered progression observation | Evidence boundary |
|---|---|---|
| United States | Grades 3, 4 and 5 | Candidate Common Core references 3.NF, 4.NF and 5.NF; state adoption still matters. |
| England | Years 3, 4 and 5 | Official programme of study; England only. |
| Canada | Ontario Grade 4 | Current Ontario DCP Grade 4 B1.4–B1.6; no Canada-wide mapping. |
| China | Stages 2 (Grades 3–4) and 3 (Grades 5–6) | 2022 Chinese-language national mathematics standard; translation/expert review required. |
| Finland | Not assessed | Local/municipal curriculum progression is not yet source-checked. |
| Singapore | Primary 3 and Primary 4 | MOE syllabus updated October 2025. |
| India | NCERT Class 3 textbook topic noted | About page lists an introduction to fractions; exact chapter outcomes remain not assessed and content is rights restricted. |

All progression records are short original paraphrases linked to official source identifiers; none is an approved Einstein Minds crosswalk or grade-equivalence claim.

## 3. Platforms and execution responsibilities

- **GitHub:** versioned manifests, schema, migration, preview function, tests and reviewable pull request.
- **Supabase staging:** private metadata catalogue, source registry, candidate outcomes/crosswalks and authenticated read-only preview.
- **Existing Tutor runtime:** retain R38 curriculum/assessment reasoning; no production prompt or request-contract changes in this MVP.
- **Cloudflare / Hostinger:** no configuration changes required for the staging catalogue milestone.
- **AI processing:** later ingestion may use the existing AI provider to draft metadata/outcome extraction, but imported material must pass rights and educator gates before use.

## 4. Data architecture

Separate education systems, curriculum profiles, source records, original canonical learning outcomes, crosswalk proposals with explicit verification status, and ingestion-run records for future provenance and retries.

No learner identifiers, chat transcripts, assessment answers or progress records are written by this system. All catalogue tables are private, RLS-enabled and unavailable to browser roles. The preview API authenticates a user JWT and reads the catalogue through a service-role-only RPC.

## 5. 24-hour work sequence

| Work block | Deliverable | Acceptance check |
|---|---|---|
| 0–2 hours | Freeze scope, sources, jurisdiction model and data contract | Eight scoped profiles across seven systems, source references and jurisdiction notes. |
| 2–6 hours | Commit manifest, JSON Schema, migration and regression test | Schema validation; duplicates and false approvals rejected. |
| 6–10 hours | Apply migration and seed metadata in staging | Read-back matches manifest; RLS on all new tables; no browser access. |
| 10–14 hours | Deploy authenticated staging preview API | Valid JWT can read profile metadata; invalid JWT rejected; no writes exposed. |
| 14–19 hours | Validate source links, sample content and five-outcome pathway | Official URLs resolve; source and level limitations retained; crosswalks unverified. |
| 19–24 hours | End-to-end staging acceptance and release report | Seven profiles searchable, five outcomes returned, locales independent of jurisdiction, tests pass, production unchanged. |

Time blocks are sequencing targets, not guarantees against external source or CI delays.

## 6. Automation policy

Automate source URL discovery/monitoring, retrieval where permitted, text/table extraction, metadata normalization, duplicate detection, draft outcome extraction, candidate crosswalk generation, indexing and regression tests.

Do not automate final rights clearance, official curriculum interpretation, grade equivalence approval, age/safety approval or assessment validity. These require accountable human review.

## 7. Source ingestion rules

1. Register authority, URL, title, edition and access date before parsing.
2. Check terms and rights before downloading, storing or extracting protected content.
3. Prefer original learning-outcome summaries and stable standard identifiers over copied source prose.
4. Keep source snippets and derived mappings linked to exact source versions.
5. Mark machine-generated alignment as proposed/unverified.
6. Re-check changes and retire superseded versions; never silently overwrite a curriculum edition.

## 8. Release gates

The staging preview may be used to inspect metadata and original draft outcomes. It must not be represented as official school placement, grade equivalence, validated assessment or complete country coverage. Production Tutor retrieval remains disabled until source, rights, educator, safety and assessment gates plus authenticated integration tests are complete.

## 9. Next phases after the MVP

- Replace profile-level placeholders with verified grade/level outcomes for each subject.
- Add remaining Canadian provinces/territories and US state/district variants.
- Complete grade-level/board coverage for China, India, England, Finland and Singapore.
- Expand from mathematics and the existing English reading pack into science, language learning and further subjects.
- Add scheduled source-change monitoring and ingestion retries.
- Integrate the approved catalogue into Tutor retrieval through a separately tested promotion path.

## 10. Official source register used to seed v0.2.0

- US Department of Education FAQ: https://www.ed.gov/about/contact-us/faqs/Elementary%20and%20Secondary%20Education
- Common Core Mathematics: https://corestandards.org/mathematics-standards/
- England National Curriculum Mathematics: https://www.gov.uk/government/publications/national-curriculum-in-england-mathematics-programmes-of-study/national-curriculum-in-england-mathematics-programmes-of-study
- Council of Ministers of Education, Canada: https://cmec.ca/680/Overview.html
- Ontario Mathematics Grades 1–8: https://www.ontario.ca/page/math-curriculum-grades-1-8
- Ontario Grade 4 Number Sense, current DCP curriculum portal: https://www.dcp.edu.gov.on.ca/en/curriculum/elementary-mathematics/grades/g4-math/strand-b/b1
- China MOE 2022 curriculum release: https://en.moe.gov.cn/news/press_releases/202205/t20220507_625532.html
- China 2022 curriculum standards PDF: https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220510531636118932.pdf
- Finnish National Core Curriculum: https://www.oph.fi/en/education-and-qualifications/national-core-curriculum-primary-and-lower-secondary-basic-education
- Singapore MOE Primary Mathematics syllabus, updated October 2025: https://www.moe.gov.sg/-/media/files/primary/2021-primary-mathematics-syllabus-p1-to-p6-updated-october-2025.pdf
- NCERT National Curriculum Framework for School Education 2023: https://ncf.ncert.gov.in/ncf-se-2023
- CBSE Academic Curriculum 2026–27: https://cbseacademic.nic.in/curriculum_2027.html
- CBSE Class IX Mathematics 2026–27: https://cbseacademic.nic.in/web_material/CurriculumMain27/SecPart1/Maths_SecP1IX_2026-27.pdf
- NCERT Maths Mela Class 3 (Reprint 2026–27; metadata only, all rights reserved): https://www.ncert.nic.in/textbook/pdf/cemm1ps.pdf
