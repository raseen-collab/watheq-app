-- schema-v133 — «رابط الفني» + صور في طلب صيانة المستأجر (14 ديسمبر 2026)
--
-- أ) رابط عام لطلب صيانة واحد يُرسل للفني (بلا حساب): يرى المشكلة والعقار والوحدة والمدينة
--    واسم المكتب وجواله فقط، ويرفع صور «قبل» و«بعد»، ويضغط «تم الإنجاز».
--    الإنجاز يمرّ بالانتقال نفسه الذي يستعمله المكتب (watheq_request_transition) فيُسجَّل
--    في سجل الطلب «أُنجز — الفني عبر الرابط» ويراه المستأجر في صفحته كأي إنجاز.
--    الرابط: رابط نشط واحد لكل طلب · ينتهي بعد 14 يومًا (1–30) أو عند إغلاق الطلب ·
--    يُلغى بضغطة ويُعاد (تراجع) · يتوقف بعد الإنجاز به.
-- ب) صور المستأجر: دالة إرسال الطلب ترجع معرّفه ليرفع المسار (بمفتاح الخدمة) حتى 3 صور «قبل».
--
-- الأمان: الصفحات العامة تمرّ بمسارات الخادم بمفتاح الخدمة؛ anon لا يملك شيئًا هنا.
-- الرمز 64 خانة hex عشوائية (gen_random_bytes(32)) — يُبحث بالمساواة على فهرس فريد.
-- كل دالة SECURITY DEFINER تثبّت search_path وتُسحب من public وanon ثم تُمنح لمن يحتاجها فقط.
-- لا حذف لأي جدول ولا بيانات. الملف آمن للتشغيل أكثر من مرة.

