/* (v107 — 3 ديسمبر 2026، طلب مكتب الأولى) «من استلم المبلغ؟»: دفعات استلمها المالك مباشرة
   أمثلة محسوبة يدويًّا. يحتاج /tmp/b/documents.js و/tmp/b/collection.js (scripts/test-all.sh يبنيهما) */
const D = require("/tmp/b/documents.js");
const C = require("/tmp/b/collection.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

/* ── الدوال النقية ── */
t("direct: sums owner only, reversal nets", D.directToOwnerOf([
  { amount: 3000, received_by: "owner" }, { amount: 2000, received_by: "office" },
  { amount: 1000, received_by: "owner" }, { amount: -1000, received_by: "owner" }, { amount: 500 },
]) === 3000);
/* صافي 7,000 + مصروفات دفعها المالك 1,000 − استلمها مباشرة 3,000 = 5,000 للمالك */
let x = D.ownerTransferOf(7000, 1000, 3000);
t("transfer positive 5000", x.value === 5000 && x.abs === 5000 && x.label === "المستحق تحويله للمالك" && x.show);
/* صافي 1,000 (أتعاب 10% على 10,000 محصَّلة كلها للمالك مباشرة = 1,000 → صافي 9,000) — انظر المثال الكامل أدناه؛ هنا رقمي: 9,000 − 10,000 = −1,000 للمكتب */
x = D.ownerTransferOf(9000, 0, 10000);
t("transfer negative → owed to office 1000", x.value === -1000 && x.abs === 1000 && x.label === "المستحق للمكتب من المالك" && x.show);
t("nothing special → hidden", !D.ownerTransferOf(5000, 0, 0).show);
/* (تدقيق الجزء 2 #9) صافٍ سالب بلا مباشر ولا مصروفات مالك: يظهر «المستحق للمكتب من المالك 5,000» */
x = D.ownerTransferOf(-5000, 0, 0);
t("negative net shown as owed to office", x.show && x.label === "المستحق للمكتب من المالك" && x.abs === 5000);

/* ── تقرير المالك: عقار بوحدتين، أتعاب 10% ──
   المستأجر أ: 4,000 حوّلها للمالك مباشرة · المستأجر ب: 6,000 دخلت المكتب · مصروف 500 دفعه المكتب
   المحصَّل 10,000 → أتعاب 1,000 → صافي 10,000 − 500 − 1,000 = 8,500
   المستحق تحويله = 8,500 − 4,000 = 4,500 */
const tenA = { id: "a", name: "أحمد", unit: "1", rent_amount: 4000, payment_frequency: "monthly", contract_start: "2026-01-01", contract_periods: 12, paid_periods: 1, partial_amount: 0 };
const tenB = { id: "b", name: "بدر", unit: "2", rent_amount: 6000, payment_frequency: "monthly", contract_start: "2026-01-01", contract_periods: 12, paid_periods: 1, partial_amount: 0 };
const prop = { id: "p1", name: "عمارة النور", property_type: "residential", mgmt_fee_pct: 10, collected: 10000, grace_days: 0, tenants: [tenA, tenB], property_notes: [] };
const period = { label: "يناير 2026", from: "2026-01-01", to: "2026-01-31" };
const pays = [
  { id: "x1", tenant_id: "a", property_id: "p1", paid_on: "2026-01-05", amount: 4000, method: "transfer", periods_covered: 1, received_by: "owner", tenant_name: "أحمد", unit: "1" },
  { id: "x2", tenant_id: "b", property_id: "p1", paid_on: "2026-01-06", amount: 6000, method: "transfer", periods_covered: 1, received_by: "office", tenant_name: "بدر", unit: "2" },
];
const exps = [{ id: "e1", property_id: "p1", amount: 500, spent_on: "2026-01-10", category: "maintenance", paid_by: "office", billable: true }];
const h = D.ownerReportHTML(prop, period, pays, { billing_name: "مكتب الأولى" }, { expenses: exps, fee_pct: 10 }, "full");
t("report: collected 10,000", /المحصَّل خلال الفترة<\/span><span><b[^>]*>10,000/.test(h));
t("report: direct line 4,000 in summary", /منها استلمها المالك مباشرة<\/span><span>4,000 ريال/.test(h));
t("report: net 8,500", /صافي المالك عن يناير 2026<\/b><\/td><td[^>]*><b[^>]*>8,500 ريال/.test(h));
t("report: minus direct row", /\(−\) دفعات استلمها المالك مباشرة من المستأجرين[\s\S]*?4,000<\/td>/.test(h));
t("report: transfer 4,500", /المستحق تحويله للمالك<\/b><\/td><td[^>]*><b[^>]*>4,500 ريال/.test(h));
t("report: payment row marked", /استلمها المالك مباشرة<\/span>/.test(h));

/* نفس العقار، لكن كل المحصَّل وصل المالك مباشرة (10,000) ومصروف المكتب 500:
   صافي 8,500 − 10,000 = −1,500 → «المستحق للمكتب من المالك 1,500» (أتعاب 1,000 + مصروف 500 دفعه المكتب) */
const pays2 = pays.map((p) => ({ ...p, received_by: "owner" }));
const h2 = D.ownerReportHTML(prop, period, pays2, {}, { expenses: exps, fee_pct: 10 }, "full");
t("report: all direct → owed to office 1,500", /المستحق للمكتب من المالك<\/b>[\s\S]*?1,500 ريال/.test(h2));
t("report: no owner-transfer label when negative", !/المستحق تحويله للمالك/.test(h2));

/* لا دفعات مباشرة ولا مصروفات مالك: لا سطر محوَّل (كما كان) */
const h3 = D.ownerReportHTML(prop, period, pays.map((p) => ({ ...p, received_by: "office" })), {}, { expenses: exps, fee_pct: 10 }, "full");
t("report: unchanged when none direct", !/استلمها المالك/.test(h3) && !/المستحق تحويله/.test(h3));

/* ── كشف التحصيل: الصفوف والمجموع ── */
const col = C.buildCollection({ periodPayments: pays, allTenantPayments: pays, expenses: exps, tenants: [tenA, tenB], properties: [prop], from: "2026-01-01", to: "2026-01-31" });
t("collection rows carry received_by", col.rows.find((r) => r.unit === "1").received_by === "owner" && col.rows.find((r) => r.unit === "2").received_by === "office");
t("collection fin.direct 4000, net 8500", col.fin.direct === 4000 && col.fin.net === 8500);
const ch = D.collectionStatementHTML(col.rows, col.expRows, period, {}, { fin: col.fin });
t("collection: direct total + office actual 6,000", /منها استلمها المالك مباشرة[\s\S]*?4,000[\s\S]*?ما دخل المكتب فعلًا<\/b><\/td><td><b>6,000/.test(ch));
t("collection: transfer 4,500 with hint", /المستحق تحويله للمالك[\s\S]*?− 4,000 استلمها مباشرة[\s\S]*?4,500 ريال/.test(ch));

/* ── الكشف المجمّع للمالك ── */
const cons = D.ownerConsolidatedStatementHTML("المالك", [{ property: prop, payments: pays, expenses: exps, fee_pct: 10 }], period, {}, "full");
t("consolidated: transfer 4,500 note", /المستحق تحويله للمالك: 4,500 ريال/.test(cons) && /4,000 ريال استلمها المالك مباشرة/.test(cons));

/* ── سند القبض ── */
const rp = { id: "11111111-1111-4111-8111-111111111111", receipt_no: "RC-00050", paid_on: "2026-01-05", amount: 4000, method: "transfer", periods_covered: 1, applies_to: "rent", payer_name: "أحمد", unit_label: "1" };
const rt = { name: "أحمد", unit: "1", unit_type: "apartment" };
const r1 = D.receiptHTML({ ...rp, received_by: "owner" }, rt, { name: "عمارة النور", property_type: "residential" }, { billing_name: "مكتب الأولى" });
t("receipt owner: المسدِّد + المالك مباشرة", /المسدِّد<\/span>/.test(r1) && /المالك مباشرة/.test(r1) && /أثبته مكتب الأولى/.test(r1) && !/استلمنا من/.test(r1));
const r0 = D.receiptHTML({ ...rp, received_by: "office" }, rt, { name: "عمارة النور", property_type: "residential" }, { billing_name: "مكتب الأولى" });
t("receipt office: unchanged wording", /استلمنا من<\/span>/.test(r0) && !/المالك مباشرة/.test(r0));

/* (تدقيق الجزء 2 #1) الكشف المجمّع عبر المُخطِّط المشترك للنافذة والرابط: received_by يبقى
   30,000 محصَّل (20,000 للمكتب + 10,000 للمالك مباشرة)، أتعاب 5%، مصروف 2,000 دفعه المكتب ⇒ المستحق تحويله 16,500 */
{
  const tA = { id: "ta", name: "أ", unit: "1", rent_amount: 20000, payment_frequency: "monthly", contract_start: "2026-01-01", contract_periods: 12, paid_periods: 1, partial_amount: 0 };
  const tB = { id: "tb", name: "ب", unit: "2", rent_amount: 10000, payment_frequency: "monthly", contract_start: "2026-01-01", contract_periods: 12, paid_periods: 1, partial_amount: 0 };
  const P1 = { id: "pp", name: "عمارة الريحان", owner_name: "سعد", property_type: "residential", mgmt_fee_pct: 5, collected: 30000, grace_days: 0, tenants: [tA, tB], property_notes: [] };
  const byId = { ta: tA, tb: tB };
  const raw = [
    { id: "r1", property_id: "pp", tenant_id: "ta", paid_on: "2026-01-05", amount: 20000, method: "transfer", periods_covered: 1, received_by: "office" },
    { id: "r2", property_id: "pp", tenant_id: "tb", paid_on: "2026-01-06", amount: 10000, method: "transfer", periods_covered: 1, received_by: "owner" },
  ];
  const pays2 = raw.map((x) => D.toOwnerReportPayment(x, byId));
  t("mapper keeps received_by", pays2[1].received_by === "owner" && pays2[0].tenant_name === "أ");
  t("mapper defaults office", D.toOwnerReportPayment({ id: "z", amount: 1 }, {}).received_by === "office");
  const sec = [{ property: P1, payments: pays2, expenses: [{ id: "e9", property_id: "pp", amount: 2000, spent_on: "2026-01-10", category: "maintenance", paid_by: "office", billable: true }], fee_pct: 5 }];
  const hc = D.ownerConsolidatedStatementHTML("سعد", sec, { label: "يناير 2026", from: "2026-01-01", to: "2026-01-31" }, { billing_name: "مكتب" }, "full");
  t("consolidated via mapper: transfer 16,500", /المستحق تحويله للمالك[\s\S]{0,200}?16,500/.test(hc));
}
console.log(`received-by: ${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
