const assert = require("node:assert/strict");

(async () => {
  const { requestWithBoundedRecovery, validateChatCompletionPayload, validateChatCompletionResponse, validateSimpleIntegerArithmetic, validateFractionEquivalences } =
    await import("../supabase/functions/_shared/ask-provider-recovery.mjs");

  const good = () => new Response(JSON.stringify({
    choices: [{ message: { content: "17 + 25 = 42." }, finish_reason: "stop" }]
  }), { status: 200, headers: { "content-type": "application/json" } });

  // A transient gateway status gets one bounded retry, then returns the good response.
  let calls = 0;
  const recovered = await requestWithBoundedRecovery(async () => {
    calls += 1;
    return calls === 1 ? new Response("busy", { status: 503 }) : good();
  }, { retryDelayMs: 1 });
  assert.equal(calls, 2);
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).choices[0].message.content, "17 + 25 = 42.");

  // A rejected connection is retried once without swallowing the second failure.
  calls = 0;
  const networkRecovered = await requestWithBoundedRecovery(async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("temporary network failure");
    return good();
  }, { retryDelayMs: 1 });
  assert.equal(calls, 2);
  assert.equal(networkRecovered.status, 200);

  // An HTTP 200 with empty content is treated as unusable and retried once.
  calls = 0;
  const contentRecovered = await requestWithBoundedRecovery(async () => {
    calls += 1;
    return calls === 1
      ? new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 })
      : good();
  }, { retryDelayMs: 1 });
  assert.equal(calls, 2);
  assert.equal(contentRecovered.status, 200);

  // A truncated completion is not accepted as complete.
  assert.deepEqual(
    validateChatCompletionPayload({ choices: [{ message: { content: "unfinished" }, finish_reason: "length" }] }),
    { valid: false, reason: "truncated_completion" }
  );

  // Internal Tutor state alone is not a learner-facing answer.
  assert.equal(validateChatCompletionPayload({
    choices: [{ message: { content: "⟦EM_STATE⟧{}⟦/EM_STATE⟧" }, finish_reason: "stop" }]
  }).valid, false);

  // Deterministic verification catches simple integer arithmetic contradictions.
  assert.equal(validateChatCompletionPayload({
    choices: [{ message: { content: "Split the tens and ones: 17 + 25 = 42." }, finish_reason: "stop" }]
  }, { verifyMath: true }).valid, true);
  assert.equal(validateChatCompletionPayload({
    choices: [{ message: { content: "17 + 25 = 41." }, finish_reason: "stop" }]
  }, { verifyMath: true }).reason, "integer_arithmetic_contradiction");
  assert.equal(validateChatCompletionPayload({
    choices: [{ message: { content: "A common mistake is writing 17 + 25 = 41. The correct sum is 42." }, finish_reason: "stop" }]
  }, { verifyMath: true }).valid, true);
  assert.equal(validateSimpleIntegerArithmetic("9 × 8 = 72; 7 − 10 = -3.").valid, true);
  assert.equal(validateSimpleIntegerArithmetic("9 × 8 = 71.").valid, false);

  // Fraction-equivalence checks use exact integer cross-multiplication.
  assert.equal(validateFractionEquivalences("1/2 = 2/4 and 3/6 = 1/2.").valid, true);
  assert.equal(validateFractionEquivalences("1/2 = 3/4.").reason, "fraction_equivalence_contradiction");
  assert.equal(validateFractionEquivalences("1/0 = 2/4.").reason, "zero_fraction_denominator");

  // The verifier deliberately ignores symbolic algebra and is opt-in outside Tutor/math tasks.
  assert.equal(validateSimpleIntegerArithmetic("x + 2 = 5; solve for x.").checked, 0);
  assert.equal(validateChatCompletionPayload({
    choices: [{ message: { content: "17 + 25 = 41." }, finish_reason: "stop" }]
  }).valid, true);

  // A semantic math failure receives one bounded same-provider retry.
  calls = 0;
  const semanticRecovery = await requestWithBoundedRecovery(async () => {
    calls += 1;
    return calls === 1
      ? new Response(JSON.stringify({ choices: [{ message: { content: "17 + 25 = 41." }, finish_reason: "stop" }] }), { status: 200 })
      : good();
  }, {
    retryDelayMs: 1,
    validateResponse: (response) => validateChatCompletionResponse(response, { verifyMath: true })
  });
  assert.equal(calls, 2);
  assert.equal((await semanticRecovery.json()).choices[0].message.content, "17 + 25 = 42.");

  // Permanent authorization errors are never retried.
  calls = 0;
  const unauthorized = await requestWithBoundedRecovery(async () => {
    calls += 1;
    return new Response("unauthorized", { status: 401 });
  }, { retryDelayMs: 1 });
  assert.equal(calls, 1);
  assert.equal(unauthorized.status, 401);

  // Caller cancellation prevents another attempt.
  const controller = new AbortController();
  controller.abort();
  calls = 0;
  await assert.rejects(
    () => requestWithBoundedRecovery(async () => {
      calls += 1;
      return good();
    }, { signal: controller.signal, retryDelayMs: 1 }),
    { name: "AbortError" }
  );
  assert.equal(calls, 0);

  console.log("PASS: bounded retry, transient recovery, empty/truncated response checks, integer/fraction integrity, retry on semantic failure, permanent-error passthrough, and cancellation.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
