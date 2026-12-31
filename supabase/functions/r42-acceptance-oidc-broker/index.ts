import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import {
  createRemoteJWKSet,
  importJWK,
  jwtVerify,
  SignJWT,
} from "npm:jose@6.1.0";

const PROJECT_URL = "https://vtxgzbpywzfsxuqrbcfn.supabase.co";
const PROJECT_REF = "vtxgzbpywzfsxuqrbcfn";
const SYNTHETIC_USER_ID = "0bc9586a-2981-4b2e-9659-bcfc3af2d766";
const SYNTHETIC_EMAIL = "r42-aws-oidc@synthetic.example.invalid";
const REPOSITORY = "HamUniversal/Einsteinminds";
const BRANCH = "engineering/r42-acceptance-session-handoff-20270101";
const WORKFLOW_PATH = ".github/workflows/r42-aws-compatible-oidc-test.yml";
const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
const GITHUB_AUDIENCE = "urn:einsteinminds:r42:oidc-broker:v1";
const AWS_AUDIENCE = "r42-acceptance-bridge";
const BROKER_ISSUER = "https://www.einsteinminds.com";
const KEY_ID = "r42-acceptance-oidc-20261230";
const KEY_NAME = "r42_acceptance_oidc_private_jwk";

const githubJwks = createRemoteJWKSet(
  new URL("https://token.actions.githubusercontent.com/.well-known/jwks"),
);

type Jwk = Record<string, unknown>;

function json(body: unknown, status = 200, cache = "no-store"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Cache-Control": cache,
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function pathFromRequest(request: Request): string {
  const pathname = new URL(request.url).pathname;
  const base = "/functions/v1/r42-acceptance-oidc-broker";
  if (!pathname.startsWith(base)) return "";
  return pathname.slice(base.length) || "/";
}

function publicOnlyJwk(privateJwk: Jwk): Jwk {
  return {
    kty: privateJwk.kty,
    use: "sig",
    alg: "RS256",
    kid: KEY_ID,
    n: privateJwk.n,
    e: privateJwk.e,
  };
}

async function loadOrCreateSigningJwk(admin: ReturnType<typeof createClient>): Promise<Jwk> {
  let current = await admin.rpc("r42_acceptance_get_oidc_signing_jwk");
  if (current.error) throw new Error("signing_key_read_failed");
  let jwk = current.data as Jwk | null;

  if (!jwk) {
    const pair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );

    const privateFields = await crypto.subtle.exportKey("jwk", pair.privateKey);
    jwk = {
      ...privateFields,
      kty: "RSA",
      use: "sig",
      alg: "RS256",
      kid: KEY_ID,
    };

    const stored = await admin.rpc("r42_acceptance_store_oidc_signing_jwk", {
      p_jwk: jwk,
    });
    if (stored.error) throw new Error("signing_key_store_failed");

    current = await admin.rpc("r42_acceptance_get_oidc_signing_jwk");
    if (current.error || !current.data) throw new Error("signing_key_read_after_store_failed");
    jwk = current.data as Jwk;
  }

  if (
    jwk.kty !== "RSA" ||
    jwk.alg !== "RS256" ||
    jwk.kid !== KEY_ID ||
    typeof jwk.n !== "string" ||
    typeof jwk.e !== "string" ||
    typeof jwk.d !== "string"
  ) {
    throw new Error("signing_key_invalid");
  }
  return jwk;
}

