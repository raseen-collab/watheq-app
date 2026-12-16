-- ============================================================
-- وثيق — v138 (15 ديسمبر 2026، طلب صاحب مكتب الأولى: «السند لمن يُعدَّل يبقى نفس السند»)
--
-- تعديل مبلغ أو تاريخ أو مستلم مصروف له سند صادر:
--   • قبل (v137): يُلغى السند ويصدر رقم جديد.
--   • الآن: يبقى نفس الرقم، ويُعلَّم السند «معدّل» برقم التعديل وتاريخه
--     (voucher_rev / voucher_revised_on)، وتُحفظ القيم السابقة والسبب في
--     expense_voucher_voids (سجل التعديلات؛ replaced_by = نفس الرقم، rev = رقم التعديل).
--   • لا يُحذف المستلم من سند صادر (السند بلا مستلم لا معنى له) — للحذف: احذف المصروف.
--   • التعديل يبقى عبر watheq_expense_edit_voucher فقط، بسبب، لصاحب المكتب والمدير.
-- لا يُغيّر بيانات قائمة. آمن لإعادة التشغيل.
-- ============================================================

alter table public.expenses add column if not exists voucher_rev int not null default 0;
alter table public.expenses add column if not exists voucher_revised_on date;
alter table public.expense_voucher_voids add column if not exists rev int;

comment on column public.expenses.voucher_rev is '(v138) عدد تعديلات سند الصرف — 0 = الأصل';
comment on column public.expenses.voucher_revised_on is '(v138) تاريخ آخر تعديل لسند الصرف (توقيت الرياض)';

-- الحارس (v74/v137) — مع مسار التعديل بنفس الرقم
create or replace function public.watheq_expense_voucher()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n integer; revise boolean;
begin
  new.payee_name := nullif(btrim(coalesce(new.payee_name, '')), '');
  new.payee_ref  := nullif(btrim(coalesce(new.payee_ref, '')), '');

  if tg_op = 'UPDATE' and old.voucher_no is not null then
    revise := current_setting('watheq.voucher_reissue', true) is not distinct from old.id::text;
    if new.voucher_no is distinct from old.voucher_no
       or new.payee_name is distinct from old.payee_name
       or new.payee_ref  is distinct from old.payee_ref
       or new.amount     is distinct from old.amount
       or new.spent_on   is distinct from old.spent_on
       or new.user_id    is distinct from old.user_id
       or new.voucher_rev is distinct from old.voucher_rev
       or new.voucher_revised_on is distinct from old.voucher_revised_on then
      if not revise or new.user_id is distinct from old.user_id then
        raise exception 'صدر سند الصرف % لهذا المصروف. لتعديل مبلغه أو تاريخه أو مستلمه استعمل «✎ تعديل» واكتب السبب.', old.voucher_no;
      end if;
      if new.payee_name is null then
        raise exception 'سند الصرف % يحتاج اسم المستلم — لا يُحذف المستلم من سند صادر', old.voucher_no;
      end if;
      -- (v138) نفس الرقم، ويُعلَّم معدّلًا
      new.voucher_no := old.voucher_no;
      new.voucher_rev := coalesce(old.voucher_rev, 0) + 1;
      new.voucher_revised_on := (now() at time zone 'Asia/Riyadh')::date;
      insert into expense_voucher_voids (user_id, expense_id, property_id, voucher_no, replaced_by, rev, reason, prev_values, voided_by)
      values (old.user_id, old.id, old.property_id, old.voucher_no, old.voucher_no, new.voucher_rev,
              coalesce(nullif(btrim(current_setting('watheq.voucher_reason', true)), ''), 'تعديل السند'),
              jsonb_build_object('amount', old.amount, 'spent_on', old.spent_on, 'payee_name', old.payee_name, 'payee_ref', old.payee_ref),
              auth.uid());
    end if;
    return new;
  end if;

  -- إدخال، أو أول إصدار لمصروف بلا سند: الرقم تُصدره القاعدة وحدها، والسند أصلي
  new.voucher_no := null;
  new.voucher_rev := 0;
  new.voucher_revised_on := null;
  if new.payee_name is not null then
    insert into expense_voucher_counters as c (user_id, last_no) values (new.user_id, 1)
      on conflict (user_id) do update set last_no = c.last_no + 1
      returning last_no into n;
    new.voucher_no := 'PV-' || lpad(n::text, 5, '0');
  end if;
  return new;
