-- ============================================================
-- وثيق — v113: ضبط سندات حسابات المكتب OR-/OV- كسند صرف العقار PV (9 ديسمبر 2026 — تدقيق الجزء 3 #2)
--
-- ما وجده التدقيق (محاكاة تراجعت): مشغّل v111 يقبل رقم السند من المتصفح —
--   • حذف قيد ثم إدراج قيد جديد برقم «OR-00001» المحذوف بمبلغ آخر: قُبل (رقم أُعيد استعماله)
--   • receipt_no = 'X-1': قُبل نصًّا حرًّا · 'OR-90000': قفز العدّاد إلى 90000
--   • تعديل المبلغ بعد صدور السند بالرقم نفسه · تغيير النوع دخل→مصروف يحمل OR وOV معًا
-- والواجهة تَعِد: «يبقى رقمه محجوزًا ولا يُعاد استعماله».
--
-- الإصلاح:
--   1) طلبات المستخدمين (auth.role() = authenticated/anon) لا تحدّد الرقم أبدًا — يُمسح ويصدر من العدّاد.
--      الأرقام المعطاة مقبولة فقط من الخادم (استرجاع نسخة بدور service_role) كما كانت.
--   2) بعد صدور الرقم: المبلغ والتاريخ والجهة والنوع لا تتغيّر من الواجهة — «احذف القيد وسجّله من جديد»
--      (الرقم يبقى محجوزًا). التصنيف والملاحظة والمرجع والعقار والوحدة تبقى قابلة للتعديل.
--
-- لا يعدّل أي صفّ قائم. الإنتاج اليوم: لا تكرار ولا فجوات، والعدّادات = أعلى رقم.
-- ============================================================

create or replace function public.office_ledger_receipt_no()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int; from_user boolean := coalesce(auth.role(), '') in ('authenticated', 'anon');
begin
  if tg_op = 'UPDATE' then
    new.receipt_no := old.receipt_no;
    new.voucher_no := old.voucher_no;
    if from_user and (old.receipt_no is not null or old.voucher_no is not null) and (
         new.amount is distinct from old.amount or new.entry_on is distinct from old.entry_on
         or new.kind is distinct from old.kind or coalesce(new.party, '') is distinct from coalesce(old.party, '')) then
      raise exception using errcode = 'P0001',
        message = format('صدر لهذا القيد %s %s — المبلغ والتاريخ والجهة والنوع لا تُعدَّل بعده. احذف القيد وسجّله من جديد (يبقى الرقم محجوزًا).',
                         case when old.kind = 'expense' then 'سند صرف' else 'سند قبض' end, coalesce(old.voucher_no, old.receipt_no));
    end if;
  end if;
  if new.user_id is null then return new; end if;

  if tg_op = 'INSERT' and from_user then
    new.receipt_no := null;   -- لا يُقبل رقم من المتصفح
    new.voucher_no := null;
  end if;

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
-- المشغّل نفسه (v110: before insert or update) — الدالة استُبدلت فقط
