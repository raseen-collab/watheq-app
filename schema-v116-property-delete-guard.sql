-- schema-v116 — حارس حذف العقار (تدقيق 9 ديسمبر، الجزء 4 #4)
--
-- حذف العقار يحذف دفعاته ومصروفاته (v69) وقيود أماناته (trust_ledger … on delete cascade).
-- فحذف عقار قديم يعيد كتابة الأشهر المقفلة: أتعاب أكتوبر في دفتر المكتب تصير 0،
-- ومبلغ الضمان الذي ما زال عند المكتب يختفي من «حساب الأمانات».
--
-- الحارس يرفض الحذف في حالتين:
--   1) للعقار أمانات برصيد غير صفري (ضمان لم يُسترد أو حصص فواتير لم تُسدَّد) — دائمًا.
--   2) فيه دفعات بتاريخ قبل أول الشهر الحالي (بتوقيت الرياض) — إلا إن أُضيف العقار
--      خلال آخر 14 يومًا (بيانات تجربة أو استيراد خاطئ تُحذف بحرية).
-- غير ذلك يبقى كما كان: الحذف يأخذ دفعات الشهر الحالي ومصروفاته معه.
--
-- invoker عمدًا: يقرأ دفعات وأمانات العقار نفسه الذي سمحت سياسة properties بحذفه.
-- الاسم يبدأ بـ aa_ ليعمل قبل watheq_property_delete_money (المشغّلات تعمل بترتيب الاسم).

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
    raise exception 'لا يمكن حذف «%»: فيه أمانات برصيد % ريال (مبالغ ضمان أو حصص فواتير ما زالت عند المكتب). سجّل استردادها أو سدادها من «الأمانات» أولًا.',
      old.name, to_char(round(bal, 2), 'FM999,999,990.00')
      using errcode = 'P0001';
  end if;

  if old.created_at is null or old.created_at < now() - interval '14 days' then
    select count(*) into old_pays from payments
    where property_id = old.id and association_id is null and paid_on < first_day;
    if old_pays > 0 then
      raise exception 'لا يمكن حذف «%»: فيه دفعات مسجّلة في أشهر سابقة (%)، وحذفها يغيّر تقارير الملّاك وأتعاب المكتب لتلك الأشهر. صدّر بياناته أولًا وراسلنا إن كنت تحتاج حذفه فعلًا.',
        old.name, old_pays
        using errcode = 'P0001';
    end if;
  end if;
  return old;
end $$;
revoke all on function public.watheq_property_delete_guard() from public, anon, authenticated;

drop trigger if exists aa_property_delete_guard on public.properties;
create trigger aa_property_delete_guard
  before delete on public.properties
  for each row execute function public.watheq_property_delete_guard();
