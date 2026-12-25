#!/usr/bin/env node
/**
 * وثيق — استرجاع نسخة الجداول (JSON مفكوك من .wqbk) إلى قاعدة Postgres.
 *
 *   1) فك النسخة:   BACKUP_ENCRYPTION_KEY='...' node scripts/decrypt-backup.mjs 2026-11-22.wqbk > backup.json
 *   2) ولّد SQL:     node scripts/restore-backup.mjs backup.json > restore.sql
 *   3) نفّذه على قاعدة فيها المخطط (الجداول) وبلا بيانات:
 *        psql "<رابط القاعدة>" -v ON_ERROR_STOP=1 -f restore.sql
 *
 * خيارات:
 *   --tables=a,b       استرجاع جداول محددة فقط (مثلًا payments,tenants لمكتب واحد بعد خطأ)
 *   --skip-existing    صف موجود بنفس المفتاح يُترك (ON CONFLICT DO NOTHING) — للاسترجاع فوق قاعدة حية
 *   --office=<uuid>    استرجاع مكتب واحد فقط (24 نوفمبر 2026): صفوف المكتب وحده من كل جدول —
 *                      بالمالك (user_id) أو بعقاراته وعقوده وجمعياته — وإضافة فقط: يفرض
 *                      --skip-existing فلا يمسّ صفًّا موجودًا ولا يمسّ مكتبًا آخر. والتحقق بعده:
 *                      كل صف من صفوف المكتب في النسخة موجود الآن بمعرّفه.
 *   --schema           (v124) يكتب لقطة المخطط المحفوظة في النسخة (الجداول والدوال والمشغّلات والصلاحيات)
 *                      بدل البيانات — لقاعدة فارغة: نفّذه أولًا ثم ملف البيانات:
 *                        node scripts/restore-backup.mjs backup.json --schema > schema.sql
 *                        psql "<رابط>" -f schema.sql   ثم   psql "<رابط>" -v ON_ERROR_STOP=1 -f restore.sql
 *                      (القيود المشيرة لجداول Supabase مثل auth.users تُترك بإشعار إن لم تكن موجودة)
 *   --with-auth        يضيف حسابات الدخول إلى auth.users (قاعدة تجريبية فقط؛ في Supabase
 *                      تُستعاد الحسابات من لوحة Authentication أو تُدعى من جديد)
 *
 * كيف يعمل: كل الاسترجاع في معاملة واحدة (كلّه أو لا شيء)، والمشغّلات والقيود الخارجية
 * معطّلة أثناءه (session_replication_role = replica) فلا يهم ترتيب الجداول ولا تعمل
 * المشغّلات (عدّادات السندات، السجلات) على بيانات قديمة. بعد الالتزام: فحص يطابق عدد
 * صفوف كل جدول مع النسخة، وفحص كل مفتاح خارجي (لا صف يشير لصف غير موجود) — أي اختلاف = خطأ صريح.
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) { console.error("الاستخدام: node scripts/restore-backup.mjs backup.json [--tables=a,b] [--skip-existing] [--with-auth] > restore.sql"); process.exit(2); }
const opt = (n) => args.find((a) => a === `--${n}` || a.startsWith(`--${n}=`));
const only = opt("tables") ? opt("tables").split("=")[1].split(",").map((s) => s.trim()).filter(Boolean) : null;
const office = opt("office") ? String(opt("office").split("=")[1] || "").trim().toLowerCase() : null;
if (office !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(office)) { console.error("--office يحتاج معرّف المكتب (uuid)"); process.exit(2); }
const skip = !!opt("skip-existing") || office !== null;   // مكتب واحد = إضافة فقط دائمًا
const withAuth = !!opt("with-auth");

const m = JSON.parse(readFileSync(file, "utf8"));
if (opt("schema")) {
  if (typeof m.schema_sql !== "string" || !m.schema_sql) {
    console.error(`لا لقطة مخطط في هذه النسخة${m.schema_error ? ` (${m.schema_error})` : " — نسخة قبل v124 أو نسخة عميل"}`); process.exit(1);
  }
  process.stdout.write(m.schema_sql);
  process.exit(0);
}
/* (تدقيق 10 ديسمبر #4) ثلاث صيغ: النسخة اليومية، و«تصدير بياناتي» (بلا counts/complete)،
   و«النسخة الشهرية» على تليجرام (watheq-office-copy) — كلها {tables} */
