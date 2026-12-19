import { verifySimpleIntegerAdditionAssessment } from "../_shared/learning-evidence.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function verify(questionReply, answer) {
  return verifySimpleIntegerAdditionAssessment(questionReply, answer);
}

Deno.test("sums every operand in a three-addend question", () => {
  const result = verify("Question: What is 3 + 4 + 6?", "13");
  assert(result !== null, "expected a supported integer-addition assessment");
  assert(result.expected === 13, `expected 13, received ${result.expected}`);
  assert(result.outcome === "correct", `expected correct, received ${result.outcome}`);
  assert(result.feedback.includes("3 + 4 + 6 = 13"), "feedback must include all three addends");
});

Deno.test("rejects an answer based only on the final two addends", () => {
  const result = verify("Question: What is 3 + 4 + 6?", "10");
  assert(result !== null, "expected a supported integer-addition assessment");
  assert(result.expected === 13, `expected total 13, received ${result.expected}`);
  assert(result.outcome === "incorrect", `expected incorrect, received ${result.outcome}`);
  assert(result.feedback.includes("3 + 4 + 6 = 13"), "correction must show the complete sum");
});

Deno.test("includes a leading zero in a three-addend sum", () => {
  const result = verify("Question: What is 0 + 7 + 5?", "12");
  assert(result !== null && result.outcome === "correct" && result.expected === 12,
    "0 + 7 + 5 must evaluate to 12");
  assert(result.feedback.includes("0 + 7 + 5 = 12"), "feedback must retain the zero addend");
});

Deno.test("supports the word plus between multiple addends", () => {
  const result = verify("Question: What is 1 plus 5 plus 2?", "8");
  assert(result !== null && result.outcome === "correct" && result.expected === 8,
    "1 plus 5 plus 2 must evaluate to 8");
});

Deno.test("preserves two-addend compatibility", () => {
  const result = verify("Question: What is 6 + 11?", "17");
  assert(result !== null && result.outcome === "correct" && result.expected === 17,
    "6 + 11 must continue to evaluate to 17");
});

Deno.test("uses only the final check after a worked example", () => {
  const result = verify(
    "Example: 2 + 3 + 4 = 9.\n\nQuestion: What is 3 + 4 + 6?",
    "13",
  );
  assert(result !== null && result.expected === 13 && result.outcome === "correct",
    "the preceding worked example must not affect the final question");
  assert(result.feedback.includes("3 + 4 + 6 = 13"), "feedback must show the final question's full sum");
});

Deno.test("supports a same-line transition before the final check", () => {
  const result = verify("Correct. 15 + 9 = 24. Next: what is 6 + 11?", "17");
  assert(result !== null && result.expected === 17 && result.outcome === "correct",
    "same-line transition must still evaluate the final two-addend question");
});

Deno.test("leaves unsupported wording to the existing assessment path", () => {
  const result = verify("Question: How do you feel about addition?", "great");
  assert(result === null, "unsupported or non-numeric answers must not be force-classified");
});
