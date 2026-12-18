-- schema-v144 — مراجعة كشف المالك ودفتر المكتب وتحويلات إيجار واتحاد الملاك (18 ديسمبر 2026)
--
-- نفس طريقة مراجعة 17 ديسمبر: كل ما يكتب على البيانات، ثم دورة حياة بالتراجع، ثم قواعد ليلية.
--
-- ١) تصحيح اسم المالك يقطع رابطه وحسابه الجاري: الرابط (owner_links.owner_name) وتحويلات المالك
--    ورصيده الافتتاحي مربوطة بالاسم حرفيًّا. في الإنتاج: رابط «عائشة الملحم» صار فارغًا بعد أن
--    صُحّح الاسم في العقار إلى «عائشه الملحم» (16 ديسمبر).
--    الحل: إذا تغيّر اسم المالك في عقار ولم يبقَ الاسم القديم على أي عقار آخر في المكتب
--    (أي: تصحيح اسم لا نقل عقار لمالك آخر)، يتبعه الرابط والتحويلات والرصيد الافتتاحي.
--    لا يتبع إذا كان المعدِّل موظفًا مقيَّدًا ببعض العقارات (لا يرى روابط الملاك ولا حساباتهم).
-- ٢) (تحويلات إيجار) «تراجع» الدفعة عكسٌ لا حذف، وشاشة التحويلات تعلّم المتابعة المعكوسة دفعتها
--    ليقرر المكتب — لا تغيير هنا؛ يُضاف فحص ليلي يذكّر بالمتروك منها (٥).
-- ٣) حذف مصروف له سند صرف: يُسجَّل في «السندات الملغاة» بسببه، فلا يبقى رقم ناقص بلا تفسير.
-- ٤) لا قيد بتاريخ مستقبلي في الأمانات ودفتر المكتب (الشاشة تمنعه؛ الآن القاعدة أيضًا).
-- ٥) فحص ليلي: رابط مالك لا يطابق أي عقار · عهدة رصيدها سالب · متابعة إيجار بانتظار البنك ودفعتها
--    معكوسة.

-- ── ١) اسم المالك ─────────────────────────────────────────────────────────────
create or replace function public.watheq_owner_opening_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.owner_key := btrim(regexp_replace(new.owner_key, '\s+', ' ', 'g'));
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  if new.as_of > watheq_today() then raise exception 'تاريخ الرصيد الافتتاحي في المستقبل' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (new.user_id <> old.user_id
       or (new.owner_key <> old.owner_key and coalesce(current_setting('watheq.owner_rename', true), '') <> '1')) then
    raise exception 'لا يُنقل الرصيد الافتتاحي لمالك أو مكتب آخر' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.watheq_owner_rename_follow()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare o text := btrim(regexp_replace(coalesce(old.owner_name, ''), '\s+', ' ', 'g'));
        n text := btrim(regexp_replace(coalesce(new.owner_name, ''), '\s+', ' ', 'g'));
begin
  if o = '' or n = '' or o = n or new.user_id is distinct from old.user_id then return null; end if;
  -- موظف مقيَّد ببعض العقارات: لا يملك روابط الملاك ولا حساباتهم
  if not watheq_prop_ok(new.user_id, null) then return null; end if;
  -- الاسم القديم ما زال على عقار آخر: هذا نقل عقار لمالك آخر لا تصحيح اسم — لا نلمس شيئًا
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
end $$;

revoke all on function public.watheq_owner_rename_follow() from public, anon, authenticated;

drop trigger if exists zz_owner_rename_follow on public.properties;
create trigger zz_owner_rename_follow
  after update of owner_name on public.properties
  for each row execute function public.watheq_owner_rename_follow();

