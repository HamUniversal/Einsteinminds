#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import {createReadStream, createWriteStream} from "node:fs";
import {Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
const EXPECTED_KEY_ARN = "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";
const CONTEXT = {Purpose:"einsteinminds-production-backup-v1",Environment:"production"};
async function hashFile(file){const h=crypto.createHash("sha256");for await(const c of createReadStream(file))h.update(c);return h.digest("hex");}
async function main(input,keyFile,output,metaFile){
  const kms=JSON.parse(await fs.readFile(keyFile,"utf8"));
  const key=Buffer.from(kms.Plaintext||"","base64");
  if(key.length!==32||typeof kms.CiphertextBlob!=="string"||kms.KeyId!==EXPECTED_KEY_ARN){key.fill(0);throw new Error("Invalid KMS GenerateDataKey response.");}
  const iv=crypto.randomBytes(12), cipher=crypto.createCipheriv("aes-256-gcm",key,iv);
  cipher.setAAD(Buffer.from(JSON.stringify(CONTEXT),"utf8"));
  const h=crypto.createHash("sha256");let bytes=0;
  const meter=new Transform({transform(chunk,_e,cb){bytes+=chunk.length;h.update(chunk);cb(null,chunk);}});
  try{
    await pipeline(createReadStream(input),meter,cipher,createWriteStream(output,{flags:"wx",mode:0o600}));
    const m={schemaVersion:"1",algorithm:"AES-256-GCM",kmsKeyArn:kms.KeyId,encryptionContext:CONTEXT,
      iv:iv.toString("base64"),authTag:cipher.getAuthTag().toString("base64"),kmsEncryptedDataKey:kms.CiphertextBlob,
      plaintextSha256:h.digest("hex"),plaintextBytes:bytes,encryptedSha256:await hashFile(output),
      encryptedBytes:(await fs.stat(output)).size,createdAt:new Date().toISOString()};
    await fs.writeFile(metaFile,JSON.stringify(m,null,2)+"\n",{flag:"wx",mode:0o600});
  }catch(e){await fs.rm(output,{force:true});await fs.rm(metaFile,{force:true});throw e;}
  finally{key.fill(0);}
}
const a=process.argv.slice(2);
if(a.length!==4){console.error("Usage: encrypt-backup-package.mjs <input> <kms-data-key-json> <output> <metadata-json>");process.exit(2);}
main(...a).catch(e=>{console.error("Backup encryption failed: "+e.message);process.exitCode=1;});
