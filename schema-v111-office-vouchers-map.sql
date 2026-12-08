-- ============================================================
-- وثيق — schema-v111 (8 ديسمبر 2026، طلبان من مكتب «الأولى» عبر عبيد)
--
-- (١) سند صرف لمصروف المكتب: «المصروفات لا يوجد لها سند صرف». مصروفات
--     العقار لها سند (v74)، أما «مصروف مكتب» في حسابات المكتب (v84) فلا.
--     على نهج سند القبض v110:
--       • عمود office_ledger.voucher_no وعدّاد مستقل profiles.office_voucher_counter
--         — سلسلة «OV-00001» منفصلة عن قبض المكتب «OR-» وعن صرف العقار «PV-».
--       • المشغّل نفسه (office_ledger_receipt_no) يرقّم: الدخل يأخذ OR، المصروف OV،
--         عند التسجيل. الرقم الصادر لا يتغيّر ولا يُمسح؛ قيد غيّر نوعه يأخذ رقم نوعه
--         الجديد ويبقى القديم محجوزًا. الرقم المُعطى صراحةً (استرجاع) يُحترم ويرفع عدّاده.
--       • ترقيم المصروفات السابقة لكل مكتب بترتيب تاريخها.
--
-- (٢) رابط الموقع للمعروض: «لا يوجد مكان يوضع فيه رابط قوقل ماب».
--       • عمود listings.map_url — روابط خرائط قوقل فقط (https)، 500 حرف حدًّا.
--       • يظهر في صفحة الزبون /l/{token} عبر watheq_listing_public.
--
-- آمن للتشغيل أكثر من مرة. يتطلب v110.
-- ============================================================

alter table public.profiles add column if not exists office_voucher_counter int not null default 0;
alter table public.office_ledger add column if not exists voucher_no text;

create or replace function public.watheq_office_voucher_label(n int)
returns text language sql immutable set search_path = public as $$
  select 'OV-' || case when n < 100000 then lpad(n::text, 5, '0') else n::text end;
$$;

create or replace function public.office_ledger_receipt_no()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- الأرقام الصادرة لا تتغيّر ولا تُمسح (ولا تُدخَل يدويًّا في تعديل)
  if tg_op = 'UPDATE' then
    new.receipt_no := old.receipt_no;
    new.voucher_no := old.voucher_no;
  end if;
  if new.user_id is null then return new; end if;

  if new.kind = 'income' then
    if tg_op = 'INSERT' then new.voucher_no := null; end if;
    if new.receipt_no is not null then
      if tg_op = 'INSERT' and new.receipt_no ~ '^OR-[0-9]+$' then
        update public.profiles set office_receipt_counter =
          greatest(coalesce(office_receipt_counter, 0), substring(new.receipt_no from 4)::int) where id = new.user_id;
      end if;
      return new;
    end if;
    update public.profiles set office_receipt_counter = coalesce(office_receipt_counter, 0) + 1
     where id = new.user_id returning office_receipt_counter into n;
    if n is not null then new.receipt_no := watheq_office_receipt_label(n); end if;
    return new;
  end if;

  if new.kind = 'expense' then
    if tg_op = 'INSERT' then new.receipt_no := null; end if;
    if new.voucher_no is not null then
      if tg_op = 'INSERT' and new.voucher_no ~ '^OV-[0-9]+$' then
        update public.profiles set office_voucher_counter =
          greatest(coalesce(office_voucher_counter, 0), substring(new.voucher_no from 4)::int) where id = new.user_id;
      end if;
      return new;
    end if;
    update public.profiles set office_voucher_counter = coalesce(office_voucher_counter, 0) + 1
     where id = new.user_id returning office_voucher_counter into n;
    if n is not null then new.voucher_no := watheq_office_voucher_label(n); end if;
    return new;
  end if;
  return new;
end $$;
revoke all on function public.office_ledger_receipt_no() from public, anon, authenticated;
-- المشغّل نفسه من v110 (before insert or update) — الدالة استُبدلت أعلاه

-- ترقيم المصروفات السابقة (لكل مكتب لم يُرقَّم بعد) بترتيب التاريخ — المشغّل
-- معطَّل لحظة الترقيم وإلا أعطى كل صف رقمًا بترتيب التحديث لا بترتيب التاريخ
alter table public.office_ledger disable trigger office_ledger_receipt_no;
with x as (
  select l.id, row_number() over (partition by l.user_id order by l.entry_on, l.created_at, l.id) as n
    from public.office_ledger l
   where l.kind = 'expense' and l.voucher_no is null and l.user_id is not null
     and not exists (select 1 from public.office_ledger q where q.user_id = l.user_id and q.voucher_no like 'OV-%')
)
update public.office_ledger l set voucher_no = watheq_office_voucher_label(x.n::int) from x where l.id = x.id;
alter table public.office_ledger enable trigger office_ledger_receipt_no;
update public.profiles r set office_voucher_counter = greatest(coalesce(r.office_voucher_counter, 0),
  coalesce((select max(substring(l.voucher_no from 4)::int) from public.office_ledger l
             where l.user_id = r.id and l.voucher_no ~ '^OV-[0-9]+$'), 0));

create unique index if not exists office_ledger_voucher_once
  on public.office_ledger (user_id, voucher_no) where voucher_no is not null;

-- (٢) رابط الموقع
alter table public.listings add column if not exists map_url text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'listings_map_url_chk') then
    alter table public.listings add constraint listings_map_url_chk check (
      map_url is null or (length(map_url) <= 500 and map_url ~* '^https://((www\.)?google\.[a-z.]{2,8}/maps|maps\.google\.[a-z.]{2,8}/|maps\.app\.goo\.gl/|goo\.gl/maps/)'));
  end if;
end $$;

create or replace function public.watheq_listing_public(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare lk record; l record; pr record;
begin
  if p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into lk from listing_links where token = p_token and not revoked;
  if lk is null then return null; end if;
  select * into l from listings where id = lk.listing_id;
  if l is null then return null; end if;
  select org_name, full_name, billing_phone, account_type into pr from profiles where id = lk.user_id;
  return jsonb_build_object(
    'open', coalesce(l.status, 'available') in ('available', 'reserved'),
    'status', coalesce(l.status, 'available'),
    'code', l.code, 'kind', l.kind, 'offer_type', l.offer_type, 'title', l.title,
    'district', l.district, 'city', l.city, 'price', l.price, 'area', l.area,
    'rooms', l.rooms, 'baths', l.baths, 'floor_no', l.floor_no, 'building_age', l.building_age,
    'furnished', l.furnished, 'street_count', l.street_count, 'plan_no', l.plan_no,
    'note', null,
    -- (v111) رابط الخريطة يُعرض فقط والمعروض متاح/محجوز — المغلق لا يكشف موقعه
    'map_url', case when coalesce(l.status, 'available') in ('available', 'reserved') then l.map_url else null end,
    'owner_id', lk.user_id, 'listing_id', l.id,
    'office', jsonb_build_object('name', coalesce(pr.org_name, pr.full_name), 'phone', pr.billing_phone)
  );
end $$;
revoke all on function public.watheq_listing_public(text) from public, anon, authenticated;
grant execute on function public.watheq_listing_public(text) to service_role;

notify pgrst, 'reload schema';
