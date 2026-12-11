-- schema-v127 — نقل ملكية وحدة في الجمعية + سجل استحقاق كل فترة (11 ديسمبر 2026)
--
-- من تدقيق الجمعيات (البند 12 والبند 3):
--  • بيع الوحدة كان يتم بتعديل اسم المالك: المشتري يرث دين البائع، وكشفه يطبع دفعات البائع باسمه.
--  • الإنذار والكشف يحسبان «عدد الفترات × الرسم الحالي» فيكتبان وقائع غير صحيحة بعد تغيّر الرسم.
--
--  watheq_owner_transfer   نقل ملكية الوحدة لمالك جديد: صف جديد للمشتري، والبائع يبقى «مالكًا سابقًا»
--                          بسجل دفعاته. رصيد البائع (دينه) يبقى عليه أو ينتقل للمشتري حسب قرار المكتب
--                          في كل نقل — القرار نظامي ولا نختاره نحن. الرصيد المقدَّم يتبع الوحدة دائمًا.
--                          الفترات المستحقة بعد تاريخ البيع (المسجّلة في hoa_charges) تُنقل للمشتري.
--  hoa_charges             سطر لكل مالك ولكل فترة يستحقها الاستحقاق التلقائي، بمبلغها وقتها.
--                          سجلّ إضافي فقط: لا يغيّر حساب أي رصيد. الكشف والإنذار يذكران به الفترات الفعلية.
--  المالك السابق           لا يُستحق عليه شيء، ولا يُحسب في الوحدات والحصص وحدّ الباقة، ولا يعتمد
--                          مستندات ولا يفتح طلبات صيانة، ولا يحمل رصيدًا دائنًا، ولا يُحذف.
--  إصلاح                   حذف الحساب (watheq_purge_office_hoa) كان يتوقف إن كان على أي مالك متأخرات:
--                          حارس الحذف لم يكن يستثني مسار الحذف الكامل.

-- ─── الأعمدة ─────────────────────────────────────────────────────
alter table public.owners add column if not exists left_on date;
alter table public.owners add column if not exists successor_id uuid references public.owners(id) on delete set null;
alter table public.owners add column if not exists predecessor_id uuid references public.owners(id) on delete set null;
alter table public.owners add column if not exists acquired_on date;
alter table public.owners add column if not exists transfer_balance numeric(12,2) not null default 0;
comment on column public.owners.left_on is 'v127: تاريخ بيع الوحدة — الصف صار «مالكًا سابقًا» (لا استحقاق ولا تصويت)';
comment on column public.owners.transfer_balance is 'v127: الرصيد المنقول من المالك السابق عند الشراء (سالب = دين، موجب = رصيد مقدَّم)';
create index if not exists owners_successor_idx on public.owners (successor_id) where successor_id is not null;
create index if not exists owners_predecessor_idx on public.owners (predecessor_id) where predecessor_id is not null;

