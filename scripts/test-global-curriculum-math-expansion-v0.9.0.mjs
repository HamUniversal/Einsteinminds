import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCurriculumTutorContext, resolveCurriculumSelection } from "../supabase/functions/_shared/curriculum-context.mjs";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const registry=JSON.parse(fs.readFileSync(path.join(root,"curriculum/global/initial-release-2026-12-21.v0.9.0.json"),"utf8"));
const progression=JSON.parse(fs.readFileSync(path.join(root,"curriculum/global/mathematics-progression-0.9.0.json"),"utf8"));
const migration=fs.readFileSync(path.join(root,"supabase/migrations/20261222101500_global_curriculum_math_strands_v0_9_0.sql"),"utf8");

assert.equal(registry.releaseVersion,"0.9.0");
assert.equal(registry.releaseStatus,"production");
assert.equal(registry.systems.length,18);
assert.equal(registry.profiles.length,19);
assert.equal(registry.sources.length,43);
assert.equal(registry.progressionCount,65);
assert.equal(progression.version,"0.9.0");
assert.equal(progression.observations.length,65);
assert.equal(new Set(progression.observations.map(x=>x.progressionId)).size,65);
assert.equal(registry.releaseGates.mathStrandsExpansion.progressionObservationsAdded,32);
assert.equal(registry.releaseGates.mathStrandsExpansion.sourceRecordsAdded,3);
assert.equal(registry.releaseGates.mathStrandsExpansion.approvedMappings,0);
const profiles=new Set(registry.profiles.map(x=>x.profileId));
const sources=new Set(registry.sources.map(x=>x.sourceId));
for(const item of progression.observations){
 assert.ok(profiles.has(item.profileId),item.progressionId+" profile exists");
 assert.ok(sources.has(item.sourceId),item.progressionId+" source exists");
 assert.equal(item.subjectArea,"mathematics");
 assert.ok(["proposed_unverified","not_assessed"].includes(item.mappingStatus));
}
const addedIds=[
 "us-math-decimals-arithmetic-grade-5","us-math-measurement-data-volume-grade-5","us-math-geometry-coordinate-plane-grade-5",
 "us-math-ratios-rates-grade-6","us-math-algebra-expressions-equations-grade-6","us-math-geometry-area-surface-volume-grade-6","us-math-statistics-variability-grade-6",
 "england-maths-number-operations-decimals-percentages-year-6","england-maths-algebra-year-6","england-maths-measurement-year-6","england-maths-geometry-year-6","england-maths-statistics-year-6",
 "canada-ontario-maths-grade-6-number-operations","canada-ontario-maths-grade-6-algebra","canada-ontario-maths-grade-6-data-literacy-probability","canada-ontario-maths-grade-6-spatial-sense-measurement-geometry",
 "china-maths-number-algebra-stage-3","china-maths-geometry-measurement-stage-3","china-maths-statistics-probability-stage-3","china-maths-number-algebra-stage-4","china-maths-geometry-coordinates-stage-4","china-maths-statistics-probability-stage-4",
 "singapore-maths-decimals-percentages-primary-5-standard","singapore-maths-measurement-geometry-primary-5-standard","singapore-maths-number-algebra-primary-6-standard","singapore-maths-measurement-geometry-primary-6-standard","singapore-maths-statistics-primary-6-standard",
 "india-cbse-maths-algebra-class-9-2026-27","india-cbse-maths-coordinate-geometry-class-9-2026-27","india-cbse-maths-geometry-class-9-2026-27","india-cbse-maths-mensuration-class-9-2026-27","india-cbse-maths-statistics-probability-class-9-2026-27"
];
const byId=new Map(progression.observations.map(x=>[x.progressionId,x]));
assert.equal(addedIds.length,32);
assert.equal((migration.match(/'proposed_unverified'/g)||[]).length,32);
for(const id of addedIds) assert.ok(migration.includes("('"+id+"'"),"migration contains exactly the new record: "+id);
assert.ok(!migration.includes("'us-math-fractions-grade-3'"),"v0.8 historical rows are not replayed in v0.9");

