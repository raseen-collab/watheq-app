-- ============================================================
-- وثيق v147 — إصلاحات محاكاة 50 مكتبًا × 15 سنة (24 ديسمبر 2026)
-- كل دالة هنا نسخة الإنتاج نفسها مع التعديل المذكور فوقها. لا حذف بيانات ولا جداول.
-- ============================================================
begin;


-- (1) المدير المحدود بعقارات كان يقرأ سجل تعديلات المكتب كله (أسماء وهويات وجوالات مستأجري عقارات غيره).
-- سياسة مقيِّدة كبقية الجداول: صف العقار بمعرّفه، وغيره بعمود property_id في الصف.
drop policy if exists zz_scope_audit on public.audit_log;
create policy zz_scope_audit on public.audit_log as restrictive for select to authenticated
  using (watheq_prop_ok(user_id, case when table_name = 'properties' then watheq_try_uuid(row_id::text)
                                     else watheq_try_uuid(coalesce(new_row, old_row) ->> 'property_id') end));


-- (2) نفس الشخص بالاسم: مطابقة بعد التوحيد، أو إكمال الاسم مع بقاء الاسم الأول (كـ lib/identity-edit.ts)
create or replace function public.watheq_same_person_name(a text, b text) returns boolean
language sql immutable set search_path to 'public' as $$
  with x as (
    select array(select regexp_replace(w, '^ال(?=..)', '') from unnest(string_to_array(regexp_replace(watheq_norm_name(a), '(^|\s)(عبد|ابو|بو)\s+', '\1\2', 'g'), ' ')) w
                  where char_length(w) >= 2 and w not in ('بن','ابن','بنت')) aa,
           array(select regexp_replace(w, '^ال(?=..)', '') from unnest(string_to_array(regexp_replace(watheq_norm_name(b), '(^|\s)(عبد|ابو|بو)\s+', '\1\2', 'g'), ' ')) w
                  where char_length(w) >= 2 and w not in ('بن','ابن','بنت')) bb)
  select case
    when cardinality(aa) = 0 or cardinality(bb) = 0 then true
    when array_to_string(aa, '') = array_to_string(bb, '') then true
    when aa[1] <> bb[1] then false
    when cardinality(aa) <= cardinality(bb) then aa <@ bb
    else bb <@ aa end from x
$$;
revoke all on function public.watheq_same_person_name(text, text) from public, anon;
grant execute on function public.watheq_same_person_name(text, text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.watheq_owner_rename_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare o text := btrim(regexp_replace(coalesce(old.owner_name, ''), '\s+', ' ', 'g'));
        n text := btrim(regexp_replace(coalesce(new.owner_name, ''), '\s+', ' ', 'g'));
begin
  if o = '' or n = '' or o = n or new.user_id is distinct from old.user_id then return null; end if;
  if not watheq_prop_ok(new.user_id, null) then return null; end if;
  /* (v147) يتبع الاسمُ الجديد الروابطَ والتحويلات في تصحيح الإملاء وحده (عائشة/عائشه، إكمال الاسم).
     مالك آخر (بيع العقار) لا: كان رابط البائع يصير رابط المشتري وتنتقل تحويلات البائع (1.8 مليون) للمشتري. */
  if not watheq_same_person_name(o, n) then return null; end if;
  if exists (select 1 from properties p where p.user_id = new.user_id and p.id <> new.id
              and btrim(regexp_replace(coalesce(p.owner_name, ''), '\s+', ' ', 'g')) = o) then
    return null;
  end if;
  perform set_config('watheq.owner_rename', '1', true);
  update owner_links set owner_name = n
   where user_id = new.user_id and property_id is null and property_ids is null
     and btrim(regexp_replace(coalesce(owner_name, ''), '\s+', ' ', 'g')) = o;
  update owner_transfers set owner_key = n where user_id = new.user_id and owner_key = o;
  if not exists (select 1 from owner_opening_balances where user_id = new.user_id and owner_key = n) then
    update owner_opening_balances set owner_key = n where user_id = new.user_id and owner_key = o;
  end if;
  perform set_config('watheq.owner_rename', '', true);
  return null;
end $function$;


-- (3) مكتب كان يقدر ينشر إعلان مكتب آخر برابط باسمه (معرّف الإعلان ظاهر في روابط صوره العامة)
create or replace function public.watheq_listing_link_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from listings l where l.id = new.listing_id and l.user_id = new.user_id) then
    raise exception 'الإعلان ليس من عقارات هذا المكتب';
  end if;
  return new;
end $$;
revoke all on function public.watheq_listing_link_guard() from public, anon, authenticated;
drop trigger if exists listing_link_owner_guard on public.listing_links;
create trigger listing_link_owner_guard before insert or update of listing_id, user_id on public.listing_links
  for each row execute function public.watheq_listing_link_guard();