-- ─── سجل الاستحقاق ───────────────────────────────────────────────
create table if not exists public.hoa_charges (
  id bigserial primary key,
  user_id uuid not null,
  association_id uuid not null references public.associations(id) on delete cascade,
  owner_id uuid not null references public.owners(id) on delete cascade,
  period_start date not null,
  fee numeric(12,2) not null check (fee > 0),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists hoa_charges_owner_idx on public.hoa_charges (owner_id, period_start desc);
create index if not exists hoa_charges_assoc_idx on public.hoa_charges (association_id, period_start);
alter table public.hoa_charges enable row level security;
drop policy if exists hoa_charges_read on public.hoa_charges;
create policy hoa_charges_read on public.hoa_charges for select using (watheq_can_read(user_id));
drop policy if exists zz_scope on public.hoa_charges;
create policy zz_scope on public.hoa_charges as restrictive for all using (watheq_prop_ok(user_id, null::uuid));
revoke all on public.hoa_charges from public, anon, authenticated;
grant select on public.hoa_charges to authenticated;
grant all on public.hoa_charges to service_role;
revoke all on sequence public.hoa_charges_id_seq from public, anon, authenticated;

-- ─── الاستحقاق: يتخطّى المالك السابق ويكتب سطر كل فترة ─────────────
create or replace function public.watheq_hoa_accrue_locked(a associations)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare cur date := watheq_hoa_cur_period(a); n int; n0 int;
        prev text := coalesce(current_setting('watheq.src', true), '');
begin
  -- v64: الجمعية المؤرشفة لا يُستحق عليها شيء ولا يتقدّم تاريخها (الإرجاع يعيد ضبطه)
  if a.archived_at is not null then return 0; end if;
  n := watheq_hoa_periods_between(coalesce(a.fee_period, 'monthly'), a.accrued_through, cur);
  perform set_config('watheq.src', 'accrual', true);
  if a.accrued_through is null or n <= 0 then
    if a.accrued_through is null then update associations set accrued_through = cur where id = a.id; end if;
    perform set_config('watheq.src', prev, true);
    return 0;
  end if;
  if not a.auto_accrue then
    update associations set accrued_through = cur where id = a.id;   -- المطفأ لا يتراكم عليه شيء لاحقًا
    perform set_config('watheq.src', prev, true);
    return 0;
  end if;
  n0 := n; n := least(n, case when a.fee_period = 'annual' then 2 else 24 end);
  update owners o set months_late = s.late, partial_amount = s.partial, prepaid_months = s.prepaid
    from (select x.id, (watheq_owner_split(
                   watheq_owner_balance(x.months_late, x.partial_amount, x.prepaid_months, coalesce(x.fee_override, a.fee))
                     - n * coalesce(x.fee_override, a.fee),
                   coalesce(x.fee_override, a.fee))).*
            from owners x where x.association_id = a.id and x.left_on is null
                            and coalesce(x.fee_override, a.fee, 0) > 0) s
   where o.id = s.id;
  -- v127: سطر لكل فترة بمبلغها وقتها (أحدث n فترات تنتهي بالفترة الحالية)
  insert into hoa_charges (user_id, association_id, owner_id, period_start, fee, amount)
  select a.user_id, a.id, x.id,
         case when a.fee_period = 'annual' then (cur - make_interval(years => g - 1))::date
              else (cur - make_interval(months => g - 1))::date end,
         coalesce(x.fee_override, a.fee), coalesce(x.fee_override, a.fee)
    from owners x cross join generate_series(1, n) g
   where x.association_id = a.id and x.left_on is null and coalesce(x.fee_override, a.fee, 0) > 0;
  update associations set accrued_through = cur where id = a.id;
  insert into hoa_audit (user_id, association_id, actor, source, action, before, after)
  values (a.user_id, a.id, auth.uid(), 'accrual', 'accrue',
          jsonb_build_object('accrued_through', a.accrued_through),
          jsonb_build_object('accrued_through', cur, 'months', n, 'months_due', n0, 'fee', a.fee,
                             'period', coalesce(a.fee_period, 'monthly'), 'fee_basis', coalesce(a.fee_basis, 'equal'),
                             'owners', (select count(*) from owners where association_id = a.id and left_on is null)));
  perform set_config('watheq.src', prev, true);
  return n;
end $$;

-- ─── إعادة التسعير: المالك السابق خارج الحصص والتقسيم (رسمه مجمَّد عند النقل) ─────
create or replace function public.watheq_assoc_reprice_locked(a associations, p_fee numeric, p_basis text, p_period text, p_total numeric, p_fiscal integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare src0 text := coalesce(current_setting('watheq.src', true), '');
        v_fee numeric := round(coalesce(p_fee, 0), 2); v_tot numeric := round(p_total, 2);
        cnt int; missing int; nonpos int; ssum numeric; tiny int; cur date; res jsonb;
begin
  if p_basis is null or p_basis not in ('equal', 'share') then raise exception 'أساس الرسوم غير معروف'; end if;
  if p_period is null or p_period not in ('monthly', 'annual') then raise exception 'فترة الرسوم غير معروفة'; end if;
  if p_fiscal is null or p_fiscal not between 1 and 12 then raise exception 'شهر بداية السنة المالية بين 1 و12'; end if;
  if v_fee < 0 or v_fee > 10000000 then raise exception 'قيمة الاشتراك غير صالحة'; end if;
  if v_tot is not null and (v_tot < 0 or v_tot > 1000000000) then raise exception 'إجمالي الموازنة غير صالح'; end if;

  -- v64: اشتراك صفر بأساس متساوٍ والملاك عليهم/لهم أرصدة ⇒ تضيع الأرصدة (لا تقسيم على صفر)
  if p_basis = 'equal' and v_fee <= 0 and exists (select 1 from owners where association_id = a.id and left_on is null
       and (coalesce(months_late, 0) > 0 or coalesce(prepaid_months, 0) > 0 or coalesce(partial_amount, 0) <> 0)) then
    raise exception 'لا يمكن جعل الاشتراك صفرًا وللملاك أرصدة قائمة — سوِّ الأرصدة أولًا أو أبقِ قيمة الاشتراك';
  end if;
  if p_basis = 'share' then
    if coalesce(v_tot, 0) <= 0 then raise exception 'حدّد إجمالي الموازنة السنوية أولًا لتوزيعها حسب الحصص'; end if;
    select count(*), count(*) filter (where share_pct is null), count(*) filter (where share_pct <= 0),
           coalesce(sum(share_pct), 0)
      into cnt, missing, nonpos, ssum
      from owners where association_id = a.id and left_on is null;
    if cnt = 0 then raise exception 'أضف الملاك وحصصهم أولًا'; end if;
    if missing > 0 then raise exception 'ملّاك بلا حصة: % من % — أدخل حصة كل مالك أولًا', missing, cnt; end if;
    if nonpos > 0 then raise exception 'حصة كل مالك يجب أن تكون أكبر من صفر (% بحصة صفر)', nonpos; end if;
    if abs(ssum - 100) > 0.01 then
      raise exception 'مجموع الحصص %٪ — يجب أن يساوي 100٪ (بفارق لا يتجاوز 0.01)', round(ssum, 4);
    end if;
    select count(*) into tiny from owners
     where association_id = a.id and left_on is null and watheq_share_fee(v_tot, share_pct, p_period) <= 0;
    if tiny > 0 then raise exception 'حصة % مالك صغيرة جدًا فيصبح رسمه صفرًا — راجع الحصص أو الموازنة', tiny; end if;
  end if;

  cur := watheq_hoa_period_start(p_period, p_fiscal, watheq_today());
  perform set_config('watheq.src', 'fee_plan', true);

  update owners o set fee_override = s.nov,
         months_late = coalesce(s.late, o.months_late),
         partial_amount = coalesce(s.partial, o.partial_amount),
         prepaid_months = coalesce(s.prepaid, o.prepaid_months)
    from (select y.id, y.nov, sp.late, sp.partial, sp.prepaid
            from (select x.id, x.months_late, x.partial_amount, x.prepaid_months,
                         coalesce(x.fee_override, a.fee, 0) as oldfee,
                         case when p_basis = 'share' then watheq_share_fee(v_tot, x.share_pct, p_period) end as nov
                    from owners x where x.association_id = a.id and x.left_on is null) y
            -- التقسيم فقط حين يتغيّر الرسم وكلاهما موجب (وإلا تبقى الأرقام كما هي)
            left join lateral (
              select (watheq_owner_split(watheq_owner_balance(y.months_late, y.partial_amount, y.prepaid_months, y.oldfee),
                                         coalesce(y.nov, v_fee))).*
               where y.oldfee > 0 and coalesce(y.nov, v_fee) > 0 and y.oldfee is distinct from coalesce(y.nov, v_fee)
            ) sp on true) s
   where o.id = s.id;

  update associations set fee = v_fee, fee_basis = p_basis, fee_period = p_period, total_budget = v_tot,
         fiscal_start_month = p_fiscal,
         accrued_through = case when coalesce(a.fee_period, 'monthly') is distinct from p_period
                                  or (p_period = 'annual' and coalesce(a.fiscal_start_month, 1) is distinct from p_fiscal)
                                then cur else accrued_through end
   where id = a.id;
  perform set_config('watheq.src', src0, true);

  select jsonb_build_object('fee', v_fee, 'fee_basis', p_basis, 'fee_period', p_period, 'total_budget', v_tot,
           'fiscal_start_month', p_fiscal,
           'owners', coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'fee_override', o.fee_override,
               'months_late', o.months_late, 'partial_amount', o.partial_amount, 'prepaid_months', o.prepaid_months,
               'share_pct', o.share_pct)), '[]'::jsonb))
    into res from owners o where o.association_id = a.id and o.left_on is null;

  insert into hoa_audit (user_id, association_id, actor, source, action, before, after)
  values (a.user_id, a.id, auth.uid(), 'fee_plan', 'reprice',
          jsonb_build_object('fee', a.fee, 'fee_basis', a.fee_basis, 'fee_period', a.fee_period,
                             'total_budget', a.total_budget, 'fiscal_start_month', a.fiscal_start_month),
          res - 'owners' || jsonb_build_object('owners', jsonb_array_length(res->'owners')));
  return res;
