import { hasLearnerFacingReply, parseProviderCompletion, readProviderRateLimitMetadata, requestProviderSafely } from "./provider-resilience.mjs";
import { readProviderRateLimitMetadata as readStagingProviderRateLimitMetadata } from "../agent-tutor-curriculum-preview-staging/_shared/provider-resilience.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

Deno.test("provider request helper catches network exceptions", async () => {
  const result = await requestProviderSafely(async () => {
    throw new Error("simulated socket reset");
  });
  assert(result.response === null, "A rejected request must not escape as an exception.");
  assert(result.error === "network_error", "The helper should return a stable network error.");
});

Deno.test("provider request helper preserves a valid response", async () => {
  const expected = new Response(JSON.stringify({ ok: true }), { status: 200 });
  const result = await requestProviderSafely(async () => expected);
  assert(result.response === expected, "The original response should be preserved.");
  assert(result.error === "", "A successful request should have no error.");
});

Deno.test("completion parser accepts a valid non-empty chat response", async () => {
  const response = new Response(JSON.stringify({
    choices: [{ message: { content: "  Einstein reply  " } }],
  }), { status: 200 });
  const result = await parseProviderCompletion(response);
  assert(result.reply === "Einstein reply", "Reply content should be trimmed.");
  assert(result.error === "", "A valid reply should not be marked as failed.");
  assert(result.payload.choices.length === 1, "The parsed payload should be retained.");
});

Deno.test("completion parser reports malformed JSON without throwing", async () => {
  const result = await parseProviderCompletion(new Response("{ malformed", { status: 200 }));
  assert(result.reply === "", "Malformed JSON must not produce a reply.");
  assert(result.payload === null, "Malformed JSON must not produce a payload.");
  assert(result.error === "malformed_json", "Malformed JSON must be classified safely.");
});

Deno.test("completion parser detects empty and missing choices", async () => {
  const empty = await parseProviderCompletion(new Response(JSON.stringify({ choices: [] }), { status: 200 }));
  const missing = await parseProviderCompletion(new Response(JSON.stringify({}), { status: 200 }));
  assert(empty.error === "empty_completion", "An empty choices array must be detected.");
  assert(missing.error === "empty_completion", "A missing completion must be detected.");
});

Deno.test("successful alternate-model fallback recovers from an empty primary completion", async () => {
  const primary = await requestProviderSafely(async () => new Response(JSON.stringify({
    choices: [{ message: { content: "" } }],
  }), { status: 200 }));
  const primaryCompletion = await parseProviderCompletion(primary.response);
  assert(primaryCompletion.error === "empty_completion", "The primary response should be identified as empty.");

  const fallback = await requestProviderSafely(async () => new Response(JSON.stringify({
    choices: [{ message: { content: "Recovered tutor reply" } }],
  }), { status: 200 }));
  const fallbackCompletion = await parseProviderCompletion(fallback.response);
  assert(fallbackCompletion.reply === "Recovered tutor reply", "The alternate response should recover the turn.");
  assert(fallbackCompletion.error === "", "A successful fallback should clear the failure state.");
});

Deno.test("an alternate-model network failure remains a controlled result", async () => {
  const fallback = await requestProviderSafely(async () => {
    throw new Error("simulated fallback network failure");
  });
  assert(fallback.response === null, "A failed fallback must return no response.");
  assert(fallback.error === "network_error", "A failed fallback must be classifiable.");
});

Deno.test("completion parser enforces its output bound", async () => {
  const result = await parseProviderCompletion(new Response(JSON.stringify({
    choices: [{ message: { content: "abcdefghij" } }],
  }), { status: 200 }), 4);
  assert(result.reply === "abcd", "Provider text must remain within the requested bound.");
});

Deno.test("Tutor completion containing only the hidden state marker is not learner-facing", () => {
  const clean = (value) => value.slice(0, value.indexOf("⟦EM_STATE⟧") >= 0 ? value.indexOf("⟦EM_STATE⟧") : value.length).trim();
  const stateOnly = "⟦EM_STATE⟧{\"subjectArea\":\"mathematics\"}⟦/EM_STATE⟧";
  assert(hasLearnerFacingReply(stateOnly, clean) === false, "Internal state JSON must not count as a learner-facing answer.");
});

Deno.test("Tutor completion with visible text plus hidden state marker is learner-facing", () => {
  const clean = (value) => value.slice(0, value.indexOf("⟦EM_STATE⟧") >= 0 ? value.indexOf("⟦EM_STATE⟧") : value.length).trim();
  const withReply = "Correct. The common denominator is 120.\\n⟦EM_STATE⟧{\"subjectArea\":\"mathematics\"}⟦/EM_STATE⟧";
  assert(hasLearnerFacingReply(withReply, clean) === true, "Visible learner text must be retained when state metadata follows it.");
});

Deno.test("Tutor completion with missing, blank, or failing cleanup is rejected safely", () => {
  assert(hasLearnerFacingReply("", (value) => value) === false, "Blank provider text must be rejected.");
  assert(hasLearnerFacingReply("reply", () => "") === false, "Text removed by the final cleanup must be rejected.");
  assert(hasLearnerFacingReply("reply", () => { throw new Error("cleanup failure"); }) === false, "Cleanup exceptions must fail closed.");
});

Deno.test("provider rate-limit metadata reads only documented bounded headers", () => {
  const response = new Response("provider body is not logged", {
    status: 429,
    headers: {
      "retry-after": "2",
      "x-ratelimit-limit-requests": "100",
      "x-ratelimit-remaining-requests": "0",
      "x-ratelimit-reset-requests": "41m",
      "x-ratelimit-limit-tokens": "8000",
      "x-ratelimit-remaining-tokens": "0",
      "x-ratelimit-reset-tokens": "7.2s",
      "authorization": "must-not-be-read",
    },
  });
  const metadata = readProviderRateLimitMetadata(response);
  assert(metadata !== null, "Rate-limit headers should be returned when present.");
  assert(metadata["retry-after"] === "2", "Retry-After should be retained.");
  assert(metadata["x-ratelimit-remaining-tokens"] === "0", "Remaining-token header should be retained.");
  assert(!Object.hasOwn(metadata, "authorization"), "Unlisted headers must never be collected.");
});

Deno.test("provider rate-limit metadata fails closed when headers are absent", () => {
  assert(readProviderRateLimitMetadata(null) === null, "A missing response should return null.");
  assert(readProviderRateLimitMetadata({}) === null, "A malformed response should return null.");
  assert(readProviderRateLimitMetadata(new Response("ok")) === null, "No matching headers should return null.");
});

Deno.test("provider rate-limit metadata bounds header values", () => {
  const response = new Response("", {
    headers: { "x-ratelimit-reset-tokens": "x".repeat(200) },
  });
  const metadata = readProviderRateLimitMetadata(response);
  assert(metadata["x-ratelimit-reset-tokens"].length === 80, "Header values must be bounded.");
});

Deno.test("staging Tutor bundle exports the same bounded rate-limit metadata reader", () => {
  const response = new Response("", {
    status: 429,
    headers: { "retry-after": "3", "x-ratelimit-remaining-requests": "0" },
  });
  const metadata = readStagingProviderRateLimitMetadata(response);
  assert(metadata?.["retry-after"] === "3", "The staging bundle should expose Retry-After.");
  assert(metadata?.["x-ratelimit-remaining-requests"] === "0", "The staging bundle should expose remaining requests.");
});
