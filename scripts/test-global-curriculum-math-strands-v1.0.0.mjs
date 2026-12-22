import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCurriculumTutorContext, resolveCurriculumSelection } from "../supabase/functions/_shared/curriculum-context.mjs";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const registry=JSON.parse(fs.readFileSync(path.join(root,"curriculum/global/initial-release-2026-12-21.v1.0.0.json"),"utf8"));
const progression=JSON.parse(fs.readFileSync(path.join(root,registry.progressionFile),"utf8"));
const migration=fs.readFileSync(path.join(root,"supabase/migrations/20261222110000_global_curriculum_math_strands_v1_0_0.sql"),"utf8");
const helper=fs.readFileSync(path.join(root,"supabase/functions/_shared/curriculum-context.mjs"),"utf8");

assert.equal(registry.releaseVersion,"1.0.0");
assert.equal(registry.releaseStatus,"production");
assert.equal(registry.systems.length,18);
assert.equal(registry.profiles.length,19);
assert.equal(registry.sources.length,51);
assert.equal(registry.progressionCount,81);
assert.equal(registry.crosswalkCandidates.length,12);
assert.equal(progression.version,"1.0.0");
assert.equal(progression.observations.length,81);
assert.equal(new Set(progression.observations.map(x=>x.progressionId)).size,81);
assert.equal(registry.releaseGates.mathStrandsExpansion1_0.progressionObservationsAdded,16);
assert.equal(registry.releaseGates.mathStrandsExpansion1_0.sourceRecordsAdded,8);
assert.equal(registry.releaseGates.mathStrandsExpansion1_0.approvedMappings,0);
assert.match(helper,/catalogue\.release_version/);

