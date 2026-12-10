/* أتعاب الإدارة على تعويض التلفيات «حسب ما يقرر المكتب» (v126، 10 ديسمبر 2026) — أمثلة يدوية
   تشغيل: (bundles من test-all) node tests/damage-fee.js */
const E = require("/tmp/b/expenses.js");
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const eq = (a, b) => Math.abs(a - b) < 0.005;
// إيجار 10,000 + تعويض تلفيات 500 · أتعاب 10%
// بلا أتعاب على التلفيات: الأتعاب 1,000 (لا 1,050)، والصافي 9,500
let f = E.ownerNet(10500, [], { pct: 10 }, 0, 0, 500);
t("exempt fee 1000", eq(f.fee, 1000) && eq(f.feeBasis, 10000) && eq(f.feeExempt, 500) && eq(f.net, 9500));
// تُحسب عليها الأتعاب: 1,050، والصافي 9,450
f = E.ownerNet(10500, [], { pct: 10 }, 0, 0, 0);
t("with fee 1050", eq(f.fee, 1050) && eq(f.net, 9450));
// المبلغ الثابت لا يتأثر
f = E.ownerNet(10500, [], { fixed: 800, times: 1 }, 0, 0, 500);
t("fixed unaffected", eq(f.fee, 800));
// المستبعد لا يتجاوز المحصَّل
f = E.ownerNet(300, [], { pct: 10 }, 0, 0, 500);
t("exempt capped", eq(f.feeBasis, 0) && eq(f.fee, 0));
// الوسم من الدفعات، والعكس يتبع أصله
const pays = [
  { id: "a", amount: 10000 }, { id: "d", amount: 500, fee_exempt: true },
  { id: "d2", amount: 300, fee_exempt: true }, { id: "r", amount: -300, reverses: "d2" },
];
t("exempt of payments 500", eq(E.feeExemptOf(pays), 500));
t("no flags 0", eq(E.feeExemptOf([{ id: "x", amount: 100 }]), 0) && eq(E.feeExemptOf(null), 0));
// كشف المالك: «المستحق تحويله» 9,500
const prop = { id: "p1", name: "عمارة", mgmt_fee_pct: 10, tenants: [] };
const sec = [{ property: prop, payments: [{ id: "a", paid_on: "2026-12-05", amount: 10000, tenant_id: "t", received_by: "office" },
  { id: "d", paid_on: "2026-12-10", amount: 500, tenant_id: "t", received_by: "office", applies_to: "carried", fee_exempt: true }], expenses: [], fee_pct: 10 }];
t("statement delta 9500", eq(D.ownerSectionsDelta(sec, { from: "2026-12-01", to: "2026-12-31" }, {}).value, 9500));
const RF = D.ownerReportFinance(prop, { from: "2026-12-01", to: "2026-12-31" }, sec[0].payments, {}, { fee_pct: 10 });
t("fee invoice basis 10000", eq(RF.basis, 10000) && eq(RF.fin.fee, 1000));
const html = D.ownerReportHTML(prop, { label: "ديسمبر", from: "2026-12-01", to: "2026-12-31" }, sec[0].payments, {}, { fee_pct: 10 });
t("report says excluded", html.includes("عدا تعويض التلفيات"));
console.log(`damage-fee: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
if (bad) process.exit(1);
