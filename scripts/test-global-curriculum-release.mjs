import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/initial-release-2026-12-21.json"), "utf8"));
const schema = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/schema-v1.json"), "utf8"));
const englishPack = JSON.parse(fs.readFileSync(path.join(root, "domain-packs/english-reading-vocabulary/0.1.0.json"), "utf8"));
const migration = fs.readFileSync(path.join(root, "supabase/migrations/20261221190000_global_curriculum_registry_v1.sql"), "utf8");
const progressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261221191500_global_curriculum_progression_v1.sql"), "utf8");
const spainProgressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261221194000_spain_primary_math_cycle2_fractions_v1.sql"), "utf8");
const progression = JSON.parse(fs.readFileSync(path.join(root, registry.progressionFile), "utf8"));


assert.equal(registry.schemaVersion, "1.0.0");
assert.equal(registry.releaseId, "global-curriculum-initial-release");
assert.equal(registry.releaseStatus, "staging_preview");
assert.equal(registry.systems.length, 18);
assert.equal(registry.profiles.length, 19);
assert.equal(registry.sources.length, 33);
assert.equal(registry.crosswalkCandidates.length, 9);
assert.equal(schema.properties.releaseId.const, registry.releaseId);
assert.equal(schema.properties.systems.minItems, 18);
assert.equal(schema.properties.profiles.minItems, 19);
assert.equal(schema.properties.sources.minItems, 33);
assert.equal(schema.properties.crosswalkCandidates.minItems, 9);
assert.equal(registry.progressionCount, 14);
assert.equal(schema.properties.progressionFile.type, "string");

const unique = (values, label) => assert.equal(new Set(values).size, values.length, label + " must be unique");
unique(registry.systems.map(x => x.systemCode), "System codes");
unique(registry.profiles.map(x => x.profileId), "Profile IDs");
unique(registry.sources.map(x => x.sourceId), "Source IDs");
unique(registry.crosswalkCandidates.map(x => x.crosswalkId), "Crosswalk IDs");

const systemCodes = new Set(registry.systems.map(x => x.systemCode));
const profileIds = new Set(registry.profiles.map(x => x.profileId));
const sourceIds = new Set(registry.sources.map(x => x.sourceId));
for (const profile of registry.profiles) {
  assert.ok(systemCodes.has(profile.systemCode), profile.profileId + " has a registered system");
  assert.ok(profile.sourceIds.length > 0, profile.profileId + " has at least one source");
  for (const sourceId of profile.sourceIds) assert.ok(sourceIds.has(sourceId), profile.profileId + " references known source " + sourceId);
}
const expandedSystems=["ESP","FRA","DEU","ITA","PRT","RUS","TUR","SAU","KOR","JPN","KEN"];
for(const code of expandedSystems){
  const system=registry.systems.find(x=>x.systemCode===code);
  assert.ok(system,code+" has a source-registered education system");
  assert.equal(system.profileIds.length,1,code+" profile remains scoped");
  const profile=registry.profiles.find(x=>x.systemCode===code);
  assert.ok(profile,code+" has a curriculum profile");
  assert.ok(profile.notes.length>25);
  if(code==="ESP"){
    assert.equal(profile.coverageStatus,"under_review");
    assert.equal(progression.observations.filter(x=>x.profileId===profile.profileId).length,1);
    assert.equal(registry.crosswalkCandidates.filter(x=>x.profileId===profile.profileId).length,1);
  }else{
    assert.equal(profile.coverageStatus,"registered_metadata_only");
    assert.ok(!progression.observations.some(x=>x.profileId===profile.profileId));
    assert.ok(!registry.crosswalkCandidates.some(x=>x.profileId===profile.profileId));
  }
}
assert.equal(registry.releaseVersion,"0.4.0");
assert.deepEqual(registry.releaseGates.localeExpansionSystemsAdded,expandedSystems);
assert.equal(registry.releaseGates.localeExpansionSystemsTotal,18);
assert.equal(registry.releaseGates.localeExpansionProgressionsAdded,1);
assert.equal(registry.releaseGates.spainCycle2Fractions.mappingStatus,"proposed_unverified");
assert.equal(registry.releaseGates.localeExpansionProfilesTotal,19);
assert.equal(registry.releaseGates.localeExpansionSourcesTotal,33);

