import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateDomainPack } from "../supabase/functions/_shared/universal-learning-contracts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "domain-packs", "english-reading-vocabulary", "0.1.0.json");
const pack = JSON.parse(fs.readFileSync(file, "utf8"));
const result = validateDomainPack(pack);
assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));

assert.equal(pack.packId, "english-reading-vocabulary");
assert.equal(pack.packVersion, "0.1.0");
assert.equal(pack.lifecycle, "draft");
assert.equal(pack.competencies.length, 60);

const byPrefix = prefix => pack.competencies.filter(item => item.competencyId.startsWith(prefix));
assert.equal(byPrefix("g3-").length, 18);
assert.equal(byPrefix("g4-").length, 18);
assert.equal(byPrefix("g5-").length, 18);
assert.equal(byPrefix("adult-a2-").length, 6);

const ids = pack.competencies.map(item => item.competencyId);
assert.equal(new Set(ids).size, ids.length, "Competency IDs must be unique.");

const byId = new Map(pack.competencies.map(item => [item.competencyId, item]));
for (const item of pack.competencies) {
  for (const prereq of item.prerequisiteIds) {
    assert.ok(byId.has(prereq), item.competencyId + " references missing prerequisite " + prereq);
    if (item.competencyId.startsWith("adult-a2-")) {
      assert.ok(prereq.startsWith("adult-a2-"), "The adult ESL slice must not inherit school-grade prerequisites.");
    }
  }
  assert.ok(item.assessmentMethods.length > 0);
  assert.ok(item.instructionalStrategies.length > 0);
  assert.ok(item.frameworkMappings.length > 0);
  assert.ok(item.frameworkMappings.every(mapping => mapping.mappingConfidence === "unreviewed"),
    "No standards crosswalk should appear expert-reviewed before review occurs.");
}

for (const prefix of ["g3-", "g4-", "g5-"]) {
  assert.ok(byPrefix(prefix).every(item =>
    item.frameworkMappings.some(mapping => mapping.frameworkId === "ccss-ela-k5")));
  assert.ok(byPrefix(prefix).every(item =>
    item.frameworkMappings.some(mapping => mapping.frameworkId === "cefr-companion-volume-2020")),
  "School-age CEFR entries are scale-family references only; no proficiency band is inferred.");
}

const adult = byPrefix("adult-a2-");
assert.ok(adult.every(item =>
  item.frameworkMappings.some(mapping =>
    mapping.frameworkId === "cefr-companion-volume-2020"
    && /-a2$/.test(mapping.competencyId))));
assert.ok(adult.every(item =>
  !item.frameworkMappings.some(mapping => mapping.frameworkId === "ccss-ela-k5")));

assert.equal(pack.contentRights.status, "pending_review");
assert.equal(pack.safety.reviewStatus, "not_reviewed");
assert.equal(pack.safety.ageAppropriate, false);
assert.equal(pack.evaluation.status, "not_run");
assert.equal(pack.evaluation.caseCount, 0);
assert.equal(pack.governance.approvals.length, 0);
assert.ok(pack.description.includes("not a published curriculum"));
assert.ok(pack.description.includes("committed adult-cohort partner"));

const pilotCandidate = { ...pack, lifecycle: "pilot" };
const pilotGate = validateDomainPack(pilotCandidate);
assert.equal(pilotGate.valid, false, "The draft must not pass pilot gates before rights, safety, evaluation and reviews.");
assert.ok(pilotGate.errors.some(error => error.code === "release_rights_gate"));
assert.ok(pilotGate.errors.some(error => error.code === "release_safety_gate"));
assert.ok(pilotGate.errors.some(error => error.code === "release_evaluation_gate"));

console.log("English domain pack v0.1.0: 60 competency records, grade split, optional adult A2 gate, standards references, prerequisite graph and draft release holds passed.");
