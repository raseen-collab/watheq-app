-- schema-v128 — وضع «أدير أملاكي بنفسي» للأفراد (11 ديسمبر 2026)
--
-- من محاكاة الأفراد (10 ديسمبر): الحسابات الصغيرة (1–20 وحدة) لا تتحوّل — 1 من 7 مشترك — والواجهة
-- تخاطب «مكتبًا» في كل نموذج. هذا تفضيل عرض فقط: لا يغيّر حسابًا ولا صلاحية ولا رقمًا.
--
--  profiles.self_managed   null = لم يُختر · true = «أدير أملاكي بنفسي» · false = «مكتب يدير لغيره»
--                           يكتبه صاحب الحساب لنفسه (منحة UPDATE على profiles قائمة، والحارسان لا يمنعانه)
--  watheq_my_entitlements   يرجعه ضمن «issuer» فيراه الموظف والقريب المدعو بوضع صاحب الحساب

alter table public.profiles add column if not exists self_managed boolean;
comment on column public.profiles.self_managed is 'v128: «أدير أملاكي بنفسي» — تفضيل عرض فقط (يخفي لغة المكتب وحقوله)';

create or replace function public.watheq_my_entitlements()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_office uuid; r profiles%rowtype; ps record; hs record;
begin
  select coalesce((select tm.owner_id from team_members tm where tm.member_id = auth.uid() limit 1), auth.uid())
    into v_office;
  if v_office is null then return null; end if;
  select * into r from profiles where id = v_office;
  select * into ps from watheq_product_state(v_office, 'property');
  select * into hs from watheq_product_state(v_office, 'hoa');
  return jsonb_build_object(
    'office_id', v_office, 'account_type', r.account_type,
    'plan', r.plan, 'hoa_plan', r.hoa_plan,
    'trial_ends_at', r.trial_ends_at, 'subscribed_until', r.subscribed_until,
    'property', jsonb_build_object('state', ps.state, 'plan', ps.plan),
    'hoa', jsonb_build_object('state', hs.state, 'plan', hs.plan),
    'issuer', jsonb_build_object('org_name', r.org_name, 'full_name', r.full_name,
      'billing_name', r.billing_name, 'vat_number', r.vat_number, 'cr_number', r.cr_number,
      'billing_phone', r.billing_phone,
      'brand_logo', r.brand_logo, 'brand_header', r.brand_header, 'brand_color', r.brand_color,
      'self_managed', r.self_managed),
    'windows', jsonb_build_object('due_soon_days', r.due_soon_days,
      'due_imminent_days', r.due_imminent_days, 'expiring_days', r.expiring_days));
end $$;
