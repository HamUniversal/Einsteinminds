import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import {
  AssumeRoleWithWebIdentityCommand,
  GetCallerIdentityCommand,
  STSClient,
} from "npm:@aws-sdk/client-sts@3.1197.0";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from "npm:jose@6.1.0";

const PROJECT_REF = "vtxgzbpywzfsxuqrbcfn";
const PROJECT_URL = "https://vtxgzbpywzfsxuqrbcfn.supabase.co";
const SYNTHETIC_EMAIL = "r42-aws-oidc@synthetic.example.invalid";
const REPOSITORY = "HamUniversal/Einsteinminds";
const BRANCH = "r42-acceptance-oidc-preflight-20261230";
const WORKFLOW_PATH = ".github/workflows/r42-acceptance-oidc-preflight.yml";
const OIDC_ISSUER = "https://token.actions.githubusercontent.com";
const OIDC_AUDIENCE = "urn:einsteinminds:r42:acceptance-preflight:v1";
const AWS_REGION = "us-west-2";
const AWS_ACCOUNT = "809379394707";
const ROLE_ARN = "arn:aws:iam::809379394707:role/EinsteinMindsR42BridgeRuntimeRole";
const ROLE_NAME = "EinsteinMindsR42BridgeRuntimeRole";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const githubJwks = createRemoteJWKSet(
  new URL("https://token.actions.githubusercontent.com/.well-known/jwks"),
);

