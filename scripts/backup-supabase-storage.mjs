#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PAGE_SIZE = 100;
const MAX_OBJECTS = 100000;
const MAX_DEPTH = 32;

function safeSegment(value, label) {
  if (typeof value !== "string" || !value || value === "." || value === ".."
    || value.includes("/") || value.includes("\\") || value.includes("\0")) {
    throw new Error("Unsafe " + label + " returned by Storage API.");
  }
  return value;
}

function safePath(root, parts) {
  const candidate = path.resolve(root, ...parts);
  const relative = path.relative(root, candidate);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("Storage object path escaped backup directory.");
  }
  return candidate;
}

function apiUrl(base, endpoint) {
  return new URL(endpoint, base.endsWith("/") ? base : base + "/");
}

async function streamObjectToFile(response, target, listedSize, objectKey) {
  if (!response.body) throw new Error("Storage object " + objectKey + " has no response body.");

  const partialPath = target + ".partial-" + crypto.randomUUID();
  const digest = crypto.createHash("sha256");
  let sizeBytes = 0;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      sizeBytes += bytes.length;
      if (Number.isFinite(listedSize) && sizeBytes > listedSize) {
        callback(new Error("Storage object size exceeds the listed size for " + objectKey + "."));
        return;
      }
      digest.update(bytes);
      callback(null, bytes);
    }
  });

  try {
    // Pipe the web response body directly to a private file. Do not buffer the
    // whole object in memory; pipeline also propagates backpressure and errors.
    await pipeline(
      Readable.fromWeb(response.body),
      meter,
      createWriteStream(partialPath, {flags:"wx", mode:0o600})
    );
    if (Number.isFinite(listedSize) && sizeBytes !== listedSize) {
      throw new Error("Storage object size mismatch for " + objectKey + ".");
    }
    await fs.chmod(partialPath, 0o600);
    await fs.rename(partialPath, target);
    return {sizeBytes, sha256:digest.digest("hex")};
  } catch (error) {
    await fs.rm(partialPath, {force:true});
    throw error;
  }
}

async function jsonResponse(response, operation) {
  const body = await response.text();
  if (!response.ok) throw new Error(operation + " returned HTTP " + response.status + ": " + body.slice(0, 400));
  try { return JSON.parse(body); }
  catch { throw new Error(operation + " returned invalid JSON."); }
}

