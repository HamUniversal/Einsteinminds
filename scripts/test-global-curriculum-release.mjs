import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/initial-release-2026-12-21.v0.9.0.json"), "utf8"));
const schema = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/schema-v1.json"), "utf8"));
const englishPack = JSON.parse(fs.readFileSync(path.join(root, "domain-packs/english-reading-vocabulary/0.1.0.json"), "utf8"));
const migration = fs.readFileSync(path.join(root, "supabase/migrations/20261222084205_global_curriculum_registry_v1.sql"), "utf8");
const progressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261222084217_global_curriculum_progression_v1.sql"), "utf8");
const spainProgressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261222084222_spain_primary_math_cycle2_fractions_v1.sql"), "utf8");
const franceProgressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261222084224_france_cycle3_fractions_v1.sql"), "utf8");
const germanyProgressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261222084226_germany_primary_simple_fractions_v1.sql"), "utf8");
const japanProgressionMigration = fs.readFileSync(path.join(root, "supabase/migrations/20261222084228_japan_elementary_fractions_v1.sql"), "utf8");
const cataloguePreviewFunction = fs.readFileSync(path.join(root, "supabase/functions/curriculum-catalogue-preview-staging/index.ts"), "utf8");
const progression = JSON.parse(fs.readFileSync(path.join(root, registry.progressionFile), "utf8"));


assert.equal(registry.schemaVersion, "1.0.0");
assert.equal(registry.releaseId, "global-curriculum-initial-release");
assert.equal(registry.releaseStatus, "production");
assert.equal(registry.systems.length, 18);
assert.equal(registry.profiles.length, 19);
assert.equal(registry.sources.length, 43);
assert.equal(registry.crosswalkCandidates.length, 12);
assert.equal(schema.properties.releaseId.const, registry.releaseId);
assert.equal(schema.properties.systems.minItems, 18);
assert.equal(schema.properties.profiles.minItems, 19);
assert.equal(schema.properties.sources.minItems, 43);
assert.equal(schema.properties.crosswalkCandidates.minItems, 12);
assert.equal(registry.progressionCount, 65);
assert.equal(schema.properties.progressionFile.type, "string");

const unique = (values, label) => assert.equal(new Set(values).size, values.length, label + " must be unique");
unique(registry.systems.map(x => x.systemCode), "System codes");
unique(registry.profiles.map(x => x.profileId), "Profile IDs");
unique(registry.sources.map(x => x.sourceId), "Source IDs");
unique(registry.crosswalkCandidates.map(x => x.crosswalkId), "Crosswalk IDs");

