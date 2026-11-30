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
while [[ $# -gt 0 ]]; do
  case "$1" in
    -f) outfile="$2"; shift 2 ;;
    --role-only) role_only=true; shift ;;
    --data-only) data_only=true; shift ;;
    *) shift ;;
  esac
done
[[ -n "$outfile" ]] || exit 91
mkdir -p "$(dirname "$outfile")"
if [[ "$role_only" == true ]]; then
  printf '%s\n' '-- mocked role dump' > "$outfile"
elif [[ "$data_only" == true ]]; then
  printf '%s\n' '-- mocked application data dump' > "$outfile"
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
grep -q "Supabase-managed auth and storage schemas" "$backup_dir/BACKUP_SCOPE.txt"

echo "Free-tier backup helper test passed: 3 mocked dumps, private permissions, scope disclosure, no credential echo, SHA-256 verified."
