/* (9 ديسمبر 2026 — تدقيق الجزء 2) أتعاب الإدارة: تقريب الضريبة، الأتعاب الثابتة، المقاصّة بين الملاك
   يحتاج /tmp/b/{contracts,expenses,fee-invoice,documents,collection}.js (scripts/test-all.sh) */
const K = require("/tmp/b/contracts.js");
const E = require("/tmp/b/expenses.js");
const F = require("/tmp/b/fee-invoice.js");
const D = require("/tmp/b/documents.js");
const C = require("/tmp/b/collection.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

/* ── #4 ضريبة الأتعاب: معادلة واحدة بالهللات ──
   أتعاب 5% من 22,742 = 1,137.10 ← الضريبة 170.565 تُقرَّب 170.57 ← الإجمالي 1,307.67 في كل المستندات */
t("vatOnAmount 1,137.10 × 15% = 170.57", K.vatOnAmount(1137.1, 15) === 170.57);
t("vatOnAmount 2,500 × 15% = 375", K.vatOnAmount(2500, 15) === 375);
const net = E.ownerNet(22742, [], { pct: 5, fixed: null, times: 1 }, 0, 15);
t("التقرير: ضريبة 170.57 وإجمالي 1,307.67", net.feeVat === 170.57 && Math.abs(net.fee - 1307.67) < 0.001);
const fc = F.feeInvoiceCalc({ basis: 22742, pct: 5, officeVatValid: true, vatRate: 15, inclusive: false });
t("فاتورة الأتعاب (الحساب): 170.57 / 1,307.67", fc.vat === 170.57 && fc.total === 1307.67);
const sv = K.splitVat(1137.1, { enabled: true, rate: 15, inclusive: false });
t("splitVat غير شامل (التصدير): 170.57 / 1,307.67", sv.vat === 170.57 && sv.total === 1307.67);
/* مسح: التقرير والفاتورة والتصدير متطابقة في كل المبالغ 1.00 → 3,000 بخطوة 0.07 */
let diff = 0;
for (let a = 1; a <= 3000; a = Math.round((a + 0.07) * 100) / 100) {
  const r = E.ownerNet(a * 20, [], { pct: 5, fixed: null, times: 1 }, 0, 15);
  const f = F.feeInvoiceCalc({ basis: a * 20, pct: 5, officeVatValid: true, vatRate: 15, inclusive: false });
  const s = K.splitVat(f.amount, { enabled: true, rate: 15, inclusive: false });
  if (r.feeVat !== f.vat || f.vat !== s.vat || Math.abs(r.fee - f.total) > 0.001 || f.total !== s.total) diff++;
}
t(`مسح 42 ألف مبلغ: صفر فروق (وُجد ${diff})`, diff === 0);

/* ── #6 الأتعاب الثابتة الشهرية: أيام الاستحقاق لا الأشهر الملموسة ── */
const fx = { mgmt_fee_mode: "fixed", mgmt_fee_amount: 1000, mgmt_fee_period: "month" };
t("15 نوفمبر – 14 ديسمبر = استحقاق واحد (1 ديسمبر)", E.feeTimes(fx, "2026-11-15", "2026-12-14") === 1);
t("نوفمبر كاملًا = 1", E.feeTimes(fx, "2026-11-01", "2026-11-30") === 1);
t("أكتوبر–ديسمبر كاملة = 3", E.feeTimes(fx, "2026-10-01", "2026-12-31") === 3);
t("16–30 نوفمبر = 0 (لا يوم استحقاق)", E.feeTimes(fx, "2026-11-16", "2026-11-30") === 0);
t("يوم الاستحقاق 10: 1–9 ديسمبر = 0 · 1–10 = 1", E.feeTimes({ ...fx, mgmt_fee_on: "2026-01-10" }, "2026-12-01", "2026-12-09") === 0 && E.feeTimes({ ...fx, mgmt_fee_on: "2026-01-10" }, "2026-12-01", "2026-12-10") === 1);

/* ── #6 الأتعاب الثابتة تظهر في تقرير المالك بلا مصروفات ──
   30,000 محصَّل، أتعاب ثابتة 1,000 شهريًّا، لا مصروفات ⇒ صافي 29,000 ويظهر سطر الأتعاب */
const ten = { id: "a", name: "أ", unit: "1", rent_amount: 30000, payment_frequency: "monthly", contract_start: "2026-01-01", contract_periods: 12, paid_periods: 1, partial_amount: 0 };
const P = { id: "p", name: "عمارة", owner_name: "سعد", property_type: "residential", mgmt_fee_mode: "fixed", mgmt_fee_amount: 1000, mgmt_fee_period: "month", collected: 30000, grace_days: 0, tenants: [ten], property_notes: [] };
const pays = [{ id: "x", tenant_id: "a", property_id: "p", paid_on: "2026-01-05", amount: 30000, method: "transfer", periods_covered: 1 }];
const h = D.ownerReportHTML(P, { label: "يناير 2026", from: "2026-01-01", to: "2026-01-31" }, pays, { billing_name: "مكتب" }, { expenses: [], fee_pct: null }, "full");
t("تقرير المالك: سطر أتعاب ثابتة", /\(−\) أتعاب الإدارة \(1,000 ريال/.test(h));
t("تقرير المالك: صافي 29,000", /29,000 ريال/.test(h));

/* ── #7 كشف التحصيل بنطاق «الكل»: مالك له 16,500 ومالك عليه 3,500 لا يُقاصّان باسم «المالك» ── */
const tA = { id: "ta", property_id: "pA", unit: "1", rent_amount: 30000, contract_periods: 12, paid_periods: 1, partial_amount: 0, term_started_at: "-infinity" };
const tB = { id: "tb", property_id: "pB", unit: "1", rent_amount: 10000, contract_periods: 12, paid_periods: 1, partial_amount: 0, term_started_at: "-infinity" };
const pA = { id: "pA", name: "أ", owner_name: "سعد", property_type: "residential", mgmt_fee_pct: 5 };
const pB = { id: "pB", name: "ب", owner_name: "فهد", property_type: "residential", mgmt_fee_pct: 5 };
const pp = [
  { id: "1", tenant_id: "ta", property_id: "pA", amount: 20000, paid_on: "2026-01-05", applies_to: "rent", received_by: "office" },
  { id: "2", tenant_id: "ta", property_id: "pA", amount: 10000, paid_on: "2026-01-06", applies_to: "rent", received_by: "owner" },
  { id: "3", tenant_id: "tb", property_id: "pB", amount: 10000, paid_on: "2026-01-06", applies_to: "rent", received_by: "owner" },
];
const ex = [{ id: "e", property_id: "pA", amount: 2000, spent_on: "2026-01-10", category: "maintenance", paid_by: "office", billable: true },
            { id: "f", property_id: "pB", amount: 3000, spent_on: "2026-01-10", category: "maintenance", paid_by: "office", billable: true }];
const col = C.buildCollection({ periodPayments: pp, allTenantPayments: pp, expenses: ex, tenants: [tA, tB], properties: [pA, pB], from: "2026-01-01", to: "2026-01-31" });
const bo = Object.fromEntries((col.fin.byOwner || []).map((o) => [o.owner, o.value]));
/* سعد: 30,000 − 1,500 − 2,000 = 26,500 − 10,000 مباشرة = 16,500 · فهد: 10,000 − 500 − 3,000 = 6,500 − 10,000 = −3,500 */
t("byOwner: سعد 16,500 · فهد −3,500", bo["سعد"] === 16500 && bo["فهد"] === -3500);
const html = D.collectionStatementHTML(col.rows, col.expRows, { label: "يناير 2026", from: "2026-01-01", to: "2026-01-31" }, { billing_name: "مكتب" }, { fin: col.fin });
t("الكشف: سطر لكل مالك", /سعد: المستحق تحويله له[\s\S]{0,80}16,500/.test(html) && /فهد: المستحق للمكتب منه[\s\S]{0,80}3,500/.test(html));
t("الكشف: لا «المستحق تحويله للمالك» مقاصّة", !/المستحق تحويله للمالك/.test(html));

console.log(`owner-fees-audit: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
