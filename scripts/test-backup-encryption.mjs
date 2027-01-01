import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
const root=process.cwd(),tmp=await fs.mkdtemp(path.join(os.tmpdir(),"em-backup-crypto-"));
const run=(script,args)=>{const r=spawnSync(process.execPath,[path.join(root,script),...args],{encoding:"utf8"});if(r.status!==0)throw new Error(r.stderr||r.stdout||script+" failed");};
try{
 const input=path.join(tmp,"in.tar.gz"),kms=path.join(tmp,"kms.json"),enc=path.join(tmp,"out.enc"),meta=path.join(tmp,"out.meta.json"),out=path.join(tmp,"out.tar.gz");
 const sample=Buffer.concat([Buffer.from("synthetic backup fixture\n"),crypto.randomBytes(8192)]),key=crypto.randomBytes(32);
 await fs.writeFile(input,sample);
 await fs.writeFile(kms,JSON.stringify({Plaintext:key.toString("base64"),CiphertextBlob:crypto.randomBytes(64).toString("base64"),KeyId:"arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c"}),{mode:0o600});
 run("scripts/encrypt-backup-package.mjs",[input,kms,enc,meta]);
 const m=JSON.parse(await fs.readFile(meta,"utf8"));
 assert.equal(m.algorithm,"AES-256-GCM");assert.equal(m.plaintextBytes,sample.length);
 assert.equal(m.plaintextSha256,crypto.createHash("sha256").update(sample).digest("hex"));
 assert.equal(JSON.stringify(m).includes(key.toString("base64")),false);
 const decryptedKms=path.join(tmp,"decrypted-kms.json");
 await fs.writeFile(decryptedKms,JSON.stringify({Plaintext:key.toString("base64"),KeyId:"arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c"}),{mode:0o600});
 run("scripts/decrypt-backup-package.mjs",[enc,meta,decryptedKms,out]);
 assert.deepEqual(await fs.readFile(out),sample);
 const corrupt=path.join(tmp,"corrupt.enc"),bad=path.join(tmp,"bad.tar.gz");
 const bytes=await fs.readFile(enc);bytes[Math.floor(bytes.length/2)]^=1;await fs.writeFile(corrupt,bytes);
 const r=spawnSync(process.execPath,[path.join(root,"scripts/decrypt-backup-package.mjs"),corrupt,meta,decryptedKms,bad],{encoding:"utf8"});
 assert.notEqual(r.status,0);await assert.rejects(fs.access(bad));
 console.log("Backup encryption tests passed: AES-256-GCM round-trip, KMS-wrapped key, SHA-256/size validation and tamper rejection.");
}finally{await fs.rm(tmp,{recursive:true,force:true});}
