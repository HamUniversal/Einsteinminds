#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
trap 'status=$?; echo "Supabase backup helper failed at line $LINENO (exit $status)." >&2; exit "$status"' ERR

# Creates a private logical database backup. Supabase's data-only dump includes
# Auth data and Storage metadata rows; the normal schema dump excludes managed
# Auth/Storage schema definitions. Storage object bytes are downloaded and
# SHA-256 checked separately; platform settings are NOT included. Never commit generated backups to Git.

command -v supabase >/dev/null 2>&1 || { echo "Supabase CLI is required." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required for PostgreSQL 17 managed-schema backup." >&2; exit 1; }
command -v id >/dev/null 2>&1 || { echo "id is required for private PostgreSQL password-file ownership." >&2; exit 1; }
command -v shasum >/dev/null 2>&1 || { echo "shasum is required." >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Node.js is required for Storage object backup." >&2; exit 1; }
command -v hdiutil >/dev/null 2>&1 || { echo "Run this recovery backup on macOS with hdiutil available so the sensitive package can be encrypted and verified." >&2; exit 1; }
[[ "$(uname -s)" == "Darwin" ]] || { echo "Run this recovery backup on macOS so the encrypted disk image can be created and verified." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running." >&2; exit 1; }

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
inventory_source="$repo_root/supabase/functions/_shared/account-data-lifecycle-inventory-v1.mjs"
edge_archive_source="$repo_root/supabase/releases/production-edge-functions-2026-12-25/source-bundle.json"
storage_backup_script="$repo_root/scripts/backup-supabase-storage.mjs"
[[ -s "$inventory_source" ]] || { echo "Shared account-data lifecycle inventory is missing; refusing to create an untracked backup scope." >&2; exit 1; }
[[ -s "$edge_archive_source" ]] || { echo "Deployed production Edge Function source archive is missing; refusing to create an incomplete code backup." >&2; exit 1; }
[[ -s "$storage_backup_script" ]] || { echo "Supabase Storage backup script is missing; refusing to create an incomplete backup." >&2; exit 1; }

# Pin the helper to Einstein Minds production. The URL is public; the two
# private credentials are collected only through hidden terminal prompts.
expected_project_ref="fxxjainrhtdezyzbqynn"
SUPABASE_URL="${SUPABASE_URL:-https://${expected_project_ref}.supabase.co}"
export SUPABASE_URL
if [[ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  printf "Enter the production Supabase service-role secret key (input hidden): "
  IFS= read -r -s SUPABASE_SERVICE_ROLE_KEY
  printf "\n"
fi
[[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]] || { echo "A Supabase service-role secret key is required for Storage object backup." >&2; exit 1; }
export SUPABASE_SERVICE_ROLE_KEY

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  printf "Paste the Einstein Minds Session Pooler connection string (input hidden): "
  IFS= read -r -s SUPABASE_DB_URL
  printf "\n"
fi
if [[ "$SUPABASE_DB_URL" != postgres://* && "$SUPABASE_DB_URL" != postgresql://* ]]; then
  echo "SUPABASE_DB_URL must be a PostgreSQL connection string." >&2
  exit 1
fi

# This archive is explicitly a production recovery package. Bind the REST
# Storage API and PostgreSQL dump connection to the same known production
# project before creating any files or calling Supabase.
case "$SUPABASE_URL" in
  "https://${expected_project_ref}.supabase.co"|"https://${expected_project_ref}.supabase.co/")
    ;;
  *)
    echo "SUPABASE_URL must point to the Einstein Minds production Supabase project." >&2
    exit 1
    ;;
esac

if [[ "$SUPABASE_DB_URL" =~ ^postgres(ql)?://([^/@]+)@([^/:]+)(:[0-9]+)?(/|\\?|$) ]]; then
  db_userinfo="${BASH_REMATCH[2]}"
  db_host="${BASH_REMATCH[3]}"
  db_user="${db_userinfo%%:*}"
else
  echo "SUPABASE_DB_URL must be a valid scoped PostgreSQL connection URL." >&2
  exit 1
fi

if [[ "$db_host" == "db.${expected_project_ref}.supabase.co" ]]; then
  :
elif [[ "$db_host" == *.pooler.supabase.com && "$db_user" == *".${expected_project_ref}" ]]; then
  :
else
  echo "SUPABASE_DB_URL does not identify the Einstein Minds production project." >&2
  exit 1
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_root="${BACKUP_ROOT:-$HOME/Einsteinminds-backups}"
backup_dir="$backup_root/$stamp"
pgpass_file=""
cleanup() {
  unset SUPABASE_DB_URL SUPABASE_SERVICE_ROLE_KEY BACKUP_ENCRYPTION_PASSWORD BACKUP_ENCRYPTION_CONFIRM
  if [[ -n "$pgpass_file" && -f "$pgpass_file" ]]; then
    rm -f "$pgpass_file"
  fi
  if [[ -n "${verify_mount:-}" && -d "$verify_mount" ]]; then
    hdiutil detach "$verify_mount" -quiet >/dev/null 2>&1 || true
    rmdir "$verify_mount" 2>/dev/null || true
  fi
}
trap cleanup EXIT
mkdir -p "$backup_dir"
chmod 700 "$backup_root" "$backup_dir"

# Supabase CLI's db dump wrapper excludes managed auth/storage schemas even
# when --schema is supplied. Use PostgreSQL 17 pg_dump directly for these
# managed-schema artifacts. Keep the DB password in a private temporary
# .pgpass file mounted read-only; never put it in Docker args or env.
pgpass_tmp_dir="$(printenv TMPDIR || true)"
[[ -n "$pgpass_tmp_dir" ]] || pgpass_tmp_dir="/tmp"
pgpass_file="$(mktemp "$pgpass_tmp_dir/einsteinminds-pgpass.XXXXXX")"
chmod 600 "$pgpass_file"
pg_connection_meta="$(
  node -e '
    const fs = require("node:fs");
    try {
      const raw = fs.readFileSync(0, "utf8").replace(/[\r\n]+$/, "");
      const url = new URL(raw);
      if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error();
      const decode = (value) => decodeURIComponent(value);
      const host = url.hostname;
      const port = url.port || "5432";
      const database = decode(url.pathname.replace(/^\//, "")) || "postgres";
      const user = decode(url.username);
      const password = decode(url.password);
      if (!host || !user || !password || [host, port, database, user, password].some((v) => /[\r\n]/.test(v))) throw new Error();
      const pgpassEscape = (value) => value.replace(/\\/g, "\\\\").replace(/:/g, "\\:");
      fs.writeFileSync(process.argv[1],
        [host, port, database, user, password].map(pgpassEscape).join(":") + "\n",
        {mode: 0o600});
      process.stdout.write([host, port, user, database].join("\t"));
    } catch {
      console.error("Could not safely prepare the temporary PostgreSQL password file.");
      process.exit(1);
    }
  ' "$pgpass_file" <<< "$SUPABASE_DB_URL"
)" || exit 1
IFS=$'\t' read -r pgpass_host db_port db_user db_name <<< "$pg_connection_meta"
[[ "$pgpass_host" == "$db_host" ]] || { echo "Parsed PostgreSQL host did not match the project-validated host." >&2; exit 1; }

run_managed_pg_dump() {
  local output_file="$1"
  shift
  docker run --rm --user "$(id -u):$(id -g)" -v "$pgpass_file:/run/secrets/pgpass:ro" -e PGPASSFILE=/run/secrets/pgpass -e PGSSLMODE=require postgres:17-alpine pg_dump --no-password --host="$db_host" --port="$db_port" --username="$db_user" --dbname="$db_name" --no-owner --no-privileges --format=plain "$@" > "$output_file"
}
cp "$inventory_source" "$backup_dir/account-data-lifecycle-inventory-v1.mjs"
cp "$edge_archive_source" "$backup_dir/production-edge-functions-source-bundle.json"
chmod 600 "$backup_dir/account-data-lifecycle-inventory-v1.mjs" "$backup_dir/production-edge-functions-source-bundle.json"
node "$storage_backup_script" "$backup_dir/storage-objects"

echo "Creating protected logical backup in: $backup_dir"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$backup_dir/roles.sql" --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f "$backup_dir/schema.sql"
# Managed Auth/Storage DDL is preserved for inspection only; never replay wholesale.
run_managed_pg_dump "$backup_dir/auth-storage-schema.sql" \
  --schema-only --schema=auth --schema=storage
# Application data remains on the standard Supabase CLI data-only path.
supabase db dump --remote="$SUPABASE_DB_URL" -f "$backup_dir/data.sql" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes" -x "storage.buckets_analytics"
# The CLI wrapper excludes managed schemas. Capture their rows with the official
# PostgreSQL 17 client and the same project-bound Session Pooler connection.
run_managed_pg_dump "$backup_dir/auth-storage-data.sql" \
  --data-only --schema=auth --schema=storage
test -s "$backup_dir/schema.sql" || { echo "Schema dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/roles.sql" || { echo "Role dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/auth-storage-schema.sql" || { echo "Auth/Storage customization dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/data.sql" || { echo "Data dump is empty; refusing to mark backup complete." >&2; exit 1; }
test -s "$backup_dir/auth-storage-data.sql" || { echo "Auth/Storage data dump is empty; refusing to mark backup complete." >&2; exit 1; }
grep -Eq '^CREATE TABLE auth[.]users[[:space:]]*[(]' "$backup_dir/auth-storage-schema.sql" || {
  echo "Managed Auth schema definition is missing from auth-storage-schema.sql; refusing to mark backup complete." >&2
  exit 1
}

# Supabase CLI excludes managed auth/storage schemas from the default data dump.
# Verify those managed rows in the separate explicitly scoped data-only artifact.
# Storage object bytes are stored outside Postgres and verified separately.
grep -Eq '^COPY auth[.]users[[:space:]]+[(]' "$backup_dir/auth-storage-data.sql" || {
  echo "Auth user rows are missing from auth-storage-data.sql; refusing to mark backup complete." >&2
  exit 1
}
grep -Eq '^COPY storage[.]buckets[[:space:]]+[(]' "$backup_dir/auth-storage-data.sql" || {
  echo "Storage bucket metadata is missing from auth-storage-data.sql; refusing to mark backup complete." >&2
  exit 1
}
grep -Eq '^COPY storage[.]objects[[:space:]]+[(]' "$backup_dir/auth-storage-data.sql" || {
  echo "Storage object metadata is missing from auth-storage-data.sql; refusing to mark backup complete." >&2
  exit 1
}

cat > "$backup_dir/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds Supabase logical database backup
Includes:
- Custom database roles.
- Application-managed schema definitions, functions, policies and triggers.
- Application-managed table data.
- Supabase Auth data rows from the separate explicit auth/storage data-only dump, including Auth users, password hashes, MFA factor secrets and session/refresh-token records.
- Supabase Storage bucket/object metadata rows from that same separate dump.
- A separate PostgreSQL 17 pg_dump auth-storage-schema.sql inspection artifact containing managed Auth/Storage DDL, policies and triggers. Do not restore it wholesale.
- The versioned account-data lifecycle inventory aligning export, deletion and recovery scopes. It is a metadata scope reference, not proof that every listed system is backed up.
- The exact production Edge Function source bundle archive and version/hash manifest captured from the Supabase provider readback on 2026-12-25.
- Supabase Storage bucket inventory and all downloaded object bytes, with per-object SHA-256 and a completion manifest.

Important handling:
- Auth data in auth-storage-data.sql contains credentials and other highly sensitive records. The helper creates a password-protected AES-256 disk image and verifies the mounted package SHA-256 manifest before reporting success. Keep the encrypted image access-controlled and off Git.
- auth-storage-data.sql is a sensitive data artifact, not a standalone restore plan. Restore Auth/Storage data only into a deliberately prepared compatible Supabase project after a documented recovery review.
- auth-storage-schema.sql is NOT a restore script. Do not replay the managed Auth/Storage schema wholesale; extract and review only user-defined policies/triggers as appropriate for the restore target.
- Storage object bytes are downloaded separately using the Storage API. The helper defaults the REST URL to the pinned production project and securely prompts in the terminal for the service-role key and database connection string when they are not already set. It fails on any listing, download, or size-verification error.
- This is NOT a complete platform backup.

Not included:
- Edge Function configuration and secrets.
- Project secrets, API keys, Auth provider settings, SMTP, Realtime/cron/Vault configuration, DNS, domains, SSL and hosting files/runtime settings.
- External provider state (for example, billing processor records).

Generated with Supabase CLI db dump plus PostgreSQL 17 pg_dump for Supabase-managed Auth/Storage schemas and rows. Verify SHA-256, encryption, off-device read-back and restore compatibility separately.
EOF
chmod 600 "$backup_dir/"*.sql "$backup_dir/BACKUP_SCOPE.txt"
(
  cd "$backup_dir"
  shasum -a 256 roles.sql schema.sql auth-storage-schema.sql data.sql auth-storage-data.sql BACKUP_SCOPE.txt account-data-lifecycle-inventory-v1.mjs production-edge-functions-source-bundle.json > SHA256SUMS
  find storage-objects -type f -print0 | xargs -0 shasum -a 256 >> SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)
chmod 600 "$backup_dir/SHA256SUMS"

# Encrypt the full dump locally in a password-protected AES-256 disk image.
# Keep the passphrase out of argv, environment exports, logs and repository files.
printf "Create a password for the encrypted Supabase backup (input hidden): "
IFS= read -r -s BACKUP_ENCRYPTION_PASSWORD
printf "\\n"
printf "Confirm the encrypted backup password (input hidden): "
IFS= read -r -s BACKUP_ENCRYPTION_CONFIRM
printf "\\n"
if [[ -z "$BACKUP_ENCRYPTION_PASSWORD" || "$BACKUP_ENCRYPTION_PASSWORD" != "$BACKUP_ENCRYPTION_CONFIRM" ]]; then
  echo "The encrypted backup password was empty or did not match; no encrypted package was created." >&2
  exit 1
fi
unset BACKUP_ENCRYPTION_CONFIRM

backup_dmg="$backup_root/EinsteinMinds-Supabase-Production-$stamp-Encrypted.dmg"
[[ ! -e "$backup_dmg" ]] || { echo "Encrypted backup already exists at the target path; refusing to overwrite it." >&2; exit 1; }
printf '%s\0' "$BACKUP_ENCRYPTION_PASSWORD" |
  hdiutil create -quiet -srcfolder "$backup_dir" -volname "EinsteinMinds-Production-$stamp" \
    -format UDZO -encryption AES-256 -stdinpass -o "$backup_dmg"
chmod 600 "$backup_dmg"
printf '%s\0' "$BACKUP_ENCRYPTION_PASSWORD" |
  hdiutil verify -quiet -stdinpass "$backup_dmg"

verify_mount="$(mktemp -d "$backup_root/.verify-$stamp.XXXXXX")"
chmod 700 "$verify_mount"
printf '%s\0' "$BACKUP_ENCRYPTION_PASSWORD" |
  hdiutil attach -quiet -readonly -nobrowse -stdinpass -mountpoint "$verify_mount" "$backup_dmg"
(
  cd "$verify_mount"
  shasum -a 256 -c SHA256SUMS
)
hdiutil detach "$verify_mount" -quiet
rmdir "$verify_mount"
verify_mount=""
unset BACKUP_ENCRYPTION_PASSWORD

echo "Encrypted AES-256 Supabase recovery image created and mounted read-only for SHA-256 verification."
echo "Encrypted image: $backup_dmg"
echo "Protected plaintext working directory (remove only after the encrypted offsite copy is verified): $backup_dir"
echo "IMPORTANT: This is not a complete platform backup; project settings/secrets and external provider state need separate protection."
echo "Do not upload the plaintext working directory to GitHub or Dropbox."
