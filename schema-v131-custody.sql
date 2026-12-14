-- schema-v131 — «دفتر العهد» (طلب عميل 14 ديسمبر 2026، موافقة عبيد)
--
-- مبلغ يُسلَّم للمكتب «على جنب» (مثلًا 20,000 للصيانة) يُصرف منه، ولكل عهدة تقريرها المنفصل:
--   المستلم · كل خدمة صُرفت منها (عقار، وحدة، نوع، فني، فاتورة) · المُرجَع · الباقي.
--
-- منفصل تمامًا عن الإيجارات والمصروفات وتقرير المالك وحسابات المكتب:
-- جداول خاصة به، ولا يقرأ منها أي حساب قائم ولا يكتب فيها — فلا يختلط رقم برقم.
--
-- القيود ثابتة: لا تعديل ولا حذف، والتصحيح بقيد «عكس» يبقى أثره في السجل (كتحويلات المالك v121).
-- الصلاحيات (watheq_perm): القراءة «view_financials» · الاستلام والإرجاع «record_payments» ·
-- الصرف «manage_expenses» · العكس «undo_actions» (المدير). الموظف المقيَّد بعقارات لا يصل (مستوى مكتب).

-- ── 1) العُهد ─────────────────────────────────────────────────
alter table public.profiles add column if not exists custody_counter int not null default 0;

create table if not exists public.custody_funds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  giver text check (giver is null or char_length(giver) <= 120),
  property_id uuid references public.properties(id) on delete set null,
  note text check (note is null or char_length(note) <= 300),
  closed_on date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists custody_funds_user_idx on public.custody_funds (user_id, created_at);

alter table public.custody_funds enable row level security;
drop policy if exists custody_funds_read on public.custody_funds;
create policy custody_funds_read on public.custody_funds for select
  using (watheq_perm(user_id, 'view_financials'));
drop policy if exists custody_funds_ins on public.custody_funds;
create policy custody_funds_ins on public.custody_funds for insert
  with check (watheq_perm(user_id, 'view_financials') and watheq_perm(user_id, 'record_payments'));
drop policy if exists custody_funds_upd on public.custody_funds;
create policy custody_funds_upd on public.custody_funds for update
  using (watheq_perm(user_id, 'view_financials') and watheq_perm(user_id, 'record_payments'))
  with check (watheq_perm(user_id, 'view_financials') and watheq_perm(user_id, 'record_payments'));
drop policy if exists zz_scope on public.custody_funds;
create policy zz_scope on public.custody_funds as restrictive for all
  using (watheq_prop_ok(user_id, null::uuid)) with check (watheq_prop_ok(user_id, null::uuid));
revoke delete, truncate on public.custody_funds from anon, authenticated;
revoke all on public.custody_funds from anon;
grant select, insert, update on public.custody_funds to authenticated;

create or replace function public.watheq_custody_fund_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  new.giver := nullif(btrim(coalesce(new.giver, '')), '');
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    if new.user_id <> old.user_id then raise exception 'لا تُنقل العهدة لمكتب آخر' using errcode = 'P0001'; end if;
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  if new.closed_on is not null and new.closed_on > watheq_today() then
    raise exception 'تاريخ الإقفال في المستقبل' using errcode = 'P0001';
  end if;
  if new.property_id is not null and not exists (select 1 from public.properties p where p.id = new.property_id and p.user_id = new.user_id) then
    raise exception 'العقار غير موجود في هذا المكتب' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.watheq_custody_fund_guard() from public, anon, authenticated;
drop trigger if exists custody_funds_guard on public.custody_funds;
create trigger custody_funds_guard before insert or update on public.custody_funds
  for each row execute function public.watheq_custody_fund_guard();
drop trigger if exists zz_scope_guard on public.custody_funds;
create trigger zz_scope_guard before insert or update or delete on public.custody_funds
  for each row execute function watheq_scope_guard('office');
drop trigger if exists zzz_audit_iu on public.custody_funds;
create trigger zzz_audit_iu after insert or update on public.custody_funds
  for each row execute function watheq_audit('user');

-- ── 2) قيود العهدة: استلام · صرف · إرجاع ──────────────────────
create table if not exists public.custody_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  fund_id uuid not null references public.custody_funds(id) on delete cascade,
  kind text not null check (kind in ('in', 'spend', 'return')),
  amount numeric(12,2) not null,
  entry_on date not null,
  property_id uuid references public.properties(id) on delete set null,
  unit text check (unit is null or char_length(unit) <= 40),
  category text check (category is null or category in ('maintenance', 'utilities', 'government', 'cleaning', 'salaries', 'contracts', 'other')),
  vendor text check (vendor is null or char_length(vendor) <= 120),
  invoice_no text check (invoice_no is null or char_length(invoice_no) <= 60),
  method text check (method is null or method in ('transfer', 'cash', 'cheque', 'other')),
  reference text check (reference is null or char_length(reference) <= 80),
  note text check (note is null or char_length(note) <= 300),
  voucher_no text,
  reverses uuid references public.custody_entries(id),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint custody_entries_sign check ((reverses is null and amount > 0) or (reverses is not null and amount < 0)),
  constraint custody_entries_spend_cat check (kind <> 'spend' or category is not null)
);
create index if not exists custody_entries_fund_idx on public.custody_entries (fund_id, entry_on);
create index if not exists custody_entries_user_idx on public.custody_entries (user_id, entry_on);
create unique index if not exists custody_entries_one_reversal on public.custody_entries (reverses) where reverses is not null;
create unique index if not exists custody_entries_voucher_uniq on public.custody_entries (user_id, voucher_no) where voucher_no is not null;

