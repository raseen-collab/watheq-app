-- schema-v126 — أتعاب الإدارة على تعويض التلفيات «حسب ما يقرر المكتب» (قرار عبيد 10 ديسمبر 2026)
--
-- عند الإخلاء يُخصم من الضمان ما يغطي التلفيات ويُسجَّل دفعة (تعويض للمالك). كانت تُحسب عليها نسبة الأتعاب
-- كالإيجار دائمًا. الآن إعداد للمكتب (profiles.fee_on_damages، الافتراضي: بلا أتعاب)، يُقرأ وقت التسوية
-- ويُحفظ على الدفعة نفسها (payments.fee_exempt) — فتغيير الإعداد لاحقًا لا يغيّر كشفًا صدر.
-- والمتأخرات السابقة والتلفيات صارتا دفعتين منفصلتين (كانتا دفعة واحدة لا تُفصل).
-- fee_exempt لا تكتبه الواجهة: أعمدة payments تُمنح للعميل عمودًا عمودًا، وهذا العمود غير ممنوح.

alter table public.profiles add column if not exists fee_on_damages boolean not null default false;
alter table public.payments add column if not exists fee_exempt boolean not null default false;

create or replace function public.watheq_settle_deposit(
  p_tenant uuid, p_deposit numeric, p_deductions numeric,
  p_rent numeric, p_rent_gross numeric, p_carried numeric, p_damages_paid numeric,
  p_refund numeric, p_refund_now boolean, p_refund_method text, p_on date)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare t tenants%rowtype; office uuid; held numeric; applied numeric; t_applied numeric := 0; t_refund numeric := 0;
        rent_res jsonb; car_res jsonb; dmg_res jsonb; fee_dmg boolean; doc_a text; doc_r text; why text;
