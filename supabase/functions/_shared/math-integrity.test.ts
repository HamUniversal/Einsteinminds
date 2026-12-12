import { hasConsistentSubtractionDirection } from "./math-integrity.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

Deno.test("subtraction direction rejects reversed natural-language operands", () => {
  assert(!hasConsistentSubtractionDirection("Calculate 31/40 - 1/6.", "Subtracting 31/40 from 1/6 gives 73/120."), "Reversed operands must fail.");
});

Deno.test("subtraction direction accepts the requested natural-language order", () => {
  assert(hasConsistentSubtractionDirection("Subtract 1/6 from 31/40.", "Subtracting 1/6 from 31/40 gives 73/120."), "Correct operand order must pass.");
});

Deno.test("subtraction direction accepts correctly ordered symbolic equations", () => {
  assert(hasConsistentSubtractionDirection("What is 31/40 − 1/6?", "31/40 - 1/6 = 73/120."), "Correct symbolic order must pass.");
});

Deno.test("subtraction direction recognizes LaTeX fractions", () => {
  assert(!hasConsistentSubtractionDirection("What is \\frac{31}{40} - \\frac{1}{6}?", "Subtracting \\frac{31}{40} from \\frac{1}{6} gives 73/120."), "LaTeX operands must be checked.");
});

Deno.test("subtraction direction uses the latest prior learner task when current turn is only an answer", () => {
  assert(!hasConsistentSubtractionDirection("My answer is 73/120.", "Subtracting 31/40 from 1/6 gives 73/120.", ["What is 31/40 - 1/6?"]), "Prior task order must be enforced.");
});

Deno.test("subtraction direction does not reject replies that do not restate the operation", () => {
  assert(hasConsistentSubtractionDirection("What is 31/40 - 1/6?", "The answer is 73/120."), "No explicit operation wording should remain outside this narrow guard.");
});
