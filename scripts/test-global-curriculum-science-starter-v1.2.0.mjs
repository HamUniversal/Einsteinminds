import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {buildCurriculumTutorContext,resolveCurriculumSelection} from "../supabase/functions/_shared/curriculum-context.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const reg=JSON.parse(fs.readFileSync(path.join(root,"curriculum/global/initial-release-2026-12-21.v1.2.0.json"),"utf8"));
const science=JSON.parse(fs.readFileSync(path.join(root,reg.scienceProgressionFile),"utf8"));
const migration=fs.readFileSync(path.join(root,"supabase/migrations/20261222140000_global_curriculum_science_starter_v1_2_0.sql"),"utf8");
const helper=fs.readFileSync(path.join(root,"supabase/functions/_shared/curriculum-context.mjs"),"utf8");
const staging=fs.readFileSync(path.join(root,"supabase/functions/agent-tutor-curriculum-preview-staging/_shared/curriculum-context.mjs"),"utf8");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8"),app=fs.readFileSync(path.join(root,"einsteinminds-app.js"),"utf8");
assert.equal(reg.releaseVersion,"1.2.0");assert.equal(reg.systems.length,18);assert.equal(reg.profiles.length,27);assert.equal(reg.sources.length,64);assert.equal(reg.progressionCount,105);assert.equal(reg.scienceProgressionCount,11);
assert.equal(science.version,"1.2.0");assert.equal(science.observations.length,11);assert.equal(new Set(science.observations.map(x=>x.progressionId)).size,11);
assert.equal(reg.releaseGates.scienceStarter1_2.profilesAdded,8);assert.equal(reg.releaseGates.scienceStarter1_2.approvedMappings,0);
const ids=["us-ngss-science-reference","england-national-curriculum-science","ontario-science-technology-grades-1-8","china-compulsory-science-2022","finland-basic-science-core","singapore-primary-science-p3-p6","india-cbse-science-class9-2026-27","kenya-kicd-integrated-science-grade9"];
const pmap=new Map(reg.profiles.map(x=>[x.profileId,x])),smap=new Map(reg.sources.map(x=>[x.sourceId,x]));
assert.equal(ids.length,8);
for(const id of ids){assert.ok(pmap.has(id));assert.ok(pmap.get(id).subjectScopes.includes("science"));}
for(const x of science.observations){assert.equal(x.subjectArea,"science");assert.equal(x.mappingStatus,"proposed_unverified");assert.ok(pmap.has(x.profileId));assert.ok(smap.has(x.sourceId));}
for(const id of ids){const src=reg.sources.find(x=>x.profileId===id);assert.ok(src);assert.equal(src.rightsState,"metadata_only_pending_rights_review");assert.equal(src.extractionState,"metadata_only");}
for(const code of ["CHN","FIN","KEN"])assert.equal(science.observations.filter(x=>x.systemCode===code).length,0);
assert.equal(reg.releaseGates.currentProgressionTotal,105);assert.equal(reg.releaseGates.currentSourceMetadataTotal,64);
assert.match(migration,/'release_version','1.2.0'/);assert.match(migration,/security invoker/i);
assert.match(migration,/revoke all on function public\.curriculum_catalogue_v1\(text\) from public, anon, authenticated;/);
assert.match(migration,/grant execute on function public\.curriculum_catalogue_v1\(text\) to service_role;/);
assert.match(helper,/mathematics.*science|science.*mathematics/);assert.match(staging,/mathematics.*science|science.*mathematics/);
assert.match(helper,/do not borrow Mathematics outcomes/);assert.match(html,/id="askCurriculumSubject"/);assert.match(app,/ASK_SCIENCE_PROFILE_BY_SYSTEM/);
const sel=resolveCurriculumSelection({systemCode:"US",subjectArea:"science",gradeLevel:"Grade 4",profileId:"us-ngss-science-reference",teachingLanguage:"en"},"teach");assert.equal(sel.ok,true);
const catalogue={release_version:"1.2.0",profiles:[{profile_id:"us-ngss-science-reference",system_code:"US",system_name:"United States",title:"NGSS",jurisdiction:"US multi-state reference",level_scope:"Grade 4",subject_scopes:["science"],coverage_status:"reference_only",sources:[]}],starter_outcomes:[{objective:"MATH_DECOY",title:"math",level_assignment:"all",review_status:"draft"}],progression_observations:[{profile_id:"us-ngss-science-reference",subject_area:"science",level_label:"Grade 4",strand:"Energy",candidate_references:["4-PS3-1"],observation_summary:"Observe how speed relates to energy.",mapping_status:"proposed_unverified",source_locator:"4-PS3-1"},{profile_id:"us-ngss-science-reference",subject_area:"mathematics",level_label:"Grade 4",strand:"Math",candidate_references:["M"],observation_summary:"LEAK_DETECTION_MATH_DECOY",mapping_status:"proposed_unverified",source_locator:"M"}]};
const built=buildCurriculumTutorContext(catalogue,sel.selection);assert.equal(built.ok,true);assert.equal(built.metadata.subjectArea,"science");assert.equal(built.metadata.progressionCount,1);assert.equal(built.metadata.outcomeCount,0);assert.match(built.context,/4-PS3-1/);assert.doesNotMatch(built.context,/MATH_DECOY|LEAK_DETECTION_MATH_DECOY/);
const noMatch=resolveCurriculumSelection({systemCode:"US",subjectArea:"science",gradeLevel:"Grade 7",profileId:"us-ngss-science-reference",teachingLanguage:"en"},"teach");assert.equal(buildCurriculumTutorContext(catalogue,noMatch.selection).metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.equal(resolveCurriculumSelection({systemCode:"US",subjectArea:"biology",gradeLevel:"Grade 4"},"teach").code,"CURRICULUM_SUBJECT_NOT_READY");
console.log("PASS: Science 1.2.0 registry, provenance, exact subject/level retrieval, Mathematics isolation and metadata-only jurisdiction gates.");
