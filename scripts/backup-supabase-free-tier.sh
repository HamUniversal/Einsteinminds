#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Creates a private logical backup of application-managed database schemas.
# Supabase-managed auth/storage schemas and Storage object bytes are NOT included.
# Never commit the generated backup directory to Git.

command -v supabase >/dev/null 2>&1 || { echo "Supabase CLI is required." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required by supabase db dump." >&2; exit 1; }
command -v shasum >/dev/null 2>&1 || { echo "shasum is required." >&2; exit 1; }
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
  -x "storage.buckets_vectors" -x "storage.vector_indexes"

test -s "$backup_dir/schema.sql" || { echo "Schema dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -f "$backup_dir/roles.sql"
test -f "$backup_dir/data.sql"

cat > "$backup_dir/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds Supabase Free-tier logical backup
Includes: custom database roles, application-managed schema definitions, application-managed table data.
Excluded by Supabase CLI: Supabase-managed auth and storage schemas, extension-created schemas, Storage object bytes, Edge Function source/configuration, project secrets, Auth provider settings, DNS and hosting files.
This is not a complete platform backup. Preserve Auth/Storage and hosting assets separately before any destructive operation.
Generated using Supabase CLI db dump. Keep this directory private and off Git.
EOF
chmod 600 "$backup_dir/"*.sql "$backup_dir/BACKUP_SCOPE.txt"
(
  cd "$backup_dir"
  shasum -a 256 roles.sql schema.sql data.sql BACKUP_SCOPE.txt > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)
chmod 600 "$backup_dir/SHA256SUMS"

echo "Logical backup files and SHA-256 checksums created successfully."
echo "IMPORTANT: Auth users, Storage object bytes and project settings require separate protection."
echo "Keep a second encrypted/off-device copy. Do not upload this backup to GitHub."
echo "Backup directory: $backup_dir"
