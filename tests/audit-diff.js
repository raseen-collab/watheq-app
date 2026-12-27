/* «تعديلات البيانات» (23 ديسمبر 2026): صف audit_log ← سطر مقروء
   تشغيل: npx esbuild lib/audit-diff.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/auditDiff.js
          node tests/audit-diff.js */
const { auditLine, auditLines } = require("/tmp/b/auditDiff.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const U = (o, n, extra = {}) => ({ id: 1, table_name: "tenants", row_id: "T1", op: "UPDATE", actor: "A", at: "2026-12-16T14:43:00Z", old_row: o, new_row: n, ...extra });
const cur = { name: "وصال", unit: "1", property_id: "P1" };

/* حالة التميز: تغيير الوحدة وحدها — الاسم من السطر الحالي */
let l = auditLine(U({ unit: "6" }, { unit: "1" }), cur);
t("وحدة: سطر", l && l.changes.length === 1 && l.changes[0].label === "رقم الوحدة" && l.changes[0].from === "6" && l.changes[0].to === "1");
t("وحدة: الاسم من الحالي", l.who === "وصال" && l.unit === "6");
/* الاسم تغيّر: يُعرض تحت الاسم القديم */
l = auditLine(U({ name: "وصال" }, { name: "لقمان" }), { name: "لقمان", unit: "6" });
t("اسم: تحت القديم", l.who === "وصال" && l.changes[0].from === "وصال" && l.changes[0].to === "لقمان");
/* العدّاد وحده: لا سطر (له «الحركات المالية») */
t("عدّاد وحده يُهمل", auditLine(U({ paid_periods: 3 }, { paid_periods: 0 }), cur) === null);
t("جزئي وحده يُهمل", auditLine(U({ partial_amount: 0 }, { partial_amount: 500 }), cur) === null);
/* عدّاد + إيجار: الإيجار فقط */
l = auditLine(U({ paid_periods: 3, rent_amount: 900 }, { paid_periods: 0, rent_amount: 1000 }), cur);
t("إيجار مع عدّاد", l.changes.length === 1 && l.changes[0].label === "الإيجار" && l.changes[0].from === "900" && l.changes[0].to === "1,000");
/* لا تغيير فعلي (900 = 900.00) */
t("رقم نفسه بصيغة مختلفة", auditLine(U({ rent_amount: "900" }, { rent_amount: 900.0 }), cur) === null);
t("فارغ = null", auditLine(U({ phone: "" }, { phone: null }), cur) === null);
/* دورة السداد والحالة بالعربي */
l = auditLine(U({ payment_frequency: "monthly", status: "active" }, { payment_frequency: "quarterly", status: "vacated" }), cur);
t("دورة بالعربي", l.changes.some((c) => c.from === "شهري" && c.to === "كل 3 أشهر"));
t("حالة بالعربي", l.changes.some((c) => c.from === "مؤجّرة" && c.to === "شاغرة"));
/* إضافة وحذف */
l = auditLine({ id: 2, table_name: "tenants", row_id: "T2", op: "INSERT", actor: "A", at: "x", old_row: null, new_row: { name: "سعد", unit: "3", property_id: "P1" } });
t("إضافة", l.kind === "add" && l.who === "سعد" && l.unit === "3");
l = auditLine({ id: 3, table_name: "tenants", row_id: "T3", op: "DELETE", actor: "A", at: "x", old_row: { name: "خالد", unit: "9", property_id: "P1" }, new_row: null });
t("حذف", l.kind === "delete" && l.who === "خالد" && l.unit === "9");
/* العقار */
l = auditLine({ id: 4, table_name: "properties", row_id: "P1", op: "UPDATE", actor: "A", at: "x", old_row: { mgmt_fee_pct: 5 }, new_row: { mgmt_fee_pct: 7.5 } }, { name: "عمارة الملحم" });
t("عقار: الأتعاب", l.table === "properties" && l.who === "عمارة الملحم" && l.changes[0].label === "نسبة الأتعاب" && l.changes[0].to === "7.5");
/* جداول أخرى تُهمل */
t("جدول آخر", auditLine({ id: 5, table_name: "payments", op: "INSERT", actor: "A", at: "x", old_row: null, new_row: { amount: 1 } }) === null);
/* auditLines مع دالة الحالي */
const L = auditLines([U({ unit: "6" }, { unit: "1" }), U({ paid_periods: 1 }, { paid_periods: 2 })], (id) => (id === "T1" ? cur : null));
t("auditLines يُسقط العدّاد", L.length === 1 && L[0].who === "وصال");
/* الشكل الحقيقي: old كامل، new بالمتغيّر وحده — الغائب من new لم يتغيّر */
l = auditLine(U({ name: "وصال", unit: "6", phone: "05", rent_amount: 955, status: "vacated" }, { unit: "1" }), null);
t("old كامل/new جزئي: سطر واحد", l && l.changes.length === 1 && l.changes[0].label === "رقم الوحدة" && l.who === "وصال" && l.unit === "6");
t("old كامل/new عدّاد فقط: لا سطر", auditLine(U({ name: "وصال", paid_periods: 0 }, { paid_periods: 4 }), null) === null);
/* ضمّ أسطر الصف نفسه بالتوقيت نفسه (إعادة التأجير تكتب حقلًا حقلًا) */
{ const at = "2026-12-01T10:00:00Z"; const base = { table_name: "tenants", row_id: "T9", op: "UPDATE", actor: "A", at };
  const L2 = auditLines([
    { ...base, id: 3, old_row: { name: "سعد", unit: "5", phone: "050" }, new_row: { phone: "055" } },
    { ...base, id: 2, old_row: { name: "سعد", unit: "5", rent_amount: 900 }, new_row: { rent_amount: 1000 } },
    { ...base, id: 1, old_row: { name: "سعد", unit: "5" }, new_row: { name: "خالد" } },
    { ...base, id: 0, at: "2026-11-01T10:00:00Z", old_row: { name: "سعد", unit: "5" }, new_row: { unit: "6" } },
  ]);
  t("ضمّ: سطران فقط", L2.length === 2);
  t("ضمّ: الأول فيه 3 تغييرات تحت الاسم القديم", L2[0].changes.length === 3 && L2[0].who === "سعد");
  t("ضمّ: توقيت مختلف منفصل", L2[1].changes[0].label === "رقم الوحدة"); }
console.log(`audit-diff: ${ok} ✓  ${bad} ✗`);
/* (27 ديسمبر 2026) «مين عدّل؟»: العدّاد بكلام مفهوم، وتعديل الدفعة، ودعم وثيق */
{
  const { counterLine } = require("/tmp/b/auditDiff.js");
  const A = (note, x = {}) => counterLine({ id: 1, created_at: "2026-12-26T18:46:18Z", created_by: "E", note, tenant_id: "T1", property_id: "P1", ...x }, cur);
  let c = A("تعديل يدوي للعدّاد: من 3 إلى 5");
  t("عدّاد: من 3 إلى 5", c && c.changes.length === 1 && c.changes[0].from === "3" && c.changes[0].to === "5" && c.actor === "E" && c.tenantId === "T1");
  c = A("تعديل يدوي للعدّاد: من 0 إلى 1 · الجزئي من 3500.00 إلى 0.00", { support_for: "عبد العزيز — واتساب" });
  t("عدّاد وجزئي وطالب الدعم", c.changes.length === 2 && c.changes[1].from === "3,500" && c.supportFor === "عبد العزيز — واتساب");
  t("التجديد لا يُعرض تعديلًا يدويًّا", A("تجديد العقد: بدأت مدة جديدة (كان المسدَّد 13)") === null);
  const pay = (op, n) => auditLine({ id: 9, table_name: "payments", row_id: "Y1", op, actor: "E", at: "x", support_for: null, old_row: { amount: 4000, paid_on: "2026-12-01", payer_name: "معين", receipt_no: "RC-00275", tenant_id: "T1", property_id: "P1" }, new_row: n });
  t("تعديل مبلغ دفعة", pay("UPDATE", { amount: 3750 }).changes[0].to === "3,750" && /RC-00275/.test(pay("UPDATE", { amount: 3750 }).who));
  t("أرشفة الدفعة لا تُعرض", pay("UPDATE", { past_tenancy_id: "z" }) === null && pay("INSERT", { amount: 1 }) === null);
  t("حذف دفعة", pay("DELETE", null).kind === "delete");
}

if (bad) process.exit(1);
