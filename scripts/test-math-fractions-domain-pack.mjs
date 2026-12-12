import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateDomainPack } from "../supabase/functions/_shared/universal-learning-contracts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "domain-packs", "math-fractions-technical-benchmark", "0.1.0.json");
const pack = JSON.parse(fs.readFileSync(file, "utf8"));
const result = validateDomainPack(pack);
assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));

assert.equal(pack.packId, "math-fractions-technical-benchmark");
assert.equal(pack.packVersion, "0.1.0");
assert.equal(pack.lifecycle, "draft");
assert.equal(pack.domain.subjectArea, "mathematics");
assert.deepEqual(pack.domain.contexts, ["mixed"]);
assert.deepEqual(pack.frameworks, [], "The technical benchmark must not imply an unreviewed external standards alignment.");
assert.equal(pack.competencies.length, 9);

const ids = pack.competencies.map(item => item.competencyId);
assert.equal(new Set(ids).size, ids.length, "Competency IDs must be unique.");
const byId = new Map(pack.competencies.map(item => [item.competencyId, item]));
for (const item of pack.competencies) {
  for (const prerequisite of item.prerequisiteIds) {
    assert.ok(byId.has(prerequisite), item.competencyId + " references missing prerequisite " + prerequisite);
  }
  assert.deepEqual(item.frameworkMappings, [], "No framework crosswalk may be implied by this technical-only pack.");
  assert.ok(item.assessmentMethods.length > 0, "Every competency must declare a candidate assessment method ID.");
  assert.ok(item.instructionalStrategies.length > 0, "Every competency must declare candidate instructional strategies.");
}

const expected = [
  "fractions-equal-parts",
  "fractions-numerator-denominator",
  "fractions-equivalence",
  "fractions-comparison",
  "fractions-add-like-denominators",
  "fractions-subtract-like-denominators",
  "fractions-add-unlike-denominators",
  "fractions-subtract-unlike-denominators",
  "fractions-simplification",
];
assert.deepEqual(ids, expected, "The declared narrow benchmark scope changed.");

assert.equal(pack.contentRights.status, "pending_review");
assert.ok(pack.contentRights.sources.every(source => source.rightsType === "pending_review"));
assert.equal(pack.safety.reviewStatus, "not_reviewed");
assert.equal(pack.safety.ageAppropriate, false);
assert.equal(pack.evaluation.status, "not_run");
assert.equal(pack.evaluation.caseCount, 0);
assert.equal(pack.governance.approvals.length, 0);
assert.ok(pack.description.includes("not a complete mathematics curriculum"));
assert.ok(pack.description.includes("not a validated assessment instrument"));

const pilotCandidate = { ...pack, lifecycle: "pilot" };
const pilotGate = validateDomainPack(pilotCandidate);
assert.equal(pilotGate.valid, false, "A technical draft must not pass pilot gates automatically.");
assert.ok(pilotGate.errors.some(error => error.code === "release_rights_gate"));
assert.ok(pilotGate.errors.some(error => error.code === "release_safety_gate"));
assert.ok(pilotGate.errors.some(error => error.code === "release_evaluation_gate"));
assert.ok(pilotGate.errors.some(error => error.code === "missing_release_approval"));

console.log("Math fractions technical benchmark v0.1.0: 9 competencies, acyclic prerequisites, no standards crosswalk, explicit draft holds and blocked pilot lifecycle passed.");
