-- schema-v115 — تسعير الأملاك السنوي حسب عدد الوحدات (قرار عبيد 20 نوفمبر 2026، أُكّد 9 ديسمبر)
--
-- باقة واحدة لكل المزايا، سنوية فقط، والسعر حسب وحدات المكتب لحظة الطلب:
--   أقل من 100 وحدة ............ 990 ريال للسنة
--   من 100 إلى 200 وحدة ........ 1,200 ريال للسنة
--   أكثر من 200 وحدة ........... 1,990 ريال للسنة
-- «الوحدة» = صف مستأجر/وحدة في عقار غير تجريبي يملكه صاحب المكتب (الشاغرة تُعدّ) —
-- نفس العدّ في لوحة الإدارة.
--
-- لا تغيير على: باقة المسوّق (399 سنويًا)، وباقات الجمعيات الشهرية (59/99/149).
-- الحساب المزدوج (قرار عبيد 10 ديسمبر): اشتراك المكتب يعطي اتحاد الملاك اشتراكًا مجانيًا بنفس المدة
-- (الباقة الشاملة) — السعر سعر الشريحة وحده، والطلب يُحفظ بباقة جمعيات «full».
-- لا شهري للأملاك بعد الآن، وباقة «المالك» (basic) لا تُطلب من جديد.
--
-- القاعدة هي الحَكَم: المبلغ يُحسب هنا من عدد الوحدات الفعلي — لا يُقبل من المتصفح.
-- watheq_sub_price القديمة تبقى (لا حذف) لكنها لم تعد تُستدعى.

-- 1) الشريحة من عدد الوحدات (دالة صرفة)
create or replace function public.watheq_unit_tier_price(p_units integer)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_units is null or p_units < 0 then null
    when p_units < 100 then 990
    when p_units <= 200 then 1200
    else 1990
  end::numeric
$$;
revoke all on function public.watheq_unit_tier_price(integer) from public, anon;
grant execute on function public.watheq_unit_tier_price(integer) to authenticated, service_role;

-- 2) عدد وحدات مكتب — invoker عمدًا، ومسحوبة من الجميع: لا تُستدعى إلا من دوال
--    SECURITY DEFINER أدناه (تمرّر auth.uid() نفسه)، فلا يسأل أحد عن وحدات غيره.
create or replace function public.watheq_office_units(p_uid uuid)
returns integer
language sql
stable
set search_path = public, pg_temp
as $$
  select count(*)::int
  from tenants t
  join properties p on p.id = t.property_id
  where p.user_id = p_uid
    and not coalesce(p.is_demo, false)
$$;
revoke all on function public.watheq_office_units(uuid) from public, anon, authenticated;
grant execute on function public.watheq_office_units(uuid) to service_role;

-- 3) سعر الطلب
create or replace function public.watheq_sub_price2(p_uid uuid, p_prop text, p_hoa text, p_months integer)
returns numeric
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare hoa_m numeric;
begin
  if p_months is null or p_months not in (1, 12) then return null; end if;
  if p_prop is null and p_hoa is null then return null; end if;
  hoa_m := case p_hoa when 'basic' then 59 when 'pro' then 99 when 'full' then 149 else null end;
  if p_hoa is not null and hoa_m is null then return null; end if;

  if p_prop = 'marketer' then                                  -- (v78) كما هي
    return case when p_months = 12 and p_hoa is null then 399 else null end;
  end if;

  if p_prop is not null then                                   -- الأملاك: سنوي بالشريحة فقط، والجمعيات معها مجانًا
    if p_prop <> 'full' or p_months <> 12 then return null; end if;
    return watheq_unit_tier_price(watheq_office_units(p_uid));
  end if;

  return case when p_months = 1 then hoa_m else null end;      -- الجمعيات وحدها: شهري كما كانت
end $$;
revoke all on function public.watheq_sub_price2(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.watheq_sub_price2(uuid, text, text, integer) to service_role;

-- 4) عدد الوحدات لحظة الطلب يُحفظ معه (لمراجعة المبلغ في لوحة الاشتراكات)
alter table public.subscription_claims add column if not exists units integer;

-- 5) «أرسلت الحوالة» — نفس الفحوص، والسعر من الشريحة
create or replace function public.watheq_sub_claim_submit(p_prop text, p_hoa text, p_months integer, p_payer text, p_ref text, p_date date)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); at text; price numeric; u int;
        nm text := btrim(regexp_replace(coalesce(p_payer, ''), '\s+', ' ', 'g'));
        ref text := nullif(btrim(coalesce(p_ref, '')), '');
        pp text := nullif(p_prop, ''); hp text := nullif(p_hoa, '');
begin
  if uid is null then return 'not_signed_in'; end if;
  if exists (select 1 from team_members where member_id = uid) then return 'not_owner'; end if;
  select coalesce(account_type, 'landlord') into at from profiles where id = uid;
  if at is null then return 'not_signed_in'; end if;
  if at = 'landlord' and (pp is null or hp is not null or pp = 'marketer') then return 'bad_plan'; end if;
  if at = 'hoa_manager' and (hp is null or pp is not null) then return 'bad_plan'; end if;
  if at = 'both' and pp = 'marketer' then return 'bad_plan'; end if;
  -- (v78) المسوّق: باقته marketer وحدها، سنويًّا
  if at = 'marketer' and (pp is distinct from 'marketer' or hp is not null or p_months <> 12) then return 'bad_plan'; end if;
  -- (10 ديسمبر) المزدوج: اشتراك المكتب يشمل اتحاد الملاك مجانًا بنفس المدة — الشاملة
  if at = 'both' and pp = 'full' then hp := 'full'; end if;
  u := case when pp in ('full', 'basic') then watheq_office_units(uid) else null end;
  price := watheq_sub_price2(uid, pp, hp, p_months);
  if price is null then return 'bad_plan'; end if;
  if char_length(nm) not between 2 and 80 then return 'bad_name'; end if;
  if ref is not null and char_length(ref) > 60 then return 'bad_ref'; end if;
  if p_date is null or p_date > watheq_today() or p_date < watheq_today() - 30 then return 'bad_date'; end if;
  if exists (select 1 from subscription_claims where user_id = uid and status in ('pending', 'processing')) then
    return 'already_pending';
  end if;
  insert into subscription_claims (user_id, account_type, prop_plan, hoa_plan, months, amount, payer_name, bank_ref, transfer_date, units)
  values (uid, at, pp, hp, p_months, price, nm, ref, p_date, u);
  return 'ok';
exception when unique_violation then
  return 'already_pending';
end $function$;
revoke all on function public.watheq_sub_claim_submit(text, text, integer, text, text, date) from public, anon;
grant execute on function public.watheq_sub_claim_submit(text, text, integer, text, text, date) to authenticated;

-- 6) عرض السعر لصاحب الحساب نفسه في /subscribe (لا جدول أسعار عام)
create or replace function public.watheq_my_sub_quote()
returns json
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare uid uuid := auth.uid(); u int;
begin
  if uid is null then return null; end if;
  u := watheq_office_units(uid);
  return json_build_object('units', u, 'yearly', watheq_unit_tier_price(u));
end $$;
revoke all on function public.watheq_my_sub_quote() from public, anon;
grant execute on function public.watheq_my_sub_quote() to authenticated;
