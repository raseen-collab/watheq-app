-- ============================================================
-- وثيق schema-v150 — حارس الإدخال (28 ديسمبر 2026)
--
-- حملة الأخطاء: 28 إدخالًا مستحيلًا كانت القاعدة تقبله (إيجار سالب، عقد بسنة 3026، أتعاب 500%،
-- عقار بلا اسم…). الشاشات تمنع أغلبها، لكن أي طريق آخر (رفع Excel، البوت، شاشة جديدة، دعم)
-- كان يكتبها بلا مانع. هذا آخر خط: برسالة عربية تصل المستخدم كما هي (friendlyError).
--
-- عند التعديل يُفحص الحقل الذي تغيّر وحده: صفّ قديم فيه قيمة غريبة يبقى قابلًا لتعديل اسمه أو جواله.
-- لا يغيّر أي بيانات موجودة. التراجع: schema-v150-rollback.sql
-- ============================================================
create or replace function public.watheq_input_guard()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
declare
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  n jsonb := to_jsonb(new);
  d_today date := (now() at time zone 'Asia/Riyadh')::date;
  v numeric; d date; s text;
begin
  /* تغيّر الحقل؟ (في الإضافة: كل حقل له قيمة) */
  -- النصوص الإلزامية وأطوالها
  if tg_table_name in ('tenants', 'properties') and (n -> 'name') is distinct from (o -> 'name') then
    s := btrim(coalesce(n ->> 'name', ''));
    if s = '' then raise exception '%', case tg_table_name when 'tenants' then 'اسم المستأجر فارغ — اكتبه ثم احفظ.' else 'اسم العقار فارغ — اكتبه ثم احفظ.' end; end if;
    if char_length(s) > 160 then raise exception 'الاسم طويل جدًّا (160 حرفًا كحد أقصى).'; end if;
  end if;
  if tg_table_name = 'property_notes' and (n -> 'text') is distinct from (o -> 'text') then
    s := btrim(coalesce(n ->> 'text', ''));
    if s = '' then raise exception 'نص المهمة فارغ — اكتبه ثم احفظ.'; end if;
    if char_length(s) > 4000 then raise exception 'النص طويل جدًّا (4000 حرف كحد أقصى).'; end if;
  end if;
  if (n -> 'note') is distinct from (o -> 'note') and char_length(coalesce(n ->> 'note', '')) > 4000 then
    raise exception 'الملاحظة طويلة جدًّا (4000 حرف كحد أقصى).';
  end if;
  if (n -> 'unit') is distinct from (o -> 'unit') and char_length(coalesce(n ->> 'unit', '')) > 60 then
    raise exception 'رقم الوحدة طويل جدًّا — اكتب الرقم أو الاسم المختصر.';
  end if;

  if tg_table_name = 'tenants' then
    if (n -> 'rent_amount') is distinct from (o -> 'rent_amount') then
      v := (n ->> 'rent_amount')::numeric;
      if v < 0 then raise exception 'الإيجار لا يكون سالبًا.'; end if;
      if v > 10000000 then raise exception 'الإيجار أكبر من المعقول (الحد 10,000,000 ريال للدفعة) — راجع الأصفار.'; end if;
    end if;
    if (n -> 'paid_periods') is distinct from (o -> 'paid_periods') then
      v := (n ->> 'paid_periods')::numeric;
      if v < 0 then raise exception 'عدد الدفعات المسدَّدة لا يكون سالبًا.'; end if;
      if v > 4000 then raise exception 'عدد الدفعات المسدَّدة غير معقول (%) — راجعه.', v; end if;
    end if;
    if (n -> 'contract_periods') is distinct from (o -> 'contract_periods') and (n ->> 'contract_periods') is not null then
      v := (n ->> 'contract_periods')::numeric;
      if v < 1 or v > 4000 then raise exception 'عدد دفعات العقد غير معقول (%) — راجعه.', v; end if;
    end if;
    if (n -> 'payment_frequency') is distinct from (o -> 'payment_frequency') and (n ->> 'payment_frequency') is not null
       and not ((n ->> 'payment_frequency') = any (array['daily','weekly','monthly','bimonthly','quarterly','trimester','semiannual','annual'])
                or (n ->> 'payment_frequency') ~ '^m([1-9]|1[0-9]|2[0-4])$') then
      raise exception 'دورة سداد غير معروفة — اخترها من القائمة.';
    end if;
    if (n -> 'contract_start') is distinct from (o -> 'contract_start') and (n ->> 'contract_start') is not null then
      d := (n ->> 'contract_start')::date;
      if d < date '1990-01-01' then raise exception 'سنة بداية العقد غير صحيحة (%) — إن كان التاريخ هجريًّا فاضغط «هجري» فوق الخانة.', extract(year from d); end if;
      if d > d_today + 1830 then raise exception 'بداية العقد بعيدة جدًّا (%) — راجع السنة.', d; end if;
    end if;
    if ((n -> 'contract_end') is distinct from (o -> 'contract_end') or (n -> 'contract_start') is distinct from (o -> 'contract_start'))
       and (n ->> 'contract_end') is not null and (n ->> 'contract_start') is not null
       and (n ->> 'contract_end')::date < (n ->> 'contract_start')::date then
      raise exception 'نهاية العقد قبل بدايته — راجع التاريخين.';
    end if;
    if (n -> 'deposit_amount') is distinct from (o -> 'deposit_amount') and (n ->> 'deposit_amount')::numeric > 10000000 then
      raise exception 'مبلغ الضمان أكبر من المعقول — راجع الأصفار.'; end if;
    if (n -> 'deposit_deductions') is distinct from (o -> 'deposit_deductions') and (n ->> 'deposit_deductions')::numeric > 10000000 then
      raise exception 'خصم التلفيات أكبر من المعقول — راجع الأصفار.'; end if;
    if (n -> 'carried_debt') is distinct from (o -> 'carried_debt') and (n ->> 'carried_debt')::numeric > 100000000 then
      raise exception 'المتأخرات السابقة أكبر من المعقول — راجع الأصفار.'; end if;
    if (n -> 'phone') is distinct from (o -> 'phone') and char_length(coalesce(n ->> 'phone', '')) > 40 then
      raise exception 'رقم الجوال طويل جدًّا — اكتب رقمًا واحدًا (والثاني في «جوال إضافي»).'; end if;

  elsif tg_table_name = 'properties' then
    if (n -> 'mgmt_fee_pct') is distinct from (o -> 'mgmt_fee_pct') and (n ->> 'mgmt_fee_pct') is not null
       and ((n ->> 'mgmt_fee_pct')::numeric < 0 or (n ->> 'mgmt_fee_pct')::numeric > 100) then
      raise exception 'نسبة الأتعاب بين 0 و100 — وإن كنت تقصد مبلغًا بالريال فاختر «مبلغ ثابت».'; end if;
    if (n -> 'mgmt_fee_amount') is distinct from (o -> 'mgmt_fee_amount') and (n ->> 'mgmt_fee_amount')::numeric > 10000000 then
      raise exception 'مبلغ الأتعاب أكبر من المعقول — راجع الأصفار.'; end if;
    if (n -> 'owner_name') is distinct from (o -> 'owner_name') and char_length(coalesce(n ->> 'owner_name', '')) > 160 then
      raise exception 'اسم المالك طويل جدًّا (160 حرفًا كحد أقصى).'; end if;

  elsif tg_table_name in ('expenses', 'office_ledger') then
    if (n -> 'amount') is distinct from (o -> 'amount') and (n ->> 'amount')::numeric > 50000000 then
      raise exception 'المبلغ أكبر من المعقول — راجع الأصفار.'; end if;
    s := case tg_table_name when 'expenses' then 'spent_on' else 'entry_on' end;
    if (n -> s) is distinct from (o -> s) or (n -> 'status') is distinct from (o -> 'status') then
      d := (n ->> s)::date;
      if d < date '2000-01-01' then raise exception 'سنة التاريخ غير صحيحة (%) — راجعها.', extract(year from d); end if;
      /* المستحق غير المدفوع يُسجَّل بموعده القادم؛ والمدفوع لا يكون في المستقبل */
      if tg_table_name = 'expenses' and coalesce(n ->> 'status', 'paid') = 'paid' and d > d_today + 1 then
        raise exception 'تاريخ المصروف (%) لم يأتِ بعد — إن لم يُدفع فأشّر «مستحقة ولم تُدفع بعد»، وإلا صحّح التاريخ.', d; end if;
      if d > d_today + 1100 then raise exception 'التاريخ بعيد جدًّا (%) — راجع السنة.', d; end if;
    end if;

  elsif tg_table_name = 'listings' then
    if (n -> 'price') is distinct from (o -> 'price') and ((n ->> 'price')::numeric < 0 or (n ->> 'price')::numeric > 100000000000) then
      raise exception 'سعر المعروض غير صحيح — راجع الرقم.'; end if;
    if (n -> 'area') is distinct from (o -> 'area') and ((n ->> 'area')::numeric < 0 or (n ->> 'area')::numeric > 1000000000) then
      raise exception 'المساحة غير صحيحة — راجع الرقم.'; end if;
    if (n -> 'title') is distinct from (o -> 'title') and char_length(coalesce(n ->> 'title', '')) > 2000 then
      raise exception 'العنوان طويل جدًّا — انقل التفاصيل إلى الملاحظة.'; end if;
  end if;
  return new;
end $$;
revoke all on function public.watheq_input_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['tenants', 'properties', 'expenses', 'office_ledger', 'listings', 'property_notes'] loop
    execute format('drop trigger if exists a00_input_guard on public.%I', t);
    execute format('create trigger a00_input_guard before insert or update on public.%I for each row execute function public.watheq_input_guard()', t);
  end loop;
end $$;
