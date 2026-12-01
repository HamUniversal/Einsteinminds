# R42 Evidence Provenance Guard

Status: isolated preview engineering work; not a production release.

## Problem

The tutor emits an `⟦EM_STATE⟧` marker containing `independentCheck`. That field is authored by the language model. It cannot prove that the learner received no hint, scaffold, worked example, or answer reveal before responding.

## Implemented server-side lifecycle

The agent uses a private `learning_assessment_sessions` row, scoped to the authenticated user and conversation thread:

1. After a successful teach-mode response, the server identifies a single final learner-facing question and stores an opaque assessment ID, subject/concept, optional pathway ID, keyed HMAC-SHA-256 question fingerprint, issue timestamp, and active consent-event ID. Raw question and learner-response text are not stored.
2. On the next request, the server loads the pending session using the authenticated user, thread, and same active consent grant. It checks that the last assistant message in the submitted conversation history ends with the exact server-recorded question fingerprint.
3. The server claims a short-lived per-assessment request lease before calling the AI provider. A competing request cannot run against that pending assessment while the lease is active; it receives a retryable conflict response. Expired leases can be reclaimed.
4. A model-assessed result can be attached only when the extracted assessed concept and outcome match the pending assessment and the question-history fingerprint matches.
5. If another successful agent response occurs before a matching result, the server marks the pending assessment as supported. Explicit current prompts asking for a hint, clue, worked example, explanation, solution, answer reveal, or help while stuck also force the attempt onto the supported path. When such a request is the first turn with no pending assessment, any check issued in that same support response starts as supported. The support-state update must confirm that it changed the row under the current request lease; a lost or expired lease cannot issue a replacement assessment. This is deliberately conservative: any intervening response from this agent counts as support, even if it was only a clarification or an unrelated explanation. Support carries into a replacement only when the exact same keyed question is reissued; a genuinely new question starts a fresh support window. A replacement also requires a newly parsed tutor-state marker, so stale state cannot issue a check.
6. A database completion function atomically verifies the current unexpired lease, revalidates that the exact consent grant is still the newest valid grant and that server-managed eligibility metadata remains valid, appends the evidence event, and completes the assessment in one transaction. A separate issue function serializes first-turn issuance per user/thread, refuses to overwrite a different active assessment, and revalidates the exact consent/eligibility state before creating or superseding a session. It derives the independent/supported classification from the server-owned support flag, not from model-authored metadata. The operation is idempotent and rejects stale/replaced locks and consent withdrawn or superseded at commit time.
7. The server re-checks consent after model generation and requires the same consent-event ID before lifecycle writes. Consent withdrawal or a new grant invalidates sessions tied to the earlier grant.

Only the `server_assessment_lifecycle` independence basis qualifies in the mastery projection. Older `tutor_model_assessment` records remain historically stored but no longer count as independent mastery or independent spaced-review evidence.

The HMAC uses the server-only Supabase service-role key; the key is never stored in the session row or returned to the browser. A key rotation intentionally invalidates any pending fingerprint, causing that attempt to fail closed rather than being counted as independent.

The session table has RLS enabled, no browser-role table grants, and service-role-only select/insert/update access. Both issue and completion functions are executable only by the service role. The evidence-event table remains append-only. User deletion cascades to the lifecycle and evidence rows through their user foreign keys.

## Evidence interpretation and limits

- `independence=independent` means the server observed a tutor-issued pending check and no intervening response through this Agent endpoint before the matching model-assessed response, with the request lease remaining valid through atomic completion.
- If any intervening Agent response occurred, the result is `independence=supported` and `support_level=unknown`. The current interface does not provide a trusted per-action taxonomy for cue, hint, scaffold, worked example, and reveal.
- This does not detect outside help, another device or person, or a support action that bypasses this Agent endpoint. The submitted conversation history is a consistency check, not cryptographic proof of what was rendered on the screen.
- The AI model still supplies the correctness classification (`correct`, `partial`, or `incorrect`). The lifecycle verifies question/session binding and support sequence; it does not independently validate grading or prove the learner personally authored the response.
- Supported and unknown events do not count as independent-correct checks. They can still produce conservative needs-review reminders; they do not increase the independent mastery streak.
- Multiple question marks in a tutor response make the issuance boundary ambiguous and prevent a session from being created. This is intentionally fail-closed.