function reply(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return reply({ ok: false, error: "method_not_allowed" }, 405);

  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+(\S+)$/i);
  if (!match || match[1].length > 16_384) {
    return reply({ ok: false, error: "github_oidc_required" }, 401);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 512) {
      return reply({ ok: false, error: "request_too_large" }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return reply({ ok: false, error: "invalid_json" }, 400);
  }

  if (
    body === null ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    (body as Record<string, unknown>).action !== "preflight"
  ) {
    return reply({ ok: false, error: "unsupported_request" }, 400);
  }

  let stage = "github_oidc_validation";
  let publicClient: ReturnType<typeof createClient> | null = null;
  let sessionCreated = false;
  let sessionRevoked = false;
  let success: Record<string, unknown> | null = null;
  let failure: Record<string, unknown> | null = null;
  let status = 502;
  let discoveryChecks: Record<string, boolean> | null = null;
  let jwksChecks: Record<string, boolean> | null = null;
  let jwtDiagnostics: Record<string, unknown> | null = null;
  let tokenChecks: Record<string, unknown> | null = null;
  const verified: Record<string, boolean> = {
    githubWorkflowAuthorized: false,
    syntheticIdentityMatched: false,
    supabaseJwtSignatureVerified: false,
    supabaseJwtAudienceVerified: false,
    awsOidcAssumptionVerified: false,
    awsRoleIdentityVerified: false,
  };

  try {
    const { payload } = await jwtVerify(match[1], githubJwks, {
      issuer: OIDC_ISSUER,
      audience: OIDC_AUDIENCE,
      algorithms: ["RS256"],
    });
    const claims = payload as Record<string, unknown>;
    const expectedSubject = `repo:HamUniversal@328241045/Einsteinminds@1453784037:ref:refs/heads/${BRANCH}`;
    const expectedWorkflowRef = `${REPOSITORY}/${WORKFLOW_PATH}@refs/heads/${BRANCH}`;

    const claimChecks = {
      repository: claims.repository === REPOSITORY,
      repositoryOwner: claims.repository_owner === "HamUniversal",
      actor: claims.actor === "HamUniversal",
      ref: claims.ref === `refs/heads/${BRANCH}`,
      subject: claims.sub === expectedSubject,
      event: claims.event_name === "push",
      workflowRef: claims.workflow_ref === expectedWorkflowRef,
    };
    if (Object.values(claimChecks).some(value => value !== true)) {
      failure = {
        ok: false,
        error: "workflow_identity_not_authorized",
        claimChecks,
        observed: {
          repository: claims.repository ?? null,
          repositoryOwner: claims.repository_owner ?? null,
          actor: claims.actor ?? null,
          ref: claims.ref ?? null,
          subject: claims.sub ?? null,
          expectedSubject,
          subjectLength: typeof claims.sub === "string" ? claims.sub.length : null,
          expectedSubjectLength: expectedSubject.length,
          event: claims.event_name ?? null,
          workflowRef: claims.workflow_ref ?? null,
        },
      };
      status = 403;
      return reply(failure, status);
    }

    verified.githubWorkflowAuthorized = true;

    stage = "acceptance_configuration";
    const url = Deno.env.get("SUPABASE_URL") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const expectedUserId = Deno.env.get("R42_AWS_OIDC_SUBJECT") || "";
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("acceptance_configuration_invalid");
    }
    if (
      parsedUrl.origin !== PROJECT_URL ||
      parsedUrl.pathname !== "/" ||
      !anonKey ||
      !serviceRoleKey ||
      !UUID.test(expectedUserId)
    ) {
      failure = { ok: false, error: "acceptance_configuration_not_ready" };
      status = 503;
      return reply(failure, status);
    }

    stage = "synthetic_identity_check";
    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    publicClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const { data: identityData, error: identityError } = await admin.auth.admin.getUserById(expectedUserId);
    const syntheticUser = identityData?.user;
    if (
      identityError ||
      !syntheticUser ||
      syntheticUser.id !== expectedUserId ||
      syntheticUser.email?.toLowerCase() !== SYNTHETIC_EMAIL ||
      !syntheticUser.email_confirmed_at
    ) {
      failure = { ok: false, error: "reserved_synthetic_identity_mismatch" };
      status = 409;
      return reply(failure, status);
    }

    verified.syntheticIdentityMatched = true;

    stage = "ephemeral_magiclink";
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: SYNTHETIC_EMAIL,
    });
    const tokenHash = linkData?.properties?.hashed_token;
    if (linkError || typeof tokenHash !== "string" || tokenHash.length < 16) {
      throw new Error("synthetic_magiclink_generation_failed");
    }

    stage = "ephemeral_supabase_session";
    const { data: authData, error: authError } = await publicClient.auth.verifyOtp({
      token_hash: tokenHash,
      type: "magiclink",
    });
    if (
      authError ||
      !authData?.session?.access_token ||
      !authData?.session?.refresh_token ||
      authData.user?.id !== expectedUserId ||
      authData.user?.email?.toLowerCase() !== SYNTHETIC_EMAIL
    ) {
      throw new Error("synthetic_session_creation_failed");
    }
    sessionCreated = true;

    stage = "supabase_jwt_verification";
    const issuer = `${PROJECT_URL}/auth/v1`;
    const discoveryResponse = await fetch(`${issuer}/.well-known/openid-configuration`, {
      headers: { "Cache-Control": "no-cache" },
      redirect: "error",
    });
    if (!discoveryResponse.ok) throw new Error("oidc_discovery_not_publicly_readable");
    const discovery = await discoveryResponse.json();
    discoveryChecks = {
      discoveryIssuerMatches: discovery.issuer === issuer,
      jwksUriSameProject: typeof discovery.jwks_uri === "string" &&
        discovery.jwks_uri.startsWith(`${issuer}/`),
      supportsRs256: Array.isArray(discovery.id_token_signing_alg_values_supported) &&
        discovery.id_token_signing_alg_values_supported.includes("RS256"),
    };
    if (Object.values(discoveryChecks).some(value => value !== true)) {
      throw new Error("oidc_discovery_metadata_mismatch");
    }

    const jwksResponse = await fetch(discovery.jwks_uri, { redirect: "error" });
    if (!jwksResponse.ok) throw new Error("oidc_jwks_not_publicly_readable");
    const jwksBody = await jwksResponse.json();
    const jwksKeys = Array.isArray(jwksBody.keys) ? jwksBody.keys : [];
    const protectedHeader = decodeProtectedHeader(authData.session.access_token);
    const matchingJwksKey = jwksKeys.find((key: Record<string, unknown>) =>
      key.kid === protectedHeader.kid && key.kty === "RSA" &&
      (key.alg === undefined || key.alg === "RS256") &&
      (key.use === undefined || key.use === "sig")
    );
    const privateJwksFields = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"];
    jwksChecks = {
      jwksHasAtLeastOneKey: jwksKeys.length > 0,
      jwksWithinAwsRsaKeyLimit: jwksKeys.filter((key: Record<string, unknown>) =>
        key.kty === "RSA"
      ).length <= 100,
      signingKeyPublished: Boolean(matchingJwksKey),
      jwksContainsNoPrivateKeyMaterial: jwksKeys.every((key: Record<string, unknown>) =>
        privateJwksFields.every(field => !(field in key))
      ),
    };
    if (Object.values(jwksChecks).some(value => value !== true)) {
      throw new Error("oidc_jwks_metadata_mismatch");
    }

    const authJwks = createRemoteJWKSet(new URL(discovery.jwks_uri));
    const { payload: userClaims } = await jwtVerify(authData.session.access_token, authJwks, {
      issuer,
      audience: "authenticated",
      algorithms: ["RS256"],
    });
    if (
      userClaims.sub !== expectedUserId ||
      userClaims.email !== SYNTHETIC_EMAIL ||
      userClaims.role !== "authenticated"
    ) {
      throw new Error("synthetic_user_jwt_claims_mismatch");
    }

    const actualAmr = userClaims.amr;
    const actualAud = userClaims.aud;
    const nowSeconds = Math.floor(Date.now() / 1000);
    const jwtHeader = decodeProtectedHeader(authData.session.access_token);
    tokenChecks = {
      issuerExact: userClaims.iss === issuer,
      audienceExact: userClaims.aud === "authenticated",
      subjectExact: userClaims.sub === expectedUserId,
      roleExact: userClaims.role === "authenticated",
      hasStringAmr: Array.isArray(actualAmr) &&
        actualAmr.length > 0 &&
        actualAmr.every((value: unknown) => typeof value === "string"),
      expirationIsFuture: typeof userClaims.exp === "number" && userClaims.exp > nowSeconds,
      issuedAtNotFuture: typeof userClaims.iat === "number" && userClaims.iat <= nowSeconds + 60,
      tokenLifetimeSeconds: typeof userClaims.exp === "number" && typeof userClaims.iat === "number"
        ? userClaims.exp - userClaims.iat
        : null,
      tokenAgeSeconds: typeof userClaims.iat === "number" ? nowSeconds - userClaims.iat : null,
      isAnonymousIsBoolean: typeof userClaims.is_anonymous === "boolean",
      hasNoOptionalMetadata: !("app_metadata" in userClaims) && !("user_metadata" in userClaims),
      headerKidPresent: typeof jwtHeader.kid === "string" && jwtHeader.kid.length > 0,
    };
    jwtDiagnostics = {
      tokenLength: authData.session.access_token.length,
      headerAlg: jwtHeader.alg ?? null,
      headerType: jwtHeader.typ ?? null,
      headerFieldNames: Object.keys(jwtHeader).sort(),
      claimNames: Object.keys(userClaims).sort(),
      claimTypes: Object.fromEntries(
        Object.entries(userClaims).map(([key, value]) => [
          key,
          Array.isArray(value) ? "array" : value === null ? "null" : typeof value,
        ])
      ),
      amrType: Array.isArray(actualAmr) ? "array" : typeof actualAmr,
      amrItemTypes: Array.isArray(actualAmr)
        ? actualAmr.map((value: unknown) => value === null ? "null" : typeof value)
        : [],
      amrIsStringArray: Array.isArray(actualAmr) &&
        actualAmr.every((value: unknown) => typeof value === "string"),
      audienceIsString: typeof actualAud === "string",
      audienceMatchesAuthenticated: actualAud === "authenticated",
      issuedAtType: typeof userClaims.iat,
      expiresAtType: typeof userClaims.exp,
    };

    verified.supabaseJwtSignatureVerified = true;
    verified.supabaseJwtAudienceVerified = true;

    stage = "aws_sts_federation";
    const sts = new STSClient({ region: AWS_REGION });
    let assumed;
    try {
      assumed = await sts.send(new AssumeRoleWithWebIdentityCommand({
        RoleArn: ROLE_ARN,
        RoleSessionName: "r42-preflight-" + crypto.randomUUID().replaceAll("-", "").slice(0, 24),
        WebIdentityToken: authData.session.access_token,
        DurationSeconds: 900,
      }));
    } finally {
      sts.destroy();
    }

    const credentials = assumed.Credentials;
    if (
      !credentials?.AccessKeyId ||
      !credentials.SecretAccessKey ||
      !credentials.SessionToken ||
      !(credentials.Expiration instanceof Date) ||
      credentials.Expiration.getTime() <= Date.now()
    ) {
      throw new Error("aws_federated_credentials_missing");
    }

    verified.awsOidcAssumptionVerified = true;

    stage = "aws_role_identity_check";
    const roleSession = new STSClient({
      region: AWS_REGION,
      credentials: {
        accessKeyId: credentials.AccessKeyId,
        secretAccessKey: credentials.SecretAccessKey,
        sessionToken: credentials.SessionToken,
        expiration: credentials.Expiration,
      },
    });
    let caller;
    try {
      caller = await roleSession.send(new GetCallerIdentityCommand({}));
    } finally {
      roleSession.destroy();
    }
    const expectedArnPrefix = `arn:aws:sts::${AWS_ACCOUNT}:assumed-role/${ROLE_NAME}/`;
    if (
      caller.Account !== AWS_ACCOUNT ||
      typeof caller.Arn !== "string" ||
      !caller.Arn.startsWith(expectedArnPrefix)
    ) {
      throw new Error("aws_assumed_role_identity_mismatch");
    }

    verified.awsRoleIdentityVerified = true;
    success = {
      ok: true,
      ...verified,
      awsAccount: AWS_ACCOUNT,
      awsRole: ROLE_NAME,
      lambdaInvoked: false,
      closureRequested: false,
      providerCalls: 0,
      authDeletionCalls: 0,
    };
    status = 200;
  } catch (error: unknown) {
    // Emit only a fixed stage label and a tightly allowlisted AWS error code;
    // never log JWTs, hashes, credentials, message text, or provider payloads.
    const value = error as {
      name?: unknown;
      Code?: unknown;
      message?: unknown;
      $metadata?: { httpStatusCode?: unknown };
    };
    const candidate = typeof value?.name === "string"
      ? value.name
      : typeof value?.Code === "string" ? value.Code : "";
    const safeAwsCodes = new Set([
      "AccessDenied",
      "InvalidIdentityToken",
      "IDPRejectedClaim",
      "ExpiredToken",
      "RegionDisabled",
      "InvalidParameterValue",
      "ValidationError",
    ]);
    const awsErrorCode = stage === "aws_sts_federation" && safeAwsCodes.has(candidate)
      ? candidate
      : null;
    const awsErrorType = stage === "aws_sts_federation" &&
      /^[A-Za-z][A-Za-z0-9]{0,79}$/.test(candidate)
      ? candidate
      : null;
    const awsHttpStatus = stage === "aws_sts_federation" &&
      typeof value?.$metadata?.httpStatusCode === "number"
      ? value.$metadata.httpStatusCode
      : null;
    const errorObject = error && typeof error === "object"
      ? error as Record<string, unknown>
      : {};
    const nestedError = errorObject.Error && typeof errorObject.Error === "object"
      ? errorObject.Error as Record<string, unknown>
      : {};
    const nestedCause = errorObject.cause && typeof errorObject.cause === "object"
      ? errorObject.cause as Record<string, unknown>
      : {};
    const messageValue = [
      errorObject.message, errorObject.Message,
      nestedError.message, nestedError.Message,
      nestedCause.message, nestedCause.Message,
    ].find(item => typeof item === "string");
    const safeMessage = (
      typeof messageValue === "string" ? messageValue : String(error)
    ).toLowerCase();
    const awsMessageSanitized = stage === "aws_sts_federation" && typeof messageValue === "string"
      ? messageValue.split(" ").map(part => {
        const clean = part.replace(/[.,;:()]/g, "");
        if (clean.includes("://")) return "[url]";
        if (clean.includes("@")) return "[email]";
        if (clean.length === 36 && clean.split("-").length === 5) return "[uuid]";
        if (clean.length === 12 && [...clean].every(ch => ch >= "0" && ch <= "9")) return "[account]";
        if (clean.length >= 32) return "[long-value]";
        return clean;
      }).join(" ").slice(0, 240)
      : null;
    const awsErrorShape = stage === "aws_sts_federation" ? {
      ownProperties: Object.getOwnPropertyNames(error as object),
      hasLowercaseMessage: typeof errorObject.message === "string",
      hasUppercaseMessage: typeof errorObject.Message === "string",
      hasNestedAwsMessage: typeof nestedError.Message === "string" ||
        typeof nestedError.message === "string",
      hasCauseMessage: typeof nestedCause.message === "string" ||
        typeof nestedCause.Message === "string",
      messageLength: typeof messageValue === "string" ? messageValue.length : 0,
      sanitizedMessage: awsMessageSanitized,
    } : null;
    const awsDiagnostics = stage === "aws_sts_federation" ? {
      mentionsAudience: safeMessage.includes("audience"),
      mentionsIssuer: safeMessage.includes("issuer"),
      mentionsProvider: safeMessage.includes("provider"),
      mentionsJwks: safeMessage.includes("jwks"),
      mentionsDiscovery: safeMessage.includes("well-known"),
      mentionsVerificationKey: safeMessage.includes("verification key"),
      mentionsThumbprint: safeMessage.includes("thumbprint"),
      mentionsSignature: safeMessage.includes("signature"),
      mentionsExpired: safeMessage.includes("expired"),
      mentionsSubject: safeMessage.includes("subject"),
      mentionsJwtFormat: safeMessage.includes("jwt") || safeMessage.includes("token"),
    } : null;
    const awsErrorReason = stage === "aws_sts_federation"
      ? safeMessage.includes("audience") ? "audience_mismatch"
      : safeMessage.includes("issuer") || safeMessage.includes("provider") ? "issuer_or_provider_mismatch"
      : safeMessage.includes("verification key") || safeMessage.includes("jwks") || safeMessage.includes("well-known") ? "jwks_retrieval_failed"
      : safeMessage.includes("signature") || safeMessage.includes("thumbprint") ? "signing_key_or_thumbprint_validation"
      : safeMessage.includes("expired") ? "token_expired"
      : safeMessage.includes("subject") || safeMessage.includes("sub") ? "subject_mismatch"
      : safeMessage.includes("jwt") || safeMessage.includes("token") ? "token_validation_failed"
      : "unclassified"
      : null;
    failure = {
      ok: false,
      error: "acceptance_oidc_preflight_failed",
      stage,
      ...verified,
      ...(awsErrorCode ? { awsErrorCode } : {}),
      ...(awsErrorType ? { awsErrorType } : {}),
      ...(awsHttpStatus ? { awsHttpStatus } : {}),
      ...(awsErrorReason ? { awsErrorReason } : {}),
      ...(awsDiagnostics ? { awsDiagnostics } : {}),
      ...(awsErrorShape ? { awsErrorShape } : {}),
      ...(discoveryChecks ? { discoveryChecks } : {}),
      ...(jwksChecks ? { jwksChecks } : {}),
      ...(jwtDiagnostics ? { jwtDiagnostics } : {}),
      ...(tokenChecks ? { tokenChecks } : {}),
    };
    status = 502;
  } finally {
    if (publicClient && sessionCreated) {
      try {
        const { error } = await publicClient.auth.signOut({ scope: "local" });
        sessionRevoked = !error;
      } catch {
        sessionRevoked = false;
      }
    } else {
      sessionRevoked = true;
    }
  }

  if (success) {
    if (!sessionRevoked) {
      return reply({
        ok: false,
        error: "preflight_passed_but_ephemeral_session_cleanup_failed",
        awsOidcAssumptionVerified: true,
        sessionRevoked: false,
        lambdaInvoked: false,
        closureRequested: false,
      }, 503);
    }
    return reply({ ...success, ephemeralSessionRevoked: true }, 200);
  }

  return reply({
    ...(failure || { ok: false, error: "acceptance_oidc_preflight_failed", stage }),
    ephemeralSessionRevoked: sessionRevoked,
  }, status);
});
