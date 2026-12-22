import assert from "node:assert/strict";
import {
  getCurriculumOverview, getCurriculumProfile, listCurriculumProfiles,
  listCurriculumSystems, searchCurriculumProgression,
} from "./catalogue.ts";

Deno.test("Global Curriculum overview reports the bounded 1.3.0 starter catalogue", () => {
  const overview = getCurriculumOverview();
  assert.equal(overview.releaseVersion, "1.3.0");
  assert.equal(overview.counts.educationSystems, 18);
  assert.equal(overview.counts.profiles, 35);
  assert.equal(overview.counts.sourceMetadataRecords, 77);
  assert.equal(overview.counts.progressionObservations, 127);
  assert.equal(overview.counts.approvedCrosswalks, 0);
  assert.match(overview.coverageNotice, /not a complete international K–12 curriculum/i);
});

Deno.test("system and profile filters retain jurisdiction scope and subject separation", () => {
  const scienceSystems = listCurriculumSystems("science");
  assert.ok(scienceSystems.some((system: any) => system.systemCode === "CHN"));
  assert.ok(scienceSystems.every((system: any) =>
    system.profiles.every((profile: any) => profile.subjectScopes.includes("science"))
  ));
  const england = listCurriculumProfiles("ENG");
  assert.ok(england.length > 0);
  assert.ok(england.every((profile: any) => profile.systemCode === "ENG"));
  assert.ok(england.some((profile: any) => /England/.test(profile.jurisdiction)));
});

Deno.test("profile retrieval includes provenance and review limitations", () => {
  const profile = getCurriculumProfile("us-common-core-ela-reference");
  assert.ok(profile);
  assert.ok(profile.sources.length > 0);
  assert.equal(profile.sources[0].rightsState, "metadata_only_pending_rights_review");
  assert.match(profile.reviewNotice, /proposed and unverified/i);
  assert.equal(getCurriculumProfile("not-a-profile"), null);
});

Deno.test("progression search filters subject, jurisdiction and grade before returning results", () => {
  const english = searchCurriculumProgression({
    systemCode: "US", subjectArea: "english", levelLabel: "Grade 2",
    query: "context vocabulary", limit: 5,
  });
  assert.ok(english.totalMatches >= 1);
  assert.ok(english.items.every((item: any) =>
    item.subjectArea === "english" && item.systemCode === "US" && item.levelLabel.includes("Grade 2")
  ));
  assert.ok(english.items.every((item: any) => item.mappingStatus === "proposed_unverified"));
  const science = searchCurriculumProgression({
    subjectArea: "science", systemCode: "KEN", levelLabel: "Grade 7", limit: 20,
  });
  assert.ok(science.items.length > 0);
  assert.ok(science.items.every((item: any) =>
    item.subjectArea === "science" && item.systemCode === "KEN" && item.levelLabel === "Grade 7"
  ));
});
