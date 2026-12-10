-- schema-v119 — شريحة «حتى 20 وحدة» = 490 ريال سنويًا (قرار عبيد 10 ديسمبر 2026)
-- الشرائح: حتى 20 ← 490 · 21–99 ← 990 · 100–200 ← 1,200 · أكثر من 200 ← 1,990.
-- لا تُنشر في الموقع — صاحب الحساب يرى سعر شريحته وحده في /subscribe (v115).
-- الطلبات السابقة محفوظة بمبالغها؛ هذا يمسّ الطلبات الجديدة فقط.
create or replace function public.watheq_unit_tier_price(p_units integer)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_units is null or p_units < 0 then null
    when p_units <= 20 then 490
    when p_units < 100 then 990
    when p_units <= 200 then 1200
    else 1990
  end::numeric
$$;
revoke all on function public.watheq_unit_tier_price(integer) from public, anon;
grant execute on function public.watheq_unit_tier_price(integer) to authenticated, service_role;
