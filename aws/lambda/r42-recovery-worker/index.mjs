import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createR42RecoveryWorker } from "./worker.mjs";

const client = new S3Client({ region: "us-west-2" });
const s3 = {
  headObject: input => client.send(new HeadObjectCommand(input)),
  getObject: input => client.send(new GetObjectCommand(input)),
  putObject: input => client.send(new PutObjectCommand(input)),
};

export const handler = createR42RecoveryWorker({ s3 });
