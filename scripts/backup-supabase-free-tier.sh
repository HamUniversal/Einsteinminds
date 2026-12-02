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

# This helper is dedicated to the isolated R42 staging project. Enforce the
# expected project ref for every CLI generation, including CLI 2.x --db-url.
expected_project_ref="ndbqwonnbxhrcgzhnulb"
url_without_scheme="${SUPABASE_DB_URL#*://}"
url_authority="${url_without_scheme#*@}"
url_host_port="${url_authority%%/*}"
url_host="${url_host_port%%:*}"
url_userinfo="${url_without_scheme%@*}"
url_user="${url_userinfo%%:*}"
supplied_project_ref=""
if [[ "$url_host" =~ ^db\.([a-z0-9]+)\.supabase\.(co|com)$ ]]; then
  supplied_project_ref="${BASH_REMATCH[1]}"
elif [[ "$url_host" == *.pooler.supabase.com && "$url_user" =~ ^postgres\.([a-z0-9]+)$ ]]; then
  supplied_project_ref="${BASH_REMATCH[1]}"
fi
if [[ -z "$supplied_project_ref" ]]; then
  echo "Could not identify a standard Supabase project ref in the connection string; refusing backup." >&2
  exit 1
fi
if [[ "$supplied_project_ref" != "$expected_project_ref" ]]; then
  echo "Connection string is not for the Einstein Minds R42 STAGING project; refusing backup." >&2
  exit 1
fi

# CLI 2.x accepts an explicit --db-url. CLI 3.x+ uses the explicitly
# linked project target (--linked); the connection string is also checked
# against the local Supabase project-ref so a stale link fails closed.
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
  target_flag="--linked"
  project_ref_file="${SUPABASE_PROJECT_REF_FILE:-$PWD/supabase/.temp/project-ref}"
  if [[ ! -r "$project_ref_file" ]]; then
    echo "CLI $cli_version requires an explicitly linked project. Run supabase link --project-ref <ref> first, then retry." >&2
    exit 1
  fi
  linked_project_ref="$(tr -d '[:space:]' < "$project_ref_file")"
  if [[ -z "$linked_project_ref" || -z "$supplied_project_ref" ]]; then
    echo "Could not verify that the database URL and linked Supabase project match. Use a standard Supabase direct or Session Pooler URL." >&2
    exit 1
  fi
  if [[ "$linked_project_ref" != "$supplied_project_ref" ]]; then
    echo "Linked project ref does not match the supplied database URL; refusing to back up the wrong project." >&2
    exit 1
  fi
  run_dump() { supabase db dump --linked "$@"; }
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
# Explicitly allowlist application schemas. This prevents managed auth/storage
# records from entering the logical application backup even if CLI filtering
# behavior changes between versions.
run_dump -f "$backup_dir/schema.sql" --schema public,private
run_dump -f "$backup_dir/data.sql" --use-copy --data-only --schema public,private

test -s "$backup_dir/schema.sql" || { echo "Schema dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -f "$backup_dir/roles.sql"
test -f "$backup_dir/data.sql"

cat > "$backup_dir/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds Supabase logical backup

Included:
- Custom database roles emitted by the Supabase CLI role-only dump.
- Application-managed database schema definitions.
- Application-managed table data from the explicitly allowlisted public and private schemas.

Schema allowlist: public, private.

Excluded:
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
