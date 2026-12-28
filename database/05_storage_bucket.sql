-- ABLE Heat Engineering — Supabase Storage Bucket & RLS Setup
-- Run this once in your Supabase SQL Editor to enable private file uploads
-- for voucher attachments, expense receipts, imports, bank statements, and GSTR-2B JSON.

insert into storage.buckets (id, name, public, file_size_limit)
values ('app-files', 'app-files', false, 10485760)
on conflict (id) do update
set
  public = false,
  file_size_limit = 10485760;

-- Drop old policies if re-running this script
drop policy if exists "app_files_select_own_or_team" on storage.objects;
drop policy if exists "app_files_insert_own" on storage.objects;
drop policy if exists "app_files_update_own" on storage.objects;
drop policy if exists "app_files_delete_own" on storage.objects;

-- Helper check: true when the object owner folder matches the current user
-- or belongs to a workspace the current authenticated user is a member of.
create policy "app_files_select_own_or_team"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'app-files'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or (
      (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and public.can_access_workspace(
        ((storage.foldername(name))[1])::uuid,
        array['OWNER','ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER']
      )
    )
  )
);

-- Allow any authenticated user to upload into their own top-level folder (<auth.uid()>/...)
create policy "app_files_insert_own"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'app-files'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Allow users to update only files inside their own folder
create policy "app_files_update_own"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'app-files'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'app-files'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Allow users to delete files inside their own folder
create policy "app_files_delete_own"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'app-files'
  and (storage.foldername(name))[1] = auth.uid()::text
);
