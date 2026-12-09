-- schema-v117 — أرشفة العقار بدل حذفه (قرار عبيد 10 ديسمبر 2026)
--
-- العقار المؤرشف: يختفي من القوائم واللوحة والتذكيرات والتقرير اليومي، وتبقى دفعاته
-- ومصروفاته وأماناته وسنداته كما هي — فدفتر المكتب وتقارير الأشهر السابقة لا تتغيّر.
-- يُسترجع بضغطة. لا يُعدّ في وحدات شريحة الاشتراك (v115).
-- الصلاحية: سياسة تعديل properties الحالية نفسها (من يعدّل العقار يؤرشفه). لا سياسة جديدة.

alter table public.properties add column if not exists archived_at timestamptz;

create index if not exists properties_user_active_idx on public.properties (user_id) where archived_at is null;

-- وحدات الشريحة: العقارات الفعّالة فقط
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
    and p.archived_at is null
$$;
revoke all on function public.watheq_office_units(uuid) from public, anon, authenticated;
grant execute on function public.watheq_office_units(uuid) to service_role;

-- حارس الحذف (v116): الرسالة توجّه للأرشفة بدل «راسلنا»
create or replace function public.watheq_property_delete_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare bal numeric; old_pays int; first_day date := date_trunc('month', watheq_today())::date;
begin
  select coalesce(sum(case when kind in ('deposit_in', 'utility_in') then abs(amount) else -abs(amount) end), 0)
    into bal
  from trust_ledger where property_id = old.id;
  if round(bal, 2) <> 0 then
    raise exception 'لا يمكن حذف «%»: فيه أمانات برصيد % ريال (مبالغ ضمان أو حصص فواتير ما زالت عند المكتب). سجّل استردادها أو سدادها من «الأمانات» أولًا، أو أرشف العقار بدل حذفه.',
      old.name, to_char(round(bal, 2), 'FM999,999,990.00')
      using errcode = 'P0001';
  end if;

  if old.created_at is null or old.created_at < now() - interval '14 days' then
    select count(*) into old_pays from payments
    where property_id = old.id and association_id is null and paid_on < first_day;
    if old_pays > 0 then
      raise exception 'لا يمكن حذف «%»: فيه دفعات مسجّلة في أشهر سابقة (%)، وحذفها يغيّر تقارير الملّاك وأتعاب المكتب لتلك الأشهر. أرشف العقار بدل حذفه — يختفي من اللوحة والتذكيرات وتبقى تقاريره.',
        old.name, old_pays
        using errcode = 'P0001';
    end if;
  end if;
  return old;
end $$;
revoke all on function public.watheq_property_delete_guard() from public, anon, authenticated;
