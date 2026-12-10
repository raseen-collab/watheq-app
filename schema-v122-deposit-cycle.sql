-- schema-v122 — دورة مبلغ الضمان كاملة (قرار عبيد 10 ديسمبر 2026: «سوي من ١-٧»)
--
-- ما كان خطأً (تدقيق الجزء 5 والمحاكاة):
--  ١) مخالصة الإخلاء ورقة لا تُقيِّد شيئًا: الضمان يغطّي المتأخر على الورق، والدفتر يبقى
--     «على المستأجر 3,200»، والمحصَّل وتقرير المالك والأمانات بلا أثر. ثم «سُدّد» عند إعادة
--     التأجير يسجّل دفعة نقدية جديدة ← المبلغ نفسه إيجارًا وأمانةً معًا.
--  ٢) إعادة التأجير تُبقي قيود ضمان السابق على صفّ الوحدة ← تُدمج مع ضمان الجديد.
--
-- الآن:
--  • watheq_settle_deposit: في معاملة واحدة عند الإخلاء — دفعة إيجار «من مبلغ الضمان»،
--    والتلفيات دينًا ثم سداد ما يغطيه الضمان منها، وقيد «خصم من الضمان» (deposit_applied)
--    في الأمانات، وردّ الباقي إن رُدّ الآن. مرة واحدة لكل عقد (deposit_settled_at).
--  • watheq_relet_unit: قيود أمانات السابق تنتقل معه (past_tenancy_id) كدفعاته.
--  • حارس حذف العقار يحسب «الخصم من الضمان» خروجًا من الأمانات.

-- ١) الأعمدة والنوع الجديد
alter table public.trust_ledger drop constraint if exists trust_ledger_kind_check;
alter table public.trust_ledger add constraint trust_ledger_kind_check
  check (kind = any (array['deposit_in', 'deposit_out', 'deposit_applied', 'utility_in', 'utility_out']));
alter table public.trust_ledger add column if not exists past_tenancy_id uuid references public.past_tenancies(id) on delete set null;
create index if not exists trust_ledger_past_idx on public.trust_ledger (past_tenancy_id) where past_tenancy_id is not null;
alter table public.tenants add column if not exists deposit_settled_at timestamptz;

-- ٢) حارس الأمانات: المستأجر السابق من العقار نفسه، ولا يُنقل القيد بين المستأجرين إلا من الدوال
create or replace function public.trust_ledger_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_pfx text; v_n int;
begin
  if not exists (select 1 from properties p where p.id = new.property_id and p.user_id = new.user_id) then
    raise exception 'العقار ليس من عقارات هذا المكتب';
  end if;
  if new.tenant_id is not null and not exists (select 1 from tenants t where t.id = new.tenant_id and t.property_id = new.property_id) then
    raise exception 'الوحدة ليست من هذا العقار';
  end if;
  if new.past_tenancy_id is not null and not exists (select 1 from past_tenancies x where x.id = new.past_tenancy_id and x.property_id = new.property_id) then
    raise exception 'المستأجر السابق ليس من هذا العقار';
  end if;
  if tg_op = 'INSERT' then
    if new.created_by is null then new.created_by := auth.uid(); end if;
    v_pfx := case when new.kind like '%\_in' escape '\' then 'TR-' else 'TV-' end;
    insert into trust_doc_counters (user_id, pfx, n) values (new.user_id, v_pfx, 1)
      on conflict (user_id, pfx) do update set n = trust_doc_counters.n + 1
      returning trust_doc_counters.n into v_n;
    new.doc_no := v_pfx || lpad(v_n::text, 5, '0');
  else
    if (new.kind, new.amount, new.method, new.user_id, new.property_id, new.doc_no, new.source_payment)
       is distinct from (old.kind, old.amount, old.method, old.user_id, old.property_id, old.doc_no, old.source_payment) then
      raise exception 'صدر لهذا القيد سند — النوع والمبلغ والطريقة لا تُعدَّل؛ احذفه وسجّله من جديد';
    end if;
    if new.tenant_id is distinct from old.tenant_id and new.tenant_id is not null then
      raise exception 'الوحدة لا تتغيّر بعد صدور السند';
    end if;   -- (الحذف من tenants يجعلها null تلقائيًّا — مسموح)
    if new.past_tenancy_id is distinct from old.past_tenancy_id and new.past_tenancy_id is not null
       and coalesce(current_setting('watheq.in_fn', true), '') <> '1' then
      raise exception 'القيد لا يُنقل لمستأجر آخر بعد صدور السند';
    end if;
  end if;
  return new;
