import assert from "node:assert/strict";
import {buildCurriculumTutorContext,resolveCurriculumSelection} from "../supabase/functions/_shared/curriculum-context.mjs";

assert.deepEqual(resolveCurriculumSelection(undefined,"teach"),{ok:true,selection:null});
const sgp=resolveCurriculumSelection({systemCode:"sgp",subjectArea:"mathematics",gradeLevel:"Primary 4",teachingLanguage:"en"},"teach");
assert.equal(sgp.ok,true);
assert.deepEqual(sgp.selection,{systemCode:"SGP",subjectArea:"mathematics",gradeLevel:"Primary 4",profileId:"",teachingLanguage:"en"});
assert.equal(resolveCurriculumSelection({systemCode:"XX",subjectArea:"mathematics"}).code,"UNSUPPORTED_CURRICULUM_SYSTEM");
assert.equal(resolveCurriculumSelection({systemCode:"US",subjectArea:"science"}).code,"CURRICULUM_SUBJECT_NOT_READY");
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
 profiles:[{profile_id:"spain-national-minimum-maths-primary",system_code:"ESP",system_name:"Spain",title:"LOMLOE National Minimum Curriculum — Primary Mathematics",jurisdiction:"Spain — national minimum primary curriculum",level_scope:"Primary education (Years 1–6); national minimum framework",subject_scopes:["mathematics"],coverage_status:"registered_metadata_only",sources:[]}],
 starter_outcomes:[{title:"The whole and equal parts",objective:"Represent a fraction as equal parts of a defined whole.",level_assignment:"ungraded_global_foundation",review_status:"draft"}],
 progression_observations:[]
};
const spanishSelection=resolveCurriculumSelection({systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Grade 4",teachingLanguage:"en"},"teach");
const spanishContext=buildCurriculumTutorContext(spanishCatalogue,spanishSelection.selection);
assert.equal(spanishContext.ok,true);
assert.equal(spanishContext.metadata.systemCode,"ESP");
assert.equal(spanishContext.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.equal(spanishContext.metadata.progressionCount,0);
assert.equal(spanishContext.metadata.release,"global-curriculum-initial-release@0.3.0");
assert.match(spanishContext.context,/Do not substitute a neighbouring grade or stage/);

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

console.log("Tutor curriculum context tests passed: multiple-profile disambiguation, exact-level progression filtering, language separation and alignment safeguards.");