if (!["watheq-backup", "watheq-office-copy"].includes(m?.format) || !m.tables || typeof m.tables !== "object") {
  console.error("ليست نسخة جداول وثيق (format=watheq-backup أو watheq-office-copy)"); process.exit(1);
}
m.counts = m.counts || {};
if (m.complete === false || (Array.isArray(m.failed) && m.failed.length)) console.error(`⚠️ النسخة ناقصة: ${(m.failed || []).join(" | ")}`);
/* نسخ العميل تحذف رموز الروابط (token) وهو إلزامي — تلك الصفوف لا تُدخل، والروابط تُنشأ من جديد */
for (const t of ["owner_links", "tenant_portal_links", "hoa_member_links", "listing_links"]) {
  const rows = m.tables[t];
  if (!Array.isArray(rows) || !rows.length) continue;
  const kept = rows.filter((r) => r && r.token);
  if (kept.length < rows.length) {
    console.error(`⚠️ ${t}: ${rows.length - kept.length} رابط بلا رمز (نسخة عميل) — لا يُسترجع؛ أنشئ الروابط من جديد`);
    m.tables[t] = kept; if (t in m.counts) m.counts[t] = kept.length;
  }
}

const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`اسم جدول غير متوقع: ${s}`);
  return s;
};
const tag = "wq" + Math.random().toString(36).slice(2, 10);
const lit = (rows) => {
  const j = JSON.stringify(rows);
  if (j.includes(`$${tag}$`)) throw new Error("تعارض نادر في محدد النص — أعد التشغيل");
  return `$${tag}$${j}$${tag}$`;
};

const names = Object.keys(m.tables).filter((t) => t !== "auth.users" && (!only || only.includes(t))).sort();
if (office) m.tables = officeSlice(m.tables, office);

/**
 * صفوف مكتب واحد من النسخة. مكتب = المالك (profiles.id). الصف له إن:
 *   user_id = المكتب (أغلب الجداول) · أو office_id = المكتب · أو profiles.id / team_members.owner_id
 *   أو يشير لعقار / عقد / مستأجر سابق / جمعية / وحدة جمعية من المكتب (جداول بلا user_id)
 * جدول لا يُعرف انتماء صفوفه يُترك كاملًا (لا تخمين) ويُذكر في التنبيه.
 */
export function officeSlice(tables, oid) {
  const ids = (t, pred) => new Set((tables[t] || []).filter(pred).map((r) => String(r.id)));
  const mine = (r) => String(r.user_id ?? "").toLowerCase() === oid || String(r.office_id ?? "").toLowerCase() === oid;
  const P = ids("properties", mine), A = ids("associations", mine);
  const T = ids("tenants", (r) => P.has(String(r.property_id)));
  const PT = ids("past_tenancies", (r) => mine(r) || P.has(String(r.property_id)));
  const AU = ids("association_units", (r) => A.has(String(r.association_id)));
  const out = {}, unknown = [];
  for (const [t, rows] of Object.entries(tables)) {
    if (t === "auth.users") { out[t] = (rows || []).filter((r) => String(r.id).toLowerCase() === oid); continue; }
    if (!Array.isArray(rows) || !rows.length) { out[t] = rows || []; continue; }
    const k = Object.keys(rows[0]);
    let f = null;
    if (t === "profiles") f = (r) => String(r.id).toLowerCase() === oid;
    else if (t === "team_members") f = (r) => String(r.owner_id).toLowerCase() === oid;
    else if (k.includes("user_id") || k.includes("office_id")) f = mine;
    else if (k.includes("property_id")) f = (r) => P.has(String(r.property_id));
    else if (k.includes("tenant_id")) f = (r) => T.has(String(r.tenant_id));
    else if (k.includes("past_tenancy_id")) f = (r) => PT.has(String(r.past_tenancy_id));
    else if (k.includes("association_id")) f = (r) => A.has(String(r.association_id));
    else if (k.includes("unit_id")) f = (r) => AU.has(String(r.unit_id));
    if (!f) { unknown.push(t); out[t] = []; continue; }
    out[t] = rows.filter(f);
  }
  if (unknown.length) console.error(`⚠️ جداول لا يُعرف انتماء صفوفها لمكتب — تُركت: ${unknown.join("، ")}`);
  return out;
}
if (only) for (const t of only) if (!(t in m.tables)) { console.error(`الجدول ${t} غير موجود في النسخة`); process.exit(1); }
const out = [];
out.push(`-- وثيق: استرجاع نسخة ${m.day} (${names.length} جدول)`);
out.push("\\set ON_ERROR_STOP 1");
out.push("begin;");
out.push("set local session_replication_role = replica;");
if (withAuth && Array.isArray(m.tables["auth.users"])) {
  out.push(`insert into auth.users (id, email, phone, created_at, last_sign_in_at, email_confirmed_at, user_metadata, app_metadata)
select id, email, phone, created_at, last_sign_in_at, email_confirmed_at, user_metadata, app_metadata
from json_populate_recordset(null::auth.users, ${lit(m.tables["auth.users"])})${skip ? " on conflict do nothing" : ""};`);
}
const CHUNK = 5000;
for (const t of names) {
  const rows = m.tables[t] || [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    /* (تدقيق 10 ديسمبر #1) overriding system value: أعمدة identity always (audit_log, site_events)
       ترفض المعرّف بدونه فتُلغى المعاملة كلها. آمن على الجداول بلا identity */
    out.push(`insert into public.${ident(t)} overriding system value select * from json_populate_recordset(null::public.${ident(t)}, ${lit(rows.slice(i, i + CHUNK))})${skip ? " on conflict do nothing" : ""};`);
  }
}
/* العدّادات: كل جدول معرّفه تسلسلي (identity أو bigserial) يُضبط على أكبر معرّف مسترجَع —
   وإلا تتصادم أول الإدخالات بعد الاسترجاع (hoa_audit_pkey…) */
