import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/initial-release-2026-12-21.json"), "utf8"));
const schema = JSON.parse(fs.readFileSync(path.join(root, "curriculum/global/schema-v1.json"), "utf8"));
const englishPack = JSON.parse(fs.readFileSync(path.join(root, "domain-packs/english-reading-vocabulary/0.1.0.json"), "utf8"));
const migration = fs.readFileSync(path.join(root, "supabase/migrations/20261221190000_global_curriculum_registry_v1.sql"), "utf8");


assert.equal(registry.schemaVersion, "1.0.0");
assert.equal(registry.releaseId, "global-curriculum-initial-release");
assert.equal(registry.releaseStatus, "staging_preview");
assert.equal(registry.systems.length, 7);
assert.equal(registry.profiles.length, 7);
assert.ok(registry.sources.length >= 10);
assert.equal(schema.properties.releaseId.const, registry.releaseId);
assert.equal(schema.properties.systems.minItems, 7);
assert.equal(schema.properties.profiles.minItems, 7);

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
  IND: /one board-specific sample/i,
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

console.log("Global Curriculum Initial Release v0.1.0: 7 systems, 7 scoped profiles, " + registry.sources.length + " official source records, 5 original outcomes, " + registry.crosswalkCandidates.length + " unapproved crosswalk proposals, 14 independent locale tags; production and learner data remain untouched.");
