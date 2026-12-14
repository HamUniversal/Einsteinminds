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

Until those steps are complete, this document must not be treated as an allowlist. The Auth-verified preview handler was deployed on 14 December 2026 as `account-export-preview` v1 to isolated `Einsteinminds-R42-Staging` (`ndbqwonnbxhrcgzhnulb`). Supabase JWT verification is enabled; the handler also requires the explicit `ACCOUNT_EXPORT_PREVIEW_ENABLED=true` runtime gate and an exact staging-project match. This staging deployment does not turn the inventory into an allowlist or make any archive complete; no production route or learner-facing export control is connected.


## Source-reference and mutation scan supplement

A literal static scan of direct `state.<property>` references in the same SPA file found the following reference counts. These are source-occurrence counts, not runtime frequencies or proof of completeness:

| State property | Direct source references |
|---|---:|
| `accounts` | 8 |
| `activeAskThreadId` | 17 |
| `arcade` | 10 |
| `askThreads` | 31 |
| `assess` | 10 |
| `audit` | 7 |
| `billing` | 5 |
| `bookings` | 3 |
| `bonus` | 3 |
| `chat` | 28 |
| `chatAuto` | 4 |
| `chats` | 3 |
| `cloudSavedAt` | 3 |
| `connections` | 4 |
| `discoverGroup` | 9 |
| `domains` | 12 |
| `focus` | 12 |
| `guestSaved` | 7 |
| `lang` | 9 |
| `lastDomain` | 10 |
| `mastery` | 14 |
| `notifications` | 10 |
| `notificationsEnabled` | 10 |
| `notificationSound` | 10 |
| `onboarded` | 1 |
| `pfTab` | 22 |
| `preview` | 12 |
| `prompts` | 21 |
| `provider` | 7 |
| `queue` | 14 |
| `referral` | 6 |
| `route` | 30 |
| `routeParam` | 1 |
| `sbMin` | 12 |
| `session` | 4 |
| `settingsTab` | 21 |
| `sound` | 13 |
| `space` | 11 |
| `spell` | 21 |
| `theme` | 18 |
| `tsize` | 10 |
| `tsMig` | 1 |
| `tutor` | 94 |
| `uiDefaultsVersion` | 6 |
| `user` | 144 |
| `wellbeing` | 25 |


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


## Additional persisted stores and concrete record shapes

A second pass through the SPA persistence and writers found these details. They are source-observed shapes, not complete runtime schemas.

### Other browser storage

| Storage key / store | Observed contents | Current export treatment |
|---|---|---|
| `einsteinminds.pure.v1` | Shared browser store; after boot, most user workspace sections are cleared while device preferences and `guestSaved` remain | The shared preference store is not an authenticated account source. The export now excludes `guestSaved` from the cloud/device workspace projection and from the separate device-preferences payload because it may have been created during an earlier guest session or under another browser user. The authenticated `user.saved` IDs remain in the account export. |
| `einsteinminds.parent-local.<userId>` | Parent-managed device snapshot; cloned full state with selected account-control fields removed | Captured as a current-device snapshot, but remains unverified |
| `einsteinminds.session.v1` | Session-only marker value | Authentication/session control; excluded |
| `sb-<project-ref>-auth-token` | Supabase Auth token key pattern removed on sign-out | Credential/session material; excluded |
| `einsteinminds.saved-resource-cache.v1` | Device-wide map keyed by resource ID. `emCacheSavedResource` adds a copy only when the learner saves a `liveDatabase` resource; fields are id, domain, name, URL, description, categories, access, level, source/evidence/editorial status, official domain and a live-database marker. It is capped at 400 entries. | **Not currently captured** by the export handoff. `user.saved` is the authenticated account's saved-ID list; the cache is not user-scoped, is not deleted on unsave, and may contain entries selected under another account on the same browser. It is a public/shared catalogue snapshot, not user-authored content. A future portability projection must intersect cache keys with the verified account's current `user.saved` IDs and validate the resource fields; never export the whole cache. |