end $$;

-- ─── حدّ الباقة (20 وحدة): المالك السابق لا يُحسب ─────────────────
create or replace function public.watheq_entitlement_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  j jsonb := to_jsonb(coalesce(new, old));
  v_product text := tg_argv[0];
  v_office uuid; v_state text; v_plan text; v_type text; n int;
begin
  if auth.uid() is null then return coalesce(new, old); end if;

  if tg_table_name = 'payments' then
    v_product := case when (j ? 'association_id' and j->>'association_id' is not null)
                        or (j ? 'owner_id' and j->>'owner_id' is not null) then 'hoa' else 'property' end;
  end if;

  v_office := nullif(j->>'user_id', '')::uuid;
  if v_office is null and j ? 'association_id' and j->>'association_id' is not null then
    select a.user_id into v_office from associations a where a.id = (j->>'association_id')::uuid;
  end if;
  if v_office is null and j ? 'property_id' and j->>'property_id' is not null then
    select p.user_id into v_office from properties p where p.id = (j->>'property_id')::uuid;
  end if;
  if v_office is null and j ? 'tenant_id' and j->>'tenant_id' is not null then
    select t.user_id into v_office from tenants t where t.id = (j->>'tenant_id')::uuid;
  end if;
  if v_office is null then return coalesce(new, old); end if;

  -- (v78) حساب المسوّق العقاري: المعروضات وما حولها فقط — تجربةً واشتراكًا
  select account_type into v_type from profiles where id = v_office;
  if v_type = 'marketer' and tg_table_name not in
     ('listings','seeker_requests','listing_links','listing_shows','compliance_items','ad_posts') then
    raise exception using errcode = 'P0001',
      message = 'حساب المسوّق العقاري يشمل المعروضات والطلبات فقط — لإدارة عقارات ووحدات مؤجّرة راسلنا لتحويل الحساب إلى باقة المالك أو المكتب.';
  end if;

  select s.state, s.plan into v_state, v_plan from watheq_product_state(v_office, v_product) s;

  if v_state = 'expired' then
    raise exception using errcode = 'P0001',
      message = 'انتهى الاشتراك أو التجربة — الحساب الآن للقراءة والتصدير فقط. فعّل الاشتراك لتعود الإضافة والتعديل.';
  end if;

  if v_state in ('paid', 'grace') and (tg_op = 'INSERT'
       or (tg_op = 'UPDATE' and tg_table_name = 'associations'
           and (to_jsonb(old)->>'archived_at') is not null and (j->>'archived_at') is null)) then
    if tg_op = 'INSERT' and tg_table_name = 'properties' and v_plan = 'basic' and not coalesce((j->>'is_demo')::boolean, false) then
      perform 1 from profiles where id = v_office for update;
      select count(*) into n from properties where user_id = v_office and not coalesce(is_demo, false);
      if n >= 1 then
        raise exception using errcode = 'P0001',
          message = 'باقة المالك تشمل عقارًا واحدًا — لإضافة عقارات أكثر انتقل إلى باقة المكتب.';
      end if;
    elsif tg_table_name = 'associations' and v_plan in ('basic', 'pro') then
      perform 1 from profiles where id = v_office for update;
      select count(*) into n from associations
       where user_id = v_office and archived_at is null
         and (tg_op = 'INSERT' or id <> (j->>'id')::uuid);
      if n >= 1 then
        raise exception using errcode = 'P0001',
          message = 'باقتك تشمل جمعية واحدة — لإدارة أكثر من جمعية انتقل إلى الباقة الشاملة.';
      end if;
    elsif tg_op = 'INSERT' and tg_table_name = 'owners' and v_plan = 'basic' then
      perform 1 from profiles where id = v_office for update;
      -- v127: المالك السابق (باع وحدته) لا يشغل وحدة
      select count(*) into n from owners where association_id = (j->>'association_id')::uuid and left_on is null;
      if n >= 20 then
        raise exception using errcode = 'P0001',
          message = 'الباقة الأساسية تشمل حتى 20 وحدة — للوحدات بلا حد انتقل إلى الباقة الاحترافية.';
      end if;
    end if;
  end if;

  return coalesce(new, old);
