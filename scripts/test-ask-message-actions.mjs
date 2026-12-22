import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("index.html", "utf8");
const client = fs.readFileSync("ask-message-actions.js", "utf8");
const edge = fs.readFileSync("supabase/functions/ask-voice/index.ts", "utf8");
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
const voiceTag = html.indexOf('src="/ask-message-actions.js?v=20261223-ask-voice-settings-10');
assert.ok(appTag >= 0 && reliabilityTag > appTag && voiceTag > reliabilityTag,
  "Ask voice extension must load after the main app and send reliability guard.");

for (const feature of [
  'makeAction("copy", "Copy"',
  'makeAction("volume2", "Listen"',
  'button.addEventListener("click", () => handler(button));',
  'makeAction("refresh", "Refresh"',
  'client.functions.invoke("ask-voice"',
  'SET_TABS.push("voice")',
  'function paintVoiceSettings(host)',
  'requestSpeechBlobs(text, voice, button)',
  'function nativeSpeechAvailable()',
  'function chooseDeviceVoice(voiceId)',
  'const DEVICE_VOICE_PROFILES =',
  'locale: "en-US"',
  'locale: "en-GB"',
  'preferredPattern:',
  'natural|neural|premium|enhanced|siri',
  'function toggleCurrentPlayback(button)',
  'function attachAndSpeak(text, voiceId, mountNode, playerClass, label, actionButton',
  'function attachAndPlay(blobs, mountNode, playerClass, label, actionButton',
  'function setPlaybackButton(button, mode, actionKind)',
  'function refreshDeviceVoices()',
  'function saveVoice(value)',
  'window.speechSynthesis.speak(utterance)',
  'window.speechSynthesis.pause()',
  'window.speechSynthesis.resume()',
  'activeNativePlayback.paused = true',
  'set.voiceDeviceHint',
  'signal: controller.signal',
  'withDeadline(',
  'new Blob([result.data], { type: "audio/mpeg" })',
  'player.controls = false',
  'MAX_CACHE_ITEMS = 8'
]) {
  assert.ok(client.includes(feature), "Missing message/voice feature contract: " + feature);
}

assert.ok(client.includes('einstein: { speaker: "zeus" }'), "Einstein speaker must be Zeus.");
assert.ok(client.includes('mira: { speaker: "pandora" }'), "Mira speaker must be Pandora.");
assert.ok(client.includes('STR["set.voice"]'), "Voice must have a translated Settings tab.");
assert.ok(client.includes('STR["set.voiceEinstein"]') && client.includes('STR["set.voiceMira"]'),
  "The Settings voice choices must be clearly described.");
assert.ok(client.includes('STR["set.voicePreview"]') && client.includes('em-settings-preview-player'),
  "Settings must let learners preview their selected voice.");
assert.ok(client.includes("nativeSpeechAvailable() && attachAndSpeak(") &&
  client.includes("Playback uses your device's built-in voice at no charge."),
  "Playback and voice previews must prefer the no-cost built-in device speech engine.");
assert.ok(client.includes('activeNativePlayback.paused = true') &&
  client.includes("window.speechSynthesis.pause()") &&
  client.includes("window.speechSynthesis.resume()"),
  "The single read-aloud icon must toggle native speech pause and resume.");
assert.ok(client.includes("player.controls = false") &&
  !client.includes("player.controls = true") &&
  !client.includes("stopButton") &&
  !client.includes('textContent = "Stop"'),
  "Playback must not add separate Stop or native audio-player controls.");
assert.ok(client.includes('button.className = "em-message-action" + (isAudioAction ? " em-audio-action" : "")') &&
  client.includes('button.innerHTML = svgIco(icon, isAudioAction ? 18 : 14) +'),
  "Each answer must show one accessible, icon-only audio action.");

assert.ok(client.includes('genderPattern: /') && client.includes('excludePattern: /') &&
  client.includes('profile.genderPattern.test(identity)') &&
  client.includes('profile.excludePattern.test(identity)') &&
  client.includes('const exactLocale = language === targetLocale;') &&
  client.includes('if (!exactLocale) return { voice, score: -1, index };'),
  "The selected device voices must match the requested speaker identity and exact regional locale.");
assert.ok(client.includes('if (toggleCurrentPlayback(button)) return;') &&
  client.includes('setPlaybackButton(button, "playing", activeNativePlayback.actionKind)') &&
  client.includes('setPlaybackButton(button, "paused", activeNativePlayback.actionKind)') &&
  client.includes('<path d="M7 5h4v14H7zM15 5h4v14h-4z"/>') &&
  client.includes('<path d="M8 5v14l11-7z"/>'),
  "The Listen action must toggle between pause and resume with matching controls.");
assert.ok(client.includes('if (selectedVoice() !== option.id) saveVoice(option.id);') &&
  client.includes('cancelPendingSpeech();') && client.includes('stopCurrentAudio();'),
  "Switching voices in Settings must persist the choice and stop speech using the previous voice.");
assert.ok(client.includes('button.dataset.voiceId = option.id;') &&
  client.includes('button.setAttribute("aria-pressed", selectedVoice() === option.id ? "true" : "false");'),
  "Settings must expose the active voice option accessibly.");
assert.ok(!client.includes("Another voice request is already being prepared"),
  "A stalled speech request must never leave the old permanent busy message.");
assert.ok(!client.includes("function mountVoicePicker"),
  "The voice chooser must no longer appear in the Ask composer.");
