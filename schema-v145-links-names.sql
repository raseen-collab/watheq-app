-- schema-v145 — الروابط والملفات (19 ديسمبر 2026)
--
-- ١) مطابقة الأسماء بلا اعتبار لاختلاف الإملاء: ة/ه · ى/ي · أ/إ/آ/ٱ/ا · التشكيل والتطويل.
--    كان تصحيح «عائشة» إلى «عائشه» يقطع رابط المالك (حدث عند مكتب، 16 ديسمبر)، ويُبطل رابط المستأجر
--    بصمت (watheq_tenant_link_autorevoke يقارن بهذه الدالة). تغيير الاسم لشخص آخر ما زال يُبطله.
--    رابط المالك نفسه يُطابَق في الخادم (app/r/[token]) بـ nameMatchKey المطابقة لهذه الدالة.
-- ٢) «🔑 تأجير جديد» ينقل ملفات المستأجر السابق (الهوية والعقد…) إلى أرشيفه، فلا تظهر كأنها ملفات
--    المستأجر الجديد. تبقى في الوحدة تحت «ملفات المستأجرين السابقين».

-- ── ١) الأسماء ─────────────────────────────────────────────────────────────────
create or replace function public.watheq_norm_name(p text)
returns text
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select lower(btrim(regexp_replace(
    translate(
      regexp_replace(coalesce(p, ''), '[' || chr(1611) || '-' || chr(1618) || chr(1600) || ']', '', 'g'),
      'ةىأإآٱ', 'هياااا'),
    '\s+', ' ', 'g')))
$$;

-- فحص الليل: رابط مالك «فارغ» = لا عقار باسم يطابقه بعد التوحيد (تصحيح الإملاء ليس مخالفة)
create or replace function public.watheq_invariants_money()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare out jsonb := '[]'::jsonb;
begin
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','owner_link_orphan','office',l.user_id,
            'detail','رابط المالك «' || l.owner_name || '» لا يطابق اسم مالك أي عقار — يفتح فارغًا'))
     from owner_links l
    where not coalesce(l.revoked, false) and (l.expires_at is null or l.expires_at >= watheq_today())
      and l.property_id is null and l.property_ids is null and nullif(btrim(l.owner_name), '') is not null
      and not exists (select 1 from properties p where p.user_id = l.user_id
                        and watheq_norm_name(p.owner_name) = watheq_norm_name(l.owner_name))), '[]'::jsonb);
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','custody_negative','office',z.user_id,
            'detail','العهدة «' || z.name || '» رصيدها ' || round(z.bal, 2)))
     from (select f.user_id, f.name, sum(case when e.kind = 'in' then e.amount else -e.amount end) bal
             from custody_funds f join custody_entries e on e.fund_id = f.id group by f.id, f.user_id, f.name) z
    where z.bal < -0.005), '[]'::jsonb);
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','ejar_orphan','office',x.user_id,
            'detail','تحويل إيجار ' || x.amount || ' (' || x.ejar_paid_on || ') بانتظار البنك ودفعته معكوسة — ألغِ المتابعة أو أعد تسجيل الدفعة'))
     from ejar_transfers x
    where x.status = 'pending' and x.payment_id is not null
      and exists (select 1 from payments r where r.reverses = x.payment_id)), '[]'::jsonb);
  return out;
end $$;
revoke all on function public.watheq_invariants_money() from public, anon, authenticated;
grant execute on function public.watheq_invariants_money() to service_role;

-- ── ٢) ملفات المستأجر السابق ──────────────────────────────────────────────────
alter table public.tenant_files
  add column if not exists past_tenancy_id uuid references public.past_tenancies(id) on delete set null;
create index if not exists tenant_files_past_idx on public.tenant_files (past_tenancy_id) where past_tenancy_id is not null;

create or replace function public.watheq_relet_unit(p_tenant uuid, p_debt numeric, p_new jsonb, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  /* (v145) ملفات السابق (الهوية والعقد…) تنتقل مع أرشيفه — تبقى في الوحدة لا كملفات الجديد */
  update tenant_files set past_tenancy_id = arch where tenant_id = p_tenant and past_tenancy_id is null;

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