The current preview captures the signed-in in-memory state for a standard account, or the exact parent-local key for a parent-managed learner. It does not enumerate every browser storage key. The session marker and Supabase token are not user-export content. The saved-resource cache is a separate device-wide catalogue cache and is not included. Because it may retain entries after a resource is unsaved or after accounts switch on the same browser, exporting the whole cache would be an overcollection risk. A future implementation can consider a strictly allowlisted subset joined to the verified account's current saved-ID list; until then, only the IDs in `user.saved` are included via the workspace snapshot.

### Concrete record shapes observed in writers

| State path | Fields / shape seen in code | Privacy and validation notes |
|---|---|---|
| `askThreads[]` | `id`, `title`, `messages[]`, `tutor`, `createdAt`, `updatedAt` | Primary Tutor/Ask transcript store. Workspace schema v1 validates the learner/assistant message variants, bounded source metadata and Tutor snapshot envelope, including diagnostics, misconceptions, learning paths, mastery entries and question history. Synthetic tests cover both message roles, valid/malformed source URLs, invalid nested fields and future unknown keys. |
| `user.saved[]` | Saved resource IDs | Owned selection list; the bounded ID list is schema-validated. Cached catalogue details live in the separate device-wide cache above and are not exported wholesale. |
| `user.history[]` | `id`, `name`, `url`, `at` | Owner browsing history; schema v1 validates the record shape, safe HTTP(S) URLs, string bounds and timestamp. |
| `user.goals[]`, `user.journal[]`, `user.cvs[]` | Arrays initialized on user creation and retained in user workspace | User-authored personal content. Schema v1 validates traced goal records, legacy journal entries, text CVs and structured CV sections, with unknown fields reported rather than discarded. |
| `focus.sessions` | Date-keyed map of session counts; `focus.day` stores the active day | Schema v1 validates date keys, non-negative integer counts and the active-day selector. |
| `assess.done` | Dynamic map keyed by assessment bank; records include level scores such as `F/A/X` | Schema v1 validates the observed assessment-bank key pattern and bounded score values; malformed scores and future unknown keys fail closed. |
| `arcade[game]` | `best[10]` and `stars[10]` numeric arrays | Schema v1 validates the fixed game-key set, fixed array lengths and score ranges. |
| `wellbeing.moods[]` | `at`, `s`, `note`; note capped at 400 characters by the writer; history is capped at 60 | Personal wellbeing notes; schema v1 validates owner-workspace record shape, timestamp, mood value and note bounds without rewriting learner text. |
| `wellbeing.sleepHabits[]` | Numeric indices into a fixed sleep-habit list | Integer range validation required |
| `wellbeing.breathSessions`, `wellbeing.winddowns` | Numeric counters | Non-negative integer validation required |
| `connections[name]` | Dynamic person-name key; value has `status` and `at` | Mixed-scope relationship identity; excluded from preview |
| `chats[key][]` | Message thread map, including DM keys such as `dm:<person>` | Can contain other people's messages and identity; excluded from preview |
| `bookings[]` | Observed writer includes booking ID, person, service, date, time, timezone, note and creation time; cancellation state may be added later | Contains service-provider identity and private appointment notes; excluded from preview |
| `queue[]` | `id`, `fileName`, `contributor`, `email`, `at`, `status`, `priority`, `rows[]`, `note`, `linkHealth` | Explicit contributor identity and submitted rows; excluded from preview |
| `audit[]` | `at`, `text`, `kind`, `by` | Actor name and operational text; excluded from preview |
| `referral.ledger[]`, `referral.pending` | Dynamic referral ledger and pending state | May identify referred people; excluded from preview pending a reviewed owner/third-party projection |
| `space.groups` | Dynamic group map | Potential group/member/message data; excluded from preview; non-personal `space.autoTr` preference is retained |

### Mixed-scope sections excluded by the core

The export core now applies a dedicated workspace projection after the generic known-secret/identity sanitizer. It omits these known mixed-scope or operational sections from both cloud and current-device workspace snapshots:

- `accounts`, `audit`, `bookings`, legacy `chat`, multi-party `chats`, `connections`, cross-session `guestSaved`, `notifications`, and `queue`.
- `referral.ledger` and `referral.pending`.
- `space.groups`.
- Duplicated/control-only nested user fields `user.email`, `user.userId`, and `user.isAdmin`.

