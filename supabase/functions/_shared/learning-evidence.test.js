import {
  extractFinalTutorQuestion,
  verifySimpleIntegerAdditionAssessment,
} from "./learning-evidence.js";

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(label + ": expected " + String(expected) + ", received " + String(actual));
  }
}

Deno.test("verifies a standalone whole-number addition question", () => {
  const result = verifySimpleIntegerAdditionAssessment("What is 6 + 11?", "17");
  assertEqual(result?.outcome, "correct", "outcome");
  assertEqual(result?.expected, 17, "expected sum");
});

Deno.test("verifies an arithmetic question after same-line tutor feedback", () => {
  const reply = "Correct, 15 + 9 = 24. Now try a different pair: what is 6 + 11?";
  const result = verifySimpleIntegerAdditionAssessment(reply, "17");
  assertEqual(result?.left, 6, "left operand");
  assertEqual(result?.right, 11, "right operand");
  assertEqual(result?.expected, 17, "expected sum");
  assertEqual(result?.outcome, "correct", "outcome");
});

Deno.test("verifies a bare calculation after a transition phrase", () => {
  const reply = "Correct. 15 + 9 = 24. Try this next — 6 plus 11?";
  const result = verifySimpleIntegerAdditionAssessment(reply, "17");
  assertEqual(result?.expected, 17, "expected sum");
  assertEqual(result?.outcome, "correct", "outcome");
});

Deno.test("retains the submitted-question fingerprint text", () => {
  const reply = "Correct, 15 + 9 = 24. Now try a different pair: what is 6 + 11?";
  assertEqual(extractFinalTutorQuestion(reply), reply, "fingerprint question text");
});

Deno.test("rejects multiple questions and non-question text", () => {
  assertEqual(
    verifySimpleIntegerAdditionAssessment("There are two questions? What is 6 + 11?", "17"),
    null,
    "ambiguous question",
  );
  assertEqual(
    verifySimpleIntegerAdditionAssessment("This is not a question: 6 + 11", "17"),
    null,
    "missing question mark",
  );
});

Deno.test("marks an incorrect numeric answer deterministically", () => {
  const result = verifySimpleIntegerAdditionAssessment("What is 6 + 11?", "16");
  assertEqual(result?.outcome, "incorrect", "outcome");
});
