import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { backupSupabaseStorage } from "./backup-supabase-storage.mjs";

function response(body, status=200, headers={}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers:{"content-type":"application/json",...headers}
  });
}

test("backs up nested objects, hashes bytes and emits a completion manifest", async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"gea-storage-backup-"));
  const output=path.join(root,"storage");
  const calls=[];
  const fetchImpl=async (url,init={}) => {
    const parsed=new URL(url);
    calls.push({parsed,init});
    if(parsed.pathname==="/storage/v1/bucket") return response([{name:"learner-files",id:"b1",public:false},{name:"empty",id:"b2",public:true}]);
    if(parsed.pathname==="/storage/v1/object/list/learner-files") {
      const body=JSON.parse(init.body);
      if(body.prefix==="") return response([{name:"folder",id:null,metadata:null},{name:"root.txt",id:"o1",metadata:{size:4,mimetype:"text/plain"}}]);
      if(body.prefix==="folder/") return response([{name:"child.txt",id:"o2",metadata:{size:5,mimetype:"text/plain"}}]);
      return response([]);
    }
    if(parsed.pathname==="/storage/v1/object/list/empty") return response([]);
    if(parsed.pathname==="/storage/v1/object/learner-files/root.txt") return response("ROOT",200,{"content-type":"text/plain"});
    if(parsed.pathname==="/storage/v1/object/learner-files/folder/child.txt") return response("CHILD",200,{"content-type":"text/plain"});
    throw new Error("Unexpected request " + parsed.pathname);
  };
  try {
    const result=await backupSupabaseStorage({
      supabaseUrl:"https://test-project.supabase.co",
      serviceRoleKey:"r".repeat(32),
      outputDir:output,
      fetchImpl,
      now:()=>new Date("2026-12-25T00:00:00.000Z")
    });
    assert.equal(result.complete,true);
    assert.equal(result.bucketCount,2);
    assert.equal(result.objectCount,2);
    assert.equal(result.totalBytes,9);
    assert.equal(await fs.readFile(path.join(output,"learner-files","root.txt"),"utf8"),"ROOT");
    assert.equal(await fs.readFile(path.join(output,"learner-files","folder","child.txt"),"utf8"),"CHILD");
    assert.equal(result.objects.find(x=>x.path==="root.txt").sha256,crypto.createHash("sha256").update("ROOT").digest("hex"));
    assert.equal((await fs.stat(path.join(output,"learner-files","root.txt"))).mode & 0o777,0o600);
    assert.ok(await fs.readFile(path.join(output,"COMPLETE"),"utf8").then(x=>x.includes("completed and verified")));
    assert.ok(calls.every(x=>x.init.headers.Authorization==="Bearer "+"r".repeat(32)));
    assert.ok(!JSON.stringify(result).includes("r".repeat(32)));
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});

test("fails closed and removes partial output after a failed download", async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"gea-storage-failure-"));
  const output=path.join(root,"storage");
  const fetchImpl=async url=>{
    const p=new URL(url).pathname;
    if(p==="/storage/v1/bucket") return response([{name:"private",id:"b1"}]);
    if(p==="/storage/v1/object/list/private") return response([{name:"bad.txt",id:"o1",metadata:{size:3}}]);
    if(p==="/storage/v1/object/private/bad.txt") return response("forbidden",403);
    throw new Error("Unexpected request " + p);
  };
  try {
    await assert.rejects(()=>backupSupabaseStorage({
      supabaseUrl:"https://test-project.supabase.co",
      serviceRoleKey:"s".repeat(32),
      outputDir:output,
      fetchImpl
    }),/returned HTTP 403/);
    await assert.rejects(()=>fs.access(output),{code:"ENOENT"});
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});

test("rejects path traversal names and writes no output", async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"gea-storage-path-"));
  const output=path.join(root,"storage");
  const fetchImpl=async url=>{
    const p=new URL(url).pathname;
    if(p==="/storage/v1/bucket") return response([{name:"private",id:"b1"}]);
    if(p==="/storage/v1/object/list/private") return response([{name:"../escape",id:"o1",metadata:{size:1}}]);
    throw new Error("Unexpected request " + p);
  };
  try {
    await assert.rejects(()=>backupSupabaseStorage({
      supabaseUrl:"https://test-project.supabase.co",
      serviceRoleKey:"s".repeat(32),
      outputDir:output,
      fetchImpl
    }),/Unsafe object name/);
    await assert.rejects(()=>fs.access(output),{code:"ENOENT"});
    await assert.rejects(()=>fs.access(path.join(root,"escape")),{code:"ENOENT"});
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});
