#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Creates a private logical backup of application-managed database schemas.
# Data dumps are explicitly restricted to public/private; Auth and Storage rows
# are excluded and independently checked before the backup can be marked complete.
# Never commit the generated backup directory to Git.

SCRIPT_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"

command -v supabase >/dev/null 2>&1 || { echo "Supabase CLI is required." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required by supabase db dump." >&2; exit 1; }
command -v shasum >/dev/null 2>&1 || { echo "shasum is required." >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Node.js is required for backup-scope verification." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running." >&2; exit 1; }

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  printf "Paste the Einstein Minds Session Pooler connection string (input hidden): "
  IFS= read -r -s SUPABASE_DB_URL
  printf "\n"
fi
if [[ "$SUPABASE_DB_URL" != postgres://* && "$SUPABASE_DB_URL" != postgresql://* ]]; then
  echo "SUPABASE_DB_URL must be a PostgreSQL connection string." >&2
  exit 1
fi

# Refuse to dump any project other than Einstein Minds production.
# Accept only the project's direct DB host or a pooler username scoped to its ref.
node - "$SUPABASE_DB_URL" <<'NODE'
const expectedRef = "fxxjainrhtdezyzbqynn";
try {
  const u = new URL(process.argv[2]);
  const user = decodeURIComponent(u.username);
  const directHost = u.hostname === `db.${expectedRef}.supabase.co`;
  const projectScopedPooler = user === `postgres.${expectedRef}`;
  if (!directHost && !projectScopedPooler) {
    console.error("STOP: Connection string does not identify Einstein Minds production. No dump was started.");
    process.exit(1);
  }
  console.log("Production project target verified.");
} catch {
  console.error("STOP: Connection string is invalid. No dump was started.");
  process.exit(1);
}
NODE

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_root="${BACKUP_ROOT:-$HOME/Einsteinminds-backups}"
backup_dir="$backup_root/$stamp"
mkdir -p "$backup_dir"
chmod 700 "$backup_root" "$backup_dir"

cleanup() {
  unset SUPABASE_DB_URL
}
trap cleanup EXIT

echo "Creating protected logical backup in: $backup_dir"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/roles.sql" --role-only
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/schema.sql"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/data.sql" --use-copy --data-only \
  --schema "public,private" \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"

# Fail closed if a CLI/version/flag regression emits data outside the allowed
# application-managed schemas. This check reads COPY headers only, not row values.
node "$SCRIPT_DIR/verify-backup-data-scope.mjs" "$backup_dir/data.sql"

test -s "$backup_dir/schema.sql" || { echo "Schema dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -f "$backup_dir/roles.sql"
test -f "$backup_dir/data.sql"

cat > "$backup_dir/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds Supabase logical backup

Included:
- Custom database roles.
- Application-managed schema definitions.
- Application-managed table rows from the public and private schemas only.

Excluded:
- Supabase-managed auth and storage schema definitions and rows.
- Storage object bytes.
- Extension-created schemas.
- Edge Function source/configuration.
- Project secrets and Auth provider settings.
- DNS and hosting files.

Important data-handling and restore limits:
- Application-managed public/private tables may still contain personal or account-linked information, including profiles, workspaces, entitlements, billing links, and operational records. Treat the entire archive as sensitive.
- Application-managed tables can have foreign keys to auth.users. Because managed Auth rows are intentionally excluded, this logical dump alone cannot independently restore learner identities or all application relationships. A separately authorized Auth recovery method or an explicit synthetic-identity mapping is required for an isolated restore rehearsal.
- This is not a complete platform backup and is not proof of restoration. Storage objects, Edge Functions, secrets, provider settings, DNS, and hosting files require separate protection.
- The data-only dump is restricted to public/private and checked for COPY statements outside those schemas before checksums are generated.
- Preserve the archive encrypted and access-controlled. Never commit it to Git.
EOF

chmod 600 "$backup_dir/"*.sql "$backup_dir/BACKUP_SCOPE.txt"
(
  cd "$backup_dir"
  shasum -a 256 roles.sql schema.sql data.sql BACKUP_SCOPE.txt > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)
chmod 600 "$backup_dir/SHA256SUMS"

echo "Logical backup files and SHA-256 checksums created successfully."
echo "IMPORTANT: Auth identities, Storage object bytes and project settings require separate protection."
echo "Keep a second encrypted/off-device copy. Do not upload this backup to GitHub."
echo "Backup directory: $backup_dir"