end $$;

-- ─── عدّاد الروابط وبيانات العمارة: الملاك الحاليون فقط ────────────
create or replace function public.watheq_assoc_link_counts(p_assoc uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare office uuid;
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select user_id into office from associations where id = p_assoc;
  if office is null or not watheq_can_read(office) then raise exception 'not authorized'; end if;
  return jsonb_build_object(
    'owners', (select count(*) from owners where association_id = p_assoc and left_on is null),
    'linked', (select count(distinct k.owner_id) from hoa_member_links k join owners o on o.id = k.owner_id and o.association_id = p_assoc
                where k.association_id = p_assoc and k.revoked_at is null and o.left_on is null),
    'seen',   (select count(distinct k.owner_id) from hoa_member_links k join owners o on o.id = k.owner_id and o.association_id = p_assoc
                where k.association_id = p_assoc and k.revoked_at is null and k.last_seen_at is not null and o.left_on is null));
end $$;

create or replace function public.watheq_hoa_building_data(p_assoc uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare a associations%rowtype; t date := watheq_today(); m0 date; y0 date; res jsonb;
begin
  select * into a from associations where id = p_assoc;
  if not found then return null; end if;
  m0 := date_trunc('month', t)::date;
  y0 := watheq_hoa_period_start('annual', coalesce(a.fiscal_start_month, 1), t);
  select jsonb_build_object(
    'name', a.name,
    'units', coalesce(a.units, 0),
    'fee', case when coalesce(a.fee_basis, 'equal') = 'equal' then coalesce(a.fee, 0) end,
    'fee_period', coalesce(a.fee_period, 'monthly'),
    'fee_basis', coalesce(a.fee_basis, 'equal'),
    'fund_balance', coalesce(a.fund_balance, 0),
    'today', t, 'month_start', m0, 'year_start', y0,
    'month_collected', (select coalesce(sum(p.amount), 0) from payments p
        where p.association_id = a.id and p.user_id = a.user_id
          and p.paid_on >= m0 and p.paid_on < (m0 + interval '1 month')::date),
    'year_collected', (select coalesce(sum(p.amount), 0) from payments p
        where p.association_id = a.id and p.user_id = a.user_id
          and p.paid_on >= y0 and p.paid_on < (y0 + interval '1 year')::date),
    'month_expenses', (select coalesce(sum(e.amount), 0) from association_expenses e
        where e.association_id = a.id and e.spent_on >= m0 and e.spent_on < (m0 + interval '1 month')::date),
    'year_expenses', (select coalesce(sum(e.amount), 0) from association_expenses e
        where e.association_id = a.id and e.spent_on >= y0 and e.spent_on < (y0 + interval '1 year')::date),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', s.category, 'total', s.total)
                                               order by s.total desc, s.category)
        from (select e.category, sum(e.amount) as total from association_expenses e
               where e.association_id = a.id and e.spent_on >= y0 and e.spent_on < (y0 + interval '1 year')::date
               group by e.category having sum(e.amount) <> 0) s), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('spent_on', x.spent_on, 'category', x.category,
                                             'description', x.description, 'amount', x.amount)
                                          order by x.spent_on desc, x.created_at desc)
        from (select e.spent_on, e.category, e.description, e.amount, e.created_at from association_expenses e
               where e.association_id = a.id and e.reverses is null
                 and not exists (select 1 from association_expenses r where r.reverses = e.id)
               order by e.spent_on desc, e.created_at desc limit 20) x), '[]'::jsonb),
    'owners_total', (select count(*) from owners o where o.association_id = a.id and o.left_on is null),
    'owners_paid', (select count(*) from owners o where o.association_id = a.id and o.left_on is null and coalesce(o.months_late, 0) = 0)
  ) into res;
  -- v66: طلبات الصيانة أعدادًا فقط — الأوصاف قد تحوي أسماء فلا تُعرض أبدًا
  res := res || jsonb_build_object('requests', (select jsonb_build_object(
      'open', count(*) filter (where r.status in ('new', 'in_progress')),
      'closed', count(*) filter (where r.status in ('done', 'rejected')),
      'avg_days_to_close', round(avg(extract(epoch from (r.closed_at - r.created_at)) / 86400.0)
                                 filter (where r.status = 'done' and r.closed_at is not null), 1))
    from hoa_requests r where r.association_id = a.id));
  return res || jsonb_build_object('collection_pct',
    case when (res->>'owners_total')::int > 0
         then round(100.0 * (res->>'owners_paid')::int / (res->>'owners_total')::int)::int else null end);
end $$;

