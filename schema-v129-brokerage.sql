-- schema-v129 — أدوات مكاتب الوساطة (11 ديسمبر 2026)
--
-- من محاكاة مكاتب المعروضات (10 ديسمبر): المكتب بفريق لا يعرف من يتابع المعروض ولا من أغلق الصفقة ولا
-- عمولة كل مسوّق؛ وترخيص الإعلان يُكتب في كل مرة ولا يُحفظ على المعروض؛ ورابط الزبون بلا رقم الترخيص.
--
--  listings.assigned_to           المسوّق المسؤول (صاحب الحساب أو أحد فريقه) — افتراضيًّا من أضافه
--  seeker_requests.assigned_to    من يتابع الطلب — افتراضيًّا من أضافه
--  listings.ad_license_no/_end    ترخيص الإعلان على المعروض نفسه (يُملأ في الإعلان، ويظهر في رابط الزبون ما دام ساريًا)
--  listings.closed_on/final_price/deal_party/deal_commission/marketer_share
--                                 الصفقة عند «متعاقد»: السعر النهائي والطرف والتاريخ وسعي المكتب منها ونصيب المسوّق.
--                                 سجل داخلي للمكتب — لا يمسّ دفتر المكتب ولا أي رصيد (القيد في الدفتر يبقى قرارًا يدويًّا).
--  watheq_listing_public          يرجع رقم ترخيص الإعلان الساري

alter table public.listings add column if not exists assigned_to uuid default auth.uid();
alter table public.listings add column if not exists ad_license_no text;
alter table public.listings add column if not exists ad_license_end date;
alter table public.listings add column if not exists closed_on date;
alter table public.listings add column if not exists final_price numeric(14,2);
alter table public.listings add column if not exists deal_party text;
alter table public.listings add column if not exists deal_commission numeric(14,2);
alter table public.listings add column if not exists marketer_share numeric(14,2);
alter table public.seeker_requests add column if not exists assigned_to uuid default auth.uid();

do $$ begin
  alter table public.listings add constraint listings_deal_amounts_ok check (
    (final_price is null or final_price >= 0) and (deal_commission is null or deal_commission >= 0)
    and (marketer_share is null or (marketer_share >= 0 and marketer_share <= coalesce(deal_commission, marketer_share))));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.listings add constraint listings_ad_license_len check (ad_license_no is null or char_length(ad_license_no) <= 40);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.listings add constraint listings_deal_party_len check (deal_party is null or char_length(deal_party) <= 120);
exception when duplicate_object then null; end $$;

create index if not exists listings_assigned_idx on public.listings (user_id, assigned_to);
create index if not exists listings_closed_idx on public.listings (user_id, closed_on) where closed_on is not null;

-- المسؤول من المكتب نفسه فقط: صاحب الحساب أو عضو في فريقه
create or replace function public.watheq_assignee_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.assigned_to is null or new.assigned_to = new.user_id then return new; end if;
  if tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to then return new; end if;
  if not exists (select 1 from team_members tm where tm.owner_id = new.user_id and tm.member_id = new.assigned_to) then
    raise exception 'المسؤول المختار ليس من فريق هذا الحساب' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.watheq_assignee_guard() from public, anon, authenticated;
drop trigger if exists aa_assignee_guard on public.listings;
create trigger aa_assignee_guard before insert or update of assigned_to, user_id on public.listings
  for each row execute function public.watheq_assignee_guard();
drop trigger if exists aa_assignee_guard on public.seeker_requests;
create trigger aa_assignee_guard before insert or update of assigned_to, user_id on public.seeker_requests
  for each row execute function public.watheq_assignee_guard();

-- رابط الزبون: رقم ترخيص الإعلان الساري (المنتهي لا يُعرض)
create or replace function public.watheq_listing_public(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
    'map_url', case when coalesce(l.status, 'available') in ('available', 'reserved') then l.map_url else null end,
    'ad_license_no', case when l.ad_license_no is not null and (l.ad_license_end is null or l.ad_license_end >= watheq_today())
                          then l.ad_license_no end,
    'owner_id', lk.user_id, 'listing_id', l.id,
    'office', jsonb_build_object('name', coalesce(pr.org_name, pr.full_name), 'phone', pr.billing_phone)
  );
end $$;
