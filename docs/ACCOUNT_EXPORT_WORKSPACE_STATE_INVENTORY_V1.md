# Account Export — SPA Workspace State Inventory v1

**Status:** observed source inventory only; not an approved export schema and not exhaustive.  
**Observed:** 14 December 2026.  
**Source:** `einsteinminds-app.js` on the account-export preview branch.

## Why this inventory exists

The server-side relational source map has explicit column projections. The SPA workspace is separate JSON, copied from browser state and nested maps/arrays. A recursive sensitive-key denylist is not a substitute for validating every nested field and record type. This inventory records what the current SPA source exposes so a versioned schema can be implemented without guessing or silently discarding learner content.

## Current persistence and handoff paths

### Shared browser store

- Key: `einsteinminds.pure.v1`.
- During boot, the SPA loads prior values, copies a limited preference set into a fresh `DEFAULT_STATE`, then writes that fresh state back.
- The retained boot set includes language, theme, text size, sidebar/text migration flags, sound/notification preferences, and `guestSaved`.
- `guestSaved` remains an array of records; only its array length is bounded in the current device-handoff preference projection. Its nested record fields are not version-validated.

### Parent-managed device workspace

- Key pattern: `einsteinminds.parent-local.<userId>`, with the user ID taken from the authenticated session in the handoff.
- `emStoreParentLocalState()` serializes a clone of the full app state. It empties `accounts`, removes user email/userId/admin flags, clears the provider key, and normalizes the local user plan/billing values.
- The preview handoff refreshes and reads that exact key after checking the session/user/account-type match.
- The resulting workspace is still a nested JSON object; it has no versioned nested-field validator today.

### Cloud workspace

- `emWorkspacePayload()` starts from a deep clone of the live app state.
- It clears legacy `chat`, normalizes Tutor to inactive, empties `accounts`, clears the provider key, and removes user email/userId/admin flags.
- For parent-managed learners, cloud sync instead returns a reduced preferences/onboarding/domain/last-domain object.
- The current-device export helper is a separate path: standard accounts clone the live in-memory state after synchronizing the active Ask thread; it does not use the cloud-sync projection. Parent-managed accounts use the exact parent-local key.

## Fixed top-level defaults observed in DEFAULT_STATE

The current source declares 44 top-level keys:

```text
sbMin, uiDefaultsVersion, lang, theme, tsize, tsMig, onboarded,
route, routeParam, user, guestSaved, prompts, chat, askThreads,
activeAskThreadId, tutor, domains, focus, assess, billing,
discoverGroup, pfTab, settingsTab, queue, audit, preview, lastDomain,
sound, notificationsEnabled, notificationSound, notifications,
accounts, arcade, wellbeing, session, bonus, mastery, referral,
connections, chats, space, spell, provider, bookings
```

A static scan of direct `state.<property>` references also found runtime properties `chatAuto` and `cloudSavedAt` that are not declared in these defaults. The word `Legacy` appears in a comment and is not counted as a state property.

This is a source-observed baseline, not proof that these are the only keys present in persisted rows or future app revisions.

## Nested and open-ended structures identified

The following structures require their own schemas or record definitions:

| Area | Observed nested shape / use |
|---|---|
| `prompts` | `day`, `used` |
| `tutor` | Defaults include active/topic/turn/timestamp/subject/level/goal/concept/understanding/check/misconception/next-step/evidence; runtime also references assessedConcept, diagnostic, diagnosticRequest, independentCheck, learningPath, masteryLedger, pathRequest, repairRequest and repairTarget |
| `user` | Runtime references accountType, ageBand, avatar, avatarData, billing, cvs, email, goals, history, isAdmin, journal, name, plan, role, saved, supervisedLearner and userId |
| `focus` | `day` plus a `sessions` map |
| `assess` | `done` map |
| `session` | `remember` |
| `preview` | `used`, `ended` |
| `mastery` | `mb`, `mm`, `ws`, `awardedAt`, `amount` |
| `referral` | `code`, `ledger` array, and runtime `pending` state |
| `space` | `autoTr` plus dynamic `groups` map |
| `spell` | `auto`, `dict` map, `ignored` map |
| `wellbeing` | `breathSessions`, `moods`, `sleepHabits`, `winddowns` |
| `askThreads`, `chat` | Arrays of conversation/thread records; complete nested record schemas are not established by the defaults |
| `guestSaved`, `domains`, `queue`, `audit`, `notifications`, `bookings` | Arrays whose complete item-level schemas need writer/reader inventory |
| `accounts`, `arcade`, `connections`, `chats` | Open-ended objects/maps; key and value schemas need separate review |

The app also reads and writes other nested properties through local variables and helper functions, so the table is a minimum observed structure list rather than an exhaustive AST-derived schema.

## Current security treatment and remaining gap