if (names.length) out.push(`do $seq$
declare t text; s text; mx bigint;
begin
  foreach t in array array[${names.map((t) => `'${ident(t)}'`).join(",")}]::text[] loop
    /* (20 ديسمبر 2026) جدول بلا عمود id (مفتاح مركّب: team_members, expense_template_skips) كان يُسقط
       pg_get_serial_sequence بخطأ فيتراجع الاسترجاع كله — يُتخطّى */
    s := null;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id') then
      s := pg_get_serial_sequence(format('public.%I', t), 'id');
    end if;
    if s is not null then
      execute format('select max(id) from public.%I', t) into mx;
      if mx is not null then perform setval(s, greatest(mx, (select last_value from pg_sequences where schemaname || '.' || sequencename = s))); end if;
    end if;
  end loop;
end $seq$;`);
/* (محاكاة 15 سنة — 24 ديسمبر 2026) عدّادات الأرقام المتسلسلة: النسخة لا تحمل ملف المكتب (profiles)
   ولا جداول العدّادات، فكان المكتب المسترجَع يبدأ من RC-00001 ويصطدم بأول سند موجود — فتفشل كل دفعة بعدها.
   نرفع كل عدّاد إلى أكبر رقم مسترجَع (ولا يُنقَص عدّاد أكبر). جدول/عمود غير موجود يُتخطّى. */
out.push(`do $ctr$
declare r record;
begin
  -- profiles: عمود العدّاد ← (جدول، عمود الرقم، البادئة)
  for r in select * from (values
      ('receipt_counter', 'payments', 'receipt_no', 'RC-'),
      ('invoice_counter', 'invoices', 'invoice_no', 'INV-'),
      ('office_receipt_counter', 'office_ledger', 'receipt_no', 'OR-'),
      ('office_voucher_counter', 'office_ledger', 'voucher_no', 'OV-'),
      ('owner_transfer_counter', 'owner_transfers', 'voucher_no', 'OT-'),
      ('custody_counter', 'custody_entries', 'voucher_no', 'CU-')) v(ctr, tbl, col, pfx) loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = r.ctr)
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tbl and column_name = r.col) then
      execute format($q$update public.profiles p set %1$I = greatest(coalesce(p.%1$I, 0), x.mx)
        from (select user_id, max((regexp_match(%3$I, '(\\d+)$'))[1]::bigint) mx from public.%2$I
               where %3$I like %4$L and user_id is not null group by user_id) x
       where x.user_id = p.id and x.mx is not null$q$, r.ctr, r.tbl, r.col, r.pfx || '%');
    end if;
  end loop;
  -- سندات قبض الجمعيات: عدّاد لكل جمعية
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'associations' and column_name = 'receipt_counter') then
    update public.associations a set receipt_counter = greatest(coalesce(a.receipt_counter, 0), x.mx)
      from (select association_id, max((regexp_match(receipt_no, '(\\d+)$'))[1]::bigint) mx from public.payments
             where association_id is not null and receipt_no is not null group by association_id) x
     where x.association_id = a.id and x.mx is not null;
  end if;
  -- سندات الصرف وسندات الأمانات: جداول عدّادات مستقلة
  if to_regclass('public.expense_voucher_counters') is not null then
    insert into public.expense_voucher_counters (user_id, last_no)
    select user_id, max((regexp_match(voucher_no, '(\\d+)$'))[1]::bigint) from public.expenses
     where voucher_no like 'PV-%' group by user_id
    on conflict (user_id) do update set last_no = greatest(public.expense_voucher_counters.last_no, excluded.last_no);
  end if;
  if to_regclass('public.trust_doc_counters') is not null then
    insert into public.trust_doc_counters (user_id, pfx, n)
    select user_id, (regexp_match(doc_no, '^([A-Z]+-)'))[1], max((regexp_match(doc_no, '(\\d+)$'))[1]::bigint) from public.trust_ledger
     where doc_no ~ '^[A-Z]+-\\d+$' group by 1, 2
    on conflict (user_id, pfx) do update set n = greatest(public.trust_doc_counters.n, excluded.n);
  end if;
end $ctr$;`);
out.push("commit;");

