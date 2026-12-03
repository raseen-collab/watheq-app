-- ============================================================
-- وثيق — v107: «من استلم المبلغ؟» على الدفعة (3 ديسمبر 2026)
-- طلب مكتب الأولى: بعض المستأجرين يحوّلون للمالك مباشرة، فتُسجَّل الدفعة
-- كأن المكتب قبضها ويختلّ كشف المالك.
--
--   payments.received_by: 'office' (الافتراضي) | 'owner' (المالك مباشرة)
--   • ملف المستأجر لا يتغيّر: القسط مسدَّد وله سند.
--   • تقرير المالك: «محوَّل للمالك مباشرة» يُطرح من المستحق تحويله.
--   • الأتعاب تُحسب على كل المحصَّل (قرار عبيد 3 ديسمبر) — قد يصير
--     المستحق سالبًا = «مستحق للمكتب من المالك».
--   • صفّ العكس يرث قيمة دفعته (trigger) فتتصفّى المجاميع.
--   • الضبط من دالة واحدة watheq_set_received_by (record_payments أو undo_actions)
--     وتُسجَّل في payment_edits.
-- آمن لإعادة التشغيل. لا يحذف بيانات.
-- ============================================================

alter table public.payments add column if not exists received_by text not null default 'office';
alter table public.payments drop constraint if exists payments_received_by_chk;
alter table public.payments add constraint payments_received_by_chk check (received_by in ('office', 'owner'));

-- 1) العكس يرث جهة الاستلام من دفعته
create or replace function public.watheq_payment_received_by_mirror()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
declare v text;
begin
  if new.reverses is not null then
    select received_by into v from public.payments where id = new.reverses;
    new.received_by := coalesce(v, 'office');
  end if;
  return new;
end $$;
drop trigger if exists payments_received_by_mirror on public.payments;
create trigger payments_received_by_mirror before insert on public.payments
  for each row execute function public.watheq_payment_received_by_mirror();

