-- ============================================================
-- وثيق — v137 (15 ديسمبر 2026، طلب مكتب: «سجّل مصروفًا بالخطأ ويبغى يعدّله»)
--
-- «تعديل المصروف»:
--   • البيانات الوصفية (التصنيف، الوحدة، الملاحظة، المورّد، رقم الفاتورة، على من،
--     من دفع) تُعدَّل مباشرة بصلاحية manage_expenses كما تسمح السياسة القائمة.
--   • المصروف بلا سند: المبلغ والتاريخ أيضًا يُعدَّلان مباشرة.
--   • المصروف بسند صادر: المبلغ والتاريخ والمستلم لا تُعدَّل مباشرة (حارس v74 كما هو).
--     الدالة watheq_expense_edit_voucher تلغي السند القديم برقمه وسببه في سجل
--     expense_voucher_voids، وتصدر سندًا جديدًا برقم جديد. لصاحب المكتب والمدير
--     (undo_actions) — مثل الحذف، لأنها في أثرها حذف وإعادة إدخال.
--   • كل تعديل يبقى في سجل العمليات (zzz_audit) كما هو: قبل/بعد ومن ومتى.
-- آمن لإعادة التشغيل. لا يحذف بيانات.
-- ============================================================

-- 1) سجل السندات الملغاة بالتعديل (يبقى حتى لو حُذف المصروف لاحقًا)
create table if not exists public.expense_voucher_voids (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  expense_id  uuid references public.expenses(id) on delete set null,
  property_id uuid,
  voucher_no  text not null,
  replaced_by text,
  reason      text not null check (char_length(btrim(reason)) between 3 and 300),
  prev_values jsonb not null default '{}'::jsonb,
  voided_by   uuid default auth.uid(),
  voided_at   timestamptz not null default now()
);
create index if not exists expense_voucher_voids_exp_idx on public.expense_voucher_voids (expense_id);
create index if not exists expense_voucher_voids_user_idx on public.expense_voucher_voids (user_id, voided_at desc);

alter table public.expense_voucher_voids enable row level security;
revoke all on public.expense_voucher_voids from public, anon, authenticated;
grant select on public.expense_voucher_voids to authenticated;

drop policy if exists evv_read on public.expense_voucher_voids;
create policy evv_read on public.expense_voucher_voids for select
  using (watheq_can_read(user_id));
drop policy if exists zz_scope on public.expense_voucher_voids;
create policy zz_scope on public.expense_voucher_voids as restrictive for all
  using (property_id is null or watheq_prop_ok(user_id, property_id));

drop trigger if exists zzz_audit_iu on public.expense_voucher_voids;
create trigger zzz_audit_iu after insert or update on public.expense_voucher_voids
  for each row execute function watheq_audit('user');

-- 2) حارس السند (v74) — نفسه حرفيًّا، مع مسار واحد جديد: إعادة الإصدار من الدالة أدناه
create or replace function public.watheq_expense_voucher()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n integer; reissue boolean;
begin
  new.payee_name := nullif(btrim(coalesce(new.payee_name, '')), '');
  new.payee_ref  := nullif(btrim(coalesce(new.payee_ref, '')), '');

  if tg_op = 'UPDATE' and old.voucher_no is not null then
    reissue := current_setting('watheq.voucher_reissue', true) is not distinct from old.id::text;
    if new.voucher_no is distinct from old.voucher_no
       or new.payee_name is distinct from old.payee_name
       or new.payee_ref  is distinct from old.payee_ref
       or new.amount     is distinct from old.amount
       or new.spent_on   is distinct from old.spent_on
       or new.user_id    is distinct from old.user_id then
      if not reissue or new.user_id is distinct from old.user_id then
        raise exception 'صدر سند الصرف % لهذا المصروف ولا يُعدَّل. للتصحيح احذف المصروف وسجّله من جديد.', old.voucher_no;
      end if;
      -- (v137) إعادة إصدار: السند القديم يُلغى برقمه، ويصدر رقم جديد إن بقي مستلم
      new.voucher_no := null;
      if new.payee_name is not null then
        insert into expense_voucher_counters as c (user_id, last_no) values (new.user_id, 1)
          on conflict (user_id) do update set last_no = c.last_no + 1
          returning last_no into n;
        new.voucher_no := 'PV-' || lpad(n::text, 5, '0');
      end if;
      insert into expense_voucher_voids (user_id, expense_id, property_id, voucher_no, replaced_by, reason, prev_values, voided_by)
      values (old.user_id, old.id, old.property_id, old.voucher_no, new.voucher_no,
              coalesce(nullif(btrim(current_setting('watheq.voucher_reason', true)), ''), 'تعديل المصروف'),
              jsonb_build_object('amount', old.amount, 'spent_on', old.spent_on, 'payee_name', old.payee_name, 'payee_ref', old.payee_ref),
              auth.uid());
    end if;
    return new;
  end if;

  -- الرقم تُصدره القاعدة وحدها — لا يُقبل رقم من الواجهة
  new.voucher_no := null;
  if new.payee_name is not null then
    insert into expense_voucher_counters as c (user_id, last_no) values (new.user_id, 1)
      on conflict (user_id) do update set last_no = c.last_no + 1
      returning last_no into n;
    new.voucher_no := 'PV-' || lpad(n::text, 5, '0');
  end if;
  return new;
end $function$;

-- 3) تعديل مصروف له سند: يلغي السند ويصدر جديدًا (لصاحب المكتب والمدير)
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
  if char_length(r) < 3 or char_length(r) > 300 then raise exception 'اكتب سبب التعديل (3 أحرف على الأقل) — يُحفظ مع السند الملغى'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'بيانات التعديل ناقصة'; end if;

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
  return to_jsonb(res) || jsonb_build_object('voided_voucher', e.voucher_no);
end $$;
revoke all on function public.watheq_expense_edit_voucher(uuid, jsonb, text) from public, anon;
grant execute on function public.watheq_expense_edit_voucher(uuid, jsonb, text) to authenticated;
