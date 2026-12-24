import { selectTutorCapacityFallbackModel } from "./tutor-capacity-fallback.mjs";

function assertEquals(actual, expected, message) {
  if (actual !== expected) throw new Error(message + `: expected ${String(expected)}, got ${String(actual)}`);
}

const ECONOMICAL = "openai/gpt-oss-20b";
const DEEP = "openai/gpt-oss-120b";
const AVAILABLE = [ECONOMICAL, DEEP];

Deno.test("capacity fallback steps down from 120B to the available 20B model", () => {
  assertEquals(selectTutorCapacityFallbackModel({
    modelUsed: DEEP,
    economicalModel: ECONOMICAL,
    deepModel: DEEP,
    availableModels: AVAILABLE,
  }), ECONOMICAL, "A deep-model capacity failure should use the smaller available model");
});

Deno.test("capacity fallback never escalates from 20B to 120B", () => {
  assertEquals(selectTutorCapacityFallbackModel({
    modelUsed: ECONOMICAL,
    economicalModel: ECONOMICAL,
    deepModel: DEEP,
    availableModels: AVAILABLE,
  }), null, "An economical-model capacity failure must not escalate");
});

Deno.test("capacity fallback is unavailable when the 20B model is not listed", () => {
  assertEquals(selectTutorCapacityFallbackModel({
    modelUsed: DEEP,
    economicalModel: ECONOMICAL,
    deepModel: DEEP,
    availableModels: [DEEP],
  }), null, "A missing fallback model must fail closed");
});

Deno.test("capacity fallback fails closed for unknown model IDs", () => {
  assertEquals(selectTutorCapacityFallbackModel({
    modelUsed: "unknown-model",
    economicalModel: ECONOMICAL,
    deepModel: DEEP,
    availableModels: AVAILABLE,
  }), null, "Unknown model IDs must not be rewritten");
});

Deno.test("capacity fallback fails closed for malformed inputs", () => {
  assertEquals(selectTutorCapacityFallbackModel(null), null, "Malformed input must return null");
  assertEquals(selectTutorCapacityFallbackModel({
    modelUsed: DEEP,
    economicalModel: ECONOMICAL,
    deepModel: DEEP,
    availableModels: null,
  }), null, "Missing model catalogue must return null");
});
