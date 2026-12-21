# Global Curriculum Registry v0.3.0 — Locale Expansion

**Date:** 21 December 2026  
**Environment:** GitHub release branch + Einstein Minds R42 Supabase staging only  
**Production:** explicitly unchanged

## Objective

Extend the source registry from 7 to 18 education systems so the existing 14 interface locales can be used alongside a broader set of explicit education-system choices. A user-selected interface or teaching language is never used to infer country, board, province, school authority or curriculum.

The 11 additions are Spain (ESP), France (FRA), Germany (DEU), Italy (ITA), Portugal (PRT), Russian Federation (RUS), Türkiye (TUR), Saudi Arabia (SAU), South Korea (KOR), Japan (JPN) and Kenya (KEN). This registers official source metadata only; it does not claim that national curriculum content has been fully ingested.

## Catalogue totals

| Catalogue element | Before | After |
|---|---:|---:|
| Education systems | 7 | 18 |
| Scoped profiles | 8 | 19 |
| Official-source metadata records | 13 | 33 |
| Original ungraded math outcomes | 5 | 5 |
| Crosswalk candidates | 8 | 8 |
| Source-linked progression observations | 13 | 13 |
| Approved crosswalks | 0 | 0 |

All 20 new source records remain `metadata_only_pending_rights_review` and `metadata_only`. No source paragraphs, textbooks, questions, diagrams, worksheets or assessment items are copied.

## Additional official source references

| System | Registered boundary | Evidence |
|---|---|---|
| Spain | LOMLOE national minimum primary mathematics; autonomous-community elaboration excluded. | [BOE Royal Decree 157/2022](https://www.boe.es/eli/es/rd/2022/03/01/157/con); [Ministry Mathematics portal](https://educagob.educacionfpydeportes.gob.es/curriculo/curriculo-lomloe/menu-curriculos-basicos/ed-primaria/areas/matematicas.html) |
| France | Cycle 3 mathematics only; the 2025 decree has cohort-specific 2025–26/2026–27 application. | [2025 Cycle 3 decree](https://www.education.gouv.fr/bo/2025/Hebdo16/MENE2504620A); [elementary programme portal](https://www.education.gouv.fr/programmes-et-horaires-l-ecole-elementaire-9011) |
| Germany | KMK mathematics primary standards; Länder curricula remain separate. | [KMK Mathematics Educational Standards](https://www.kmk.org/fileadmin/Dateien/pdf/Bildung/Qualitaet/ImplBroschu__re_BiSta_MATHEMATIK_2023-03-23.pdf); [Länder curriculum index](https://www.bildungsserver.de/schule/lehrplaene-400-de.html) |
| Italy | 2025 national indications for the first education cycle; rollout begins with new entry cohorts in 2026–27. | [2025 adoption decree](https://www.mim.gov.it/documents/20182/8782792/m_pi.AOODGOSV.REGISTRO%2BUFFICIALE%28E%29.0028754.30-06-2025.pdf/6e3d92b7-bf67-f396-1910-485aee1fbc24?t=1751275912422); [Indicazioni Nazionali 2025](https://www.mim.gov.it/documents/20182/8952594/Indicazioni%2Bnazionali%2B2025.pdf/593dfc49-bcdc-ffbb-747a-5c368b4bac01?t=1749622399405&version=1.0) |
| Portugal | Aprendizagens Essenciais Mathematics, basic education Years 1–9. | [DGE Mathematics portal](https://www.dge.mec.pt/matematica); [Basic Education essential learning](https://www.dge.mec.pt/aprendizagens-essenciais-ensino-basico) |
| Russian Federation | Federal Educational Programme for Basic General Education, Grades 5–9; current amendments rechecked before extraction. | [Federal programme registry](https://fgosreestr.edsoo.ru/educational-program/33); [Federal standard registry](https://fgosreestr.edsoo.ru/federal-standard/30) |
| Türkiye | Türkiye Yüzyılı Maarif Modeli Mathematics, preparatory class and Grades 9–12 only. | [Official Mathematics programme portal](https://tymm.meb.gov.tr/ogretim-programlari/ders/matematik-dersi) |
| Saudi Arabia | Ministry study-plan and curriculum-guide metadata; no detailed grade-level math extraction yet. | [Fifth-edition Curriculum Guide](https://www.moe.gov.sa/ar/education/generaleducation/StudyPlans/Documents/Curriculum_Guide_Fifth_Edition_13oct2025.pdf); [Ministry study-plans portal](https://www.moe.gov.sa/ar/education/general-education/study-plans) |
| South Korea | 2022 Revised National Curriculum; mathematics appendix registered for later examination. | [MOE Notice No. 2022-33](https://www.moe.go.kr/boardCnts/viewRenew.do?boardID=141&boardSeq=93458&lev=0&m=040401&opType=N&s=moe) |
| Japan | MEXT 2017 Courses of Study for elementary and lower-secondary mathematics; later revisions must be checked. | [Elementary Courses of Study](https://www.mext.go.jp/content/1413522_001.pdf); [Lower-secondary Courses of Study](https://www.mext.go.jp/content/1413522_002.pdf) |
| Kenya | KICD Basic Education Curriculum Framework 2019; current detailed grade designs need separate registration. | [KICD framework portal](https://kicd.ac.ke/curriculum-reform/basic-education-curriculum-framework/); [2019 framework PDF](https://kicd.ac.ke/wp-content/uploads/2019/08/BASIC-EDUCATION-CURRICULUM-FRAMEWORK-2019.pdf) |

## Tutor behaviour and non-inference rules

- User selects the education system/profile explicitly; teaching language is a separate setting.
- Unsupported subjects remain rejected.
- The new profiles contain only metadata and sources. They have no new grade-level progression observations or crosswalks.
- If a selected grade has no exact source-backed observation, Tutor metadata says `no_progression_for_selected_level`. No neighbouring grade, another country's pathway or inferred age/grade equivalence is substituted.
- Source content is not provided to the model until rights and educator review are complete.

## Release gates

Before a profile can gain source-linked progression: recheck the live official source and current edition; verify rights for proposed extraction; extract only permitted material; have a qualified local educator review subject, grade, terminology and outcomes; then add exact-level and no-fallback tests.

Before pilot: complete rights review, educator review, age/safety review and assessment validation. Metadata registration is not curriculum approval, grade equivalence, a content licence or endorsement by a national ministry.

## Environment boundary

This tranche affects only the draft GitHub PR and isolated Einstein Minds R42 staging catalogue/preview. Production database, production Tutor, live website, learner accounts, evidence, billing, Hostinger and Cloudflare remain untouched.
