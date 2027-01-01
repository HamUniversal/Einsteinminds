const MAX_BODY_BYTES = 64 * 1024;
const EXPECTED_MAILBOX = "hello@einsteinminds.com";
const EXPECTED_UPSTREAM_HOST = "ndbqwonnbxhrcgzhnulb.supabase.co";
const EXPECTED_UPSTREAM_PATH = "/functions/v1/hostinger-mail-webhook";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function safeUpstream(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === EXPECTED_UPSTREAM_HOST &&
      url.pathname === EXPECTED_UPSTREAM_PATH &&
      !url.search &&
      !url.username &&
      !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        service: "einstein-agent-mail-bridge",
        status: "ready",
        mailRelayConfigured: Boolean(safeUpstream(env.SUPABASE_MAIL_WEBHOOK_URL)),
      });
    }

    if (request.method !== "POST" || url.pathname !== "/hostinger") {
      return new Response("Not found", { status: 404 });
    }

    const authorization = request.headers.get("authorization") || "";
    if (!/^Bearer\s+\S{16,}$/i.test(authorization)) {
      return json({ error: "unauthorized" }, 401);
    }

    const upstreamUrl = safeUpstream(env.SUPABASE_MAIL_WEBHOOK_URL || "");
    if (!upstreamUrl) {
      return json({ error: "mail_relay_not_configured" }, 503);
    }

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_BODY_BYTES) {
      return json({ error: "payload_too_large" }, 413);
    }

    const body = await request.text();
    if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
      return json({ error: "payload_too_large" }, 413);
    }

    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return json({ error: "invalid_json" }, 400);
    }

    if (payload?.event !== "message.received") {
      return json({ error: "unsupported_event" }, 400);
    }

    if (String(payload?.mailbox || "").toLowerCase() !== EXPECTED_MAILBOX) {
      return json({ error: "mailbox_not_allowed" }, 403);
    }

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(upstreamUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization,
          "x-einstein-mail-bridge": "cloudflare-worker",
        },
        body,
      });
    } catch {
      return json({ error: "upstream_unavailable" }, 502);
    }

    if (!upstreamResponse.ok) {
      return json({ error: "upstream_rejected", upstreamStatus: upstreamResponse.status }, 502);
    }

    return json({ accepted: true }, 202);
  },
};