The sanitized payload records the sorted omission list at `workspace.excludedMixedScopeSections`. The account owner's primary `askThreads`, basic profile fields, `user.saved` references, authored learning records, and non-personal `space.autoTr` / `referral.code` values are not removed by this mixed-scope filter. Workspace schema v1 now validates many writer-traced structures, including Ask messages and Tutor snapshots, profiles, goals, learning links, CVs, notes, journal, focus, wellbeing, arcade and assessment records. Unknown or malformed fields remain visible in bounded diagnostics and fail validation; validation does not rewrite or discard the source. This is shape validation only—it does not prove device provenance, unsaved-state completeness or full source coverage, and it does not make an archive complete.

### Server-managed learning evidence is a separate source

The SPA also obtains R42 learning-record consent, summary and review-queue results through the `learning-record-consent` and `learning-record` Edge Functions. Consent, summary and review data are held in module-level runtime variables; they are not part of the shared `einsteinminds.pure.v1` browser store or the current `DEFAULT_STATE` object. Their account-export classification must be derived from the actual server-side production schema/source inventory, not inferred from this SPA state inventory.

## Validation added for this increment

The synthetic contract test now creates other-person contributor/audit/chat/connection/booking/group/referral records in a workspace fixture and verifies they are omitted from the preview payload. It separately verifies that the learner's Ask thread, safe preference, referral code and profile display name remain. Unknown future learner fields are still preserved but the corresponding workspace source remains `unverified`, so a complete manifest is impossible until the nested schema validator is implemented.

## R42 server-managed learning-evidence and consent source boundary

The production source inventory distinguishes these R42 tables from the account-owned tables that are already active in production. The observed production catalog did not contain the R42 learning-evidence, assessment, or consent tables, and the production frontend retains `EM_R42_LEARNING_RECORDS_ENABLED = false`. The `supabase/r42/learning_evidence_events.sql` file is explicitly a preview-only schema proposal; it is not an applied production migration. The export core therefore marks `learning_evidence_and_consent` as `staging_only` / `not_applicable` for the current production archive and now gives a source-specific disclosure explaining why.

### R42 source structures observed in source

| Source object | Important fields / purpose | Current export/read coverage in R42 source |
|---|---|---|
| `public.learning_evidence_events` | Owner `user_id`, thread/path, subject and concept, event type/outcome, independence/support classification, opaque assessment/context/attempt keys, timestamps, provenance, schema version and short optional evidence note. It intentionally does not store the raw question or learner answer text. | The `learning-record` Edge Function source has an authenticated `export` action. It derives `user.id` from the verified bearer token, filters `user_id`, fixes a `created_at` snapshot, orders by `created_at,id`, and paginates 250 rows. This is a feature-specific source action in the proposal, not a currently deployed production export. |
| `public.learning_record_consent_events` | Append-only self-grant/withdrawal ledger with owner and actor IDs, sequence, purpose, consent policy version, notice SHA-256, eligibility policy/reference, idempotency key and timestamp. | The `learning-record-consent` source provides `status`, `grant` and `withdraw`. `status` returns the latest event; the source does not expose full consent-history pagination for account export. |
| `public.learning_assessment_sessions` | Current per-user/per-thread assessment lifecycle state, opaque assessment and question fingerprints, consent-event reference, concept/path, support-seen flag, status and request lock/timestamps. Raw question and answer text are not stored in this lifecycle table. | Server-only lifecycle data. It is not included in the `learning-record` `export` action, which queries `learning_evidence_events` only. It needs a separately reviewed owner-scoped export projection if it is retained at production rollout. |
| `public.learning_record_eligibility_events` | Defined in the separate staging-only PR #42 migration `20261204180000_r42_trusted_eligibility_review.sql`, then extended by a later staging migration. Fields: `id`, `event_sequence`, `user_id`, `event_type`, `requested_account_type`, `eligibility_policy_version`, `eligibility_reference_id`, `verification_method`, `jurisdiction_policy_reference`, `verification_reference_sha256`, `reviewer_user_id`, `idempotency_key`, `schema_version`, `created_at`. The table records request/decision events and an opaque verification-reference hash; it does not store a date of birth or identity document. | Owner key is `user_id`; the ledger is RLS-enabled and service-role-only, with append-only grants. The separate eligibility Edge Function reads the latest event; it does not provide a full owner-history export. No production table or enabled production feature was observed. |

