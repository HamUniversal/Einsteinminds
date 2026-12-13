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