alter table public.custody_entries enable row level security;
drop policy if exists custody_entries_read on public.custody_entries;
create policy custody_entries_read on public.custody_entries for select
  using (watheq_perm(user_id, 'view_financials'));
drop policy if exists custody_entries_ins on public.custody_entries;
create policy custody_entries_ins on public.custody_entries for insert
  with check (watheq_perm(user_id, 'view_financials') and
              (case when reverses is not null then watheq_perm(user_id, 'undo_actions')
                    when kind = 'spend' then watheq_perm(user_id, 'manage_expenses')
                    else watheq_perm(user_id, 'record_payments') end));
drop policy if exists zz_scope on public.custody_entries;
create policy zz_scope on public.custody_entries as restrictive for all
  using (watheq_prop_ok(user_id, null::uuid)) with check (watheq_prop_ok(user_id, null::uuid));
-- لا سياسة تعديل ولا حذف: القيد ثابت
revoke update, delete, truncate on public.custody_entries from anon, authenticated;
revoke all on public.custody_entries from anon;
grant select, insert on public.custody_entries to authenticated;

-- حارس الإدخال: العهدة لنفس المكتب ومفتوحة، تاريخ لا مستقبل، العقار من المكتب، رقم سند CU-00001،
-- والعكس يطابق أصله (يُنسخ كله سالبًا) ومرة واحدة
create or replace function public.watheq_custody_entry_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare f public.custody_funds%rowtype; o public.custody_entries%rowtype; n int;
begin
  -- security definer لعدّاد السندات في profiles فقط؛ من يُدخل تحكمه سياسة الإدراج (RLS) قبل هذا المشغّل
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  if new.entry_on > watheq_today() then
    raise exception 'تاريخ القيد في المستقبل — سجّله يوم حدوثه' using errcode = 'P0001';
  end if;
  if new.reverses is not null then
    select * into o from public.custody_entries where id = new.reverses;
    if o.id is null or o.user_id <> new.user_id then raise exception 'القيد المعكوس غير موجود' using errcode = 'P0001'; end if;
    if o.reverses is not null then raise exception 'لا يُعكس قيد عكس' using errcode = 'P0001'; end if;
    new.fund_id := o.fund_id; new.kind := o.kind; new.amount := -o.amount;
    new.property_id := o.property_id; new.unit := o.unit; new.category := o.category;
    new.vendor := o.vendor; new.invoice_no := o.invoice_no;
  end if;
  select * into f from public.custody_funds where id = new.fund_id;
  if f.id is null or f.user_id <> new.user_id then raise exception 'العهدة غير موجودة' using errcode = 'P0001'; end if;
  if new.reverses is null and f.closed_on is not null then
    raise exception 'العهدة مقفلة — أعد فتحها أولًا' using errcode = 'P0001';
  end if;
  if new.kind <> 'spend' then new.property_id := null; new.unit := null; new.category := null; new.invoice_no := null; end if;
  if new.property_id is not null and not exists (select 1 from public.properties p where p.id = new.property_id and p.user_id = new.user_id) then
    raise exception 'العقار غير موجود في هذا المكتب' using errcode = 'P0001';
  end if;
  new.unit := nullif(btrim(coalesce(new.unit, '')), '');
  new.vendor := nullif(btrim(coalesce(new.vendor, '')), '');
  new.invoice_no := nullif(btrim(coalesce(new.invoice_no, '')), '');
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  update public.profiles set custody_counter = coalesce(custody_counter, 0) + 1
   where id = new.user_id returning custody_counter into n;
  new.voucher_no := 'CU-' || lpad(n::text, 5, '0');
  return new;
end $$;
revoke all on function public.watheq_custody_entry_guard() from public, anon, authenticated;
drop trigger if exists custody_entries_guard on public.custody_entries;
create trigger custody_entries_guard before insert on public.custody_entries
  for each row execute function public.watheq_custody_entry_guard();
drop trigger if exists zz_scope_guard on public.custody_entries;
create trigger zz_scope_guard before insert or update or delete on public.custody_entries
  for each row execute function watheq_scope_guard('office');
drop trigger if exists zzz_audit_iu on public.custody_entries;
create trigger zzz_audit_iu after insert or update on public.custody_entries
  for each row execute function watheq_audit('user');
