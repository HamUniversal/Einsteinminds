import {
  DecryptCommand,
  GenerateDataKeyCommand,
  KMSClient,
} from "@aws-sdk/client-kms";
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createR42RecoveryWorker } from "./worker.mjs";

const region = "us-west-2";
const s3Client = new S3Client({ region });
const kmsClient = new KMSClient({ region });
const s3 = {
  headObject: input => s3Client.send(new HeadObjectCommand(input)),
  getObject: input => s3Client.send(new GetObjectCommand(input)),
  putObject: input => s3Client.send(new PutObjectCommand(input)),
};
const kms = {
  generateDataKey: input => kmsClient.send(new GenerateDataKeyCommand(input)),
  decrypt: input => kmsClient.send(new DecryptCommand(input)),
};

export const handler = createR42RecoveryWorker({ s3, kms });
