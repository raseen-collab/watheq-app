-- schema-v118 — حرّاس حذف إضافية (تدقيق الجزء 5، 10 ديسمبر 2026)
--
-- 1) حارس حذف العقار (v116/v117) كان يجمع الضمان والعدادات صافيًا: ضمان 2,000 مع عجز عداد
--    −2,000 = صفر فيُسمح بالحذف وتضيع القيود. الآن كل رصيد بقيمته: ضمان العقار وحده،
--    وحصص الفواتير وحدها.
--    وأُضيف: مبالغ ضمان مكتوبة في عقود الوحدات (tenants.deposit_amount) بلا أي قيد أمانات —
--    في الإنتاج 46,000 ريال في 20 وحدة و0 في الأمانات، والحارس لم يكن يراها.
--    (العقار المضاف خلال 14 يومًا مستثنى من شرطي الدفعات وضمانات العقود كما في v116.)
--
-- 2) حذف مالك في جمعية كان يمحو متأخراته أو رصيده المقدَّم بلا أثر (450 ريال تختفي من الكشوف).
--    الحارس يرفض حذف مالك رصيده غير صفري. حذف الجمعية كلها (تتالي) لا يُمنع.

create or replace function public.watheq_property_delete_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare dep numeric; util numeric; old_pays int; contract_dep numeric;
        first_day date := date_trunc('month', watheq_today())::date;
        fmt text := 'FM999,999,990.00';
begin
  select coalesce(sum(case when kind = 'deposit_in' then abs(amount) when kind = 'deposit_out' then -abs(amount) else 0 end), 0),
         coalesce(sum(case when kind = 'utility_in' then abs(amount) when kind = 'utility_out' then -abs(amount) else 0 end), 0)
    into dep, util
  from trust_ledger where property_id = old.id;
  if round(dep, 2) <> 0 or round(util, 2) <> 0 then
    raise exception 'لا يمكن حذف «%»: فيه أمانات برصيد (ضمان % ريال · حصص فواتير % ريال). سجّل استردادها أو سدادها من «الأمانات» أولًا، أو أرشف العقار بدل حذفه.',
      old.name, to_char(round(dep, 2), fmt), to_char(round(util, 2), fmt)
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

    select coalesce(sum(greatest(coalesce(t.deposit_amount, 0) - coalesce(t.deposit_deductions, 0), 0)), 0) into contract_dep
    from tenants t
    where t.property_id = old.id and coalesce(t.status, 'active') = 'active' and coalesce(t.deposit_amount, 0) > 0
      and not exists (select 1 from trust_ledger l where l.tenant_id = t.id and l.kind in ('deposit_in', 'deposit_out'));
    if round(contract_dep, 2) > 0 then
      raise exception 'لا يمكن حذف «%»: في عقود وحداته مبالغ ضمان (% ريال) لم يُسجَّل استردادها. أرشف العقار بدل حذفه، أو سجّل الضمان واسترداده في «الأمانات».',
        old.name, to_char(round(contract_dep, 2), fmt)
        using errcode = 'P0001';
    end if;
  end if;
  return old;
end $$;
revoke all on function public.watheq_property_delete_guard() from public, anon, authenticated;

create or replace function public.watheq_owner_delete_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- حذف الجمعية نفسها (تتالي): الجمعية حُذفت في المعاملة نفسها — لا مانع
  if not exists (select 1 from associations a where a.id = old.association_id) then return old; end if;
  if coalesce(old.months_late, 0) <> 0 or round(coalesce(old.partial_amount, 0), 2) <> 0 or coalesce(old.prepaid_months, 0) <> 0 then
    raise exception 'لا يمكن حذف المالك «%» (%): عليه متأخرات أو له رصيد مقدَّم. سجّل السداد أو سوِّ رصيده أولًا — وعند بيع الوحدة عدّل اسم المالك بعد التسوية.',
      coalesce(old.name, '—'), coalesce(old.unit, '—')
      using errcode = 'P0001';
  end if;
  return old;
end $$;
revoke all on function public.watheq_owner_delete_guard() from public, anon, authenticated;

drop trigger if exists aa_owner_delete_guard on public.owners;
create trigger aa_owner_delete_guard
  before delete on public.owners
  for each row execute function public.watheq_owner_delete_guard();