for (const source of registry.sources) {
  assert.ok(profileIds.has(source.profileId), source.sourceId + " belongs to a known profile");
  assert.ok(source.sourceUrl.startsWith("https://"), source.sourceId + " is HTTPS");
  assert.equal(source.rightsState, "metadata_only_pending_rights_review");
  assert.equal(source.extractionState, "metadata_only");
}
const outcomes = registry.starterPathway.competencies;
assert.equal(outcomes.length, 5);
const outcomeIds = new Set(outcomes.map(x => x.outcomeId));
unique([...outcomeIds], "Outcome IDs");
for (const outcome of outcomes) {
  for (const prerequisite of outcome.prerequisiteIds) assert.ok(outcomeIds.has(prerequisite), outcome.outcomeId + " prerequisite exists");
}
function visit(id, visiting = new Set(), visited = new Set()) {
  if (visiting.has(id)) throw new Error("Cycle in curriculum prerequisite graph at " + id);
  if (visited.has(id)) return;
  visiting.add(id);
  const outcome = outcomes.find(x => x.outcomeId === id);
  for (const prerequisite of outcome.prerequisiteIds) visit(prerequisite, visiting, visited);
  visiting.delete(id); visited.add(id);
}
for (const outcome of outcomes) visit(outcome.outcomeId);

for (const row of registry.crosswalkCandidates) {
  assert.ok(outcomeIds.has(row.outcomeId));
  assert.ok(profileIds.has(row.profileId));
  assert.ok(sourceIds.has(row.sourceId));
  assert.ok(["proposed_unverified", "not_assessed"].includes(row.mappingStatus));
  assert.ok(row.note.length > 10);
  assert.ok(!["approved", "verified", "official"].includes(row.mappingStatus));
}
assert.deepEqual(registry.localePolicy.supportedInterfaceLocales, ["en","es","zh","fr","de","it","pt","ru","tr","ar","ko","ja","hi","sw"]);
assert.match(registry.localePolicy.selectionRule, /Never infer education system from language/);
assert.equal(registry.releaseGates.productionDeployment, false);
assert.equal(registry.releaseGates.tutorRuntimeIntegration, false);
assert.equal(registry.releaseGates.learnerDataCollection, false);
assert.equal(registry.releaseGates.stagingTutorPreviewIntegration, true);
assert.equal(registry.releaseGates.productionTutorIntegration, false);

assert.equal(englishPack.packId, "english-reading-vocabulary");
assert.equal(englishPack.competencies.length, 60);
assert.equal(englishPack.lifecycle, "draft");

const expectedScope = {
  US: /state and (?:local|district)/i,
  ENG: /England only/i,
  CAN: /13 provincial/i,
  CHN: /2022/i,
  FIN: /local/i,
  SGP: /October 2025/i,
  IND: /NCERT Class 3.*CBSE Class IX/i,
};
for (const [code, pattern] of Object.entries(expectedScope)) {
  const system = registry.systems.find(x => x.systemCode === code);
  assert.ok(system && pattern.test(system.scopeNote), code + " retains its jurisdiction boundary");
}
for (const profile of registry.profiles) assert.notEqual(profile.coverageStatus, "approved");