-- ─── صفحة المالك: المالك السابق يرى حسابه فقط ─────────────────────
create or replace function public.watheq_hoa_portal(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare l hoa_member_links%rowtype; a associations%rowtype; o owners%rowtype; res jsonb;
begin
  l := watheq_hoa_link_resolve(p_token);
  if l.id is null then return null; end if;

  select * into a from associations where id = l.association_id;
  if a.archived_at is null and (a.accrued_through is null or a.accrued_through < watheq_hoa_cur_period(a)) then
    select * into a from associations where id = l.association_id for update;
    perform watheq_hoa_accrue_locked(a);
  end if;
  select * into a from associations where id = l.association_id;
  select * into o from owners where id = l.owner_id;

  update hoa_member_links set last_seen_at = now() where id = l.id;

  select jsonb_build_object(
    'association', jsonb_build_object('name', a.name, 'fee', coalesce(o.fee_override, a.fee, 0),
                   'fee_period', coalesce(a.fee_period, 'monthly'), 'fee_basis', coalesce(a.fee_basis, 'equal'),
                   'mullak_reg_no', a.mullak_reg_no, 'unified_no', a.unified_no,
                   'bank_name', a.bank_name, 'bank_account_name', a.bank_account_name, 'iban', a.iban),
    'office', (select jsonb_build_object('org_name', p.org_name, 'billing_name', p.billing_name, 'billing_phone', p.billing_phone)
                 from profiles p where p.id = l.user_id),
    'owner', jsonb_build_object('name', o.name, 'unit', o.unit,
               'months_late', coalesce(o.months_late, 0), 'partial_amount', coalesce(o.partial_amount, 0),
               'prepaid_months', coalesce(o.prepaid_months, 0), 'last_paid', o.last_paid,
               'fee', coalesce(o.fee_override, a.fee, 0), 'share_pct', o.share_pct,
               'opening_set', coalesce(o.opening_set, true),
               'left_on', o.left_on, 'acquired_on', o.acquired_on, 'transfer_balance', coalesce(o.transfer_balance, 0)),
    'today', watheq_today(),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_on', p.paid_on, 'amount', p.amount,
               'method', p.method, 'reference', p.reference, 'periods_covered', p.periods_covered,
               'receipt_no', p.receipt_no, 'payer_name', p.payer_name, 'unit_label', p.unit_label,
               'mullak_registered', coalesce(p.mullak_registered, false))
             order by p.paid_on desc, p.created_at desc)
        from payments p
       where p.owner_id = l.owner_id and p.association_id = l.association_id and p.user_id = l.user_id
         and p.amount > 0 and p.reverses is null
         and not exists (select 1 from payments r where r.reverses = p.id)), '[]'::jsonb),
    -- v127: المالك السابق لا يرى ما صدر بعد بيع وحدته
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title,
               'created_at', d.created_at, 'requires_signature', d.requires_signature,
               'closes_at', d.closes_at,
               'decision', (select s.decision from hoa_signatures s where s.document_id = d.id
                              and s.owner_id = l.owner_id and s.decision <> 'seen' limit 1),
               'decided_at', (select s.signed_at from hoa_signatures s where s.document_id = d.id
                              and s.owner_id = l.owner_id and s.decision <> 'seen' limit 1),
               'seen_at', (select s.signed_at from hoa_signatures s where s.document_id = d.id
                              and s.owner_id = l.owner_id and s.decision = 'seen' limit 1))
             order by d.created_at desc)
        from hoa_documents d
       where d.association_id = l.association_id and d.user_id = l.user_id and d.cancelled_at is null
         and (o.left_on is null or (d.created_at at time zone 'Asia/Riyadh')::date <= o.left_on)), '[]'::jsonb),
    -- v64: الدفعات المعكوسة (لفتح سندها برابط مباشر مع ختم «سند معكوس») — القائمة تبقى صافية
    'reversed_payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_on', p.paid_on, 'amount', p.amount,
               'method', p.method, 'reference', p.reference, 'periods_covered', p.periods_covered,
               'receipt_no', p.receipt_no, 'payer_name', p.payer_name, 'unit_label', p.unit_label,
               'reversed_on', (select (r.created_at at time zone 'Asia/Riyadh')::date from payments r where r.reverses = p.id limit 1)))
        from payments p
       where p.owner_id = l.owner_id and p.association_id = l.association_id and p.user_id = l.user_id
         and p.amount > 0 and p.reverses is null
         and exists (select 1 from payments r where r.reverses = p.id)), '[]'::jsonb),
    -- v66: حوالات أبلغ عنها هذا المالك وحالتها، وطلبات الصيانة التي فتحها (له وحده)
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'amount', c.amount, 'transfer_date', c.transfer_date,
               'bank_ref', c.bank_ref, 'status', c.status, 'reject_reason', c.reject_reason,
               'approved_payment_id', c.approved_payment_id, 'created_at', c.created_at) order by c.created_at desc)
        from (select * from hoa_payment_claims c0 where c0.owner_id = l.owner_id and c0.association_id = l.association_id
                and c0.user_id = l.user_id order by c0.created_at desc limit 10) c), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category, 'location', r.location,
               'description', r.description, 'status', r.status, 'manager_note', r.manager_note,
               'created_at', r.created_at, 'updated_at', r.updated_at, 'closed_at', r.closed_at) order by r.created_at desc)
        from (select * from hoa_requests r0 where r0.owner_id = l.owner_id and r0.association_id = l.association_id
                and r0.user_id = l.user_id order by r0.created_at desc limit 10) r), '[]'::jsonb),
    'building', case when o.left_on is null then watheq_hoa_building_data(l.association_id) end
  ) into res;
  return res;
end $$;

