-- ============================================================
-- وثيق — v134: «مستندات العقار» (14 ديسمبر 2026)
-- مكان لكل عقار (لا لكل مستأجر) يحفظ مستنداته: صك الملكية، عقد الإدارة مع المالك،
-- المخططات، رخصة البناء، شهادة الدفاع المدني، وثيقة التأمين، أخرى.
--
-- التصميم (على نمط v106 ملفات المستأجر):
--   • دلو خاص property-docs (غير عام) — PDF والصور فقط، حتى 10MB.
--     المسار: {office}/{property_id}/{وقت}-{عشوائي}.{امتداد}
--   • جدول property_docs: النوع، العنوان العربي، تاريخ انتهاء (معلومة فقط — لا تنبيهات)،
--     من رفع ومتى.
--   • القراءة: watheq_can_read للمكتب. الرفع وتغيير الاسم والأرشفة: صلاحية «edit_tenants»
--     (إضافة وتعديل الوحدات) كملفات المستأجر.
--   • الموظف المقيَّد بعقارات: سياسة zz_scope المقيِّدة (watheq_prop_ok) + مشغّل zz_scope_guard('prop').
--   • لا حذف من التطبيق: «حذف» = أرشفة (archived_at) والملف يبقى، فالتراجع ممكن دائمًا.
--     حذف الصفوف لا يحدث إلا بالتسلسل عند حذف العقار أو بمفتاح الخدمة عند حذف الحساب.
--   • التعديل محصور في أعمدة: العنوان والنوع وتاريخ الانتهاء والأرشفة (صلاحيات أعمدة + حارس).
--   • حارس الإدراج والتعديل يتحقق أن العقار من نفس المكتب — SECURITY INVOKER (لا يحتاج صلاحية أعلى):
--     يقرأ properties بصلاحية المستخدم نفسه.
--   • سجل التدقيق watheq_audit('user') على الإدراج والتعديل والحذف.
--   • anon لا يأخذ شيئًا.
-- آمن لإعادة التشغيل. لا يحذف أي جدول ولا أي بيانات.
-- ============================================================

-- 1) الدلو
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('property-docs', 'property-docs', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2) الجدول
create table if not exists public.property_docs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,   -- المكتب (صاحب الحساب)
  property_id uuid not null references public.properties(id) on delete cascade,
  doc_type    text not null default 'other'
              check (doc_type in ('deed', 'mgmt_contract', 'plans', 'building_permit', 'civil_defense', 'insurance', 'other')),
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  path        text not null unique,
  mime        text check (mime is null or mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size        integer check (size is null or size between 0 and 10485760),
  expires_on  date,
  uploaded_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid
);
create index if not exists property_docs_prop_idx on public.property_docs (property_id, created_at);
create index if not exists property_docs_user_idx on public.property_docs (user_id);

alter table public.property_docs enable row level security;

revoke all on public.property_docs from public, anon;
grant select, insert on public.property_docs to authenticated;
-- الصلاحيات الافتراضية في Supabase تعطي authenticated كل شيء — نسحب ما لا نحتاجه،
-- ونعيد التعديل على الأعمدة الأربعة وحدها
revoke update, delete, truncate, references, trigger on public.property_docs from authenticated;
grant update (title, doc_type, expires_on, archived_at) on public.property_docs to authenticated;

drop policy if exists property_docs_read on public.property_docs;
create policy property_docs_read on public.property_docs
  for select to authenticated
  using (
    watheq_can_read(user_id)
    and exists (select 1 from public.properties p where p.id = property_docs.property_id and p.user_id = property_docs.user_id)
  );

drop policy if exists property_docs_insert on public.property_docs;
create policy property_docs_insert on public.property_docs
  for insert to authenticated
  with check (
    watheq_perm(user_id, 'edit_tenants')
    and uploaded_by = auth.uid()
    and archived_at is null
    and path like user_id::text || '/' || property_id::text || '/%'
    and exists (select 1 from public.properties p where p.id = property_docs.property_id and p.user_id = property_docs.user_id)
  );

drop policy if exists property_docs_update on public.property_docs;
create policy property_docs_update on public.property_docs
  for update to authenticated
  using (watheq_perm(user_id, 'edit_tenants'))
  with check (
    watheq_perm(user_id, 'edit_tenants')
    and exists (select 1 from public.properties p where p.id = property_docs.property_id and p.user_id = property_docs.user_id)
  );

-- لا سياسة حذف: الحذف من التطبيق أرشفة
drop policy if exists zz_scope on public.property_docs;
create policy zz_scope on public.property_docs as restrictive for all to authenticated
  using (watheq_prop_ok(user_id, property_id)) with check (watheq_prop_ok(user_id, property_id));

