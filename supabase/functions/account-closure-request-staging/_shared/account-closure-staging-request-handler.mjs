/**
 * Staging-only account-closure request intake.
 *
 * This adapter creates an idempotent request record for synthetic test
 * identities only, then starts the staging-only outbox worker. It does not
 * freeze accounts, contact providers, delete Auth users, or issue receipts.
 */
const STAGING_PROJECT_REF = "ndbqwonnbxhrcgzhnulb";
const MAX_BODY_BYTES = 2048;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{16,200}$/;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function projectRef(url) {
  try {
    const hostname = new URL(url).hostname;
    const match = hostname.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function allowedOrigin(origin) {
  if (!origin) return true;
  if (origin === "https://einsteinminds.com" ||
      origin === "https://www.einsteinminds.com" ||
      origin === "http://localhost:8888" ||
      origin === "http://127.0.0.1:8888") return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" &&
      !parsed.port &&
      parsed.hostname.endsWith(".hostingersite.com");
  } catch {
    return false;
  }
}

function responseHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && allowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: responseHeaders(origin),
  });
}

function publishableKey(env) {
  const anon = env("SUPABASE_ANON_KEY");
  if (typeof anon === "string" && anon) return anon;
  try {
    const keys = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : "";
  } catch {
    return "";
  }
}