export async function backupSupabaseStorage({
  supabaseUrl,
  serviceRoleKey,
  outputDir,
  fetchImpl = fetch,
  now = () => new Date(),
}) {
  if (typeof supabaseUrl !== "string" || !/^https?:\/\//i.test(supabaseUrl)) throw new Error("SUPABASE_URL must be an HTTP(S) URL.");
  if (typeof serviceRoleKey !== "string" || serviceRoleKey.length < 16) throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing or invalid.");
  if (typeof outputDir !== "string" || !outputDir.trim()) throw new Error("Storage backup output directory is required.");
  const base = new URL(supabaseUrl);
  if (base.username || base.password || base.search || base.hash) throw new Error("SUPABASE_URL must not contain credentials, query parameters or fragments.");
  if (base.protocol !== "https:" && !["localhost", "127.0.0.1", "::1"].includes(base.hostname)) throw new Error("HTTPS is required outside local development.");

  const finalDir = path.resolve(outputDir);
  const parentDir = path.dirname(finalDir);
  await fs.mkdir(parentDir, {recursive:true, mode:0o700});
  try {
    await fs.access(finalDir);
    throw new Error("Storage backup output already exists; refusing to overwrite it.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const tempDir = await fs.mkdtemp(path.join(parentDir, "." + path.basename(finalDir) + ".tmp-"));
  await fs.chmod(tempDir, 0o700);
  const headers = {apikey:serviceRoleKey, Authorization:"Bearer " + serviceRoleKey};
  const manifest = {
    schemaVersion:"1.0.0",
    source:base.origin,
    capturedAt:now().toISOString(),
    complete:false,
    bucketCount:0,
    objectCount:0,
    totalBytes:0,
    buckets:[],
    objects:[]
  };
  const seenObjects = new Set();

  const request = async (endpoint, init, operation) => {
    const response = await fetchImpl(apiUrl(base.href, endpoint), {
      ...init,
      headers:{...headers, ...(init?.headers || {})}
    });
    return response;
  };

  try {
    const bucketResponse = await request("storage/v1/bucket", {method:"GET"}, "List Storage buckets");
    const buckets = await jsonResponse(bucketResponse, "List Storage buckets");
    if (!Array.isArray(buckets)) throw new Error("Storage bucket inventory is not an array.");
    manifest.bucketCount = buckets.length;

    for (const bucket of buckets) {
      const bucketName = safeSegment(bucket?.name, "bucket name");
      const bucketRoot = safePath(tempDir, [bucketName]);
      await fs.mkdir(bucketRoot, {recursive:true, mode:0o700});
      manifest.buckets.push({
        name:bucketName,
        id:typeof bucket.id === "string" ? bucket.id : null,
        public:bucket.public === true,
        fileSizeLimit:bucket.file_size_limit ?? null,
        allowedMimeTypes:Array.isArray(bucket.allowed_mime_types) ? bucket.allowed_mime_types : null
      });

      const pending = [{prefix:"", depth:0}];
      const seenPrefixes = new Set();
      while (pending.length) {
        const itemPrefix = pending.shift();
        if (itemPrefix.depth > MAX_DEPTH) throw new Error("Storage folder nesting exceeds safety limit.");
        const folderKey = bucketName + "/" + itemPrefix.prefix;
        if (seenPrefixes.has(folderKey)) throw new Error("Duplicate Storage folder path encountered.");
        seenPrefixes.add(folderKey);

        let offset = 0;
        while (true) {
          const endpoint = "storage/v1/object/list/" + encodeURIComponent(bucketName);
          const listingResponse = await request(endpoint, {
            method:"POST",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify({
              prefix:itemPrefix.prefix,
              limit:PAGE_SIZE,
              offset,
              sortBy:{column:"name",order:"asc"}
            })
          }, "List Storage objects in " + bucketName + "/" + itemPrefix.prefix);
          const entries = await jsonResponse(listingResponse, "List Storage objects in " + bucketName);
          if (!Array.isArray(entries)) throw new Error("Storage object listing is not an array.");

          for (const entry of entries) {
            const name = safeSegment(entry?.name, "object name");
            if (entry.id === null || (entry.id === undefined && !entry.metadata)) {
              pending.push({prefix:itemPrefix.prefix + name + "/", depth:itemPrefix.depth + 1});
              continue;
            }
            const objectName = itemPrefix.prefix + name;
            const key = bucketName + "/" + objectName;
            if (seenObjects.has(key)) throw new Error("Duplicate Storage object path: " + key);
            seenObjects.add(key);
            if (seenObjects.size > MAX_OBJECTS) throw new Error("Storage object count exceeded safety limit.");

            const encoded = objectName.split("/").map(encodeURIComponent).join("/");
            const downloadEndpoint = "storage/v1/object/" + encodeURIComponent(bucketName) + "/" + encoded;
            const downloadResponse = await request(downloadEndpoint, {method:"GET"}, "Download " + key);
            if (!downloadResponse.ok) {
              const failure = await downloadResponse.text();
              throw new Error("Download " + key + " returned HTTP " + downloadResponse.status + ": " + failure.slice(0,400));
            }
            const listedSize = entry.metadata?.size === undefined || entry.metadata?.size === null
              ? null
              : Number(entry.metadata.size);
            if (listedSize !== null && (!Number.isSafeInteger(listedSize) || listedSize < 0)) {
              throw new Error("Storage object listing has an invalid size for " + key + ".");
            }

            const target = safePath(bucketRoot, objectName.split("/"));
            await fs.mkdir(path.dirname(target), {recursive:true, mode:0o700});
            const stored = await streamObjectToFile(downloadResponse, target, listedSize, key);
            manifest.objects.push({
              bucket:bucketName,
              path:objectName,
              sizeBytes:stored.sizeBytes,
              contentType:downloadResponse.headers?.get?.("content-type") ?? entry.metadata?.mimetype ?? null,
              sha256:stored.sha256,
              updatedAt:entry.updated_at ?? entry.created_at ?? null
            });
            manifest.objectCount += 1;
            manifest.totalBytes += stored.sizeBytes;
          }
          if (entries.length < PAGE_SIZE) break;
          offset += PAGE_SIZE;
        }
      }
    }

    manifest.buckets.sort((a,b)=>a.name.localeCompare(b.name));
    manifest.objects.sort((a,b)=>(a.bucket+"/"+a.path).localeCompare(b.bucket+"/"+b.path));
    manifest.complete = true;
    await fs.writeFile(path.join(tempDir,"MANIFEST.json"), JSON.stringify(manifest,null,2)+"\n", {flag:"wx",mode:0o600});
    await fs.writeFile(path.join(tempDir,"COMPLETE"), "All bucket listings and object downloads completed and verified.\n", {flag:"wx",mode:0o600});
    await fs.chmod(path.join(tempDir,"MANIFEST.json"),0o600);
    await fs.chmod(path.join(tempDir,"COMPLETE"),0o600);
    await fs.rename(tempDir, finalDir);
    return manifest;
  } catch (error) {
    await fs.rm(tempDir,{recursive:true,force:true});
    throw error;
  }
}

async function main() {
  const outputDir = process.argv[2];
  if (!outputDir) throw new Error("Usage: node scripts/backup-supabase-storage.mjs <output-directory>");
  const result = await backupSupabaseStorage({
    supabaseUrl:process.env.SUPABASE_URL,
    serviceRoleKey:process.env.SUPABASE_SERVICE_ROLE_KEY,
    outputDir
  });
  console.log("Supabase Storage backup complete: " + result.bucketCount + " buckets, " + result.objectCount + " objects, " + result.totalBytes + " bytes.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
