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

# Supabase CLI v3+ replaces --db-url with --remote=<database-url>.
# Keep v2 compatibility while failing closed for unknown CLI versions.
cli_version_output="$(supabase --version 2>&1)" || {
  echo "Could not determine the Supabase CLI version." >&2
  exit 1
}
cli_version="$(printf '%s\n' "$cli_version_output" | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true)"
if [[ -z "$cli_version" ]]; then
  echo "Could not parse the Supabase CLI version; refusing to guess backup target flags." >&2
  exit 1
fi
cli_major="$(printf '%s\n' "$cli_version" | cut -d. -f1)"
if (( cli_major < 2 )); then
  echo "Supabase CLI 2.x or later is required; detected $cli_version." >&2
  exit 1
fi
if (( cli_major >= 3 )); then
  target_flag="--remote=<database-url>"
  run_dump() { supabase db dump "--remote=$SUPABASE_DB_URL" "$@"; }
else
  target_flag="--db-url <database-url>"
  run_dump() { supabase db dump --db-url "$SUPABASE_DB_URL" "$@"; }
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
echo "Supabase CLI: $cli_version (target flag: $target_flag)"
run_dump -f "$backup_dir/roles.sql" --role-only
run_dump -f "$backup_dir/schema.sql"
run_dump -f "$backup_dir/data.sql" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"

test -s "$backup_dir/schema.sql" || { echo "Schema dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -f "$backup_dir/roles.sql"
test -f "$backup_dir/data.sql"

cat > "$backup_dir/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds Supabase logical backup

Included:
- Custom database roles emitted by the Supabase CLI role-only dump.
- Application-managed database schema definitions.
- Application-managed table data.

Excluded by Supabase CLI filtering:
- Supabase-managed auth and storage schemas, including auth.users and Storage metadata.
- Extension-created schemas and objects filtered by the CLI.
- Storage object bytes.
- Edge Function source/configuration, project secrets, Auth provider settings,
  DNS, custom-domain settings and Hostinger website files/assets.

This is an application-database logical backup, NOT a complete Supabase or
platform backup. Protect excluded assets separately using an approved,
privacy-controlled process. Do not put user data, database URLs, passwords or
this backup directory in GitHub, email or ordinary build artifacts.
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
