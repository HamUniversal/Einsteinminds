import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { importJWK, SignJWT } from "npm:jose@6.1.0";
import {
  AssumeRoleWithWebIdentityCommand,
  STSClient,
} from "npm:@aws-sdk/client-sts@3.1197.0";
import {
  InvokeCommand,
  LambdaClient,
} from "npm:@aws-sdk/client-lambda@3.1197.0";
import { createAccountClosureAwsBridgeHandler } from "./_shared/account-closure-aws-bridge.mjs";

const region = "us-west-2";
const projectUrl = "https://vtxgzbpywzfsxuqrbcfn.supabase.co";
const brokerIssuer = "https://www.einsteinminds.com";
const brokerAudience = "r42-acceptance-bridge";
const brokerSubject = "0bc9586a-2981-4b2e-9659-bcfc3af2d766";
const brokerKeyId = "r42-acceptance-oidc-20261230";

function createAcceptanceAdminClient() {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (url !== projectUrl || !serviceRoleKey) {
    throw new Error("acceptance_admin_client_not_configured");
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function mintAcceptanceAwsBrokerToken(input: {
  issuer: string;
  audience: string;
  subject: string;
  lifetimeSeconds: number;
}) {
  if (input.issuer !== brokerIssuer ||
      input.audience !== brokerAudience ||
      input.subject !== brokerSubject ||
      input.lifetimeSeconds !== 300 ||
      Deno.env.get("R42_AWS_OIDC_SUBJECT") !== brokerSubject) {
    throw new Error("aws_broker_token_contract_invalid");
  }
  const admin = createAcceptanceAdminClient();
  const { data, error } = await admin.rpc("r42_acceptance_get_oidc_signing_jwk");
  const jwk = data as Record<string, unknown> | null;
  if (error || !jwk ||
      jwk.kty !== "RSA" ||
      jwk.alg !== "RS256" ||
      jwk.kid !== brokerKeyId ||
      typeof jwk.n !== "string" ||
      typeof jwk.e !== "string" ||
      typeof jwk.d !== "string") {
    throw new Error("aws_broker_signing_key_unavailable");
  }
  const signingKey = await importJWK(jwk, "RS256");
  const issuedAt = Math.floor(Date.now() / 1000);
  return await new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT", kid: brokerKeyId })
    .setIssuer(brokerIssuer)
    .setAudience(brokerAudience)
    .setSubject(brokerSubject)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 300)
    .setJti(crypto.randomUUID())
    .sign(signingKey);
}

async function verifyAcceptanceClosureIdentity(input: {
  accessToken: string;
  authUserId: string;
  closureId: string;
  subjectRef: string;
}) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.authUserId) ||
      input.authUserId === brokerSubject ||
      !/^clo_[A-Za-z0-9_-]{12,96}$/.test(input.closureId) ||
      !/^sub_[A-Za-z0-9_-]{12,96}$/.test(input.subjectRef)) {
    return false;
  }
  const admin = createAcceptanceAdminClient();
  const { data: userData, error: userError } = await admin.auth.getUser(input.accessToken);
  const user = userData?.user;
  if (userError || !user ||
      user.id !== input.authUserId ||
      typeof user.email !== "string" ||
      !user.email.toLowerCase().endsWith("@example.invalid") ||
      !user.email_confirmed_at) {
    return false;
  }
  const { data: contextData, error: contextError } = await admin.rpc(
    "get_account_closure_worker_context_v1",
    { p_closure_id: input.closureId },
  );
  const context = Array.isArray(contextData) ? contextData[0] : contextData;
  return !contextError &&
    !!context &&
    context.auth_user_id === user.id &&
    context.subject_ref === input.subjectRef;
}

Deno.serve(createAccountClosureAwsBridgeHandler({
  env: (name: string) => Deno.env.get(name),
  verifyClosureIdentity: verifyAcceptanceClosureIdentity,
  mintAwsBrokerToken: mintAcceptanceAwsBrokerToken,
  assumeRoleWithWebIdentity: async (input: {
    roleArn: string;
    webIdentityToken: string;
    roleSessionName: string;
    durationSeconds: number;
  }) => {
    const sts = new STSClient({ region });
    try {
      const result = await sts.send(new AssumeRoleWithWebIdentityCommand({
        RoleArn: input.roleArn,
        RoleSessionName: input.roleSessionName,
        WebIdentityToken: input.webIdentityToken,
        DurationSeconds: input.durationSeconds,
      }));
      const value = result.Credentials;
      if (!value?.AccessKeyId || !value.SecretAccessKey || !value.SessionToken || !value.Expiration) {
        throw new Error("sts_credentials_missing");
      }
      return {
        accessKeyId: value.AccessKeyId,
        secretAccessKey: value.SecretAccessKey,
        sessionToken: value.SessionToken,
        expiration: value.Expiration,
      };
    } finally {
      sts.destroy();
    }
  },
  completeTombstonePublish: async (input: {
    closureId: string;
    outboxId: string;
    expectedVersion: number;
    workerRef: string;
    subjectRef: string;
    tombstoneRef: string;
    evidenceBody: Record<string, unknown>;
  }) => {
    const admin = createAcceptanceAdminClient();
    const { data, error } = await admin.rpc("complete_account_closure_tombstone_publish_v1", {
      p_closure_id: input.closureId,
      p_outbox_id: input.outboxId,
      p_expected_version: input.expectedVersion,
      p_worker_ref: input.workerRef,
      p_subject_ref: input.subjectRef,
      p_tombstone_ref: input.tombstoneRef,
      p_evidence_body: input.evidenceBody,
    });
    if (error) {
      // Do not log the database error body; it may contain identifiers or payload details.
      throw new Error("supabase_tombstone_receipt_persistence_failed");
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.evidence_ref !== "string" ||
      typeof row.evidence_sha256 !== "string" ||
      row.tombstone_ref !== input.tombstoneRef ||
      row.verified !== true) {
      throw new Error("supabase_tombstone_receipt_not_verified");
    }
    return {
      evidenceRef: row.evidence_ref,
      evidenceSha256: row.evidence_sha256,
      tombstoneRef: row.tombstone_ref,
      verified: row.verified,
      duplicate: row.duplicate === true,
    };
  },
  invokeRecoveryWorker: async (input: {
    functionArn: string;
    credentials: {
      accessKeyId: string;
      secretAccessKey: string;
      sessionToken: string;
      expiration: Date;
    };
    event: Record<string, unknown>;
  }) => {
    const lambda = new LambdaClient({
      region,
      credentials: {
        accessKeyId: input.credentials.accessKeyId,
        secretAccessKey: input.credentials.secretAccessKey,
        sessionToken: input.credentials.sessionToken,
        expiration: input.credentials.expiration,
      },
    });
    try {
      const result = await lambda.send(new InvokeCommand({
        FunctionName: input.functionArn,
        InvocationType: "RequestResponse",
        Payload: new TextEncoder().encode(JSON.stringify(input.event)),
      }));
      return {
        statusCode: result.StatusCode,
        functionError: result.FunctionError,
        payload: result.Payload,
      };
    } finally {
      lambda.destroy();
    }
  },
}));