create or replace function public.watheq_hoa_portal_doc(p_token text, p_doc uuid, p_ip text default null, p_ua text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare l hoa_member_links%rowtype; d hoa_documents%rowtype; o owners%rowtype; aname text;
begin
  l := watheq_hoa_link_resolve(p_token);
  if l.id is null then return null; end if;
  select * into d from hoa_documents
   where id = p_doc and association_id = l.association_id and user_id = l.user_id and cancelled_at is null;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into o from owners where id = l.owner_id;
  -- v127: ما صدر بعد بيع الوحدة ليس للمالك السابق
  if o.left_on is not null and (d.created_at at time zone 'Asia/Riyadh')::date > o.left_on then
    return jsonb_build_object('status', 'not_found');
  end if;
  select name into aname from associations where id = l.association_id;

  update hoa_member_links set last_seen_at = now() where id = l.id;
  insert into hoa_signatures (user_id, association_id, document_id, owner_id, owner_name, unit, link_id,
                              decision, doc_sha256, ip, user_agent)
  values (l.user_id, l.association_id, d.id, l.owner_id, o.name, o.unit, l.id, 'seen', d.body_sha256,
          left(p_ip, 64), left(p_ua, 300))
  on conflict (document_id, owner_id) where decision = 'seen' do nothing;

  return jsonb_build_object('status', 'ok',
    'association', jsonb_build_object('name', aname),
    'owner', jsonb_build_object('name', o.name, 'unit', o.unit, 'left_on', o.left_on),
    'today', watheq_today(),
    'document', jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'body_html', d.body_html,
                  'body_sha256', d.body_sha256, 'created_at', d.created_at,
                  'requires_signature', d.requires_signature, 'closes_at', d.closes_at),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('decision', s.decision, 'signed_at', s.signed_at,
                        'typed_name', s.typed_name) order by s.signed_at)
                        from hoa_signatures s where s.document_id = d.id and s.owner_id = l.owner_id), '[]'::jsonb));
end $$;

