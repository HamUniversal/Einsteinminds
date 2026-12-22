import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {buildCurriculumTutorContext,resolveCurriculumSelection} from "../supabase/functions/_shared/curriculum-context.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const registry=JSON.parse(fs.readFileSync(path.join(root,"curriculum/global/initial-release-2026-12-21.v1.1.0.json"),"utf8"));
const progression=JSON.parse(fs.readFileSync(path.join(root,registry.progressionFile),"utf8"));
const migration=fs.readFileSync(path.join(root,"supabase/migrations/20261222123000_global_curriculum_math_strands_v1_1_0.sql"),"utf8");
const helper=fs.readFileSync(path.join(root,"supabase/functions/_shared/curriculum-context.mjs"),"utf8");
assert.equal(registry.releaseVersion,"1.1.0");assert.equal(registry.releaseStatus,"production");
assert.equal(registry.systems.length,18);assert.equal(registry.profiles.length,19);
assert.equal(registry.sources.length,56);assert.equal(registry.progressionCount,94);
assert.equal(registry.crosswalkCandidates.length,12);
assert.equal(progression.version,"1.1.0");assert.equal(progression.observations.length,94);
assert.equal(new Set(progression.observations.map(x=>x.progressionId)).size,94);
assert.equal(registry.releaseGates.mathStrandsExpansion1_1.progressionObservationsAdded,13);
assert.equal(registry.releaseGates.mathStrandsExpansion1_1.sourceRecordsAdded,5);
assert.equal(registry.releaseGates.mathStrandsExpansion1_1.approvedMappings,0);
assert.match(helper, /:"1\.3\.0"/);
const profiles=new Set(registry.profiles.map(x=>x.profileId)),sources=new Set(registry.sources.map(x=>x.sourceId));
for(const o of progression.observations){assert.ok(profiles.has(o.profileId),o.progressionId);assert.ok(sources.has(o.sourceId),o.progressionId);assert.equal(o.subjectArea,"mathematics");assert.ok(["proposed_unverified","not_assessed"].includes(o.mappingStatus));}
const newIds=["kenya-maths-fractions-grade7-2024","kenya-maths-algebraic-expressions-grade7-2024","kenya-maths-area-grade7-2024","kenya-maths-fractions-grade8-2024","kenya-maths-decimals-grade8-2024","kenya-maths-ratios-rates-proportions-grade8-2024","kenya-maths-cubes-roots-grade9-2024","kenya-maths-compound-proportions-grade9-2024","kenya-maths-probability-grade9-2024","russia-maths-number-operations-grades5-6-2025","russia-maths-algebra-functions-grades7-9-2025","russia-maths-geometry-grades7-9-2025","russia-maths-probability-statistics-grades7-9-2025"];
const byId=new Map(progression.observations.map(x=>[x.progressionId,x]));
assert.equal(newIds.length,13);
for(const id of newIds){assert.ok(byId.has(id),id);assert.equal(byId.get(id).mappingStatus,"proposed_unverified",id);}
const totals={"US":11,"ENG":10,"CAN":8,"CHN":9,"FIN":8,"SGP":9,"IND":7,"ESP":3,"FRA":3,"DEU":1,"ITA":0,"PRT":3,"RUS":4,"SAU":0,"KOR":0,"JPN":5,"TUR":4,"KEN":9};
for(const [system,count] of Object.entries(totals))assert.equal(progression.observations.filter(x=>x.systemCode===system).length,count,system);
for(const id of ["italy-indicazioni-decree-221-2025-final","russia-edsoo-mathematics-5-9-frp-2025","kenya-kicd-mathematics-grade7-design-2024","kenya-kicd-mathematics-grade8-design-2024","kenya-kicd-mathematics-grade9-design-2024"]){const s=registry.sources.find(x=>x.sourceId===id);assert.ok(s,id);assert.equal(s.rightsState,"metadata_only_pending_rights_review");assert.equal(s.extractionState,"metadata_only");}
assert.equal(registry.profiles.find(x=>x.profileId==="south-korea-2022-revised-national-curriculum-math").coverageStatus,"registered_metadata_only");
assert.equal(progression.observations.filter(x=>x.systemCode==="KOR").length,0);
assert.equal(progression.observations.filter(x=>x.systemCode==="SAU").length,0);
assert.equal(progression.observations.filter(x=>x.systemCode==="ITA").length,0);
const catalogue={release_version:registry.releaseVersion,profiles:registry.profiles.map(p=>({profile_id:p.profileId,system_code:p.systemCode,system_name:registry.systems.find(s=>s.systemCode===p.systemCode)?.name||p.systemCode,title:p.title,jurisdiction:p.jurisdiction,level_scope:p.levelScope,subject_scopes:p.subjectScopes,coverage_status:p.coverageStatus,sources:registry.sources.filter(s=>s.profileId===p.profileId).map(s=>({source_id:s.sourceId,title:s.title,authority:s.authority,source_url:s.sourceUrl,version_label:s.versionLabel,rights_state:s.rightsState,extraction_state:s.extractionState}))})),starter_outcomes:registry.starterPathway.competencies.map(o=>({outcome_id:o.outcomeId,title:o.title,objective:o.objective,prerequisite_ids:o.prerequisiteIds,level_assignment:o.levelAssignment,review_status:o.reviewStatus})),progression_observations:progression.observations.map(o=>({progression_id:o.progressionId,profile_id:o.profileId,source_id:o.sourceId,subject_area:o.subjectArea,level_label:o.levelLabel,strand:o.strand,candidate_references:o.candidateReferences,observation_summary:o.observationSummary,mapping_status:o.mappingStatus,source_locator:o.sourceLocator,review_note:o.reviewNote}))};
for(const [sys,level,count] of [["KEN","Grade 7",3],["KEN","Grade 8",3],["KEN","Grade 9",3],["RUS","Grade 5",1],["RUS","Grade 6",1],["RUS","Grade 7",3],["RUS","Grade 8",3],["RUS","Grade 9",3]]){const r=resolveCurriculumSelection({systemCode:sys,subjectArea:"mathematics",gradeLevel:level,teachingLanguage:"en"},"teach");assert.equal(r.ok,true,sys+" "+level);const c=buildCurriculumTutorContext(catalogue,r.selection);assert.equal(c.ok,true);assert.equal(c.metadata.progressionCount,count,sys+" "+level);assert.equal(c.metadata.gradeAlignmentStatus,"candidate_only_unverified");assert.equal(c.metadata.release,"global-curriculum-initial-release@1.1.0");}
for(const [sys,level] of [["KEN","Grade 10"],["RUS","Grade 10"],["ITA","Class 5"],["KOR","Grade 8"],["SAU","Grade 8"]]){const r=resolveCurriculumSelection({systemCode:sys,subjectArea:"mathematics",gradeLevel:level,teachingLanguage:"en"},"teach");const c=buildCurriculumTutorContext(catalogue,r.selection);assert.equal(c.metadata.progressionCount,0,sys+" "+level);assert.equal(c.metadata.gradeAlignmentStatus,"no_progression_for_selected_level");assert.match(c.context,/Do not substitute a neighbouring grade or stage/);}
assert.match(migration,/insert into private\.curriculum_sources/i);
assert.match(migration,/insert into private\.curriculum_progression_observations/i);
assert.match(migration,/'release_version','1\.1\.0'/i);
assert.match(migration,/security invoker/i);
assert.match(migration,/revoke all on function public\.curriculum_catalogue_v1\(text\) from public, anon, authenticated/i);
assert.match(migration,/grant execute on function public\.curriculum_catalogue_v1\(text\) to service_role/i);
assert.doesNotMatch(migration,/grant .* to anon|grant .* to authenticated/i);
assert.doesNotMatch(migration,/insert into auth\.|update auth\.|delete from auth\./i);
assert.equal((migration.match(/'proposed_unverified'/g)||[]).length,13);
console.log("Global Curriculum Mathematics 1.1.0 PASS: 94 observations, 56 sources, 13 new observations, eight exact-level Tutor checks, five no-neighbour-substitution checks, zero approved crosswalks.");
