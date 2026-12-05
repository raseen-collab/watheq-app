-- ============================================================
-- وثيق — v108: حدود معقولة للدفعة (5 ديسمبر 2026 — اختبار المدخلات الاستثنائية)
--
-- وجد الاختبار: تسجيل دفعة كبيرة على إيجار صغير جدًّا (إيجار 1 ريال بالخطأ
-- ودفعة 40,000) يُسقط الدالة بخطأ إنجليزي من قاعدة البيانات
-- «smallint out of range» (payments.periods_covered) بدل رسالة مفهومة.
-- كما أن watheq_record_payment لم يكن فيها سقف 10,000,000 الموجود في
-- watheq_edit_payment (الواجهة تمنعه، لكن البوت/الاستدعاء المباشر لا).
--
--   • المبلغ > 10,000,000 → «المبلغ أكبر من المعقول — راجع الرقم»
--   • الدفعة تغطي > 1,000 قسط → «المبلغ يغطي أكثر من 1,000 قسط — راجع قيمة
--     الإيجار أو المبلغ» (في التسجيل والتعديل)
-- لا تغيير في الحساب لأي دفعة عادية. آمن لإعادة التشغيل. لا يحذف بيانات.
-- ============================================================

create or replace function public.watheq_record_payment(p_tenant uuid, p_amount numeric, p_method text default 'transfer', p_note text default null, p_paid_on date default null, p_actor uuid default null, p_reference text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare t tenants%rowtype; office uuid; actor uuid; rent numeric; pool numeric;
        completed int; newpaid int; newpartial numeric; pid uuid;
begin
  perform set_config('watheq.in_fn', '1', true);
  p_amount := round(p_amount, 2);   -- (v88) هللتان كحدّ: المبلغ المحفوظ = المبلغ المحسوب في الرصيد
  if p_amount is null or p_amount <= 0 then raise exception 'المبلغ يجب أن يكون أكبر من صفر'; end if;
  if p_amount > 10000000 then raise exception 'المبلغ أكبر من المعقول — راجع الرقم'; end if;   -- (v108)
  select * into t from tenants where id = p_tenant for update;
  if not found then raise exception 'العقد غير موجود'; end if;
  select user_id into office from properties where id = t.property_id for update;
  if auth.uid() is not null then
    if not watheq_perm(office, 'record_payments') then raise exception 'not authorized'; end if;
    actor := auth.uid();
  else
    if p_actor is null or p_actor <> office then raise exception 'not authorized'; end if;
    actor := p_actor;
  end if;
  if p_paid_on is not null and p_paid_on > (current_date + 1) then raise exception 'تاريخ السداد في المستقبل'; end if;
  rent := coalesce(t.rent_amount, 0);
  if rent <= 0 then raise exception 'قيمة الدفعة غير محدّدة لهذا العقد'; end if;
  pool       := greatest(0, coalesce(t.partial_amount, 0)) + p_amount;
  completed  := floor(pool / rent);
  newpartial := round(pool - completed * rent, 2);
  newpaid    := greatest(0, coalesce(t.paid_periods, 0)) + completed;
  /* v101: القسط الأخير المختلف — التقسيم يحترم قيمة الأخير */
  if watheq_last_inst(t.rent_amount, t.contract_periods, t.last_installment) is not null then
    select s.paid, s.partial into newpaid, newpartial
      from watheq_split_credit_t(watheq_credit_of(greatest(0, coalesce(t.paid_periods, 0)), greatest(0, coalesce(t.partial_amount, 0)),
                                                  rent, t.contract_periods, t.last_installment) + p_amount,
                                 rent, t.contract_periods, t.last_installment) s;
    completed := newpaid - greatest(0, coalesce(t.paid_periods, 0));
  end if;
  /* (v108) إيجار 1 ريال بالخطأ ودفعة 40,000 = 40,000 قسط — كان يسقط بخطأ إنجليزي (smallint) */
  if completed > 1000 then
    raise exception 'المبلغ يغطي أكثر من 1,000 قسط (%) — راجع قيمة الإيجار (%) أو المبلغ', completed, trim_scale(rent);
  end if;
  update tenants set paid_periods = newpaid, partial_amount = newpartial where id = p_tenant;
  update properties set collected = coalesce(collected, 0) + p_amount where id = t.property_id;
  insert into payments (user_id, tenant_id, property_id, paid_on, amount, method, periods_covered, note,
                        created_by, reference, payer_name, unit_label)
  values (office, p_tenant, t.property_id, coalesce(p_paid_on, current_date), p_amount,
          coalesce(nullif(p_method, ''), 'transfer'), completed, p_note, actor, nullif(btrim(p_reference), ''),
          t.name, t.unit)
  returning id into pid;
  return jsonb_build_object('paid_periods', newpaid, 'partial_amount', newpartial, 'completed', completed, 'payment_id', pid);
end $function$;

create or replace function public.watheq_edit_payment(p_payment uuid, p_amount numeric, p_method text, p_paid_on date, p_reference text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare pay payments%rowtype; t tenants%rowtype; office uuid; actor uuid;
        v_amount numeric; v_method text; v_ref text; v_note text; delta numeric;
        credit numeric; s record; v_cov int; v_carried numeric;
begin
  perform set_config('watheq.in_fn', '1', true);
  select * into pay from payments where id = p_payment for update;
  if not found then raise exception 'الدفعة غير موجودة'; end if;
  /* الصلاحية قبل أي فحص آخر: مستخدم من مكتب آخر لا يعرف حتى إن كانت الدفعة معكوسة */
  office := pay.user_id;
  if auth.uid() is null or not watheq_perm(office, 'undo_actions') then raise exception 'not authorized'; end if;
  actor := auth.uid();
  if pay.amount <= 0 or pay.reverses is not null then raise exception 'هذا صفّ عكس ولا يُعدَّل'; end if;
  if exists (select 1 from payments where reverses = p_payment) then
    raise exception 'هذه الدفعة معكوسة — لا تُعدَّل';
  end if;
  if pay.association_id is not null or pay.owner_id is not null then
    raise exception 'دفعات الجمعيات لا تُعدَّل من هنا — اعكسها وسجّلها من جديد';
  end if;

  v_amount := round(coalesce(p_amount, 0), 2);
  if v_amount <= 0 then raise exception 'المبلغ يجب أن يكون أكبر من صفر'; end if;
  if v_amount > 10000000 then raise exception 'المبلغ أكبر من المعقول — راجع الرقم'; end if;
  v_method := coalesce(nullif(btrim(p_method), ''), pay.method, 'transfer');
  if v_method not in ('transfer','ejar','cash','pos','card','cheque','other') then raise exception 'طريقة الدفع غير معروفة'; end if;
  if p_paid_on is null then raise exception 'تاريخ السداد مطلوب'; end if;
  if p_paid_on > (current_date + 1) then raise exception 'تاريخ السداد في المستقبل'; end if;
  v_ref  := left(nullif(btrim(coalesce(p_reference, '')), ''), 200);
  v_note := left(nullif(btrim(coalesce(p_note, '')), ''), 1000);

  delta := v_amount - pay.amount;
  v_cov := pay.periods_covered;

  if abs(delta) >= 0.005 then
    select user_id into office from properties where id = pay.property_id for update;
    if pay.past_tenancy_id is not null then
      raise exception 'دفعة مستأجر سابق — مبلغها لا يُعدَّل؛ اعكسها وسجّل الصحيح';
    elsif pay.applies_to = 'carried' then
      select * into t from tenants where id = pay.tenant_id for update;
      if not found then raise exception 'الوحدة غير موجودة'; end if;
      v_carried := round(coalesce(t.carried_debt, 0) - delta, 2);
      if v_carried < 0 then raise exception 'المبلغ الجديد أكبر من الدين المرحّل المتبقي'; end if;
      update tenants set carried_debt = v_carried where id = pay.tenant_id;
    else
      select * into t from tenants where id = pay.tenant_id for update;
      if not found then raise exception 'الوحدة غير موجودة'; end if;
      if t.term_started_at is not null and pay.created_at < t.term_started_at then
        raise exception 'هذه دفعة من مدة سابقة (قبل التجديد) — مبلغها لا يُعدَّل من المدة الحالية';
      end if;
      if coalesce(t.rent_amount, 0) <= 0 then raise exception 'قيمة الدفعة غير محدّدة لهذا العقد'; end if;
      credit := watheq_credit_of(coalesce(t.paid_periods, 0), coalesce(t.partial_amount, 0), t.rent_amount, t.contract_periods, t.last_installment) + delta;
      if credit < -0.005 then raise exception 'المبلغ الجديد يجعل المدفوع أقل من صفر — راجع الدفعات'; end if;
      s := watheq_split_credit_t(credit, t.rent_amount, t.contract_periods, t.last_installment);
      v_cov := greatest(0, coalesce(pay.periods_covered, 0) + (s.paid - coalesce(t.paid_periods, 0)));
      /* (v108) إيجار صغير جدًّا بالخطأ: كان يسقط بخطأ إنجليزي (smallint) */
      if v_cov > 1000 then
        raise exception 'المبلغ يغطي أكثر من 1,000 قسط (%) — راجع قيمة الإيجار (%) أو المبلغ', v_cov, trim_scale(t.rent_amount);
      end if;
      update tenants set paid_periods = s.paid, partial_amount = s.partial where id = pay.tenant_id;
    end if;
    update properties set collected = coalesce(collected, 0) + delta where id = pay.property_id;
  end if;

  if (v_amount, v_method, p_paid_on, v_ref, v_note) is not distinct from
     (pay.amount, pay.method, pay.paid_on, pay.reference, pay.note) then
    return jsonb_build_object('changed', false, 'payment_id', pay.id);
  end if;

  update payments set amount = v_amount, method = v_method, paid_on = p_paid_on,
         reference = v_ref, note = v_note, periods_covered = v_cov
   where id = pay.id;

  insert into payment_edits (user_id, payment_id, actor, before, after)
  values (pay.user_id, pay.id, actor,
          jsonb_build_object('amount', pay.amount, 'method', pay.method, 'paid_on', pay.paid_on, 'reference', pay.reference, 'note', pay.note),
          jsonb_build_object('amount', v_amount, 'method', v_method, 'paid_on', p_paid_on, 'reference', v_ref, 'note', v_note));

  return jsonb_build_object('changed', true, 'payment_id', pay.id, 'amount', v_amount, 'method', v_method,
    'paid_on', p_paid_on, 'reference', v_ref, 'note', v_note, 'periods_covered', v_cov, 'delta', delta);
end $function$;

revoke all on function public.watheq_record_payment(uuid, numeric, text, text, date, uuid, text) from public, anon;
grant execute on function public.watheq_record_payment(uuid, numeric, text, text, date, uuid, text) to authenticated;
revoke all on function public.watheq_edit_payment(uuid, numeric, text, date, text, text) from public, anon;
grant execute on function public.watheq_edit_payment(uuid, numeric, text, date, text, text) to authenticated;