-- 3) الحارس: العقار من نفس المكتب، والأعمدة الثابتة لا تتغيّر
create or replace function public.watheq_property_doc_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.title := btrim(regexp_replace(coalesce(new.title, ''), '\s+', ' ', 'g'));
  if tg_op = 'INSERT' then
    new.uploaded_by := coalesce(auth.uid(), new.uploaded_by);
    new.created_at := now();
    new.archived_at := null; new.archived_by := null;
    if not exists (select 1 from public.properties p where p.id = new.property_id and p.user_id = new.user_id) then
      raise exception 'العقار غير موجود في هذا المكتب' using errcode = 'P0001';
    end if;
    if new.path not like new.user_id::text || '/' || new.property_id::text || '/%' then
      raise exception 'مسار الملف لا يطابق العقار' using errcode = 'P0001';
    end if;
  else
    if new.user_id <> old.user_id or new.property_id <> old.property_id or new.path <> old.path
       or new.mime is distinct from old.mime or new.size is distinct from old.size then
      raise exception 'لا يُنقل المستند لعقار أو مكتب آخر ولا يُستبدل ملفه' using errcode = 'P0001';
    end if;
    new.uploaded_by := old.uploaded_by; new.created_at := old.created_at;
    if new.archived_at is null then new.archived_by := null;
    elsif old.archived_at is null then new.archived_at := now(); new.archived_by := auth.uid();
    else new.archived_at := old.archived_at; new.archived_by := old.archived_by; end if;
  end if;
  return new;
end $$;
revoke all on function public.watheq_property_doc_guard() from public, anon, authenticated;

drop trigger if exists property_docs_guard on public.property_docs;
create trigger property_docs_guard before insert or update on public.property_docs
  for each row execute function public.watheq_property_doc_guard();
drop trigger if exists zz_scope_guard on public.property_docs;
create trigger zz_scope_guard before insert or update or delete on public.property_docs
  for each row execute function watheq_scope_guard('prop');
drop trigger if exists zzz_audit_iu on public.property_docs;
create trigger zzz_audit_iu after insert or update on public.property_docs
  for each row execute function watheq_audit('user');
drop trigger if exists zzz_audit_d on public.property_docs;
create trigger zzz_audit_d before delete on public.property_docs
  for each row execute function watheq_audit('user');

-- 4) سياسات التخزين — نفس الشروط على المسار {office}/{property}/{ملف}
drop policy if exists property_docs_obj_read on storage.objects;
create policy property_docs_obj_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'property-docs'
    and watheq_can_read(watheq_try_uuid((storage.foldername(name))[1]))
    and watheq_prop_ok(watheq_try_uuid((storage.foldername(name))[1]), watheq_try_uuid((storage.foldername(name))[2]))
    and exists (select 1 from public.properties p
                where p.id = watheq_try_uuid((storage.foldername(objects.name))[2])
                  and p.user_id = watheq_try_uuid((storage.foldername(objects.name))[1]))
  );

drop policy if exists property_docs_obj_insert on storage.objects;
create policy property_docs_obj_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'property-docs'
    and array_length(storage.foldername(name), 1) = 2
    and watheq_perm(watheq_try_uuid((storage.foldername(name))[1]), 'edit_tenants')
    and watheq_prop_ok(watheq_try_uuid((storage.foldername(name))[1]), watheq_try_uuid((storage.foldername(name))[2]))
    and exists (select 1 from public.properties p
                where p.id = watheq_try_uuid((storage.foldername(objects.name))[2])
                  and p.user_id = watheq_try_uuid((storage.foldername(objects.name))[1]))
  );

-- الحذف للتنظيف فقط: ملف رُفع ثم فشل تسجيل صفّه. ملف له صفّ (ظاهر أو مؤرشف) لا يُحذف.
drop policy if exists property_docs_obj_delete on storage.objects;
create policy property_docs_obj_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'property-docs'
    and watheq_perm(watheq_try_uuid((storage.foldername(name))[1]), 'edit_tenants')
    and watheq_prop_ok(watheq_try_uuid((storage.foldername(name))[1]), watheq_try_uuid((storage.foldername(name))[2]))
    and exists (select 1 from public.properties p
                where p.id = watheq_try_uuid((storage.foldername(objects.name))[2])
                  and p.user_id = watheq_try_uuid((storage.foldername(objects.name))[1]))
    and not exists (select 1 from public.property_docs d where d.path = objects.name)
  );
