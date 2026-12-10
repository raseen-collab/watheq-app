-- schema-v121 — «حساب المالك الجاري»: تحويلات المكتب للمالك والرصيد المرحَّل (قرار عبيد 10 ديسمبر 2026)
--
-- المالك له حساب جارٍ عند المكتب (أمانة):
--   الرصيد الختامي = الرصيد الافتتاحي + حركة كل فترة (المستحق تحويله، كما في الكشوف اليوم)
--                    − ما حوّله المكتب للمالك + ما استلمه المكتب من المالك
-- موجب = للمالك عند المكتب · سالب = للمكتب على المالك.
-- «حركة الفترة» تُحسب في الكود من الدفعات والمصروفات (ownerTransferOf) — لا تُخزَّن.
-- هنا: التحويلات (قيد لا يُعدَّل ولا يُحذف — التصحيح بعكس) + رصيد افتتاحي واحد لكل مالك.
--
-- المفتاح: اسم المالك كما في properties.owner_name بعد التقليم — نفس مفتاح الكشف المجمّع والرابط المجمّع.
-- الصلاحيات (watheq_perm): القراءة «view_financials»، التسجيل «record_payments» + «view_financials»،
-- العكس «undo_actions»، الرصيد الافتتاحي watheq_can_manage. الموظف المقيَّد بعقارات لا يصل (مستوى مكتب).

-- ── 1) التحويلات ─────────────────────────────────────────────
alter table public.profiles add column if not exists owner_transfer_counter int not null default 0;

create table if not exists public.owner_transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  owner_key text not null check (char_length(btrim(owner_key)) between 1 and 160),
  direction text not null check (direction in ('to_owner', 'from_owner')),
  amount numeric(12,2) not null,
  transferred_on date not null,
  method text check (method is null or method in ('transfer', 'cash', 'cheque', 'other')),
  reference text check (reference is null or char_length(reference) <= 80),
  note text check (note is null or char_length(note) <= 300),
  voucher_no text,
  reverses uuid references public.owner_transfers(id),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint owner_transfers_sign check ((reverses is null and amount > 0) or (reverses is not null and amount < 0))
);
create index if not exists owner_transfers_owner_idx on public.owner_transfers (user_id, owner_key, transferred_on);
create unique index if not exists owner_transfers_one_reversal on public.owner_transfers (reverses) where reverses is not null;
create unique index if not exists owner_transfers_voucher_uniq on public.owner_transfers (user_id, voucher_no) where voucher_no is not null;

alter table public.owner_transfers enable row level security;
drop policy if exists owner_transfers_read on public.owner_transfers;
create policy owner_transfers_read on public.owner_transfers for select
  using (watheq_perm(user_id, 'view_financials'));
drop policy if exists owner_transfers_ins on public.owner_transfers;
create policy owner_transfers_ins on public.owner_transfers for insert
  with check (watheq_perm(user_id, 'view_financials') and
              (case when reverses is null then watheq_perm(user_id, 'record_payments') else watheq_perm(user_id, 'undo_actions') end));
drop policy if exists zz_scope on public.owner_transfers;
create policy zz_scope on public.owner_transfers as restrictive for all
  using (watheq_prop_ok(user_id, null::uuid)) with check (watheq_prop_ok(user_id, null::uuid));
-- لا سياسة تعديل ولا حذف: القيد ثابت
revoke update, delete, truncate on public.owner_transfers from anon, authenticated;
grant select, insert on public.owner_transfers to authenticated;