The inspected `supabase/r42/learning_evidence_events.sql` proposal itself creates three tables: `learning_evidence_events`, `learning_record_consent_events`, and `learning_assessment_sessions`. The eligibility-events table is defined by the separate staging-only migration `20261204180000_r42_trusted_eligibility_review.sql` in PR #42 and was later extended to distinguish provider-originated decisions from reviewer-originated decisions.

### Requirements before R42 can enter a production account archive

1. Reconfirm whether the R42 schema has been approved, applied to production, and whether evidence collection is enabled. Do not treat a staging catalog as proof of production collection.
2. Add an exact source map for the authenticated user's evidence events, full consent ledger history, and retained assessment lifecycle records. Keep service-only tables server-side and owner-filter every read.
3. Add owner-scoped export coverage for the full eligibility-event history, including reviewer/provider provenance and the opaque verification-reference hash, with a reviewed policy for whether each field is portable.
4. Preserve the evidence event provenance and consent sequence, and explicitly disclose the notice/policy hashes and eligibility reference as sensitive governance metadata.
5. Test pagination, one-snapshot consistency, withdrawal/grant history, concurrent writes, and cross-owner isolation using synthetic accounts.
6. Never claim the `learning-record` evidence-only export action is a full R42 account export. It omits consent history, assessment sessions, eligibility history, and all other account sources.

For the current production archive, the R42 category remains not applicable because the production feature is off and its tables are absent from the observed production catalog. If a later production rollout changes either fact, the coverage matrix and export source map must be revised before the archive can be called complete.
The eligibility-event schema was located in the separate R42 staging preview PR #42. Its migration creates an append-only owner-scoped audit with `event_sequence`, a subject `user_id`, requested account path, event type and policy version, optional verified eligibility reference/method/jurisdiction-policy reference, a SHA-256 hash of the opaque provider reference, optional reviewer Auth ID, unique idempotency key and timestamp. The ledger is service-role-only; browser roles receive no table grants. The eligibility Edge Function returns current status from the latest event but does not offer full history pagination for an account archive. This closes the schema-discovery gap, not the export-coverage gap.

### Staging-only age-assurance records

The separate R42 k-ID migrations define three additional sensitive structures:

| Source object | Owner/linkage and fields | Export treatment |
|---|---|---|
| `public.kid_age_assurance_sessions` | Direct owner `user_id`; widget/session UUIDs and widget URL; jurisdiction and policy reference; coarse `age_status`; assurance-challenge and guardian-flow statuses; provider event status and timestamps; verification UUID. | Staging-only and server-managed. The widget URL is a potentially sensitive provider continuation URL and must not be copied verbatim without a separate review. Any later portability projection should minimize jurisdiction, age category and guardian/verification state to the approved purpose. |
| `public.kid_age_assurance_events` | Direct owner `user_id`; provider event UUID/type/status; optional widget/session UUIDs; receive timestamp. The table does not store raw webhook payloads. | Staging-only, append-only server audit. Include only the account's own events after a sensitive-category review; do not disclose provider webhook secrets or raw provider data. |
| `public.kid_age_assurance_revocations` | No direct `user_id`; keyed by opaque `verification_id`, with a constrained reason and receive timestamp. Owner is resolvable only through the corresponding owned session's `verification_id`. | Staging-only. Do not export by scanning the global table. Resolve revocations only through a verified owner-scoped session relationship, and include only the minimal revocation status/reason approved for portability. |

The session table is mutable workflow state; event and revocation tables are server-only audit structures. All three were absent from the observed production application catalog. The account-export core therefore marks `age_assurance_records` `staging_only` / `not_applicable` and now emits a specific disclosure that it is a separately governed sensitive category. k-ID integration must not be mistaken for current production account data.

