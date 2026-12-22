import assert from "node:assert/strict";
import {buildCurriculumTutorContext,resolveCurriculumSelection} from "../supabase/functions/_shared/curriculum-context.mjs";

assert.deepEqual(resolveCurriculumSelection(undefined,"teach"),{ok:true,selection:null});
const sgp=resolveCurriculumSelection({systemCode:"sgp",subjectArea:"mathematics",gradeLevel:"Primary 4",teachingLanguage:"en"},"teach");
assert.equal(sgp.ok,true);
assert.deepEqual(sgp.selection,{systemCode:"SGP",subjectArea:"mathematics",gradeLevel:"Primary 4",profileId:"",teachingLanguage:"en"});
assert.equal(resolveCurriculumSelection({systemCode:"XX",subjectArea:"mathematics"}).code,"UNSUPPORTED_CURRICULUM_SYSTEM");
assert.equal(resolveCurriculumSelection({systemCode:"US",subjectArea:"science"},"teach").ok,true);
assert.equal(resolveCurriculumSelection({systemCode:"US",subjectArea:"biology"}).code,"CURRICULUM_SUBJECT_NOT_READY");
assert.equal(resolveCurriculumSelection({systemCode:"US",subjectArea:"mathematics"},"general").code,"CURRICULUM_REQUIRES_TUTOR_MODE");
assert.equal(resolveCurriculumSelection({systemCode:"US",subjectArea:"mathematics",teachingLanguage:"xx"}).code,"UNSUPPORTED_CURRICULUM_LANGUAGE");
assert.equal(resolveCurriculumSelection({systemCode:"IND",subjectArea:"mathematics",profileId:9}).code,"INVALID_CURRICULUM_PROFILE");

for(const code of ["ESP","FRA","DEU","ITA","PRT","RUS","TUR","SAU","KOR","JPN","KEN"]){
 const result=resolveCurriculumSelection({systemCode:code,subjectArea:"mathematics",gradeLevel:"Grade 4",teachingLanguage:"en"},"teach");
 assert.equal(result.ok,true,code+" profile is selectable independently of teaching language");
 assert.equal(result.selection.teachingLanguage,"en");
}

const data={
 profiles:[
  {profile_id:"singapore-primary-mathematics-p1-p6",system_code:"SGP",system_name:"Singapore",title:"MOE Primary Mathematics",jurisdiction:"Singapore",level_scope:"Primary 1–6",subject_scopes:["mathematics"],coverage_status:"registered_metadata_only",sources:[{title:"Primary Maths Syllabus",authority:"Singapore MOE",version_label:"Updated October 2025",source_url:"https://www.moe.gov.sg/source.pdf",rights_state:"metadata_only_pending_rights_review",extraction_state:"metadata_only"}]},
  {profile_id:"india-ncert-foundational-math-class3",system_code:"IND",system_name:"India",title:"NCERT Maths Mela — Class 3",jurisdiction:"India — NCERT textbook sample",level_scope:"Class 3; textbook reference only",subject_scopes:["mathematics"],coverage_status:"registered_metadata_only",sources:[{title:"Maths Mela Class 3",authority:"NCERT",version_label:"Reprint 2026–27",source_url:"https://www.ncert.nic.in/textbook/pdf/cemm1ps.pdf",rights_state:"metadata_only_pending_rights_review",extraction_state:"metadata_only"}]},
  {profile_id:"india-cbse-secondary-mathematics-2026-27",system_code:"IND",system_name:"India",title:"CBSE Mathematics Class IX",jurisdiction:"India — CBSE board",level_scope:"Class IX, academic year 2026–27",subject_scopes:["mathematics"],coverage_status:"registered_metadata_only",sources:[{title:"CBSE Mathematics Class IX",authority:"CBSE",version_label:"2026–27",source_url:"https://cbseacademic.nic.in/example.pdf",rights_state:"metadata_only_pending_rights_review",extraction_state:"metadata_only"}]}
 ],
 starter_outcomes:[{title:"The whole and equal parts",objective:"Represent fractions as equal parts of a whole.",level_assignment:"ungraded_global_foundation",review_status:"draft"}],
 progression_observations:[
  {profile_id:"singapore-primary-mathematics-p1-p6",subject_area:"mathematics",level_label:"Primary 3",strand:"Fractions",candidate_references:["P3"],observation_summary:"Use equivalent fractions.",mapping_status:"proposed_unverified",source_locator:"MOE P3",review_note:"Pending review."},
  {profile_id:"singapore-primary-mathematics-p1-p6",subject_area:"mathematics",level_label:"Primary 4",strand:"Fractions",candidate_references:["P4"],observation_summary:"Work with mixed and improper fractions.",mapping_status:"proposed_unverified",source_locator:"MOE P4",review_note:"Pending review."},
  {profile_id:"india-ncert-foundational-math-class3",subject_area:"mathematics",level_label:"Class 3",strand:"Fractions",candidate_references:["About the Book"],observation_summary:"Topic introduction only; chapter outcomes not assessed.",mapping_status:"not_assessed",source_locator:"NCERT About page",review_note:"All rights reserved."}
 ]
};

