-- ============================================================
-- وثيق — v138b (لمرة واحدة، بعد v138، وبموافقة عبيد فقط)
-- مكتب الأولى عدّل 12 سندًا مساء 15 ديسمبر تحت v137، فأخذت أرقامًا جديدة
-- (PV-00021..PV-00032). صاحب المكتب يريد السند نفسه برقمه. هذا يعيد لكل
-- مصروف رقمه الأصلي ويعلّمه «معدّل» (التعديل 1، 15 ديسمبر)، ويحوّل سطر
-- السجل إلى «تعديل بنفس الرقم» مع حفظ الرقم المؤقت في prev_values.temp_no.
-- الأرقام 21..32 لا يُعاد استعمالها (العدّاد لا يُلمس) — طُبعت مؤقتًا.
-- لا يحذف شيئًا. سجل العمليات (zzz_audit) يسجّل كل تغيير.
-- ============================================================
do $r$
declare v record; n int := 0;
begin
  alter table public.expenses disable trigger a_expense_voucher;
  for v in
    select vv.id vid, vv.expense_id, vv.voucher_no orig, vv.replaced_by tmp
    from public.expense_voucher_voids vv
    join public.expenses e on e.id = vv.expense_id and e.voucher_no = vv.replaced_by
    where vv.user_id = '6ee48ed2-9743-4b85-ac8c-df00ef24a165'
      and vv.replaced_by is not null and vv.replaced_by <> vv.voucher_no
      and vv.voided_at::date = '2026-12-15'
  loop
    update public.expenses
       set voucher_no = v.orig, voucher_rev = 1, voucher_revised_on = date '2026-12-15'
     where id = v.expense_id;
    update public.expense_voucher_voids
       set replaced_by = v.orig, rev = 1,
           prev_values = prev_values || jsonb_build_object('temp_no', v.tmp)
     where id = v.vid;
    n := n + 1;
  end loop;
  alter table public.expenses enable trigger a_expense_voucher;
  if n <> 12 then raise exception 'المتوقع 12 سندًا ووُجد % — لم يُطبَّق شيء', n; end if;
end $r$;
