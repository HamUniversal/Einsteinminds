import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PRODUCTION_PROJECT_REF, verifySupabaseBackupPackage } from "./verify-supabase-backup-package.mjs";

async function write(root,relative,value) {
  const filename=path.join(root,relative);
  await fs.mkdir(path.dirname(filename),{recursive:true,mode:0o700});
  await fs.writeFile(filename,value,{mode:0o600});
}
async function makePackage(root) {
  const bundleHash = "a".repeat(64);
  const objects={
    "roles.sql":"-- role backup\n",
    "schema.sql":"-- app schema\n",
    "auth-storage-schema.sql":"-- review-only schema artifact\n",
    "data.sql":"-- application-only data dump; managed Auth/Storage data is separate\n",
    "auth-storage-data.sql":"COPY auth.users (id) FROM stdin;\n\\.\nCOPY storage.buckets (id) FROM stdin;\n\\.\nCOPY storage.objects (id) FROM stdin;\n\\.\n",
    "BACKUP_SCOPE.txt":"Auth data contains credentials. Storage object bytes are downloaded separately using the Storage API.\n",
    "account-data-lifecycle-inventory-v1.mjs":"export const ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION='1.0.0';\n",
    "production-edge-functions-source-bundle.json":JSON.stringify({
      projectRef:PRODUCTION_PROJECT_REF,functionCount:12,distinctBundleCount:1,
      functions:Array.from({length:12},(_,i)=>({slug:"synthetic-"+i,version:1,bundleSha256:bundleHash,files:["index.ts"]})),
      bundles:{[bundleHash]:{"index.ts":"export default {};"}}
    }),
    "storage-objects/MANIFEST.json":JSON.stringify({
      complete:true,bucketCount:1,objectCount:1,totalBytes:5,
      buckets:[{name:"private"}],
      objects:[{bucket:"private",path:"a.txt",sizeBytes:5,sha256:crypto.createHash("sha256").update("hello").digest("hex")}]
    }),
    "storage-objects/COMPLETE":"All bucket listings and object downloads completed and verified.\n",
    "storage-objects/private/a.txt":"hello"
  };
  for(const [name,value] of Object.entries(objects)) await write(root,name,value);
  const sums=[];
  for(const [name,value] of Object.entries(objects)) {
    sums.push(crypto.createHash("sha256").update(value).digest("hex")+"  "+name);
  }
  await write(root,"SHA256SUMS",sums.join("\n")+"\n");
}
test("verifies complete package, all storage bytes and safe non-production target",async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),"gea-package-ok-"));
 const root=path.join(base,"backup");
 try {
  await makePackage(root);
  const streamedFiles=[];
  const result=await verifySupabaseBackupPackage({
   backupDir:root,
   targetProjectRef:"vtxgzbpywzfsxuqrbcfn",
   createReadStreamImpl:filename=>{streamedFiles.push(path.relative(root,filename));return createReadStream(filename);}
  });
  assert.ok(streamedFiles.includes("roles.sql"));
  assert.ok(streamedFiles.includes("data.sql"));
  assert.ok(streamedFiles.includes("auth-storage-data.sql"));
  assert.ok(streamedFiles.includes("storage-objects/private/a.txt"));
  assert.equal(result.verified,true);
  assert.equal(result.restorePerformed,false);
  assert.equal(result.storageObjectCount,1);
  assert.equal(result.checksumCount,11);
  assert.equal(result.requiredArtifacts,10);
 } finally {await fs.rm(base,{recursive:true,force:true});}
});
test("rejects production target",async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),"gea-package-prod-"));
 const root=path.join(base,"backup");
 try {
  await makePackage(root);
  await assert.rejects(()=>verifySupabaseBackupPackage({backupDir:root,targetProjectRef:PRODUCTION_PROJECT_REF}),/Refusing recovery preflight/);
 } finally {await fs.rm(base,{recursive:true,force:true});}
});
test("requires Auth/Storage rows in their dedicated dump, not application data.sql",async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),"gea-package-managed-dump-"));
 const root=path.join(base,"backup");
 try {
  await makePackage(root);
  const missing = "COPY storage.objects (id) FROM stdin;\n\\.\n";
  const authStoragePath=path.join(root,"auth-storage-data.sql");
  const authStorage=(await fs.readFile(authStoragePath,"utf8")).replace(missing,"");
  await write(root,"auth-storage-data.sql",authStorage);
  const names=["roles.sql","schema.sql","auth-storage-schema.sql","data.sql","auth-storage-data.sql","BACKUP_SCOPE.txt","account-data-lifecycle-inventory-v1.mjs","production-edge-functions-source-bundle.json","storage-objects/MANIFEST.json","storage-objects/COMPLETE","storage-objects/private/a.txt"];
  const sums=[];
  for(const name of names) sums.push(crypto.createHash("sha256").update(await fs.readFile(path.join(root,name))).digest("hex")+"  "+name);
  await write(root,"SHA256SUMS",sums.join("\n")+"\n");
  await assert.rejects(()=>verifySupabaseBackupPackage({backupDir:root,targetProjectRef:"vtxgzbpywzfsxuqrbcfn"}),/Separate Auth\/Storage data dump is missing/);
 } finally {await fs.rm(base,{recursive:true,force:true});}
});
test("rejects tampered storage object even when package checksums are adjusted",async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),"gea-package-tamper-"));
 const root=path.join(base,"backup");
 try {
  await makePackage(root);
  await write(root,"storage-objects/private/a.txt","HELLO");
  const oldSums=(await fs.readFile(path.join(root,"SHA256SUMS"),"utf8")).split(/\r?\n/).filter(Boolean);
  const changed=crypto.createHash("sha256").update("HELLO").digest("hex")+"  storage-objects/private/a.txt";
  const newSums=oldSums.filter(x=>!x.endsWith("  storage-objects/private/a.txt"));
  newSums.push(changed);
  await write(root,"SHA256SUMS",newSums.join("\n")+"\n");
  await assert.rejects(()=>verifySupabaseBackupPackage({backupDir:root,targetProjectRef:"vtxgzbpywzfsxuqrbcfn"}),/Storage object content integrity mismatch/);
 } finally {await fs.rm(base,{recursive:true,force:true});}
});
