import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { checkOpenAIRealtimeBinding } from "./_shared/openai-realtime-diagnostics.mjs";

const apiKey = "test-openai-key";
const model = "gpt-realtime-2.1";

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.test("OpenAI Realtime diagnostic fails closed when the server key is absent", async () => {
  let called = false;
  const result = await checkOpenAIRealtimeBinding({
    apiKey: "",
    fetchImpl: async () => { called = true; return response(200, { id: model }); },
  });
  assertEquals(result.status, "fail");
  assertStringIncludes(result.detail, "OPENAI_API_KEY");
  assertEquals(called, false);
});

Deno.test("OpenAI Realtime diagnostic verifies access to the exact configured model", async () => {
  let url = "";
  let authorization = "";
  let redirect = "";
  const result = await checkOpenAIRealtimeBinding({
    apiKey,
    model,
    fetchImpl: async (input, init) => {
      url = String(input);
      authorization = new Headers(init?.headers).get("Authorization") || "";
      redirect = String(init?.redirect || "");
      return response(200, { id: model, object: "model", owned_by: "openai" });
    },
  });
  assertEquals(result.status, "pass");
  assertStringIncludes(result.detail, model);
  assertStringIncludes(result.detail, "retention controls");
  assertEquals(url, "https://api.openai.com/v1/models/" + model);
  assertEquals(authorization, "Bearer " + apiKey);
  assertEquals(redirect, "error");
  assertEquals(result.detail.includes(apiKey), false);
});

Deno.test("OpenAI Realtime diagnostic distinguishes credentials, model access and missing model", async () => {
  const unauthorized = await checkOpenAIRealtimeBinding({
    apiKey,
    fetchImpl: async () => response(401, { error: { message: "invalid key" } }),
  });
  assertEquals(unauthorized.status, "fail");
  assertEquals(unauthorized.detail.includes(apiKey), false);

  const forbidden = await checkOpenAIRealtimeBinding({
    apiKey,
    fetchImpl: async () => response(403, { error: { message: "model forbidden" } }),
  });
  assertEquals(forbidden.status, "fail");

  const missing = await checkOpenAIRealtimeBinding({
    apiKey,
    fetchImpl: async () => response(404, { error: { message: "model not found" } }),
  });
  assertEquals(missing.status, "fail");
  assertStringIncludes(missing.detail, "could not find");
});

Deno.test("OpenAI Realtime diagnostic rejects a different model in metadata", async () => {
  const result = await checkOpenAIRealtimeBinding({
    apiKey,
    model,
    fetchImpl: async () => response(200, { id: "some-other-model" }),
  });
  assertEquals(result.status, "fail");
});

Deno.test("OpenAI Realtime diagnostic never returns the API key", async () => {
  const result = await checkOpenAIRealtimeBinding({
    apiKey,
    fetchImpl: async () => response(500, {}),
  });
  assertEquals(result.status, "fail");
  assertEquals(result.detail.includes(apiKey), false);
});
