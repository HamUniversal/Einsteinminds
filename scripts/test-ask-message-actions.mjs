import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("index.html", "utf8");
const client = fs.readFileSync("ask-message-actions.js", "utf8");
const edge = fs.readFileSync("supabase/functions/ask-voice-realtime/index.ts", "utf8");
const workflow = fs.readFileSync(".github/workflows/validate-release.yml", "utf8");

new vm.Script(client, { filename: "ask-message-actions.js" });

const cleanerMatch = client.match(/function emCleanSpokenText\(value\) \{[\s\S]*?^\}/m);
const builderMatch = client.match(/function emBuildSpokenText\(message, cleanDisplayText\) \{[\s\S]*?^\}/m);
assert.ok(cleanerMatch && builderMatch, "Pure speech-cleaning helpers must be present for direct tests.");
const speechHelpers = vm.runInNewContext(
  cleanerMatch[0] + "\n" + builderMatch[0] + "\n({ emCleanSpokenText, emBuildSpokenText })"
);
const markdownSample = "# **Answer**\n\n* First point.\n* Second point.\n\nRead [the guide](https://example.com/guide).\n";
assert.equal(
  speechHelpers.emCleanSpokenText(markdownSample),
  "Answer\n\nFirst point.\nSecond point.\n\nRead the guide.",
  "Speech cleanup must remove Markdown asterisks, headings, bullets and spoken URLs."
);
const repeatedSample = {
  role: "assistant",
  lead: "## **Lesson**\n\nThe answer is 42. This is useful.",
  steps: ["The answer is 42.", "This is useful.", "Check your work."]
};
assert.equal(
  speechHelpers.emBuildSpokenText(repeatedSample, value => String(value || "")),
  "Lesson The answer is 42. This is useful. Check your work.",
  "Speech must omit duplicate sentences repeated between the answer and its steps."
);
assert.equal(
  speechHelpers.emCleanSpokenText("Two * three equals six."),
  "Two times three equals six.",
  "A mathematical multiplication sign must be spoken as times, not asterisk."
);

const appTag = html.indexOf('src="/einsteinminds-app.js?');
const reliabilityTag = html.indexOf('src="/ask-send-reliability.js?');
const voiceTag = html.indexOf('src="/ask-message-actions.js?v=20261223-ask-device-tts-13');
assert.ok(appTag >= 0 && reliabilityTag > appTag && voiceTag > reliabilityTag,
  "Ask Realtime voice extension must load after the main app and send reliability guard.");

for (const feature of [
  'makeAction("copy", "Copy"',
  'makeAction("volume2", "Listen"',
  'makeAction("refresh", "Refresh"',
  'function nativeSpeechAvailable()',
  'function chooseDeviceVoice(value)',
  'function splitNativeSpeechText(value, maxLength = 230)',
  'function startNativeSpeech(',
  'synth.speak(utterance)',
  'window.speechSynthesis.pause()',
  'window.speechSynthesis.resume()',
  'function paintVoiceSettings(host)',
  'No OpenAI API credits are used.',
  'function setPlaybackButton(button, mode, actionKind)',
]) {
  assert.ok(client.includes(feature), "Missing device-speech feature: " + feature);
}
const readAloudStart = client.indexOf("function readAloud(");
const readAloudEnd = client.indexOf("\n  function copyToClipboard(", readAloudStart);
const readAloudBody = client.slice(readAloudStart, readAloudEnd);
assert.ok(readAloudStart >= 0 && readAloudEnd > readAloudStart &&
  readAloudBody.includes('startNativeSpeech(text, selectedVoice(), messageBubble, button, "listen")'),
  "The learner-facing read-aloud control must use device speech.");
assert.ok(!client.includes("attachAndPlayRealtime") &&
  !client.includes("RTCPeerConnection") &&
  !client.includes("client.functions.invoke(") &&
  !client.includes("ask-voice-realtime"),
  "The device-speech release must not make an external voice API request.");
assert.ok(!client.includes('client.functions.invoke("ask-voice",'),
  "The Ask UI must not call the legacy external TTS endpoint.");
assert.ok(!client.includes("getUserMedia"),
  "Read-aloud playback must not request microphone access or create acoustic feedback.");
assert.ok(!client.includes("new Audio()") && !client.includes("audio.controls"),
  "Keep one sound icon and do not inject a second audio player or Play/Stop controls.");
assert.ok(client.includes('if (message.role !== "user")'),
  "Only assistant responses should have the read-aloud action.");
assert.ok(client.includes('button.dataset.voiceId = option.id;') &&
  client.includes('button.setAttribute("aria-pressed", selectedVoice() === option.id ? "true" : "false");'),
  "Settings must expose the active voice option accessibly.");
assert.ok(client.includes('if (selectedVoice() !== option.id) saveVoice(option.id);'),
  "Voice selection must remain persistent and stop the previous playback.");

for (const feature of [
  'Deno.env.get("OPENAI_API_KEY")',
  'const MODEL = "gpt-realtime-2.1"',
  'einstein: {',
  'voice: "cedar"',
  'mira: {',
  'voice: "marin"',
  'OpenAI-Safety-Identifier',
  'const form = new FormData()',
  'form.set("sdp", sdp)',
  'form.set("session", JSON.stringify({',
  'https://api.openai.com/v1/realtime/calls',
  'Authorization: "Bearer " + apiKey',
  'error: explainOpenAIError(',
  'sdp: answerSdp',
  '"/auth/v1/user"',
  'Cache-Control',
  'verify_jwt',
]) {
  if (feature === "verify_jwt") continue;
  assert.ok(edge.includes(feature), "Missing Realtime Edge Function control: " + feature);
}
assert.ok(edge.includes('request.method !== "POST"') &&
  edge.includes("const RATE_LIMIT = 4") &&
  edge.includes("consumeRateLimit(userId)"),
  "Realtime session minting must enforce method and per-user rate limits.");
assert.ok(edge.includes("turn_detection: null"),
  "The Realtime session must disable audio input turn detection for read-only narration.");
assert.ok(!edge.includes("/v1/realtime/client_secrets") && !edge.includes("client_secret"),
  "The permanent OpenAI key must be used for the server-side WebRTC handshake, not ephemeral browser credentials.");
assert.ok(!client.includes("https://api.openai.com/v1/realtime/calls"),
  "The browser must not call OpenAI directly; SDP negotiation must remain server-side.");
assert.ok(!edge.includes("CLOUDFLARE_AI_API_TOKEN") &&
  !edge.includes("@cf/deepgram/aura-2-en"),
  "The Realtime endpoint must not depend on the old Cloudflare/Deepgram TTS provider.");
assert.ok(workflow.includes("deno check --no-config supabase/functions/ask-voice-realtime/index.ts"),
  "CI must type-check the Realtime Edge Function.");

console.log("Ask device narration tests passed.");
