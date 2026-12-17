-- schema-v140 — مطابقة تحويلات منصة إيجار (16 ديسمبر 2026 — طلب مكتب الأولى)
--
-- المستأجر يدفع عبر إيجار ← رسالة إيجار (اسم + مبلغ + رقم عقد + تاريخ) ← بعد أيام رسالة البنك
-- (المبلغ فقط، «مرسل من منصة ايجار»). يلصق المكتب رسالة إيجار فتُعرف الوحدة برقم العقد وتُسجَّل
-- الدفعة بالطريقة المعتادة (watheq_record_payment، طريقة «منصة إيجار»)، ويُحفظ هنا صفّ «بانتظار
-- وصولها للبنك» مربوط بالدفعة. فإذا لصق رسالة البنك طوبقت على ما ينتظر وصار «وصلت».
--
-- الجدول متابعة فقط: لا يغيّر الدفعات ولا المحصَّل ولا عدّاد الأقساط ولا أي رقم مالي.
-- الصلاحيات (watheq_perm): القراءة «view_financials» · الإضافة والتعديل «record_payments».
-- الموظف المقيَّد بعقارات: zz_scope + zz_scope_guard('prop') كبقية جداول العقار.
-- لا حذف: «إلغاء» حالة (cancelled) يمكن التراجع عنها.
-- آمن لإعادة التشغيل. لا يمسّ أي جدول قائم.

create table if not exists public.ejar_transfers (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,     -- المكتب
  property_id      uuid not null references public.properties(id) on delete cascade,
  tenant_id        uuid references public.tenants(id) on delete set null,
  payment_id       uuid references public.payments(id) on delete set null,
  contract_no      text check (contract_no is null or char_length(contract_no) <= 60),
  sms_name         text check (sms_name is null or char_length(sms_name) <= 120),
  amount           numeric(12,2) not null check (amount > 0 and amount < 10000000),
  ejar_paid_on     date not null,
  ejar_sms         text check (ejar_sms is null or char_length(ejar_sms) <= 2000),
  status           text not null default 'pending' check (status in ('pending', 'received', 'cancelled')),
  bank_received_on date,
  bank_sms         text check (bank_sms is null or char_length(bank_sms) <= 2000),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  status_at        timestamptz,
  status_by        uuid,
  constraint ejar_transfers_received_has_date check (status <> 'received' or bank_received_on is not null)
);
create index if not exists ejar_transfers_user_idx on public.ejar_transfers (user_id, status, ejar_paid_on);
create index if not exists ejar_transfers_prop_idx on public.ejar_transfers (property_id);
-- دفعة واحدة لا تُتابَع مرتين (الإلغاء يحرّرها)
create unique index if not exists ejar_transfers_payment_once on public.ejar_transfers (payment_id)
  where payment_id is not null and status <> 'cancelled';

alter table public.ejar_transfers enable row level security;

revoke all on public.ejar_transfers from public, anon;
grant select, insert on public.ejar_transfers to authenticated;
revoke update, delete, truncate, references, trigger on public.ejar_transfers from authenticated;
-- التعديل على الحالة وبيانات البنك وحدها
grant update (status, bank_received_on, bank_sms) on public.ejar_transfers to authenticated;

drop policy if exists ejar_transfers_read on public.ejar_transfers;
create policy ejar_transfers_read on public.ejar_transfers for select to authenticated
  using (watheq_perm(user_id, 'view_financials'));

drop policy if exists ejar_transfers_ins on public.ejar_transfers;
create policy ejar_transfers_ins on public.ejar_transfers for insert to authenticated
  with check (watheq_perm(user_id, 'view_financials') and watheq_perm(user_id, 'record_payments')
              and created_by = (select auth.uid()) and status = 'pending');

drop policy if exists ejar_transfers_upd on public.ejar_transfers;
create policy ejar_transfers_upd on public.ejar_transfers for update to authenticated
  using (watheq_perm(user_id, 'view_financials') and watheq_perm(user_id, 'record_payments'))
  with check (watheq_perm(user_id, 'view_financials') and watheq_perm(user_id, 'record_payments'));

drop policy if exists zz_scope on public.ejar_transfers;
create policy zz_scope on public.ejar_transfers as restrictive for all to authenticated
  using (watheq_prop_ok(user_id, property_id)) with check (watheq_prop_ok(user_id, property_id));

-- الحارس: العقار والوحدة والدفعة من نفس المكتب؛ ما ثبت لا يتغيّر؛ ومن غيّر الحالة ومتى
create or replace function public.watheq_ejar_transfer_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
    new.status := 'pending'; new.bank_received_on := null; new.bank_sms := null;
    new.status_at := null; new.status_by := null;
    if not exists (select 1 from public.properties p where p.id = new.property_id and p.user_id = new.user_id) then
      raise exception 'العقار غير موجود في هذا المكتب' using errcode = 'P0001';
    end if;
    if new.tenant_id is not null and not exists (select 1 from public.tenants t where t.id = new.tenant_id and t.property_id = new.property_id) then
      raise exception 'الوحدة ليست في هذا العقار' using errcode = 'P0001';
    end if;
    if new.payment_id is not null and not exists (
      select 1 from public.payments x where x.id = new.payment_id and x.property_id = new.property_id
        and (new.tenant_id is null or x.tenant_id = new.tenant_id) and x.amount > 0 and x.reverses is null) then
      raise exception 'الدفعة ليست لهذه الوحدة' using errcode = 'P0001';
    end if;
  else
    -- الأعمدة الثابتة لا تتغيّر (المنح يمنعها أصلًا — هذا حزام ثانٍ)
    new.user_id := old.user_id; new.property_id := old.property_id; new.tenant_id := old.tenant_id;
    new.payment_id := old.payment_id; new.contract_no := old.contract_no; new.sms_name := old.sms_name;
    new.amount := old.amount; new.ejar_paid_on := old.ejar_paid_on; new.ejar_sms := old.ejar_sms;
    new.created_by := old.created_by; new.created_at := old.created_at;
    if new.status = 'received' then
      if new.bank_received_on is null then
        raise exception 'اكتب تاريخ وصول الحوالة' using errcode = 'P0001';
      end if;
      if new.bank_received_on < old.ejar_paid_on or new.bank_received_on > (now() at time zone 'Asia/Riyadh')::date + 1 then
        raise exception 'تاريخ وصول الحوالة قبل سدادها في إيجار أو بعد اليوم' using errcode = 'P0001';
      end if;
    else
      new.bank_received_on := null; new.bank_sms := null;   -- «تراجع» أو «إلغاء» يمسح بيانات البنك
    end if;
    if new.status is distinct from old.status then
      new.status_at := now(); new.status_by := auth.uid();
    else
      new.status_at := old.status_at; new.status_by := old.status_by;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.watheq_ejar_transfer_guard() from public, anon, authenticated;

drop trigger if exists ejar_transfers_guard on public.ejar_transfers;
create trigger ejar_transfers_guard before insert or update on public.ejar_transfers
  for each row execute function public.watheq_ejar_transfer_guard();
drop trigger if exists zz_scope_guard on public.ejar_transfers;
create trigger zz_scope_guard before insert or update or delete on public.ejar_transfers
  for each row execute function watheq_scope_guard('prop');
drop trigger if exists zzz_audit_iu on public.ejar_transfers;
create trigger zzz_audit_iu after insert or update on public.ejar_transfers
  for each row execute function watheq_audit('user');
drop trigger if exists zzz_audit_d on public.ejar_transfers;
create trigger zzz_audit_d before delete on public.ejar_transfers
  for each row execute function watheq_audit('user');
