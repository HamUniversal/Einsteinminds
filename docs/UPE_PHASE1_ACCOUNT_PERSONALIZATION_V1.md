# Universal Personalization Engine — Phase 1

**Status:** Proposed implementation in a review branch; not yet deployed.

## Scope

Adds explicit user-controlled defaults to the existing authenticated Einstein Minds account workspace:
- Tutor response approach: adaptive, direct answer, guided practice or complete worked solution.
- Explanation detail: concise, balanced or detailed.
- Example preference: mixed, practical or conceptual.

Preferences are versioned, normalized through a strict allow-list and applied by a deterministic policy helper. They are not AI-generated labels or assessments.

## Precedence

1. Safety, privacy, permissions and factual integrity.
2. The user's explicit instruction in the current request.
3. The active task and relevant demonstrated context.
4. The user's saved defaults.
5. A conservative adaptive default.

An explicit current-turn request overrides a saved preference. Tutor response approach affects Tutor mode only; it does not convert general Ask requests into quizzes or lessons.

## Data boundary

- Preferences use the user's existing authenticated workspace; no new database table or migration is introduced.
- Per-device display settings remain separate from account-level preferences.
- Parent-managed supervised sessions do not send these account personalization preferences and retain the existing restricted workspace-sync behavior.
- No child profile, learner evidence, ability score, inferred learning style, emotion, diagnosis or sensitive identity is collected or created by this phase.
- Existing Ask transcripts and Tutor state are not changed by the preference policy.
- The existing R42 learning-record feature remains disabled.

## Release gates

Run UPE helper tests, Tutor interaction tests, existing release validation and GitHub Actions. Review authenticated UI behavior, account switching, saved preference persistence, explicit request overrides and supervised-session exclusion before merging or deploying.


## User-controlled AI personalization pause

The Settings > Personalization panel includes an On/Off control for AI-response personalization.
- It defaults to On for existing and new accounts, preserving current behavior.
- When Off, the client omits saved Tutor preferences and selected Portfolio goal context from AI request payloads; the server also normalizes an explicit disabled flag to neutral defaults and rejects goal context.
- Instructions in the current message still take priority, including explicit requests for a response or teaching approach.
- Recommendation cards remain independently available. Pausing AI-response personalization does not delete goals, alter learning pathways, change Tutor evidence, or activate R42 learner-record capture.
- The pause uses the existing account workspace preference object; no database migration or new data store is added.
