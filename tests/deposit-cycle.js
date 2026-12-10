/* دورة مبلغ الضمان (v122، 10 ديسمبر 2026) — أمثلة محسوبة يدويًّا
   تشغيل: (bundles من test-all) node tests/deposit-cycle.js */
const T = require("/tmp/b/trust.js");
const C = require("/tmp/b/contracts.js");
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const eq = (a, b) => Math.abs(a - b) < 0.005;
const P = (o) => C.depositPlan({ deposit: 0, deductions: 0, rentOwedGross: 0, rentOwedCounter: 0, carriedOwed: 0, vat: null, ...o });

// 1) ضمان 3,000 · متأخر 2,000 · تلفيات 500 → إيجار 2,000 + تلفيات 500 من الضمان، يُردّ 500
let p = P({ deposit: 3000, rentOwedGross: 2000, rentOwedCounter: 2000, deductions: 500 });
t("1 rent 2000", eq(p.rentGross, 2000) && eq(p.rent, 2000));
t("1 damages paid 500", eq(p.damagesPaid, 500) && eq(p.damagesLeft, 0));
t("1 refund 500 applied 2500", eq(p.refund, 500) && eq(p.applied, 2500));
// 2) مثال المحاكاة: ضمان 3,200 · متأخر 3,200 · تلفيات 500 → لا ردّ، يبقى 500 تلفيات دينًا
p = P({ deposit: 3200, rentOwedGross: 3200, rentOwedCounter: 3200, deductions: 500 });
t("2 all to rent", eq(p.rentGross, 3200) && eq(p.damagesPaid, 0) && eq(p.damagesLeft, 500) && eq(p.refund, 0));
// 3) «مضافة فوق الإيجار» 15%: المتأخر 2,000 قبل الضريبة = 2,300 شاملها؛ ضمان 1,150 يغطي 1,000 من العدّاد
const vatEx = { enabled: true, rate: 15, inclusive: false };
p = P({ deposit: 1150, rentOwedGross: 2300, rentOwedCounter: 2000, vat: vatEx });
t("3 partial exclusive → 1000 counter", eq(p.rentGross, 1150) && eq(p.rent, 1000) && eq(p.rentLeftGross, 1150));
// 4) تغطية كاملة: العدّاد بالضبط بلا قسمة (2,000 لا 1,999.99)
p = P({ deposit: 5000, rentOwedGross: 2300, rentOwedCounter: 2000, vat: vatEx });
t("4 full exclusive exact", eq(p.rent, 2000) && eq(p.rentGross, 2300) && eq(p.refund, 2700));
// 4ب) شاملة الضريبة: المبلغ نفسه
p = P({ deposit: 1000, rentOwedGross: 1150, rentOwedCounter: 1150, vat: { enabled: true, rate: 15, inclusive: true } });
t("4b inclusive same", eq(p.rent, 1000) && eq(p.rentGross, 1000));
// 5) متأخرات سابقة: ضمان 3,000 · متأخر 1,000 · سابقة 5,000 → 1,000 إيجار + 2,000 سابقة، يبقى 3,000
p = P({ deposit: 3000, rentOwedGross: 1000, rentOwedCounter: 1000, carriedOwed: 5000 });
t("5 carried 2000 left 3000", eq(p.carried, 2000) && eq(p.carriedLeft, 3000) && eq(p.refund, 0));
// 6) بلا ضمان وتلفيات 700 → كلها دين
p = P({ deposit: 0, deductions: 700 });
t("6 no deposit damages debt", eq(p.applied, 0) && eq(p.damagesLeft, 700) && eq(p.refund, 0));
// 7) يطابق المخالصة المطبوعة (settleDeposit): الردّ وما يبقى
for (const c of [[3000, 2000, 500], [3200, 3200, 500], [1000, 0, 0], [500, 300, 900]]) {
  const s = C.settleDeposit({ deposit_amount: c[0], deposit_deductions: c[2] }, c[1]);
  const q = P({ deposit: c[0], rentOwedGross: c[1], rentOwedCounter: c[1], deductions: c[2] });
  t(`7 matches settlement ${c}`, eq(s.refund, q.refund) && eq(s.dueFromTenant, q.rentLeftGross + q.damagesLeft));
}

// 8) أرصدة الأمانات: السابق باسمه، والخصم يُنقص المحتجز
const rows = [
  { id: "a", property_id: "x", tenant_id: null, past_tenancy_id: "p1", unit: "5", party: "أ", kind: "deposit_in", amount: 2000, entry_on: "2026-01-01" },
  { id: "b", property_id: "x", tenant_id: null, past_tenancy_id: "p1", unit: "5", party: "أ", kind: "deposit_applied", amount: 1500, entry_on: "2026-12-01" },
  { id: "c", property_id: "x", tenant_id: "t5", unit: "5", party: "ب", kind: "deposit_in", amount: 3000, entry_on: "2026-12-02" },
];
const b = T.depositBalances(rows);
const pa = b.find((x) => x.past_tenancy_id === "p1"), nb = b.find((x) => x.tenant_id === "t5");
t("8 two lines not merged", b.length === 2);
t("8 past held 500", pa && eq(pa.held, 500) && eq(pa.applied, 1500) && pa.party === "أ");
t("8 new held 3000", nb && eq(nb.held, 3000));
t("8 totals 3500", eq(T.trustTotals(rows).depositHeld, 3500));
// 9) فحص المسودة: الاسترداد لسابق مقبول، والخصم لا يُسجَّل يدويًّا
t("9 past refund ok", T.checkTrustDraft({ kind: "deposit_out", amount: 500, entry_on: "2026-12-01", past_tenancy_id: "p1" }, { today: "2026-12-10", heldForTenant: 500 }).errors.length === 0);
t("9 over-refund warns", T.checkTrustDraft({ kind: "deposit_out", amount: 900, entry_on: "2026-12-01", past_tenancy_id: "p1" }, { today: "2026-12-10", heldForTenant: 500 }).warnings.length === 1);
t("9 applied manual rejected", T.checkTrustDraft({ kind: "deposit_applied", amount: 5, entry_on: "2026-12-01", tenant_id: "t5" }, { today: "2026-12-10" }).errors.length > 0);
t("9 label", T.trustKindLabel("deposit_applied") === "خصم من مبلغ الضمان" && T.isDepositKind("deposit_applied") && !T.isTrustIn("deposit_applied"));
// 10) قيد التسوية المطبوع: لا «صُرف إلى» ولا طريقة صرف
const h = D.trustDocHTML(rows[1], { name: "عمارة" }, {}, null);
t("10 applied doc", h.includes("قيد تسوية") && h.includes("سُجّل دفعة في دفتر الإيجار") && !h.includes("صُرف إلى") && !h.includes("طريقة الصرف"));
console.log(`deposit-cycle: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
if (bad) process.exit(1);
