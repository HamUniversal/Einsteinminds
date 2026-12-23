# Universal Personalization Engine — Phase 2

**Status:** Implemented on the UPE review branch; not yet deployed.

## Goal and evidence recommendation policy

Phase 2 reuses existing Portfolio goals, Tutor learning pathways, Tutor review dates and Assessment progress. It adds an optional, user-selected learning area to each Portfolio goal.

The deterministic recommendation priority is:
1. A Tutor topic whose review date has arrived.
2. The current available module in the learner's active Tutor pathway.
3. The first active, user-created Portfolio goal.
4. A prompt to create a Portfolio goal if none exists.

The selected learning area enables matching resource, game and assessment suggestions. A domain is never guessed when the user has not selected one. Resource recommendations are filtered to that domain and ranked by overlap with the goal text. Game recommendations require a match to the selected area or goal wording.

## Cross-platform surfaces

- Home and Ask: one next-step card with a direct action to review, continue a pathway or open the goal in Tutor.
- Explore / domain page: selected-area resources when catalogue records are already available.
- Games: matching practice games from the existing catalogue.
- Assessment: the corresponding subject bank, respecting existing plan access.
- Portfolio: goals gain an optional learning-area field; the same recommendation is visible alongside them.

## Tutor context and privacy

- Only the active goal text (maximum 180 characters) and supported selected area are passed to ordinary signed-in Tutor requests.
- Goal context is not sent for parent-managed supervised sessions or general Ask requests.
- Goal context is treated as untrusted background information, not an instruction. The current learner request always takes priority.
- No new personal data store, database table, migration, learner evidence capture or ability inference is introduced.
- Existing R42 learner-record capture remains disabled.

## Validation

The helper has deterministic tests for review/pathway/goal priority, ignored archived/completed goals, explicit area selection, domain-bound resource/game matching and input bounds. The full release workflow and 14-language UI validation are required before merge.


## Phase 3 — explainability and learner-controlled feedback

- Recommendation cards now expose a localized “Why this?” explanation.
- Learners can hide a recommendation as “Not relevant”.
- Dismissals are held only in browser memory for the current session and scoped to the currently signed-in account; they are not written to the account workspace, sent to the Tutor, or stored in a new data table.
- Dismissing a due review, available pathway module, or active Portfolio goal advances to the next eligible item without changing the saved goals, Tutor evidence or learning pathway.
- Resource, game and Assessment suggestions can be hidden independently for the current session.
- Tutor goal context continues to use the user's selected active goal, independent of temporary recommendation feedback.
- Current-turn requests still take precedence. Recommendation dismissal does not create a learner trait, ability label or persistent preference.

## Phase 3 validation

Automated tests cover the next eligible due review, pathway module and goal after session dismissal. Master UI validation checks all 33 UPE labels across 14 locales, cache-busted loading, and the non-persistent feedback boundary. Automated validation does not replace authenticated browser acceptance on staging.
