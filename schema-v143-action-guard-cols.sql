-- schema-v143 — حارس تعديل الوحدة: عمود فاتته قائمة «التجديد» (17 ديسمبر 2026 — فحص الكتّاب)
--
-- الحارس يسمح لمن ليس له «إضافة وتعديل الوحدات» بأعمدة محدّدة حسب صلاحيته. last_installment (v101)
-- أُضيف بعد القائمة: «تجديد العقد» يكتبه، فموظف له «التجديد» وحده كان يُرفض تجديده متى تغيّر القسط
-- الأخير (تغيّر المبلغ أو العدد أو الدورة). لا موظف اليوم بهذه الصلاحيات بالضبط (خلل كامن).
-- لا تغيير آخر في الحارس.

create or replace function public.watheq_tenant_action_guard()
returns trigger
language plpgsql
-- عمدًا بلا security definer: الحارس يقرأ current_user ليعرف أن الكاتب مستخدم لا دالة خادم
set search_path to public, pg_temp
as $function$
declare
  office uuid;
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  k text;
  allowed text[] := array[]::text[];
  move_cols text[] := array['status', 'notice_date', 'move_out_date', 'deposit_amount', 'deposit_deductions',
                            'deposit_notes', 'meter_elec_out', 'meter_water_out', 'turnover_checklist', 'covered_by'];
  renew_cols text[] := array['contract_start', 'contract_end', 'payment_frequency', 'contract_periods', 'rent_amount',
                             'paid_periods', 'partial_amount', 'carried_debt', 'first_due', 'billing_anchor_day',
                             'term_started_at', 'last_installment'];
begin
  if current_user not in ('authenticated', 'anon') or auth.uid() is null then return new; end if;
  select p.user_id into office from public.properties p where p.id = old.property_id;
  if office is null or public.watheq_perm(office, 'edit_tenants') then return new; end if;

  if public.watheq_perm(office, 'move_out') then allowed := allowed || move_cols; end if;
  if public.watheq_perm(office, 'renew_contracts') then allowed := allowed || renew_cols; end if;

  for k in select jsonb_object_keys(n) loop
    if (n -> k) is distinct from (o -> k) and not (k = any(allowed)) then
      raise exception using errcode = '42501',
        message = 'هذا التعديل يحتاج صلاحية «إضافة وتعديل الوحدات» — اطلبها من صاحب المكتب.';
    end if;
  end loop;
  return new;
end $function$;
revoke all on function public.watheq_tenant_action_guard() from public, anon, authenticated;
