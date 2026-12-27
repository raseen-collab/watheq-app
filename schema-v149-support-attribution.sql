-- ============================================================
-- وثيق schema-v149 — «مين عدّل؟»: تعديل الدعم يُكتب باسم الدعم ومن طلبه (27 ديسمبر 2026)
--
-- تعديل الدعم على بيانات مكتب بطلبه كان يُسجَّل بلا اسم، أو باسم صاحب المكتب نفسه.
-- الآن: كل تعديل يأتي من خارج التطبيق على المستأجرين/الدفعات/العقارات/المصروفات يحمل support_for.
--   select set_config('watheq.support_for', 'اسم الموظف — واتساب', true);   -- قبل التعديل، في المعاملة نفسها
-- وإن نُسي الاسم كُتب «لم يُذكر» ولا يُنسب لأحد من المكتب.
-- التطبيق (session_user = authenticator) لا يستطيع كتابة هذا العمود ولا ادّعاءه.
-- ============================================================
begin;
alter table public.audit_log add column if not exists support_for text;
alter table public.ledger_adjustments add column if not exists support_for text;

create or replace function public.watheq_support_for(p_op text, p_table text)
returns text language plpgsql stable set search_path to 'public', 'pg_temp' as $$
declare v text;
begin
  if session_user = 'authenticator' then return null; end if;   -- كل ما يأتي من التطبيق
  v := nullif(btrim(coalesce(current_setting('watheq.support_for', true), '')), '');
  if v is not null then return left(v, 120); end if;
  if p_op in ('UPDATE', 'DELETE') and p_table in ('tenants', 'payments', 'properties', 'expenses', 'ledger_adjustments') then return 'لم يُذكر'; end if;
  return null;
end $$;
revoke all on function public.watheq_support_for(text, text) from public, anon, authenticated;

create or replace function public.watheq_audit()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  o jsonb; n jsonb; ch jsonb; office uuid; rid text; k text;
  noise constant text[] := array['updated_at', 'collected'];
begin
  begin
    if tg_op <> 'INSERT' then o := to_jsonb(old) - 'ip' - 'token' - 'token_hash'; end if;
    if tg_op <> 'DELETE' then n := to_jsonb(new) - 'ip' - 'token' - 'token_hash'; end if;
    if tg_op = 'UPDATE' then
      ch := '{}'::jsonb;
      for k in select jsonb_object_keys(n) loop
        if (o -> k) is distinct from (n -> k) and not (k = any (noise)) then ch := ch || jsonb_build_object(k, n -> k); end if;
      end loop;
      if ch = '{}'::jsonb then return null; end if;
      n := ch;
    end if;
    rid := coalesce(o, n) ->> 'id';
    if tg_argv[0] = 'property' then
      select p.user_id into office from public.properties p where p.id = (coalesce(o, n) ->> 'property_id')::uuid;
      if office is null then
        select a.user_id into office from public.audit_log a
         where a.table_name = 'properties' and a.row_id = coalesce(o, n) ->> 'property_id' order by a.id desc limit 1;
      end if;
    elsif tg_argv[0] = 'association' then
      select s.user_id into office from public.associations s where s.id = (coalesce(o, n) ->> 'association_id')::uuid;
      if office is null then
        select a.user_id into office from public.audit_log a
         where a.table_name = 'associations' and a.row_id = coalesce(o, n) ->> 'association_id' order by a.id desc limit 1;
      end if;
    else
      office := (coalesce(o, n) ->> 'user_id')::uuid;
    end if;
    if office is not null then
      insert into public.audit_log (user_id, table_name, row_id, op, actor, old_row, new_row, support_for)
      values (office, tg_table_name, rid, tg_op, auth.uid(), o, n, public.watheq_support_for(tg_op, tg_table_name::text));
    end if;
  exception when others then
    null;
  end;
  if tg_op = 'DELETE' then return old; end if;
  return null;
end $function$;

create or replace function public.tenants_counter_audit()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare office uuid; note text;
begin
  if current_setting('watheq.in_fn', true) = '1' then return new; end if;
  if tg_op = 'UPDATE'
     and new.paid_periods is not distinct from old.paid_periods
     and new.partial_amount is not distinct from old.partial_amount then return new; end if;
  if tg_op = 'INSERT' and coalesce(new.paid_periods, 0) = 0 and coalesce(new.partial_amount, 0) = 0 then return new; end if;

  select user_id into office from properties where id = new.property_id;
  note := case
    when tg_op = 'INSERT' then 'رصيد افتتاحي عند الإضافة: ' || coalesce(new.paid_periods, 0) || ' دفعات'
                              || case when coalesce(new.partial_amount, 0) > 0 then ' + جزئي ' || new.partial_amount else '' end
    when old.status = 'vacated' and new.status = 'active' then 'إعادة تأجير: تصفير العدّاد (كان ' || coalesce(old.paid_periods, 0) || ')'
    when new.term_started_at is distinct from old.term_started_at and new.term_started_at <> '-infinity'::timestamptz
         then 'تجديد العقد: بدأت مدة جديدة (كان المسدَّد ' || coalesce(old.paid_periods, 0) || ')'
    else 'تعديل يدوي للعدّاد: من ' || coalesce(old.paid_periods, 0) || ' إلى ' || coalesce(new.paid_periods, 0)
         || case when new.partial_amount is distinct from old.partial_amount
                 then ' · الجزئي من ' || coalesce(old.partial_amount, 0) || ' إلى ' || coalesce(new.partial_amount, 0) else '' end
  end;
  insert into ledger_adjustments (user_id, tenant_id, property_id, kind, delta, amount, note, created_by, support_for)
  values (office, new.id, new.property_id, 'counter',
          coalesce(new.paid_periods, 0) - case when tg_op = 'INSERT' then 0 else coalesce(old.paid_periods, 0) end,
          new.rent_amount, note, auth.uid(), public.watheq_support_for(tg_op, 'tenants'));
  return new;
end $function$;
revoke all on function public.watheq_audit() from public, anon, authenticated;
revoke all on function public.tenants_counter_audit() from public, anon, authenticated;
commit;
