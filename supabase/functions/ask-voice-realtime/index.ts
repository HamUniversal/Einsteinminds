// Einstein Minds Ask read-aloud: authenticated OpenAI Realtime client-secret minting.
// The permanent OpenAI key never leaves this function. Browsers receive only a short-lived Realtime credential.
const ALLOWED_ORIGINS = new Set([
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
]);

const MODEL = "gpt-realtime-2.1";
const VOICES: Record<string, { voice: string; instructions: string }> = {
  einstein: {
    voice: "cedar",
    instructions: "You are Einstein Minds' adult male educator voice. Speak in clear, natural General American English with a warm, composed, lower-mid register and confident but friendly delivery. Use measured conversational pacing and crisp articulation. Avoid theatrical delivery, exaggerated emphasis, singing, whispering, or robotic cadence. Read-aloud only: do not add background sounds, other speakers, greetings, or sign-offs.",
  },
  mira: {
    voice: "marin",
    instructions: "You are Mira, Einstein Minds' adult female educator voice. Speak in clear, natural British English with a gentle, warm, lightly sweet and reassuring delivery. Use natural British pronunciation, smooth articulation, and comfortable conversational pacing. Keep the voice adult, friendly, and expressive without sounding childish or theatrical. Read-aloud only: do not add background sounds, other speakers, greetings, or sign-offs.",
  },
};

const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 4;
const rateBuckets = new Map<string, number[]>();
const UPSTREAM_TIMEOUT_MS = 12_000;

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
      "Cache-Control": "no-store, private",
    },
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

async function safetyIdentifier(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("einsteinminds:" + userId),
  );
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request: Request): Promise<Response> => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, origin);
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "This origin is not allowed to request voice playback." }, 403, origin);
  }

  const authorization = request.headers.get("Authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(\S+)$/i);
  if (!tokenMatch) {
    return jsonResponse({ error: "Sign in to use voice playback." }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (!supabaseUrl || !anonKey) {
    return jsonResponse({ error: "Secure voice playback is not configured." }, 503, origin);
  }

  let userId = "";
  try {
    const authResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: {
        apikey: anonKey,
        Authorization: "Bearer " + tokenMatch[1],
      },
      redirect: "error",
    });
    if (!authResponse.ok) {
      return jsonResponse({ error: "Your session has expired. Please sign in again." }, 401, origin);
    }
    const user = await authResponse.json();
    userId = typeof user?.id === "string" ? user.id : "";
  } catch {
    return jsonResponse({ error: "Your session could not be verified. Please try again." }, 401, origin);
  }
  if (!userId) {
    return jsonResponse({ error: "A valid learner session is required." }, 401, origin);
  }

  let payload: Record<string, unknown>;
  try {
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 2_000) {
      return jsonResponse({ error: "The voice request is too large." }, 413, origin);
    }
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "The voice request could not be read." }, 400, origin);
  }

  const voiceId = typeof payload.voice === "string" ? payload.voice : "";
  const voice = VOICES[voiceId];
  if (!voice) {
    return jsonResponse({ error: "Choose an available Einstein Minds voice." }, 400, origin);
  }
  if (!consumeRateLimit(userId)) {
    return jsonResponse({ error: "Please wait before starting another voice session." }, 429, origin, {
      "Retry-After": "60",
    });
  }

  const apiKey = Deno.env.get("OPENAI_API_KEY") || "";
  if (!apiKey.trim()) {
    return jsonResponse({ error: "OpenAI Realtime voice is not configured." }, 503, origin);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const identifier = await safetyIdentifier(userId);
    const upstream = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": identifier,
      },
      body: JSON.stringify({
        expires_after: {
          anchor: "created_at",
          seconds: 60,
        },
        session: {
          type: "realtime",
          model: MODEL,
          output_modalities: ["audio"],
          instructions: voice.instructions,
          audio: {
            input: {
              turn_detection: null,
            },
            output: {
              voice: voice.voice,
              speed: 1,
            },
          },
        },
      }),
      redirect: "error",
      signal: controller.signal,
    });

    if (!upstream.ok) {
      const retryAfter = upstream.headers.get("Retry-After");
      console.warn("Ask Realtime client-secret creation was rejected.", {
        http_status: upstream.status,
      });
      if (upstream.status === 429) {
        return jsonResponse({ error: "The OpenAI voice service is busy. Please try again shortly." }, 429, origin, {
          "Retry-After": retryAfter || "10",
        });
      }
      if (upstream.status >= 500) {
        return jsonResponse({ error: "OpenAI voice is temporarily unavailable. Please try again." }, 503, origin);
      }
      return jsonResponse({
        error: "OpenAI voice access was not accepted. Check the API project's Realtime permission and usage access.",
      }, 502, origin);
    }

    let result: Record<string, unknown>;
    try {
      result = await upstream.json();
    } catch {
      console.warn("Ask Realtime returned an unreadable client-secret response.");
      return jsonResponse({ error: "OpenAI returned an unreadable voice session. Please try again." }, 502, origin);
    }

    const clientSecret = typeof result.value === "string" ? result.value : "";
    const expiresAt = typeof result.expires_at === "number" ? result.expires_at : null;
    if (!clientSecret || !expiresAt) {
      console.warn("Ask Realtime returned an incomplete client-secret response.");
      return jsonResponse({ error: "OpenAI did not return a usable voice session. Please try again." }, 502, origin);
    }

    // Only the short-lived Realtime credential is returned. The permanent API key is never exposed.
    return jsonResponse({
      client_secret: clientSecret,
      expires_at: expiresAt,
      model: MODEL,
      voice: voice.voice,
    }, 200, origin);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.warn("Ask Realtime client-secret request failed.", {
      timed_out: timedOut,
      reason: timedOut ? "provider_timeout" : "provider_request_failed",
    });
    return jsonResponse({
      error: timedOut
        ? "Preparing the OpenAI voice session took too long. Please try again."
        : "OpenAI voice is temporarily unavailable. Please try again.",
    }, 503, origin);
  } finally {
    clearTimeout(timeout);
  }
});