-- ── ٣) حذف مصروف له سند صرف ─────────────────────────────────────────────────
create or replace function public.watheq_expense_delete_voucher()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.voucher_no is not null then
    insert into expense_voucher_voids (user_id, expense_id, property_id, voucher_no, replaced_by, rev, reason, prev_values, voided_by)
    values (old.user_id, null, old.property_id, old.voucher_no, null, coalesce(old.voucher_rev, 0),
            'حُذف المصروف — الرقم لا يُعاد استعماله',
            jsonb_build_object('amount', old.amount, 'spent_on', old.spent_on, 'payee_name', old.payee_name,
                               'payee_ref', old.payee_ref, 'category', old.category),
            auth.uid());
  end if;
  return old;
end $$;

revoke all on function public.watheq_expense_delete_voucher() from public, anon, authenticated;

drop trigger if exists zz_expense_delete_voucher on public.expenses;
create trigger zz_expense_delete_voucher
  before delete on public.expenses
  for each row execute function public.watheq_expense_delete_voucher();

-- ── ٤) لا تاريخ مستقبلي في الأمانات ودفتر المكتب ─────────────────────────────
create or replace function public.watheq_no_future_entry()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and new.entry_on > watheq_today()
     and (tg_op = 'INSERT' or new.entry_on is distinct from old.entry_on) then
    raise exception 'التاريخ في المستقبل — سجّل القيد يوم حدوثه' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists aa_no_future_entry on public.trust_ledger;
create trigger aa_no_future_entry
  before insert or update of entry_on on public.trust_ledger
  for each row execute function public.watheq_no_future_entry();

drop trigger if exists aa_no_future_entry on public.office_ledger;
create trigger aa_no_future_entry
  before insert or update of entry_on on public.office_ledger
  for each row execute function public.watheq_no_future_entry();

-- ── ٥) قواعد ليلية جديدة ───────────────────────────────────────────────────────
-- تُضاف إلى watheq_invariants() القائمة (v142) بدالة مستقلة تُضمّ إليها.
create or replace function public.watheq_invariants_money()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare out jsonb := '[]'::jsonb;
begin
  -- رابط مالك بالاسم لا يطابق أي عقار في مكتبه: يفتح للمالك كشفًا فارغًا
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','owner_link_orphan','office',l.user_id,
            'detail','رابط المالك «' || l.owner_name || '» لا يطابق اسم مالك أي عقار — يفتح فارغًا'))
     from owner_links l
    where not coalesce(l.revoked, false) and (l.expires_at is null or l.expires_at >= watheq_today())
      and l.property_id is null and l.property_ids is null and nullif(btrim(l.owner_name), '') is not null
      and not exists (select 1 from properties p where p.user_id = l.user_id
                        and btrim(regexp_replace(coalesce(p.owner_name, ''), '\s+', ' ', 'g'))
                          = btrim(regexp_replace(l.owner_name, '\s+', ' ', 'g')))), '[]'::jsonb);

  -- عهدة رصيدها سالب: صُرف منها أكثر مما استُلم
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','custody_negative','office',z.user_id,
            'detail','العهدة «' || z.name || '» رصيدها ' || round(z.bal, 2)))
     from (select f.user_id, f.name,
                  sum(case when e.kind = 'in' then e.amount else -e.amount end) bal
             from custody_funds f join custody_entries e on e.fund_id = f.id
            group by f.id, f.user_id, f.name) z
    where z.bal < -0.005), '[]'::jsonb);

  -- متابعة إيجار «بانتظار البنك» ودفعتها معكوسة (وبلا دفعة أصلًا طبيعي: حين يذهب المبلغ كله لدين مرحَّل)
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','ejar_orphan','office',x.user_id,
            'detail','تحويل إيجار ' || x.amount || ' (' || x.ejar_paid_on || ') بانتظار البنك ودفعته معكوسة — ألغِ المتابعة أو أعد تسجيل الدفعة'))
     from ejar_transfers x
    where x.status = 'pending' and x.payment_id is not null
      and exists (select 1 from payments r where r.reverses = x.payment_id)), '[]'::jsonb);

  return out;
end $$;

revoke all on function public.watheq_invariants_money() from public, anon, authenticated;
grant execute on function public.watheq_invariants_money() to service_role;
