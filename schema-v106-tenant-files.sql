-- ============================================================
-- وثيق — v106: مستندات وصور ملف المستأجر (3 ديسمبر 2026)
-- طلب مكتب الأولى: رفع أي مستند أو صورة في ملف المستأجر
-- (صورة الهوية، العقد الموقّع، صور الوحدة عند التسليم، إيصالات…).
--
-- التصميم:
--   • دلو خاص tenant-files (غير عام) — المسار: {office}/{tenant_id}/{ملف}
--   • جدول tenant_files يحفظ الاسم الأصلي (العربي) والحجم والنوع ومن رفع.
--     مفاتيح التخزين لا تقبل العربية بأمان، فالاسم يُحفظ هنا لا في المسار.
--   • القراءة: كل من يقرأ المكتب (watheq_can_read) ويرى المستأجر نفسه
--     — سياسات tenants (ومنها zz_scope للموظف المقيّد بعقارات) تُطبَّق
--     داخل الاستعلام الفرعي لأن السياسات تعمل بصلاحية المستخدم.
--   • الرفع والحذف: صلاحية «تعديل بيانات المستأجرين» (edit_tenants).
--   • لا تعديل على الصف (لا UPDATE) — يُحذف ويُرفع من جديد.
--   • لا دوال SECURITY DEFINER جديدة.
-- آمن لإعادة التشغيل. لا يحذف أي بيانات.
-- ============================================================

-- 1) الدلو
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-files', 'tenant-files', false, 10485760, array[
  'image/jpeg','image/png','image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2) الجدول
create table if not exists public.tenant_files (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,                       -- المكتب (صاحب الحساب)
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  path        text not null unique,
  name        text not null check (char_length(name) between 1 and 200),
  mime        text,
  size        integer check (size is null or size between 0 and 10485760),
  uploaded_by uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists tenant_files_tenant_idx on public.tenant_files (tenant_id, created_at);

alter table public.tenant_files enable row level security;

revoke all on public.tenant_files from public, anon;
grant select, insert, delete on public.tenant_files to authenticated;
-- الصلاحيات الافتراضية في Supabase تعطي authenticated كل شيء — نسحب ما لا نحتاجه
revoke update, truncate, references, trigger on public.tenant_files from authenticated;

drop policy if exists tenant_files_read on public.tenant_files;
create policy tenant_files_read on public.tenant_files
  for select to authenticated
  using (
    watheq_can_read(user_id)
    and exists (select 1 from public.tenants t
                join public.properties p on p.id = t.property_id
                where t.id = tenant_files.tenant_id and p.user_id = tenant_files.user_id)
  );

drop policy if exists tenant_files_insert on public.tenant_files;
create policy tenant_files_insert on public.tenant_files
  for insert to authenticated
  with check (
    watheq_perm(user_id, 'edit_tenants')
    and uploaded_by = auth.uid()
    and path like user_id::text || '/' || tenant_id::text || '/%'
    and exists (select 1 from public.tenants t
                join public.properties p on p.id = t.property_id
                where t.id = tenant_files.tenant_id and p.user_id = tenant_files.user_id)
  );

drop policy if exists tenant_files_delete on public.tenant_files;
create policy tenant_files_delete on public.tenant_files
  for delete to authenticated
  using (
    watheq_perm(user_id, 'edit_tenants')
    and exists (select 1 from public.tenants t
                join public.properties p on p.id = t.property_id
                where t.id = tenant_files.tenant_id and p.user_id = tenant_files.user_id)
  );

-- 3) سياسات التخزين — نفس الشروط على المسار {office}/{tenant}/…
drop policy if exists tenant_files_obj_read on storage.objects;
create policy tenant_files_obj_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tenant-files'
    and watheq_can_read(watheq_try_uuid((storage.foldername(name))[1]))
    and exists (select 1 from public.tenants t
                join public.properties p on p.id = t.property_id
                where t.id = watheq_try_uuid((storage.foldername(objects.name))[2])
                  and p.user_id = watheq_try_uuid((storage.foldername(objects.name))[1]))
  );

drop policy if exists tenant_files_obj_insert on storage.objects;
create policy tenant_files_obj_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tenant-files'
    and watheq_perm(watheq_try_uuid((storage.foldername(name))[1]), 'edit_tenants')
    and exists (select 1 from public.tenants t
                join public.properties p on p.id = t.property_id
                where t.id = watheq_try_uuid((storage.foldername(objects.name))[2])
                  and p.user_id = watheq_try_uuid((storage.foldername(objects.name))[1]))
  );

drop policy if exists tenant_files_obj_delete on storage.objects;
create policy tenant_files_obj_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'tenant-files'
    and watheq_perm(watheq_try_uuid((storage.foldername(name))[1]), 'edit_tenants')
    and exists (select 1 from public.tenants t
                join public.properties p on p.id = t.property_id
                where t.id = watheq_try_uuid((storage.foldername(objects.name))[2])
                  and p.user_id = watheq_try_uuid((storage.foldername(objects.name))[1]))
  );
