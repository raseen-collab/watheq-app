-- ============================================================
-- وثيق — v132 (14 ديسمبر 2026، موافقة عبيد على البندين 1 و2 من مخطط وثيق)
--
-- 1) محطات تشخيص التسجيل في site_events:
--    signup_google · signup_error · onboard_view · onboard_done
--    (توقف إنشاء الحسابات من 4 ديسمبر ولم يكن ما يفرّق بين «لا أحد يحاول»
--    و«يحاولون ويفشلون»). القمع الأصلي بمحطاته الأربع كما هو.
--
-- 2) خدمة «نرفع بياناتك عنك خلال 24 ساعة»:
--    • دلو خاص setup-uploads — المسار: {office}/{request_id}/{ملف}
--    • جدول setup_requests: طلب واحد بملفاته وملاحظته وجوال التواصل.
--    • المكتب ينشئ الطلب ويقرأ طلباته فقط. الحالة يغيّرها فريق وثيق بمفتاح الخادم.
--    • لا تعديل ولا حذف من حساب المكتب. لا دوال SECURITY DEFINER جديدة.
--
-- آمن لإعادة التشغيل. لا يحذف أي بيانات.
-- ============================================================

-- ── 1) محطات التسجيل ─────────────────────────────────────────
alter table public.site_events drop constraint if exists site_events_event_check;
alter table public.site_events add constraint site_events_event_check check (event = any (array[
  'visit','demo_open','signup_view','signup_submit',
  'signup_google','signup_error','onboard_view','onboard_done'
]::text[]));

-- ── 2) طلبات رفع البيانات ───────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('setup-uploads', 'setup-uploads', false, 15728640, array[
  'image/jpeg','image/png','image/webp','image/heic','image/heif',
  'application/pdf',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.setup_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,  -- المكتب
  created_by  uuid not null default auth.uid(),
  phone       text check (phone is null or phone ~ '^05[0-9]{8}$'),
  note        text check (note is null or char_length(note) <= 2000),
  files       jsonb not null default '[]'::jsonb
              check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 10),
  status      text not null default 'new' check (status in ('new','in_progress','done','cancelled')),
  admin_note  text check (admin_note is null or char_length(admin_note) <= 1000),
  created_at  timestamptz not null default now(),
  due_at      timestamptz not null default (now() + interval '24 hours'),
  done_at     timestamptz
);
create index if not exists setup_requests_user_idx on public.setup_requests (user_id, created_at desc);
create index if not exists setup_requests_open_idx on public.setup_requests (status, due_at) where status in ('new','in_progress');

alter table public.setup_requests enable row level security;
revoke all on public.setup_requests from public, anon;
grant select, insert on public.setup_requests to authenticated;
revoke update, delete, truncate, references, trigger on public.setup_requests from authenticated;

drop policy if exists setup_requests_read on public.setup_requests;
create policy setup_requests_read on public.setup_requests for select
  using (watheq_can_read(user_id));

-- الإنشاء: من يملك إدخال بيانات المستأجرين (edit_tenants). الحالة والموعد لا يحدّدهما المتصفح.
drop policy if exists setup_requests_ins on public.setup_requests;
create policy setup_requests_ins on public.setup_requests for insert
  with check (
    watheq_perm(user_id, 'edit_tenants')
    and created_by = auth.uid()
    and status = 'new'
    and admin_note is null
    and done_at is null
    and due_at between now() + interval '23 hours' and now() + interval '25 hours'
  );

drop trigger if exists zzz_audit_iu on public.setup_requests;
create trigger zzz_audit_iu after insert or update on public.setup_requests
  for each row execute function watheq_audit('user');

-- ── 3) ملفات الطلبات في التخزين ─────────────────────────────
-- المسار {office}/{request}/{ملف}. الرفع قبل إنشاء صف الطلب (المعرّف يولَّد في المتصفح)،
-- فالرفع مشروط بصلاحية edit_tenants في المكتب فقط، والقراءة بقراءة المكتب. لا حذف من المتصفح.
drop policy if exists setup_uploads_obj_read on storage.objects;
create policy setup_uploads_obj_read on storage.objects for select to authenticated
  using (
    bucket_id = 'setup-uploads'
    and watheq_can_read(watheq_try_uuid((storage.foldername(name))[1]))
  );

drop policy if exists setup_uploads_obj_insert on storage.objects;
create policy setup_uploads_obj_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'setup-uploads'
    and watheq_try_uuid((storage.foldername(name))[2]) is not null
    and watheq_perm(watheq_try_uuid((storage.foldername(name))[1]), 'edit_tenants')
  );
