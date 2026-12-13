#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the isolated CI PostgreSQL service}"

psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file scripts/learning-record-postgres-setup.sql
psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file scripts/learning-record-postgres-validation.sql
psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file scripts/institutional-tenancy-postgres-validation.sql
