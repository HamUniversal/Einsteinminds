#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Synthetic-only PostgreSQL 17 backup/restore rehearsal.
# Uses two independent PostgreSQL servers. Never point this test at a hosted
# Supabase project or a database containing real learner data.

: "${SOURCE_ADMIN_URL:?Set SOURCE_ADMIN_URL to the disposable source PostgreSQL admin URL}"
: "${TARGET_ADMIN_URL:?Set TARGET_ADMIN_URL to the separate disposable restore PostgreSQL admin URL}"

command -v psql >/dev/null 2>&1
command -v pg_dump >/dev/null 2>&1
command -v createdb >/dev/null 2>&1
command -v dropdb >/dev/null 2>&1
command -v pg_isready >/dev/null 2>&1

pg_dump_version="$(pg_dump --version)"
[[ "$pg_dump_version" =~ PostgreSQL\)\ 17\. ]] || {
  echo "PostgreSQL 17 pg_dump is required; detected: $pg_dump_version" >&2
  exit 1
}

wait_for_db() {
  local url="$1" label="$2" attempt
  for attempt in $(seq 1 60); do
    if pg_isready -d "$url" -q; then return 0; fi
    sleep 1
  done
  echo "$label PostgreSQL server did not become ready." >&2
  return 1
}
wait_for_db "$SOURCE_ADMIN_URL" "Source"
wait_for_db "$TARGET_ADMIN_URL" "Restore target"

stamp="${GITHUB_RUN_ID:-local}_$$"
SOURCE_DB="em_backup_source_${stamp//[^a-zA-Z0-9_]/_}"
TARGET_DB="em_backup_restore_${stamp//[^a-zA-Z0-9_]/_}"
work="$(mktemp -d)"
chmod 700 "$work"

db_url() {
  local admin_url="$1" database="$2"
  printf '%s/%s\n' "${admin_url%/*}" "$database"
}
SOURCE_URL="$(db_url "$SOURCE_ADMIN_URL" "$SOURCE_DB")"
TARGET_URL="$(db_url "$TARGET_ADMIN_URL" "$TARGET_DB")"