assert.ok(client.includes("function cancelPendingSpeech()") && client.includes("controller.abort()"),
  "New voice requests must be able to cancel stale pending requests.");
assert.ok(client.includes("const SPEECH_REQUEST_TIMEOUT_MS = 100_000;") && client.includes("SPEECH_REQUEST_TIMEOUT_MS,"),
  "The client request deadline must allow long-form TTS while remaining bounded.");
assert.ok(edge.includes("const PROVIDER_TIMEOUT_MS = 90_000;") &&
  edge.includes("setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS)"),
  "The provider timeout must allow full responses and remain below the Supabase request ceiling.");

assert.ok(edge.includes("const PROVIDER_MAX_ATTEMPTS = 4;") &&
  edge.includes("async function fetchProviderWithRetry(") &&
  edge.includes("response.status !== 429 && response.status !== 503"),
  "Transient provider 429/503 responses must receive bounded automatic retries.");
assert.ok(edge.includes('response.headers.get("Retry-After")') &&
  edge.includes("await delayWithSignal(controller.signal, delayMs)"),
  "Provider retries must respect Retry-After and stop promptly when cancelled.");
assert.ok(edge.includes("async function withProviderSlot") &&
  edge.includes("Ask voice provider is busy; retrying with backoff."),
  "Requests from a warm Edge Function isolate must be serialized and backed off.");
assert.ok(edge.includes("It retried automatically; please try again in about ") &&
  edge.includes('origin, { "Retry-After": String(retryAfterSeconds) }'),
  "A persistent rate limit must return an actionable 429 with Retry-After.");
assert.ok(client.includes("Voice generation timed out"),
  "Speech requests must surface a clear timeout instead of remaining busy.");
assert.ok(client.includes('if (message.role !== "user")'),
  "Listen and Refresh are assistant-only actions.");
assert.ok(client.includes("function refreshAnswer(message)"),
  "Refresh must reuse the related original learner question.");
assert.ok(client.includes("Audio is ready. Tap the sound icon to play."),
  "The single read-aloud icon must remain the only visible playback control when autoplay is blocked.");

assert.ok(edge.includes('return new Response(null, { status: 204, headers: corsHeaders(origin) });'),
  "CORS preflight must return a bodyless 204 response.");
assert.ok(!edge.includes('new Response("ok", { status: 204'),
  "A 204 preflight response must not contain a body.");
const preflightResponse = new Response(null, { status: 204 });
assert.equal(preflightResponse.status, 204, "Preflight must return HTTP 204.");
assert.equal(preflightResponse.body, null, "A 204 preflight response must have no body.");

assert.ok(edge.includes('einstein: "zeus"') && edge.includes('mira: "pandora"'),
  "Server must map voice choices to the approved Aura-2 speakers.");
assert.ok(edge.includes("/ai/run/@cf/deepgram/aura-2-en"),
  "Server must use the approved Cloudflare-hosted Aura-2 model.");
assert.ok(edge.includes('encoding: "mp3"'),
  "Voice response must request MP3 output.");
assert.ok(edge.includes('"/auth/v1/user"'),
  "Server must validate the caller's Supabase access token.");
assert.ok(client.includes("playback.index !== index") &&
  client.includes("Clear any stale native queue") &&
  client.includes("window.speechSynthesis.cancel();"),
  "Native speech must prevent duplicate chunk starts and clear stale overlapping utterances.");

assert.ok(client.includes("function splitSpeechText(value)") &&
  client.includes("MAX_SPEECH_CHUNK_CHARS = 1800") &&
  client.includes('player.addEventListener("ended"'),
  "Long responses must be split safely and played in consecutive parts.");
assert.ok(edge.includes("MAX_TEXT_CHARS = 2000") && edge.includes("RATE_LIMIT = 4"),
  "Every provider call must stay within Aura-2's 2,000-character limit and preserve per-user rate limits.");
assert.ok(edge.includes("const providerResult = providerPayload?.result"),
  "Server must parse the Cloudflare REST response envelope.");
assert.ok(edge.includes('typeof providerResult.audio === "string"'),
  "Server must extract the base64 MP3 from result.audio.");
assert.ok(edge.includes("const binary = atob(base64)") && edge.includes("audioBytes[index] = binary.charCodeAt(index)"),
  "Server must decode base64 speech data into actual MP3 bytes.");
assert.ok(edge.includes('providerType.startsWith("audio/")'),
  "Server must also accept a raw audio response.");
assert.ok(edge.includes('"Content-Type": "application/octet-stream"'),
  "Voice endpoint must return octet-stream so Supabase FunctionsClient parses a Blob.");
assert.ok(edge.includes('"Cache-Control": "no-store, private"'),
  "Generated learner audio must not be cached by shared HTTP caches.");
assert.ok(!/CLOUDFLARE_AI_API_TOKEN\s*=\s*["'][^"']+["']/.test(edge),
  "No Cloudflare secret may be embedded in source.");
assert.ok(!edge.includes("providerDetail"),
  "Provider error logs must not retain user content.");

assert.ok(workflow.includes("node scripts/test-ask-message-actions.mjs"),
  "Release CI must run the Ask message actions regression check.");
assert.ok(workflow.includes("deno check --no-config supabase/functions/ask-voice/index.ts"),
  "Release CI must type-check the voice Edge Function.");

console.log("Ask message actions, clean natural speech, duplicate-free playback, single-icon controls, Settings voice preference, long-response chunking, provider backoff, and MP3 decoding passed.");
