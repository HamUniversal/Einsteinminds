import { inspectMainBranchReleaseRules } from "./main-branch-release-rules.mjs";

const repository = process.env.GITHUB_REPOSITORY || "HamUniversal/Einsteinminds";
const branchName = "main";
const apiRoot = "https://api.github.com/repos/" + repository;
const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2026-03-10",
};
if (process.env.GITHUB_TOKEN) {
  headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
}

async function readJson(url, label) {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(
      label + " returned HTTP " + response.status + ": " + detail.slice(0, 500)
    );
  }
  return response.json();
}

const [effectiveRules, repositoryRulesets] = await Promise.all([
  readJson(apiRoot + "/rules/branches/" + encodeURIComponent(branchName), "Effective main-branch rules"),
  readJson(apiRoot + "/rulesets?includes_parents=true&targets=branch&per_page=100", "Repository and inherited branch rulesets"),
]);

const result = inspectMainBranchReleaseRules(effectiveRules, repositoryRulesets);
if (!result.ok) {
  console.error("MAIN_BRANCH_RELEASE_PROTECTION_FAILED");
  console.error("Hostinger auto-deploys from main. Do not merge or push production code until the owner enables a branch ruleset.");
  console.error("Required active rules for main:");
  console.error("- pull requests required");
  console.error("- strict required status check: validate");
  console.error("- force pushes blocked");
  console.error("- branch deletion blocked");
  console.error("- every applicable ruleset active, with no bypass actors");
  console.error("Missing: " + result.missing.join(", "));
  process.exit(1);
}

console.log("Main branch structural release protection passed.");
console.log("Required check: validate; PRs required; force pushes and deletion blocked; active rulesets enabled.");
if (result.bypassActorsVerified) {
  console.log("Ruleset bypass actors verified empty.");
} else {
  console.warn("BYPASS_ACTORS_UNVERIFIED: GitHub hides bypass_actors from this read-only token. An owner must confirm the ruleset has no bypass actors in Repository Settings before release.");
}
console.log("Applicable active ruleset IDs: " + result.activeRulesetIds.join(", "));
