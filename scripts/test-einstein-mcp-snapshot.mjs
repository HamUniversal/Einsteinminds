import assert from "node:assert/strict";
import fs from "node:fs";

const pairs = [
  ["curriculum/global/initial-release-2026-12-21.json", "supabase/functions/einstein-mcp/data/manifest.json"],
  ["curriculum/global/mathematics-progression-1.1.0.json", "supabase/functions/einstein-mcp/data/mathematics.json"],
  ["curriculum/global/science-progression-1.3.0.json", "supabase/functions/einstein-mcp/data/science.json"],
  ["curriculum/global/english-progression-1.3.0.json", "supabase/functions/einstein-mcp/data/english.json"],
];

for (const [source, bundled] of pairs) {
  const canonical = JSON.parse(fs.readFileSync(source, "utf8"));
  const snapshot = JSON.parse(fs.readFileSync(bundled, "utf8"));
  assert.deepEqual(snapshot, canonical, "MCP snapshot is out of sync: " + source);
}
console.log("PASS: Einstein MCP snapshots exactly match canonical Global Curriculum files.");
