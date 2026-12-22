// Einstein Minds Ask voice playback.
// Authenticated, on-demand Deepgram Aura-2 speech via the existing Cloudflare Workers AI account.
const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);

const VOICES: Record<string, string> = {
  einstein: "zeus",   // Adult masculine, deep American English.
  mira: "pandora",    // Adult feminine, British English; gentle and melodic.
};

const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 4;
const MAX_TEXT_CHARS = 2000;
// Aura-2 synthesis for a full Tutor answer can take longer than a short Settings preview.
// Keep below Supabase's 150s request idle limit on Free projects.
const PROVIDER_TIMEOUT_MS = 90_000;
const PROVIDER_MAX_ATTEMPTS = 4;
const PROVIDER_RETRY_BASE_MS = 1_000;
const PROVIDER_RETRY_MAX_WAIT_MS = 15_000;
let providerQueue: Promise<void> = Promise.resolve();
const rateBuckets = new Map<string, number[]>();

function corsHeaders(origin: string | null): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin)
      ? origin
      : "https://einsteinminds.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  origin: string | null,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      ...extraHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function readRetryAfterMs(response: Response): number | null {
  const value = response.headers.get("Retry-After");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1_000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

function delayWithSignal(signal: AbortSignal, delayMs: number): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

// Keep calls from one warm isolate serialized; bounded backoff also covers
// rate limits shared across independently scaled isolates.
async function withProviderSlot<T>(work: () => Promise<T>): Promise<T> {
  const previous = providerQueue;
  let release!: () => void;
  providerQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    return await work();
  } finally {
    release();
  }
}

async function fetchProviderWithRetry(
  url: string,
  init: RequestInit,
  controller: AbortController,
): Promise<Response> {
  return await withProviderSlot(async () => {
    for (let attempt = 0; attempt < PROVIDER_MAX_ATTEMPTS; attempt++) {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (response.status !== 429 && response.status !== 503) return response;
      if (attempt === PROVIDER_MAX_ATTEMPTS - 1) return response;

      const providerDelayMs = readRetryAfterMs(response);
      if (providerDelayMs !== null && providerDelayMs > PROVIDER_RETRY_MAX_WAIT_MS) return response;

      const exponentialDelayMs = Math.min(
        PROVIDER_RETRY_BASE_MS * (2 ** attempt),
        8_000,
      );
      const delayMs = Math.max(providerDelayMs ?? 0, exponentialDelayMs) +
        Math.floor(Math.random() * 250);

      console.warn("Ask voice provider is busy; retrying with backoff.", {
        http_status: response.status,
        attempt: attempt + 1,
        retry_delay_ms: delayMs,
      });
      try { await response.body?.cancel(); } catch (_) {}
      await delayWithSignal(controller.signal, delayMs);
    }
    throw new Error("Speech provider retry loop ended unexpectedly.");
  });
}

function consumeRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(userId) || []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    rateBuckets.set(userId, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(userId, recent);
  if (rateBuckets.size > 10_000) {
    for (const [key, times] of rateBuckets) {
      if (!times.some((time) => now - time < RATE_WINDOW_MS)) rateBuckets.delete(key);
    }
  }
  return true;
}