async function createAdminClient(): Promise<ReturnType<typeof createClient>> {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (url !== PROJECT_URL || !serviceRoleKey) {
    throw new Error("broker_configuration_invalid");
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

async function issueAcceptanceToken(request: Request): Promise<Response> {
  const bearer = request.headers.get("Authorization") || "";
  const match = bearer.match(/^Bearer\s+(\S+)$/i);
  if (!match || match[1].length > 16384) {
    return json({ ok: false, error: "github_oidc_required" }, 401);
  }

  let claims: Record<string, unknown>;
  try {
    const verified = await jwtVerify(match[1], githubJwks, {
      issuer: GITHUB_ISSUER,
      audience: GITHUB_AUDIENCE,
      algorithms: ["RS256"],
    });
    claims = verified.payload as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "github_oidc_invalid" }, 401);
  }

  const expectedSubject =
    "repo:HamUniversal@328241045/Einsteinminds@1453784037:ref:refs/heads/" + BRANCH;
  const expectedWorkflowRef = REPOSITORY + "/" + WORKFLOW_PATH + "@refs/heads/" + BRANCH;
  const authorized =
    claims.repository === REPOSITORY &&
    claims.repository_owner === "HamUniversal" &&
    claims.actor === "HamUniversal" &&
    claims.ref === "refs/heads/" + BRANCH &&
    claims.sub === expectedSubject &&
    (claims.event_name === "push" || claims.event_name === "workflow_dispatch") &&
    claims.workflow_ref === expectedWorkflowRef;

  if (!authorized) {
    return json({ ok: false, error: "github_workflow_not_authorized" }, 403);
  }

  const admin = await createAdminClient();
  const { data: identityData, error: identityError } =
    await admin.auth.admin.getUserById(SYNTHETIC_USER_ID);
  const user = identityData?.user;

  if (
    identityError ||
    !user ||
    user.id !== SYNTHETIC_USER_ID ||
    user.email?.toLowerCase() !== SYNTHETIC_EMAIL ||
    !user.email_confirmed_at
  ) {
    return json({ ok: false, error: "reserved_synthetic_identity_mismatch" }, 409);
  }

  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!anonKey) return json({ ok: false, error: "broker_configuration_invalid" }, 503);

  const publicClient = createClient(PROJECT_URL, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  let sessionCreated = false;
  let sessionRevoked = false;
  try {
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: SYNTHETIC_EMAIL,
    });
    const tokenHash = linkData?.properties?.hashed_token;
    if (linkError || typeof tokenHash !== "string" || tokenHash.length < 16) {
      throw new Error("synthetic_magiclink_generation_failed");
    }

    const { data: authData, error: authError } = await publicClient.auth.verifyOtp({
      token_hash: tokenHash,
      type: "magiclink",
    });
    if (
      authError ||
      !authData?.session?.access_token ||
      authData.user?.id !== SYNTHETIC_USER_ID ||
      authData.user?.email?.toLowerCase() !== SYNTHETIC_EMAIL
    ) {
      throw new Error("synthetic_session_creation_failed");
    }
    sessionCreated = true;

    const supabaseJwks = createRemoteJWKSet(
      new URL(PROJECT_URL + "/auth/v1/.well-known/jwks.json"),
    );
    const supabaseVerified = await jwtVerify(
      authData.session.access_token,
      supabaseJwks,
      {
        issuer: PROJECT_URL + "/auth/v1",
        audience: "authenticated",
        algorithms: ["RS256"],
      },
    );
    const userClaims = supabaseVerified.payload;
    const now = Math.floor(Date.now() / 1000);

    const requiredClaimsPresent =
      typeof userClaims.iss === "string" &&
      typeof userClaims.aud === "string" &&
      typeof userClaims.sub === "string" &&
      typeof userClaims.exp === "number" &&
      typeof userClaims.iat === "number" &&
      typeof userClaims.role === "string" &&
      typeof userClaims.aal === "string" &&
      typeof userClaims.session_id === "string" &&
      typeof userClaims.email === "string" &&
      typeof userClaims.phone === "string" &&
      typeof userClaims.is_anonymous === "boolean";

    if (
      !requiredClaimsPresent ||
      userClaims.sub !== SYNTHETIC_USER_ID ||
      userClaims.email.toLowerCase() !== SYNTHETIC_EMAIL ||
      userClaims.role !== "authenticated" ||
      userClaims.is_anonymous !== false ||
      userClaims.exp <= now
    ) {
      throw new Error("supabase_synthetic_token_invalid");
    }

    const privateJwk = await loadOrCreateSigningJwk(admin);
    const signingKey = await importJWK(privateJwk, "RS256");
    const tokenIssuedAt = Math.floor(Date.now() / 1000);
    const tokenExpiresAt = tokenIssuedAt + 300;
    const brokerToken = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({
        alg: "RS256",
        typ: "JWT",
        kid: KEY_ID,
      })
      .setIssuer(BROKER_ISSUER)
      .setAudience(AWS_AUDIENCE)
      .setSubject(SYNTHETIC_USER_ID)
      .setIssuedAt(tokenIssuedAt)
      .setExpirationTime(tokenExpiresAt)
      .setJti(crypto.randomUUID())
      .sign(signingKey);

    // Keep this one synthetic session alive only for the immediate
    // branch-pinned workflow handoff. The workflow revokes it in an EXIT trap
    // after its no-op Auth and bridge preflight checks.
    return json({
      ok: true,
      token: brokerToken,
      tokenExpiresAtUnix: tokenExpiresAt,
      // The refresh session is revoked below. The already-issued access JWT
      // remains valid only until its signed exp claim and is consumed immediately
      // by the branch-pinned Acceptance preflight; it is never logged or stored.
      supabaseAccessToken: authData.session.access_token,
      supabaseAccessTokenExpiresAtUnix: userClaims.exp,
      ephemeralSupabaseSessionRevoked: false,
      ephemeralSupabaseSessionRequiresRevocation: true,
      tokenLifetimeSeconds: 300,
      awsAudience: AWS_AUDIENCE,
      lambdaInvoked: false,
      closureRequested: false,
      providerCalls: 0,
      authDeletionCalls: 0,
    });
  } catch {
    if (sessionCreated && !sessionRevoked) {
      try {
        const { error } = await publicClient.auth.signOut({ scope: "local" });
        sessionRevoked = !error;
      } catch {
        sessionRevoked = false;
      }
    }
    return json({
      ok: false,
      error: "acceptance_oidc_token_issue_failed",
      ephemeralSupabaseSessionRevoked: sessionRevoked || !sessionCreated,
    }, 502);
  }
}

Deno.serve(async (request: Request) => {
  const path = pathFromRequest(request);

  if (request.method === "GET" && path === "/.well-known/openid-configuration") {
    return json({
      issuer: BROKER_ISSUER,
      jwks_uri: BROKER_ISSUER + "/jwks",
      claims_supported: ["aud", "exp", "iat", "iss", "sub", "role"],
      response_types_supported: ["id_token"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["RS256"],
    }, 200, "public, max-age=600");
  }

  const mode = new URL(request.url).searchParams.get("mode");
  if (request.method === "GET" && (path === "/jwks" || mode === "jwks")) {
    try {
      const admin = await createAdminClient();
      const privateJwk = await loadOrCreateSigningJwk(admin);
      return json({
        keys: [publicOnlyJwk(privateJwk)],
      }, 200, "public, max-age=300");
    } catch {
      return json({ ok: false, error: "jwks_unavailable" }, 503);
    }
  }

  if (request.method === "POST" && (path === "/token" || mode === "issue")) {
    return await issueAcceptanceToken(request);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Allow": "GET, POST, OPTIONS",
        "Cache-Control": "no-store",
      },
    });
  }

  return json({ ok: false, error: "not_found" }, 404);
});
