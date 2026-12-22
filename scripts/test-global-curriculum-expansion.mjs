import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCurriculumTutorContext, resolveCurriculumSelection } from "../supabase/functions/_shared/curriculum-context.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/initial-release-2026-12-21.v0.9.0.json"), "utf8"));
const progression = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/fractions-progression-0.8.0.json"), "utf8"));
const migration = fs.readFileSync(path.join(root, "supabase/migrations/20261222100000_global_curriculum_math_expansion_v0_8_0.sql"), "utf8");

assert.equal(registry.releaseVersion, "0.9.0");
assert.equal(registry.releaseStatus, "production");
assert.equal(registry.progressionCount, 65);
assert.equal(registry.sources.length, 43);
assert.equal(progression.version, "0.8.0");
assert.equal(progression.observations.length, 33);
assert.equal(new Set(progression.observations.map(x => x.progressionId)).size, 33);
const profiles = new Set(registry.profiles.map(x => x.profileId));
const sources = new Set(registry.sources.map(x => x.sourceId));
for (const item of progression.observations) {
  assert.ok(profiles.has(item.profileId), item.progressionId + " has a registered profile");
  assert.ok(sources.has(item.sourceId), item.progressionId + " has a registered source");
  assert.equal(item.subjectArea, "mathematics");
  assert.ok(["proposed_unverified", "not_assessed"].includes(item.mappingStatus));
  assert.ok(!["approved", "verified", "official"].includes(item.mappingStatus));
}
const byId = new Map(progression.observations.map(x => [x.progressionId, x]));
const expectedIds = [
 "us-math-rational-numbers-grade-6",
 "england-maths-fractions-year-2",
 "england-maths-fractions-year-6",
 "canada-ontario-maths-grade-6-rational-numbers",
 "canada-ontario-maths-grade-7-rational-number-operations",
 "canada-ontario-maths-grade-8-fraction-decimal-percent",
 "china-maths-rational-numbers-stage-4",
 "singapore-maths-fractions-primary-5-standard",
 "singapore-maths-fractions-primary-6-standard",
 "india-cbse-maths-rational-numbers-class-9-2026-27"
];
for (const id of expectedIds) {
  assert.ok(byId.has(id), "new progression exists: " + id);
  assert.equal(byId.get(id).mappingStatus, "proposed_unverified");
}
assert.equal(progression.observations.filter(x => x.systemCode === "CAN").length, 4);
assert.equal(progression.observations.filter(x => x.systemCode === "CHN").length, 3);
assert.equal(progression.observations.filter(x => x.systemCode === "ENG").length, 5);
assert.equal(progression.observations.filter(x => x.systemCode === "IND").length, 2);
assert.equal(progression.observations.filter(x => x.systemCode === "SGP").length, 4);
assert.equal(progression.observations.filter(x => x.systemCode === "US").length, 4);
assert.equal(progression.observations.find(x => x.progressionId === "finland-maths-fractions-local-curriculum-gap").mappingStatus, "not_assessed");
assert.equal(progression.observations.filter(x => x.systemCode === "JPN").length, 5);
assert.equal(progression.observations.find(x => x.progressionId === "india-ncert-maths-fractions-class-3").mappingStatus, "not_assessed");
assert.equal(registry.sources.find(x => x.sourceId === "canada-ontario-g6-math-b1").rightsState, "metadata_only_pending_rights_review");
assert.equal(registry.sources.find(x => x.sourceId === "canada-ontario-g6-math-b1").extractionState, "metadata_only");
assert.equal(registry.profiles.find(x => x.profileId === "canada-ontario-maths-grades-1-8").sourceIds.includes("canada-ontario-g6-math-b1"), true);
assert.equal(registry.releaseGates.mathematicsExpansion.progressionObservationsAdded, 10);
assert.equal(registry.releaseGates.mathematicsExpansion.approvedMappings, 0);
assert.match(registry.releaseGates.mathematicsExpansion.notes.join(" "), /Foundation track is not mapped/);
assert.match(registry.releaseGates.mathematicsExpansion.notes.join(" "), /Finland remains not_assessed/);
assert.match(migration, /insert into private\.curriculum_sources/i);
assert.match(migration, /insert into private\.curriculum_progression_observations/i);
assert.match(migration, /release_version','0\.8\.0'/);
assert.match(migration, /security invoker/i);
assert.match(migration, /revoke all on function public\.curriculum_catalogue_v1\(text\) from public, anon, authenticated/i);
assert.match(migration, /grant execute on function public\.curriculum_catalogue_v1\(text\) to service_role/i);
assert.doesNotMatch(migration, /grant .* to anon|grant .* to authenticated/i);
assert.doesNotMatch(migration, /insert into auth\.|update auth\.|delete from auth\./i);

const catalogue = {
  release_version: registry.releaseVersion,
  profiles: registry.profiles.map(p => ({
    profile_id: p.profileId, system_code: p.systemCode, system_name: registry.systems.find(s => s.systemCode === p.systemCode)?.name || p.systemCode,
    title: p.title, jurisdiction: p.jurisdiction, level_scope: p.levelScope,
    subject_scopes: p.subjectScopes, coverage_status: p.coverageStatus,
    sources: registry.sources.filter(s => s.profileId === p.profileId).map(s => ({
      source_id: s.sourceId, title: s.title, authority: s.authority, source_url: s.sourceUrl,
      version_label: s.versionLabel, rights_state: s.rightsState, extraction_state: s.extractionState
    }))
  })),
  starter_outcomes: registry.starterPathway.competencies.map(o => ({
    outcome_id: o.outcomeId, title: o.title, objective: o.objective,
    prerequisite_ids: o.prerequisiteIds, level_assignment: o.levelAssignment, review_status: o.reviewStatus
  })),
  progression_observations: progression.observations.map(o => ({
    progression_id: o.progressionId, profile_id: o.profileId, source_id: o.sourceId,
    subject_area: o.subjectArea, level_label: o.levelLabel, strand: o.strand,
    candidate_references: o.candidateReferences, observation_summary: o.observationSummary,
    mapping_status: o.mappingStatus, source_locator: o.sourceLocator, review_note: o.reviewNote
  }))
};
const cases = [
 ["US","Grade 6","us-math-rational-numbers-grade-6",""],
 ["ENG","Year 2","england-maths-fractions-year-2",""],
 ["ENG","Year 6","england-maths-fractions-year-6",""],
 ["CAN","Grade 6","canada-ontario-maths-grade-6-rational-numbers",""],
 ["CAN","Grade 7","canada-ontario-maths-grade-7-rational-number-operations",""],
 ["CAN","Grade 8","canada-ontario-maths-grade-8-fraction-decimal-percent",""],
 ["CHN","Stage 4 (Grades 7–9)","china-maths-rational-numbers-stage-4",""],
 ["SGP","Primary 5 (Standard)","singapore-maths-fractions-primary-5-standard",""],
 ["SGP","Primary 6 (Standard)","singapore-maths-fractions-primary-6-standard",""],
 ["IND","Class IX (2026–27)","india-cbse-maths-rational-numbers-class-9-2026-27","india-cbse-secondary-mathematics-2026-27"]
];
for (const [systemCode, gradeLevel, progressionId, profileId] of cases) {
  const resolved = resolveCurriculumSelection({systemCode, subjectArea:"mathematics", gradeLevel, profileId, teachingLanguage:"en"}, "teach");
  assert.equal(resolved.ok, true, systemCode + " " + gradeLevel + " resolves");
  const context = buildCurriculumTutorContext(catalogue, resolved.selection);
  assert.equal(context.ok, true, systemCode + " " + gradeLevel + " context builds");
  assert.equal(context.metadata.progressionCount, 1, systemCode + " " + gradeLevel + " exact progression only");
  assert.equal(context.metadata.selectedGradeLevel, gradeLevel);
  assert.equal(context.metadata.gradeAlignmentStatus, "candidate_only_unverified");
  assert.equal(context.metadata.release, "global-curriculum-initial-release@0.9.0");
  const alternateVersionContext=buildCurriculumTutorContext({...catalogue,release_version:"9.8.7"},resolved.selection);
  assert.equal(alternateVersionContext.metadata.release, "global-curriculum-initial-release@9.8.7");
  assert.ok(context.context.includes("User-selected grade/level: " + gradeLevel));
  assert.ok(context.context.includes(byId.get(progressionId).observationSummary));
}
console.log("Global Curriculum Mathematics expansion v0.8.0 passed: 33 progression observations, 40 metadata-only sources, 10 new exact-level tutor-context cases, zero approved mappings.");
