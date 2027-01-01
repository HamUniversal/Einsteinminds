#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import {createReadStream,createWriteStream} from "node:fs";
import {Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
const EXPECTED_KEY_ARN="arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";
const CONTEXT={Purpose:"einsteinminds-production-backup-v1",Environment:"production"};
async function hashFile(file){const h=crypto.createHash("sha256");for await(const c of createReadStream(file))h.update(c);return h.digest("hex");}
async function main(input,metaFile,kmsFile,output){
  const m=JSON.parse(await fs.readFile(metaFile,"utf8")),kms=JSON.parse(await fs.readFile(kmsFile,"utf8"));
  if(m.schemaVersion!=="1"||m.algorithm!=="AES-256-GCM"||JSON.stringify(m.encryptionContext)!==JSON.stringify(CONTEXT)
    ||m.kmsKeyArn!==EXPECTED_KEY_ARN||kms.KeyId!==EXPECTED_KEY_ARN||typeof m.kmsEncryptedDataKey!=="string")throw new Error("Invalid backup metadata/context.");
  if(await hashFile(input)!==m.encryptedSha256)throw new Error("Encrypted package SHA-256 mismatch.");
  const key=Buffer.from(kms.Plaintext||"","base64");
  if(key.length!==32){key.fill(0);throw new Error("KMS Decrypt did not return an AES-256 key.");}
  const iv=Buffer.from(m.iv||"","base64"),tag=Buffer.from(m.authTag||"","base64");
  if(iv.length!==12||tag.length!==16){key.fill(0);throw new Error("Invalid GCM IV or authentication tag.");}
  const decipher=crypto.createDecipheriv("aes-256-gcm",key,iv);
  decipher.setAAD(Buffer.from(JSON.stringify(CONTEXT),"utf8"));decipher.setAuthTag(tag);
  const h=crypto.createHash("sha256");let bytes=0;
  const meter=new Transform({transform(chunk,_e,cb){bytes+=chunk.length;h.update(chunk);cb(null,chunk);}});
  const partial=output+".partial";
  try{
    await fs.rm(partial,{force:true});
    await pipeline(createReadStream(input),decipher,meter,createWriteStream(partial,{flags:"wx",mode:0o600}));
    if(h.digest("hex")!==m.plaintextSha256||bytes!==m.plaintextBytes)throw new Error("Decrypted package hash/size mismatch.");
    await fs.rename(partial,output);
  }catch(e){await fs.rm(partial,{force:true});await fs.rm(output,{force:true});throw e;}
  finally{key.fill(0);}
}
const a=process.argv.slice(2);
if(a.length!==4){console.error("Usage: decrypt-backup-package.mjs <encrypted-input> <metadata-json> <kms-decrypted-key-json> <output>");process.exit(2);}
main(...a).catch(e=>{console.error("Backup decrypt/verification failed: "+e.message);process.exitCode=1;});
