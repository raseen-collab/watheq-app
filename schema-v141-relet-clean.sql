-- schema-v141 — «🔑 تأجير جديد» يكتب عقد المستأجر الجديد كاملًا (17 ديسمبر 2026)
--
-- بعد بلاغ مكتب الأولى (محل م8) راجعنا كل ما يبقى من المستأجر السابق على صفّ الوحدة
-- بعد إعادة التأجير. دالة watheq_relet_unit كانت تتجاهل خمسة حقول يرسلها النموذج للجديد،
-- فتبقى قيم السابق في القاعدة مهما أدخل المكتب:
--   • phone2 — جوال السابق الإضافي: «💬 تذكير للجوال الإضافي» يذهب له بمطالبة الجديد
--   • vat_number / billing_address — الفاتورة الضريبية للجديد تصدر برقم السابق الضريبي وعنوانه
--   • last_installment — قسط السابق الأخير المختلف يدخل جدول الجديد فيختلّ مبلغ آخر قسط
--   • msg_lang — كانت تُكتب بطلب ثانٍ بعد الدالة؛ الآن ضمن العملية الواحدة
-- وتُصفَّر مع العدّادات: رقم التنفيذ وأمره (يتبعان رفع السابق للتنفيذ) وملاحظات ضمانه.
-- حتى 17 ديسمبر: 29 إعادة تأجير في الإنتاج، ولا واحدة منها ورثت هذه القيم (لم تكن عند السابقين).
--
-- لا حذف ولا تغيير بيانات قائمة؛ استبدال الدالة وحدها (صلاحياتها تبقى كما هي).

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

  insert into past_tenancies (user_id, property_id, unit_row_id, unit, name, phone, national_id,
                              snapshot, debt_amount, debt_status, archived_by)
  values (office, t.property_id, t.id, t.unit, coalesce(nullif(btrim(t.name), ''), 'مستأجر سابق'),
          t.phone, t.national_id, to_jsonb(t), greatest(0, round(coalesce(p_debt, 0), 2)),
          case when coalesce(p_debt, 0) > 0 then 'open' else 'settled' end, actor)
  returning id into arch;

  update payments set past_tenancy_id = arch, tenant_id = null,
         payer_name = coalesce(payer_name, t.name), unit_label = coalesce(unit_label, t.unit)
   where tenant_id = p_tenant;
  get diagnostics moved = row_count;

  update trust_ledger set past_tenancy_id = arch, tenant_id = null,
         party = coalesce(nullif(btrim(party), ''), left(t.name, 160)), unit = coalesce(unit, left(t.unit, 40))
   where tenant_id = p_tenant;
  get diagnostics tmoved = row_count;

  /* ما يخصّ المستأجر الجديد: يُكتب مما أرسله النموذج — وما لم يُرسَل منه يُفرَّغ
     (لا يبقى جوال السابق أو رقمه الضريبي لأن النموذج لم يذكرهما) */
  perform watheq_apply_tenant_fields(p_tenant,
    jsonb_build_object('phone2', null, 'vat_number', null, 'billing_address', null, 'last_installment', null) || p_new,
    array[
    'name','phone','national_id','rent_amount','contract_start','payment_frequency','contract_periods',
    'contract_end','billing_anchor_day','contract_no','calendar','vat_mode','first_due','unit_type',
    'rooms','baths','acs','elec_account','water_account','meter_elec_in','meter_water_in','deposit_amount','unit',
    'phone2','vat_number','billing_address','last_installment','msg_lang']);
  perform watheq_apply_tenant_fields(p_tenant, jsonb_build_object(
    'status','active','paid_periods',0,'partial_amount',0,'carried_debt',0,'carried_debt_note',null,
    'move_out_date',null,'notice_date',null,'deposit_deductions',0,'meter_elec_out',null,'meter_water_out',null,
    'turnover_checklist','[]'::jsonb,'litigation',false,'debt_status',null,'debt_note',null,'debt_since',null,
    'enforcement_no',null,'enforcement_order',null,'deposit_notes',null),
    array['status','paid_periods','partial_amount','carried_debt','carried_debt_note','move_out_date','notice_date',
          'deposit_deductions','meter_elec_out','meter_water_out','turnover_checklist','litigation',
          'debt_status','debt_note','debt_since','enforcement_no','enforcement_order','deposit_notes']);
  update tenants set deposit_settled_at = null where id = p_tenant;

  insert into ledger_adjustments (user_id, tenant_id, property_id, kind, delta, amount, note, created_by)
  values (office, p_tenant, t.property_id, 'counter', 0, coalesce(p_debt, 0),
          'إعادة تأجير: أُرشف ' || coalesce(t.name, 'المستأجر السابق')
          || case when coalesce(p_debt, 0) > 0 then ' بدين ' || round(p_debt, 2) else ' بلا دين' end
          || ' · انتقلت دفعاته (' || moved || ')'
          || case when tmoved > 0 then ' وقيود أماناته (' || tmoved || ')' else '' end, actor);

  return jsonb_build_object('past_tenancy_id', arch, 'payments_moved', moved, 'trust_moved', tmoved, 'debt', greatest(0, coalesce(p_debt, 0)));
end $function$;

revoke all on function public.watheq_relet_unit(uuid, numeric, jsonb, uuid) from public, anon;
grant execute on function public.watheq_relet_unit(uuid, numeric, jsonb, uuid) to authenticated;
