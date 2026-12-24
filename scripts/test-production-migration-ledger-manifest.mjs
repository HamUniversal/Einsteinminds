import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-24/manifest.json");
const migrationsDir = path.join(root, "supabase/migrations");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.equal(manifest.schema_version, "1.0.0");
assert.equal(manifest.production_migration_count, 29);
assert.equal(manifest.statement_count_per_migration, 1);
assert.equal(manifest.entries.length, 29);

const expectedFiles = manifest.entries.map(entry => path.basename(entry.path)).sort();
const actualFiles = fs.readdirSync(migrationsDir).filter(name => name.endsWith(".sql")).sort();
assert.deepEqual(actualFiles, expectedFiles, "supabase/migrations must exactly match the production ledger manifest");

const versions = manifest.entries.map(entry => entry.version);
assert.deepEqual(versions, [...versions].sort());
assert.equal(new Set(versions).size, versions.length);

for (const entry of manifest.entries) {
  assert.equal(entry.statement_count, 1);
  assert.equal(entry.path, "supabase/migrations/" + entry.version + "_" + entry.name + ".sql");
  const content = fs.readFileSync(path.join(root, entry.path), "utf8");
  assert.equal(content.length, entry.statement_chars);
  const header = Buffer.from("blob " + Buffer.byteLength(content), "utf8");
  const blobSha = createHash("sha1")
    .update(Buffer.concat([header, Buffer.from([0]), Buffer.from(content, "utf8")]))
    .digest("hex");
  assert.equal(blobSha, entry.git_blob_sha, "Git blob checksum mismatch: " + entry.path);
}
console.log("Production migration ledger manifest: 29/29 exact source files verified.");