-- 2) ضبط جهة الاستلام
create or replace function public.watheq_set_received_by(p_payment uuid, p_by text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare pay payments%rowtype;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  if p_by not in ('office', 'owner') then raise exception 'جهة الاستلام غير صالحة'; end if;
  select * into pay from payments where id = p_payment for update;
  if not found then raise exception 'الدفعة غير موجودة'; end if;
  if not (watheq_perm(pay.user_id, 'record_payments') or watheq_perm(pay.user_id, 'undo_actions')) then
    raise exception 'not authorized';
  end if;
  if pay.amount <= 0 or pay.reverses is not null then raise exception 'صفّ العكس يتبع دفعته الأصلية'; end if;
  if pay.association_id is not null or pay.owner_id is not null then
    raise exception 'دفعات الجمعيات تُقبض للجمعية — لا جهة استلام لها';
  end if;
  if pay.received_by = p_by then
    return jsonb_build_object('changed', false, 'payment_id', pay.id, 'received_by', p_by);
  end if;
  perform set_config('watheq.in_fn', '1', true);
  update payments set received_by = p_by where id = pay.id or reverses = pay.id;
  insert into payment_edits (user_id, payment_id, actor, before, after)
  values (pay.user_id, pay.id, auth.uid(),
          jsonb_build_object('received_by', pay.received_by), jsonb_build_object('received_by', p_by));
  return jsonb_build_object('changed', true, 'payment_id', pay.id, 'received_by', p_by);
end $$;
revoke all on function public.watheq_set_received_by(uuid, text) from public, anon;
grant execute on function public.watheq_set_received_by(uuid, text) to authenticated;

-- 3) نقل الدفعة بين الأقساط والدين المرحَّل (v102) يحفظ جهة الاستلام للدفعة الجديدة
create or replace function public.watheq_reclassify_payment(p_payment uuid, p_to text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare pay payments%rowtype; t tenants%rowtype; office uuid; rev jsonb; rec jsonb; v_from text; nid uuid;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  if p_to not in ('rent', 'carried') then raise exception 'التصنيف غير صالح'; end if;
  select * into pay from payments where id = p_payment for update;
  if not found then raise exception 'الدفعة غير موجودة'; end if;
  select user_id into office from properties where id = pay.property_id;
  if not watheq_perm(office, 'undo_actions') or not watheq_perm(office, 'record_payments') then raise exception 'not authorized'; end if;
  v_from := coalesce(pay.applies_to, 'rent');
  if pay.amount <= 0 or pay.reverses is not null or pay.tenant_id is null or pay.past_tenancy_id is not null
     or pay.association_id is not null or pay.owner_id is not null or v_from not in ('rent', 'carried') then
    raise exception 'تُنقل دفعات الإيجار والدين المرحَّل للوحدة الحالية فقط';
  end if;
  if v_from = p_to then raise exception 'الدفعة مصنّفة كذلك أصلًا'; end if;
  if exists (select 1 from payments where reverses = p_payment) then raise exception 'هذه الدفعة معكوسة أصلًا'; end if;

  rev := watheq_reverse_payment(p_payment);   -- يعيد العدّاد أو الدين ويضيف صفّ العكس (ويرفض دفعة مدة سابقة)
  select * into t from tenants where id = pay.tenant_id;

  if p_to = 'carried' then
    -- يرفض إن كان المبلغ أكبر من الدين المرحَّل — فيُلغى العكس معه (المعاملة كلها)
    rec := watheq_record_carried_payment(pay.tenant_id, pay.amount, pay.paid_on, pay.method, pay.reference, null);
  else
    rec := watheq_record_payment(pay.tenant_id, pay.amount, pay.method, null, pay.paid_on, null, pay.reference);
  end if;
  nid := (rec->>'payment_id')::uuid;
  update payments set note = left(concat_ws(' — ',
           case when p_to = 'carried' then 'سداد دين مرحَّل' end,
           'منقولة من ' || case when v_from = 'rent' then 'الأقساط' else 'الدين المرحَّل' end
             || coalesce(' (سند ' || pay.receipt_no || ')', ''),
           nullif(pay.note, '')), 1000),
         received_by = pay.received_by   -- (v107)
   where id = nid;
  return jsonb_build_object('reversal', rev, 'new_payment', rec, 'payment_id', nid, 'from', v_from, 'to', p_to);
end $function$;

-- 4) سند القبض من رابط المستأجر يحمل جهة الاستلام (يُطبع «سُدّد للمالك مباشرة»)
create or replace function public.watheq_tenant_receipt(p_token text, p_payment uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare l tenant_portal_links%rowtype; t tenants%rowtype; pay payments%rowtype; rev payments%rowtype;
        pj jsonb; oj jsonb;
begin
  l := watheq_tenant_link_resolve(p_token);
  if l.id is null then return null; end if;
  select * into pay from payments
   where id = p_payment and tenant_id = l.tenant_id and user_id = l.user_id
     and amount > 0 and reverses is null;
  if not found then return null; end if;
  select * into t from tenants where id = l.tenant_id;
  select * into rev from payments where reverses = pay.id limit 1;
  select to_jsonb(p) into pj from properties p where p.id = l.property_id;
  select to_jsonb(r) into oj from profiles r where r.id = l.user_id;
  return jsonb_build_object(
    'payment', jsonb_build_object('id', pay.id, 'paid_on', pay.paid_on, 'amount', pay.amount, 'method', pay.method,
      'reference', pay.reference, 'periods_covered', pay.periods_covered, 'applies_to', pay.applies_to,
      'receipt_no', pay.receipt_no, 'created_at', pay.created_at,
      'payer_name', pay.payer_name, 'unit_label', pay.unit_label, 'note', pay.note,
      'received_by', pay.received_by,   -- (v107)
      'reversed_on', case when rev.id is not null then rev.created_at end),
    'tenant', jsonb_build_object('name', t.name, 'unit', t.unit, 'unit_type', t.unit_type, 'contract_no', t.contract_no,
      'payment_frequency', t.payment_frequency, 'vat_mode', t.vat_mode),
    'property', jsonb_build_object('name', pj->'name', 'city', pj->'city', 'property_type', pj->'property_type',
      'vat_enabled', pj->'vat_enabled', 'vat_rate', pj->'vat_rate', 'vat_inclusive', pj->'vat_inclusive'),
    'office', jsonb_build_object('org_name', oj->'org_name', 'billing_name', oj->'billing_name',
      'brand_logo', oj->'brand_logo', 'brand_color', oj->'brand_color',
      'billing_phone', oj->'billing_phone', 'cr_number', oj->'cr_number', 'vat_number', oj->'vat_number'));
end $function$;
