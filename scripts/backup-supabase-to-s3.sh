#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
set +x

# Production-only logical backup. This script never writes to Supabase.
readonly PROJECT_REF="fxxjainrhtdezyzbqynn"
readonly SUPABASE_ORIGIN="https://fxxjainrhtdezyzbqynn.supabase.co"
readonly S3_BUCKET="einsteinminds-r42-recovery-809379394707-us-west-2"
readonly KMS_KEY_ARN="arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c"
readonly REGION="us-west-2"
readonly KMS_PURPOSE="einsteinminds-production-backup-v1"
readonly KMS_ENV="production"
readonly PREFIX="production/supabase"

fail(){ echo "Production backup failed: $1" >&2; exit 1; }
for cmd in supabase docker node aws tar sha256sum jq git id; do command -v "$cmd" >/dev/null 2>&1 || fail "missing command: $cmd"; done
[[ "${SUPABASE_URL:-}" == "$SUPABASE_ORIGIN" ]] || fail "SUPABASE_URL does not match the pinned production project."
[[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" && -n "${SUPABASE_DB_URL:-}" ]] || fail "required Supabase secrets are missing."
[[ "${AWS_REGION:-}" == "$REGION" ]] || fail "AWS_REGION must be us-west-2."
[[ -n "${GITHUB_RUN_ID:-}" && -n "${GITHUB_SHA:-}" ]] || fail "run only from GitHub Actions."

repo="$(git rev-parse --show-toplevel)"
inventory="$repo/supabase/functions/_shared/account-data-lifecycle-inventory-v1.mjs"
storage_helper="$repo/scripts/backup-supabase-storage.mjs"
[[ -s "$inventory" && -s "$storage_helper" ]] || fail "backup scope sources are missing."

work="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/einsteinminds-production-backup.XXXXXX")"
chmod 700 "$work"
cleanup(){ unset SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL; rm -rf "$work"; }
trap cleanup EXIT
pgpass="$work/pgpass"

# Pin DB URL and keep password in a private .pgpass file, never in Docker argv.
db_meta="$(node - "$pgpass" <<'NODE'
const fs=require("node:fs"), ref="fxxjainrhtdezyzbqynn", file=process.argv[2];
try{
 const u=new URL(process.env.SUPABASE_DB_URL);
 if(!["postgres:","postgresql:"].includes(u.protocol))throw 0;
 const host=u.hostname,user=decodeURIComponent(u.username),pass=decodeURIComponent(u.password);
 const port=u.port||"5432",db=decodeURIComponent(u.pathname.replace(/^\//,""))||"postgres";
 const validDirect=host==="db."+ref+".supabase.co";
 const validPooler=host.endsWith(".pooler.supabase.com")&&user.endsWith("."+ref);
 if((!validDirect&&!validPooler)||!user||!pass||[host,user,pass,db].some(x=>/[\r\n]/.test(x)))throw 0;
 const esc=x=>x.replace(/\\/g,"\\\\").replace(/:/g,"\\:");
 fs.writeFileSync(file,[host,port,db,user,pass].map(esc).join(":")+"\n",{mode:0o600,flag:"wx"});
 process.stdout.write([host,port,user,db].join("\t"));
}catch{console.error("Database connection does not identify the pinned production project.");process.exit(1);}
NODE
)" || fail "database connection validation failed."
IFS=$'\t' read -r DB_HOST DB_PORT DB_USER DB_NAME <<< "$db_meta"
chmod 600 "$pgpass"

payload="$work/payload"
mkdir -m 700 "$payload"
node "$storage_helper" "$payload/storage-objects"

supabase db dump --remote="$SUPABASE_DB_URL" -f "$payload/roles.sql" --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f "$payload/schema.sql"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$payload/data.sql" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes" -x "storage.buckets_analytics"

# Supabase CLI excludes managed Auth/Storage schemas; preserve separate dumps.
# auth-storage-schema.sql is inspection-only, never a wholesale replay script.
docker run --rm --user "$(id -u):$(id -g)" -v "$pgpass:/run/secrets/pgpass:ro" \
  -e PGPASSFILE=/run/secrets/pgpass -e PGSSLMODE=require postgres:17-alpine \
  pg_dump --no-password --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$DB_NAME" \
  --no-owner --no-privileges --format=plain --schema-only --schema=auth --schema=storage \
  > "$payload/auth-storage-schema.sql"
docker run --rm --user "$(id -u):$(id -g)" -v "$pgpass:/run/secrets/pgpass:ro" \
  -e PGPASSFILE=/run/secrets/pgpass -e PGSSLMODE=require postgres:17-alpine \
  pg_dump --no-password --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$DB_NAME" \
  --no-owner --no-privileges --format=plain --data-only --schema=auth --schema=storage \
  > "$payload/auth-storage-data.sql"

for f in roles.sql schema.sql data.sql auth-storage-schema.sql auth-storage-data.sql; do
  [[ -s "$payload/$f" ]] || fail "required dump is empty: $f"
done
grep -Eq '^CREATE TABLE auth[.]users[[:space:]]*[(]' "$payload/auth-storage-schema.sql" || fail "Auth DDL is missing."
grep -Eq '^COPY auth[.]users[[:space:]]+[(]' "$payload/auth-storage-data.sql" || fail "Auth user rows are missing."
grep -Eq '^COPY storage[.]buckets[[:space:]]+[(]' "$payload/auth-storage-data.sql" || fail "Storage bucket rows are missing."
grep -Eq '^COPY storage[.]objects[[:space:]]+[(]' "$payload/auth-storage-data.sql" || fail "Storage object rows are missing."

# Repository sources are provenance only; they may differ from deployed bundles.
cp "$inventory" "$payload/account-data-lifecycle-inventory-v1.mjs"
mkdir -m 700 "$payload/repository-supabase-functions" "$payload/repository-supabase-migrations"
cp -R "$repo/supabase/functions/." "$payload/repository-supabase-functions/"
cp -R "$repo/supabase/migrations/." "$payload/repository-supabase-migrations/"
{
  echo "repository=HamUniversal/Einsteinminds"
  echo "commit=$GITHUB_SHA"
  echo "captured_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "supabase_project=$PROJECT_REF"
  echo "edge_function_scope=repository source only; not a provider read-back of deployed bundles"
  echo "excluded=project secrets, Auth provider settings, SMTP, Realtime/cron/Vault configuration, DNS, Hostinger files/runtime settings and external provider state"
} > "$payload/SOURCE_PROVENANCE.txt"
cat > "$payload/BACKUP_SCOPE.txt" <<'EOF'
Einstein Minds production Supabase logical recovery package.
Includes custom roles, application schema/data, separate PostgreSQL 17 Auth/Storage schema and data artifacts, Storage bucket/object inventory and downloaded object bytes with SHA-256, lifecycle inventory and repository source/migration snapshots at the recorded Git commit.
AUTH AND SESSION DATA IS HIGHLY SENSITIVE. Restrict access to encrypted objects and any restored copies.
auth-storage-schema.sql is inspection evidence, not a replay script; never replay managed Auth/Storage DDL wholesale.
repository-supabase-functions is a Git source snapshot, not proof of parity with deployed Edge Function bundles.
Excluded: Supabase project secrets/API keys, Auth provider/SMTP settings, Realtime/cron/Vault settings, DNS/domains/SSL, Hostinger files/runtime state and external processor records.
Upload integrity is not proof of successful complete platform restore.
EOF
(
 cd "$payload"
 find . -type f ! -name PACKAGE_SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > PACKAGE_SHA256SUMS
 sha256sum -c PACKAGE_SHA256SUMS
)
tar -czf "$work/production-supabase-backup.tar.gz" -C "$work" payload
[[ -s "$work/production-supabase-backup.tar.gz" ]] || fail "archive is empty."

aws kms generate-data-key --key-id "$KMS_KEY_ARN" --key-spec AES_256 \
  --encryption-context Purpose="$KMS_PURPOSE",Environment="$KMS_ENV" --output json > "$work/kms-data-key.json"
chmod 600 "$work/kms-data-key.json"
encrypted="$work/backup.tar.gz.enc"
metadata="$work/backup.tar.gz.enc.meta.json"
node "$repo/scripts/encrypt-backup-package.mjs" "$work/production-supabase-backup.tar.gz" \
  "$work/kms-data-key.json" "$encrypted" "$metadata"
rm -f "$work/kms-data-key.json" "$work/production-supabase-backup.tar.gz"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
key_prefix="$PREFIX/$stamp-run-$GITHUB_RUN_ID"
object_key="$key_prefix/production-supabase-backup.tar.gz.enc"
metadata_key="$key_prefix/production-supabase-backup.tar.gz.enc.meta.json"

# Bucket default Object Lock applies COMPLIANCE retention to each new version.
aws s3api put-object --bucket "$S3_BUCKET" --key "$object_key" --body "$encrypted" \
  --server-side-encryption aws:kms --ssekms-key-id "$KMS_KEY_ARN" \
  --content-type application/octet-stream --output json > "$work/put.json"
version="$(jq -er '.VersionId | select(type=="string" and length>0)' "$work/put.json")"
aws s3api put-object --bucket "$S3_BUCKET" --key "$metadata_key" --body "$metadata" \
  --server-side-encryption aws:kms --ssekms-key-id "$KMS_KEY_ARN" \
  --content-type application/json --output json > "$work/put-meta.json"
meta_version="$(jq -er '.VersionId | select(type=="string" and length>0)' "$work/put-meta.json")"

aws s3api head-object --bucket "$S3_BUCKET" --key "$object_key" --version-id "$version" > "$work/head.json"
aws s3api get-object-retention --bucket "$S3_BUCKET" --key "$object_key" --version-id "$version" > "$work/retention.json"
aws s3api head-object --bucket "$S3_BUCKET" --key "$metadata_key" --version-id "$meta_version" > "$work/head-meta.json"
aws s3api get-object-retention --bucket "$S3_BUCKET" --key "$metadata_key" --version-id "$meta_version" > "$work/retention-meta.json"
for head in "$work/head.json" "$work/head-meta.json"; do
  jq -e --arg kms "$KMS_KEY_ARN" '.ServerSideEncryption=="aws:kms" and .SSEKMSKeyId==$kms and .ObjectLockMode=="COMPLIANCE" and (.ObjectLockRetainUntilDate|type=="string")' "$head" >/dev/null || fail "SSE-KMS/Object Lock read-back failed."
done
for ret in "$work/retention.json" "$work/retention-meta.json"; do
  jq -e '.Retention.Mode=="COMPLIANCE" and (.Retention.RetainUntilDate|type=="string")' "$ret" >/dev/null || fail "Compliance retention verification failed."
done

aws s3api get-object --bucket "$S3_BUCKET" --key "$object_key" --version-id "$version" "$work/readback.enc" >/dev/null
aws s3api get-object --bucket "$S3_BUCKET" --key "$metadata_key" --version-id "$meta_version" "$work/readback.meta.json" >/dev/null
cmp -s "$metadata" "$work/readback.meta.json" || fail "metadata sidecar differs after read-back."
local_hash="$(sha256sum "$encrypted" | awk '{print $1}')"
remote_hash="$(sha256sum "$work/readback.enc" | awk '{print $1}')"
[[ "$local_hash" == "$remote_hash" ]] || fail "encrypted package differs after S3 read-back."

wrapped_key="$(jq -er '.kmsEncryptedDataKey' "$work/readback.meta.json")"
printf '%s' "$wrapped_key" | base64 --decode > "$work/wrapped-data-key.bin"
aws kms decrypt --key-id "$KMS_KEY_ARN" --ciphertext-blob "fileb://$work/wrapped-data-key.bin" \
  --encryption-context Purpose="$KMS_PURPOSE",Environment="$KMS_ENV" --output json > "$work/kms-decrypted-key.json"
chmod 600 "$work/kms-decrypted-key.json"
node "$repo/scripts/decrypt-backup-package.mjs" "$work/readback.enc" "$work/readback.meta.json" \
  "$work/kms-decrypted-key.json" "$work/verified.tar.gz"
tar -tzf "$work/verified.tar.gz" > "$work/archive-list.txt"
grep -q 'payload/auth-storage-data.sql' "$work/archive-list.txt" || fail "Auth data missing from decrypted package."
grep -q 'payload/storage-objects/MANIFEST.json' "$work/archive-list.txt" || fail "Storage manifest missing from decrypted package."
grep -q 'payload/BACKUP_SCOPE.txt' "$work/archive-list.txt" || fail "scope manifest missing from decrypted package."

retained="$(jq -r '.Retention.RetainUntilDate' "$work/retention.json")"
hash="$(jq -r '.encryptedSha256' "$work/readback.meta.json")"
bytes="$(jq -r '.encryptedBytes' "$work/readback.meta.json")"
{
 echo "## Production Supabase encrypted backup — verified"
 echo
 echo "- Project: \`$PROJECT_REF\`"
 echo "- S3 object: \`s3://$S3_BUCKET/$object_key\`"
 echo "- Version ID: \`$version\`"
 echo "- Metadata version ID: \`$meta_version\`"
 echo "- Encrypted bytes: \`$bytes\`"
 echo "- Ciphertext SHA-256: \`$hash\`"
 echo "- KMS key: \`$KMS_KEY_ARN\`"
 echo "- Object Lock: \`COMPLIANCE\`"
 echo "- Retain until (UTC): \`$retained\`"
 echo "- Read-back: byte hash PASS; KMS decrypt PASS; GZIP archive listing PASS."
 echo
 echo "**Limit:** upload integrity is not a complete hosted platform restore rehearsal."
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "Production encrypted backup uploaded and independently verified."
echo "S3 key: $object_key"
echo "Version: $version"
echo "Compliance retain-until: $retained"
