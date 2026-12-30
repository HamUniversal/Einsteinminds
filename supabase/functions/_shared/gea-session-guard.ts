const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

export type GeaSessionGateResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; code: string; message: string };

function sessionIdFromVerifiedJwt(token: string, userId: string): string | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), character => character.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    if (claims.sub !== userId || typeof claims.session_id !== "string"
      || !UUID_PATTERN.test(claims.session_id)) return null;
    return claims.session_id;
  } catch {
    return null;
  }
}

/**
 * Call only after Supabase Auth has verified this exact bearer token with getUser(token).
 * The SQL RPC checks session_id against auth.sessions and checks the server-owned
 * app_metadata closure hold. Any missing claim, RPC error or non-true result denies access.
 */
export async function requireActiveGeaSession(
  serviceDb: RpcClient,
  verifiedAccessToken: string,
  verifiedUserId: string,
): Promise<GeaSessionGateResult> {
  const sessionId = sessionIdFromVerifiedJwt(verifiedAccessToken, verifiedUserId);
  if (!sessionId) {
    return {
      ok: false,
      status: 401,
      code: "SESSION_CONTEXT_INVALID",
      message: "Your session is no longer valid. Please sign in again.",
    };
  }

  try {
    const { data, error } = await serviceDb.rpc("gea_is_active_account_session_v1", {
      p_user_id: verifiedUserId,
      p_session_id: sessionId,
    });
    if (error) {
      return {
        ok: false,
        status: 503,
        code: "SESSION_STATE_UNAVAILABLE",
        message: "Account access could not be verified. Please retry.",
      };
    }
    if (data !== true) {
      return {
        ok: false,
        status: 401,
        code: "SESSION_REVOKED_OR_ACCOUNT_HELD",
        message: "Your session is no longer active or account access is on hold.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "SESSION_STATE_UNAVAILABLE",
      message: "Account access could not be verified. Please retry.",
    };
  }
}