This is stronger provenance for in-product Agent interactions, not a complete assessment-integrity or anti-cheating system.

## Frontend and deployment boundary

The application routes `/upgrade-preview/` Tutor requests to `agent-tutor-preview` and production Tutor requests to `agent`. The repository now archives both `supabase/functions/agent/index.ts` and `supabase/functions/agent-tutor-preview/index.ts` as byte-identical R42 entrypoints. CI type-checks both, asserts exact source parity, and invokes both slugs through local Auth/JWT/Edge Function integration. The connected Supabase project reports both deployed functions active (agent version 62 and preview version 50 at inspection), with the same deployed source fingerprint. Neither deployed function currently contains the assessment-session table integration, keyed HMAC fingerprinting, or atomic completion RPC from this PR. This PR changes repository source only; the migration and both aligned function slugs still require an isolated hosted preview rehearsal and a later approved release.

The connected Supabase project currently exposes only its main database branch. Creating the requested development branch was rejected because this project's organization is not on a Supabase plan that supports database branching. A separate $0/month validation project was also blocked by the organization's two-active-free-project limit. No paid plan upgrade, additional project, SQL migration, or Edge Function deployment was performed.

A final read-only production check on 2026-12-01 reconfirmed that the deployed `agent` function is version 62 and `agent-tutor-preview` is version 50, both with the same deployed source fingerprint. Neither deployed source contains `learning_assessment_sessions`, `issue_learning_assessment`, or `complete_learning_assessment`. A live read-only SQL check returned null for all three R42 tables and both R42 RPCs. Thus R42 remains a repository/CI preview change only; the connected live service still runs the pre-R42 functions and schema.


## Automated validation — passed 2026-12-01

