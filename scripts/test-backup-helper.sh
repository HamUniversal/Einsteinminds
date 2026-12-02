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
schema_list=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --remote) target_mode="remote"; target_value="remote"; shift ;;
    --db-url) target_mode="db-url"; target_value="$2"; shift 2 ;;
    -f) outfile="$2"; shift 2 ;;
    --role-only) role_only=true; shift ;;
    --data-only) data_only=true; shift ;;
    --schema) schema_list="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[[ -n "$outfile" ]] || exit 91
if [[ "$target_mode" == "db-url" ]]; then
  [[ "$target_value" == "$SUPABASE_DB_URL" ]] || exit 92
elif [[ "$target_mode" == "linked" ]]; then
  [[ "$target_value" == "linked" ]] || exit 93
else
  exit 94
fi
mkdir -p "$(dirname "$outfile")"
if [[ "$role_only" == true ]]; then
  printf '%s\n' '-- mocked role dump' > "$outfile"
elif [[ "$data_only" == true ]]; then
  printf '%s\n' '-- mocked application data dump' > "$outfile"
else
  printf '%s\n' '-- mocked application schema dump' > "$outfile"
fi
printf '%s|%s|%s|%s|%s\n' "$target_mode" "$target_value" "$schema_list" "$role_only" "$data_only" >> "$FAKE_SUPABASE_CALLS"
STUB

chmod +x "$tmp/bin/docker" "$tmp/bin/supabase"
export PATH="$tmp/bin:$PATH"
export SUPABASE_DB_URL="postgresql://postgres.ndbqwonnbxhrcgzhnulb:example-secret@aws-0-us-west-1.pooler.supabase.com:5432/postgres"
export SUPABASE_PROJECT_REF_FILE="$tmp/project-ref"
printf '%s\n' "ndbqwonnbxhrcgzhnulb" > "$SUPABASE_PROJECT_REF_FILE"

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
  while IFS='|' read -r mode target schema roles data; do
    [[ "$mode" == "$expected_mode" ]] || { echo "Wrong target flag for CLI $version: $mode" >&2; exit 1; }
    if [[ "$expected_mode" == "db-url" ]]; then
      [[ "$target" == "$SUPABASE_DB_URL" ]] || { echo "Wrong database target for CLI $version." >&2; exit 1; }
    else
      [[ "$target" == "remote" ]] || { echo "CLI $version did not use --remote." >&2; exit 1; }
    fi
    if [[ "$roles" == "true" ]]; then
      [[ -z "$schema" && "$data" == "false" ]] || { echo "Role dump received unexpected schema/data flags." >&2; exit 1; }
    else
      [[ "$schema" == "public,private" ]] || { echo "CLI $version did not enforce public,private schema allowlist: $schema" >&2; exit 1; }
    fi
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

# Even CLI 2.x with an explicit --db-url must refuse a production project ref.
export MOCK_SUPABASE_VERSION="2.99.0"
export BACKUP_ROOT="$tmp/backups-production-ref"
export FAKE_SUPABASE_CALLS="$tmp/calls-production-ref.log"
if output="$(SUPABASE_DB_URL="postgresql://postgres.fxxjainrhtdezyzbqynn:example-secret@aws-0-us-west-1.pooler.supabase.com:5432/postgres" \
  bash "$repo_root/scripts/backup-supabase-free-tier.sh" 2>&1)"; then
  echo "Backup helper accepted the Einstein Minds production project." >&2
  exit 1
fi
grep -q "not for the Einstein Minds R42 STAGING project" <<< "$output"
[[ ! -f "$FAKE_SUPABASE_CALLS" ]]

# A mismatched CLI v3+ remote project ref must fail before any dump is attempted.
export MOCK_SUPABASE_VERSION="3.0.0"
export BACKUP_ROOT="$tmp/backups-mismatch"
export FAKE_SUPABASE_CALLS="$tmp/calls-mismatch.log"
printf '%s\n' "fxxjainrhtdezyzbqynn" > "$SUPABASE_PROJECT_REF_FILE"
if output="$(bash "$repo_root/scripts/backup-supabase-free-tier.sh" 2>&1)"; then
  echo "Backup helper accepted a mismatched linked Supabase project." >&2
  exit 1
fi
grep -q "Linked project ref does not match" <<< "$output"
[[ ! -f "$FAKE_SUPABASE_CALLS" ]]

echo "Backup helper tests passed for CLI 2.x (--db-url), 3.x and 4.x (--remote): project-target validation, three mocked dumps, checksums, private permissions, scope disclosure and no credential echo."
