# R42 staging Agent — multi-addend assessment repair

This directory preserves the exact staging Agent source used for the R42 staging verification repair.

- Supabase project: `ndbqwonnbxhrcgzhnulb` (staging only)
- Function: `agent`
- Baseline before repair: version 20
- Baseline source SHA-256: `2916e0210a2ede3d62df696d2070e4ca8b6483b146e3efc9715bcb45d8d4359c`
- Baseline gateway JWT verification: `true`
- Entry point: `source/index.ts`
- Shared helper: `_shared/learning-evidence.js`

## Change

The deterministic integer-addition verifier previously captured only two operands from the end of a question. For a question such as `3 + 4 + 6`, it evaluated `4 + 6` and could mark a correct learner answer wrong. Its feedback also omitted the first operand.

The helper now parses the complete final addition expression (two or more operands), sums every operand, and prints every operand in the feedback. Unsupported or ambiguous wording continues to return `null` so the pre-existing assessment path remains in control.

## Focused regression checks

- `0 + 7 + 5` with answer `12` → correct; feedback includes all three addends
- `3 + 4 + 6` with answer `13` → correct
- `3 + 4 + 6` with answer `10` → incorrect; expected sum is `13`
- `1 plus 5 plus 2` with answer `8` → correct
- `6 + 11` with answer `17` → correct
- A preceding worked example followed by a final check continues to evaluate only the final question

Run the automated focused regression suite from the repository root with:\n\n\`\`\`sh\ndeno test staging/r42-functions/agent/tests/learning-evidence.test.js\n\`\`\`\n\nThe tests cover the complete operand sum, rejection of a trailing-pair-only answer, zero addends, the word plus, two-addend compatibility, final-question isolation, same-line transitions, and unsupported wording. These parser tests are not a substitute for an authenticated end-to-end staging turn. Production source, deployment, database, authentication, secrets, DNS, and hosting files are out of scope and must remain unchanged.