-- ─── الاعتماد وطلب الصيانة: ليسا للمالك السابق ─────────────────────
create or replace function public.watheq_hoa_sign(p_token text, p_doc uuid, p_decision text, p_typed_name text, p_comment text default null, p_ip text default null, p_ua text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare l hoa_member_links%rowtype; d hoa_documents%rowtype; o owners%rowtype;
        nm text := btrim(regexp_replace(coalesce(p_typed_name, ''), '\s+', ' ', 'g')); n int;
begin
  l := watheq_hoa_link_resolve(p_token);
  if l.id is null then return 'invalid_link'; end if;
  select * into d from hoa_documents
   where id = p_doc and association_id = l.association_id and user_id = l.user_id;
  if not found then return 'not_found'; end if;
  select * into o from owners where id = l.owner_id;
  if o.left_on is not null then return 'former_owner'; end if;
  if d.cancelled_at is not null then return 'cancelled'; end if;
  if not d.requires_signature then return 'not_required'; end if;
  if d.closes_at is not null and d.closes_at < watheq_today() then return 'closed'; end if;
  if p_decision is null or p_decision not in ('approve','reject') then return 'bad_decision'; end if;
  if char_length(nm) not between 1 and 80 then return 'bad_name'; end if;
  if exists (select 1 from hoa_signatures where document_id = d.id and owner_id = l.owner_id
               and decision in ('approve','reject')) then
    return 'duplicate';
  end if;

  update hoa_member_links set last_seen_at = now() where id = l.id;
  insert into hoa_signatures (user_id, association_id, document_id, owner_id, owner_name, unit, link_id,
                              decision, typed_name, comment, doc_sha256, ip, user_agent)
  values (l.user_id, l.association_id, d.id, l.owner_id, o.name, o.unit, l.id, p_decision, nm,
          nullif(left(btrim(coalesce(p_comment, '')), 500), ''), d.body_sha256, left(p_ip, 64), left(p_ua, 300))
  on conflict (document_id, owner_id) where decision in ('approve','reject') do nothing;
  get diagnostics n = row_count;
  return case when n = 1 then 'ok' else 'duplicate' end;
end $$;

create or replace function public.watheq_hoa_request_submit(p_token text, p_category text, p_location text, p_description text, p_ip text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare l hoa_member_links%rowtype; o owners%rowtype; rid uuid;
        d text := btrim(regexp_replace(coalesce(p_description, ''), '[ \t]+', ' ', 'g'));
begin
  l := watheq_hoa_link_resolve(p_token);
  if l.id is null then return 'invalid_link'; end if;
  if p_category is null or p_category not in ('plumbing', 'electric', 'elevator', 'cleaning', 'security', 'ac', 'other') then return 'bad_category'; end if;
  if p_location is null or p_location not in ('common', 'unit') then return 'bad_location'; end if;
  if char_length(d) not between 3 and 1000 then return 'bad_text'; end if;
  perform 1 from associations where id = l.association_id for update;
  select * into o from owners where id = l.owner_id;
  if o.left_on is not null then return 'former_owner'; end if;
  if (select count(*) from hoa_requests where owner_id = o.id and status in ('new', 'in_progress')) >= 5 then return 'too_many'; end if;
  insert into hoa_requests (user_id, association_id, owner_id, link_id, owner_name, unit, category, location, description, ip)
  values (l.user_id, l.association_id, o.id, l.id, o.name, o.unit, p_category, p_location, d, left(p_ip, 64))
  returning id into rid;
  insert into hoa_request_log (user_id, request_id, status_from, status_to, note) values (l.user_id, rid, null, 'new', 'فُتح من صفحة المالك');
  update hoa_member_links set last_seen_at = now() where id = l.id;
  return 'ok';
end $$;

-- ─── حراسة صف المالك السابق ──────────────────────────────────────
-- لا رصيد دائن (سداد زائد أو تعديل)، ولا تغيير لحصته ورسمه المجمَّد وتاريخ نقله إلا من دالة النقل
create or replace function public.watheq_owner_left_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare src text := coalesce(nullif(current_setting('watheq.src', true), ''), 'manual'); fee numeric;
begin
  if src = 'transfer' or current_setting('watheq.purge', true) = '1' then return new; end if;
  if (new.left_on, new.successor_id, new.predecessor_id, new.acquired_on, new.transfer_balance)
     is distinct from (old.left_on, old.successor_id, old.predecessor_id, old.acquired_on, old.transfer_balance) then
    raise exception 'بيانات نقل الملكية لا تُعدَّل مباشرة' using errcode = 'P0001';
  end if;
  if old.left_on is null then return new; end if;
  if (new.share_pct, new.area_m2, new.fee_override) is distinct from (old.share_pct, old.area_m2, old.fee_override) then
    raise exception 'هذا مالك سابق باع وحدته — حصته ورسمه محفوظان كما كانا يوم النقل' using errcode = 'P0001';
  end if;
  fee := coalesce(new.fee_override, (select a.fee from associations a where a.id = new.association_id), 0);
  if fee > 0 and watheq_owner_balance(new.months_late, new.partial_amount, new.prepaid_months, fee) > 0.005 then
    raise exception 'المالك السابق «%» لا يُحمَّل رصيدًا لصالحه — المبلغ أكبر مما عليه (% ريال)',
      coalesce(new.name, '—'), round(greatest(0, -watheq_owner_balance(old.months_late, old.partial_amount, old.prepaid_months, fee)), 2)
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.watheq_owner_left_guard() from public, anon, authenticated;
drop trigger if exists aa_owner_left_guard on public.owners;
create trigger aa_owner_left_guard before update on public.owners
  for each row execute function public.watheq_owner_left_guard();

-- ─── حارس الحذف: يستثني حذف الحساب، ويحفظ المالك السابق ────────────
create or replace function public.watheq_owner_delete_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_setting('watheq.purge', true) = '1' then return old; end if;   -- v127: حذف الحساب كاملًا
  if not exists (select 1 from associations a where a.id = old.association_id) then return old; end if;
  if old.left_on is not null then
    raise exception 'لا يُحذف المالك السابق «%» (%): سجلّه ودفعاته محفوظة لكشوف الوحدة.',
      coalesce(old.name, '—'), coalesce(old.unit, '—') using errcode = 'P0001';
  end if;
  if coalesce(old.months_late, 0) <> 0 or round(coalesce(old.partial_amount, 0), 2) <> 0 or coalesce(old.prepaid_months, 0) <> 0 then
    raise exception 'لا يمكن حذف المالك «%» (%): عليه متأخرات أو له رصيد مقدَّم. سجّل السداد أو سوِّ رصيده أولًا — وعند بيع الوحدة استعمل «نقل الملكية».',
      coalesce(old.name, '—'), coalesce(old.unit, '—')
      using errcode = 'P0001';
  end if;
  return old;
end $$;

-- ─── نقل الملكية ────────────────────────────────────────────────
-- p_balance_to: من يتحمّل دين البائع — 'seller' يبقى عليه (صفّه «مالك سابق» ويُحصَّل منه)،
--               'buyer' ينتقل للمشتري. الرصيد المقدَّم ينتقل للمشتري دائمًا (يتبع الوحدة).
-- الفترات التي بدأت بعد تاريخ البيع واستُحقت على البائع (من hoa_charges) يتحمّلها المشتري في الحالتين.
create or replace function public.watheq_owner_transfer(p_owner uuid, p_new_name text, p_new_phone text,
                                                       p_balance_to text, p_on date, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare o owners%rowtype; a associations%rowtype; buyer owners%rowtype;
        nm text := btrim(regexp_replace(coalesce(p_new_name, ''), '\s+', ' ', 'g'));
        ph text := nullif(btrim(coalesce(p_new_phone, '')), '');
        nt text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
        fee numeric; bal numeric; post numeric := 0; post_n int := 0; moved numeric := 0;
        seller_bal numeric; buyer_bal numeric; ss record; bs record;
        src0 text := coalesce(current_setting('watheq.src', true), '');
begin
  if auth.uid() is null then raise exception 'not authorized'; end if;
  select * into o from owners where id = p_owner;
  if not found then raise exception 'المالك غير موجود'; end if;
  select * into a from associations where id = o.association_id for update;
  if not found or not watheq_can_manage(a.user_id) then raise exception 'not authorized'; end if;
  if a.archived_at is not null then raise exception 'الجمعية مؤرشفة — أرجعها أولًا'; end if;
  if o.left_on is not null then raise exception 'نُقلت ملكية هذه الوحدة من هذا المالك سابقًا'; end if;
  if char_length(nm) not between 2 and 120 then raise exception 'اكتب اسم المالك الجديد'; end if;
  if ph is not null and char_length(ph) > 30 then raise exception 'رقم الجوال غير صالح'; end if;
  if p_balance_to is null or p_balance_to not in ('seller', 'buyer') then raise exception 'حدّد من يتحمّل الرصيد'; end if;
  if p_on is null or p_on > watheq_today() then raise exception 'تاريخ البيع لا يكون في المستقبل'; end if;
  if p_on < coalesce(o.acquired_on, (o.created_at at time zone 'Asia/Riyadh')::date - 3650) then
    raise exception 'تاريخ البيع قبل تملّك البائع للوحدة';
  end if;

  -- الرصيد محدَّث حتى الفترة الحالية قبل القسمة
  perform watheq_hoa_accrue_locked(a);
  select * into a from associations where id = o.association_id;
  select * into o from owners where id = p_owner for update;
  fee := coalesce(o.fee_override, a.fee, 0);
  if fee <= 0 then
    if coalesce(o.months_late, 0) <> 0 or coalesce(o.prepaid_months, 0) <> 0 or round(coalesce(o.partial_amount, 0), 2) <> 0 then
      raise exception 'حدّد قيمة الاشتراك أولًا';
    end if;
    bal := 0;
  else
    bal := watheq_owner_balance(o.months_late, o.partial_amount, o.prepaid_months, fee);
  end if;

  -- فترات بدأت بعد البيع واستُحقت على البائع: غير المسدَّد منها (التخصيص للأقدم أولًا ⇒ الأحدث غير مسدَّد أولًا)
  select coalesce(sum(c.amount), 0), count(*) into post, post_n
    from hoa_charges c where c.owner_id = o.id and c.period_start > p_on;
  if bal < 0 then moved := least(post, -bal); end if;

  if p_balance_to = 'buyer' or bal > 0 then
    seller_bal := 0; buyer_bal := bal;
  else
    seller_bal := round(bal + moved, 2); buyer_bal := round(-moved, 2);
  end if;

  perform set_config('watheq.src', 'transfer', true);
  -- البائع أولًا: «مالك سابق» برسم مجمَّد (يحفظ قيمة رصيده بالريال مهما تغيّر رسم الجمعية)
  if fee > 0 then
    ss := watheq_owner_split(seller_bal, fee);
    update owners set left_on = p_on, fee_override = fee,
           months_late = ss.late, partial_amount = ss.partial, prepaid_months = ss.prepaid
     where id = o.id;
  else
    update owners set left_on = p_on where id = o.id;
  end if;

  insert into owners (association_id, name, unit, phone, share_pct, area_m2, fee_override, opening_set,
                      predecessor_id, acquired_on, transfer_balance, months_late, partial_amount, prepaid_months)
  values (o.association_id, nm, o.unit, ph, o.share_pct, o.area_m2, o.fee_override, true,
          o.id, p_on, buyer_bal, 0, 0, 0)
  returning * into buyer;
  if fee > 0 and buyer_bal <> 0 then
    bs := watheq_owner_split(buyer_bal, fee);
    update owners set months_late = bs.late, partial_amount = bs.partial, prepaid_months = bs.prepaid
     where id = buyer.id returning * into buyer;
  end if;
  update owners set successor_id = buyer.id where id = o.id;
  perform set_config('watheq.src', src0, true);

  insert into hoa_audit (user_id, association_id, owner_id, actor, source, action, before, after)
  values (a.user_id, a.id, o.id, auth.uid(), 'transfer', 'transfer',
          jsonb_build_object('name', o.name, 'unit', o.unit, 'phone', o.phone, 'balance', bal, 'fee', fee),
          jsonb_build_object('buyer_id', buyer.id, 'buyer_name', nm, 'on', p_on, 'balance_to', p_balance_to,
                             'seller_balance', seller_bal, 'buyer_balance', buyer_bal,
                             'post_sale_periods', post_n, 'post_sale_moved', moved, 'note', nt));

  return jsonb_build_object('seller_id', o.id, 'seller_balance', seller_bal, 'buyer_balance', buyer_bal,
                            'moved_post_sale', moved, 'left_on', p_on, 'fee', fee,
                            'seller', (select to_jsonb(x) from owners x where x.id = o.id),
                            'buyer', to_jsonb(buyer));
end $$;
revoke all on function public.watheq_owner_transfer(uuid, text, text, text, date, text) from public, anon;
grant execute on function public.watheq_owner_transfer(uuid, text, text, text, date, text) to authenticated;

-- ─── حذف الحساب: سجل الاستحقاق أيضًا ─────────────────────────────
create or replace function public.watheq_purge_office_hoa(p_office uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n_sig int; n_doc int; n_link int; n_exp int; n_pay int; n_aud int; n_assoc int;
begin
  if p_office is null then raise exception 'office required'; end if;
  if auth.uid() is not null then raise exception 'not authorized'; end if;
  perform set_config('watheq.purge', '1', true);
  -- v66: الحوالات (تشير إلى الدفعات) وطلبات الصيانة وسجلها أولًا
  delete from hoa_payment_claims where user_id = p_office;
  delete from hoa_request_log where user_id = p_office;
  delete from hoa_requests where user_id = p_office;
  delete from hoa_signatures where user_id = p_office; get diagnostics n_sig = row_count;
  delete from hoa_documents where user_id = p_office; get diagnostics n_doc = row_count;
  delete from hoa_member_links where user_id = p_office; get diagnostics n_link = row_count;
  delete from association_expenses where user_id = p_office and reverses is not null;
  delete from association_expenses where user_id = p_office; get diagnostics n_exp = row_count;
  delete from payments where user_id = p_office and association_id is not null and reverses is not null;
  delete from payments where user_id = p_office and association_id is not null; get diagnostics n_pay = row_count;
  delete from hoa_charges where user_id = p_office;   -- v127
  -- v127: روابط البائع والمشتري تشير لبعضها — تُفكّ قبل الحذف
  update owners set successor_id = null, predecessor_id = null
   where association_id in (select id from associations where user_id = p_office)
     and (successor_id is not null or predecessor_id is not null);
  delete from owners where association_id in (select id from associations where user_id = p_office);
  delete from association_notes where association_id in (select id from associations where user_id = p_office);
  delete from association_budgets where user_id = p_office;
  delete from associations where user_id = p_office; get diagnostics n_assoc = row_count;
  -- التدقيق أخيرًا: حذف الملاك أعلاه يكتب سطور تدقيق (مشغّل v60)
  delete from hoa_audit where user_id = p_office; get diagnostics n_aud = row_count;
  perform set_config('watheq.purge', '', true);
  return jsonb_build_object('signatures', n_sig, 'documents', n_doc, 'links', n_link, 'expenses', n_exp,
                            'payments', n_pay, 'audit', n_aud, 'associations', n_assoc);
end $$;
