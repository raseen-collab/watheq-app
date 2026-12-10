-- schema-v125 — إشعارات الجوال والمتصفح (Web Push) (قرار عبيد 10 ديسمبر 2026: «ابنيه الإشعار ايضا»)
--
-- تليجرام مربوط عند 5 من 35 حسابًا فقط، فبلاغ الحوالة وطلب الصيانة لا يصلان لأغلب المكاتب إلا
-- بفتح اللوحة. الإشعار يصل للجوال أو المتصفح مباشرة، بلا تطبيق ولا تليجرام.
--
--  push_subscriptions  اشتراك جهاز (عنوان دفع المتصفح ومفتاحاه) لمستخدم في مكتب
--  watheq_push_subscribe / watheq_push_unsubscribe  التسجيل والإلغاء من الواجهة (المستخدم لنفسه فقط)
--  watheq_push_targets  لمفتاح الخدمة: أجهزة من يحق له الحدث (صاحب المكتب + الموظف بالصلاحية ونطاق العقار)
--  watheq_portal_notify_info  صار يرجع المكتب والعقار دائمًا (ومحادثة تليجرام إن وُجدت)

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  office_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 20 and 1000 and endpoint like 'https://%'),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  ua text check (ua is null or char_length(ua) <= 200),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);
create index if not exists push_subscriptions_office_idx on public.push_subscriptions (office_id);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_own_read on public.push_subscriptions;
create policy push_subscriptions_own_read on public.push_subscriptions for select using (user_id = auth.uid());
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

-- التسجيل: جهاز واحد = اشتراك واحد؛ إن سجّله مستخدم آخر على الجهاز نفسه انتقل له
create or replace function public.watheq_push_subscribe(p_office uuid, p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare uid uuid := auth.uid(); rid uuid;
begin
  if uid is null then raise exception 'not authorized'; end if;
  if p_office is null or not watheq_can_read(p_office) then raise exception 'not authorized'; end if;
  insert into push_subscriptions (user_id, office_id, endpoint, p256dh, auth, ua)
  values (uid, p_office, btrim(p_endpoint), btrim(p_p256dh), btrim(p_auth), left(nullif(btrim(coalesce(p_ua, '')), ''), 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, office_id = excluded.office_id,
    p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, fail_count = 0, created_at = now()
  returning id into rid;
  return rid;
end $$;
revoke all on function public.watheq_push_subscribe(uuid, text, text, text, text) from public, anon;
grant execute on function public.watheq_push_subscribe(uuid, text, text, text, text) to authenticated;

create or replace function public.watheq_push_unsubscribe(p_endpoint text)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare uid uuid := auth.uid(); n int;
begin
  if uid is null then raise exception 'not authorized'; end if;
  delete from push_subscriptions where endpoint = btrim(p_endpoint) and user_id = uid;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.watheq_push_unsubscribe(text) from public, anon;
grant execute on function public.watheq_push_unsubscribe(text) to authenticated;

-- أجهزة من يحق له الحدث: صاحب المكتب دائمًا، والموظف إن كانت له الصلاحية (الصريحة أو الافتراضية لدوره
-- كما في watheq_perm) والعقار ضمن نطاقه (property_ids فارغ = كل العقارات). لمفتاح الخدمة وحده.
create or replace function public.watheq_push_targets(p_office uuid, p_property uuid, p_perm text, p_owner_only boolean default false)
returns table (id uuid, user_id uuid, endpoint text, p256dh text, auth text)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select s.id, s.user_id, s.endpoint, s.p256dh, s.auth
  from push_subscriptions s
  where s.office_id = p_office
    and (s.user_id = p_office
         or (not p_owner_only and exists (
               select 1 from team_members tm
               where tm.owner_id = p_office and tm.member_id = s.user_id
                 and (tm.property_ids is null or p_property is null or p_property = any(tm.property_ids))
                 and case
                       when jsonb_typeof(tm.perms -> p_perm) = 'boolean' then (tm.perms ->> p_perm)::boolean
                       when p_perm = 'record_payments' then tm.role in ('manager', 'collector')
                       else tm.role = 'manager'
                     end)))
$$;
revoke all on function public.watheq_push_targets(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.watheq_push_targets(uuid, uuid, text, boolean) to service_role;

-- بلاغ من رابط: يرجع المكتب والعقار دائمًا؛ chat_id فارغ إن لم يُربط تليجرام (كان يرجع null فيضيع الإشعار)
create or replace function public.watheq_portal_notify_info(p_kind text, p_token text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare chat text; tl tenant_portal_links%rowtype; hl hoa_member_links%rowtype; res jsonb;
begin
  if p_kind = 'tenant' then
    tl := watheq_tenant_link_resolve(p_token);
    if tl.id is null then return null; end if;
    select nullif(btrim(coalesce(telegram_chat_id, '')), '') into chat from profiles where id = tl.user_id;
    select jsonb_build_object('chat_id', chat, 'place', p.name, 'unit', t.unit, 'name', t.name,
                              'office_id', tl.user_id, 'property_id', t.property_id)
      into res from tenants t join properties p on p.id = t.property_id where t.id = tl.tenant_id;
    return res;
  elsif p_kind = 'hoa' then
    hl := watheq_hoa_link_resolve(p_token);
    if hl.id is null then return null; end if;
    select nullif(btrim(coalesce(telegram_chat_id, '')), '') into chat from profiles where id = hl.user_id;
    select jsonb_build_object('chat_id', chat, 'place', a.name, 'unit', o.unit, 'name', o.name,
                              'office_id', hl.user_id, 'property_id', null)
      into res from owners o join associations a on a.id = o.association_id where o.id = hl.owner_id;
    return res;
  end if;
  return null;
end $function$;
