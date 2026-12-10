-- schema-v123 — تاريخ إعداد أتعاب الإدارة (قرار عبيد 10 ديسمبر 2026: «كل فترة على نسبتها»)
--
-- كان تغيير نسبة الأتعاب اليوم يغيّر كشوف الأشهر الماضية بأثر رجعي: عقار بـ5% صار 10%
-- فكشف أكتوبر المُعاد إصداره يخصم 10% من مالٍ أُدير بـ5%.
-- الآن كل تغيير في إعداد الأتعاب يُحفظ بتاريخه، والكشف يأخذ الإعداد الساري في آخر يوم من فترته
-- (الشهر الجاري يأخذ الجديد كما كان؛ الأشهر المنتهية قبل التغيير تبقى على القديم).
-- أول تغيير يحفظ الإعداد القديم أيضًا بتاريخ 2000-01-01 حتى يبقى ما قبله كما هو.
-- لا كتابة من الواجهة: الجدول يملؤه المشغّل وحده.

create table if not exists public.property_fee_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  effective_from date not null,
  mgmt_fee_mode text,
  mgmt_fee_pct numeric,
  mgmt_fee_amount numeric,
  mgmt_fee_period text,
  mgmt_fee_on date,
  fee_vat_inclusive boolean,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (property_id, effective_from)
);
create index if not exists property_fee_history_prop_idx on public.property_fee_history (property_id, effective_from);

alter table public.property_fee_history enable row level security;
drop policy if exists property_fee_history_read on public.property_fee_history;
create policy property_fee_history_read on public.property_fee_history for select
  using (watheq_can_read(user_id));
drop policy if exists zz_scope on public.property_fee_history;
create policy zz_scope on public.property_fee_history as restrictive for all
  using (watheq_prop_ok(user_id, property_id)) with check (watheq_prop_ok(user_id, property_id));
revoke all on public.property_fee_history from anon;
revoke insert, update, delete, truncate on public.property_fee_history from authenticated;
grant select on public.property_fee_history to authenticated;

create or replace function public.watheq_fee_history_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if (new.mgmt_fee_mode, new.mgmt_fee_pct, new.mgmt_fee_amount, new.mgmt_fee_period, new.mgmt_fee_on, new.fee_vat_inclusive)
     is not distinct from (old.mgmt_fee_mode, old.mgmt_fee_pct, old.mgmt_fee_amount, old.mgmt_fee_period, old.mgmt_fee_on, old.fee_vat_inclusive) then
    return new;
  end if;
  if not exists (select 1 from property_fee_history where property_id = new.id) then
    insert into property_fee_history (user_id, property_id, effective_from, mgmt_fee_mode, mgmt_fee_pct, mgmt_fee_amount,
                                      mgmt_fee_period, mgmt_fee_on, fee_vat_inclusive, created_by)
    values (old.user_id, old.id, date '2000-01-01', old.mgmt_fee_mode, old.mgmt_fee_pct, old.mgmt_fee_amount,
            old.mgmt_fee_period, old.mgmt_fee_on, old.fee_vat_inclusive, auth.uid());
  end if;
  insert into property_fee_history (user_id, property_id, effective_from, mgmt_fee_mode, mgmt_fee_pct, mgmt_fee_amount,
                                    mgmt_fee_period, mgmt_fee_on, fee_vat_inclusive, created_by)
  values (new.user_id, new.id, greatest(watheq_today(), date '2000-01-02'), new.mgmt_fee_mode, new.mgmt_fee_pct, new.mgmt_fee_amount,
          new.mgmt_fee_period, new.mgmt_fee_on, new.fee_vat_inclusive, auth.uid())
  on conflict (property_id, effective_from) do update set
    mgmt_fee_mode = excluded.mgmt_fee_mode, mgmt_fee_pct = excluded.mgmt_fee_pct, mgmt_fee_amount = excluded.mgmt_fee_amount,
    mgmt_fee_period = excluded.mgmt_fee_period, mgmt_fee_on = excluded.mgmt_fee_on, fee_vat_inclusive = excluded.fee_vat_inclusive,
    created_by = excluded.created_by, created_at = now();
  return new;
end $$;
revoke all on function public.watheq_fee_history_log() from public, anon, authenticated;
drop trigger if exists zz_fee_history on public.properties;
create trigger zz_fee_history after update of mgmt_fee_mode, mgmt_fee_pct, mgmt_fee_amount, mgmt_fee_period, mgmt_fee_on, fee_vat_inclusive
  on public.properties for each row execute function public.watheq_fee_history_log();
