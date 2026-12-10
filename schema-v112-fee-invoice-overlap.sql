-- ============================================================
-- وثيق — v112: فاتورة الأتعاب لا تتداخل فتراتها (9 ديسمبر 2026 — تدقيق الجزء 2 #3)
--
-- الفهرس الفريد invoices_fee_period_uniq (v99) يمنع الفترة المطابقة حرفيًّا فقط:
-- فاتورة 1–9 ديسمبر ثم فاتورة 1–31 ديسمبر تُقبلان معًا، فتُفوتَر أتعاب الأيام التسعة مرتين.
-- هذا القادح يرفض أي فاتورة أتعاب قائمة (غير ملغاة) تتداخل فترتها مع فاتورة قائمة للعقار نفسه.
-- الإشعار الدائن (doc_type <> 'invoice') والملغاة خارج الفحص — الإلغاء ثم إعادة الإصدار مسموح.
--
-- لا يعدّل أي صفّ قائم. اليوم: 0 فواتير أتعاب صادرة في الإنتاج.
-- ============================================================

create or replace function public.watheq_fee_invoice_no_overlap()
returns trigger
language plpgsql
security invoker   -- يقرأ فواتير العقار نفسه فقط — تكفيه صلاحيات المستخدم (RLS)
set search_path = public
as $$
declare clash record;
begin
  if new.subject is distinct from 'mgmt_fee' or new.doc_type is distinct from 'invoice'
     or new.status = 'void' or new.period_from is null or new.period_to is null then
    return new;
  end if;
  select invoice_no, period_from, period_to into clash
    from public.invoices
   where property_id = new.property_id
     and subject = 'mgmt_fee' and doc_type = 'invoice' and status <> 'void'
     and id is distinct from new.id
     and period_from <= new.period_to and period_to >= new.period_from
   limit 1;
  if found then
    raise exception using errcode = 'P0001',
      message = format('صدرت فاتورة أتعاب تغطي جزءًا من هذه الفترة (%s: %s → %s) — اختر فترة لا تتداخل معها أو ألغِها بإشعار دائن أولًا.',
                       clash.invoice_no, clash.period_from, clash.period_to);
  end if;
  return new;
end $$;

revoke all on function public.watheq_fee_invoice_no_overlap() from public, anon;

create or replace trigger invoices_fee_no_overlap
  before insert or update of period_from, period_to, status on public.invoices
  for each row execute function public.watheq_fee_invoice_no_overlap();
