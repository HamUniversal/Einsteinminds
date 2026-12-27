#!/usr/bin/env bash
set -Eeuo pipefail
trap 'status=$?; echo "test-backup-helper failed at line $LINENO (exit $status)." >&2; exit "$status"' ERR

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REAL_NODE="$(command -v node)"
export REAL_NODE
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -Eeuo pipefail
case "$1" in
  info)
    exit 0
    ;;
  run)
    shift
    args="$*"
    [[ "$args" == *"postgres:17-alpine pg_dump"* ]] || { echo "Unexpected PostgreSQL client image or command." >&2; exit 92; }
    [[ "$args" == *"--schema=auth"* && "$args" == *"--schema=storage"* ]] || { echo "Managed pg_dump did not scope both schemas." >&2; exit 93; }
    [[ "$args" == *"example-secret"* ]] && { echo "Database password appeared in Docker arguments." >&2; exit 94; }
    pgpass_mount=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -v) pgpass_mount="$2"; shift 2 ;;
        *) shift ;;
      esac
    done
    [[ "$pgpass_mount" == *":/run/secrets/pgpass:ro" ]] || { echo "pgpass was not mounted read-only." >&2; exit 95; }
    pgpass_host_path="$(printf '%s' "$pgpass_mount" | sed 's|:/run/secrets/pgpass:ro$||')"
    [[ -f "$pgpass_host_path" && "$(stat -c '%a' "$pgpass_host_path")" == "600" ]] || { echo "Temporary pgpass file is missing or not private." >&2; exit 96; }
    grep -q "example-secret" "$pgpass_host_path" || { echo "Temporary pgpass did not contain the parsed DB credential." >&2; exit 97; }
    printf '%s\n' "managed-pg-dump-ok" >> "$FAKE_PG_DUMP_CALLS"
    if [[ "$args" == *"--schema-only"* ]]; then
      printf '%s\n' "CREATE TABLE auth.users (id uuid);" "CREATE TABLE storage.buckets (id text);" "CREATE TABLE storage.objects (id text);"
    elif [[ "$args" == *"--data-only"* ]]; then
      cat <<'DATA'
COPY auth.users (id, encrypted_password) FROM stdin;
00000000-0000-4000-8000-000000000001\tHASH
\.
COPY storage.buckets (id, name) FROM stdin;
\.
COPY storage.objects (id, bucket_id, name) FROM stdin;
\.
DATA
    else
      echo "Managed pg_dump missing a schema/data mode." >&2
      exit 98
    fi
    ;;
  *)
    echo "Unexpected docker invocation." >&2
    exit 99
    ;;
esac
STUB
cat > "$tmp/bin/node" <<'STUB'
#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "${1:-}" == "-e" ]]; then
  exec "$REAL_NODE" "$@"
fi
[[ "${1:-}" == *"backup-supabase-storage.mjs" ]] || exit 92
[[ "${2:-}" != "--verify" ]] || exit 0
out="${2:?missing output directory}"
mkdir -p "$out"
printf '{"schemaVersion":"1.0.0","complete":true,"bucketCount":0,"objectCount":0,"totalBytes":0,"buckets":[],"objects":[]}\n' > "$out/MANIFEST.json"
printf 'All bucket listings and object downloads completed and verified.\n' > "$out/COMPLETE"
chmod 600 "$out/MANIFEST.json" "$out/COMPLETE"
STUB

cat > "$tmp/bin/uname" <<'STUB'
#!/usr/bin/env bash
printf 'Darwin\n'
STUB