const spanishCatalogue={
 profiles:[{profile_id:"spain-national-minimum-maths-primary",system_code:"ESP",system_name:"Spain",title:"LOMLOE National Minimum Curriculum — Primary Mathematics",jurisdiction:"Spain — national minimum primary curriculum",level_scope:"Primary education (Years 1–6); national minimum framework",subject_scopes:["mathematics"],coverage_status:"under_review",sources:[]}],
 starter_outcomes:[{title:"The whole and equal parts",objective:"Represent a fraction as equal parts of a defined whole.",level_assignment:"ungraded_global_foundation",review_status:"draft"}],
 progression_observations:[{profile_id:"spain-national-minimum-maths-primary",subject_area:"mathematics",level_label:"Cycle 2 (Years 3–4)",strand:"Number sense — quantity, operations and relationships",candidate_references:["RD 157/2022 Annex II, Second Cycle, Number Sense, Quantity and Relationships"],observation_summary:"Use proper fractions with denominators up to 12 in everyday contexts; develop mental calculation strategies with natural numbers and fractions; compare and order natural numbers and fractions in everyday contexts.",mapping_status:"proposed_unverified",source_locator:"BOE-A-2022-3296, Annex II, Mathematics, Second Cycle",review_note:"Two-year national-minimum cycle only; local educator review and territorial curriculum verification remain outstanding."}]
};
const spanishCycle=resolveCurriculumSelection({systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Cycle 2",teachingLanguage:"es"},"teach");
const spanishCycleContext=buildCurriculumTutorContext(spanishCatalogue,spanishCycle.selection);
assert.equal(spanishCycleContext.ok,true);
assert.equal(spanishCycleContext.metadata.gradeAlignmentStatus,"candidate_only_unverified");
assert.equal(spanishCycleContext.metadata.progressionCount,1);
assert.match(spanishCycleContext.context,/denominators up to 12/);

const spanishYear3=resolveCurriculumSelection({systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Year 3",teachingLanguage:"es"},"teach");
const spanishYear3Context=buildCurriculumTutorContext(spanishCatalogue,spanishYear3.selection);
assert.equal(spanishYear3Context.metadata.progressionCount,1);
assert.equal(spanishYear3Context.metadata.gradeAlignmentStatus,"candidate_only_unverified");

const spanishYear4=resolveCurriculumSelection({systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Year 4",teachingLanguage:"es"},"teach");
const spanishYear4Context=buildCurriculumTutorContext(spanishCatalogue,spanishYear4.selection);
assert.equal(spanishYear4Context.metadata.progressionCount,1);
assert.equal(spanishYear4Context.metadata.gradeAlignmentStatus,"candidate_only_unverified");

const spanishYear5=resolveCurriculumSelection({systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Year 5",teachingLanguage:"es"},"teach");
const spanishYear5Context=buildCurriculumTutorContext(spanishCatalogue,spanishYear5.selection);
assert.equal(spanishYear5Context.metadata.progressionCount,0);
assert.equal(spanishYear5Context.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.match(spanishYear5Context.context,/Do not substitute a neighbouring grade or stage/);

const frenchCatalogue={
 profiles:[{profile_id:"france-national-mathematics-cycle3",system_code:"FRA",system_name:"France",title:"National Mathematics Programme — Cycle 3 (2025)",jurisdiction:"France — national Cycle 3 programme",level_scope:"Cycle 3: CM1, CM2 and Sixième",subject_scopes:["mathematics"],coverage_status:"under_review",sources:[]}],
 starter_outcomes:data.starter_outcomes,
 progression_observations:[
  {profile_id:"france-national-mathematics-cycle3",subject_area:"mathematics",level_label:"CM1",strand:"Fractions",candidate_references:["BO n°16 2025 CM1 fractions"],observation_summary:"For CM1, extend fractions beyond 1; use part-whole, measure and number-line meanings; unit fractions as multiplicative operators. Ordinary denominators are at most 20, except decimal fractions up to 100.",mapping_status:"proposed_unverified",source_locator:"BO n°16 2025, CM1 fractions, page 367",review_note:"Pending local educator review."},
  {profile_id:"france-national-mathematics-cycle3",subject_area:"mathematics",level_label:"CM2",strand:"Fractions",candidate_references:["BO n°16 2025 CM2 fractions"],observation_summary:"For CM2, consolidate fraction meanings and calculate fractions of quantities. Ordinary denominators are at most 60; decimal fractions may use denominators 100 or 1,000; compare/add/subtract fractions and multiply an integer by a fraction.",mapping_status:"proposed_unverified",source_locator:"BO n°16 2025, CM2 fractions, page 372",review_note:"Pending local educator review."},
  {profile_id:"france-national-mathematics-cycle3",subject_area:"mathematics",level_label:"Sixième",strand:"Fractions",candidate_references:["BO n°16 2025 Sixième fractions"],observation_summary:"For Sixième, develop the quotient meaning of fractions and connect it to division and problem solving; maintain multiplicative use including percentages and compare fractions. No general denominator ceiling is stated.",mapping_status:"proposed_unverified",source_locator:"BO n°16 2025, Sixième fractions, page 376",review_note:"Pending local educator review."}
 ]
};
for(const level of ["CM1","CM2","Sixième"]){
 const selection=resolveCurriculumSelection({systemCode:"FRA",subjectArea:"mathematics",gradeLevel:level,teachingLanguage:"fr"},"teach");
 const context=buildCurriculumTutorContext(frenchCatalogue,selection.selection);
 assert.equal(context.ok,true);
 assert.equal(context.metadata.systemCode,"FRA");
 assert.equal(context.metadata.selectedGradeLevel,level);
 assert.equal(context.metadata.progressionCount,1);
 assert.equal(context.metadata.gradeAlignmentStatus,"candidate_only_unverified");
 assert.ok(context.context.includes("For "+level));
 const otherLevels=["CM1","CM2","Sixième"].filter(x=>x!==level);
 assert.ok(otherLevels.every(x=>!context.context.includes("For "+x)));
 assert.equal(context.metadata.release,"global-curriculum-initial-release@1.3.0");
}
const frenchFifth=resolveCurriculumSelection({systemCode:"FRA",subjectArea:"mathematics",gradeLevel:"5e",teachingLanguage:"fr"},"teach");
const frenchFifthContext=buildCurriculumTutorContext(frenchCatalogue,frenchFifth.selection);
assert.equal(frenchFifthContext.metadata.progressionCount,0);
assert.equal(frenchFifthContext.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.match(frenchFifthContext.context,/Do not substitute a neighbouring grade or stage/);

const germanCatalogue={
 profiles:[{profile_id:"germany-kmk-mathematics-primary-standards",system_code:"DEU",system_name:"Germany",title:"KMK Mathematics Educational Standards — Primary Level (2022)",jurisdiction:"Germany — KMK national standards reference; Länder implementation",level_scope:"KMK primary-level standards with the stated target at end of Jahrgangsstufe 4; each Land controls local curriculum and implementation",subject_scopes:["mathematics"],coverage_status:"under_review",sources:[]}],
 starter_outcomes:data.starter_outcomes,
 progression_observations:[{profile_id:"germany-kmk-mathematics-primary-standards",subject_area:"mathematics",level_label:"Jahrgangsstufe 4",strand:"Größen und Messen — einfache Brüche im Zusammenhang mit Größen",candidate_references:["KMK 2022 primary standards, printed page 15, simple fractions with measures"],observation_summary:"At the end of Jahrgangsstufe 4, understand common simple fractions when they describe familiar measures and quantities, for example one-half metre, three-quarters of an hour and one-quarter litre. This source observation covers measurement contexts only; it does not establish a general fractions operations sequence.",mapping_status:"proposed_unverified",source_locator:"KMK 2022 primary standards, printed page 15, measurement strand",review_note:"End-of-Jahrgangsstufe-4 target only; not a Land-specific teaching sequence. Educator review and Land-level alignment remain outstanding."}]
};
const germanGrade4=resolveCurriculumSelection({systemCode:"DEU",subjectArea:"mathematics",gradeLevel:"Jahrgangsstufe 4",teachingLanguage:"de"},"teach");
const germanGrade4Context=buildCurriculumTutorContext(germanCatalogue,germanGrade4.selection);
assert.equal(germanGrade4Context.ok,true);
assert.equal(germanGrade4Context.metadata.systemCode,"DEU");
assert.equal(germanGrade4Context.metadata.selectedGradeLevel,"Jahrgangsstufe 4");
assert.equal(germanGrade4Context.metadata.progressionCount,1);
assert.equal(germanGrade4Context.metadata.gradeAlignmentStatus,"candidate_only_unverified");
assert.match(germanGrade4Context.context,/one-half metre/);
assert.match(germanGrade4Context.context,/three-quarters of an hour/);
assert.match(germanGrade4Context.context,/one-quarter litre/);
assert.equal(germanGrade4Context.metadata.release,"global-curriculum-initial-release@1.3.0");

const germanGrade5=resolveCurriculumSelection({systemCode:"DEU",subjectArea:"mathematics",gradeLevel:"Jahrgangsstufe 5",teachingLanguage:"de"},"teach");
const germanGrade5Context=buildCurriculumTutorContext(germanCatalogue,germanGrade5.selection);
assert.equal(germanGrade5Context.metadata.progressionCount,0);
assert.equal(germanGrade5Context.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.match(germanGrade5Context.context,/Do not substitute a neighbouring grade or stage/);
assert.doesNotMatch(germanGrade5Context.context,/one-half metre/);

const japanCatalogue={
 profiles:[{profile_id:"japan-mext-mathematics-elementary-lower-secondary",system_code:"JPN",system_name:"Japan",title:"MEXT Courses of Study — Elementary Mathematics and Lower-Secondary Mathematics",jurisdiction:"Japan — national elementary and lower-secondary education",level_scope:"Elementary mathematics fractions proposals 第2学年–第6学年; lower-secondary metadata-only",subject_scopes:["mathematics"],coverage_status:"under_review",sources:[]}],
 starter_outcomes:data.starter_outcomes,
 progression_observations:[
  {profile_id:"japan-mext-mathematics-elementary-lower-secondary",subject_area:"mathematics",level_label:"第2学年",strand:"A 数と計算 — 簡単な分数",candidate_references:["MEXT 2017 Grade 2 simple fractions"],observation_summary:"For 第2学年, recognize simple fractions such as one-half and one-third by dividing an original whole into equal parts, and reason about the size of each fraction relative to that whole.",mapping_status:"proposed_unverified",source_locator:"2017 MEXT Course of Study, 第2学年 A(1)(カ), printed page 69; MEXT commentary Grade 2 foundation, p.152",review_note:"Simple-fraction foundation only; pending educator review."},
  {profile_id:"japan-mext-mathematics-elementary-lower-secondary",subject_area:"mathematics",level_label:"第3学年",strand:"A 数と計算 — 分数とその表し方",candidate_references:["MEXT 2017 Grade 3 A(6)"],observation_summary:"For 第3学年, represent equal parts and fractional amounts; understand that a fraction is composed of repeated unit fractions; compare sizes by considering the unit fraction; understand and calculate simple cases of fraction addition and subtraction.",mapping_status:"proposed_unverified",source_locator:"2017 MEXT Course of Study, 第3学年 A(6), printed page 74",review_note:"Equal-part, measure and unit-fraction meanings and simple operations; pending review."},
  {profile_id:"japan-mext-mathematics-elementary-lower-secondary",subject_area:"mathematics",level_label:"第4学年",strand:"A 数と計算 — 分数とその加法及び減法",candidate_references:["MEXT 2017 Grade 4 A(5)"],observation_summary:"For 第4学年, recognize simple fractions that have the same value, and add and subtract fractions with the same denominator. The course vocabulary also introduces proper fractions, improper fractions and mixed numbers.",mapping_status:"proposed_unverified",source_locator:"2017 MEXT Course of Study, 第4学年 A(5), printed page 79; terms printed page 82",review_note:"Same-denominator operations only; unlike-denominator operations are not assigned here."},
  {profile_id:"japan-mext-mathematics-elementary-lower-secondary",subject_area:"mathematics",level_label:"第5学年",strand:"A 数と計算 — 分数の意味と表し方／分数の加法及び減法",candidate_references:["MEXT 2017 Grade 5 A(4) and A(5)"],observation_summary:"For 第5学年, express integers and decimals as fractions and fractions as decimals where applicable; understand division results as fractions; generate equivalent fractions by scaling numerator and denominator equally; compare fractions; and add and subtract fractions with unlike denominators.",mapping_status:"proposed_unverified",source_locator:"2017 MEXT Course of Study, 第5学年 A(4) and A(5), printed pages 84–85",review_note:"Unlike-denominator addition/subtraction starts at this level; no fraction multiplication/division is asserted."},
  {profile_id:"japan-mext-mathematics-elementary-lower-secondary",subject_area:"mathematics",level_label:"第6学年",strand:"A 数と計算 — 分数の乗法及び除法",candidate_references:["MEXT 2017 Grade 6 A(1)"],observation_summary:"For 第6学年, understand the meanings of multiplying and dividing fractions, including cases with an integer or fraction multiplier/divisor; calculate fraction products and quotients; and use arithmetic relationships and laws for fraction multiplication and division.",mapping_status:"proposed_unverified",source_locator:"2017 MEXT Course of Study, 第6学年 A(1), printed page 89",review_note:"Elementary fraction multiplication/division target only; lower-secondary remains outside this observation."}
 ]
};
for(const level of ["第2学年","第3学年","第4学年","第5学年","第6学年"]){
 const selection=resolveCurriculumSelection({systemCode:"JPN",subjectArea:"mathematics",gradeLevel:level,teachingLanguage:"ja"},"teach");
 const japanLevelContext=buildCurriculumTutorContext(japanCatalogue,selection.selection);
 assert.equal(japanLevelContext.ok,true);
 assert.equal(japanLevelContext.metadata.systemCode,"JPN");
 assert.equal(japanLevelContext.metadata.selectedGradeLevel,level);
 assert.equal(japanLevelContext.metadata.progressionCount,1);
 assert.equal(japanLevelContext.metadata.gradeAlignmentStatus,"candidate_only_unverified");
 assert.ok(japanLevelContext.context.includes("For "+level));
 assert.equal(japanLevelContext.metadata.teachingLanguage,"ja");
 for(const other of ["第2学年","第3学年","第4学年","第5学年","第6学年"].filter(x=>x!==level)){
   assert.ok(!japanLevelContext.context.includes("For "+other),"Japan "+level+" context excludes "+other);
 }
 assert.equal(japanLevelContext.metadata.release,"global-curriculum-initial-release@1.3.0");
}
for(const level of ["第1学年","中学1年"]){
 const selection=resolveCurriculumSelection({systemCode:"JPN",subjectArea:"mathematics",gradeLevel:level,teachingLanguage:"ja"},"teach");
 const japanUnmappedContext=buildCurriculumTutorContext(japanCatalogue,selection.selection);
 assert.equal(japanUnmappedContext.metadata.progressionCount,0);
 assert.equal(japanUnmappedContext.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
 assert.match(japanUnmappedContext.context,/Do not substitute a neighbouring grade or stage/);
 assert.doesNotMatch(japanUnmappedContext.context,/one-half and one-third|unit fractions|same-denominator|unlike denominators|multiplying and dividing fractions/);
}

const ctx=buildCurriculumTutorContext(data,sgp.selection);
assert.equal(ctx.ok,true);
assert.equal(ctx.metadata.systemCode,"SGP");
assert.equal(ctx.metadata.selectedGradeLevel,"Primary 4");
assert.equal(ctx.metadata.gradeAlignmentStatus,"candidate_only_unverified");
assert.equal(ctx.metadata.progressionCount,1);
assert.match(ctx.context,/Work with mixed and improper fractions/);
assert.doesNotMatch(ctx.context,/Use equivalent fractions/);

const ambiguous=buildCurriculumTutorContext({profiles:data.profiles.filter(x=>x.system_code==="IND"),starter_outcomes:data.starter_outcomes},resolveCurriculumSelection({systemCode:"IND",subjectArea:"mathematics",teachingLanguage:"en"}).selection);
assert.equal(ambiguous.ok,false);
assert.equal(ambiguous.code,"CURRICULUM_PROFILE_SELECTION_REQUIRED");

const class3=resolveCurriculumSelection({systemCode:"IND",subjectArea:"mathematics",gradeLevel:"Class 3",teachingLanguage:"en"},"teach");
const nc=buildCurriculumTutorContext(data,class3.selection);
assert.equal(nc.ok,true);
assert.equal(nc.metadata.profileId,"india-ncert-foundational-math-class3");
assert.equal(nc.metadata.gradeAlignmentStatus,"not_assessed");
assert.equal(nc.metadata.progressionCount,1);
assert.match(nc.context,/chapter outcomes not assessed/);

const class9=resolveCurriculumSelection({systemCode:"IND",subjectArea:"mathematics",gradeLevel:"Class IX",teachingLanguage:"en"},"teach");
const cbse=buildCurriculumTutorContext(data,class9.selection);
assert.equal(cbse.ok,true);
assert.equal(cbse.metadata.profileId,"india-cbse-secondary-mathematics-2026-27");
assert.equal(cbse.metadata.progressionCount,0);
assert.equal(cbse.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.match(cbse.context,/Do not substitute a neighbouring grade or stage/);

const explicit=resolveCurriculumSelection({systemCode:"IND",subjectArea:"mathematics",profileId:"india-cbse-secondary-mathematics-2026-27",teachingLanguage:"en"},"teach");
assert.equal(buildCurriculumTutorContext(data,explicit.selection).metadata.profileId,"india-cbse-secondary-mathematics-2026-27");
assert.equal(buildCurriculumTutorContext({profiles:[],starter_outcomes:[]},sgp.selection).code,"CURRICULUM_PROFILE_NOT_FOUND");

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const tutorSource=fs.readFileSync(path.join(projectRoot,"supabase/functions/agent-tutor-curriculum-preview-staging/source/index.ts"),"utf8");
assert.ok(tutorSource.includes("Boolean(curriculumSelection)"));
assert.ok(tutorSource.includes("curriculumTutorContext"));


const scienceCatalogue={
 release_version:"1.2.0",
 profiles:[{profile_id:"us-ngss-science-reference",system_code:"US",system_name:"United States",title:"NGSS Science",jurisdiction:"US multi-state reference",level_scope:"Grade 4 and Grade 5",subject_scopes:["science"],coverage_status:"reference_only",sources:[{title:"NGSS",authority:"NGSS Lead States",version_label:"2013",source_url:"https://www.nextgenscience.org/standards",rights_state:"metadata_only_pending_rights_review",extraction_state:"metadata_only"}]}],
 starter_outcomes:[{title:"Math decoy",objective:"The whole and equal parts",level_assignment:"all",review_status:"draft"}],
 progression_observations:[
 {profile_id:"us-ngss-science-reference",subject_area:"science",level_label:"Grade 4",strand:"Energy",candidate_references:["4-PS3-1"],observation_summary:"Use evidence about speed and energy.",mapping_status:"proposed_unverified",source_locator:"4-PS3-1",review_note:"candidate"},
 {profile_id:"us-ngss-science-reference",subject_area:"science",level_label:"Grade 5",strand:"Earth systems",candidate_references:["5-ESS2-1"],observation_summary:"Model interactions among Earth's major systems.",mapping_status:"proposed_unverified",source_locator:"5-ESS2-1",review_note:"candidate"},
 {profile_id:"us-ngss-science-reference",subject_area:"mathematics",level_label:"Grade 4",strand:"Math decoy",candidate_references:["M"],observation_summary:"LEAK_DETECTION_MATH_DECOY",mapping_status:"proposed_unverified",source_locator:"math",review_note:"test"}
 ]};
const sciPick=resolveCurriculumSelection({systemCode:"US",subjectArea:"science",gradeLevel:"Grade 4",profileId:"us-ngss-science-reference",teachingLanguage:"en"},"teach");
assert.equal(sciPick.ok,true);
const sciCtx=buildCurriculumTutorContext(scienceCatalogue,sciPick.selection);
assert.equal(sciCtx.ok,true);assert.equal(sciCtx.metadata.subjectArea,"science");assert.equal(sciCtx.metadata.outcomeCount,0);
assert.equal(sciCtx.metadata.progressionCount,1);assert.equal(sciCtx.metadata.gradeAlignmentStatus,"candidate_only_unverified");
assert.match(sciCtx.context,/4-PS3-1/);assert.doesNotMatch(sciCtx.context,/Math decoy|The whole and equal parts|LEAK_DETECTION_MATH_DECOY/);
const sciNoMatch=resolveCurriculumSelection({systemCode:"US",subjectArea:"science",gradeLevel:"Grade 6",profileId:"us-ngss-science-reference",teachingLanguage:"en"},"teach");
assert.equal(buildCurriculumTutorContext(scienceCatalogue,sciNoMatch.selection).metadata.gradeAlignmentStatus,"no_progression_for_selected_level");


const singaporeCatalogue={
 profiles:[
  {profile_id:"singapore-primary-mathematics-p1-p6",system_code:"SGP",system_name:"Singapore",title:"MOE Primary Mathematics",jurisdiction:"Singapore",level_scope:"Primary 1–6",subject_scopes:["mathematics"],coverage_status:"under_review",sources:[]},
  {profile_id:"singapore-primary-science-p3-p6",system_code:"SGP",system_name:"Singapore",title:"MOE Primary Science",jurisdiction:"Singapore",level_scope:"Primary 3–6",subject_scopes:["science"],coverage_status:"under_review",sources:[]}
 ],
 starter_outcomes:[{title:"Math foundation",objective:"Number sense",level_assignment:"all",review_status:"draft"}],
 progression_observations:[
  {profile_id:"singapore-primary-mathematics-p1-p6",subject_area:"mathematics",level_label:"Primary 4",strand:"Number",candidate_references:["Fractions"],observation_summary:"Work with fractions.",mapping_status:"proposed_unverified",source_locator:"MOE Math",review_note:"candidate"},
  {profile_id:"singapore-primary-science-p3-p6",subject_area:"science",level_label:"Primary 3",strand:"Materials",candidate_references:["Materials"],observation_summary:"Explore material properties.",mapping_status:"proposed_unverified",source_locator:"MOE Science",review_note:"candidate"}
 ]
};
const sgMath=resolveCurriculumSelection({systemCode:"SGP",subjectArea:"mathematics",gradeLevel:"Primary 4",teachingLanguage:"en"},"teach");
const sgMathContext=buildCurriculumTutorContext(singaporeCatalogue,sgMath.selection);
assert.equal(sgMathContext.ok,true);
assert.equal(sgMathContext.metadata.profileId,"singapore-primary-mathematics-p1-p6");
assert.equal(sgMathContext.metadata.subjectArea,"mathematics");
assert.equal(sgMathContext.metadata.progressionCount,1);
const sgScience=resolveCurriculumSelection({systemCode:"SGP",subjectArea:"science",gradeLevel:"Primary 3",teachingLanguage:"en"},"teach");
const sgScienceContext=buildCurriculumTutorContext(singaporeCatalogue,sgScience.selection);
assert.equal(sgScienceContext.ok,true);
assert.equal(sgScienceContext.metadata.profileId,"singapore-primary-science-p3-p6");
assert.equal(sgScienceContext.metadata.subjectArea,"science");
assert.equal(sgScienceContext.metadata.outcomeCount,0);
assert.equal(sgScienceContext.metadata.progressionCount,1);


const englishCatalogue={
 profiles:[{profile_id:"us-common-core-ela-reference",system_code:"US",system_name:"United States",title:"Common Core ELA",jurisdiction:"US multi-state reference",level_scope:"K–12; selected grade samples",subject_scopes:["english"],coverage_status:"reference_only",sources:[]}],
 starter_outcomes:[{title:"Math decoy",objective:"Math-only foundation objective",level_assignment:"all",review_status:"draft"}],
 progression_observations:[
  {profile_id:"us-common-core-ela-reference",subject_area:"english",level_label:"Grade 2",strand:"Language",candidate_references:["L.2.4"],observation_summary:"Use context to clarify unfamiliar words.",mapping_status:"proposed_unverified",source_locator:"L.2.4",review_note:"candidate"},
  {profile_id:"us-common-core-ela-reference",subject_area:"mathematics",level_label:"Grade 2",strand:"Number",candidate_references:["M"],observation_summary:"MATH_LEAK_DECOY",mapping_status:"proposed_unverified",source_locator:"M",review_note:"decoy"},
  {profile_id:"us-common-core-ela-reference",subject_area:"science",level_label:"Grade 2",strand:"Science",candidate_references:["S"],observation_summary:"SCIENCE_LEAK_DECOY",mapping_status:"proposed_unverified",source_locator:"S",review_note:"decoy"}
 ]};
const englishPick=resolveCurriculumSelection({systemCode:"US",subjectArea:"english",gradeLevel:"Grade 2",profileId:"us-common-core-ela-reference",teachingLanguage:"en"},"teach");
assert.equal(englishPick.ok,true);
const englishContext=buildCurriculumTutorContext(englishCatalogue,englishPick.selection);
assert.equal(englishContext.ok,true);
assert.equal(englishContext.metadata.subjectArea,"english");
assert.equal(englishContext.metadata.profileId,"us-common-core-ela-reference");
assert.equal(englishContext.metadata.outcomeCount,0);
assert.equal(englishContext.metadata.progressionCount,1);
assert.equal(englishContext.metadata.gradeAlignmentStatus,"candidate_only_unverified");
assert.match(englishContext.context,/L.2.4/);
assert.match(englishContext.context,/do not borrow Mathematics or Science outcomes/);
assert.doesNotMatch(englishContext.context,/MATH_LEAK_DECOY|SCIENCE_LEAK_DECOY|Math-only foundation objective/);
const englishGap=resolveCurriculumSelection({systemCode:"US",subjectArea:"english",gradeLevel:"Grade 6",profileId:"us-common-core-ela-reference",teachingLanguage:"en"},"teach");
assert.equal(buildCurriculumTutorContext(englishCatalogue,englishGap.selection).metadata.gradeAlignmentStatus,"no_progression_for_selected_level");

console.log("Tutor curriculum context tests passed: multiple-profile disambiguation, exact-level progression filtering, language separation and alignment safeguards.");