CREATE OR REPLACE FUNCTION public.watheq_listing_public(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare lk record; l record; pr record;
begin
  if p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into lk from listing_links where token = p_token and not revoked;
  if lk is null then return null; end if;
  select * into l from listings where id = lk.listing_id and user_id = lk.user_id;   -- (v147) إعلان المكتب نفسه
  if l is null then return null; end if;
  select org_name, full_name, billing_phone, account_type into pr from profiles where id = lk.user_id;
  return jsonb_build_object(
    'open', coalesce(l.status, 'available') in ('available', 'reserved'),
    'status', coalesce(l.status, 'available'),
    'code', l.code, 'kind', l.kind, 'offer_type', l.offer_type, 'title', l.title,
    'district', l.district, 'city', l.city, 'price', l.price, 'area', l.area,
    'rooms', l.rooms, 'baths', l.baths, 'floor_no', l.floor_no, 'building_age', l.building_age,
    'furnished', l.furnished, 'street_count', l.street_count, 'plan_no', l.plan_no,
    'note', null,
    'map_url', case when coalesce(l.status, 'available') in ('available', 'reserved') then l.map_url else null end,
    'ad_license_no', case when l.ad_license_no is not null and (l.ad_license_end is null or l.ad_license_end >= watheq_today())
                          then l.ad_license_no end,
    'owner_id', lk.user_id, 'listing_id', l.id,
    'office', jsonb_build_object('name', coalesce(pr.org_name, pr.full_name), 'phone', pr.billing_phone)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_reverse_payment(p_payment uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pay payments%rowtype; t tenants%rowtype; pt past_tenancies%rowtype; office uuid; actor uuid;
        credit numeric; s record; pid uuid;
begin
  perform set_config('watheq.in_fn', '1', true);
  select * into pay from payments where id = p_payment for update;
  if not found then raise exception 'الدفعة غير موجودة'; end if;
  if pay.amount <= 0 then raise exception 'هذا الصفّ عكسٌ أصلًا ولا يُعكس'; end if;
  if exists (select 1 from payments where reverses = p_payment) then raise exception 'سبق عكس هذه الدفعة'; end if;
  /* (v147) دفعة خُصمت من الضمان عند الإخلاء: عكسها وحدها يترك الضمان «مستخدمًا» في الأمانات بينما
     يعود المبلغ دينًا على المستأجر — يختفي المبلغ من الحسابين */
  if coalesce(pay.reference, '') = 'الضمان' and pay.method = 'other' and coalesce(pay.note, '') like 'من مبلغ الضمان%' then
    raise exception 'هذه الدفعة من تسوية الضمان عند الإخلاء — لا تُعكس وحدها (الضمان يبقى مخصومًا في الأمانات). صحّح التسوية من «الضمان وحصص العدادات»';
  end if;
  select user_id into office from properties where id = pay.property_id for update;
  if auth.uid() is not null then
    if not watheq_perm(office, 'undo_actions') then raise exception 'not authorized'; end if;
    actor := auth.uid();
  else
    if p_actor is null or p_actor <> office then raise exception 'not authorized'; end if;
    actor := p_actor;
  end if;

  if pay.past_tenancy_id is not null then
    /* دفعة مستأجر سابق (قبل أرشفته أو سداد دينه بعدها): لا عدّاد لوحدة
       حالية يُمسّ. إن كانت سدادًا لدينه، يعود المتبقي عليه. */
    select * into pt from past_tenancies where id = pay.past_tenancy_id for update;
    if pay.applies_to = 'past_debt' then
      update past_tenancies set debt_paid = debt_paid - pay.amount,
             debt_status = case when debt_status = 'settled' then 'open' else debt_status end
       where id = pay.past_tenancy_id;
    else
      /* دفعة من أيام إقامته عُكست بعد رحيله: صار عليه مبلغها */
      update past_tenancies set debt_amount = debt_amount + pay.amount,
             debt_status = case when debt_status = 'settled' then 'open' else debt_status end
       where id = pay.past_tenancy_id;
    end if;
  elsif pay.applies_to = 'carried' then
    /* سداد دين مرحَّل: يعود الدين، ولا يُمسّ عدّاد الأقساط */
    update tenants set carried_debt = round(coalesce(carried_debt, 0) + pay.amount, 2) where id = pay.tenant_id;
  else
    select * into t from tenants where id = pay.tenant_id for update;
    if not found then raise exception 'الوحدة غير موجودة'; end if;
    if t.term_started_at is not null and pay.created_at < t.term_started_at then
      raise exception 'هذه دفعة من مدة سابقة (قبل التجديد) — لا تُعكس من المدة الحالية. عدّل الدين بدلًا منها.';
    end if;
    /* v58 (30 سبتمبر 2026): قسط أكملته دفعتان لا يُعاد تقييمه بإيجار جديد بأمان */
    if pay.rent_at_payment is not null and pay.rent_at_payment <> coalesce(t.rent_amount, 0)
       and exists (select 1 from payments q
                    where q.tenant_id = pay.tenant_id and q.id <> pay.id and q.amount > 0
                      and coalesce(q.applies_to, 'rent') = 'rent' and q.past_tenancy_id is null
                      and q.created_at >= pay.created_at
                      and not exists (select 1 from payments r where r.reverses = q.id)) then
      raise exception 'v58: تغيّر الإيجار بعد هذه الدفعة (من % إلى %) وسُجّلت بعدها دفعات — اعكس الدفعات الأحدث أولًا أو صحّح يدويًّا',
        pay.rent_at_payment, t.rent_amount;
    end if;
    credit := watheq_credit_of(coalesce(t.paid_periods, 0), coalesce(t.partial_amount, 0), coalesce(t.rent_amount, 0), t.contract_periods, t.last_installment) - watheq_pay_effect(pay.amount, pay.periods_covered, pay.rent_at_payment, t.rent_amount);
    s := watheq_split_credit_t(credit, t.rent_amount, t.contract_periods, t.last_installment);
    update tenants set paid_periods = s.paid, partial_amount = s.partial where id = pay.tenant_id;
  end if;

  update properties set collected = coalesce(collected, 0) - pay.amount where id = pay.property_id;
  insert into payments (user_id, tenant_id, past_tenancy_id, property_id, paid_on, amount, method, periods_covered,
                        note, created_by, reverses, payer_name, unit_label, applies_to)
  values (office, pay.tenant_id, pay.past_tenancy_id, pay.property_id, pay.paid_on, -pay.amount, 'other',
          -coalesce(pay.periods_covered, 0), 'عكس دفعة ' || pay.paid_on::text || ' — ' || p_payment::text,
          actor, p_payment, pay.payer_name, pay.unit_label, pay.applies_to)
  returning id into pid;
  /* فرع الأرشيف لا يملأ s — قراءته بلا تعيين تُسقط الدالة */
  if pay.past_tenancy_id is not null or pay.applies_to = 'carried' then
    return jsonb_build_object('reversed', pay.amount, 'paid_on', pay.paid_on, 'payment_id', pid,
                              'past', pay.past_tenancy_id is not null, 'applies_to', pay.applies_to);
  end if;
  return jsonb_build_object('paid_periods', s.paid, 'partial_amount', s.partial, 'reversed', pay.amount,
                            'paid_on', pay.paid_on, 'payment_id', pid, 'past', false);
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_undo_payment(p_tenant uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t tenants%rowtype; office uuid; actor uuid; last_pay payments%rowtype;
        credit numeric; s record; back numeric := 0; pid uuid;
begin
  perform set_config('watheq.in_fn', '1', true);
  select * into t from tenants where id = p_tenant for update;
  if not found then raise exception 'العقد غير موجود'; end if;
  select user_id into office from properties where id = t.property_id for update;
  if auth.uid() is not null then
    if not watheq_perm(office, 'undo_actions') then raise exception 'not authorized'; end if;
    actor := auth.uid();
  else
    if p_actor is null or p_actor <> office then raise exception 'not authorized'; end if;
    actor := p_actor;
  end if;
  credit := watheq_credit_of(coalesce(t.paid_periods, 0), coalesce(t.partial_amount, 0), coalesce(t.rent_amount, 0), t.contract_periods, t.last_installment);
  select p.* into last_pay from payments p
   where p.tenant_id = p_tenant and p.amount > 0 and coalesce(p.applies_to, 'rent') = 'rent'
     and not exists (select 1 from payments r where r.reverses = p.id)
     and (t.term_started_at is null or p.created_at >= t.term_started_at)
   order by p.created_at desc limit 1;
  if not found and credit <= 0 then raise exception 'لا دفعات مسجّلة للتراجع عنها'; end if;
  -- (v147) آخر دفعة من تسوية الضمان: لا تراجع عنها وحدها (انظر watheq_reverse_payment)
  if found and coalesce(last_pay.reference, '') = 'الضمان' and last_pay.method = 'other' and coalesce(last_pay.note, '') like 'من مبلغ الضمان%' then
    raise exception 'آخر دفعة من تسوية الضمان عند الإخلاء — لا يُتراجع عنها وحدها. صحّح التسوية من «الضمان وحصص العدادات»';
  end if;
  if found then
    back := last_pay.amount;
    s := watheq_split_credit_t(credit - watheq_pay_effect(back, last_pay.periods_covered, last_pay.rent_at_payment, t.rent_amount), t.rent_amount, t.contract_periods, t.last_installment);
    update tenants set paid_periods = s.paid, partial_amount = s.partial where id = p_tenant;
    update properties set collected = coalesce(collected, 0) - back where id = t.property_id;
    insert into payments (user_id, tenant_id, property_id, paid_on, amount, method, periods_covered, note,
                          created_by, reverses, payer_name, unit_label, applies_to)
    values (office, p_tenant, t.property_id, last_pay.paid_on, -back, 'other', -coalesce(last_pay.periods_covered, 0),
            'تراجع عن دفعة بتاريخ ' || last_pay.paid_on::text, actor, last_pay.id,
            last_pay.payer_name, last_pay.unit_label, 'rent')
    returning id into pid;
  else
    s := watheq_split_credit_t(credit - coalesce(t.rent_amount, 0), t.rent_amount, t.contract_periods, t.last_installment);
    update tenants set paid_periods = s.paid, partial_amount = s.partial where id = p_tenant;
    insert into ledger_adjustments (user_id, tenant_id, property_id, kind, delta, amount, note, created_by)
    values (office, p_tenant, t.property_id, 'counter', s.paid - coalesce(t.paid_periods, 0), least(credit, coalesce(t.rent_amount, 0)),
            case when credit < coalesce(t.rent_amount, 0) then 'تصحيح عدّاد: سداد جزئي (' || round(credit, 2) || ') سُجّل قبل وثيق (رصيد افتتاحي) — بلا أثر نقدي' else 'تصحيح عدّاد: دفعة سُدّدت قبل وثيق (رصيد افتتاحي) — بلا أثر نقدي' end, actor);
  end if;
  return jsonb_build_object('paid_periods', s.paid, 'partial_amount', s.partial, 'reversed', back,
                            'paid_on', last_pay.paid_on, 'payment_id', pid, 'opening_balance', last_pay.id is null);
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_payment_to_trust(p_payment uuid, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pay payments%rowtype; t tenants%rowtype; office uuid; rid uuid; rev jsonb;
begin
  if p_kind not in ('deposit_in', 'utility_in') then raise exception 'النوع غير صالح'; end if;
  select * into pay from payments where id = p_payment for update;
  if not found then raise exception 'الدفعة غير موجودة'; end if;
  if pay.amount <= 0 or pay.tenant_id is null or pay.past_tenancy_id is not null
     or coalesce(pay.applies_to, 'rent') <> 'rent' or pay.association_id is not null then
    raise exception 'تُحوَّل دفعات الإيجار للوحدة الحالية فقط';
  end if;
  if exists (select 1 from payments where reverses = p_payment) then raise exception 'هذه الدفعة معكوسة أصلًا'; end if;
  -- (v147) المبلغ عند المالك لا عند المكتب: لا يصير أمانة يحتفظ بها المكتب
  if coalesce(pay.received_by, 'office') = 'owner' then raise exception 'هذه الدفعة استلمها المالك مباشرة — لا تُحوَّل لأمانات المكتب'; end if;
  select user_id into office from properties where id = pay.property_id;
  if not watheq_perm(office, 'undo_actions') then raise exception 'not authorized'; end if;
  select * into t from tenants where id = pay.tenant_id;
  rev := watheq_reverse_payment(p_payment);          -- يعيد العدّاد ويضيف صفّ العكس كما يفعل زرّ «اعكسها»
  insert into trust_ledger (user_id, property_id, tenant_id, unit, kind, amount, entry_on, method, party, reference, note, source_payment, created_by)
  values (office, pay.property_id, pay.tenant_id, coalesce(pay.unit_label, t.unit), p_kind, pay.amount, pay.paid_on,
          case when pay.method in ('transfer','ejar','cash','pos','card','cheque','other') then pay.method else 'other' end,
          coalesce(pay.payer_name, t.name), pay.reference,
          'محوّلة من دفعة إيجار' || coalesce(' — سند ' || pay.receipt_no, ''), p_payment, auth.uid())
  returning id into rid;
  return jsonb_build_object('trust_id', rid, 'reversal', rev);
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_relet_unit(p_tenant uuid, p_debt numeric, p_new jsonb, p_actor uuid DEFAULT NULL::uuid)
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
          t.phone, t.national_id, to_jsonb(t), greatest(0, round(coalesce(p_debt, 0), 2), coalesce(t.carried_debt, 0)),
          case when greatest(coalesce(p_debt, 0), coalesce(t.carried_debt, 0)) > 0 then 'open' else 'settled' end, actor)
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

  perform watheq_apply_tenant_fields(p_tenant,
    /* (v147) أول استحقاق ويوم الدفع من المستأجر الجديد لا من السابق: بلا قيمة في الطلب يُصفَّران */
    jsonb_build_object('phone2', null, 'vat_number', null, 'billing_address', null, 'last_installment', null,
                       'first_due', null, 'billing_anchor_day', null) || p_new,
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

CREATE OR REPLACE FUNCTION public.watheq_assoc_archive(p_assoc uuid, p_archive boolean DEFAULT true)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a associations%rowtype; src0 text := coalesce(current_setting('watheq.src', true), ''); v timestamptz;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into a from associations where id = p_assoc for update;
  if not found or not watheq_can_manage(a.user_id) then raise exception 'not authorized'; end if;
  v := case when coalesce(p_archive, true) then coalesce(a.archived_at, now()) end;
  perform set_config('watheq.src', 'archive', true);
  -- الإرجاع من الأرشيف يبدأ الاستحقاق من الفترة الحالية — لا تُستحق فترات الأرشفة بأثر رجعي
  update associations set archived_at = v,
         /* (v147) الفترة الحالية تُستحق بعد الإرجاع: كان «حتى الحالية» فتسقط الحالية — وفي السنوي سنة كاملة مجانًا */
         accrued_through = case when v is null and a.archived_at is not null
                                then greatest(coalesce(accrued_through, '-infinity'::date),
                                              watheq_hoa_period_start(coalesce(a.fee_period, 'monthly'), coalesce(a.fiscal_start_month, 1),
                                                                      watheq_hoa_cur_period(a) - 1))
                                else accrued_through end
   where id = a.id;
  perform set_config('watheq.src', src0, true);
  insert into hoa_audit (user_id, association_id, actor, source, action)
  values (a.user_id, a.id, auth.uid(), 'archive', case when v is null then 'unarchive' else 'archive' end);
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_hoa_sign(p_token text, p_doc uuid, p_decision text, p_typed_name text, p_comment text DEFAULT NULL::text, p_ip text DEFAULT NULL::text, p_ua text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l hoa_member_links%rowtype; d hoa_documents%rowtype; o owners%rowtype;
        nm text := btrim(regexp_replace(coalesce(p_typed_name, ''), '\s+', ' ', 'g')); n int;
begin
  l := watheq_hoa_link_resolve(p_token);
  if l.id is null then return 'invalid_link'; end if;
  select * into d from hoa_documents
   where id = p_doc and association_id = l.association_id and user_id = l.user_id;
  if not found then return 'not_found'; end if;
  select * into o from owners where id = l.owner_id;
  if o.left_on is not null then return 'former_owner'; end if;
  if d.cancelled_at is not null then return 'cancelled'; end if;
  if not d.requires_signature then return 'not_required'; end if;
  if d.closes_at is not null and d.closes_at < watheq_today() then return 'closed'; end if;
  if p_decision is null or p_decision not in ('approve','reject') then return 'bad_decision'; end if;
  if char_length(nm) not between 1 and 80 then return 'bad_name'; end if;
  if exists (select 1 from hoa_signatures where document_id = d.id and owner_id = l.owner_id
               and decision in ('approve','reject')) then
    return 'duplicate';
  end if;

  /* (v147) قرار واحد لكل وحدة: إن صوّت مالكها السابق (قبل البيع) لا يصوّت المشتري مرة ثانية على المستند نفسه */
  if nullif(btrim(coalesce(o.unit, '')), '') is not null and exists (
       select 1 from hoa_signatures s join owners x on x.id = s.owner_id
        where s.document_id = d.id and s.decision in ('approve','reject') and x.id <> o.id
          and x.association_id = o.association_id and btrim(coalesce(x.unit, '')) = btrim(o.unit)) then
    return 'unit_signed';
  end if;

  update hoa_member_links set last_seen_at = now() where id = l.id;
  insert into hoa_signatures (user_id, association_id, document_id, owner_id, owner_name, unit, link_id,
                              decision, typed_name, comment, doc_sha256, ip, user_agent)
  values (l.user_id, l.association_id, d.id, l.owner_id, o.name, o.unit, l.id, p_decision, nm,
          nullif(left(btrim(coalesce(p_comment, '')), 500), ''), d.body_sha256, left(p_ip, 64), left(p_ua, 300))
  on conflict (document_id, owner_id) where decision in ('approve','reject') do nothing;
  get diagnostics n = row_count;
  return case when n = 1 then 'ok' else 'duplicate' end;
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_hoa_claim_submit(p_token text, p_amount numeric, p_date date, p_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_ip text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l hoa_member_links%rowtype; o owners%rowtype; a associations%rowtype; fee numeric; amt numeric := round(p_amount, 2);
        ref text := nullif(btrim(coalesce(p_ref, '')), ''); nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  l := watheq_hoa_link_resolve(p_token);
  if l.id is null then return 'invalid_link'; end if;
  select * into a from associations where id = l.association_id for update;   -- يسلسل عدّ المعلّقة
  select * into o from owners where id = l.owner_id;
  fee := coalesce(o.fee_override, a.fee, 0);
  if fee <= 0 then return 'no_fee'; end if;
  -- (v147) البائع بلا دين لا يُبلغ عن حوالة (كان يُقبل البلاغ ثم يفشل الاعتماد)
  if o.left_on is not null and coalesce(o.months_late, 0) <= 0 then return 'former_owner'; end if;
  -- (v147) سقف بالفترة كالتسجيل نفسه: السنوي 10 رسوم، الشهري 120
  if amt is null or amt <= 0 or amt > fee * (case when coalesce(a.fee_period, 'monthly') = 'annual' then 10 else 120 end) then return 'bad_amount'; end if;
  if p_date is null or p_date > watheq_today() or p_date < watheq_today() - 90 then return 'bad_date'; end if;
  if (ref is not null and char_length(ref) > 80) or (nt is not null and char_length(nt) > 300) then return 'bad_ref'; end if;
  if (select count(*) from hoa_payment_claims where owner_id = o.id and status = 'pending') >= 3 then return 'too_many'; end if;
  insert into hoa_payment_claims (user_id, association_id, owner_id, link_id, owner_name, unit, amount, transfer_date, bank_ref, note, ip)
  values (l.user_id, l.association_id, o.id, l.id, o.name, o.unit, amt, p_date, ref, nt, left(p_ip, 64));
  update hoa_member_links set last_seen_at = now() where id = l.id;
  return 'ok';
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_tenant_portal(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l tenant_portal_links%rowtype; t tenants%rowtype; tj jsonb; pj jsonb; oj jsonb; since timestamptz; st text;
        seller_vat text; vat_ok boolean;
begin
  l := watheq_tenant_link_resolve(p_token);
  if l.id is null then return null; end if;
  select * into t from tenants where id = l.tenant_id;
  tj := to_jsonb(t);
  select to_jsonb(p) into pj from properties p where p.id = l.property_id;
  select to_jsonb(r) into oj from profiles r where r.id = l.user_id;
  since := case when t.term_started_at is not null and isfinite(t.term_started_at) then t.term_started_at end;
  select s.state into st from watheq_product_state(l.user_id, 'property') s;
  seller_vat := regexp_replace(coalesce(case when pj->>'rent_seller' = 'owner' then pj->>'owner_vat_number' else oj->>'vat_number' end, ''), '\s', '', 'g');
  vat_ok := coalesce((pj->>'vat_enabled')::boolean, false) and seller_vat ~ '^3[0-9]{13}3$';

  update tenant_portal_links set last_seen_at = now() where id = l.id;

  return jsonb_build_object(
    'tenant', jsonb_build_object(
      'name', tj->'name', 'unit', tj->'unit', 'unit_type', tj->'unit_type', 'vat_mode', tj->'vat_mode',
      'rent_amount', tj->'rent_amount', 'contract_start', tj->'contract_start', 'contract_end', tj->'contract_end',
      'payment_frequency', tj->'payment_frequency', 'contract_periods', tj->'contract_periods', 'last_installment', tj->'last_installment',
      'paid_periods', tj->'paid_periods', 'partial_amount', tj->'partial_amount',
      'billing_anchor_day', tj->'billing_anchor_day', 'status', tj->'status', 'move_out_date', tj->'move_out_date',
      'calendar', tj->'calendar', 'first_due', tj->'first_due', 'carried_debt', tj->'carried_debt',
      'contract_no', tj->'contract_no', 'rooms', tj->'rooms', 'baths', tj->'baths', 'acs', tj->'acs',
      'elec_account', tj->'elec_account', 'water_account', tj->'water_account',
      'msg_lang', tj->'msg_lang'),
    'property', jsonb_build_object(
      'name', pj->'name', 'city', pj->'city', 'address', pj->'address', 'property_type', pj->'property_type',
      'usage', pj->'usage', 'vat_enabled', to_jsonb(vat_ok), 'vat_rate', pj->'vat_rate', 'vat_inclusive', pj->'vat_inclusive',
      'grace_days', pj->'grace_days', 'soon_days', pj->'soon_days', 'imminent_days', pj->'imminent_days',
      'expiring_days', pj->'expiring_days'),
    'office', jsonb_build_object(
      'org_name', oj->'org_name', 'billing_name', oj->'billing_name', 'billing_phone', oj->'billing_phone',
      'brand_logo', oj->'brand_logo', 'brand_color', oj->'brand_color',
      'cr_number', oj->'cr_number', 'vat_number', oj->'vat_number',
      'due_soon_days', oj->'due_soon_days', 'due_imminent_days', oj->'due_imminent_days', 'expiring_days', oj->'expiring_days',
      'plan', oj->'plan', 'trial_ends_at', oj->'trial_ends_at', 'subscribed_until', oj->'subscribed_until'),
    'show_balance', l.show_balance,
    'active', coalesce(st, 'expired') <> 'expired',
    'today', watheq_today(),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_on', p.paid_on, 'amount', p.amount, 'method', p.method,
               'reference', p.reference, 'periods_covered', p.periods_covered, 'reverses', p.reverses,
               'applies_to', p.applies_to, 'created_at', p.created_at)
             order by p.paid_on, p.created_at)
        from (select * from payments p0
               where p0.tenant_id = l.tenant_id and p0.user_id = l.user_id
                 and (since is null or p0.created_at >= since)
               order by p0.paid_on desc, p0.created_at desc limit 500) p), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'amount', c.amount, 'transfer_date', c.transfer_date,
               'bank_ref', c.bank_ref, 'status', c.status, 'reject_reason', c.reject_reason,
               'recorded_amount', c.recorded_amount, 'created_at', c.created_at) order by c.created_at desc)
        from (select * from tenant_payment_claims c0 where c0.tenant_id = l.tenant_id
                and watheq_norm_name(c0.tenant_name) = watheq_norm_name(l.tenant_name)
                -- (v147) مستأجر جديد بنفس الاسم لا يرى بلاغات السابق: ما قبل آخر أرشفة للوحدة ليس له
                and c0.created_at > coalesce((select max(pt.archived_at) from past_tenancies pt where pt.unit_row_id = l.tenant_id), '-infinity'::timestamptz)
                order by c0.created_at desc limit 10) c), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category, 'location', r.location,
               'description', r.description, 'status', r.status, 'manager_note', r.manager_note,
               'created_at', r.created_at, 'updated_at', r.updated_at, 'closed_at', r.closed_at,
               'log', coalesce((select jsonb_agg(jsonb_build_object('to', a.detail->>'to', 'note', a.detail->>'note', 'at', a.created_at) order by a.id)
                                  from tenant_portal_audit a
                                 where a.action = 'request_status' and a.detail->>'request_id' = r.id::text
                                   and a.user_id = l.user_id), '[]'::jsonb)) order by r.created_at desc)
        from (select * from tenant_requests r0 where r0.tenant_id = l.tenant_id
                and watheq_norm_name(r0.tenant_name) = watheq_norm_name(l.tenant_name)
                and r0.created_at > coalesce((select max(pt.archived_at) from past_tenancies pt where pt.unit_row_id = l.tenant_id), '-infinity'::timestamptz)
                order by r0.created_at desc limit 10) r), '[]'::jsonb)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_tenant_claim_approve(p_claim uuid, p_amount numeric, p_method text DEFAULT 'transfer'::text, p_note text DEFAULT NULL::text, p_paid_on date DEFAULT NULL::date, p_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c tenant_payment_claims%rowtype; office uuid; t tenants%rowtype; r jsonb; pay payments%rowtype;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into c from tenant_payment_claims where id = p_claim for update;
  if not found then raise exception 'البلاغ غير موجود'; end if;
  select user_id into office from properties where id = c.property_id;
  if office is null or office is distinct from c.user_id or not watheq_perm(office, 'record_payments') then raise exception 'not authorized'; end if;
  if c.status = 'approved' then
    return jsonb_build_object('duplicate', true, 'claim_id', c.id, 'payment_id', c.approved_payment_id);
  end if;
  if c.status = 'rejected' then raise exception 'رُفض هذا البلاغ من قبل'; end if;
  if c.tenant_id is null then raise exception 'الوحدة حُذفت — سجّل المبلغ يدويًّا إن لزم'; end if;
  select * into t from tenants where id = c.tenant_id;
  if not found or t.property_id is distinct from c.property_id then raise exception 'الوحدة نُقلت أو حُذفت — سجّل المبلغ يدويًّا'; end if;
  -- المستأجر تغيّر بعد البلاغ (إعادة تأجير): الاعتماد كان سيُسجّل المبلغ للمستأجر الجديد
  if coalesce(t.status, 'active') = 'vacated' or watheq_norm_name(t.name) <> watheq_norm_name(c.tenant_name)
     -- (v147) نفس الاسم لا يكفي: بلاغ قبل آخر إعادة تأجير يخصّ المستأجر السابق
     or c.created_at <= coalesce((select max(pt.archived_at) from past_tenancies pt where pt.unit_row_id = t.id), '-infinity'::timestamptz) then
    raise exception 'تغيّر مستأجر الوحدة بعد البلاغ — لا يُعتمد هنا. سجّله على المستأجر السابق أو ارفضه';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'المبلغ يجب أن يكون أكبر من صفر'; end if;

  r := watheq_record_payment(p_tenant => c.tenant_id, p_amount => round(p_amount, 2),
         p_method => coalesce(nullif(p_method, ''), 'transfer'),
         p_note => coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'حوالة أبلغ عنها المستأجر'),
         p_paid_on => coalesce(p_paid_on, c.transfer_date),
         p_reference => coalesce(nullif(btrim(coalesce(p_reference, '')), ''), c.bank_ref));
  select * into pay from payments where id = (r->>'payment_id')::uuid;
  if not found or pay.tenant_id is distinct from c.tenant_id then raise exception 'تعارض في تسجيل الحوالة'; end if;

  update tenant_payment_claims set status = 'approved', approved_payment_id = pay.id, recorded_amount = pay.amount,
         decided_at = now(), decided_by = auth.uid() where id = c.id;
  insert into tenant_portal_audit (user_id, property_id, tenant_id, actor, action, detail)
  values (office, c.property_id, c.tenant_id, auth.uid(), 'claim_approve',
          jsonb_build_object('claim_id', c.id, 'claimed', c.amount, 'recorded', pay.amount, 'payment_id', pay.id));
  return r || jsonb_build_object('claim_id', c.id);
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_tech_link_open(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare l maintenance_tech_links%rowtype; st text; r tenant_requests%rowtype; pj record; o record; t record; res jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into l from maintenance_tech_links where token = p_token;
  if not found then return null; end if;
  st := watheq_tech_link_state(l);
  if st = 'invalid' then return null; end if;
  select nullif(btrim(coalesce(billing_name, org_name, '')), '') as org, nullif(btrim(coalesce(billing_phone, '')), '') as phone into o from profiles where id = l.user_id;
  res := jsonb_build_object('state', st, 'office', jsonb_build_object('name', o.org, 'phone', o.phone), 'used_at', l.used_at, 'expires_at', l.expires_at);
  if st <> 'ok' then return res; end if;
  select * into r from tenant_requests where id = l.request_id;
  select p.name, p.city, p.address, p.property_type into pj from properties p where p.id = l.property_id;
  update maintenance_tech_links set views = views + 1, last_seen_at = now() where id = l.id;
  res := res || jsonb_build_object('office_id', l.user_id, 'request_id', r.id, 'request', jsonb_build_object('category', r.category, 'location', r.location, 'description', r.description, 'priority', r.priority, 'status', r.status, 'unit', r.unit, 'visit_date', r.visit_date, 'tech_name', r.tech_name, 'created_at', r.created_at), 'property', jsonb_build_object('name', pj.name, 'city', pj.city, 'address', pj.address, 'property_type', pj.property_type));
  if l.show_tenant_phone and r.tenant_id is not null then
    select btrim(x.name) as name, nullif(btrim(coalesce(x.phone, '')), '') as phone into t from tenants x where x.id = r.tenant_id and coalesce(x.status, 'active') <> 'vacated'
      -- (v147) بعد إعادة التأجير لا يُعرض جوال المستأجر الجديد على طلب السابق
      and r.created_at > coalesce((select max(pt.archived_at) from past_tenancies pt where pt.unit_row_id = x.id), '-infinity'::timestamptz);
    if t.phone is not null then res := res || jsonb_build_object('tenant', jsonb_build_object('name', t.name, 'phone', t.phone)); end if;
  end if;
  return res;
end $function$;

CREATE OR REPLACE FUNCTION public.watheq_actor_names(office uuid)
 RETURNS TABLE(actor_id uuid, actor_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id, coalesce(p.full_name, p.org_name, 'صاحب المكتب')
  from profiles p where p.id = office and watheq_can_read(office)
  union all
  select tm.member_id, coalesce(tm.member_name, 'موظف')
  from team_members tm where tm.owner_id = office and watheq_can_read(office)
  union all
  -- (v147) موظف حُذف من الفريق يبقى اسمه على ما سجّله (كان يصير «موظف»)
  select p.id, coalesce(nullif(btrim(p.full_name), ''), 'موظف') || ' (سابق)'
  from profiles p
  where watheq_can_read(office) and p.id <> office
    and not exists (select 1 from team_members tm2 where tm2.owner_id = office and tm2.member_id = p.id)
    and p.id in (select distinct created_by from payments where user_id = office and created_by is not null);
$function$;

CREATE OR REPLACE FUNCTION public.watheq_schema_snapshot()
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare out text := '';
        r record;
begin
  out := out || '-- وثيق: لقطة مخطط public — ' || to_char(now() at time zone 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || E' (الرياض)\n'
             || E'set check_function_bodies = off;\n\n';

  /* ١) الأنواع (enum) */
  for r in
    select t.typname, string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) as labels
    from pg_type t join pg_namespace n on n.oid = t.typnamespace join pg_enum e on e.enumtypid = t.oid
    where n.nspname = 'public' group by t.typname order by t.typname
  loop
    out := out || format(E'do $t$ begin create type public.%I as enum (%s); exception when duplicate_object then null; end $t$;\n', r.typname, r.labels);
  end loop;

  /* ١-ب) عدّادات الترقيم (sequences) — قبل الجداول: عمود «default nextval(...)» يرفض الإنشاء بلا عدّاده.
     (v146) كانت غائبة ففشل إنشاء 5 جداول عند الاسترجاع إلى قاعدة فارغة. عدّادات أعمدة identity
     تُنشأ مع العمود نفسه فلا تُكتب هنا (اعتمادها داخلي 'i'). */
  for r in
    select c.relname, format_type(s.seqtypid, null) as typ, s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle
    from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_sequence s on s.seqrelid = c.oid
    where n.nspname = 'public' and c.relkind = 'S'
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('i', 'e'))
    order by c.relname
  loop
    out := out || format(E'create sequence if not exists public.%I as %s start with %s increment by %s minvalue %s maxvalue %s cache %s%s;\n',
                         r.relname, r.typ, r.seqstart, r.seqincrement, r.seqmin, r.seqmax, r.seqcache, case when r.seqcycle then ' cycle' else '' end);
  end loop;

  /* ٢) الجداول بأعمدتها */
  for r in
    select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
    order by c.relname
  loop
    out := out || format(E'\ncreate table if not exists public.%I (\n', r.relname) || coalesce((
      select string_agg(format('  %I %s', a.attname, format_type(a.atttypid, a.atttypmod))
               || case when a.attidentity = 'a' then ' generated always as identity'
                       when a.attidentity = 'd' then ' generated by default as identity' else '' end
               || case when a.attgenerated = 's' then ' generated always as (' || pg_get_expr(ad.adbin, ad.adrelid) || ') stored'
                       when ad.adbin is not null and a.attidentity = '' then ' default ' || pg_get_expr(ad.adbin, ad.adrelid) else '' end
               || case when a.attnotnull then ' not null' else '' end, E',\n' order by a.attnum)
      from pg_attribute a left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
      where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped), '') || E'\n);\n';
  end loop;

  /* ٢-ب) ربط كل عدّاد بعموده (owned by) — به يعمل pg_get_serial_sequence فيضبط الاسترجاع العدّاد بعد آخر رقم */
  for r in
    select c.relname as seq, t.relname as tbl, a.attname as col
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_depend d on d.objid = c.oid and d.deptype = 'a' and d.classid = 'pg_class'::regclass and d.refclassid = 'pg_class'::regclass
         join pg_class t on t.oid = d.refobjid join pg_attribute a on a.attrelid = t.oid and a.attnum = d.refobjsubid
    where n.nspname = 'public' and c.relkind = 'S' order by c.relname
  loop
    out := out || format(E'alter sequence public.%I owned by public.%I.%I;\n', r.seq, r.tbl, r.col);
  end loop;

  /* ٣) الدوال (قبل القيود: قيود التحقق قد تستدعي دالة) */
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    order by p.proname, p.oid
  loop
    out := out || E'\n' || pg_get_functiondef(r.oid) || E';\n';
  end loop;

  /* ٤) القيود: المفتاح الأساسي والفريد والتحقق أولًا، ثم الخارجية */
  for r in
    select c.relname, k.conname, pg_get_constraintdef(k.oid) as def, k.contype
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and k.contype in ('p', 'u', 'c', 'f', 'x')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
    order by case k.contype when 'p' then 0 when 'u' then 1 when 'c' then 2 when 'x' then 3 else 4 end, c.relname, k.conname
  loop
    /* قيد يشير لجدول خارج public (auth.users) أو موجود مسبقًا يُترك بإشعار — لا يُسقط بقية المخطط */
    out := out || format(E'do $c$ begin alter table public.%I add constraint %I %s; exception when duplicate_object or duplicate_table or invalid_table_definition or undefined_table or undefined_object then raise notice %L, sqlerrm; end $c$;\n',
                         r.relname, r.conname, r.def, 'skipped constraint ' || r.conname || ': %');
  end loop;

  /* ٥) الفهارس غير المرتبطة بقيد */
  for r in
    select pg_get_indexdef(i.indexrelid) as def
    from pg_index i join pg_class ci on ci.oid = i.indexrelid join pg_class ct on ct.oid = i.indrelid
         join pg_namespace n on n.oid = ct.relnamespace
    where n.nspname = 'public' and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
      and not exists (select 1 from pg_depend d where d.objid = ct.oid and d.deptype = 'e')
    order by ct.relname, ci.relname
  loop
    out := out || replace(replace(r.def, 'CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS '), 'CREATE UNIQUE INDEX ', 'CREATE UNIQUE INDEX IF NOT EXISTS ')
                         || E';\n';
  end loop;

  /* ٦) العروض */
  for r in
    select c.relname, pg_get_viewdef(c.oid, true) as def
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
    order by c.relname
  loop
    out := out || format(E'\ncreate or replace view public.%I as\n%s\n', r.relname, r.def);
  end loop;

  /* ٧) المشغّلات */
  for r in
    select pg_get_triggerdef(t.oid) as def
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
    order by c.relname, t.tgname
  loop
    out := out || replace(r.def, 'CREATE TRIGGER ', 'CREATE OR REPLACE TRIGGER ') || E';\n';
  end loop;

  /* ٨) الصلاحيات على الصفوف (RLS) وسياساتها */
  for r in
    select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity order by c.relname
  loop
    out := out || format(E'alter table public.%I enable row level security;\n', r.relname)
               || case when r.relforcerowsecurity then format(E'alter table public.%I force row level security;\n', r.relname) else '' end;
  end loop;
  for r in
    select c.relname, p.polname, p.polpermissive, p.polcmd,
           case when p.polroles = '{0}'::oid[] then 'public'
                else (select string_agg(quote_ident(a.rolname), ', ') from pg_roles a where a.oid = any(p.polroles)) end as roles,
           pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as chk
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' order by c.relname, p.polname
  loop
    out := out || format(E'drop policy if exists %I on public.%I;\n', r.polname, r.relname)
               || format('create policy %I on public.%I as %s for %s to %s', r.polname, r.relname,
                         case when r.polpermissive then 'permissive' else 'restrictive' end,
                         case r.polcmd when 'r' then 'select' when 'a' then 'insert' when 'w' then 'update' when 'd' then 'delete' else 'all' end,
                         r.roles)
               || coalesce(' using (' || r.qual || ')', '') || coalesce(' with check (' || r.chk || ')', '') || E';\n';
  end loop;

  /* ٩) الامتيازات (v146) — بدونها ترجع القاعدة بامتيازات Supabase الافتراضية: كل دالة قابلة للتشغيل من
     الزائر، وهذا يلغي ما سحبناه عمدًا (v92 وما بعده). نسحب الكل ثم نمنح ما هو ممنوح فعلًا اليوم. */
  for r in
    select p.oid::regprocedure::text as sig,
           (select string_agg(distinct quote_ident(g.rolname), ', ') from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
              join pg_roles g on g.oid = x.grantee where x.privilege_type = 'EXECUTE' and g.rolname in ('anon', 'authenticated', 'service_role')) as roles,
           exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0 and x.privilege_type = 'EXECUTE') as pub
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    order by 1
  loop
    out := out || format(E'revoke all on function %s from public, anon, authenticated, service_role;\n', r.sig)
               || case when r.pub then format(E'grant execute on function %s to public;\n', r.sig) else '' end
               || case when r.roles is not null then format(E'grant execute on function %s to %s;\n', r.sig, r.roles) else '' end;
  end loop;
  for r in
    select c.relname, c.relkind,
           (select string_agg(format('grant %s on public.%I to %I;', x.privs, c.relname, x.rolname), E'\n' order by x.rolname)
              from (select g.rolname, string_agg(a.privilege_type, ', ' order by a.privilege_type) as privs
                      from aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's'::"char" else 'r'::"char" end, c.relowner))) a
                      join pg_roles g on g.oid = a.grantee
                     where g.rolname in ('anon', 'authenticated', 'service_role')
                       and a.privilege_type <> 'MAINTAIN'  -- Postgres 17 فقط: يُسقط سطر المنح كله على قاعدة أقدم
                     group by g.rolname) x) as grants
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'S')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('e', 'i'))
    order by c.relname
  loop
    out := out || format(E'revoke all on %s public.%I from public, anon, authenticated, service_role;\n', case when r.relkind = 'S' then 'sequence' else 'table' end, r.relname)
               || coalesce(replace(r.grants, 'grant ', 'grant ') || E'\n', '');
  end loop;
  /* (v147) منح الأعمدة (55 في الإنتاج، مثل تعديل الدفعة بأعمدة محددة): كانت تسقط من النسخة فيُسترجع
     المخطط بلا صلاحيات أعمدة */
  for r in
    select c.relname, a.attname, g.rolname, string_agg(x.privilege_type, ', ' order by x.privilege_type) as privs
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(a.attacl) x
      join pg_roles g on g.oid = x.grantee
     where n.nspname = 'public' and a.attacl is not null and not a.attisdropped and a.attnum > 0
       and g.rolname in ('anon', 'authenticated', 'service_role')
     group by c.relname, a.attname, g.rolname
     order by c.relname, a.attname, g.rolname
  loop
    out := out || format(E'grant %s (%I) on public.%I to %I;\n', r.privs, r.attname, r.relname, r.rolname);
  end loop;

  return out;
end $function$;


commit;