GitHub Actions [run #46624997352](https://github.com/HamUniversal/Einsteinminds/actions/runs/46624997352) passed all workflow steps on the final production/preview parity snapshot. It executed:
- Node dependency and backup-helper checks.
- Deno type-checks for learning-record, consent, production Agent, preview Agent, and the CI-only mock provider.
- Production JavaScript validation, R41 adaptive-tutor regression checks, and R42 evidence/mastery validator.
- PostgreSQL 17 schema, RLS, append-only privilege and assessment-lock tests.
- A disposable local Supabase startup and R42 migration.
- Local Auth/JWT/Edge Function integration across both `agent` and `agent-tutor-preview`.
- Unaided assessment completion, exact-question support carry-forward, deliberately forged model `independentCheck: true`, first-turn hint support, fresh-question support reset, consent withdrawal during model generation, and concurrent duplicate-request conflict handling.
- Supabase and CI container cleanup.

The deterministic mock provider is CI-only, uses no paid model calls, and must not be deployed. The hosted production Supabase project and Hostinger site were not changed.

## Remaining release gates

- Signed-in desktop and mobile acceptance testing of the actual Ask Einstein interface, including composer/history ordering, lesson resume, thread switching, and visible behavior when consent is withdrawn. CI tests call the real Edge Functions but do not prove what was rendered to a learner.
- Independent human code review of grading/assessment semantics, child/guardian eligibility and consent governance, and retention/deletion obligations.
- An isolated hosted Supabase preview target, backup/restore rehearsal, and rollback rehearsal. The connected organization currently cannot create another free project or database branch without changing plan/project limits.
- Explicit production-release approval after the above gates pass.

## Release boundary

This branch is based on `feature/ask-einstein-r42-learning-intelligence`. It does not apply the SQL proposal, deploy Edge Functions, change production configuration, merge R42.1, or activate R42 for learners. Merge and deployment require separate review and explicit approval.


## Direct Agent integration coverage

The isolated CI harness invokes the actual `agent` Edge Function over HTTP using a synthetic local Auth user with a server-provisioned test-only admin entitlement and a local-only explicit consent fixture. A CI-only OpenAI-compatible mock function returns deterministic tutor turns, avoiding paid provider calls. The Agent's test-only HTTP exception is restricted to the exact internal `kong:8000/functions/v1/mock-openai` route and requires an explicit environment flag.

The integration asserts that (1) a learner's immediate answer to the issued question creates exactly one independent event with the server lifecycle basis, (2) an explicit hint followed by the exact same question keeps the result supported/unknown, even when the mock model deliberately returns `independentCheck: true`, and (3) two simultaneous answer requests for one pending question result in one successful completion and one HTTP 409, with only one evidence event. This is an explicit forged-model-claim regression test. Additional end-to-end cases verify that a first check issued in response to a hint starts supported, an exact-question support window resets for a genuinely new question, and a mid-generation consent withdrawal blocks atomic evidence completion and releases the request lease. The mock provider returns 404 unless the CI-only `R42_TEST_MOCK_PROVIDER=true` flag is set. Do not deploy the `mock-openai` function or its local configuration to production.


## Hosted staging acceptance update — 2026-12-02

The isolated hosted target is now available as `Einsteinminds-R42-Staging` (`ndbqwonnbxhrcgzhnulb`, region `us-west-1`). This is a separate Supabase project and is not the production project.

The hosted callback and signed-in one-question test flow were completed against the staging Agent. The staging callback is served at `https://einsteinminds.com/r42-staging-callback/`; its Supabase bridge function returns a fixed redirect to that static page and does not itself create or expose an Auth token. The static test harness preserves the user-visible conversation history across follow-up checks, updates the same answer box for the next question, and uses a fresh per-run thread ID.

At the latest hosted database verification:
- Two distinct Addition checks had `outcome=correct`, `independence=independent`, `independence_basis=server_assessment_lifecycle`, and `support_level=none`.
- The learning projection returned Addition as `secure` based on those two distinct independent-correct checks.
- Three earlier correct Addition events remained `supported` with unknown support provenance and were not promoted into independent mastery.
- A further active assessment session was pending after the second successful check; that pending item was not counted as completed evidence.

Hosted staging Edge Function state:
- `agent`: version 17, ACTIVE, `verify_jwt=true`
- `agent-tutor-preview`: version 16, ACTIVE, `verify_jwt=true`
- Both Agent functions reported the same deployed source fingerprint.
- `learning-record`: version 13, ACTIVE, `verify_jwt=true`
- `learning-record-consent`: version 14, ACTIVE, `verify_jwt=true`
- `r42-auth-callback`: version 8, ACTIVE; public redirect shell only (`verify_jwt=false`).

Staging RLS and privilege inspection confirmed:
- `learning_assessment_sessions` is RLS-enabled and has no browser-role grants; the service role alone has the required select/insert/update privileges.
- `learning_record_consent_events` is RLS-enabled and service-role-only for select/insert; update/delete are not granted.
- `learning_evidence_events` allows authenticated SELECT only under an `auth.uid() = user_id` policy; service role has SELECT/INSERT and no UPDATE/DELETE/TRUNCATE.
- The issue and completion RPCs are executable by `service_role` and their owner, not by `PUBLIC`, `anon`, or `authenticated`.
- The staging health advisor check completed with no findings. The security advisor reported only the intentionally excluded Free-tier leaked-password-protection warning and informational RLS-enabled/no-policy checks for internal service-role-only tables.

GitHub Actions run [#46704424209](https://github.com/HamUniversal/Einsteinminds/actions/runs/46704424209) completed successfully, including Edge Function type checks, release and R42 validators, PostgreSQL 17/RLS/append-only checks, and disposable local Auth/JWT/Agent integration.

### Updated release status

The hosted staging one-question/multi-turn lifecycle acceptance is complete. The following gates are still open:
1. Independent human review of assessment/grading semantics, eligibility and consent governance, and data retention/deletion obligations. No independent human review submission is recorded on PR #21.
2. Signed-in mobile acceptance of the actual Ask Einstein experience. Desktop staging callback/tutor acceptance is verified; this does not prove mobile rendering or the full production UI.
3. A documented backup/restore and rollback rehearsal for the hosted staging target.
4. Explicit production-release approval.

No production database, production Edge Function, production branch, Hostinger production file, or production setting was changed. PR #21 remains open and unmerged. The staging result is not production authorization.