cleanup() {
  dropdb --if-exists --maintenance-db="$SOURCE_ADMIN_URL" "$SOURCE_DB" >/dev/null 2>&1 || true
  dropdb --if-exists --maintenance-db="$TARGET_ADMIN_URL" "$TARGET_DB" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

createdb --maintenance-db="$SOURCE_ADMIN_URL" "$SOURCE_DB"
createdb --maintenance-db="$TARGET_ADMIN_URL" "$TARGET_DB"

# Mimic Supabase's built-in API roles and deliberately over-broad target
# default privileges. The restore helper must revoke these before importing.
psql -X -v ON_ERROR_STOP=1 "$TARGET_URL" <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated;
SQL

# Synthetic app schema with representative data, RLS, grants, a function,
# a trigger and an index. No production or learner data is used.
psql -X -v ON_ERROR_STOP=1 "$SOURCE_URL" <<'SQL'
CREATE ROLE em_restore_reader NOLOGIN;
CREATE SCHEMA app_data;
CREATE TABLE app_data.learning_records (
  id integer PRIMARY KEY,
  learner_ref text NOT NULL,
  concept text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('correct','partial','incorrect')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX learning_records_concept_idx ON app_data.learning_records (concept);
ALTER TABLE app_data.learning_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY learning_records_reader_select
  ON app_data.learning_records FOR SELECT TO em_restore_reader USING (true);
GRANT USAGE ON SCHEMA app_data TO em_restore_reader;
GRANT SELECT ON app_data.learning_records TO em_restore_reader;
CREATE FUNCTION app_data.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER learning_records_touch_updated_at
  BEFORE UPDATE ON app_data.learning_records
  FOR EACH ROW EXECUTE FUNCTION app_data.touch_updated_at();
INSERT INTO app_data.learning_records (id, learner_ref, concept, outcome) VALUES
  (101, 'synthetic-learner-a', 'addition', 'correct'),
  (102, 'synthetic-learner-b', 'fractions', 'partial');
SQL

# A minimal test-only custom-role dump. The real Supabase CLI helper creates
# this file with its role-only export; here we independently exercise restore
# order and role-dependent grants without copying cluster built-in roles.
printf '%s\n' 'CREATE ROLE em_restore_reader NOLOGIN;' > "$work/roles.sql"
pg_dump --schema-only --schema=app_data --no-owner --file="$work/schema.sql" "$SOURCE_URL"
# Include one public table to test that target default API-role grants are
# revoked before schema creation, as required by Supabase's restore guidance.
cat >> "$work/schema.sql" <<'SQL'
CREATE TABLE public.restore_acl_probe (id integer PRIMARY KEY);
SQL
pg_dump --data-only --schema=app_data --no-owner --file="$work/data.sql" "$SOURCE_URL"
cat > "$work/BACKUP_SCOPE.txt" <<'EOF'
Synthetic-only application-database test fixture.
No Supabase Auth users, Storage objects, project secrets or real learner records.
EOF

for file in roles.sql schema.sql data.sql BACKUP_SCOPE.txt; do
  test -s "$work/$file" || { echo "Missing or empty dump file: $file" >&2; exit 1; }
done
(
  cd "$work"
  sha256sum roles.sql schema.sql data.sql BACKUP_SCOPE.txt > SHA256SUMS
  sha256sum --check SHA256SUMS
)

# Exercise the same fail-closed restore entrypoint, restricted to loopback
# in this synthetic-only CI rehearsal.
BACKUP_DIR="$work" RESTORE_TARGET_DATABASE_URL="$TARGET_URL" RESTORE_TEST_ALLOW_LOCAL=1 \
  bash "$repo_root/scripts/restore-supabase-free-tier.sh"

source_signature="$(psql -X -At -v ON_ERROR_STOP=1 "$SOURCE_URL" -c "SELECT string_agg(id::text || '|' || learner_ref || '|' || concept || '|' || outcome, ';' ORDER BY id) FROM app_data.learning_records")"
target_signature="$(psql -X -At -v ON_ERROR_STOP=1 "$TARGET_URL" -c "SELECT string_agg(id::text || '|' || learner_ref || '|' || concept || '|' || outcome, ';' ORDER BY id) FROM app_data.learning_records")"
[[ "$source_signature" == "$target_signature" ]] || {
  echo "Restored row contents do not match the synthetic source." >&2
  exit 1
}

catalog_checks="$(psql -X -At -F '|' -v ON_ERROR_STOP=1 "$TARGET_URL" -c "
SELECT
  (SELECT count(*) = 2 FROM app_data.learning_records),
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'app_data.learning_records'::regclass),
  (SELECT count(*) = 1 FROM pg_policies WHERE schemaname = 'app_data' AND tablename = 'learning_records'),
  (SELECT count(*) = 1 FROM pg_trigger WHERE tgrelid = 'app_data.learning_records'::regclass AND NOT tgisinternal),
  (SELECT count(*) = 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app_data' AND p.proname = 'touch_updated_at'),
  (SELECT count(*) = 1 FROM pg_indexes WHERE schemaname = 'app_data' AND indexname = 'learning_records_concept_idx'),
  (SELECT has_table_privilege('em_restore_reader', 'app_data.learning_records', 'SELECT')),
  (SELECT NOT has_table_privilege('em_restore_reader', 'app_data.learning_records', 'INSERT')),
  (SELECT NOT has_table_privilege('anon', 'public.restore_acl_probe', 'SELECT')),
  (SELECT NOT has_table_privilege('authenticated', 'public.restore_acl_probe', 'SELECT'))
")"
[[ "$catalog_checks" == "t|t|t|t|t|t|t|t|t|t" ]] || {
  echo "Restored schema/RLS/policy/trigger/function/grant checks failed: $catalog_checks" >&2
  exit 1
}

psql -X -v ON_ERROR_STOP=1 "$TARGET_URL" -c "UPDATE app_data.learning_records SET updated_at = '2000-01-01T00:00:00Z' WHERE id = 101" >/dev/null
trigger_result="$(psql -X -At -v ON_ERROR_STOP=1 "$TARGET_URL" -c "SELECT (updated_at > '2000-01-01T00:00:00Z'::timestamptz) FROM app_data.learning_records WHERE id = 101")"
[[ "$trigger_result" == "t" ]] || {
  echo "Restored update trigger did not execute as expected." >&2
  exit 1
}

reader_rows="$(psql -X -q -At -v ON_ERROR_STOP=1 "$TARGET_URL" -c "SET ROLE em_restore_reader" -c "SELECT count(*) FROM app_data.learning_records;")"
[[ "$reader_rows" == "2" ]] || {
  echo "RLS reader role did not read the expected rows: $reader_rows" >&2
  exit 1
}

echo "PASS: synthetic PostgreSQL 17 backup/restore round-trip."
echo "PASS: row contents, role, schema, index, RLS, policy, grants, function and trigger verified."
echo "No hosted Supabase project or production/learner data was accessed."
