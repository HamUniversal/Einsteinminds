#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const PRODUCTION_PROJECT_REF = "fxxjainrhtdezyzbqynn";

function safeRelativePath(value) {
  if (typeof value !== "string" || !value || path.isAbsolute(value)
    || value.includes("\\") || value.split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("Unsafe path in backup checksum manifest.");
  }
  return value;
}

async function regularFilePath(root, relative) {
  const safe = safeRelativePath(relative);
  const filename = path.resolve(root, safe);
  const relativeCheck = path.relative(root, filename);
  if (!relativeCheck || relativeCheck === ".." || relativeCheck.startsWith(".." + path.sep) || path.isAbsolute(relativeCheck)) {
    throw new Error("Backup file path escapes backup root.");
  }
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Backup entry is not a regular file: " + safe);
  return filename;
}

async function readRegularFile(root, relative) {
  return fs.readFile(await regularFilePath(root, relative));
}

async function hashRegularFile(root, relative, createReadStreamImpl = createReadStream) {
  const filename = await regularFilePath(root, relative);
  const digest = crypto.createHash("sha256");
  let sizeBytes = 0;
  for await (const chunk of createReadStreamImpl(filename)) {
    sizeBytes += chunk.length;
    if (!Number.isSafeInteger(sizeBytes)) throw new Error("Backup file is too large to safely account for: " + relative);
    digest.update(chunk);
  }
  return {sha256:digest.digest("hex"), sizeBytes};
}