-- ── 1) جدول روابط الفني ──────────────────────────────────────
create table if not exists public.maintenance_tech_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null references public.tenant_requests(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  show_tenant_phone boolean not null default false,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  used_at timestamptz,
  tech_note text check (tech_note is null or char_length(tech_note) <= 500),
  views int not null default 0,
  last_seen_at timestamptz,
  upload_count int not null default 0,
  upload_window_at timestamptz,
  upload_window_count int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists maintenance_tech_links_req_idx on public.maintenance_tech_links (request_id, created_at desc);
create index if not exists maintenance_tech_links_user_idx on public.maintenance_tech_links (user_id, created_at desc);
-- رابط نشط واحد لكل طلب (المنتهي زمنيًّا يُلغى عند إنشاء غيره)
create unique index if not exists maintenance_tech_links_one_active
  on public.maintenance_tech_links (request_id) where revoked_at is null and used_at is null;

alter table public.maintenance_tech_links enable row level security;
drop policy if exists tech_links_read on public.maintenance_tech_links;
create policy tech_links_read on public.maintenance_tech_links for select
  using (watheq_can_read(user_id));
drop policy if exists zz_scope on public.maintenance_tech_links;
create policy zz_scope on public.maintenance_tech_links as restrictive for all
  using (watheq_prop_ok(user_id, property_id)) with check (watheq_prop_ok(user_id, property_id));
-- لا سياسة إدراج ولا تعديل ولا حذف: كل كتابة عبر الدوال أدناه، والصف يبقى أثرًا (لا حذف)
revoke all on public.maintenance_tech_links from public, anon, authenticated;
grant select on public.maintenance_tech_links to authenticated;

drop trigger if exists zz_entitlement_guard on public.maintenance_tech_links;
create trigger zz_entitlement_guard before insert or update on public.maintenance_tech_links
  for each row execute function watheq_entitlement_guard('property');
drop trigger if exists zz_scope_guard on public.maintenance_tech_links;
create trigger zz_scope_guard before insert or update or delete on public.maintenance_tech_links
  for each row execute function watheq_scope_guard('prop');
drop trigger if exists zzz_audit_iu on public.maintenance_tech_links;
create trigger zzz_audit_iu after insert or update on public.maintenance_tech_links
  for each row execute function watheq_audit('user');

-- ── 2) الانتقال المشترك لحالة الطلب ────────────────────────────
-- ما كان داخل watheq_tenant_request_set_status حرفيًّا (التحقق من الحالة والملاحظة والتحديث
-- وسطر السجل) صار هنا، ويستدعيه المكتب والفني معًا — لا انتقال ثانٍ. داخلية: لا يستدعيها أحد مباشرة.
create or replace function public.watheq_request_transition(p_request uuid, p_status text, p_note text,
  p_actor uuid, p_extra jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r tenant_requests%rowtype; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into r from tenant_requests where id = p_request for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if p_status is null or p_status not in ('new', 'in_progress', 'done', 'rejected') then raise exception 'حالة غير معروفة'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'الملاحظة أطول من المسموح'; end if;
  if p_status = 'rejected' and nt is null and r.manager_note is null then raise exception 'اكتب سبب الرفض — يظهر للمستأجر'; end if;
  update tenant_requests set status = p_status, manager_note = coalesce(nt, manager_note), updated_at = now(),
         closed_at = case when p_status in ('done', 'rejected') then coalesce(closed_at, now()) else null end
   where id = r.id;
  -- (v133) إغلاق الطلب يوقف رابط الفني النشط (إعادة فتحه لا تعيده تلقائيًّا — «تراجع» أو رابط جديد)
  if p_status in ('done', 'rejected') then
    update maintenance_tech_links set revoked_at = now()
     where request_id = r.id and revoked_at is null and used_at is null;
  end if;
  insert into tenant_portal_audit (user_id, property_id, tenant_id, actor, action, detail)
  values (r.user_id, r.property_id, r.tenant_id, p_actor, 'request_status',
          coalesce(p_extra, '{}'::jsonb)
          || jsonb_build_object('request_id', r.id, 'from', r.status, 'to', p_status, 'note', nt));
  return jsonb_build_object('id', r.id, 'status', p_status, 'manager_note', coalesce(nt, r.manager_note));
end $$;
revoke all on function public.watheq_request_transition(uuid, text, text, uuid, jsonb) from public, anon, authenticated;

-- دالة المكتب كما هي (نفس الصلاحية ونفس الرسائل) — تستدعي الانتقال المشترك
create or replace function public.watheq_tenant_request_set_status(p_request uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r tenant_requests%rowtype; office uuid;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into r from tenant_requests where id = p_request for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  select user_id into office from properties where id = r.property_id;
  if office is null or office is distinct from r.user_id
     or not (watheq_perm(office, 'edit_units') or watheq_perm(office, 'record_payments')) then raise exception 'not authorized'; end if;
  return watheq_request_transition(r.id, p_status, p_note, auth.uid(), '{}'::jsonb);
end $$;
revoke all on function public.watheq_tenant_request_set_status(uuid, text, text) from public, anon;
grant execute on function public.watheq_tenant_request_set_status(uuid, text, text) to authenticated, service_role;

-- ── 3) حالة الرابط (داخلية) ───────────────────────────────────
-- الترتيب: مستعمل ← طلب مغلق ← ملغى ← منتهٍ ← اشتراك المكتب منتهٍ ← صالح
create or replace function public.watheq_tech_link_state(l public.maintenance_tech_links)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare st text; ps text;
begin
  if l.id is null then return 'invalid'; end if;
  if l.used_at is not null then return 'used'; end if;
  select r.status into st from tenant_requests r where r.id = l.request_id and r.user_id = l.user_id;
  if st is null then return 'invalid'; end if;
  if st in ('done', 'rejected') then return 'closed'; end if;
  if l.revoked_at is not null then return 'revoked'; end if;
  if l.expires_at <= now() then return 'expired'; end if;
  select s.state into ps from watheq_product_state(l.user_id, 'property') s;
  if coalesce(ps, 'expired') = 'expired' then return 'inactive'; end if;
  return 'ok';
end $$;
revoke all on function public.watheq_tech_link_state(public.maintenance_tech_links) from public, anon, authenticated;

-- ── 4) دوال المكتب: إنشاء · إلغاء · تراجع ───────────────────────
create or replace function public.watheq_tech_link_create(p_request uuid, p_show_tenant_phone boolean default false, p_days int default 14)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r tenant_requests%rowtype; office uuid; tok text; l maintenance_tech_links%rowtype;
        d int := greatest(1, least(30, coalesce(p_days, 14)));
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into r from tenant_requests where id = p_request for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  select user_id into office from properties where id = r.property_id;
  if office is null or office is distinct from r.user_id or not watheq_can_maintain(office)
     or not watheq_prop_ok(office, r.property_id) then raise exception 'not authorized'; end if;
  if r.status not in ('new', 'in_progress') then raise exception 'الطلب مغلق — أعد فتحه أولًا ثم أنشئ الرابط'; end if;
  -- رابط واحد نشط: السابق يُلغى (يبقى صفه أثرًا)
  update maintenance_tech_links set revoked_at = now()
   where request_id = r.id and revoked_at is null and used_at is null;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into maintenance_tech_links (user_id, request_id, property_id, token, show_tenant_phone, expires_at, created_by)
  values (office, r.id, r.property_id, tok, coalesce(p_show_tenant_phone, false), now() + make_interval(days => d), auth.uid())
  returning * into l;
  insert into tenant_portal_audit (user_id, property_id, tenant_id, actor, action, detail)
  values (office, r.property_id, r.tenant_id, auth.uid(), 'request_tech_link',
          jsonb_build_object('request_id', r.id, 'op', 'create', 'link_id', l.id, 'days', d, 'tenant_phone', l.show_tenant_phone));
  return jsonb_build_object('id', l.id, 'token', l.token, 'expires_at', l.expires_at, 'show_tenant_phone', l.show_tenant_phone);