end $function$;

-- ٣) تسوية الضمان عند الإخلاء — كل المبالغ محسوبة في الواجهة من المخالصة نفسها (depositPlan)، وتُفحص هنا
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
        rent_res jsonb; car_res jsonb; car numeric; doc_a text; doc_r text; why text;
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
  car := round(p_carried + p_damages_paid, 2);
  if car > 0 then
    car_res := watheq_record_carried_payment(p_tenant, car, p_on, 'other', 'الضمان', null);
    update payments set note = case when p_damages_paid > 0 and p_carried > 0 then 'من مبلغ الضمان: متأخرات سابقة وتلفيات'
                                    when p_damages_paid > 0 then 'من مبلغ الضمان: تلفيات'
                                    else 'من مبلغ الضمان: متأخرات سابقة' end
     where id = (car_res->>'payment_id')::uuid;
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
    'rent_payment_id', rent_res->>'payment_id', 'carried_payment_id', car_res->>'payment_id',
    'trust_applied', t_applied, 'trust_applied_doc', doc_a, 'trust_refund', t_refund, 'trust_refund_doc', doc_r,
    'trust_held_before', held, 'debt_left', (select round(coalesce(carried_debt, 0), 2) from tenants where id = p_tenant));
end $function$;
revoke all on function public.watheq_settle_deposit(uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, boolean, text, date) from public, anon;
grant execute on function public.watheq_settle_deposit(uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, boolean, text, date) to authenticated;

