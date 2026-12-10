/* تاريخ نسبة الأتعاب (v123، 10 ديسمبر 2026) — «كل فترة على نسبتها»
   تشغيل: (bundles من test-all) node tests/fee-history.js */
const E = require("/tmp/b/expenses.js");
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const p = { id: "p1", name: "عمارة", mgmt_fee_mode: "pct", mgmt_fee_pct: 10, tenants: [] };
const hist = [
  { property_id: "p1", effective_from: "2000-01-01", mgmt_fee_mode: "pct", mgmt_fee_pct: "5.00", fee_vat_inclusive: false },
  { property_id: "p1", effective_from: "2026-12-10", mgmt_fee_mode: "pct", mgmt_fee_pct: "10.00", fee_vat_inclusive: false },
  { property_id: "p2", effective_from: "2026-01-01", mgmt_fee_mode: "fixed", mgmt_fee_amount: 900 },
];
t("october keeps 5%", E.feeAt(p, hist, "2026-10-31").mgmt_fee_pct === 5);
t("november end keeps 5%", E.feeAt(p, hist, "2026-11-30").mgmt_fee_pct === 5);
t("december (current) 10%", E.feeAt(p, hist, "2026-12-31").mgmt_fee_pct === 10);
t("change day itself 10%", E.feeAt(p, hist, "2026-12-10").mgmt_fee_pct === 10);
t("no history = current", E.feeAt(p, [], "2026-01-31") === p && E.feeAt(p, null, "2026-01-31").mgmt_fee_pct === 10);
t("other property rows ignored", E.feeAt({ ...p, id: "p3" }, hist, "2026-10-31").mgmt_fee_pct === 10);
const f2 = E.feeAt({ id: "p2", mgmt_fee_mode: "pct", mgmt_fee_pct: 3 }, hist, "2026-06-30");
t("fixed mode restored", f2.mgmt_fee_mode === "fixed" && f2.mgmt_fee_amount === 900 && f2.mgmt_fee_pct === null);
// مثال يدوي: أكتوبر محصَّل 20,000 → أتعاب 5% = 1,000 (لا 2,000 بالنسبة الجديدة)
const sec = (pp) => [{ property: pp, payments: [{ id: "x", paid_on: "2026-10-05", amount: 20000, tenant_id: "t", received_by: "office" }], expenses: [], fee_pct: pp.mgmt_fee_pct }];
const oct = D.ownerSectionsDelta(sec(E.feeAt(p, hist, "2026-10-31")), { from: "2026-10-01", to: "2026-10-31" }, {});
t("october net 19,000", Math.abs(oct.value - 19000) < 0.005);
const now = D.ownerSectionsDelta(sec(E.feeAt(p, hist, "2026-12-31")), { from: "2026-12-01", to: "2026-12-31" }, {});
t("december net 18,000", Math.abs(now.value - 18000) < 0.005);
console.log(`fee-history: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
if (bad) process.exit(1);
