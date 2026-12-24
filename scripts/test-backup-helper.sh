#!/usr/bin/env bash
set -Eeuo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
[[ "${1:-}" == "info" ]]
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
elif [[ "$data_only" == true ]]; then
  cat > "$outfile" <<'DATA'
COPY auth.users (id, encrypted_password) FROM stdin;
00000000-0000-4000-8000-000000000001\tHASH
\\.
COPY storage.buckets (id, name) FROM stdin;
\\.
COPY storage.objects (id, bucket_id, name) FROM stdin;
\\.
DATA
elif [[ "$schema" == "auth,storage" ]]; then
  printf '%s\n' '-- mocked auth/storage custom policy and trigger dump' > "$outfile"
else
  printf '%s\n' '-- mocked application schema dump' > "$outfile"
fi
printf 'called\n' >> "$FAKE_SUPABASE_CALLS"
STUB

chmod +x "$tmp/bin/docker" "$tmp/bin/supabase"
export PATH="$tmp/bin:$PATH"
export BACKUP_ROOT="$tmp/backups"
export SUPABASE_DB_URL="postgresql://example-user:example-secret@127.0.0.1:5432/example-db"
export FAKE_SUPABASE_CALLS="$tmp/calls.log"

output="$(
  bash "$repo_root/scripts/backup-supabase-free-tier.sh"
)"
if grep -q "example-secret" <<< "$output"; then
  echo "Backup helper leaked the database password to stdout." >&2
  exit 1
fi

backup_dir="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -print -quit)"
[[ -n "$backup_dir" ]]
[[ "$(wc -l < "$FAKE_SUPABASE_CALLS" | tr -d ' ')" == "4" ]]
for file in roles.sql schema.sql auth-storage-schema.sql data.sql BACKUP_SCOPE.txt account-data-lifecycle-inventory-v1.mjs production-edge-functions-source-bundle.json SHA256SUMS; do
  [[ -f "$backup_dir/$file" ]] || { echo "Missing backup file: $file" >&2; exit 1; }
done
grep -Eq '^COPY auth[.]users[[:space:]]+[(]' "$backup_dir/data.sql"
grep -Eq '^COPY storage[.]buckets[[:space:]]+[(]' "$backup_dir/data.sql"
grep -Eq '^COPY storage[.]objects[[:space:]]+[(]' "$backup_dir/data.sql"
(
  cd "$backup_dir"
  shasum -a 256 -c SHA256SUMS
)
[[ "$(stat -c '%a' "$backup_dir")" == "700" ]]
[[ "$(stat -c '%a' "$backup_dir/schema.sql")" == "600" ]]
[[ "$(stat -c '%a' "$backup_dir/auth-storage-schema.sql")" == "600" ]]
[[ -f "$backup_dir/account-data-lifecycle-inventory-v1.mjs" ]]
[[ "$(stat -c "%a" "$backup_dir/account-data-lifecycle-inventory-v1.mjs")" == "600" ]]
grep -q "ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION" "$backup_dir/account-data-lifecycle-inventory-v1.mjs"
[[ "$(stat -c "%a" "$backup_dir/production-edge-functions-source-bundle.json")" == "600" ]]
grep -q '"functionCount": 12' "$backup_dir/production-edge-functions-source-bundle.json"
grep -q "password hashes" "$backup_dir/BACKUP_SCOPE.txt"
grep -q "Storage object bytes are NOT included" "$backup_dir/BACKUP_SCOPE.txt"
grep -q "Do not replay the managed Auth/Storage schema wholesale" "$backup_dir/BACKUP_SCOPE.txt"

echo "Free-tier backup helper test passed: 4 mocked dumps, Auth/Storage metadata, lifecycle inventory, private permissions, scope disclosure, no credential echo, SHA-256 verified."
