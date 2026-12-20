#!/usr/bin/env bash
set -Eeuo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
[[ "$1" == "info" ]]
STUB

cat > "$tmp/bin/supabase" <<'STUB'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$1" == "db" && "$2" == "dump" ]] || exit 90
shift 2
printf '%s\n' "$*" >> "$FAKE_SUPABASE_CALLS"
outfile=""
role_only=false
data_only=false
schema_arg=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -f) outfile="$2"; shift 2 ;;
    --role-only) role_only=true; shift ;;
    --data-only) data_only=true; shift ;;
    --schema) schema_arg="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[[ -n "$outfile" ]] || exit 91
mkdir -p "$(dirname "$outfile")"
if [[ "$data_only" == true && "$schema_arg" != "public,private" ]]; then
  echo "Missing explicit public,private schema allowlist." >&2
  exit 92
fi
if [[ "$role_only" == true ]]; then
  printf '%s\n' '-- mocked role dump' > "$outfile"
elif [[ "$data_only" == true ]]; then
  printf '%s\n' \
    'COPY "public"."resources" ("id") FROM stdin;' \
    'synthetic-resource-id' \
    '\.' \
    'COPY "private"."ask_usage_daily" ("user_id") FROM stdin;' \
    '\N' \
    '\.' > "$outfile"
  if [[ "$MOCK_INCLUDE_AUTH" == "1" ]]; then
    printf '%s\n' \
      'COPY "auth"."users" ("id") FROM stdin;' \
      'synthetic-auth-id' \
      '\.' >> "$outfile"
  fi
else
  printf '%s\n' '-- mocked application schema dump' > "$outfile"
fi
STUB

chmod +x "$tmp/bin/docker" "$tmp/bin/supabase"
export PATH="$tmp/bin:$PATH"
export BACKUP_ROOT="$tmp/backups"
export SUPABASE_DB_URL="postgresql://example-user:example-secret@127.0.0.1:5432/example-db"
export FAKE_SUPABASE_CALLS="$tmp/calls.log"
export MOCK_INCLUDE_AUTH="0"

output="$(bash "$repo_root/scripts/backup-supabase-free-tier.sh")"
if grep -q "example-secret" <<< "$output"; then
  echo "Backup helper leaked the database password to stdout." >&2
  exit 1
fi

backup_dir="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -print -quit)"
[[ -n "$backup_dir" ]]
[[ "$(wc -l < "$FAKE_SUPABASE_CALLS" | tr -d ' ')" == "3" ]]
for file in roles.sql schema.sql data.sql BACKUP_SCOPE.txt SHA256SUMS; do
  [[ -f "$backup_dir/$file" ]] || { echo "Missing backup file: $file" >&2; exit 1; }
done
(
  cd "$backup_dir"
  shasum -a 256 -c SHA256SUMS
)
[[ "$(stat -c '%a' "$backup_dir")" == "700" ]]
[[ "$(stat -c '%a' "$backup_dir/schema.sql")" == "600" ]]
grep -q "Supabase-managed auth and storage schema definitions and rows" "$backup_dir/BACKUP_SCOPE.txt"
grep -q -- '--schema public,private' "$FAKE_SUPABASE_CALLS"
grep -q "foreign keys to auth.users" "$backup_dir/BACKUP_SCOPE.txt"
echo "$output" | grep -q "PASS: 2 COPY sections found; schemas allowed: private, public."

# Simulate a CLI regression that emits managed Auth data despite the schema filter.
# The backup script must stop before writing checksums or reporting success.
export BACKUP_ROOT="$tmp/backups-with-auth"
export MOCK_INCLUDE_AUTH="1"
if bash "$repo_root/scripts/backup-supabase-free-tier.sh" > "$tmp/auth-regression.log" 2>&1; then
  echo "Backup helper accepted an out-of-scope Auth COPY section." >&2
  exit 1
fi
grep -q "Disallowed data schema: auth.users" "$tmp/auth-regression.log"
bad_backup_dir="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -print -quit)"
[[ -n "$bad_backup_dir" ]]
[[ ! -e "$bad_backup_dir/SHA256SUMS" ]]

echo "Free-tier backup helper test passed: explicit schema allowlist, fail-closed Auth regression test, private permissions, scope disclosure, no credential echo, SHA-256 verified."