async function findRequiredAuthStorageDataDumpSections(root, createReadStreamImpl = createReadStream) {
  // The backup helper deliberately keeps application rows in data.sql and
  // managed Auth/Storage rows in a separate PostgreSQL 17 dump.
  const filename = await regularFilePath(root, "auth-storage-data.sql");
  const stream = createReadStreamImpl(filename);
  const lines = createInterface({input:stream, crlfDelay:Infinity});
  const requirements = [
    ["auth_users", /^COPY auth[.]users\s*\(/],
    ["storage_buckets", /^COPY storage[.]buckets\s*\(/],
    ["storage_objects", /^COPY storage[.]objects\s*\(/],
  ];
  const found = new Set();
  try {
    for await (const line of lines) {
      for (const [key, pattern] of requirements) {
        if (pattern.test(line)) found.add(key);
      }
      if (found.size === requirements.length) break;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  return found;
}

export async function verifySupabaseBackupPackage({
  backupDir,
  targetProjectRef,
  createReadStreamImpl = createReadStream,
}) {
  if (typeof backupDir !== "string" || !backupDir.trim()) throw new Error("Backup directory is required.");
  if (typeof targetProjectRef !== "string" || !/^[a-z0-9]{20}$/.test(targetProjectRef)) {
    throw new Error("A valid isolated target Supabase project ref is required.");
  }
  if (targetProjectRef === PRODUCTION_PROJECT_REF) {
    throw new Error("Refusing recovery preflight against the Einstein Minds production project.");
  }

  const root = await fs.realpath(path.resolve(backupDir));
  const checksumBytes = await readRegularFile(root, "SHA256SUMS");
  const checksumText = checksumBytes.toString("utf8");
  const entries = checksumText.split(/\r?\n/).filter(Boolean);
  if (!entries.length) throw new Error("SHA256SUMS is empty.");
  const expected = new Map();
  for (const line of entries) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!match) throw new Error("Malformed SHA256SUMS entry.");
    const relative = safeRelativePath(match[2]);
    if (expected.has(relative)) throw new Error("Duplicate checksum entry: " + relative);
    expected.set(relative, match[1]);
  }

  const required = [
    "roles.sql",
    "schema.sql",
    "auth-storage-schema.sql",
    "data.sql",
    "auth-storage-data.sql",
    "BACKUP_SCOPE.txt",
    "account-data-lifecycle-inventory-v1.mjs",
    "production-edge-functions-source-bundle.json",
    "storage-objects/MANIFEST.json",
    "storage-objects/COMPLETE",
  ];
  for (const relative of required) {
    if (!expected.has(relative)) throw new Error("Required backup artifact is missing from SHA256SUMS: " + relative);
  }
  const verifiedFiles = new Map();
  for (const [relative, sha] of expected) {
    const integrity = await hashRegularFile(root, relative, createReadStreamImpl);
    if (integrity.sha256 !== sha) throw new Error("SHA-256 mismatch: " + relative);
    verifiedFiles.set(relative, integrity);
  }

  const scope = (await readRegularFile(root,"BACKUP_SCOPE.txt")).toString("utf8");
  if (!scope.includes("Auth data contains credentials")) throw new Error("Backup scope disclosure is incomplete.");
  if (!scope.includes("Storage object bytes are downloaded separately")) throw new Error("Backup scope does not attest Storage object download.");

  const dumpSections = await findRequiredAuthStorageDataDumpSections(root, createReadStreamImpl);
  if (dumpSections.size !== 3) {
    throw new Error("Separate Auth/Storage data dump is missing a required metadata COPY section.");
  }

  const edge = JSON.parse((await readRegularFile(root,"production-edge-functions-source-bundle.json")).toString("utf8"));
  if (edge.projectRef !== PRODUCTION_PROJECT_REF || edge.functionCount !== 12
    || !Array.isArray(edge.functions) || edge.functions.length !== edge.functionCount
    || !edge.bundles || typeof edge.bundles !== "object"
    || Object.keys(edge.bundles).length !== edge.distinctBundleCount) {
    throw new Error("Production Edge Function source archive metadata is incomplete.");
  }
  const seenFunctionSlugs = new Set();
  for (const fn of edge.functions) {
    if (typeof fn.slug !== "string" || !fn.slug || seenFunctionSlugs.has(fn.slug)
      || !Number.isInteger(fn.version) || fn.version < 1 || !Array.isArray(fn.files) || fn.files.length === 0) {
      throw new Error("Production Edge Function archive has an invalid or duplicate function entry.");
    }
    seenFunctionSlugs.add(fn.slug);
    if (!/^[a-f0-9]{64}$/.test(fn.bundleSha256 || "") || !edge.bundles[fn.bundleSha256]) {
      throw new Error("Edge Function bundle fingerprint is missing: " + fn.slug);
    }
    for (const file of fn.files || []) {
      if (typeof edge.bundles[fn.bundleSha256][file] !== "string") {
        throw new Error("Edge Function source file is missing: " + fn.slug + "/" + file);
      }
    }
  }

  const storage = JSON.parse((await readRegularFile(root,"storage-objects/MANIFEST.json")).toString("utf8"));
  const marker = (await readRegularFile(root,"storage-objects/COMPLETE")).toString("utf8");
  if (storage.complete !== true || !marker.includes("completed and verified")) {
    throw new Error("Storage object backup is not complete.");
  }
  if (storage.objectCount !== (storage.objects || []).length || storage.bucketCount !== (storage.buckets || []).length) {
    throw new Error("Storage backup object/bucket count mismatch.");
  }
  const storageBytes = new Set();
  for (const object of storage.objects || []) {
    const key = "storage-objects/" + safeRelativePath(object.bucket + "/" + object.path);
    const integrity = verifiedFiles.get(key);
    if (!integrity) throw new Error("Storage object is absent from outer SHA256SUMS: " + key);
    if (integrity.sha256 !== object.sha256 || integrity.sizeBytes !== object.sizeBytes) {
      throw new Error("Storage object content integrity mismatch: " + object.bucket + "/" + object.path);
    }
    storageBytes.add(key);
  }
  for (const relative of expected.keys()) {
    if (relative.startsWith("storage-objects/") && relative !== "storage-objects/MANIFEST.json" && relative !== "storage-objects/COMPLETE" && !storageBytes.has(relative)) {
      throw new Error("Unreferenced file exists in Storage backup: " + relative);
    }
  }

  const requiredNames = required;
  return {
    verified: true,
    targetProjectRef,
    productionTargetRejected: true,
    checksumCount: expected.size,
    requiredArtifacts: requiredNames.length,
    edgeFunctionCount: edge.functionCount,
    storageBucketCount: storage.bucketCount,
    storageObjectCount: storage.objectCount,
    storageBytes: storage.totalBytes,
    restorePerformed: false,
    disposition: "package_integrity_verified_no_restore_performed",
  };
}

async function main() {
  const backupDir = process.argv[2];
  const targetArg = process.argv.indexOf("--target-project-ref");
  const targetProjectRef = targetArg >= 0 ? process.argv[targetArg + 1] : undefined;
  const result = await verifySupabaseBackupPackage({backupDir,targetProjectRef});
  console.log(JSON.stringify(result,null,2));
  console.log("No restore was performed.");
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