for(const id of addedIds){
 assert.ok(byId.has(id),"new strand entry exists: "+id);
 assert.equal(byId.get(id).mappingStatus,"proposed_unverified",id+" remains unverified");
}
const totals={US:11,ENG:10,CAN:8,CHN:9,SGP:9,IND:7};
for(const [code,count] of Object.entries(totals)){
 assert.equal(progression.observations.filter(x=>x.systemCode===code).length,count,code+" source-linked progression count");
}
for(const sourceId of ["canada-ontario-g6-math-strands-overview","canada-ontario-g6-math-c2","canada-ontario-g6-math-e2"]){
 const src=registry.sources.find(x=>x.sourceId===sourceId);
 assert.ok(src);
 assert.equal(src.rightsState,"metadata_only_pending_rights_review");
 assert.equal(src.extractionState,"metadata_only");
 assert.ok(registry.profiles.find(x=>x.profileId===src.profileId).sourceIds.includes(sourceId));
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
 ["US","Grade 5","",4,["us-math-decimals-arithmetic-grade-5","us-math-measurement-data-volume-grade-5","us-math-geometry-coordinate-plane-grade-5"]],
 ["US","Grade 6","",5,["us-math-ratios-rates-grade-6","us-math-algebra-expressions-equations-grade-6","us-math-geometry-area-surface-volume-grade-6","us-math-statistics-variability-grade-6"]],
 ["ENG","Year 6","",6,["england-maths-number-operations-decimals-percentages-year-6","england-maths-algebra-year-6","england-maths-measurement-year-6","england-maths-geometry-year-6","england-maths-statistics-year-6"]],
 ["CAN","Grade 6","",5,["canada-ontario-maths-grade-6-number-operations","canada-ontario-maths-grade-6-algebra","canada-ontario-maths-grade-6-data-literacy-probability","canada-ontario-maths-grade-6-spatial-sense-measurement-geometry"]],
 ["CHN","Stage 3 (Grades 5–6)","",4,["china-maths-number-algebra-stage-3","china-maths-geometry-measurement-stage-3","china-maths-statistics-probability-stage-3"]],
 ["CHN","Stage 4 (Grades 7–9)","",4,["china-maths-number-algebra-stage-4","china-maths-geometry-coordinates-stage-4","china-maths-statistics-probability-stage-4"]],
 ["SGP","Primary 5 (Standard)","",3,["singapore-maths-decimals-percentages-primary-5-standard","singapore-maths-measurement-geometry-primary-5-standard"]],
 ["SGP","Primary 6 (Standard)","",4,["singapore-maths-number-algebra-primary-6-standard","singapore-maths-measurement-geometry-primary-6-standard","singapore-maths-statistics-primary-6-standard"]],
 ["IND","Class IX (2026–27)","india-cbse-secondary-mathematics-2026-27",6,["india-cbse-maths-algebra-class-9-2026-27","india-cbse-maths-coordinate-geometry-class-9-2026-27","india-cbse-maths-geometry-class-9-2026-27","india-cbse-maths-mensuration-class-9-2026-27","india-cbse-maths-statistics-probability-class-9-2026-27"]]
];
for(const [systemCode,gradeLevel,profileId,expectedCount,ids] of cases){
 const resolved=resolveCurriculumSelection({systemCode,subjectArea:"mathematics",gradeLevel,profileId,teachingLanguage:"en"},"teach");
 assert.equal(resolved.ok,true,systemCode+" "+gradeLevel+" resolves");
 const result=buildCurriculumTutorContext(catalogue,resolved.selection);
 assert.equal(result.ok,true,systemCode+" "+gradeLevel+" context builds");
 assert.equal(result.metadata.progressionCount,expectedCount,systemCode+" "+gradeLevel+" exact-level observations only");
 assert.equal(result.metadata.selectedGradeLevel,gradeLevel);
 assert.equal(result.metadata.gradeAlignmentStatus,"candidate_only_unverified");
 assert.equal(result.metadata.release,"global-curriculum-initial-release@0.9.0");
 for(const id of ids) assert.ok(result.context.includes(byId.get(id).observationSummary),id+" appears in selected-level context");
 assert.ok(result.context.includes("User-selected grade/level: "+gradeLevel));
}
const unmapped=resolveCurriculumSelection({systemCode:"ENG",subjectArea:"mathematics",gradeLevel:"Year 7",teachingLanguage:"en"},"teach");
const unmappedContext=buildCurriculumTutorContext(catalogue,unmapped.selection);
assert.equal(unmappedContext.metadata.progressionCount,0);
assert.equal(unmappedContext.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");
assert.match(unmappedContext.context,/Do not substitute a neighbouring grade or stage/);

assert.ok(migration.includes("insert into private.curriculum_sources"));
assert.ok(migration.includes("insert into private.curriculum_progression_observations"));
assert.ok(migration.includes("'release_version','0.9.0'"));
assert.ok(migration.toLowerCase().includes("security invoker"));
assert.ok(migration.includes("revoke all on function public.curriculum_catalogue_v1(text) from public, anon, authenticated"));
assert.ok(migration.includes("grant execute on function public.curriculum_catalogue_v1(text) to service_role"));
assert.doesNotMatch(migration,/grant .* to anon|grant .* to authenticated/i);
assert.doesNotMatch(migration,/insert into auth[.]|update auth[.]|delete from auth[.]/i);
console.log("Global Curriculum Mathematics 0.9.0 passed: 65 progression observations, 43 metadata-only sources, 32 new strand observations, 9 exact-level Tutor selections, no adjacent-level substitution, zero approved mappings.");
