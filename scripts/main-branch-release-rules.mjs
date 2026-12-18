export const REQUIRED_MAIN_BRANCH_CHECK = "validate";

export function inspectMainBranchReleaseRules(rules, rulesets) {
  const missing = [];
  if (!Array.isArray(rules)) {
    return { ok: false, missing: ["effective_branch_rules_unavailable"], applicableRulesetIds: [] };
  }
  if (!Array.isArray(rulesets)) {
    return { ok: false, missing: ["repository_rulesets_unavailable"], applicableRulesetIds: [] };
  }

  const pullRequestRule = rules.find((rule) => rule?.type === "pull_request");
  if (!pullRequestRule) missing.push("pull_request_required");

  const statusRules = rules.filter((rule) => rule?.type === "required_status_checks");
  const requiredCheck = statusRules.some((rule) => {
    const parameters = rule?.parameters ?? {};
    const checks = Array.isArray(parameters.required_status_checks)
      ? parameters.required_status_checks
      : [];
    return parameters.strict_required_status_checks_policy === true &&
      checks.some((check) => check?.context === REQUIRED_MAIN_BRANCH_CHECK);
  });
  if (!requiredCheck) missing.push("strict_required_status_check_validate");

  if (!rules.some((rule) => rule?.type === "non_fast_forward")) {
    missing.push("force_pushes_blocked");
  }
  if (!rules.some((rule) => rule?.type === "deletion")) {
    missing.push("branch_deletion_blocked");
  }

  const applicableRulesetIds = [...new Set(
    rules
      .map((rule) => rule?.ruleset_id)
      .filter((id) => Number.isInteger(id) && id > 0)
  )];

  if (applicableRulesetIds.length === 0) {
    missing.push("active_ruleset_required");
  }

  const activeRulesets = rulesets.filter((ruleset) =>
    applicableRulesetIds.includes(ruleset?.id) &&
    ruleset?.enforcement === "active"
  );

  if (activeRulesets.length !== applicableRulesetIds.length) {
    missing.push("all_effective_rulesets_must_be_active");
  }

  let bypassActorsVerified = true;
  for (const ruleset of activeRulesets) {
    // GitHub intentionally omits bypass_actors from read-only API responses.
    // Treat a visible non-empty list as a hard failure; treat a hidden list
    // as an owner-only verification item rather than inventing a value.
    if (!Array.isArray(ruleset.bypass_actors)) {
      bypassActorsVerified = false;
    } else if (ruleset.bypass_actors.length > 0) {
      missing.push("ruleset_bypass_actors_must_be_empty:" + ruleset.id);
    }
  }

  return {
    ok: missing.length === 0,
    missing,
    applicableRulesetIds,
    activeRulesetIds: activeRulesets.map((ruleset) => ruleset.id),
    bypassActorsVerified,
  };
}
