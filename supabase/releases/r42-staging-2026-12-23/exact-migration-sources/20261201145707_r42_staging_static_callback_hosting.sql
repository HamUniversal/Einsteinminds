insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('r42-staging-callback', 'r42-staging-callback', true, 200000, array['text/html'])
on conflict (id) do update
set name = excluded.name,
    public = true,
    file_size_limit = 200000,
    allowed_mime_types = array['text/html'];

create policy "r42_staging_callback_upload_once"
on storage.objects
for insert
to anon
with check (bucket_id = 'r42-staging-callback' and name = 'index.html');

create extension http with schema extensions;