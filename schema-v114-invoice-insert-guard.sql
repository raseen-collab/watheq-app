-- ============================================================
-- وثيق — v114: حارس إدراج الفاتورة/المطالبة (9 ديسمبر 2026 — تدقيق الجزء 3 #4)
--
-- المتصفح يحجز الرقم من next_invoice_no ثم يُدرج الصف بنفسه، وصلاحيات الأعمدة تسمح له بتحديد
-- invoice_no وissue_date وcreated_at وlegacy_dup وvat_enabled. محاكاة (تراجعت): فاتورة برقم فاتورة
-- قائمة + issue_date قديم + legacy_dup=true + ضريبة لبائع بلا رقم ضريبي صحيح ← قُبلت: رقم مكرر،
-- وتختفي من «فواتير للمحاسب»، وضريبة بلا رقم ضريبي (يناقض منع الواجهة).
--
-- الحارس (قبل الإدراج، بعد aa_invoice_snapshot أبجديًّا) لطلبات المستخدمين فقط:
--   • legacy_dup = false · issue_date = تاريخ الرياض اليوم · created_at = الآن
--   • invoice_no بصيغة INV-YYYY-n وn ≤ عدّاد المكتب (أي رقم حجزته next_invoice_no فعلًا)
--   • ضريبة مفعّلة تتطلب رقمًا ضريبيًّا صحيحًا للبائع (لقطة المشغّل السابق)
-- الإشعار الدائن يصدر من watheq_void_invoice (doc_type ≠ invoice) — خارج الحارس.
-- لا يعدّل أي صفّ قائم. الإنتاج: كل الأرقام بصيغة INV.
-- ============================================================

create or replace function public.watheq_invoice_insert_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int; cnt int;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or new.doc_type is distinct from 'invoice' then
    return new;
  end if;
  new.legacy_dup := false;
  new.issue_date := (now() at time zone 'Asia/Riyadh')::date;
  new.created_at := now();
  if new.invoice_no !~ '^INV-[0-9]{4}-[0-9]+$' then
    raise exception using errcode = 'P0001', message = 'رقم الفاتورة يصدر من النظام وحده — أعد الإصدار من الواجهة.';
  end if;
  n := substring(new.invoice_no from '^INV-[0-9]{4}-([0-9]+)$')::int;
  select coalesce(invoice_counter, 0) into cnt from public.profiles where id = new.user_id;
  if n > coalesce(cnt, 0) then
    raise exception using errcode = 'P0001', message = 'رقم الفاتورة لم يُحجز من النظام — أعد الإصدار من الواجهة.';
  end if;
  if coalesce(new.vat_enabled, false) and coalesce(new.seller_vat, '') !~ '^3[0-9]{13}3$' then
    raise exception using errcode = 'P0001', message = 'لا يصدر مستند فيه ضريبة دون رقم ضريبي صحيح للبائع — أضفه من الإعدادات أو أطفئ الضريبة من إعدادات العقار.';
  end if;
  return new;
end $$;
revoke all on function public.watheq_invoice_insert_guard() from public, anon, authenticated;

create or replace trigger ab_invoice_insert_guard
  before insert on public.invoices
  for each row execute function public.watheq_invoice_insert_guard();