The current production export still treats the combined learning-evidence/assessment/consent/eligibility category and age-assurance category as staging-only/not applicable because the production catalog did not contain these tables and the production R42 feature flag is false. If a future production rollout changes that status, the full owner-scoped histories and session-linked revocations must be added to the account export before any complete receipt is possible.
 
## Partial versioned workspace schema v1 — 14 December 2026

The branch now contains `supabase/functions/_shared/account-export-workspace-schema-v1.mjs`, a non-mutating partial validator based on SPA writer shapes that have been traced. It currently validates the known preference subset, prompt/preview/session state, focus-date session counters, wellbeing mood/sleep/breath records, the three fixed arcade game score arrays, mastery/bonus counters, the non-personal space translation preference, and the user's saved-resource ID and resource-history records.

For each cloud and current-device/parent-device snapshot, the core adds a `workspace.schemaValidation` report with schema version, validated paths, explicitly unverified paths, unknown and malformed paths, and bounded path diagnostics. It does not modify the source object, remove unrecognized learner content, or treat the partial report as complete. The archive still remains `incomplete` and every workspace source remains `unverified`.

Still unverified include Tutor/Ask threads and message variants, dynamic assessment-bank results, authored goals/journals/CVs, learning plans and imported profile documents, avatars, spelling dictionaries, and remaining dynamic maps. The full schema must trace those writers/readers, define their nested records, cover future-field handling, and pass round-trip/adversarial tests before any completeness decision can be reconsidered. The synthetic tests prove that the currently validated sections are recognized, malformed data and future fields are reported, diagnostic path names are bounded, and all source content remains unchanged.


## Portfolio notes and local lock verifier exclusion — 14 December 2026

A further SPA writer trace confirmed that rich Portfolio notes are stored under `user.notes` as `{ folders: [], notes: [] }`. New note records contain `id`, `folder`, `title`, `html`, `tags[]`, `pinned`, `locked`, `created`, and `updated`. The existing plain-text `user.journal[]` entries are migrated into this notes store; the legacy journal array may also remain in the workspace. Note bodies are rich HTML and are still unverified by the partial nested schema validator.

The note-lock feature stores a password-derived `locked.salt` and `locked.hash` verifier pair in each note. Those values are not account content to disclose in a portable preview. The export projection now removes a non-null `locked` value from each `user.notes.notes[]` record in both cloud and current-device/parent-local snapshots, while preserving the note ID, title, HTML body, tags and other note fields. The sorted omission path `user.notes[].locked` is reported separately in `workspace.excludedSensitivePaths`; it is not conflated with mixed-scope third-party sections.

Synthetic cloud and parent-managed device fixtures verify that both salt/hash sentinels are absent from the output while their note content remains intact. The note record itself remains unverified pending a complete rich-HTML, folder-reference, trash/deletion and nested-note round-trip schema. This omission is a deliberate security boundary; the preview does not claim the note's local unlock verifier is portable.


## Additional writer-traced portfolio schemas — 14 December 2026

The partial v1 workspace validator now recognizes the following additional SPA writer contracts without changing or filtering the underlying workspace:

| Path | Writer-observed record contract | Validation boundary |
|---|---|---|
| `user.goals[]` | `id`, `text`, `done`, `at`, optional `preset`, `status` (`active`, `progress`, `completed`), `priority` (`high`, `med`, `low`), `target` date, `notes`, `archived`, and a legacy/optional numeric `progress`. | Validates known properties and types, including date format and percentage bounds. Unknown nested fields are reported and keep the path unverified. |
| `user.learning[]` | `id`, `kind` (`db`, `game`, `web`), nullable `refId`, `name`, `url`, `note`, `icon`, `progress`, `status` (`notStarted`, `inProgress`, `completed`), `sessions`, nullable `lastPractised`, `note2`, and the runtime `_celebrated` flag. | Validates record variants from database/game and user-added web resources, URL protocols, progress bounds, counters and timestamps. |
| `user.assessItems[]` | `id`, nullable `refId`, `name`, `url`, `icon`, `attempts`, nullable percentage `best`, nullable `lastPractised`, and `progress`. | Covers the user's assessment-library shortcuts only. It does not cover the separate dynamic `state.assess.done` answer/progress map. |
| `user.cvs[]` | Text CV documents: `id`, `title`, `text`, `at`, and `role`. | Validates the saved text-document shape and bounded strings; content is preserved as user-authored text. |
| `user.cv` | Structured CV: `profile` fields `name/headline/location/email/site/about`; fixed `sections` for experience, education, skills, projects, licenses, languages, volunteering, publications and honors; optional ordered section list; and update timestamp. CV entries contain `id/title/org/loc/start/end/desc/bullets/links`. | Validates known section names and entry variants, optional `__present` end marker, bullet/link arrays and timestamp. Unknown imported/custom CV fields are preserved but reported; they are not silently discarded. |

