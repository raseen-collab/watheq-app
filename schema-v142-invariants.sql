-- schema-v142 — فحص سلامة ليلي للبيانات المالية (17 ديسمبر 2026)
--
-- بعد أخطاء «🔑 تأجير جديد» الخمسة (كامنة لم يرها اختبار الشاشة ولا العرض التجريبي) صار فحص
-- البيانات نفسها كل ليلة: قواعد يجب أن تبقى صحيحة دائمًا. أي مخالفة تصل عبيد في نبض الصباح
-- على تليجرام قبل أن يكتشفها المكتب.
--
-- قراءة فقط. لا يُستدعى إلا بمفتاح الخادم (service_role) — لا للمكاتب ولا للزوار.
-- كل سطر: الفحص، المكتب، العقار، الوحدة، والتفصيل.

create or replace function public.watheq_invariants()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare out jsonb := '[]'::jsonb;
        relet_src text;
        reviewed text[] := array['id','property_id','created_at','months_late','last_paid','debt_updated_at',
                                 'term_started_at','elec_notice_at','elec_notice_count','elec_notice_name',
                                 'elec_notice_account','covered_by'];
begin
  -- ١) المحصَّل المخزَّن للعقار = مجموع دفعاته
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','collected','office',p.user_id,'property',p.name,
            'detail', 'المحصَّل ' || round(coalesce(p.collected,0),2) || ' ≠ مجموع الدفعات ' || round(s.total,2)))
     from properties p
     join lateral (select coalesce(sum(x.amount),0) total from payments x
                    where x.property_id = p.id and x.association_id is null and x.owner_id is null) s on true
    where not coalesce(p.is_demo,false) and abs(coalesce(p.collected,0) - s.total) > 0.5), '[]'::jsonb);

  -- ٢) العكس: يعكس دفعة واحدة بمبلغها بالسالب، ولا تُعكس دفعة مرتين
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','reversal','office',r.user_id,'unit',r.unit_label,
            'detail','عكس لا يطابق أصله: ' || r.amount || ' مقابل ' || o.amount))
     from payments r join payments o on o.id = r.reverses where abs(r.amount + o.amount) > 0.005), '[]'::jsonb);
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','reversal','office',z.user_id,
            'detail','دفعة معكوسة ' || z.n || ' مرات: ' || z.reverses))
     from (select reverses, min(user_id::text)::uuid user_id, count(*) n from payments where reverses is not null
            group by reverses having count(*) > 1) z), '[]'::jsonb);
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','reversal','office',x.user_id,'unit',x.unit_label,
            'detail','مبلغ سالب بلا دفعة أصل: ' || x.amount))
     from payments x where x.amount < 0 and x.reverses is null), '[]'::jsonb);

  -- ٣) دفعة بلا صاحب (لا وحدة ولا مستأجر سابق ولا جمعية)
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','orphan_payment','office',x.user_id,
            'detail','دفعة ' || x.amount || ' بتاريخ ' || x.paid_on || ' بلا وحدة'))
     from payments x where x.tenant_id is null and x.past_tenancy_id is null
       and x.association_id is null and x.owner_id is null), '[]'::jsonb);

  -- ٤) دين المستأجرين السابقين: المسدَّد لا يتجاوز الدين، والحالة توافق الرصيد
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','past_debt','office',pt.user_id,'unit',pt.unit,
            'detail', pt.name || ': الدين ' || pt.debt_amount || ' · المسدَّد ' || pt.debt_paid || ' · الحالة ' || coalesce(pt.debt_status,'—')))
     from past_tenancies pt
    where pt.debt_paid > pt.debt_amount + 0.005
       or (pt.debt_status = 'settled' and pt.debt_paid < pt.debt_amount - 0.005)
       or (pt.debt_status = 'open' and pt.debt_amount > 0 and pt.debt_paid >= pt.debt_amount - 0.005)), '[]'::jsonb);

  -- ٥) الضمان المحتجز لا يصير سالبًا
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','trust','office',z.user_id,'unit',z.unit,
            'detail','رصيد الضمان المحتجز سالب: ' || round(z.h,2)))
     from (select tenant_id, min(user_id::text)::uuid user_id, min(unit) unit,
                  sum(case when kind = 'deposit_in' then abs(amount)
                           when kind in ('deposit_out','deposit_applied') then -abs(amount) else 0 end) h
             from trust_ledger where tenant_id is not null group by tenant_id) z where z.h < -0.005), '[]'::jsonb);

  -- ٦) عدّادات الوحدة لا تكون سالبة
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','counters','office',p.user_id,'property',p.name,'unit',t.unit,
            'detail','عدّاد سالب: مسدَّد ' || coalesce(t.paid_periods,0) || ' · جزئي ' || coalesce(t.partial_amount,0) || ' · مرحَّل ' || coalesce(t.carried_debt,0)))
     from tenants t join properties p on p.id = t.property_id
    where not coalesce(p.is_demo,false)
      and (coalesce(t.paid_periods,0) < 0 or coalesce(t.partial_amount,0) < 0 or coalesce(t.carried_debt,0) < 0)), '[]'::jsonb);

  -- ٧) العدّاد أقل من دفعات المدة المسجّلة: دفعات استُلمت ولا تظهر في حساب الوحدة
  --    (العكس — العدّاد أكبر — طبيعي: رصيد افتتاحي من قبل وثيق)
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','counter_below_payments','office',p.user_id,'property',p.name,
            'unit',t.unit,'tenant',t.id,
            'detail', t.name || ': العدّاد يعادل ' || round(c.credit,2) || ' والدفعات المسجّلة لهذه المدة ' || round(c.ledger,2)))
     from tenants t join properties p on p.id = t.property_id
     join lateral (select watheq_credit_of(coalesce(t.paid_periods,0), coalesce(t.partial_amount,0), coalesce(t.rent_amount,0),
                                           t.contract_periods, t.last_installment) credit,
                          (select coalesce(sum(x.amount),0) from payments x
                            where x.tenant_id = t.id and coalesce(x.applies_to,'rent') = 'rent'
                              and (t.term_started_at is null or x.created_at >= t.term_started_at)) ledger) c on true
    where not coalesce(p.is_demo,false) and t.covered_by is null and coalesce(t.rent_amount,0) > 0
      and c.credit + 1 < c.ledger), '[]'::jsonb);

  -- ٨) وحدة «ضمن عقد» وحدة أُخليت
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','covered','office',p.user_id,'property',p.name,'unit',c.unit,
            'detail','ما زالت «ضمن عقد» الوحدة ' || coalesce(l.unit,'—') || ' وقد أُخليت'))
     from tenants c join tenants l on l.id = c.covered_by join properties p on p.id = c.property_id
    where c.status is distinct from 'vacated' and l.status = 'vacated'), '[]'::jsonb);

  -- ٩) عمود جديد في الوحدات لم يُراجَع في «🔑 تأجير جديد» — أصل أخطاء 17 ديسمبر
  select prosrc into relet_src from pg_proc where oid = 'public.watheq_relet_unit(uuid,numeric,jsonb,uuid)'::regprocedure;
  out := out || coalesce((select jsonb_agg(jsonb_build_object('check','relet_columns',
            'detail','عمود «' || c.column_name || '» في الوحدات لا تذكره دالة «تأجير جديد» — هل يبقى من المستأجر السابق؟'))
     from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'tenants'
      and not (c.column_name = any(reviewed))
      and position('''' || c.column_name || '''' in relet_src) = 0
      and position(c.column_name || ' =' in relet_src) = 0), '[]'::jsonb);

  return out;
end $$;

revoke all on function public.watheq_invariants() from public, anon, authenticated;
grant execute on function public.watheq_invariants() to service_role;