# Mock macOS hdiutil in CI. This exercises password piping, mount verification,
# checksum verification and cleanup; actual AES-256 is provided by macOS hdiutil.
cat > "$tmp/bin/hdiutil" <<'STUB'
#!/usr/bin/env bash
set -Eeuo pipefail
case "\${1:-}" in
  create)
    shift
    source_dir=""
    output_file=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -srcfolder) source_dir="$2"; shift 2 ;;
        -o) output_file="$2"; shift 2 ;;
        *) shift ;;
      esac
    done
    [[ -d "$source_dir" && -n "$output_file" ]]
    if ! IFS= read -r -d '' password; then
      echo "create password was not NUL-terminated." >&2
      exit 91
    fi
    mkdir -p "$output_file.mock"
    cp -R "$source_dir/." "$output_file.mock/"
    printf '%s' "$password" | shasum -a 256 | awk '{print $1}' > "$output_file.mock/.mock-password-hash"
    printf 'MOCK_ENCRYPTED_DISK_IMAGE\n' > "$output_file"
    ;;
  verify)
    shift
    image_file=""
    stdinpass=false
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -quiet) shift ;;
        -stdinpass) stdinpass=true; shift ;;
        *) image_file="$1"; shift ;;
      esac
    done
    [[ "$stdinpass" == true && -f "$image_file" && -d "$image_file.mock" ]] || {
      echo "verify did not receive a disk image and -stdinpass." >&2
      exit 92
    }
    if ! IFS= read -r -d '' password; then
      echo "verify password was not NUL-terminated." >&2
      exit 93
    fi
    expected="$(cat "$image_file.mock/.mock-password-hash")"
    actual="$(printf '%s' "$password" | shasum -a 256 | awk '{print $1}')"
    [[ "$expected" == "$actual" ]] || { echo "verify password mismatch." >&2; exit 94; }
    ;;
  attach)
    shift
    mountpoint=""
    image_file=""
    stdinpass=false
    readonly=false
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -mountpoint) mountpoint="$2"; shift 2 ;;
        -stdinpass) stdinpass=true; shift ;;
        -readonly) readonly=true; shift ;;
        -quiet|-nobrowse) shift ;;
        *) image_file="$1"; shift ;;
      esac
    done
    [[ "$stdinpass" == true && "$readonly" == true && -d "$mountpoint" && -f "$image_file" ]] || {
      echo "attach must receive -stdinpass, -readonly and a mountpoint." >&2
      exit 95
    }
    if ! IFS= read -r -d '' password; then
      echo "attach password was not NUL-terminated." >&2
      exit 96
    fi
    expected="$(cat "$image_file.mock/.mock-password-hash")"
    actual="$(printf '%s' "$password" | shasum -a 256 | awk '{print $1}')"
    [[ "$expected" == "$actual" ]] || { echo "attach password mismatch." >&2; exit 97; }
    cp -R "$image_file.mock/." "$mountpoint/"
    ;;
  detach)
    mountpoint="$2"
    find "$mountpoint" -mindepth 1 -delete
    ;;
  *)
    echo "Unsupported mocked hdiutil command." >&2
    exit 90
    ;;
esac
STUB
cat > "$tmp/bin/supabase" <<'STUB'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "${1:-}" == "db" && "${2:-}" == "dump" ]] || exit 90
shift 2
outfile=""
role_only=false
data_only=false
schema=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -f) outfile="$2"; shift 2 ;;
    --role-only) role_only=true; shift ;;
    --data-only) data_only=true; shift ;;
    --schema) schema="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[[ -n "$outfile" ]] || exit 91
mkdir -p "$(dirname "$outfile")"
if [[ "$role_only" == true ]]; then
  printf '%s\n' '-- mocked role dump' > "$outfile"
  printf 'roles\n' >> "$FAKE_SUPABASE_CALLS"
elif [[ "$data_only" == true && "$schema" == "auth,storage" ]]; then
  cat > "$outfile" <<'DATA'
COPY auth.users (id, encrypted_password) FROM stdin;
00000000-0000-4000-8000-000000000001\tHASH
\.
COPY storage.buckets (id, name) FROM stdin;
\.
COPY storage.objects (id, bucket_id, name) FROM stdin;
\.
DATA
  printf 'auth-storage-data\n' >> "$FAKE_SUPABASE_CALLS"
elif [[ "$data_only" == true ]]; then
  printf '%s\n' 'COPY public.example (id) FROM stdin;' '\.' > "$outfile"
  printf 'application-data\n' >> "$FAKE_SUPABASE_CALLS"
elif [[ "$schema" == "auth,storage" ]]; then
  printf '%s\n' '-- mocked auth/storage custom policy and trigger dump' > "$outfile"
  printf 'auth-storage-schema\n' >> "$FAKE_SUPABASE_CALLS"
else
  printf '%s\n' '-- mocked application schema dump' > "$outfile"
  printf 'application-schema\n' >> "$FAKE_SUPABASE_CALLS"
fi
STUB

chmod +x "$tmp/bin/docker" "$tmp/bin/node" "$tmp/bin/supabase" "$tmp/bin/uname" "$tmp/bin/hdiutil"
export PATH="$tmp/bin:$PATH"
export BACKUP_ROOT="$tmp/backups"
export SUPABASE_DB_URL="postgresql://postgres:example-secret@db.fxxjainrhtdezyzbqynn.supabase.co:5432/postgres"
export SUPABASE_URL="https://fxxjainrhtdezyzbqynn.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="example-service-role-key-not-printed"
export FAKE_SUPABASE_CALLS="$tmp/calls.log"
export FAKE_PG_DUMP_CALLS="$tmp/managed-pg-dump-calls.log"
export TMPDIR="$tmp"