end $function$;

-- الدالة (v137) — نفسها، مع رفض حذف المستلم ورسائل «التعديل» بدل «الإلغاء»
create or replace function public.watheq_expense_edit_voucher(p_id uuid, p_patch jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare e expenses%rowtype; r text := btrim(coalesce(p_reason, '')); res expenses%rowtype;
        amt numeric; dt date;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into e from expenses where id = p_id for update;
  if not found then raise exception 'المصروف غير موجود'; end if;
  if not watheq_perm(e.user_id, 'manage_expenses') or not watheq_perm(e.user_id, 'undo_actions')
     or not watheq_prop_ok(e.user_id, e.property_id) then
    raise exception 'تعديل مصروف صدر له سند لصاحب المكتب أو المدير' using errcode = '42501';
  end if;
  if e.voucher_no is null then raise exception 'لا سند لهذا المصروف — عدّله مباشرة'; end if;
  if char_length(r) < 3 or char_length(r) > 300 then raise exception 'اكتب سبب التعديل (3 أحرف على الأقل) — يُحفظ مع السند'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'بيانات التعديل ناقصة'; end if;
  if p_patch ? 'payee_name' and nullif(btrim(coalesce(p_patch->>'payee_name', '')), '') is null then
    raise exception 'سند الصرف يحتاج اسم المستلم';
  end if;

  amt := coalesce((p_patch->>'amount')::numeric, e.amount);
  dt  := coalesce((p_patch->>'spent_on')::date, e.spent_on);
  if amt is null or amt <= 0 then raise exception 'المبلغ يجب أن يكون أكبر من صفر'; end if;
  if dt > (now() at time zone 'Asia/Riyadh')::date then raise exception 'تاريخ المصروف في المستقبل'; end if;

  perform set_config('watheq.voucher_reissue', e.id::text, true);
  perform set_config('watheq.voucher_reason', r, true);
  update expenses set
    amount     = amt,
    spent_on   = dt,
    payee_name = case when p_patch ? 'payee_name' then p_patch->>'payee_name' else payee_name end,
    payee_ref  = case when p_patch ? 'payee_ref'  then p_patch->>'payee_ref'  else payee_ref end,
    category   = coalesce(p_patch->>'category', category),
    unit       = case when p_patch ? 'unit'       then nullif(btrim(p_patch->>'unit'), '') else unit end,
    note       = case when p_patch ? 'note'       then nullif(btrim(p_patch->>'note'), '') else note end,
    vendor     = case when p_patch ? 'vendor'     then nullif(btrim(p_patch->>'vendor'), '') else vendor end,
    invoice_no = case when p_patch ? 'invoice_no' then nullif(btrim(p_patch->>'invoice_no'), '') else invoice_no end,
    billable   = coalesce((p_patch->>'billable')::boolean, billable),
    paid_by    = coalesce(p_patch->>'paid_by', paid_by)
  where id = e.id
  returning * into res;
  perform set_config('watheq.voucher_reissue', '', true);
  perform set_config('watheq.voucher_reason', '', true);
  return to_jsonb(res) || jsonb_build_object('revised_voucher', e.voucher_no);
end $$;
revoke all on function public.watheq_expense_edit_voucher(uuid, jsonb, text) from public, anon;
grant execute on function public.watheq_expense_edit_voucher(uuid, jsonb, text) to authenticated;