const systemCodes = new Set(registry.systems.map(x => x.systemCode));
const supportedCodesMatch = cataloguePreviewFunction.match(/const SUPPORTED_SYSTEM_CODES = new Set\((\[[\s\S]*?\])\);/);
assert.ok(supportedCodesMatch, "catalogue preview endpoint declares an explicit system-code allowlist");
assert.deepEqual(
  Array.from(supportedCodesMatch[1].matchAll(/"([A-Z]+)"/g), match => match[1]).sort(),
  [...systemCodes].sort(),
  "catalogue preview endpoint accepts every and only registered education system",
);
assert.match(cataloguePreviewFunction, /SUPPORTED_SYSTEM_CODES\.has\(systemCode\)/);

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
  }else if(code==="FRA"){
    assert.equal(profile.coverageStatus,"under_review");
    assert.equal(progression.observations.filter(x=>x.profileId===profile.profileId).length,3);
    assert.equal(registry.crosswalkCandidates.filter(x=>x.profileId===profile.profileId).length,1);
    assert.ok(profile.sourceIds.includes("france-cycle3-maths-programme-pdf-2025"));
    assert.ok(profile.sourceIds.includes("france-eduscol-cycle3-implementation-2026"));
  }else if(code==="DEU"){
    assert.equal(profile.coverageStatus,"under_review");
    assert.equal(progression.observations.filter(x=>x.profileId===profile.profileId).length,1);
    assert.equal(registry.crosswalkCandidates.filter(x=>x.profileId===profile.profileId).length,1);
    assert.ok(profile.sourceIds.includes("germany-kmk-maths-primary-2022"));
  }else if(code==="JPN"){
    assert.equal(profile.coverageStatus,"under_review");
    assert.equal(progression.observations.filter(x=>x.profileId===profile.profileId).length,5);
    assert.equal(registry.crosswalkCandidates.filter(x=>x.profileId===profile.profileId).length,1);
    assert.deepEqual(progression.observations.filter(x=>x.profileId===profile.profileId).map(x=>x.levelLabel).sort(),["第2学年","第3学年","第4学年","第5学年","第6学年"].sort());
    assert.ok(profile.sourceIds.includes("japan-mext-elementary-maths-commentary-2017"));
    assert.ok(profile.sourceIds.includes("japan-mext-next-guidelines-answer-draft-2026"));
    assert.ok(profile.sourceIds.includes("japan-mext-next-guidelines-council-agenda-dec2026"));
  }else{
    assert.equal(profile.coverageStatus,"registered_metadata_only");
    assert.ok(!progression.observations.some(x=>x.profileId===profile.profileId));
    assert.ok(!registry.crosswalkCandidates.some(x=>x.profileId===profile.profileId));
  }
}
assert.equal(registry.releaseVersion,"0.9.0");
assert.deepEqual(registry.releaseGates.localeExpansionSystemsAdded,expandedSystems);
assert.equal(registry.releaseGates.localeExpansionSystemsTotal,18);
assert.equal(registry.releaseGates.localeExpansionProgressionsAdded,10);
assert.equal(registry.releaseGates.japanElementaryFractions.levelLabels.length,5);
assert.equal(registry.releaseGates.japanNextCoursesOfStudyStatus.nextRevisionStatus,"answer_draft_not_promulgated");
assert.equal(registry.releaseGates.germanyGrade4Fractions.mappingStatus,"proposed_unverified");
assert.equal(registry.releaseGates.germanyGrade4Fractions.levelLabel,"Jahrgangsstufe 4");
assert.equal(registry.releaseGates.franceCycle3Fractions.mappingStatus,"proposed_unverified");
assert.deepEqual(registry.releaseGates.franceCycle3Fractions.levelLabels,["CM1","CM2","Sixième"]);
assert.equal(registry.releaseGates.spainCycle2Fractions.mappingStatus,"proposed_unverified");
assert.equal(registry.releaseGates.localeExpansionProfilesTotal,19);
assert.equal(registry.releaseGates.localeExpansionSourcesTotal,43);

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
assert.equal(registry.releaseGates.productionDeployment, true);
assert.equal(registry.releaseGates.tutorRuntimeIntegration, false);
assert.equal(registry.releaseGates.learnerDataCollection, false);
assert.equal(registry.releaseGates.stagingTutorPreviewIntegration, true);
assert.equal(registry.releaseGates.productionTutorIntegration, true);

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
assert.equal(progression.observations.length, 65);
assert.equal(progression.lifecycle, "draft");
assert.equal(progression.subjectArea, "mathematics");
assert.equal(progressionIds.size, 65);
for (const item of progression.observations) {
  assert.ok(profileIds.has(item.profileId), item.progressionId + " profile exists");
  assert.ok(sourceIds.has(item.sourceId), item.progressionId + " source exists");
  assert.equal(item.subjectArea, "mathematics");
  assert.ok(item.levelLabel.length > 0);
  assert.ok(item.observationSummary.length > 30);
  assert.ok(["proposed_unverified", "not_assessed"].includes(item.mappingStatus));
  assert.ok(!["approved", "verified", "official"].includes(item.mappingStatus));
}
assert.equal(progression.observations.filter(x => x.systemCode === "US").length, 11);
assert.equal(progression.observations.filter(x => x.systemCode === "ENG").length, 10);
assert.equal(progression.observations.find(x => x.systemCode === "FIN").mappingStatus, "not_assessed");
const spainCycle2=progression.observations.find(x=>x.progressionId==="spain-maths-fractions-cycle2");
assert.ok(spainCycle2);
assert.equal(spainCycle2.levelLabel,"Cycle 2 (Years 3–4)");
assert.equal(spainCycle2.mappingStatus,"proposed_unverified");
assert.match(spainCycle2.observationSummary,/proper fractions with denominators up to 12/);
assert.match(spainCycle2.sourceLocator,/Annex II.*Second Cycle/s);
assert.equal(registry.profiles.find(x=>x.profileId==="spain-national-minimum-maths-primary").coverageStatus,"under_review");
assert.equal(registry.crosswalkCandidates.find(x=>x.crosswalkId==="xw-spain-maths-fractions-cycle2").mappingStatus,"proposed_unverified");
const franceProgressions=progression.observations.filter(x=>x.profileId==="france-national-mathematics-cycle3");
assert.deepEqual(franceProgressions.map(x=>x.levelLabel).sort(),["CM1","CM2","Sixième"].sort());
assert.ok(franceProgressions.every(x=>x.mappingStatus==="proposed_unverified"));
assert.match(franceProgressions.find(x=>x.levelLabel==="CM1").observationSummary,/denominators are at most 20/);
assert.match(franceProgressions.find(x=>x.levelLabel==="CM2").observationSummary,/denominators are at most 60/);
assert.match(franceProgressions.find(x=>x.levelLabel==="Sixième").observationSummary,/quotient meaning/);
assert.match(franceProgressions.find(x=>x.levelLabel==="Sixième").observationSummary,/No general denominator ceiling/);
assert.equal(registry.profiles.find(x=>x.profileId==="france-national-mathematics-cycle3").coverageStatus,"under_review");
assert.equal(registry.crosswalkCandidates.find(x=>x.crosswalkId==="xw-france-maths-fractions-cycle3").mappingStatus,"proposed_unverified");
assert.equal(registry.sources.find(x=>x.sourceId==="france-cycle3-maths-programme-pdf-2025").rightsState,"metadata_only_pending_rights_review");
assert.equal(registry.sources.find(x=>x.sourceId==="france-eduscol-cycle3-implementation-2026").extractionState,"metadata_only");
const germanyObservation=progression.observations.find(x=>x.progressionId==="germany-maths-simple-fractions-measures-grade4");
assert.ok(germanyObservation);
assert.equal(germanyObservation.levelLabel,"Jahrgangsstufe 4");
assert.equal(germanyObservation.mappingStatus,"proposed_unverified");
assert.match(germanyObservation.observationSummary,/one-half metre/);
assert.match(germanyObservation.observationSummary,/three-quarters of an hour/);
assert.match(germanyObservation.observationSummary,/one-quarter litre/);
assert.match(germanyObservation.reviewNote,/Land-level alignment|Land-specific/i);
assert.equal(registry.profiles.find(x=>x.profileId==="germany-kmk-mathematics-primary-standards").coverageStatus,"under_review");
assert.equal(registry.crosswalkCandidates.find(x=>x.crosswalkId==="xw-germany-maths-simple-fractions-measures-grade4").mappingStatus,"proposed_unverified");
assert.equal(registry.sources.find(x=>x.sourceId==="germany-kmk-maths-primary-2022").sourceUrl,"https://www.kmk.org/fileadmin/Dateien/veroeffentlichungen_beschluesse/2022/2022_06_23-Bista-Primarbereich-Mathe.pdf");
const japanProgressions=progression.observations.filter(x=>x.profileId==="japan-mext-mathematics-elementary-lower-secondary");
assert.deepEqual(japanProgressions.map(x=>x.levelLabel).sort(),["第2学年","第3学年","第4学年","第5学年","第6学年"].sort());
assert.ok(japanProgressions.every(x=>x.mappingStatus==="proposed_unverified"));
assert.match(japanProgressions.find(x=>x.levelLabel==="第2学年").observationSummary,/one-half and one-third/);
assert.match(japanProgressions.find(x=>x.levelLabel==="第3学年").observationSummary,/unit fractions/);
assert.match(japanProgressions.find(x=>x.levelLabel==="第4学年").observationSummary,/same-denominator/);
assert.match(japanProgressions.find(x=>x.levelLabel==="第5学年").observationSummary,/unlike denominators/);
assert.match(japanProgressions.find(x=>x.levelLabel==="第6学年").observationSummary,/multiplying and dividing fractions/);
assert.equal(registry.profiles.find(x=>x.profileId==="japan-mext-mathematics-elementary-lower-secondary").coverageStatus,"under_review");
assert.equal(registry.crosswalkCandidates.find(x=>x.crosswalkId==="xw-japan-maths-elementary-fractions-2017").mappingStatus,"proposed_unverified");
assert.equal(registry.sources.find(x=>x.sourceId==="japan-mext-next-guidelines-answer-draft-2026").rightsState,"metadata_only_pending_rights_review");
assert.equal(registry.sources.find(x=>x.sourceId==="japan-mext-next-guidelines-answer-draft-2026").extractionState,"metadata_only");
assert.equal(registry.releaseGates.japanNextCoursesOfStudyStatus.asOf,"2026-12-21");
assert.equal(registry.releaseGates.japanNextCoursesOfStudyStatus.upcomingMeetingOutcomeKnown,false);
assert.equal(registry.releaseGates.japanNextCoursesOfStudyStatus.currentPublishedElementaryEdition,"MEXT 2017 Notification (Heisei 29)");
assert.equal(registry.releaseGates.japanElementaryFractions.lowerSecondaryIncluded,false);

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
assert.match(franceProgressionMigration,/france-maths-fractions-cm1/);
assert.match(franceProgressionMigration,/france-maths-fractions-cm2/);
assert.match(franceProgressionMigration,/france-maths-fractions-sixieme/);
assert.match(franceProgressionMigration,/xw-france-maths-fractions-cycle3/);
assert.match(franceProgressionMigration,/release_version.*0\.5\.0/i);
assert.match(franceProgressionMigration,/france-eduscol-cycle3-implementation-2026/);
assert.match(germanyProgressionMigration,/germany-maths-simple-fractions-measures-grade4/);
assert.match(germanyProgressionMigration,/Jahrgangsstufe 4/);
assert.match(germanyProgressionMigration,/xw-germany-maths-simple-fractions-measures-grade4/);
assert.match(germanyProgressionMigration,/release_version.*0\.6\.0/i);
assert.match(germanyProgressionMigration,/printed page 15/);
assert.match(japanProgressionMigration,/japan-maths-fractions-grade2-foundations/);
assert.match(japanProgressionMigration,/japan-maths-fractions-grade3-meaning-unit-fractions/);
assert.match(japanProgressionMigration,/japan-maths-fractions-grade4-equivalence-same-denominator/);
assert.match(japanProgressionMigration,/japan-maths-fractions-grade5-equivalence-unlike-denominators/);
assert.match(japanProgressionMigration,/japan-maths-fractions-grade6-multiplication-division/);
assert.match(japanProgressionMigration,/xw-japan-maths-elementary-fractions-2017/);
assert.match(japanProgressionMigration,/release_version.*0\.7\.0/i);
assert.match(japanProgressionMigration,/答申案/);
assert.match(japanProgressionMigration,/24 December 2026/);

assert.doesNotMatch(progressionMigration, /grant .* to anon|grant .* to authenticated/i);

console.log("Global Curriculum Registry v0.9.0: 18 systems, 19 scoped profiles, 43 official-source metadata records, 5 original outcomes, 12 unapproved crosswalk proposals, 65 source-linked Mathematics progression observations, 14 independent interface locales; Spain, France, Germany and Japan remain under review.");
