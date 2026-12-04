#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Restore an application-database logical backup into either a NEW, EMPTY
# hosted Supabase project or an explicitly confirmed dedicated local Supabase
# rehearsal container. This intentionally refuses the existing Einstein Minds
# production and staging projects. It does not restore Auth, Storage, Edge
# Functions, secrets, project settings, DNS or Hostinger assets.

command -v psql >/dev/null 2>&1 || { echo "psql is required." >&2; exit 1; }
command -v pg_isready >/dev/null 2>&1 || { echo "pg_isready is required." >&2; exit 1; }

backup_dir="${BACKUP_DIR:-}"
if [[ -z "$backup_dir" ]]; then
  printf "Backup directory path: "
  IFS= read -r backup_dir
fi
[[ -d "$backup_dir" ]] || { echo "Backup directory does not exist." >&2; exit 1; }

for file in roles.sql schema.sql data.sql BACKUP_SCOPE.txt SHA256SUMS; do
  [[ -s "$backup_dir/$file" ]] || { echo "Missing or empty backup file: $file" >&2; exit 1; }
done

(
  cd "$backup_dir"
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -c SHA256SUMS
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c SHA256SUMS
  else
    echo "shasum or sha256sum is required to verify the backup." >&2
    exit 1
  fi
)

target_url="${RESTORE_TARGET_DATABASE_URL:-}"
if [[ -z "$target_url" ]]; then
  printf "New Supabase project's Session Pooler connection string (input hidden): "
  IFS= read -r -s target_url
  printf "\n"
fi
[[ "$target_url" == postgres://* || "$target_url" == postgresql://* ]] || {
  echo "A PostgreSQL connection string is required." >&2
  exit 1
}

url_without_scheme="${target_url#*://}"
url_authority="${url_without_scheme%%/*}"
url_userinfo="${url_authority%@*}"
url_host_port="${url_authority#*@}"
url_host="${url_host_port%%:*}"
url_port="5432"
if [[ "$url_host_port" == *:* ]]; then
  url_port="${url_host_port##*:}"
fi
url_user="${url_userinfo%%:*}"
url_database="${url_without_scheme#*/}"
url_database="${url_database%%\?*}"

local_supabase_mode=false
synthetic_local_mode=false
if [[ "${RESTORE_TEST_ALLOW_LOCAL:-0}" == "1" && "${RESTORE_LOCAL_SUPABASE:-0}" == "1" ]]; then
  echo "Synthetic test mode and real local Supabase mode cannot be combined." >&2
  exit 1
fi

if [[ "${RESTORE_TEST_ALLOW_LOCAL:-0}" == "1" ]]; then
  # CI-only synthetic PostgreSQL round-trip. This bypasses the interactive
  # confirmation only for loopback test servers.
  [[ "$url_host" == "127.0.0.1" || "$url_host" == "localhost" ]] || {
    echo "Synthetic test mode only accepts localhost or 127.0.0.1." >&2
    exit 1
  }
  synthetic_local_mode=true
  target_ref="local-test"
elif [[ "${RESTORE_LOCAL_SUPABASE:-0}" == "1" ]]; then
  # Explicit, confirmation-gated restore into the dedicated local Supabase
  # database when this helper is run INSIDE its postgres Docker container.
  [[ "$url_host" == "127.0.0.1" && "$url_port" == "5432" && "$url_database" == "postgres" ]] || {
    echo "Local Supabase mode only accepts 127.0.0.1:5432/postgres from inside the local database container." >&2
    exit 1
  }
  local_supabase_mode=true
  target_ref="local-supabase-r42"
else
  if [[ "$url_host" =~ ^db\.([a-z0-9]+)\.supabase\.(co|com)$ ]]; then
    target_ref="${BASH_REMATCH[1]}"
  elif [[ "$url_host" == *.pooler.supabase.com && "$url_user" =~ ^postgres\.([a-z0-9]+)$ ]]; then
    target_ref="${BASH_REMATCH[1]}"
  else
    echo "Could not identify a standard Supabase direct or Session Pooler project ref; refusing restore." >&2
    exit 1
  fi

  [[ "$target_ref" != "fxxjainrhtdezyzbqynn" ]] || {
    echo "Refusing to restore over the Einstein Minds PRODUCTION project." >&2
    exit 1
  }
  [[ "$target_ref" != "ndbqwonnbxhrcgzhnulb" ]] || {
    echo "Refusing to restore over the existing Einstein Minds STAGING project." >&2
    exit 1
  }

  supplied_ref="${RESTORE_TARGET_PROJECT_REF:-}"
  if [[ -z "$supplied_ref" ]]; then
    printf "Confirm the NEW target project's ref (%s): " "$target_ref"
    IFS= read -r supplied_ref
  fi
  [[ "$supplied_ref" == "$target_ref" ]] || {
    echo "The confirmed project ref does not match the connection string." >&2
    exit 1
  }
fi

pg_isready -d "$target_url" -q || {
  echo "The restore target is not reachable." >&2
  exit 1
}

# Refuse to overwrite an existing application schema. This is a guardrail,
# not a substitute for choosing a newly created disposable project.
existing_objects="$(psql -X -q -At -v ON_ERROR_STOP=1 "$target_url" -c "
SELECT count(*)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r','p','v','m','S','f')
")"
[[ "$existing_objects" == "0" ]] || {
  echo "Target public schema is not empty ($existing_objects objects); refusing restore." >&2
  exit 1
}

if [[ "$synthetic_local_mode" != "true" ]]; then
  if [[ "$local_supabase_mode" == "true" ]]; then
    required_confirmation="RESTORE-LOCAL-EINSTEINMINDS-R42"
    printf "This will import the staging backup into the dedicated LOCAL Supabase container. Type %s to continue: " "$required_confirmation"
  else
    required_confirmation="RESTORE-$target_ref"
    printf "This will load SQL into the NEW project %s. Type %s to continue: " "$target_ref" "$required_confirmation"
  fi
  IFS= read -r confirmation
  [[ "$confirmation" == "$required_confirmation" ]] || {
    echo "Confirmation did not match; no restore was run." >&2
    exit 1
  }
fi

echo "Restoring roles, schema and data in one transaction..."
psql -X \
  --single-transaction \
  --set ON_ERROR_STOP=1 \
  --file "$backup_dir/roles.sql" \
  --command 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;' \
  --file "$backup_dir/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$backup_dir/data.sql" \
  --dbname "$target_url"

summary="$(psql -X -q -At -F '|' -v ON_ERROR_STOP=1 "$target_url" -c "
SELECT
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','extensions','graphql_public','realtime','vault','supabase_migrations','supabase_functions')
      AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p')),
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','extensions','graphql_public','realtime','vault','supabase_migrations','supabase_functions')
      AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p') AND c.relrowsecurity),
  (SELECT count(*) FROM pg_policies
    WHERE schemaname NOT IN ('pg_catalog','information_schema','auth','storage','extensions','graphql_public','realtime','vault','supabase_migrations','supabase_functions'))
")"
echo "Restore completed. Public tables | RLS-enabled tables | RLS policies: $summary"
echo "This is an application-database restore only. Auth, Storage objects, Edge Functions, secrets, settings and hosting files require separate recovery procedures."