const profileIds=new Set(registry.profiles.map(x=>x.profileId));
const sourceIds=new Set(registry.sources.map(x=>x.sourceId));
for(const item of progression.observations){
 assert.ok(profileIds.has(item.profileId),item.progressionId+" profile exists");
 assert.ok(sourceIds.has(item.sourceId),item.progressionId+" source exists");
 assert.equal(item.subjectArea,"mathematics");
 assert.ok(item.observationSummary.length>30);
 assert.ok(["proposed_unverified","not_assessed"].includes(item.mappingStatus));
}
const addedIds=[
 "finland-maths-number-operations-grades-3-6","finland-maths-patterns-algebra-grades-3-6",
 "finland-maths-geometry-measurement-grades-3-6","finland-maths-data-probability-grades-3-6",
 "finland-maths-number-algebra-functions-grades-7-9","finland-maths-geometry-measurement-grades-7-9",
 "finland-maths-statistics-probability-grades-7-9",
 "portugal-maths-number-operations-first-year","portugal-maths-geometry-measurement-first-year","portugal-maths-data-first-year",
 "turkiye-maths-numbers-grade-9-2024","turkiye-maths-quantity-changes-grade-9-2024",
 "turkiye-maths-statistical-research-grade-9-2024","turkiye-maths-geometry-grade-10-2024",
 "spain-maths-number-sense-cycle2","spain-maths-proportionality-measurement-cycle3"
];
assert.equal(addedIds.length,16);
const byId=new Map(progression.observations.map(x=>[x.progressionId,x]));
for(const id of addedIds){
 assert.ok(byId.has(id),"new source-linked observation exists: "+id);
 assert.equal(byId.get(id).mappingStatus,"proposed_unverified",id+" remains unverified");
}
const totals={US:11,ENG:10,CAN:8,CHN:9,FIN:8,SGP:9,IND:7,ESP:3,FRA:3,DEU:1,ITA:0,PRT:3,RUS:0,TUR:4,SAU:0,KOR:0,JPN:5,KEN:0};
for(const [code,count] of Object.entries(totals)){
 assert.equal(progression.observations.filter(x=>x.systemCode===code).length,count,code+" exact registered total");
}
for(const sourceId of [
 "finland-national-core-mathematics-2014","portugal-ae-mathematics-year1",
 "spain-lomloe-math-cycle2-portal","spain-lomloe-math-cycle3-portal",
 "turkiye-tymm-math-grade9-numbers","turkiye-tymm-math-grade9-quantity-changes",
 "turkiye-tymm-math-grade9-statistical-research","turkiye-tymm-math-grade10-geometric-shapes"
]){
 const s=registry.sources.find(x=>x.sourceId===sourceId);
 assert.ok(s,sourceId+" metadata exists");
 assert.equal(s.rightsState,"metadata_only_pending_rights_review");
 assert.equal(s.extractionState,"metadata_only");
 assert.ok(registry.profiles.find(p=>p.profileId===s.profileId).sourceIds.includes(sourceId));
}
for(const row of registry.crosswalkCandidates){
 assert.ok(["proposed_unverified","not_assessed"].includes(row.mappingStatus));
 assert.notEqual(row.mappingStatus,"approved");
}
const catalogue={
 release_version:registry.releaseVersion,
 profiles:registry.profiles.map(p=>({
  profile_id:p.profileId,system_code:p.systemCode,
  system_name:registry.systems.find(s=>s.systemCode===p.systemCode)?.name||p.systemCode,
  title:p.title,jurisdiction:p.jurisdiction,level_scope:p.levelScope,
  subject_scopes:p.subjectScopes,coverage_status:p.coverageStatus,
  sources:registry.sources.filter(s=>s.profileId===p.profileId).map(s=>({
   source_id:s.sourceId,title:s.title,authority:s.authority,source_url:s.sourceUrl,
   version_label:s.versionLabel,rights_state:s.rightsState,extraction_state:s.extractionState
  }))
 })),
 starter_outcomes:registry.starterPathway.competencies.map(o=>({
  outcome_id:o.outcomeId,title:o.title,objective:o.objective,prerequisite_ids:o.prerequisiteIds,
  level_assignment:o.levelAssignment,review_status:o.reviewStatus
 })),
 progression_observations:progression.observations.map(o=>({
  progression_id:o.progressionId,profile_id:o.profileId,source_id:o.sourceId,
  subject_area:o.subjectArea,level_label:o.levelLabel,strand:o.strand,
  candidate_references:o.candidateReferences,observation_summary:o.observationSummary,
  mapping_status:o.mappingStatus,source_locator:o.sourceLocator,review_note:o.reviewNote
 }))
};
const cases=[
 ["FIN","Grade 4","",5,["Grades 3–6"]],
 ["FIN","Grade 8","",4,["Grades 7–9"]],
 ["PRT","1.º ano","",3,["1.º ano"]],
 ["TUR","Grade 9","",3,["Grade 9"]],
 ["TUR","Grade 10","",1,["Grade 10"]],
 ["ESP","Year 3","",2,["Cycle 2 (Years 3–4)"]],
 ["ESP","Year 5","",1,["Cycle 3 (Years 5–6)"]]
];
for(const [systemCode,gradeLevel,profileId,expectedCount,expectedLabels] of cases){
 const resolved=resolveCurriculumSelection({systemCode,subjectArea:"mathematics",gradeLevel,profileId,teachingLanguage:"en"},"teach");
 assert.equal(resolved.ok,true,systemCode+" "+gradeLevel+" resolves");
 const context=buildCurriculumTutorContext(catalogue,resolved.selection);
 assert.equal(context.ok,true,systemCode+" "+gradeLevel+" builds");
 assert.equal(context.metadata.progressionCount,expectedCount,systemCode+" "+gradeLevel+" exact-level count");
 assert.equal(context.metadata.selectedGradeLevel,gradeLevel);
 assert.equal(context.metadata.gradeAlignmentStatus,"candidate_only_unverified");
 assert.equal(context.metadata.release,"global-curriculum-initial-release@1.0.0");
 for(const label of expectedLabels){
  assert.ok(context.context.includes("Source-linked progression observations"),label+" context included");
 }
}
for(const [code,level] of [["FIN","Grade 10"],["PRT","2.º ano"],["TUR","Grade 11"],["ESP","Year 7"]]){
 const selected=resolveCurriculumSelection({systemCode:code,subjectArea:"mathematics",gradeLevel:level,teachingLanguage:"en"},"teach");
 const context=buildCurriculumTutorContext(catalogue,selected.selection);
 assert.equal(context.metadata.progressionCount,0,code+" "+level+" does not borrow a neighbouring level");
 assert.equal(context.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
 assert.match(context.context,/Do not substitute a neighbouring grade or stage/);
}
assert.match(migration,/insert into private\.curriculum_sources/);
assert.match(migration,/insert into private\.curriculum_progression_observations/);
assert.match(migration,/'release_version','1\.0\.0'/);
assert.match(migration,/security invoker/i);
assert.match(migration,/revoke all on function public\.curriculum_catalogue_v1\(text\) from public, anon, authenticated/);
assert.match(migration,/grant execute on function public\.curriculum_catalogue_v1\(text\) to service_role/);
assert.doesNotMatch(migration,/grant .* to anon|grant .* to authenticated/i);
assert.doesNotMatch(migration,/insert into auth\.|update auth\.|delete from auth\./i);
assert.match(migration,/update private\.curriculum_profiles/);
assert.equal((migration.match(/'proposed_unverified'/g)||[]).length,16);
assert.ok(migration.includes("'russia-fop-basic-general-current'")===false,"Russian source mismatch was not mapped or reingested");
console.log("Global Curriculum Mathematics 1.0.0 passed: 81 source-linked observations, 51 metadata-only sources, 16 new observations across four systems, seven exact Tutor level checks, four no-neighbour-substitution checks, zero approved crosswalks.");