The validator's unknown-path counter now includes nested unknown fields as well as unknown top-level workspace keys. Only the first 50 path names are emitted, while the count reflects all detected unknown paths. The source object is not mutated.

The top-level `user` object remains explicitly unverified because it contains additional profile, avatar and legacy fields outside the section-level validators. Goals, learning-resource links, assessment-library shortcuts, text CVs, structured CVs, saved IDs and resource history have writer-traced validators. The notes validator checks folder references, note metadata, tag arrays, timestamps and HTML size/type; it retains note content but leaves `user.notes.content` unverified until a maintained HTML allowlist sanitizer is added. Legacy `user.journal[]` records with the reader-observed `{ at, text }` shape are validated. Password-derived note lock salt/hash values are removed by the core projection and recorded in `workspace.excludedSensitivePaths`.


## Ask/Tutor conversation message schema — partial validation — 14 December 2026

The SPA thread envelope is `{ id, title, messages[], tutor, createdAt, updatedAt }`. Legacy `state.chat[]` is migrated into `askThreads[]`; the live active chat mirrors one thread. The cloud workspace copy clears the duplicate top-level `chat` property, and the export preview also excludes that duplicate/legacy section, so the thread transcript is the canonical conversation source.

The validator now checks the two message variants written by Ask and normalized by import:

| Message variant | Fields | Validation limits |
|---|---|---|
| Learner | `role: "user"`, `text` | Required non-empty text, max 12,000 characters. |
| Assistant | `role: "assistant"`, `lead`, optional `steps[]`, `why`, `sources[]` | Lead max 30,000; up to 30 step strings of 1,200 characters; `why` max 1,200; up to 12 source records with optional `id`/`name`/`url`. URLs must be HTTP(S) and contain no credentials. |

The thread validator checks the ID/title/timestamp envelope, bounded thread/message counts, both learner/assistant message variants, source records, and reports unknown thread/message/source keys without dropping them. It validates `askThreads`, `askThreads.messages`, and the nested `askThreads.tutor` snapshots independently. External transcript import is normalized through `askSafeImportMessages` / `askMessagesFromExternalExport`, which map imports onto the same two message variants and bound individual fields; the export preview preserves stored thread records and does not re-import or rewrite them.

The dedicated Tutor snapshot validator checks diagnostic items, misconception/repair records, mastery ledger and question history, learning-path modules/prerequisite ordering, understanding/check state, enums, timestamps and bounded text/counters. It is shared by top-level Tutor state and each thread snapshot. Synthetic fixtures exercise these records and verify that an unknown future nested Tutor field remains preserved but causes the affected snapshot to be reported unverified.

The `state.assess.done` validator accepts the 24 fixed assessment-bank IDs and bounded score values for `F/A/X/best`, plus an optional timestamp. Unknown bank IDs, unknown record keys, non-integer or out-of-range percentages cause the assessment section to fail validation rather than being silently accepted.

 
## Journal-note and local-lock boundary — 14 December 2026

The notes workspace uses `user.notes = { folders[], notes[] }`. Folder records contain `id/name`. Note records contain `id`, folder reference, title, rich HTML body, string tags, pinned state, optional local lock metadata, creation/update timestamps and optional `deletedAt`. The validator checks the envelope, unique folder IDs, folder references, record field names/types, tag bounds and timestamp types, with bounds on folder/note counts and note HTML size.

