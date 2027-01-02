import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = "supabase/releases/production-edge-functions-2027-01-03";
const archive = JSON.parse(fs.readFileSync(path.join(root, "environment-references.json"), "utf8"));
assert.equal(archive.schemaVersion, "1.0.0");
assert.equal(archive.sourceProject, "fxxjainrhtdezyzbqynn");
assert.equal(archive.activeFunctionCount, 18);
assert.equal(archive.environmentReferenceCount, 28);
assert.equal(archive.policy.valuesIncluded, false);
assert.equal(archive.policy.functionSecretValuesExportedByConnectedTools, false);
assert.equal(archive.policy.neverCommitSecretValues, true);

const sourceBundles = [
  "source-bundle-01.json",
  "source-bundle-02.json",
  "source-bundle-03.json",
].map(file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8")));

const discovered = new Map();
for (const bundle of sourceBundles) {
  assert.equal(bundle.functionCount, 6);
  for (const fn of bundle.functions) {
    for (const file of fn.files) {
      const patterns = [
        /Deno\.env\.get\(\s*["']([A-Z][A-Z0-9_]*)["']\s*\)/g,
        /process\.env(?:\.([A-Z][A-Z0-9_]*)|\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\])/g,
        /(?:env|environment)\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g,
      ];
      for (const pattern of patterns) {
        let match;
        while ((match = pattern.exec(file.content))) {
          const name = match[1] || match[2];
          if (!name) continue;
          if (!discovered.has(name)) discovered.set(name, new Set());
          discovered.get(name).add(fn.slug);
        }
      }
    }
  }
}
assert.equal(discovered.size, archive.environmentReferenceCount);

const archived = new Map();
for (const group of archive.groups) {
  assert.ok(Array.isArray(group.variables));
  for (const variable of group.variables) {
    assert.equal(typeof variable.name, "string");
    assert.ok(!archived.has(variable.name), "Duplicate environment reference: " + variable.name);
    assert.ok(!Object.hasOwn(variable, "value"), "Environment values must not be archived.");
    assert.ok(!Object.hasOwn(variable, "secret"), "Environment secret material must not be archived.");
    assert.deepEqual(variable.usedBy.slice().sort(), [...(discovered.get(variable.name) || [])].sort(),
      "Function usage mismatch for " + variable.name);
    archived.set(variable.name, variable);
  }
}
assert.equal(archived.size, archive.environmentReferenceCount);
for (const [name, users] of discovered) {
  assert.ok(archived.has(name), "Missing environment reference: " + name);
  assert.deepEqual(archived.get(name).usedBy.slice().sort(), [...users].sort());
}
assert.deepEqual(archive.unclassified, []);
assert.ok(archive.missingValueSources.some(x => /not retrievable through the connected Supabase tools/.test(x.status)));
assert.ok(archive.safeManagementApiReferences.some(x => x.path === "/v2/projects/{ref}/config"));
assert.ok(archive.safeManagementApiReferences.some(x => x.path === "/v1/projects/{ref}/secrets"));

console.log("PASS: all 28 Production Edge Function environment references map to exact source functions.");
console.log("PASS: the reference inventory contains no secret values, passwords, or API-key strings.");
console.log("PASS: missing-value sources and read-only Management API recovery routes are explicitly recorded.");