output="$(
  printf '%s\n%s\n' "mock-encryption-password" "mock-encryption-password" |
    bash "$repo_root/scripts/backup-supabase-free-tier.sh"
)"
if grep -q "example-secret" <<< "$output" || grep -q "example-service-role-key-not-printed" <<< "$output"; then
  echo "Backup helper leaked a supplied credential to stdout." >&2
  exit 1
fi

backup_dir="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' -print -quit)"
[[ -n "$backup_dir" ]]
backup_stamp="$(basename "$backup_dir")"
backup_dmg="$BACKUP_ROOT/EinsteinMinds-Supabase-Production-$backup_stamp-Encrypted.dmg"
[[ -f "$backup_dmg" ]]
[[ "$(stat -c '%a' "$backup_dmg")" == "600" ]]
grep -q "Encrypted AES-256 Supabase recovery image" <<< "$output"
[[ "$(wc -l < "$FAKE_SUPABASE_CALLS" | tr -d ' ')" == "3" ]]
[[ "$(wc -l < "$FAKE_PG_DUMP_CALLS" | tr -d ' ')" == "2" ]]
[[ "$(find "$TMPDIR" -maxdepth 1 -name 'einsteinminds-pgpass.*' | wc -l | tr -d ' ')" == "0" ]]
for file in roles.sql schema.sql auth-storage-schema.sql data.sql auth-storage-data.sql BACKUP_SCOPE.txt account-data-lifecycle-inventory-v1.mjs production-edge-functions-source-bundle.json storage-objects/MANIFEST.json storage-objects/COMPLETE SHA256SUMS; do
  [[ -f "$backup_dir/$file" ]] || { echo "Missing backup file: $file" >&2; exit 1; }
done
grep -Eq '^CREATE TABLE auth[.]users[[:space:]]*[(]' "$backup_dir/auth-storage-schema.sql"
grep -Eq '^COPY auth[.]users[[:space:]]+[(]' "$backup_dir/auth-storage-data.sql"
grep -Eq '^COPY storage[.]buckets[[:space:]]+[(]' "$backup_dir/auth-storage-data.sql"
grep -Eq '^COPY storage[.]objects[[:space:]]+[(]' "$backup_dir/auth-storage-data.sql"
grep -q '^managed-pg-dump-ok$' "$FAKE_PG_DUMP_CALLS"
(
  cd "$backup_dir"
  shasum -a 256 -c SHA256SUMS
)
[[ "$(stat -c '%a' "$backup_dir")" == "700" ]]
[[ "$(stat -c '%a' "$backup_dir/schema.sql")" == "600" ]]
[[ "$(stat -c '%a' "$backup_dir/auth-storage-schema.sql")" == "600" ]]
[[ "$(stat -c '%a' "$backup_dir/auth-storage-data.sql")" == "600" ]]
[[ "$(stat -c '%a' "$backup_dir/auth-storage-schema.sql")" == "600" ]]
[[ -f "$backup_dir/account-data-lifecycle-inventory-v1.mjs" ]]
[[ "$(stat -c "%a" "$backup_dir/account-data-lifecycle-inventory-v1.mjs")" == "600" ]]
grep -q "ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION" "$backup_dir/account-data-lifecycle-inventory-v1.mjs"
[[ "$(stat -c "%a" "$backup_dir/production-edge-functions-source-bundle.json")" == "600" ]]
grep -q '"functionCount": 12' "$backup_dir/production-edge-functions-source-bundle.json"
grep -q '"complete":true' "$backup_dir/storage-objects/MANIFEST.json"
[[ "$(stat -c "%a" "$backup_dir/storage-objects/MANIFEST.json")" == "600" ]]
[[ "$(stat -c "%a" "$backup_dir/storage-objects")" == "700" ]]
grep -q "password hashes" "$backup_dir/BACKUP_SCOPE.txt"
grep -q "Storage object bytes are downloaded separately using the Storage API." "$backup_dir/BACKUP_SCOPE.txt"
grep -q "Do not replay the managed Auth/Storage schema wholesale" "$backup_dir/BACKUP_SCOPE.txt"

# Refuse a mismatched REST project before a backup directory or dump is created.
reject_url_root="$tmp/rejected-rest-project"
if SUPABASE_URL="https://example-project.supabase.co" SUPABASE_SERVICE_ROLE_KEY="mock-service-role-secret" BACKUP_ROOT="$reject_url_root" bash "$repo_root/scripts/backup-supabase-free-tier.sh" >"$tmp/rejected-rest-project.log" 2>&1; then
  echo "Backup helper accepted a non-production Supabase REST project." >&2
  exit 1