end $$;
revoke all on function public.watheq_tech_link_create(uuid, boolean, int) from public, anon;
grant execute on function public.watheq_tech_link_create(uuid, boolean, int) to authenticated;

create or replace function public.watheq_tech_link_revoke(p_link uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l maintenance_tech_links%rowtype; tid uuid;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into l from maintenance_tech_links where id = p_link for update;
  if not found then raise exception 'الرابط غير موجود'; end if;
  if not watheq_can_maintain(l.user_id) or not watheq_prop_ok(l.user_id, l.property_id) then raise exception 'not authorized'; end if;
  if l.revoked_at is not null then return jsonb_build_object('id', l.id, 'revoked_at', l.revoked_at); end if;
  if l.used_at is not null then raise exception 'استُعمل الرابط وأُنجز الطلب به — لا يُلغى'; end if;
  update maintenance_tech_links set revoked_at = now() where id = l.id returning * into l;
  select tenant_id into tid from tenant_requests where id = l.request_id;
  insert into tenant_portal_audit (user_id, property_id, tenant_id, actor, action, detail)
  values (l.user_id, l.property_id, tid, auth.uid(), 'request_tech_link',
          jsonb_build_object('request_id', l.request_id, 'op', 'revoke', 'link_id', l.id));
  return jsonb_build_object('id', l.id, 'revoked_at', l.revoked_at);
end $$;
revoke all on function public.watheq_tech_link_revoke(uuid) from public, anon;
grant execute on function public.watheq_tech_link_revoke(uuid) to authenticated;

-- «تراجع» عن الإلغاء: يعود الرابط نفسه (الفني لا يحتاج رابطًا جديدًا) ما دام الطلب مفتوحًا،
-- ولم ينتهِ، ولا رابط نشط غيره
create or replace function public.watheq_tech_link_restore(p_link uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l maintenance_tech_links%rowtype; st text; tid uuid;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into l from maintenance_tech_links where id = p_link for update;
  if not found then raise exception 'الرابط غير موجود'; end if;
  if not watheq_can_maintain(l.user_id) or not watheq_prop_ok(l.user_id, l.property_id) then raise exception 'not authorized'; end if;
  if l.revoked_at is null then return jsonb_build_object('id', l.id, 'token', l.token, 'expires_at', l.expires_at); end if;
  if l.used_at is not null then raise exception 'استُعمل الرابط'; end if;
  select status, tenant_id into st, tid from tenant_requests where id = l.request_id for update;
  if st is null or st not in ('new', 'in_progress') then raise exception 'الطلب مغلق — لا يعود الرابط'; end if;
  if l.expires_at <= now() then raise exception 'انتهت مدة الرابط — أنشئ رابطًا جديدًا'; end if;
  if exists (select 1 from maintenance_tech_links where request_id = l.request_id and id <> l.id
              and revoked_at is null and used_at is null) then
    raise exception 'للطلب رابط آخر نشط — ألغِه أولًا';
  end if;
  update maintenance_tech_links set revoked_at = null where id = l.id returning * into l;
  insert into tenant_portal_audit (user_id, property_id, tenant_id, actor, action, detail)
  values (l.user_id, l.property_id, tid, auth.uid(), 'request_tech_link',
          jsonb_build_object('request_id', l.request_id, 'op', 'restore', 'link_id', l.id));
  return jsonb_build_object('id', l.id, 'token', l.token, 'expires_at', l.expires_at, 'show_tenant_phone', l.show_tenant_phone);
end $$;
revoke all on function public.watheq_tech_link_restore(uuid) from public, anon;
grant execute on function public.watheq_tech_link_restore(uuid) to authenticated;

-- ── 5) دوال الصفحة العامة (مفتاح الخدمة فقط — app/r/m/[token]) ───
-- ما يراه الفني: الطلب والعقار (الاسم والمدينة والعنوان) والوحدة واسم المكتب وجواله.
-- لا هوية ولا إيجار ولا دفعات ولا مالك. جوال المستأجر واسمه فقط إن اختار المكتب ذلك.
create or replace function public.watheq_tech_link_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l maintenance_tech_links%rowtype; st text; r tenant_requests%rowtype; pj record; o record; t record; res jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into l from maintenance_tech_links where token = p_token;
  if not found then return null; end if;
  st := watheq_tech_link_state(l);
  if st = 'invalid' then return null; end if;
  select nullif(btrim(coalesce(billing_name, org_name, '')), '') as org, nullif(btrim(coalesce(billing_phone, '')), '') as phone
    into o from profiles where id = l.user_id;
  res := jsonb_build_object('state', st, 'office', jsonb_build_object('name', o.org, 'phone', o.phone),
                            'used_at', l.used_at, 'expires_at', l.expires_at);
  if st <> 'ok' then return res; end if;
  select * into r from tenant_requests where id = l.request_id;
  select p.name, p.city, p.address, p.property_type into pj from properties p where p.id = l.property_id;
  update maintenance_tech_links set views = views + 1, last_seen_at = now() where id = l.id;
  res := res || jsonb_build_object(
    'office_id', l.user_id, 'request_id', r.id,
    'request', jsonb_build_object('category', r.category, 'location', r.location, 'description', r.description,
                                  'priority', r.priority, 'status', r.status, 'unit', r.unit, 'visit_date', r.visit_date,
                                  'tech_name', r.tech_name, 'created_at', r.created_at),
    'property', jsonb_build_object('name', pj.name, 'city', pj.city, 'address', pj.address, 'property_type', pj.property_type));
  if l.show_tenant_phone and r.tenant_id is not null then
    select btrim(x.name) as name, nullif(btrim(coalesce(x.phone, '')), '') as phone into t
      from tenants x where x.id = r.tenant_id and coalesce(x.status, 'active') <> 'vacated';
    if t.phone is not null then res := res || jsonb_build_object('tenant', jsonb_build_object('name', t.name, 'phone', t.phone)); end if;
  end if;
  return res;
end $$;
revoke all on function public.watheq_tech_link_open(text) from public, anon, authenticated;
grant execute on function public.watheq_tech_link_open(text) to service_role;

-- حجز رفع صور: يتحقق من الرابط ويطبّق حدّ المعدل (12 صورة كل 10 دقائق · 40 للرابط كله)،
-- ويرجع مكتب الطلب ومعرّفه ليكتب المسار تحت {office}/{request}/ كصور المكتب نفسها.
create or replace function public.watheq_tech_link_upload(p_token text, p_count int)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l maintenance_tech_links%rowtype; st text; want int := greatest(0, least(6, coalesce(p_count, 0)));
        win_n int; grant_n int;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('state', 'invalid'); end if;
  select * into l from maintenance_tech_links where token = p_token for update;
  if not found then return jsonb_build_object('state', 'invalid'); end if;
  st := watheq_tech_link_state(l);
  if st <> 'ok' then return jsonb_build_object('state', st); end if;
  win_n := case when l.upload_window_at is not null and l.upload_window_at > now() - interval '10 minutes'
                then l.upload_window_count else 0 end;
  grant_n := greatest(0, least(want, 12 - win_n, 40 - l.upload_count));
  if want > 0 and grant_n = 0 then return jsonb_build_object('state', 'rate'); end if;
  if grant_n > 0 then
    update maintenance_tech_links
       set upload_count = upload_count + grant_n,
           upload_window_count = win_n + grant_n,
           upload_window_at = case when win_n = 0 then now() else upload_window_at end
     where id = l.id;
  end if;
  return jsonb_build_object('state', 'ok', 'office_id', l.user_id, 'request_id', l.request_id, 'granted', grant_n);
end $$;
revoke all on function public.watheq_tech_link_upload(text, int) from public, anon, authenticated;
grant execute on function public.watheq_tech_link_upload(text, int) to service_role;

-- «تم الإنجاز» من الفني: الانتقال المشترك نفسه بحالة done، بلا ملاحظة للمستأجر
-- (ملاحظة الفني تُحفظ في الرابط وفي سطر السجل للمكتب فقط)، ثم يتوقف الرابط.
create or replace function public.watheq_tech_link_done(p_token text, p_note text default null, p_ip text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l maintenance_tech_links%rowtype; st text; nt text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
        info jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('result', 'invalid'); end if;
  if nt is not null and char_length(nt) > 500 then return jsonb_build_object('result', 'bad_note'); end if;
  select * into l from maintenance_tech_links where token = p_token for update;
  if not found then return jsonb_build_object('result', 'invalid'); end if;
  st := watheq_tech_link_state(l);
  if st <> 'ok' then return jsonb_build_object('result', st); end if;
  -- الرابط «مستعمل» قبل الانتقال (فلا يلغيه إغلاق الطلب)، والاثنان في معاملة واحدة
  update maintenance_tech_links set used_at = now(), tech_note = nt where id = l.id;
  perform watheq_request_transition(l.request_id, 'done', null, null,
    jsonb_build_object('via', 'tech_link', 'by', 'الفني عبر الرابط', 'link_id', l.id, 'tech_note', nt, 'ip', left(p_ip, 64)));
  select jsonb_build_object('result', 'ok', 'office_id', l.user_id, 'property_id', l.property_id,
           'chat_id', nullif(btrim(coalesce(pr.telegram_chat_id, '')), ''), 'place', p.name, 'unit', r.unit,
           'category', r.category, 'location', r.location, 'tech_name', r.tech_name)
    into info
    from tenant_requests r join properties p on p.id = r.property_id join profiles pr on pr.id = r.user_id
   where r.id = l.request_id;
  return coalesce(info, jsonb_build_object('result', 'ok'));
end $$;
revoke all on function public.watheq_tech_link_done(text, text, text) from public, anon, authenticated;
grant execute on function public.watheq_tech_link_done(text, text, text) to service_role;

-- «تراجع» الفني: ضغط «تم الإنجاز» بالخطأ؟ خلال 15 دقيقة، وما لم يغيّر المكتب الحالة بعده،
-- يعود الطلب «قيد التنفيذ» بالانتقال المشترك نفسه ويعود الرابط صالحًا.
create or replace function public.watheq_tech_link_undo(p_token text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l maintenance_tech_links%rowtype; st text; mine bigint;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  select * into l from maintenance_tech_links where token = p_token for update;
  if not found then return 'invalid'; end if;
  if l.used_at is null then return 'not_used'; end if;
  if l.used_at < now() - interval '15 minutes' or l.expires_at <= now() then return 'too_late'; end if;
  select status into st from tenant_requests where id = l.request_id for update;
  if st is distinct from 'done' then return 'office_changed'; end if;
  select max(a.id) into mine from tenant_portal_audit a
   where a.action = 'request_status' and a.detail->>'request_id' = l.request_id::text
     and a.detail->>'link_id' = l.id::text and a.detail->>'via' = 'tech_link' and a.detail->>'to' = 'done';
  if mine is null or exists (select 1 from tenant_portal_audit a where a.action = 'request_status'
                              and a.detail->>'request_id' = l.request_id::text and a.id > mine) then
    return 'office_changed';
  end if;
  perform watheq_request_transition(l.request_id, 'in_progress', null, null,
    jsonb_build_object('via', 'tech_link', 'by', 'الفني عبر الرابط', 'link_id', l.id, 'op', 'undo'));
  update maintenance_tech_links set used_at = null, tech_note = null where id = l.id;
  return 'ok';
end $$;
revoke all on function public.watheq_tech_link_undo(text) from public, anon, authenticated;
grant execute on function public.watheq_tech_link_undo(text) to service_role;

-- ── 6) صور المستأجر: إرسال الطلب يرجع معرّفه ─────────────────────
-- غلاف حول watheq_tenant_request_submit (لا منطق ثانٍ): بعد «ok» يُؤخذ الصف الذي أُدرج للتو
-- في هذه المعاملة نفسها (نفس الرابط ونفس now()) ليرفع المسار صوره تحت {office}/{request}/.
create or replace function public.watheq_tenant_request_submit_id(p_token text, p_category text, p_location text,
  p_description text, p_ip text default null, p_priority text default 'normal')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare res text; l tenant_portal_links%rowtype; rid uuid;
begin
  res := watheq_tenant_request_submit(p_token, p_category, p_location, p_description, p_ip, p_priority);
  if res <> 'ok' then return jsonb_build_object('result', res); end if;
  l := watheq_tenant_link_resolve(p_token);
  select r.id into rid from tenant_requests r
   where r.link_id = l.id and r.created_at = now() order by r.id limit 1;
  return jsonb_build_object('result', 'ok', 'id', rid, 'office_id', l.user_id);
end $$;
revoke all on function public.watheq_tenant_request_submit_id(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.watheq_tenant_request_submit_id(text, text, text, text, text, text) to service_role;

-- ── 7) لا دلو جديد ─────────────────────────────────────────────
-- الصور في دلو maintenance-photos نفسه (5MB · jpeg/png/webp) تحت {office}/{request}/
-- بأسماء before-tech-… / after-tech-… / before-tenant-… فتظهر في لوحة المكتب كما هي.
-- الرفع من المسارات العامة بمفتاح الخدمة بعد التحقق من الرمز أعلاه؛ سياسات الدلو لا تتغير.

notify pgrst, 'reload schema';
