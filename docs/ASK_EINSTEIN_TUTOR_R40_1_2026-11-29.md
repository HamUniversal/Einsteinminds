# Ask Einstein Tutor R40.1 — Targeted Quality Refinement

Date: 2026-11-29

## Purpose
Refine the existing unified R37–R40 tutor in response to the first independent production acceptance cycle. This is not a new tutor architecture or frontend feature.

## Scope
- R38 rubric quality: use a concise four-level analytic rubric with criterion-specific observable descriptors when the learning outcome warrants it; preserve binary checklists for dichotomous tasks.
- R39 role-play: define one exchange as one learner contribution plus one corresponding in-character assistant response; deliver the requested debrief automatically after the Nth completed exchange.
- R40 intervention design: require meaningfully distinct alternatives, transparent comparisons, proportionate reversible pilots, baseline evidence, indicators, safeguards and stop/adjust conditions.
- R40 transfer: transfer abstract systems reasoning while rebuilding domain-specific components, mechanisms, hypotheses and evidence.
- R40 routing: include explicit apply/transfer intent in the existing complex-problem classifier, gated by complexity and substantial context.

## Platform protections
Preserve the complete unified R37–R40 policy, existing modes and request flags, all 14 EM_STATE keys, authentication/JWT, user ownership, quota/entitlement enforcement, provider selection/fallback, CORS, resource directory, response cleaning and existing token budget precedence. No schema, migration, RLS, endpoint, frontend or persistent state changes.

## Validation
The tutor validator checks the new prompt sections, exchange-count/debrief contract, rubric descriptors, intervention/pilot and transfer requirements. It also extracts the actual R40 classifier regexes and checks representative cross-domain, intervention and simple-definition fixtures.

## Acceptance follow-up
Tiny Fish should retest cases 04, 07, 09 and 10 after deployment. Case 06 may be used as a brief R39 simulation regression check. Static source validation is not a substitute for live tutor behavior.

## R40.1.1 follow-up corrections — 2026-11-29

The targeted Tiny Fish retest passed R40 Tests 09 and 10, but Test 04 and Test 07 remained partial.

### Rubric correction
A points-only total is not accepted as a rubric when multiple questions or criteria are assessed. Multi-criterion rubrics must include descriptive performance levels; four levels (Beginning, Developing, Proficient, Advanced) are preferred for multi-dimensional outcomes. A concise rubric may be brief, but not descriptor-free. Binary scoring remains valid only for a single genuinely dichotomous criterion.

### Role-play count correction
One exchange is now defined as a role-player question/prompt plus the learner's corresponding answer. The opening role-play setup does not count. For three exchanges, the learner must answer three role-player questions; feedback is delivered immediately after the third answer without asking a fourth question or waiting for a reminder.

### Targeted retest evidence
- Test 04: PARTIAL — lesson aligned, but rubric was points-only.
- Test 07: PARTIAL — feedback quality was strong and evidence-based, but it appeared after two question-and-answer pairs.
- Test 09: PASS — three distinct interventions, transparent trade-offs and a reversible pilot.
- Test 10: PASS — ecological analysis demonstrated genuine cross-domain transfer.

Only Tests 04 and 07 require another live acceptance retest. Tests 09 and 10 should not be repeated unless a regression is observed.


## R40.1.2 — Role-play provider-capacity correction (2026-11-29)

### Production log diagnosis
During the final Test 07 retest, authenticated requests reached production Edge Function agent v60 but Groq rejected role-play requests with HTTP 413. Provider logs reported an 8,000 tokens-per-minute on-demand allowance and approximately 19,800–19,900 requested tokens. The UI had surfaced a generic provider error; this was not evidence that the role-play logic itself had failed.

### Targeted correction
- Preserve the complete canonical R37–R40 master policy in source.
- For explicit role-play conversations, select a compact task-specific runtime policy containing R37 adaptive guidance, R38 evidence-based feedback, R39 role-play rules, R40.1 exchange counting, observable feedback and simulation honesty.
- Classify follow-up learner replies as continuing role-play while the prior assistant turn is still an in-character question. This keeps the compact policy active across the whole exchange sequence.
- Bound role-play history to eight messages and 1,000 characters per message.
- Bound role-play output to 1,600 tokens per turn; longer scenario simulations retain their existing output budget.
- Avoid a redundant alternate-model retry when Groq explicitly reports a TPM 413. Return a clearer capacity error if such a limit is encountered again.

### Safeguards
No database, schema, RLS, frontend, mode, request-flag, provider, endpoint or persistent-state changes. Authentication, JWT, quota, ownership, entitlement, response and EM_STATE contracts remain unchanged. No extra provider call is added.