-- حارس الإدخال: تاريخ لا مستقبل، اسم مقلَّم، رقم سند OT-00001 من عدّاد المكتب، والعكس مطابق للأصل
create or replace function public.watheq_owner_transfer_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare o public.owner_transfers%rowtype; n int;
begin
  -- security definer لعدّاد السندات في profiles فقط؛ من يُدخل تحكمه سياسة الإدراج (RLS) قبل هذا المشغّل
  new.owner_key := btrim(regexp_replace(new.owner_key, '\s+', ' ', 'g'));
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  if new.transferred_on > watheq_today() then
    raise exception 'تاريخ التحويل في المستقبل — سجّله يوم حدوثه' using errcode = 'P0001';
  end if;
  if new.reverses is not null then
    select * into o from public.owner_transfers where id = new.reverses;
    if o.id is null or o.user_id <> new.user_id then raise exception 'القيد المعكوس غير موجود' using errcode = 'P0001'; end if;
    if o.reverses is not null then raise exception 'لا يُعكس قيد عكس' using errcode = 'P0001'; end if;
    new.owner_key := o.owner_key; new.direction := o.direction; new.amount := -o.amount;
  end if;
  update public.profiles set owner_transfer_counter = coalesce(owner_transfer_counter, 0) + 1
   where id = new.user_id returning owner_transfer_counter into n;
  new.voucher_no := 'OT-' || lpad(n::text, 5, '0');
  return new;
end $$;
revoke all on function public.watheq_owner_transfer_guard() from public, anon, authenticated;
drop trigger if exists owner_transfers_guard on public.owner_transfers;
create trigger owner_transfers_guard before insert on public.owner_transfers
  for each row execute function public.watheq_owner_transfer_guard();
drop trigger if exists zz_scope_guard on public.owner_transfers;
create trigger zz_scope_guard before insert or update or delete on public.owner_transfers
  for each row execute function watheq_scope_guard('office');
drop trigger if exists zzz_audit_iu on public.owner_transfers;
create trigger zzz_audit_iu after insert or update on public.owner_transfers
  for each row execute function watheq_audit('user');

-- ── 2) الرصيد الافتتاحي (مرة لكل مالك) ───────────────────────
-- ما قبل as_of لا يدخل الرصيد — فلا يتفجّر تاريخ ما قبل استعمال وثيق أو الاستيراد.
create table if not exists public.owner_opening_balances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  owner_key text not null check (char_length(btrim(owner_key)) between 1 and 160),
  as_of date not null,
  amount numeric(12,2) not null default 0,
  note text check (note is null or char_length(note) <= 300),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (user_id, owner_key)
);
alter table public.owner_opening_balances enable row level security;
drop policy if exists owner_opening_read on public.owner_opening_balances;
create policy owner_opening_read on public.owner_opening_balances for select using (watheq_perm(user_id, 'view_financials'));
drop policy if exists owner_opening_ins on public.owner_opening_balances;
create policy owner_opening_ins on public.owner_opening_balances for insert with check (watheq_can_manage(user_id));
drop policy if exists owner_opening_upd on public.owner_opening_balances;
create policy owner_opening_upd on public.owner_opening_balances for update using (watheq_can_manage(user_id)) with check (watheq_can_manage(user_id));
drop policy if exists zz_scope on public.owner_opening_balances;
create policy zz_scope on public.owner_opening_balances as restrictive for all
  using (watheq_prop_ok(user_id, null::uuid)) with check (watheq_prop_ok(user_id, null::uuid));
revoke delete, truncate on public.owner_opening_balances from anon, authenticated;
grant select, insert, update on public.owner_opening_balances to authenticated;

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
  if tg_op = 'UPDATE' and (new.user_id <> old.user_id or new.owner_key <> old.owner_key) then
    raise exception 'لا يُنقل الرصيد الافتتاحي لمالك أو مكتب آخر' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.watheq_owner_opening_guard() from public, anon, authenticated;
drop trigger if exists owner_opening_guard on public.owner_opening_balances;
create trigger owner_opening_guard before insert or update on public.owner_opening_balances
  for each row execute function public.watheq_owner_opening_guard();
drop trigger if exists zz_scope_guard on public.owner_opening_balances;
create trigger zz_scope_guard before insert or update or delete on public.owner_opening_balances
  for each row execute function watheq_scope_guard('office');
drop trigger if exists zzz_audit_iu on public.owner_opening_balances;
create trigger zzz_audit_iu after insert or update on public.owner_opening_balances
  for each row execute function watheq_audit('user');

-- (v121b) لا شيء للزائر غير المسجّل — RLS يمنعه أصلًا، وهذا دفاع ثانٍ
revoke all on public.owner_transfers from anon;
revoke all on public.owner_opening_balances from anon;