fi
[[ ! -e "$reject_url_root" ]]
grep -q "must point to the Einstein Minds production Supabase project" "$tmp/rejected-rest-project.log"

# Refuse a PostgreSQL host bound to a different project.
reject_db_root="$tmp/rejected-db-project"
if SUPABASE_DB_URL="postgresql://postgres:other-secret@db.otherproject.supabase.co:5432/postgres" SUPABASE_SERVICE_ROLE_KEY="mock-service-role-secret" BACKUP_ROOT="$reject_db_root" bash "$repo_root/scripts/backup-supabase-free-tier.sh" >"$tmp/rejected-db-project.log" 2>&1; then
  echo "Backup helper accepted a PostgreSQL connection to another project." >&2
  exit 1
fi
[[ ! -e "$reject_db_root" ]]
grep -q "does not identify the Einstein Minds production project" "$tmp/rejected-db-project.log"

# Supabase regional pooler URLs must carry the exact project ref in their username.
reject_pooler_root="$tmp/rejected-pooler-project"
if SUPABASE_DB_URL="postgresql://postgres.wrongref:other-secret@aws-1-us-west-2.pooler.supabase.com:5432/postgres" SUPABASE_SERVICE_ROLE_KEY="mock-service-role-secret" BACKUP_ROOT="$reject_pooler_root" bash "$repo_root/scripts/backup-supabase-free-tier.sh" >"$tmp/rejected-pooler-project.log" 2>&1; then
  echo "Backup helper accepted a pooler username without the production project ref." >&2
  exit 1
fi
[[ ! -e "$reject_pooler_root" ]]
grep -q "does not identify the Einstein Minds production project" "$tmp/rejected-pooler-project.log"

# Verify first-run prompts hide both private credentials and pin the production URL.
prompt_calls="$tmp/prompt-calls.log"
prompt_pg_dump_calls="$tmp/prompt-pg-dump-calls.log"
prompt_backup_root="$tmp/prompt-backups"
prompt_output="$(
  printf '%s\n%s\n%s\n%s\n' "example-service-role-key-not-printed" "postgresql://postgres:example-secret@db.fxxjainrhtdezyzbqynn.supabase.co:5432/postgres" "mock-encryption-password" "mock-encryption-password" |
    env -u SUPABASE_URL -u SUPABASE_SERVICE_ROLE_KEY -u SUPABASE_DB_URL \
      BACKUP_ROOT="$prompt_backup_root" FAKE_SUPABASE_CALLS="$prompt_calls" \
      FAKE_PG_DUMP_CALLS="$prompt_pg_dump_calls" TMPDIR="$tmp" REAL_NODE="$REAL_NODE" PATH="$PATH" \
      bash "$repo_root/scripts/backup-supabase-free-tier.sh"
)"
if grep -q "example-service-role-key-not-printed" <<< "$prompt_output" || grep -q "example-secret" <<< "$prompt_output" || grep -q "mock-encryption-password" <<< "$prompt_output"; then
  echo "Interactive backup prompts leaked a supplied credential to stdout." >&2
  exit 1
fi
[[ "$(wc -l < "$prompt_calls" | tr -d ' ')" == "3" ]]
[[ "$(wc -l < "$prompt_pg_dump_calls" | tr -d ' ')" == "2" ]]
[[ "$(find "$TMPDIR" -maxdepth 1 -name 'einsteinminds-pgpass.*' | wc -l | tr -d ' ')" == "0" ]]
prompt_backup_dir="$(find "$prompt_backup_root" -mindepth 1 -maxdepth 1 -type d -name '20*' -print -quit)"
[[ -n "$prompt_backup_dir" && -f "$prompt_backup_dir/SHA256SUMS" ]]
prompt_stamp="$(basename "$prompt_backup_dir")"
[[ -f "$prompt_backup_root/EinsteinMinds-Supabase-Production-$prompt_stamp-Encrypted.dmg" ]]
echo "Free-tier backup helper test passed: 3 mocked Supabase CLI dumps, 2 direct PostgreSQL 17 managed-schema dumps, protected temporary pgpass, production project binding, mismatched REST/direct-DB/pooler targets rejected before writes, Storage API byte-backup contract, lifecycle inventory, deployed Edge Function sources, private permissions, scope disclosure, no credential echo, SHA-256 verified."
