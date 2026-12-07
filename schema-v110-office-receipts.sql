-- ============================================================
-- وثيق — schema-v110: سند قبض مرقَّم لدخل المكتب (7 ديسمبر 2026)
--
-- طلب مكتب «الأولى» عبر عبيد: «حسابات المكتب لمن يسجل دخل ما يقدر يصدر
-- سند قبض». دفتر المكتب (v84) يسجّل السعي ورسوم التوثيق والأتعاب اليدوية
-- والدخل الآخر — بلا سند يُسلَّم لمن دفع.
--
-- التصميم (على نهج سندات الإيجار v80):
--  • عدّاد مستقل لكل مكتب: profiles.office_receipt_counter — سلسلة «OR-00001»
--    منفصلة عن سندات الإيجار «RC-…» وعن الجمعيات «R-…» فلا يختلط ترقيم
--    مال المالك بدخل المكتب.
--  • مشغّل before insert/update على office_ledger: كل قيد دخل بلا رقم يأخذ
--    رقمه في معاملة التسجيل نفسها (بلا فجوات عند التسجيل). المصروف لا سند له.
--  • الرقم لا يتغيّر بعد صدوره (تعديل القيد يُبقي رقمه). قيد مصروف عُدّل إلى
--    دخل يأخذ رقمًا حينها.
--  • رقم مُعطى صراحةً (استرجاع) يُحترم ويُرفع العدّاد إليه فلا يتكرر.
--  • القيود السابقة تُرقَّم مرة واحدة لكل مكتب بترتيب تاريخها ثم وقت تسجيلها.
--  • الدالة security definer لأن الموظف (صلاحية manage_expenses) يسجّل الدخل
--    وعدّاد المكتب في ملف المالك؛ لا تقرأ auth ولا تُستدعى إلا كمشغّل.
--
-- آمن للتشغيل أكثر من مرة. Supabase → SQL Editor → Run.
-- ============================================================

begin;

alter table public.profiles add column if not exists office_receipt_counter int not null default 0;
alter table public.office_ledger add column if not exists receipt_no text;

create or replace function public.watheq_office_receipt_label(n int)
returns text language sql immutable set search_path = public as $$
  select 'OR-' || case when n < 100000 then lpad(n::text, 5, '0') else n::text end;
$$;

create or replace function public.office_ledger_receipt_no()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- الرقم الصادر لا يتغيّر ولا يُمسح
  if tg_op = 'UPDATE' and old.receipt_no is not null then
    new.receipt_no := old.receipt_no;
    return new;
  end if;
  if new.kind <> 'income' then
    new.receipt_no := null;   -- المصروف لا سند له (ولا يُدخَل له رقم يدويًّا)
    return new;
  end if;
  if new.user_id is null then return new; end if;
  if new.receipt_no is not null then
    -- رقم مُعطى (استرجاع نسخة): نحترمه ونرفع العدّاد إليه حتى لا يتكرر
    if new.receipt_no ~ '^OR-[0-9]+$' then
      update public.profiles set office_receipt_counter =
        greatest(coalesce(office_receipt_counter, 0), substring(new.receipt_no from 4)::int)
       where id = new.user_id;
    end if;
    return new;
  end if;
  update public.profiles set office_receipt_counter = coalesce(office_receipt_counter, 0) + 1
   where id = new.user_id returning office_receipt_counter into n;
  if n is null then return new; end if;
  new.receipt_no := watheq_office_receipt_label(n);
  return new;
end $$;

revoke all on function public.office_ledger_receipt_no() from public, anon, authenticated;

drop trigger if exists office_ledger_receipt_no on public.office_ledger;
create trigger office_ledger_receipt_no before insert or update on public.office_ledger
  for each row execute function public.office_ledger_receipt_no();

-- ترقيم قيود الدخل السابقة (لكل مكتب لم يُرقَّم بعد)
with x as (
  select l.id, row_number() over (partition by l.user_id order by l.entry_on, l.created_at, l.id) as n
    from public.office_ledger l
   where l.kind = 'income' and l.receipt_no is null and l.user_id is not null
     and not exists (select 1 from public.office_ledger q where q.user_id = l.user_id and q.receipt_no like 'OR-%')
)
update public.office_ledger l set receipt_no = watheq_office_receipt_label(x.n::int) from x where l.id = x.id;

update public.profiles r set office_receipt_counter = greatest(coalesce(r.office_receipt_counter, 0),
  coalesce((select max(substring(l.receipt_no from 4)::int) from public.office_ledger l
             where l.user_id = r.id and l.receipt_no ~ '^OR-[0-9]+$'), 0));

create unique index if not exists office_ledger_receipt_once
  on public.office_ledger (user_id, receipt_no) where receipt_no is not null;

commit;

notify pgrst, 'reload schema';

-- تحقّق
select
  (select count(*) from pg_trigger where tgname = 'office_ledger_receipt_no' and not tgisinternal) as المشغّل_يجب_1,
  (select count(*) from public.office_ledger where kind = 'income' and receipt_no is null) as دخل_بلا_رقم_يجب_0,
  (select count(*) from public.office_ledger where kind = 'expense' and receipt_no is not null) as مصروف_برقم_يجب_0;