assert.equal((migration.match(/create table if not exists private\.curriculum_/g) || []).length, 6);
assert.equal((migration.match(/enable row level security/g) || []).length, 6);
assert.match(migration, /revoke all on table[\s\S]*from public, anon, authenticated/i);
assert.match(migration, /create or replace function public\.curriculum_catalogue_preview_v1/);
assert.match(migration, /security definer[\s\S]*set search_path = ''/i);
assert.match(migration, /revoke all on function public\.curriculum_catalogue_preview_v1\(text\) from public, anon, authenticated/i);
assert.match(migration, /grant execute on function public\.curriculum_catalogue_preview_v1\(text\) to service_role/i);
assert.doesNotMatch(migration, /grant .* to anon|grant .* to authenticated/i);
assert.doesNotMatch(migration, /insert into auth\.|update auth\.|delete from auth\./i);


const progressionIds = new Set(progression.observations.map(x => x.progressionId));
assert.equal(progression.observations.length, 14);
assert.equal(progression.lifecycle, "draft");
assert.equal(progression.subjectArea, "mathematics");
assert.equal(progressionIds.size, 14);
for (const item of progression.observations) {
  assert.ok(profileIds.has(item.profileId), item.progressionId + " profile exists");
  assert.ok(sourceIds.has(item.sourceId), item.progressionId + " source exists");
  assert.equal(item.subjectArea, "mathematics");
  assert.ok(item.levelLabel.length > 0);
  assert.ok(item.observationSummary.length > 30);
  assert.ok(["proposed_unverified", "not_assessed"].includes(item.mappingStatus));
  assert.ok(!["approved", "verified", "official"].includes(item.mappingStatus));
}
assert.equal(progression.observations.filter(x => x.systemCode === "US").length, 3);
assert.equal(progression.observations.filter(x => x.systemCode === "ENG").length, 3);
assert.equal(progression.observations.find(x => x.systemCode === "FIN").mappingStatus, "not_assessed");
const spainCycle2=progression.observations.find(x=>x.progressionId==="spain-maths-fractions-cycle2");
assert.ok(spainCycle2);
assert.equal(spainCycle2.levelLabel,"Cycle 2 (Years 3–4)");
assert.equal(spainCycle2.mappingStatus,"proposed_unverified");
assert.match(spainCycle2.observationSummary,/proper fractions with denominators up to 12/);
assert.match(spainCycle2.sourceLocator,/Annex II.*Second Cycle/s);
assert.equal(registry.profiles.find(x=>x.profileId==="spain-national-minimum-maths-primary").coverageStatus,"under_review");
assert.equal(registry.crosswalkCandidates.find(x=>x.crosswalkId==="xw-spain-maths-fractions-cycle2").mappingStatus,"proposed_unverified");
assert.equal(progression.observations.find(x => x.progressionId === "india-ncert-maths-fractions-class-3").mappingStatus, "not_assessed");
assert.match(registry.sources.find(x => x.sourceId === "india-ncert-maths-mela-class3-2026-27").notes, /all rights reserved/i);
assert.match(registry.profiles.find(x => x.profileId === "india-ncert-foundational-math-class3").notes, /metadata-only/i);
assert.match(progressionMigration, /create table if not exists private\.curriculum_progression_observations/);
assert.match(progressionMigration, /alter table private\.curriculum_progression_observations enable row level security/);
assert.match(progressionMigration, /revoke all on table[\s\S]*curriculum_progression_observations[\s\S]*from public, anon, authenticated/i);
assert.match(progressionMigration, /grant execute on function public\.curriculum_catalogue_preview_v1\(text\) to service_role/i);
assert.match(spainProgressionMigration,/insert into private\.curriculum_progression_observations/i);
assert.match(spainProgressionMigration,/spain-maths-fractions-cycle2/);
assert.match(spainProgressionMigration,/xw-spain-maths-fractions-cycle2/);
assert.match(spainProgressionMigration,/release_version.*0\.4\.0/i);
assert.doesNotMatch(progressionMigration, /grant .* to anon|grant .* to authenticated/i);

console.log("Global Curriculum Registry v0.4.0: 18 systems, 19 scoped profiles, 33 official-source metadata records, 5 original outcomes, 9 unapproved crosswalk proposals, 14 source-linked progression observations, 14 independent interface locales; Spain Cycle 2 is a proposed two-year-band observation only.");