async function readBodyWithinLimit(request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // The oversized request is already being rejected.
        }
        throw new Error("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore lock cleanup errors while rejecting a malformed request.
    }
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) throw new Error("crypto_unavailable");
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createAccountClosureStagingRequestHandler(dependencies = {}) {
  const env = typeof dependencies.env === "function" ? dependencies.env : () => undefined;
  const createAuthClient = dependencies.createAuthClient;
  const createAdminClient = dependencies.createAdminClient;

  return async function handleAccountClosureStagingRequest(request) {
    const origin = request.headers.get("Origin");
    if (!allowedOrigin(origin)) return reply({ error: "origin_not_allowed" }, 403, origin);
    if (request.method === "OPTIONS") return new Response("ok", { status: 200, headers: responseHeaders(origin) });
    if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405, origin);

    const url = env("SUPABASE_URL") || "";
    let localCiAllowed = false;
    try {
      const parsedUrl = new URL(url);
      localCiAllowed = env("R42_ALLOW_LOCAL_TEST") === "true"
        && parsedUrl.protocol === "http:"
        && ["127.0.0.1", "localhost", "kong"].includes(parsedUrl.hostname);
    } catch {
      localCiAllowed = false;
    }
    if (projectRef(url) !== STAGING_PROJECT_REF && !localCiAllowed) {
      return reply({ error: "staging_only" }, 404, origin);
    }

    const anonKey = publishableKey(env);
    const serviceRoleKey = env("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !anonKey || !serviceRoleKey ||
        typeof createAuthClient !== "function" ||
        typeof createAdminClient !== "function") {
      return reply({ error: "service_not_configured" }, 503, origin);
    }

    const authorization = request.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(\S+)$/i);
    if (!tokenMatch || tokenMatch[1].length > 8192) {
      return reply({ error: "authentication_required" }, 401, origin);
    }

    const idempotencyKey = request.headers.get("Idempotency-Key") || "";
    if (!IDEMPOTENCY_KEY.test(idempotencyKey)) {
      return reply({ error: "valid_idempotency_key_required" }, 400, origin);
    }

    const contentType = request.headers.get("Content-Type") || "";
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
      return reply({ error: "application_json_required" }, 415, origin);
    }

    let body;
    try {
      const declaredLength = Number(request.headers.get("Content-Length") || "0");
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        return reply({ error: "request_too_large" }, 413, origin);
      }
      body = JSON.parse(await readBodyWithinLimit(request));
    } catch (error) {
      if (error?.message === "request_too_large") {
        return reply({ error: "request_too_large" }, 413, origin);
      }
      return reply({ error: "invalid_json" }, 400, origin);
    }

    if (!isRecord(body) || Object.keys(body).length !== 1 || body.action !== "request") {
      return reply({ error: "unsupported_request" }, 400, origin);
    }

    let authClient;
    let adminClient;
    try {
      authClient = createAuthClient(url, anonKey);
      adminClient = createAdminClient(url, serviceRoleKey);
    } catch {
      return reply({ error: "service_not_configured" }, 503, origin);
    }

    let user;
    try {
      const authResult = await authClient.auth.getUser(tokenMatch[1]);
      if (authResult?.error || !authResult?.data?.user) {
        return reply({ error: "authentication_failed" }, 401, origin);
      }
      user = authResult.data.user;
    } catch {
      return reply({ error: "authentication_failed" }, 401, origin);
    }

    // Reserved .invalid identities are used only by synthetic staging fixtures.
    // No caller-supplied user ID, email, subject reference, or closure ID is trusted.
    const email = typeof user.email === "string" ? user.email.toLowerCase() : "";
    if (!email.endsWith("@example.invalid") || !user.email_confirmed_at ||
        typeof user.id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)) {
      return reply({ error: "synthetic_staging_identity_required" }, 403, origin);
    }

    try {
      const idempotencyHash = await sha256Hex(idempotencyKey);
      const result = await adminClient.rpc("create_account_closure_request_v1", {
        p_auth_user_id: user.id,
        p_idempotency_key_hash: idempotencyHash,
      });
      if (result?.error) {
        const message = String(result.error.message || "");
        if (message.includes("another_closure_request_is_open")) {
          return reply({ error: "another_closure_request_is_open" }, 409, origin);
        }
        return reply({ error: "closure_request_unavailable" }, 503, origin);
      }
      const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
      if (!isRecord(row) ||
          typeof row.closure_id !== "string" ||
          typeof row.subject_ref !== "string" ||
          row.lifecycle_state !== "requested" ||
          !Number.isInteger(Number(row.lifecycle_version))) {
        return reply({ error: "closure_request_result_invalid" }, 503, origin);
      }

      // This internal service-role call starts the durable outbox runner.
      // The worker independently validates the staging project and synthetic
      // identity. A worker outage never loses the request already committed.
      let workerSummary = null;
      let workerStarted = false;
      let workerInvokeDiagnostic = null;
      const captureWorkerError = async error => {
        const detail = {
          name: String(error?.name || "worker_invoke_error").slice(0, 80),
          message: String(error?.message || "worker_invoke_failed")
            .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]")
            .slice(0, 180),
          status: Number.isInteger(error?.context?.status) ? error.context.status : null,
        };
        try {
          const context = error?.context;
          if (context && typeof context.clone === "function") {
            const payload = await context.clone().json();
            if (isRecord(payload)) {
              for (const key of ["error", "code", "message", "diagnosticStage", "diagnosticCode", "diagnosticMessage"]) {
                if (typeof payload[key] === "string") detail[key] = payload[key].slice(0, 120);
              }
            }
          }
        } catch {
          // Diagnostic response bodies are optional and never affect the request.
        }
        return detail;
      };
      try {
        if (typeof adminClient.functions?.invoke === "function") {
          const workerResult = await adminClient.functions.invoke(
            "account-closure-outbox-worker-staging",
            {
              body: { action: "drain", closureId: row.closure_id, maxTasks: 6 },
              // Preserve the service-role Authorization header from the admin
              // client while forwarding the separately verified synthetic user
              // JWT in its own header. The worker verifies both independently.
              headers: { "x-r42-identity-token": tokenMatch[1] },
            },
          );
          if (!workerResult?.error && isRecord(workerResult?.data)) {
            workerStarted = true;
            workerSummary = workerResult.data;
          } else if (workerResult?.error) {
            workerInvokeDiagnostic = await captureWorkerError(workerResult.error);
          }
        } else {
          workerInvokeDiagnostic = { error: "functions_invoke_unavailable" };
        }
      } catch (error) {
        workerInvokeDiagnostic = await captureWorkerError(error);
        // Persisted request/outbox remains available for a later idempotent retry.
      }

      return reply({
        accepted: true,
        staging: true,
        syntheticOnly: true,
        closureId: row.closure_id,
        subjectRef: row.subject_ref,
        state: row.lifecycle_state,
        version: Number(row.lifecycle_version),
        duplicate: row.duplicate === true,
        outboxWorkerStarted: workerStarted,
        outboxWorker: workerSummary,
        ...(localCiAllowed ? { workerInvokeDiagnostic } : {}),
        note: "Request and durable work items are staging-only. Unsupported provider tasks remain blocked and retryable; no learner or production account was deleted.",
      }, 202, origin);
    } catch {
      return reply({ error: "closure_request_unavailable" }, 503, origin);
    }
  };
}
