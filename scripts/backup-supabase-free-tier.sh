#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Creates a private logical database backup. Supabase's data-only dump includes
# Auth data and Storage metadata rows; the normal schema dump excludes managed
# Auth/Storage schema definitions. Storage object bytes and platform settings
# are NOT included. Never commit generated backups to Git.

command -v supabase >/dev/null 2>&1 || { echo "Supabase CLI is required." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required by supabase db dump." >&2; exit 1; }
command -v shasum >/dev/null 2>&1 || { echo "shasum is required." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running." >&2; exit 1; }

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
inventory_source="$repo_root/supabase/functions/_shared/account-data-lifecycle-inventory-v1.mjs"
edge_archive_source="$repo_root/supabase/releases/production-edge-functions-2026-12-25/source-bundle.json"
[[ -s "$inventory_source" ]] || { echo "Shared account-data lifecycle inventory is missing; refusing to create an untracked backup scope." >&2; exit 1; }
[[ -s "$edge_archive_source" ]] || { echo "Deployed production Edge Function source archive is missing; refusing to create an incomplete code backup." >&2; exit 1; }

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  printf "Paste the Einstein Minds Session Pooler connection string (input hidden): "
  IFS= read -r -s SUPABASE_DB_URL
  printf "\n"
fi
if [[ "$SUPABASE_DB_URL" != postgres://* && "$SUPABASE_DB_URL" != postgresql://* ]]; then
  echo "SUPABASE_DB_URL must be a PostgreSQL connection string." >&2
  exit 1
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_root="${BACKUP_ROOT:-$HOME/Einsteinminds-backups}"
backup_dir="$backup_root/$stamp"
mkdir -p "$backup_dir"
chmod 700 "$backup_root" "$backup_dir"
cp "$inventory_source" "$backup_dir/account-data-lifecycle-inventory-v1.mjs"
cp "$edge_archive_source" "$backup_dir/production-edge-functions-source-bundle.json"
chmod 600 "$backup_dir/account-data-lifecycle-inventory-v1.mjs" "$backup_dir/production-edge-functions-source-bundle.json"

cleanup() {
  unset SUPABASE_DB_URL
}
trap cleanup EXIT

echo "Creating protected logical backup in: $backup_dir"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/roles.sql" --role-only
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/schema.sql"
# Preserve user-defined policies/triggers on managed Auth/Storage tables for
# review. This file is an inspection artifact: do NOT restore it wholesale.
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/auth-storage-schema.sql" --schema auth,storage
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/data.sql" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes" -x "storage.buckets_analytics"

test -s "$backup_dir/schema.sql" || { echo "Schema dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/roles.sql" || { echo "Role dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/auth-storage-schema.sql" || { echo "Auth/Storage customization dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/data.sql" || { echo "Data dump is empty; refusing to mark backup complete." >&2; exit 1; }

# Fail closed if a CLI change silently stops including critical managed data.
# Supabase's documented data-only dump includes Auth credentials/session data
# and Storage metadata. Storage object bytes are stored outside Postgres.
grep -Eq '^COPY auth[.]users[[:space:]]+[(]' "$backup_dir/data.sql" || {
  echo "Auth user rows are missing from data.sql; refusing to mark backup complete." >&2
  exit 1
}
grep -Eq '^COPY storage[.]buckets[[:space:]]+[(]' "$backup_dir/data.sql" || {
  echo "Storage bucket metadata is missing from data.sql; refusing to mark backup complete." >&2
  exit 1
}
grep -Eq '^COPY storage[.]objects[[:space:]]+[(]' "$backup_dir/data.sql" || {
  echo "Storage object metadata is missing from data.sql; refusing to mark backup complete." >&2
  exit 1
}

cat > "$backup_dir/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds Supabase logical database backup
Includes:
- Custom database roles.
- Application-managed schema definitions, functions, policies and triggers.
- Application-managed table data.
- Supabase Auth data rows from the data-only dump, including Auth users, password hashes, MFA factor secrets and session/refresh-token records.
- Supabase Storage bucket/object metadata rows from the data-only dump.
- A separate auth-storage-schema.sql inspection artifact for reviewing user-defined Auth/Storage policies and triggers.
- The versioned account-data lifecycle inventory aligning export, deletion and recovery scopes. It is a metadata scope reference, not proof that every listed system is backed up.
- The exact production Edge Function source bundle archive and version/hash manifest captured from the Supabase provider readback on 2026-12-25.

Important handling:
- Auth data contains credentials and other highly sensitive records. Keep the backup encrypted, access-controlled and off Git.
- auth-storage-schema.sql is NOT a restore script. Do not replay the managed Auth/Storage schema wholesale; extract and review only user-defined policies/triggers as appropriate for the restore target.
- Storage object bytes are NOT included. They are stored outside Postgres and require a separate object-transfer backup. The current production inventory must be checked for actual bucket/object counts.
- This is NOT a complete platform backup.

Not included:
- Storage object bytes.
- Edge Function source/configuration and deployment versions.
- Project secrets, API keys, Auth provider settings, SMTP, Realtime/cron/Vault configuration, DNS, domains, SSL and hosting files/runtime settings.
- External provider state (for example, billing processor records).

Generated with Supabase CLI db dump. Verify SHA-256, encryption, off-device read-back and restore compatibility separately.
EOF
chmod 600 "$backup_dir/"*.sql "$backup_dir/BACKUP_SCOPE.txt"
(
  cd "$backup_dir"
  shasum -a 256 roles.sql schema.sql auth-storage-schema.sql data.sql BACKUP_SCOPE.txt account-data-lifecycle-inventory-v1.mjs production-edge-functions-source-bundle.json > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)
chmod 600 "$backup_dir/SHA256SUMS"

echo "Logical database backup files and SHA-256 checksums created successfully."
echo "IMPORTANT: Storage object bytes and project/service configuration still require separate recovery protection."
echo "Keep a second encrypted/off-device copy. Do not upload this backup to GitHub."
echo "Backup directory: $backup_dir"
