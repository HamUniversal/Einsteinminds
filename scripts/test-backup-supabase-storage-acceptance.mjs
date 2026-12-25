#!/usr/bin/env node
/**
 * Hosted integration smoke for the streamed Supabase Storage backup helper.
 *
 * Safety: hard-pinned to the dedicated Acceptance project. Creates one private
 * synthetic bucket with two tiny objects, backs it up, verifies bytes and
 * SHA-256, then removes the objects and bucket and independently verifies
 * cleanup. Never runs against production.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { backupSupabaseStorage } from "./backup-supabase-storage.mjs";

const ACCEPTANCE_REF = "vtxgzbpywzfsxuqrbcfn";

function required(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(label + " is required.");
  }
  return value.trim();
}

function apiUrl(base, endpoint) {
  return new URL(endpoint, base.endsWith("/") ? base : base + "/");
}

async function request(base, serviceKey, endpoint, init = {}) {
  const response = await fetch(apiUrl(base, endpoint), {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      ...(init.headers || {}),
    },
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error("Storage API " + endpoint + " returned HTTP " + response.status + ": " + body.slice(0, 300));
  }
  return body ? JSON.parse(body) : null;
}

function objectPath(bucket, objectPath) {
  return "storage/v1/object/" + encodeURIComponent(bucket) + "/" +
    objectPath.split("/").map(encodeURIComponent).join("/");
}

async function main() {
  const base = required(process.env.SUPABASE_ACCEPTANCE_URL, "SUPABASE_ACCEPTANCE_URL");
  const serviceKey = required(process.env.SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY, "SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY");
  const parsed = new URL(base);
  if (parsed.protocol !== "https:" || parsed.hostname !== ACCEPTANCE_REF + ".supabase.co"
    || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Refusing to run Storage smoke outside the pinned Acceptance project.");
  }
  if (serviceKey.length < 16) throw new Error("Acceptance service-role credential is invalid.");

  const run = String(process.env.GITHUB_RUN_ID || Date.now()).replace(/[^0-9]/g, "");
  const attempt = String(process.env.GITHUB_RUN_ATTEMPT || "1").replace(/[^0-9]/g, "");
  const bucket = ("r42-backup-smoke-" + run + "-" + attempt).slice(0, 100);
  const objects = new Map([
    ["root.txt", Buffer.from("GEA synthetic Storage backup root " + run + "\n", "utf8")],
    ["nested/deeper/child.txt", Buffer.from("GEA synthetic nested Storage object " + run + "\n", "utf8")],
  ]);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "r42-storage-acceptance-"));
  const outputDir = path.join(tempRoot, "storage-backup");
  let createdBucket = false;
  let primaryError = null;
  let cleanupError = null;

  try {
    const existing = await request(base, serviceKey, "storage/v1/bucket", { method: "GET" });
    if (!Array.isArray(existing)) throw new Error("Acceptance bucket inventory is not an array.");
    if (existing.some(item => item?.name === bucket)) {
      throw new Error("Unique smoke bucket already exists; refusing to reuse or delete it.");
    }
    // The backup helper inventories every bucket. Refuse to copy any existing
    // Acceptance objects into this test's temporary backup directory.
    for (const item of existing) {
      const entries = await request(base, serviceKey, "storage/v1/object/list/" + encodeURIComponent(item.name), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefix: "", limit: 100, offset: 0 }),
      });
      if (!Array.isArray(entries) || entries.length !== 0) {
        throw new Error("Existing Acceptance bucket contains data; refusing to include it in the smoke backup.");
      }
    }

    await request(base, serviceKey, "storage/v1/bucket", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: bucket, public: false }),
    });
    createdBucket = true;

    for (const [name, bytes] of objects) {
      await request(base, serviceKey, objectPath(bucket, name), {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8", "x-upsert": "false" },
        body: bytes,
      });
    }

    const manifest = await backupSupabaseStorage({
      supabaseUrl: base,
      serviceRoleKey: serviceKey,
      outputDir,
    });
    assert.equal(manifest.complete, true);
    assert.equal(manifest.bucketCount, existing.length + 1);
    assert.equal(manifest.objectCount, 2);
    assert.equal(manifest.totalBytes, [...objects.values()].reduce((n, item) => n + item.length, 0));
    const backedUpBucket = manifest.buckets.find(item => item.name === bucket);
    assert.ok(backedUpBucket, "Backup manifest is missing the synthetic bucket.");
    assert.equal(backedUpBucket.public, false);
    for (const item of existing) {
      assert.ok(manifest.buckets.some(entry => entry.name === item.name), "Backup omitted pre-existing empty Acceptance bucket " + item.name);
    }

    for (const [name, expectedBytes] of objects) {
      const localPath = path.join(outputDir, bucket, ...name.split("/"));
      const actualBytes = await fs.readFile(localPath);
      assert.deepEqual(actualBytes, expectedBytes, "Restored bytes differ for " + name);
      const expectedHash = crypto.createHash("sha256").update(expectedBytes).digest("hex");
      const entry = manifest.objects.find(item => item.path === name);
      assert.ok(entry, "Backup manifest is missing " + name);
      assert.equal(entry.sha256, expectedHash, "SHA-256 mismatch for " + name);
      assert.equal(entry.sizeBytes, expectedBytes.length, "Size mismatch for " + name);
    }

    const marker = await fs.readFile(path.join(outputDir, "COMPLETE"), "utf8");
    assert.match(marker, /completed and verified/i);
    console.log("Acceptance Storage backup round-trip passed: 1 private synthetic bucket, 2 nested objects, " +
      manifest.totalBytes + " bytes verified by SHA-256.");
  } catch (error) {
    primaryError = error;
  } finally {
    if (createdBucket) {
      try {
        await request(base, serviceKey, "storage/v1/object/" + encodeURIComponent(bucket), {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prefixes: [...objects.keys()] }),
        });
        const remaining = await request(base, serviceKey, "storage/v1/object/list/" + encodeURIComponent(bucket), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prefix: "", limit: 100, offset: 0 }),
        });
        if (!Array.isArray(remaining) || remaining.length !== 0) {
          throw new Error("Synthetic Storage objects remain after cleanup.");
        }
        await request(base, serviceKey, "storage/v1/bucket/" + encodeURIComponent(bucket), { method: "DELETE" });
        const bucketsAfter = await request(base, serviceKey, "storage/v1/bucket", { method: "GET" });
        if (!Array.isArray(bucketsAfter) || bucketsAfter.some(item => item?.name === bucket)) {
          throw new Error("Synthetic Storage bucket remains after cleanup.");
        }
        console.log("Acceptance cleanup verified: synthetic objects and bucket are absent.");
      } catch (error) {
        cleanupError = error;
      }
    }
    await fs.rm(tempRoot, { recursive: true, force: true });
  }

  if (primaryError) throw primaryError;
  if (cleanupError) throw cleanupError;
}

main().catch(error => {
  console.error("Acceptance Storage backup smoke failed:", error.message);
  process.exitCode = 1;
});
