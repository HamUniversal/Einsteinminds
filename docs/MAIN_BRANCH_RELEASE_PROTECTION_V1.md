# Production main-branch release protection

**Date:** 18 December 2026  
**Scope:** GitHub branch rules for the Hostinger auto-deployed production branch only.

## Why this is a hard release gate

Hostinger production is connected to `HamUniversal/Einsteinminds:main` with automatic deployment enabled. A push or merge to `main` triggers a production build. GitHub Actions passing is not a Hostinger deployment gate by itself.

The 18 December 2026 read-only audit confirmed:

- `GET /repos/HamUniversal/Einsteinminds/branches/main` returns `protected: false`.
- Required status-check enforcement is off.
- The repository rulesets list is empty.
- The current workflow's required check context is `validate`.

Therefore production `main` has no active PR/check gate at this snapshot.

## Required ruleset

An owner with repository administration permission must create an active branch ruleset:

- Target: branch.
- Include: `refs/heads/main` (and no broader branches unless separately approved).
- Pull requests required for all updates.
- Required status check: `validate`.
- Require the PR branch to be up to date with the target before merging.
- Block force pushes.
- Block branch deletion.
- Do not configure bypass actors; this enforces the rule for administrators as well. The read-only Actions token may not expose the bypass list, so the owner must confirm the list is empty in Settings.
- No minimum approval count is imposed by the automated gate because the repository may have only one maintainer. Add an independent approval requirement when a second maintainer is available.

Recommended UI path: GitHub repository → **Settings → Rules → Rulesets → New branch ruleset**.

## Automated CI verification

`scripts/main-branch-release-rules.mjs` evaluates the effective branch rules returned by GitHub for `main`. The end-of-workflow step `check-main-branch-release-rules.mjs` requires:

1. An active pull-request rule.
2. The strict `validate` status check.
3. Force-push blocking.
4. Branch-deletion blocking.
5. Active enforcement for every applicable ruleset.
6. No visible bypass actors; if GitHub hides the field from the read-only Actions token, the CI check reports that owner-only review as unverified rather than guessing.

The workflow first runs its full application, Deno, PostgreSQL/RLS/ACL and isolated Supabase validations; this release-protection check runs at the end to avoid spending resources on repeat setup before functional tests finish.

Until the owner creates the ruleset, the new CI step is expected to fail with `MAIN_BRANCH_RELEASE_PROTECTION_FAILED`. That is intentional: a failed gate is safer than silently treating an unprotected auto-deployed production branch as release-ready.

## Operational boundary

The current GitHub connection can read repository contents and workflow status but does not have repository administration permission to create the ruleset or inspect the bypass list. No ruleset, branch setting or production hosting configuration has been changed by this PR.

After the owner enables the ruleset, rerun PR validation and confirm that the exact effective rules are returned by the GitHub API. The branch protection gate must pass before considering production deployment readiness complete.
