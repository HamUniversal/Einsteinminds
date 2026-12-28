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
