drop policy if exists "r42_staging_callback_upload_once" on storage.objects;
drop policy if exists "r42_staging_callback_delete_once" on storage.objects;
drop policy if exists "r42_staging_callback_select_once" on storage.objects;
update storage.buckets set public=false, allowed_mime_types=array[]::text[], file_size_limit=1 where id='r42-staging-callback';
drop extension if exists http;