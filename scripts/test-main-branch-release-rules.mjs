import assert from "node:assert/strict";
import fs from "node:fs";
import { inspectMainBranchReleaseRules } from "./main-branch-release-rules.mjs";

const policyDoc = fs.readFileSync(new URL("../docs/MAIN_BRANCH_RELEASE_PROTECTION_V1.md", import.meta.url), "utf8");

const rulesetId = 4812;
const rules = [
  {
    type: "pull_request",
    ruleset_id: rulesetId,
    parameters: {
      required_approving_review_count: 0,
      allowed_merge_methods: ["squash"],
    },
  },
  {
    type: "required_status_checks",
    ruleset_id: rulesetId,
    parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: "validate" }],
    },
  },
  { type: "non_fast_forward", ruleset_id: rulesetId },
  { type: "deletion", ruleset_id: rulesetId },
];
const activeRulesets = [
  {
    id: rulesetId,
    target: "branch",
    enforcement: "active",
    bypass_actors: [],
  },
];

const valid = inspectMainBranchReleaseRules(rules, activeRulesets);
assert.equal(valid.ok, true);
assert.deepEqual(valid.missing, []);
assert.deepEqual(valid.activeRulesetIds, [rulesetId]);

const missingCi = inspectMainBranchReleaseRules(
  rules.map((rule) => rule.type === "required_status_checks"
    ? { ...rule, parameters: { ...rule.parameters, required_status_checks: [] } }
    : rule),
  activeRulesets,
);
assert.equal(missingCi.ok, false);
assert.ok(missingCi.missing.includes("strict_required_status_check_validate"));

const noPullRequest = inspectMainBranchReleaseRules(
  rules.filter((rule) => rule.type !== "pull_request"),
  activeRulesets,
);
assert.ok(noPullRequest.missing.includes("pull_request_required"));

const forcePushAllowed = inspectMainBranchReleaseRules(
  rules.filter((rule) => rule.type !== "non_fast_forward"),
  activeRulesets,
);
assert.ok(forcePushAllowed.missing.includes("force_pushes_blocked"));

const deletionAllowed = inspectMainBranchReleaseRules(
  rules.filter((rule) => rule.type !== "deletion"),
  activeRulesets,
);
assert.ok(deletionAllowed.missing.includes("branch_deletion_blocked"));

const adminBypass = inspectMainBranchReleaseRules(rules, [
  { ...activeRulesets[0], bypass_actors: [{ actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "always" }] },
]);
assert.equal(adminBypass.ok, false);
assert.ok(adminBypass.missing.includes("ruleset_bypass_actors_must_be_empty:" + rulesetId));

const inactive = inspectMainBranchReleaseRules(rules, [
  { ...activeRulesets[0], enforcement: "disabled" },
]);
assert.ok(inactive.missing.includes("all_effective_rulesets_must_be_active"));

const classicOnlyOrNoRuleset = inspectMainBranchReleaseRules(
  rules.map(({ ruleset_id, ...rule }) => rule),
  [],
);
assert.ok(classicOnlyOrNoRuleset.missing.includes("active_ruleset_required"));

const bypassVisibilityHidden = inspectMainBranchReleaseRules(rules, [
  { id: rulesetId, target: "branch", enforcement: "active" },
]);
assert.equal(bypassVisibilityHidden.ok, true);
assert.equal(bypassVisibilityHidden.bypassActorsVerified, false);

const unavailable = inspectMainBranchReleaseRules(null, []);
assert.equal(unavailable.ok, false);
assert.ok(unavailable.missing.includes("effective_branch_rules_unavailable"));

assert.match(policyDoc, /Hostinger production is connected to .*main.* automatic deployment enabled/);
assert.match(policyDoc, /Required status check: `validate`/);
assert.match(policyDoc, /Do not configure bypass actors/);
assert.match(policyDoc, /expected to fail/);

console.log("Main-branch release rule tests passed: PR-only updates, strict validate status, no force pushes/deletion, active enforcement and zero bypass actors.");