-- ٤) إعادة التأجير: قيود أمانات السابق تنتقل معه، وتُصفَّر علامة التسوية للعقد الجديد
create or replace function public.watheq_relet_unit(p_tenant uuid, p_debt numeric, p_new jsonb, p_actor uuid default null::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare t tenants%rowtype; office uuid; actor uuid; arch uuid; moved int; tmoved int;
begin
  perform set_config('watheq.in_fn', '1', true);
  select * into t from tenants where id = p_tenant for update;
  if not found then raise exception 'الوحدة غير موجودة'; end if;
  if coalesce(t.status, 'active') <> 'vacated' then
    raise exception 'سجّل إخلاء المستأجر الحالي أولًا — إعادة التأجير تكون لوحدة شاغرة';
  end if;
  select user_id into office from properties where id = t.property_id for update;

  if auth.uid() is not null then
    if not watheq_perm(office, 'edit_units') then raise exception 'not authorized'; end if;
    actor := auth.uid();
  else
    if p_actor is null or p_actor <> office then raise exception 'not authorized'; end if;
    actor := p_actor;
  end if;
  if coalesce(btrim(p_new->>'name'), '') = '' then raise exception 'اسم المستأجر الجديد مطلوب'; end if;

  /* ١) السابق إلى الأرشيف بصاحبه ودينه */
  insert into past_tenancies (user_id, property_id, unit_row_id, unit, name, phone, national_id,
                              snapshot, debt_amount, debt_status, archived_by)
  values (office, t.property_id, t.id, t.unit, coalesce(nullif(btrim(t.name), ''), 'مستأجر سابق'),
          t.phone, t.national_id, to_jsonb(t), greatest(0, round(coalesce(p_debt, 0), 2)),
          case when coalesce(p_debt, 0) > 0 then 'open' else 'settled' end, actor)
  returning id into arch;

  /* ٢) دفعاته تنتقل معه — باسمه */
  update payments set past_tenancy_id = arch, tenant_id = null,
         payer_name = coalesce(payer_name, t.name), unit_label = coalesce(unit_label, t.unit)
   where tenant_id = p_tenant;
  get diagnostics moved = row_count;

  /* ٢ب) (v122) وقيود أماناته (ضمانه وحصصه) — لا تُدمج مع ضمان الجديد، ويُردّ ضمانه باسمه */
  update trust_ledger set past_tenancy_id = arch, tenant_id = null,
         party = coalesce(nullif(btrim(party), ''), left(t.name, 160)), unit = coalesce(unit, left(t.unit, 40))
   where tenant_id = p_tenant;
  get diagnostics tmoved = row_count;

  /* ٣) الوحدة للجديد نظيفة: حقوله، وتصفير كل ما يخصّ السابق */
  perform watheq_apply_tenant_fields(p_tenant, p_new, array[
    'name','phone','national_id','rent_amount','contract_start','payment_frequency','contract_periods',
    'contract_end','billing_anchor_day','contract_no','calendar','vat_mode','first_due','unit_type',
    'rooms','baths','acs','elec_account','water_account','meter_elec_in','meter_water_in','deposit_amount','unit']);
  perform watheq_apply_tenant_fields(p_tenant, jsonb_build_object(
    'status','active','paid_periods',0,'partial_amount',0,'carried_debt',0,'carried_debt_note',null,
    'move_out_date',null,'notice_date',null,'deposit_deductions',0,'meter_elec_out',null,'meter_water_out',null,
    'turnover_checklist','[]'::jsonb,'litigation',false,'debt_status',null,'debt_note',null,'debt_since',null),
    array['status','paid_periods','partial_amount','carried_debt','carried_debt_note','move_out_date','notice_date',
          'deposit_deductions','meter_elec_out','meter_water_out','turnover_checklist','litigation',
          'debt_status','debt_note','debt_since']);
  update tenants set deposit_settled_at = null where id = p_tenant;

  insert into ledger_adjustments (user_id, tenant_id, property_id, kind, delta, amount, note, created_by)
  values (office, p_tenant, t.property_id, 'counter', 0, coalesce(p_debt, 0),
          'إعادة تأجير: أُرشف ' || coalesce(t.name, 'المستأجر السابق')
          || case when coalesce(p_debt, 0) > 0 then ' بدين ' || round(p_debt, 2) else ' بلا دين' end
          || ' · انتقلت دفعاته (' || moved || ')'
          || case when tmoved > 0 then ' وقيود أماناته (' || tmoved || ')' else '' end, actor);

  return jsonb_build_object('past_tenancy_id', arch, 'payments_moved', moved, 'trust_moved', tmoved, 'debt', greatest(0, coalesce(p_debt, 0)));
end $function$;

-- ٥) حارس حذف العقار: «الخصم من الضمان» خروج من الأمانات
create or replace function public.watheq_property_delete_guard()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare dep numeric; util numeric; old_pays int; contract_dep numeric;
        first_day date := date_trunc('month', watheq_today())::date;
        fmt text := 'FM999,999,990.00';
begin
  select coalesce(sum(case when kind = 'deposit_in' then abs(amount) when kind in ('deposit_out', 'deposit_applied') then -abs(amount) else 0 end), 0),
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
      and not exists (select 1 from trust_ledger l where l.tenant_id = t.id and l.kind in ('deposit_in', 'deposit_out', 'deposit_applied'));
    if round(contract_dep, 2) > 0 then
      raise exception 'لا يمكن حذف «%»: في عقود وحداته مبالغ ضمان (% ريال) لم يُسجَّل استردادها. أرشف العقار بدل حذفه، أو سجّل الضمان واسترداده في «الأمانات».',
        old.name, to_char(round(contract_dep, 2), fmt)
        using errcode = 'P0001';
    end if;
  end if;
  return old;
end $function$;
