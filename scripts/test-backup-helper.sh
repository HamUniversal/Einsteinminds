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
if [[ "${1:-}" == "--version" ]]; then
  printf 'supabase version %s\n' "$MOCK_SUPABASE_VERSION"
  exit 0
fi
[[ "${1:-}" == "db" && "${2:-}" == "dump" ]] || exit 90
shift 2
outfile=""
target_mode=""
target_value=""
role_only=false
data_only=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --remote=*) target_mode="remote"; target_value="${1#--remote=}"; shift ;;
    --db-url) target_mode="db-url"; target_value="$2"; shift 2 ;;
    -f) outfile="$2"; shift 2 ;;
    --role-only) role_only=true; shift ;;
    --data-only) data_only=true; shift ;;
    *) shift ;;
  esac
done
[[ -n "$outfile" && "$target_value" == "$SUPABASE_DB_URL" ]] || exit 91
mkdir -p "$(dirname "$outfile")"
if [[ "$role_only" == true ]]; then
  printf '%s\n' '-- mocked role dump' > "$outfile"
elif [[ "$data_only" == true ]]; then
  printf '%s\n' '-- mocked application data dump' > "$outfile"
else
  printf '%s\n' '-- mocked application schema dump' > "$outfile"
fi
printf '%s|%s\n' "$target_mode" "$target_value" >> "$FAKE_SUPABASE_CALLS"
STUB

chmod +x "$tmp/bin/docker" "$tmp/bin/supabase"
export PATH="$tmp/bin:$PATH"
export SUPABASE_DB_URL="postgresql://example-user:example-secret@127.0.0.1:5432/example-db"

run_version_test() {
  local version="$1" expected_mode="$2" suffix="$1"
  export MOCK_SUPABASE_VERSION="$version"
  export BACKUP_ROOT="$tmp/backups-$suffix"
  export FAKE_SUPABASE_CALLS="$tmp/calls-$suffix.log"
  local output backup_dir
  output="$(bash "$repo_root/scripts/backup-supabase-free-tier.sh")"
  if grep -q "example-secret" <<< "$output"; then
    echo "Backup helper leaked the database password to stdout for CLI $version." >&2
    exit 1
  fi
  backup_dir="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -print -quit)"
  [[ -n "$backup_dir" ]]
  [[ "$(wc -l < "$FAKE_SUPABASE_CALLS" | tr -d ' ')" == "3" ]]
  while IFS='|' read -r mode target; do
    [[ "$mode" == "$expected_mode" ]] || { echo "Wrong target flag for CLI $version: $mode" >&2; exit 1; }
    [[ "$target" == "$SUPABASE_DB_URL" ]] || { echo "Wrong database target for CLI $version." >&2; exit 1; }
  done < "$FAKE_SUPABASE_CALLS"
  for file in roles.sql schema.sql data.sql BACKUP_SCOPE.txt SHA256SUMS; do
    [[ -f "$backup_dir/$file" ]] || { echo "Missing backup file: $file" >&2; exit 1; }
  done
  (
    cd "$backup_dir"
    shasum -a 256 -c SHA256SUMS
  ) >/dev/null
  [[ "$(stat -c '%a' "$backup_dir")" == "700" ]]
  [[ "$(stat -c '%a' "$backup_dir/schema.sql")" == "600" ]]
  grep -q "Supabase-managed auth and storage schemas" "$backup_dir/BACKUP_SCOPE.txt"
  grep -q "Storage object bytes" "$backup_dir/BACKUP_SCOPE.txt"
}

run_version_test "2.99.0" "db-url"
run_version_test "3.0.0" "remote"
run_version_test "4.0.0" "remote"

echo "Backup helper tests passed for Supabase CLI 2.x, 3.x and 4.x: explicit target, three mocked dumps, checksum verification, private permissions, scope disclosure and no credential echo."