/* التحقق بعد الالتزام */
if (office) {
  /* مكتب واحد: كل صف من صفوفه في النسخة موجود الآن بمعرّفه (لا عدّ كلي — بقية المكاتب لا تُمسّ) */
  const withId = names.filter((t) => (m.tables[t] || []).length && "id" in m.tables[t][0]);
  out.push(`do $chk$
declare n bigint; bad text := '';
begin
${withId.map((t) => `  select count(*) into n from public.${ident(t)} where id::text = any (select jsonb_array_elements_text(${lit(m.tables[t].map((r) => String(r.id)))}::jsonb));
  if n <> ${m.tables[t].length} then bad := bad || '${t}: ' || n || ' من ${m.tables[t].length}; '; end if;`).join("\n")}
  if bad <> '' then raise exception 'صفوف المكتب لم تكتمل: %', bad; end if;
  raise notice 'كل صفوف المكتب في النسخة موجودة';
end $chk$;`);
}
const expect = names.map((t) => `('${ident(t)}', ${Number(m.counts[t] ?? (m.tables[t] || []).length)})`).join(",\n  ");
if (!office) out.push(`do $chk$
declare r record; n bigint; bad text := '';
begin
  for r in select * from (values
  ${expect || "(null::text, 0)"}) v(t, expected) where t is not null loop
    execute format('select count(*) from public.%I', r.t) into n;
    if ${skip ? "n < r.expected" : "n <> r.expected"} then bad := bad || format('%s: %s صف بدل %s; ', r.t, n, r.expected); end if;
  end loop;
  if bad <> '' then raise exception 'عدد الصفوف لا يطابق النسخة: %', bad; end if;
  raise notice 'عدد الصفوف مطابق في كل الجداول';
end $chk$;`);
out.push(`do $fk$
declare c record; n bigint; bad text := '';
begin
  for c in
    select con.conname, con.conrelid::regclass as child, con.confrelid::regclass as parent,
      (select string_agg(format('ch.%I', a.attname), ',' order by k.i) from unnest(con.conkey) with ordinality k(n,i) join pg_attribute a on a.attrelid=con.conrelid and a.attnum=k.n) as ccols,
      (select string_agg(format('ch.%I is not null', a.attname), ' and ' order by k.i) from unnest(con.conkey) with ordinality k(n,i) join pg_attribute a on a.attrelid=con.conrelid and a.attnum=k.n) as nn,
      (select string_agg(format('p.%I', a.attname), ',' order by k.i) from unnest(con.confkey) with ordinality k(n,i) join pg_attribute a on a.attrelid=con.confrelid and a.attnum=k.n) as pcols
    from pg_constraint con where con.contype='f' and con.connamespace='public'::regnamespace
  loop
    execute format('select count(*) from %s ch where %s and not exists (select 1 from %s p where (%s) = (%s))', c.child, c.nn, c.parent, c.pcols, c.ccols) into n;
    if n > 0 then bad := bad || format('%s (%s صف); ', c.conname, n); end if;
  end loop;
  if bad <> '' then raise warning 'صفوف تشير لصفوف غير موجودة: %', bad; else raise notice 'كل المفاتيح الخارجية سليمة'; end if;
end $fk$;`);
process.stdout.write(out.join("\n") + "\n");
console.error(`جاهز: ${names.length} جدول · ${names.reduce((s, t) => s + (m.tables[t] || []).length, 0)} صف${withAuth ? ` · ${(m.tables["auth.users"] || []).length} حساب دخول` : ""}`);