The browser handoff clears `accounts`, removes selected account identity/admin fields, and removes `provider.key`. The export core recursively deletes recognized credential names, prototype-related keys and known third-party/reviewer identity names. This is useful defense-in-depth but does not constrain arbitrary unknown nested properties.

The core now marks cloud workspace JSON, parent-managed device workspace JSON, and standard current-device workspace/preferences as **unverified** until a versioned nested schema validator is implemented. This status gate prevents a complete archive receipt even when the underlying database and device reads succeed.

## Required schema implementation sequence

1. Trace each top-level field to its actual writers, readers, migrations and persistence rules.
2. Define a versioned schema for each top-level section and nested array/map item, including explicit user-generated learning content.
3. Classify each field as user-owned, account-control, secret/credential, third-party identity, operational/admin-only, or not exportable.
4. Preserve recognized learner-authored content. Unknown fields must cause an unverified/incomplete result; do not silently drop them or pass them as verified.
5. Add adversarial tests for unknown nested keys, secret-shaped values, third-party identity, malformed record types, dynamic map keys, and round-trip preservation of legitimate learner content.
6. Permit a complete status only after cloud workspace, standard device state, parent-managed device state, and preference substructures all pass the server-side versioned validator.

Until those steps are complete, this document must not be treated as an allowlist, and the export preview remains incomplete, default-off, and undeployed.


## Source-reference and mutation scan supplement

A literal static scan of direct `state.<property>` references in the same SPA file found the following reference counts. These are source-occurrence counts, not runtime frequencies or proof of completeness:

| State property | Direct source references |
|---|---:|
| `user` | 144 |
| `tutor` | 94 |
| `askThreads` | 31 |
| `route` | 30 |
| `chat` | 28 |
| `wellbeing` | 25 |
| `pfTab` | 22 |
| `prompts` | 21 |
| `settingsTab` | 21 |
| `theme` | 18 |
| `activeAskThreadId` | 17 |
| `mastery` | 14 |
| `sound` | 13 |
| `domains`, `focus`, `notificationsEnabled`, `lastDomain` | 12, 12, 10, 10 |
| `arcade`, `notifications`, `provider`, `sbMin`, `spell` | 10, 10, 7, 12, 21 |
| `assess`, `discoverGroup`, `notificationSound`, `preview`, `queue` | 10, 9, 10, 12, 14 |
| `accounts`, `audit`, `billing`, `bookings`, `bonus`, `chats`, `connections`, `guestSaved`, `lang`, `notificationsEnabled`, `referral`, `session`, `space`, `tsize`, `uiDefaultsVersion`, `wellbeing` | 8, 7, 5, 3, 3, 3, 4, 7, 9, 10, 6, 4, 11, 10, 6, 25 |

The static scan also found 47 direct property names, including runtime-only `chatAuto` and `cloudSavedAt`. One match for `Legacy` was a comment token and is not a state property. Some count rows above are grouped for compactness; the earlier fixed-default list remains the authoritative extracted default-key inventory.

### Observed explicit nested mutations

The scan of literal `state.<section>.<field>` assignment/update expressions found these nested write targets. The counts are syntactic occurrences, not a guarantee that all mutation paths have been captured.

| Section | Observed nested mutation targets |
|---|---|
| `tutor` | `assessedConcept`, `completedTurns`, `currentConcept`, `diagnostic`, `diagnosticRequest`, `evidence`, `independentCheck`, `lastActivityAt`, `lastCheck`, `learningPath`, `pathRequest`, `repairRequest`, `repairTarget`, `topic` |
| `user` | `accountType`, `ageBand`, `avatar`, `avatarData`, `billing`, `cvs`, `goals`, `history`, `isAdmin`, `journal`, `plan`, `role`, `saved`, `supervisedLearner` |
| `prompts` | `day`, `used` |
| `preview` | `ended`, `used` |
| `focus` | `day`, `sessions` |
| `assess` | `done` |
| `wellbeing` | `breathSessions`, `moods`, `winddowns` |
| `space` | `autoTr`, `groups` |
| `spell` | `auto`, `dict`, `ignored` |
| `mastery` | `amount`, `awardedAt` |
| `referral` | `pending` |
| `session` | `remember` |
| `provider` | `key` |

The strongest nested-schema priority is therefore `user`, `tutor`, `askThreads`/chat records, open-ended user maps, `wellbeing`, `focus.sessions`, `assess.done`, `space.groups`, `spell.dict`, and the dynamic saved/history/ledger collections. In particular, fields named `avatarData`, `history`, `journal`, `saved`, `cvs`, and `learnerNotes` may carry user-authored or identifying content and need explicit classification rather than blanket omission.

### Interpretation limit

This scan does not constitute a complete parser-based data-flow analysis. It can miss state passed through local aliases, helper functions, object spreads, imported modules, or dynamically keyed objects. The versioned schema work must validate runtime objects at the export boundary and pair that validator with writer/reader tests. The scan is a prioritization aid only.
