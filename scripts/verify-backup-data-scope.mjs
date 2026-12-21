import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_SCHEMAS = new Set(["public", "private"]);
const COPY_HEADER = /^COPY "((?:[^"]|"")*)"\."((?:[^"]|"")*)" \(/;

export function verifyBackupDataScopeText(sourceText) {
  const lines = sourceText.split(/\r?\n/);
  let activeCopy = false;
  let copySections = 0;
  const schemas = new Set();

  for (const line of lines) {
    if (activeCopy) {
      if (line === "\\.") activeCopy = false;
      continue;
    }

    if (/^\s*INSERT\s+INTO\b/i.test(line)) {
      throw new Error("Unexpected INSERT statement; expected COPY-only data dump.");
    }

    if (!line.startsWith("COPY ")) continue;

    const match = COPY_HEADER.exec(line);
    if (!match) {
      throw new Error("Unrecognized COPY header; refusing unverified data dump.");
    }

    const schema = match[1].replace(/""/g, '"');
    const table = match[2].replace(/""/g, '"');

    if (!ALLOWED_SCHEMAS.has(schema)) {
      throw new Error(`Disallowed data schema: ${schema}.${table}`);
    }

    schemas.add(schema);
    copySections += 1;
    activeCopy = true;
  }

  if (activeCopy) {
    throw new Error("Incomplete COPY section; refusing unverified data dump.");
  }
  if (copySections === 0) {
    throw new Error("No COPY sections found; refusing to mark data dump complete.");
  }

  return {
    copySections,
    schemas: [...schemas].sort(),
  };
}

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: node verify-backup-data-scope.mjs <data.sql>");
    process.exit(2);
  }

  try {
    const contents = fs.readFileSync(path.resolve(file), "utf8");
    const result = verifyBackupDataScopeText(contents);
    console.log(
      `PASS: ${result.copySections} COPY sections found; schemas allowed: ${result.schemas.join(", ")}.`
    );
  } catch (error) {
    console.error(`BACKUP SCOPE CHECK FAILED: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