begin
  perform set_config('watheq.in_fn', '1', true);
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into t from tenants where id = p_tenant for update;
  if not found then raise exception 'الوحدة غير موجودة'; end if;
  select user_id into office from properties where id = t.property_id for update;
  if not (watheq_perm(office, 'move_out') or watheq_perm(office, 'edit_tenants')) or not watheq_perm(office, 'record_payments') then
    raise exception 'not authorized';
  end if;
  if t.deposit_settled_at is not null then
    raise exception 'سُوّي مبلغ الضمان لهذا العقد من قبل (%) — لا يُسوّى مرتين', to_char(t.deposit_settled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD');
  end if;
  p_deposit := round(coalesce(p_deposit, 0), 2); p_deductions := round(coalesce(p_deductions, 0), 2);
  p_rent := round(coalesce(p_rent, 0), 2); p_rent_gross := round(coalesce(p_rent_gross, 0), 2);
  p_carried := round(coalesce(p_carried, 0), 2); p_damages_paid := round(coalesce(p_damages_paid, 0), 2);
  p_refund := round(coalesce(p_refund, 0), 2);
  if least(p_deposit, p_deductions, p_rent, p_rent_gross, p_carried, p_damages_paid, p_refund) < 0 then
    raise exception 'مبالغ التسوية لا تكون سالبة';
  end if;
  if p_deposit > 10000000 or p_deductions > 10000000 then raise exception 'المبلغ أكبر من المعقول — راجع الرقم'; end if;
  if p_on is null or p_on > watheq_today() then raise exception 'تاريخ التسوية غير صالح'; end if;
  applied := round(p_rent_gross + p_carried + p_damages_paid, 2);
  if applied + p_refund > p_deposit + 0.005 then
    raise exception 'المخصوم والمردود (%) أكبر من مبلغ الضمان (%)', applied + p_refund, p_deposit;
  end if;
  if p_rent > p_rent_gross + 0.005 or (p_rent = 0) <> (p_rent_gross = 0) then raise exception 'مبلغ الإيجار من الضمان غير متّسق'; end if;
  if p_damages_paid > p_deductions + 0.005 then raise exception 'المخصوم للتلفيات أكبر من التلفيات'; end if;
  if p_carried > coalesce(t.carried_debt, 0) + 0.005 then
    raise exception 'المخصوم للمتأخرات السابقة أكبر منها (%)', round(coalesce(t.carried_debt, 0), 2);
  end if;

  /* أ) الإيجار المتأخر: دفعة إيجار عادية (تقدّم العدّاد، تدخل المحصَّل وتقرير المالك) */
  if p_rent > 0 then
    rent_res := watheq_record_payment(p_tenant, p_rent, 'other', 'من مبلغ الضمان عند الإخلاء', p_on, null, 'الضمان');
  end if;

  /* ب) التلفيات دين على المستأجر كلها، ثم يُسدَّد منها ما يغطيه الضمان مع المتأخرات السابقة */
  if p_deductions > 0 then
    update tenants set carried_debt = round(coalesce(carried_debt, 0) + p_deductions, 2),
           carried_debt_note = left(concat_ws(' · ', nullif(btrim(carried_debt_note), ''), 'تلفيات عند الإخلاء ' || trim_scale(p_deductions)), 300)
     where id = p_tenant;
  end if;
  /* (v126) المتأخرات السابقة وتعويض التلفيات دفعتان منفصلتان: التعويض يُوسم fee_exempt إن قرّر المكتب
     ألا يأخذ عليه أتعابًا (profiles.fee_on_damages) — يُقرأ القرار وقت التسوية ويبقى على الدفعة */
  if p_carried > 0 then
    car_res := watheq_record_carried_payment(p_tenant, p_carried, p_on, 'other', 'الضمان', null);
    update payments set note = 'من مبلغ الضمان: متأخرات سابقة' where id = (car_res->>'payment_id')::uuid;
  end if;
  if p_damages_paid > 0 then
    select coalesce(fee_on_damages, false) into fee_dmg from profiles where id = office;
    dmg_res := watheq_record_carried_payment(p_tenant, p_damages_paid, p_on, 'other', 'الضمان', null);
    update payments set note = 'من مبلغ الضمان: تعويض تلفيات', fee_exempt = not coalesce(fee_dmg, false)
     where id = (dmg_res->>'payment_id')::uuid;
  end if;

  /* ج) الأمانات: يخرج منها ما خُصم، والباقي يُردّ إن رُدّ الآن — بقدر المسجَّل استلامه فقط */
  select coalesce(sum(case when kind = 'deposit_in' then abs(amount) when kind in ('deposit_out', 'deposit_applied') then -abs(amount) else 0 end), 0)
    into held from trust_ledger where tenant_id = p_tenant;
  held := greatest(round(held, 2), 0);
  t_applied := least(applied, held);
  if t_applied > 0 then
    why := concat_ws(' + ',
      case when p_rent_gross > 0 then 'إيجار متأخر ' || trim_scale(p_rent_gross) end,
      case when p_carried > 0 then 'متأخرات سابقة ' || trim_scale(p_carried) end,
      case when p_damages_paid > 0 then 'تلفيات ' || trim_scale(p_damages_paid) end);
    insert into trust_ledger (user_id, property_id, tenant_id, unit, kind, amount, entry_on, method, party, note, created_by)
    values (office, t.property_id, p_tenant, left(t.unit, 40), 'deposit_applied', t_applied, p_on, 'other', left(t.name, 160),
            left('خُصم من الضمان عند الإخلاء: ' || why, 300), auth.uid())
    returning doc_no into doc_a;
  end if;
  if coalesce(p_refund_now, false) and p_refund > 0 then
    t_refund := least(p_refund, greatest(held - t_applied, 0));
    if t_refund > 0 then
      insert into trust_ledger (user_id, property_id, tenant_id, unit, kind, amount, entry_on, method, party, note, created_by)
      values (office, t.property_id, p_tenant, left(t.unit, 40), 'deposit_out', t_refund, p_on,
              case when p_refund_method in ('transfer','ejar','cash','pos','card','cheque','other') then p_refund_method else 'transfer' end,
              left(t.name, 160), 'ردّ باقي الضمان عند الإخلاء', auth.uid())
      returning doc_no into doc_r;
    end if;
  end if;

  update tenants set deposit_amount = p_deposit, deposit_deductions = p_deductions, deposit_settled_at = now() where id = p_tenant;

  return jsonb_build_object(
    'rent_payment_id', rent_res->>'payment_id', 'carried_payment_id', car_res->>'payment_id', 'damages_payment_id', dmg_res->>'payment_id',
    'damages_fee_exempt', case when dmg_res is null then null else not coalesce(fee_dmg, false) end,
    'trust_applied', t_applied, 'trust_applied_doc', doc_a, 'trust_refund', t_refund, 'trust_refund_doc', doc_r,
    'trust_held_before', held, 'debt_left', (select round(coalesce(carried_debt, 0), 2) from tenants where id = p_tenant));
end $function$;
revoke all on function public.watheq_settle_deposit(uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, boolean, text, date) from public, anon;
grant execute on function public.watheq_settle_deposit(uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, boolean, text, date) to authenticated;
