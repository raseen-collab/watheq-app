-- ============================================================
-- وثيق — v135 (15 ديسمبر 2026، طلب مكتب التميز: «إضافة عقارات مو فقط للمدير»)
--
-- صلاحية جديدة add_properties «إضافة العقارات وتعديل بياناتها»:
--   • افتراضيًّا للمدير فقط (كما كان)، ويمنحها صاحب المكتب لأي موظف (محاسب مثلًا).
--   • الإضافة لمن صلاحيته «كل العقارات» — قيد zz_scope القائم يرفضها لغيره كما هو.
--   • التعديل يشمل بيانات العقار (الاسم، المالك، الأتعاب…) دون أرشفته:
--     الأرشفة تبقى لصاحب المكتب والمدير (حارس أدناه). الحذف لصاحب المكتب فقط كما هو.
--   • التراجع والحذف (undo_actions) لا يتغيّر: للمدير وحده.
-- آمن لإعادة التشغيل. لا يحذف بيانات.
-- ============================================================

-- 1) افتراضي الصلاحية في القاعدة (نسخة v… مع سطر واحد جديد)
create or replace function public.watheq_perm(office uuid, perm text)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare m record; v jsonb; def boolean;
begin
  if perm = 'edit_units' then perm := 'edit_tenants'; end if;
  if office = auth.uid() then return true; end if;
  select role, perms into m from team_members
   where owner_id = office and member_id = auth.uid();
  if not found then return false; end if;

  -- التراجع والحذف: للمدير فقط، ولا يفتحه استثناء صريح
  if perm = 'undo_actions' then return m.role = 'manager'; end if;

  v := m.perms -> perm;
  if v is not null and jsonb_typeof(v) = 'boolean' then
    return v::text = 'true';
  end if;

  def := case perm
    when 'record_payments'   then m.role in ('manager','collector')
    when 'issue_invoices'    then m.role in ('manager','collector')
    when 'send_reminders'    then m.role in ('manager','collector')
    when 'add_notes'         then m.role in ('manager','collector')
    when 'view_activity'     then true
    when 'edit_tenants'      then m.role = 'manager'
    when 'renew_contracts'   then m.role = 'manager'
    when 'move_out'          then m.role = 'manager'
    when 'manage_expenses'   then m.role = 'manager'
    when 'manage_listings'   then m.role = 'manager'
    when 'manage_compliance' then m.role = 'manager'
    when 'view_financials'   then m.role = 'manager'
    when 'owner_links'       then m.role = 'manager'
    when 'export_data'       then m.role = 'manager'
    when 'add_properties'    then m.role = 'manager'   -- v135
    else false end;
  return coalesce(def, false);
end $function$;
revoke all on function public.watheq_perm(uuid, text) from public, anon;
grant execute on function public.watheq_perm(uuid, text) to authenticated, service_role;

-- 2) الصلاحيات الفعّالة للواجهة (+ add_properties)
create or replace function public.watheq_my_office()
returns table(owner_id uuid, role text, account_type text, org_name text, plan text,
              trial_ends_at timestamptz, subscribed_until timestamptz, perms jsonb)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select tm.owner_id, tm.role, p.account_type, p.org_name, p.plan, p.trial_ends_at, p.subscribed_until,
         (select jsonb_object_agg(k, watheq_perm(tm.owner_id, k)) from unnest(array[
           'record_payments','issue_invoices','send_reminders','add_notes','edit_tenants',
           'renew_contracts','move_out','manage_expenses','manage_listings','manage_compliance',
           'view_financials','owner_links','export_data','view_activity','undo_actions','add_properties']) as k)
         || jsonb_build_object('all_properties', tm.property_ids is null)
  from team_members tm join profiles p on p.id = tm.owner_id
  where tm.member_id = auth.uid()
  limit 1;
$function$;
revoke all on function public.watheq_my_office() from public, anon;
grant execute on function public.watheq_my_office() to authenticated, service_role;

-- 3) السياسات: الإضافة والتعديل لمن يدير المكتب أو يحمل الصلاحية
drop policy if exists prop_write on public.properties;
create policy prop_write on public.properties for insert
  with check (watheq_can_manage(user_id) or watheq_perm(user_id, 'add_properties'));

drop policy if exists prop_update on public.properties;
create policy prop_update on public.properties for update
  using (watheq_can_manage(user_id) or watheq_perm(user_id, 'add_properties'))
  with check (watheq_can_manage(user_id) or watheq_perm(user_id, 'add_properties'));

-- 4) الأرشفة وإعادتها تبقى للمدير وصاحب المكتب (من دخل بصلاحية الإضافة لا يُخفي عقارًا)
create or replace function public.watheq_property_archive_guard()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then return new; end if;   -- مفتاح الخادم والمهام المجدولة
  if new.archived_at is distinct from old.archived_at and not watheq_can_manage(old.user_id) then
    raise exception using errcode = '42501', message = 'أرشفة العقار لصاحب المكتب أو المدير — راجع صاحب المكتب';
  end if;
  return new;
end $$;
revoke all on function public.watheq_property_archive_guard() from public, anon, authenticated;

drop trigger if exists aa_property_archive_guard on public.properties;
create trigger aa_property_archive_guard before update on public.properties
  for each row execute function public.watheq_property_archive_guard();

-- 5) رمز الدعوة: الحارس كان يُسقط أي مفتاح غير معروف — بدون هذا تضيع «إضافة العقارات»
--    المختارة قبل الإرسال بصمت. (نسخة الحارس الحالي بمفتاح واحد زائد)
create or replace function public.watheq_invite_setup_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare bad int; k text; clean jsonb := '{}'::jsonb;
begin
  new.member_name := left(nullif(btrim(coalesce(new.member_name, '')), ''), 60);
  -- الصلاحيات: مفاتيح معروفة وقيم منطقية فقط (التراجع والحذف للمدير بالدور لا باستثناء)
  if new.perms is null or jsonb_typeof(new.perms) <> 'object' then new.perms := '{}'::jsonb; end if;
  for k in select jsonb_object_keys(new.perms) loop
    if k = any(array['record_payments','issue_invoices','send_reminders','add_notes','edit_tenants',
                     'renew_contracts','move_out','manage_expenses','manage_listings','manage_compliance',
                     'view_financials','owner_links','export_data','view_activity','add_properties'])
       and jsonb_typeof(new.perms -> k) = 'boolean' then
      clean := clean || jsonb_build_object(k, new.perms -> k);
    end if;
  end loop;
  new.perms := clean;
  -- العقارات: من عقارات المكتب نفسه فقط
  if new.property_ids is not null then
    new.property_ids := array(select distinct x from unnest(new.property_ids) x where x is not null);
    select count(*) into bad from unnest(new.property_ids) x
     where not exists (select 1 from properties p where p.id = x and p.user_id = new.owner_id);
    if bad > 0 then
      raise exception using errcode = 'P0001', message = 'عقار ليس من عقارات المكتب — أعد تحميل الصفحة واختر من القائمة';
    end if;
  end if;
  return new;
end $function$;
