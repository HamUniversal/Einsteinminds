import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

import { checkCloudflareAccountBinding } from "./cloudflare-account-diagnostics.mjs";

const accountId = "0123456789abcdef0123456789abcdef";
const token = "test-token";
const env = (name: string) => ({
  CLOUDFLARE_ACCOUNT_ID: accountId,
  CLOUDFLARE_AI_API_TOKEN: token,
}[name] || "");

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.test("Cloudflare diagnostic fails closed when required secret names are absent", async () => {
  let called = false;
  const result = await checkCloudflareAccountBinding({
    env: () => "",
    fetchImpl: async () => { called = true; return response(200, {}); },
  });
  assertEquals(result.status, "fail");
  assertStringIncludes(result.detail, "CLOUDFLARE_ACCOUNT_ID");
  assertEquals(called, false);
});

Deno.test("Cloudflare diagnostic rejects malformed account references before network access", async () => {
  let called = false;
  const result = await checkCloudflareAccountBinding({
    env: name => name === "CLOUDFLARE_ACCOUNT_ID" ? "not-an-account-id" : token,
    fetchImpl: async () => { called = true; return response(200, {}); },
  });
  assertEquals(result.status, "fail");
  assertEquals(called, false);
});

Deno.test("Cloudflare account details must match the configured account before passing", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const result = await checkCloudflareAccountBinding({
    env,
    fetchImpl: async (input, init) => {
      calls.push({ url: String(input), init: init || {} });
      return response(200, {
        success: true,
        result: { id: accountId, name: "Einstein Minds" },
      });
    },
  });
  assertEquals(result.status, "pass");
  assertStringIncludes(result.detail, "Einstein Minds");
  assertStringIncludes(result.detail, "SHA-256 prefix");
  assertEquals(result.detail.includes(accountId), false);
  assertEquals(result.detail.includes(token), false);
  assertEquals(calls.length, 1);
  assertStringIncludes(calls[0].url, "/accounts/" + accountId);
  assertEquals(new Headers(calls[0].init.headers).get("Authorization"), "Bearer " + token);
  assertEquals(calls[0].init.redirect, "error");
});

Deno.test("Cloudflare diagnostic rejects mismatched response account IDs", async () => {
  const result = await checkCloudflareAccountBinding({
    env,
    fetchImpl: async () => response(200, {
      success: true,
      result: { id: "ffffffffffffffffffffffffffffffff", name: "Other account" },
    }),
  });
  assertEquals(result.status, "fail");
});

Deno.test("Cloudflare Workers AI model metadata fallback reports unverified branding as warning", async () => {
  const urls: string[] = [];
  const result = await checkCloudflareAccountBinding({
    env,
    fetchImpl: async input => {
      urls.push(String(input));
      return urls.length === 1
        ? response(403, { success: false, errors: [{ code: 10000 }] })
        : response(200, { success: true, result: { id: "@cf/deepgram/aura-2-en" } });
    },
  });
  assertEquals(result.status, "warn");
  assertStringIncludes(result.detail, "branded account ownership still needs");
  assertEquals(urls.length, 2);
  assertStringIncludes(urls[1], "/ai/models/@cf/deepgram/aura-2-en");
});

Deno.test("Cloudflare diagnostic never returns the raw token or account ID on failures", async () => {
  const result = await checkCloudflareAccountBinding({
    env,
    fetchImpl: async () => response(401, { success: false }),
  });
  assertEquals(result.status, "fail");
  assertEquals(result.detail.includes(accountId), false);
  assertEquals(result.detail.includes(token), false);
});
