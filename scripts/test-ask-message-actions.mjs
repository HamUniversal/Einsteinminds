import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const client = fs.readFileSync("ask-message-actions.js", "utf8");
const edge = fs.readFileSync("supabase/functions/ask-voice/index.ts", "utf8");
const workflow = fs.readFileSync(".github/workflows/validate-release.yml", "utf8");

const appTag = html.indexOf('src="/einsteinminds-app.js?');
const reliabilityTag = html.indexOf('src="/ask-send-reliability.js?');
const voiceTag = html.indexOf('src="/ask-message-actions.js?v=20261223-ask-message-voices-1');
assert.ok(appTag >= 0 && reliabilityTag > appTag && voiceTag > reliabilityTag,
  "Ask voice extension must load after the main app and send reliability guard.");

for (const feature of [
  'makeAction("copy", "Copy"',
  'makeAction("volume2", "Listen"',
  'makeAction("refresh", "Refresh"',
  'client.functions.invoke("ask-voice"',
  'localStorage.setItem(VOICE_STORAGE_KEY',
  'player.controls = true',
  'MAX_CACHE_ITEMS = 8'
]) {
  assert.ok(client.includes(feature), "Missing message feature contract: " + feature);
}

assert.ok(client.includes('einstein: { label: "Einstein · adult male, deep American English"'),
  "Einstein voice label must be explicit.");
assert.ok(client.includes('mira: { label: "Mira · adult female, gentle British English"'),
  "Mira voice label must be explicit.");
assert.ok(client.includes('if (message.role !== "user")'),
  "Listen and Refresh are assistant-only actions.");
assert.ok(client.includes('new Blob([result.data], { type: "audio/mpeg" })'),
  "Client must retag binary speech data as an MP3 Blob for playback.");
assert.ok(client.includes("hasEarlierQuestion"),
  "Refresh should only appear when an earlier learner question exists.");
assert.ok(client.includes("function refreshAnswer(message)"),
  "Refresh must reuse the related original learner question.");

assert.ok(edge.includes('einstein: "zeus"') && edge.includes('mira: "pandora"'),
  "Server must map voice choices to the approved Aura-2 speakers.");
assert.ok(edge.includes("/ai/run/@cf/deepgram/aura-2-en"),
  "Server must use the approved Cloudflare-hosted Aura-2 model.");
assert.ok(edge.includes('encoding: "mp3"'),
  "Voice response must use browser-friendly MP3 audio.");
assert.ok(edge.includes('"/auth/v1/user"'),
  "Server must validate the caller's Supabase access token.");
assert.ok(edge.includes("MAX_TEXT_CHARS = 3000") && edge.includes("RATE_LIMIT = 4"),
  "Voice synthesis must enforce request-size and per-user rate limits.");
assert.ok(edge.includes('"Content-Type": "application/octet-stream"'),
  "Voice endpoint must return octet-stream so Supabase FunctionsClient parses a Blob.");
assert.ok(edge.includes('"Cache-Control": "no-store, private"'),
  "Generated learner audio must not be cached by shared HTTP caches.");
assert.ok(!/CLOUDFLARE_AI_API_TOKEN\s*=\s*["'][^"']+["']/.test(edge),
  "No Cloudflare secret may be embedded in source.");

assert.ok(workflow.includes("node scripts/test-ask-message-actions.mjs"),
  "Release CI must run the Ask message actions regression check.");
assert.ok(workflow.includes("deno check --no-config supabase/functions/ask-voice/index.ts"),
  "Release CI must type-check the voice Edge Function.");

console.log("Ask message actions, voice mapping, authentication, limits and cache controls passed.");