The core projection strips a non-null `notes[].locked` salt/hash verifier before schema validation, retains the note title/body/tags and adds `user.notes[].locked` to `workspace.excludedSensitivePaths`. Synthetic cloud and parent-local fixtures contain distinct sentinels and verify neither salt nor hash enters the archive payload.

Rich HTML note bodies remain explicitly unverified as portable/renderable content: the validator treats them as bounded inert strings and does not claim to sanitize HTML. Before any import or display path uses archived HTML, a maintained HTML allowlist sanitizer and adversarial XSS tests are required. Therefore `user.notes.structure` can be validated while `user.notes.content` remains unverified.

Legacy `user.journal[]` is read by the current migration path as `{ at, text }`. The schema validates that bounded legacy shape, preserves the entry text, and rejects unknown fields or invalid timestamps. This does not upgrade the entire top-level `user` object to complete.

The shared `guestSaved` list is device-wide and `savedIds()` uses it only when no authenticated user exists; signed-in users use `user.saved`. Because the current device handoff also includes `guestSaved` in its preferences object, the core filters it from both workspace state and the standalone device-preferences payload. The omission is recorded in `workspace.excludedMixedScopeSections`. This prevents guest-session or prior-browser-user saves from being attributed to the authenticated account.

 
## Account profile fields — partial v1 validation — 14 December 2026

The SPA's authenticated user object has a small, source-traced profile envelope: `name`, optional legacy `displayName`, persona `role` (student, parent, teacher, professional, researcher or lifelong), built-in avatar index (24 choices), optional `avatarData`, `accountType`, `ageBand`, `supervisedLearner`, and `createdAt`.

Custom profile avatars are read as data URLs from PNG/JPEG/WebP files in the onboarding picker, with an observed 300 KB source file limit. The schema therefore accepts only a bounded `data:image/png/jpeg/webp;base64` form under the workspace payload ceiling; SVG and other active or untraced formats remain unverified. It preserves accepted avatar image data as user content.

The workspace copy also carried `plan`, `billing`, and a notes-migration marker `_ntMig`. Plan/billing are authoritative in the separate entitlements source, and the migration marker is application-control state, so the core now removes these three values and records omissions at `user.plan`, `user.billing` and `user._ntMig`. Email, user ID and admin flag remain excluded as before. The profile validator marks `user.profile` only when the observed fields pass; the entire `user` object stays unverified because the rich HTML note content and remaining portfolio data still require separate gates.

The `domains[]` preference and `lastDomain` value are now checked against the SPA's fixed 24-domain catalog IDs (`agri` through `voca`), including duplicate rejection and an upper bound of 24 selected domains. Unknown or duplicate IDs remain in the payload but are reported as invalid so a newer app catalog cannot silently be mistaken for the current schema.


## Portfolio note HTML structural validation — 14 December 2026

The note editor writer trace now informs a non-mutating structural validator for its canonical rich-text subset: block text, headings, emphasis, lists, checklists, blockquotes, preformatted text, horizontal rules, tables and HTTP(S) links. It enforces balanced tags, bounded nesting/node counts, and a narrow attribute allowlist (the native checklist classes, bounded table-cell spans, and safe link destinations). Scriptable or unrecognized tags, event/style attributes, malformed markup, and unsafe links keep `user.notes.content` invalid/unverified; the original HTML is never rewritten or silently removed.

A passing note-body check marks `user.notes.content` validated as an inert archive string. The notes envelope receives validation credit only when its folder/note record contract and every note body pass. This is **not** an HTML sanitizer and does not authorize importing or rendering archived HTML. Any future import/display feature still requires a maintained sanitizer and separate adversarial XSS/round-trip review. The parent `user` workspace remains unverified and the account archive remains incomplete.


## Parent Portfolio workspace validation gate — 14 December 2026

The partial v1 schema now grants the parent `user` record validation credit only when its bounded profile passes, every present child collection has independently passed its own validator, and no unknown parent-level field exists. The child gate covers goals, learning records, assessment shortcuts, text CVs, structured CV, note envelope/content, legacy journal, saved IDs and resource history. The core has already projected out email, Auth user ID, admin state, entitlement duplicates and the internal note-migration flag; those fields cause validation failure if they reappear.

