import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { checkCloudflareAccountBinding } from "./_shared/cloudflare-account-diagnostics.mjs";

const accountId = "0123456789abcdef0123456789abcdef";
const token = "test-cloudflare-token";
const modelId = "@cf/deepgram/aura-2-en";
const base = "https://api.cloudflare.com/client/v4/accounts/" + accountId;

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.test("Cloudflare diagnostic fails closed when required server values are missing", async () => {
  let calls = 0;
  const result = await checkCloudflareAccountBinding({
    accountId: "",
    token: "",
    fetchImpl: async () => { calls++; return response(200, {}); },
  });
  assertEquals(result.status, "fail");
  assertStringIncludes(result.detail, "CLOUDFLARE_ACCOUNT_ID");
  assertEquals(calls, 0);
});

Deno.test("Cloudflare diagnostic rejects malformed account references before network access", async () => {
  let called = false;
  const result = await checkCloudflareAccountBinding({
    accountId: "bad-id",
    token,
    fetchImpl: async () => { called = true; return response(200, {}); },
  });
  assertEquals(result.status, "fail");
  assertEquals(called, false);
});

Deno.test("Cloudflare account details must match the configured ID before passing", async () => {
  let captured = "";
  const result = await checkCloudflareAccountBinding({
    accountId,
    token,
    fetchImpl: async (input, init) => {
      captured = String(input);
      assertEquals(new Headers(init?.headers).get("Authorization"), "Bearer " + token);
      assertEquals(init?.redirect, "error");
      return response(200, { success: true, result: { id: accountId, name: "Einstein Minds" } });
    },
  });
  assertEquals(result.status, "pass");
  assertStringIncludes(result.detail, "Einstein Minds");
  assertEquals(result.detail.includes(accountId), false);
  assertEquals(result.detail.includes(token), false);
  assertEquals(captured, base);
});

Deno.test("Cloudflare model metadata access is verified when account details are permission-denied", async () => {
  let n = 0;
  const result = await checkCloudflareAccountBinding({
    accountId,
    token,
    fetchImpl: async () => ++n === 1
      ? response(403, { success: false })
      : response(200, { success: true, result: { model_id: modelId } }),
  });
  assertEquals(result.status, "warn");
  assertStringIncludes(result.detail, modelId);
  assertStringIncludes(result.detail, "branded account ownership");
});

Deno.test("Cloudflare 404 is retried against the documented model-search endpoint", async () => {
  const urls: string[] = [];
  const result = await checkCloudflareAccountBinding({
    accountId,
    token,
    fetchImpl: async input => {
      const url = String(input);
      urls.push(url);
      if (urls.length === 1) return response(403, {});
      if (urls.length === 2) return response(404, { success: false });
      if (urls.length === 3) return response(200, { success: true, result: [{ model_id: modelId }] });
      throw new Error("No extra requests expected.");
    },
  });
  assertEquals(result.status, "warn");
  assertStringIncludes(result.detail, "model search confirms access");
  assertStringIncludes(urls[2], "/ai/models/search?search=aura-2-en");
  assertEquals(urls.length, 3);
});

Deno.test("Active account-owned token with missing AI scope produces a precise fail result", async () => {
  let calls = 0;
  const result = await checkCloudflareAccountBinding({
    accountId,
    token,
    fetchImpl: async input => {
      calls++;
      const url = String(input);
      if (url === base) return response(403, {});
      if (url.includes("/ai/models/@cf/")) return response(404, { success: false });
      if (url.includes("/ai/models/search")) return response(404, { success: false });
      if (url.endsWith("/user/tokens/verify")) return response(404, { success: false });
      if (url.endsWith("/tokens/verify")) return response(200, { success: true, result: { status: "active", id: "private-token-id" } });
      throw new Error("Unexpected Cloudflare URL");
    },
  });
  assertEquals(result.status, "fail");
  assertStringIncludes(result.detail, "token is active for the configured account");
  assertStringIncludes(result.detail, "Workers AI Read");
  assertEquals(result.detail.includes("private-token-id"), false);
  assertEquals(result.detail.includes(accountId), false);
  assertEquals(calls, 5);
});

Deno.test("Active user token with missing account access identifies likely account-reference mismatch", async () => {
  const result = await checkCloudflareAccountBinding({
    accountId,
    token,
    fetchImpl: async input => {
      const url = String(input);
      if (url === base || url.includes("/ai/models/")) return response(404, { success: false });
      if (url.endsWith("/user/tokens/verify")) return response(200, { success: true, result: { status: "active", id: "private-token-id" } });
      if (url.endsWith("/tokens/verify")) return response(403, { success: false });
      throw new Error("Unexpected Cloudflare URL");
    },
  });
  assertEquals(result.status, "fail");
  assertStringIncludes(result.detail, "user API token is active");
  assertStringIncludes(result.detail, "different Cloudflare account");
  assertEquals(result.detail.includes(accountId), false);
  assertEquals(result.detail.includes(token), false);
});

Deno.test("Cloudflare diagnostic never returns raw credentials on error", async () => {
  const result = await checkCloudflareAccountBinding({
    accountId,
    token,
    fetchImpl: async () => response(401, { success: false }),
  });
  assertEquals(result.status, "fail");
  assertEquals(result.detail.includes(accountId), false);
  assertEquals(result.detail.includes(token), false);
});
