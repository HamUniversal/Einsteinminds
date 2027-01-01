import test from "node:test";
import assert from "node:assert/strict";
import worker from "./src/index.js";

const endpoint = "https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/hostinger-mail-webhook";
const payload = JSON.stringify({
  event: "message.received",
  mailbox: "hello@einsteinminds.com",
  message: { from: "synthetic@example.test", subject: "Synthetic event", thread_id: "synthetic-thread" },
});

test("health reports relay not configured without exposing secrets", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    service: "einstein-agent-mail-bridge",
    status: "ready",
    mailRelayConfigured: false,
  });
});

test("only the expected POST route is accepted", async () => {
  const response = await worker.fetch(new Request("https://worker.example/other", { method: "POST" }), {});
  assert.equal(response.status, 404);
});

test("rejects missing authorization", async () => {
  const response = await worker.fetch(new Request("https://worker.example/hostinger", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
  }), { SUPABASE_MAIL_WEBHOOK_URL: endpoint });
  assert.equal(response.status, 401);
});

test("rejects an unexpected mailbox", async () => {
  const response = await worker.fetch(new Request("https://worker.example/hostinger", {
    method: "POST",
    headers: { authorization: "Bearer synthetic-token-for-test", "content-type": "application/json" },
    body: payload.replace("hello@einsteinminds.com", "other@example.test"),
  }), { SUPABASE_MAIL_WEBHOOK_URL: endpoint });
  assert.equal(response.status, 403);
});

test("rejects non-message events", async () => {
  const response = await worker.fetch(new Request("https://worker.example/hostinger", {
    method: "POST",
    headers: { authorization: "Bearer synthetic-token-for-test", "content-type": "application/json" },
    body: JSON.stringify({ event: "other.event", mailbox: "hello@einsteinminds.com" }),
  }), { SUPABASE_MAIL_WEBHOOK_URL: endpoint });
  assert.equal(response.status, 400);
});

test("fails closed if the upstream is not the approved staging function", async () => {
  const response = await worker.fetch(new Request("https://worker.example/hostinger", {
    method: "POST",
    headers: { authorization: "Bearer synthetic-token-for-test", "content-type": "application/json" },
    body: payload,
  }), { SUPABASE_MAIL_WEBHOOK_URL: "https://example.test/collect" });
  assert.equal(response.status, 503);
});

test("relays only the approved synthetic message to the staging receiver", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init };
    return new Response(null, { status: 202 });
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example/hostinger", {
      method: "POST",
      headers: { authorization: "Bearer synthetic-token-for-test", "content-type": "application/json" },
      body: payload,
    }), { SUPABASE_MAIL_WEBHOOK_URL: endpoint });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { accepted: true });
    assert.equal(captured.url, endpoint);
    assert.equal(captured.init.headers.authorization, "Bearer synthetic-token-for-test");
    assert.equal(captured.init.body, payload);
    assert.equal(captured.init.headers["x-einstein-mail-bridge"], "cloudflare-worker");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
