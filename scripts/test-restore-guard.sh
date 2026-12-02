#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/backup"

printf '%s\n' '-- roles fixture' > "$tmp/backup/roles.sql"
printf '%s\n' '-- schema fixture' > "$tmp/backup/schema.sql"
printf '%s\n' '-- data fixture' > "$tmp/backup/data.sql"
printf '%s\n' 'Synthetic test only' > "$tmp/backup/BACKUP_SCOPE.txt"
(
  cd "$tmp/backup"
  shasum -a 256 roles.sql schema.sql data.sql BACKUP_SCOPE.txt > SHA256SUMS
)

cat > "$tmp/bin/pg_isready" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB

cat > "$tmp/bin/psql" <<'STUB'
#!/usr/bin/env bash
set -Eeuo pipefail
if [[ "$*" == *"SELECT count(*)"* ]]; then
  printf '%s\n' "${MOCK_PUBLIC_OBJECT_COUNT:-0}"
  exit 0
fi
printf '%s\n' "RESTORE_SQL_INVOKED" >> "$PSQL_LOG"
STUB
chmod +x "$tmp/bin/pg_isready" "$tmp/bin/psql"

export PATH="$tmp/bin:$PATH"
export BACKUP_DIR="$tmp/backup"
export PSQL_LOG="$tmp/psql.log"

expect_refusal() {
  local label="$1" url="$2" expected="$3"
  rm -f "$PSQL_LOG"
  if output="$(RESTORE_TARGET_DATABASE_URL="$url" bash "$repo_root/scripts/restore-supabase-free-tier.sh" 2>&1)"; then
    echo "$label was not refused." >&2
    exit 1
  fi
  grep -q "$expected" <<< "$output" || {
    echo "$label returned an unexpected refusal: $output" >&2
    exit 1
  }
  [[ ! -f "$PSQL_LOG" ]] || {
    echo "$label reached SQL restore unexpectedly." >&2
    exit 1
  }
}

expect_refusal "Production target" \
  "postgresql://postgres.fxxjainrhtdezyzbqynn:synthetic@aws-0-us-west-1.pooler.supabase.com:5432/postgres" \
  "Refusing to restore over the Einstein Minds PRODUCTION project"

expect_refusal "Existing staging target" \
  "postgresql://postgres.ndbqwonnbxhrcgzhnulb:synthetic@aws-0-us-west-1.pooler.supabase.com:5432/postgres" \
  "Refusing to restore over the existing Einstein Minds STAGING project"

rm -f "$PSQL_LOG"
if output="$(MOCK_PUBLIC_OBJECT_COUNT=4 \
  RESTORE_TARGET_DATABASE_URL="postgresql://postgres.disposabletest123:synthetic@aws-0-us-west-1.pooler.supabase.com:5432/postgres" \
  RESTORE_TARGET_PROJECT_REF="disposabletest123" \
  bash "$repo_root/scripts/restore-supabase-free-tier.sh" 2>&1)"; then
  echo "Non-empty public schema was not refused." >&2
  exit 1
fi
grep -q "Target public schema is not empty" <<< "$output" || {
  echo "Non-empty target returned an unexpected refusal: $output" >&2
  exit 1
}
[[ ! -f "$PSQL_LOG" ]] || {
  echo "Non-empty target reached SQL restore unexpectedly." >&2
  exit 1
}

echo "PASS: existing production target refused before SQL execution."
echo "PASS: existing staging target refused before SQL execution."
echo "PASS: non-empty restore target refused before SQL execution."

# Local Supabase mode must reject remote hosts, non-standard ports and
# non-postgres databases before it can invoke restore SQL.
expect_local_refusal() {
  local label="$1" url="$2"
  rm -f "$PSQL_LOG"
  if output="$(RESTORE_LOCAL_SUPABASE=1 RESTORE_TARGET_DATABASE_URL="$url" \
      bash "$repo_root/scripts/restore-supabase-free-tier.sh" 2>&1)"; then
    echo "$label was not refused by local Supabase mode." >&2
    exit 1
  fi
  grep -q "Local Supabase mode only accepts" <<< "$output" || {
    echo "$label returned an unexpected refusal: $output" >&2
    exit 1
  }
  [[ ! -f "$PSQL_LOG" ]] || {
    echo "$label reached SQL restore unexpectedly." >&2
    exit 1
  }
}
expect_local_refusal "Remote host" \
  "postgresql://postgres:synthetic@aws-0-us-west-1.pooler.supabase.com:5432/postgres"
expect_local_refusal "Wrong local port" \
  "postgresql://postgres:synthetic@127.0.0.1:54322/postgres"
expect_local_refusal "Wrong local database" \
  "postgresql://postgres:synthetic@127.0.0.1:5432/template1"

# A correctly constrained local target still requires the exact confirmation
# phrase before any restore SQL is sent.
rm -f "$PSQL_LOG"
if output="$(printf '%s\\n' "RESTORE-LOCAL-EINSTEINMINDS-R42" | \
  RESTORE_LOCAL_SUPABASE=1 \
  RESTORE_TARGET_DATABASE_URL="postgresql://postgres:synthetic@127.0.0.1:5432/postgres" \
  bash "$repo_root/scripts/restore-supabase-free-tier.sh" 2>&1)"; then
  grep -q "Restore completed" <<< "$output" || {
    echo "Local Supabase mode failed to complete its guarded test restore: $output" >&2
    exit 1
  }
else
  echo "Guarded local Supabase mode test failed: $output" >&2
  exit 1
fi
grep -q "RESTORE_SQL_INVOKED" "$PSQL_LOG" || {
  echo "Confirmed local Supabase mode did not invoke the restore SQL." >&2
  exit 1
}
echo "PASS: local Supabase mode accepts only loopback:5432/postgres and requires explicit confirmation."

