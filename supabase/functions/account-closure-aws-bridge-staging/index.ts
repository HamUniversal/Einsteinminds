import { createClient } from "npm:@supabase/supabase-js@2.121.0";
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

Deno.serve(createAccountClosureAwsBridgeHandler({
  env: (name: string) => Deno.env.get(name),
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
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceRoleKey) throw new Error("supabase_receipt_store_not_configured");
    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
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