function cleanSpeechText(value: string): string {
  return value
    .replace(new RegExp("\\x60\\x60\\x60[\\s\\S]*?\\x60\\x60\\x60", "g"), " Code block omitted. ")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\x60*_#>]/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

Deno.serve(async (request: Request): Promise<Response> => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, origin);
  }

  const authorization = request.headers.get("Authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(\S+)$/i);
  if (!tokenMatch) {
    return jsonResponse({ error: "Sign in to use voice playback." }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (!supabaseUrl || !anonKey) {
    return jsonResponse({ error: "Voice playback is not configured." }, 503, origin);
  }

  // Independently validate the caller's access token. The Edge Function gateway also requires JWTs.
  let userId = "";
  try {
    const authResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + tokenMatch[1] },
      redirect: "error",
    });
    if (!authResponse.ok) return jsonResponse({ error: "Your session has expired. Please sign in again." }, 401, origin);
    const user = await authResponse.json();
    userId = typeof user?.id === "string" ? user.id : "";
  } catch {
    return jsonResponse({ error: "Your session could not be verified. Please try again." }, 401, origin);
  }
  if (!userId) return jsonResponse({ error: "A valid learner session is required." }, 401, origin);

  let payload: Record<string, unknown>;
  try {
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 20_000) return jsonResponse({ error: "The speech request is too large." }, 413, origin);
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "The speech request could not be read." }, 400, origin);
  }

  const voice = typeof payload.voice === "string" ? payload.voice : "";
  const speaker = VOICES[voice];
  if (!speaker) return jsonResponse({ error: "Choose one of the available Einstein voices." }, 400, origin);

  const rawText = typeof payload.text === "string" ? payload.text : "";
  const text = cleanSpeechText(rawText);
  if (!text) return jsonResponse({ error: "There is no text to read aloud." }, 400, origin);
  if (text.length > MAX_TEXT_CHARS) {
    return jsonResponse({ error: "This response is too long to play at once. Select a shorter section." }, 413, origin);
  }

  if (!consumeRateLimit(userId)) {
    return jsonResponse({ error: "Please wait a moment before requesting more audio." }, 429, origin);
  }

  const accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID") || "";
  const apiToken = Deno.env.get("CLOUDFLARE_AI_API_TOKEN") || "";
  if (!accountId || !apiToken) {
    return jsonResponse({ error: "Voice playback is temporarily unavailable." }, 503, origin);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const providerUrl =
      "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) +
      "/ai/run/@cf/deepgram/aura-2-en";
    const upstream = await fetchProviderWithRetry(
      providerUrl,
      {
        method: "POST",
        headers: { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" },
        body: JSON.stringify({ text, speaker, encoding: "mp3" }),
        redirect: "error",
      },
      controller,
    );

    if (!upstream.ok) {
      let providerPayload: any = null;
      try { providerPayload = await upstream.clone().json(); } catch (_) {}
      const providerCode = typeof providerPayload?.err_code === "string"
        ? providerPayload.err_code
        : Array.isArray(providerPayload?.errors) && providerPayload.errors[0]?.code !== undefined
        ? String(providerPayload.errors[0].code)
        : "";
      const providerRequestId = typeof providerPayload?.request_id === "string"
        ? providerPayload.request_id
        : "";
      const retryAfterMs = readRetryAfterMs(upstream);
      const retryAfterSeconds = retryAfterMs === null
        ? 8
        : Math.max(1, Math.ceil(retryAfterMs / 1_000));

      console.warn("Ask voice provider rejected synthesis after automatic retries.", {
        http_status: upstream.status,
        provider_code: providerCode || undefined,
        provider_request_id: providerRequestId || undefined,
        retry_after_seconds: upstream.status === 429 ? retryAfterSeconds : undefined,
      });

      if (upstream.status === 429) {
        return jsonResponse({
          error: "The voice service is busy. It retried automatically; please try again in about " +
            retryAfterSeconds + " seconds.",
        }, 429, origin, { "Retry-After": String(retryAfterSeconds) });
      }
      if (upstream.status === 503) {
        return jsonResponse({
          error: "The voice service is temporarily at capacity. Please retry shortly.",
        }, 503, origin, retryAfterMs === null ? {} : {
          "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1_000))),
        });
      }
      return jsonResponse({ error: "Speech generation could not be completed. Please try again." }, 502, origin);
    }

    // Cloudflare's REST API returns TTS as JSON containing base64 MP3 data
    // (result.audio or, for some model responses, result itself).
    // A raw audio response is also accepted for forward compatibility.
    const providerType = (upstream.headers.get("Content-Type") || "").toLowerCase();
    let audioBytes: Uint8Array;
    if (providerType.startsWith("audio/")) {
      audioBytes = new Uint8Array(await upstream.arrayBuffer());
    } else {
      let providerPayload: any;
      try {
        providerPayload = await upstream.json();
      } catch {
        console.warn("Ask voice provider returned an unreadable response format.", { providerType });
        return jsonResponse({ error: "Speech generation returned an unreadable audio response." }, 502, origin);
      }

      const providerResult = providerPayload?.result;
      const encodedAudio = typeof providerResult === "string"
        ? providerResult
        : providerResult && typeof providerResult.audio === "string"
        ? providerResult.audio
        : typeof providerPayload?.audio === "string"
        ? providerPayload.audio
        : "";

      if (!encodedAudio || providerPayload?.success === false) {
        const providerErrors = Array.isArray(providerPayload?.errors)
          ? providerPayload.errors.slice(0, 3)
          : [];
        console.warn("Ask voice provider response did not include audio.", {
          providerErrors,
        });
        return jsonResponse({ error: "Speech generation did not return audio. Please try again." }, 502, origin);
      }

      try {
        const base64 = encodedAudio
          .replace(/^data:audio\/[^;]+;base64,/i, "")
          .replace(/\s+/g, "");
        const binary = atob(base64);
        audioBytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) {
          audioBytes[index] = binary.charCodeAt(index);
        }
      } catch {
        console.warn("Ask voice provider returned malformed base64 audio.");
        return jsonResponse({ error: "Speech generation returned invalid audio data." }, 502, origin);
      }
    }

    if (!audioBytes.length) {
      console.warn("Ask voice provider returned an empty audio payload.");
      return jsonResponse({ error: "Speech generation returned an empty audio file." }, 502, origin);
    }

    const audioBuffer = new ArrayBuffer(audioBytes.byteLength);
    new Uint8Array(audioBuffer).set(audioBytes);
    return new Response(audioBuffer, {
      status: 200,
      headers: {
        ...corsHeaders(origin),
        // Supabase FunctionsClient reads octet-stream as a Blob; the browser retags it as MP3.
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store, private",
        "Content-Disposition": "inline; filename=einstein-voice.mp3",
      },
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.warn("Ask voice synthesis failed.", {
      timed_out: timedOut,
      reason: timedOut ? "provider_timeout" : "provider_request_failed",
    });
    return jsonResponse({
      error: timedOut
        ? "Speech generation took too long. Please try again."
        : "Speech generation is temporarily unavailable. Please try again.",
    }, 502, origin);
  } finally {
    clearTimeout(timeout);
  }
});
