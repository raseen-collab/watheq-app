-- ============================================================
-- وثيق — v139 (16 ديسمبر 2026، قرار عبيد «نسحبها كطبقة أمان إضافية»)
-- 25 جدولًا في public كان للزائر غير المسجّل (anon) صلاحيات عليها (قراءة/إضافة/تعديل/حذف/تفريغ)
-- من صلاحيات Supabase الافتراضية. سياسات RLS تمنعه فعليًا (كلها تشترط auth.uid() أو watheq_*)،
-- وهذا سحب احتياطي ثانٍ: لو أخطأت سياسة يومًا لا يصل الزائر لشيء.
-- لا صفحة عامة تقرأ هذه الجداول بصلاحية الزائر: رابط المالك ورابط المستأجر يقرآن بمفتاح الخادم.
-- والجداول الجديدة لا تُعطى للزائر تلقائيًا بعد اليوم.
-- لا يغيّر أي بيانات. آمن لإعادة التشغيل.
-- ============================================================
do $$
declare r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p')
      and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
        or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete')
        or has_table_privilege('anon', c.oid, 'truncate'))
  loop
    execute format('revoke all on table public.%I from anon', r.relname);
  end loop;
end $$;

alter default privileges in schema public revoke all on tables from anon;