The Portfolio editor creates `user.notes` lazily. When the notes property is absent from the supplied workspace object, the validator records the note structure/content as absent and does not add empty records or mutate the object. When notes are present, folder references, note metadata and every note body's conservative rich-text subset must pass before the note parent validates.

Synthetic tests now cover a fully validated user object, a lean profile with absent optional collections, and an unknown future nested learning field that must keep the parent user object unverified. Invalid profile/record fields and unsafe note markup likewise block parent validation. This is workspace-shape validation only: browser-supplied device provenance and off-platform/operational source coverage remain separate archive gates. The overall archive remains `incomplete`, and every export preview remains disabled/unavailable to learners.


## Retained top-level preference boundary — 14 December 2026

The top-level `billing` field is only the monthly/yearly pricing-page selector; the authoritative subscription plan and billing cycle are read from the separate entitlement source, while duplicated `user.plan` / `user.billing` values are stripped from the workspace. The validator accepts only `monthly` or `yearly`.

The SPA currently forces translation configuration to the local phrasebook (`provider.name = "none"`) and clears the provider/API key in device/cloud handoff. The export core recursively removes provider/API key fields; the workspace validator accepts only the post-projection `{ name: "none" }` record.

The SPA does not write `referral.code` through its current UI path; the stored value defaults to an empty string. The local code slot remains bounded to 40 safe characters for older compatible records. Incoming referral tokens, pending attribution and referral ledgers are excluded by the core; a reappearing `pending` or `ledger` property fails the schema check. Selected learning domains are already validated against the fixed 24-domain catalog; a redundant final unverified-list entry was removed so a passing selection is no longer incorrectly reported as unverified.

Synthetic tests now cover valid and invalid cycle values, provider name/key/future-field cases, referral token/ledger leakage attempts, duplicate domain IDs, and the no-data state for absent optional fields. These preference validations do not affect the separate account-entitlement source, browser device provenance, or external processor/log/backup coverage gates.


## Non-personal space preference parent gate — 14 December 2026

The account-export core removes the dynamic `space.groups` map because it contains group and member data, retaining only the `space.autoTr` local translation preference. The schema now validates the parent `space` record only when its remaining shape is exactly the known preference (and any groups map is empty before projection). A non-empty group map or future nested key blocks validation. If the optional space property is absent, the validator records a no-data state without creating or mutating it. The archive remains incomplete and no shared group/member data is exported.


## Navigation and session-selector schema — 14 December 2026

A further SPA writer/reader trace establishes fixed vocabularies for the remaining navigation and session selectors:

- `route` is one of the eleven rendered pages (`home`, `explore`, `domain`, `games`, `ask`, `portfolio`, `discover`, `assessment`, `focus`, `pricing`, `settings`), with `saved` accepted only as the legacy deep-link alias that the SPA normalizes to Portfolio → Saved.
- `routeParam` is initialized as `null` and is assigned only by the Explore domain-card path, using that domain's fixed catalog ID. It is not read by the current renderer; `lastDomain` is the active domain selector. The validator therefore accepts only `null` or a known domain ID.
- `discoverGroup` is a bounded integer selector: persona indices 0–5, plus 6 for the Space chip and 7 for the Booking chip.
- `pfTab` is one of the nine fixed Portfolio tabs. `settingsTab` is one of the five regular settings tabs or the bounded admin/about/owner-only tabs.
- `chatAuto` is a boolean local translation toggle. It is assigned only by the chat toggle; older state may omit it before the first interaction.
- `cloudSavedAt` is a millisecond timestamp written after a successful cloud workspace save and used only to form the next workspace revision value. It is not learner-authored evidence.

The schema validates these exact values and types without mutating the source or converting navigation state into user content. Missing optional `routeParam`, `chatAuto`, or `cloudSavedAt` values are recorded as no-data rather than synthesized. Tests cover valid routes/tabs, the legacy `saved` route allowance, all malformed selector types/ranges, invalid domain parameters and timestamp rejection. This closes the known fixed-selector shape gap only; the overall workspace remains partial and the archive remains incomplete.
