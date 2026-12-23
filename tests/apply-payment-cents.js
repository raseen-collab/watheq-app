/* معاينة الدفعة بالهللات كما تحسبها القاعدة (محاكاة 24 ديسمبر 2026)
   كانت 8.31 + 1658.36 = 1666.6699… فتقول «لن تكتمل الدفعة» والقاعدة تكملها */
const C = require("/tmp/b/contracts.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
let r = C.applyPayment({ rent_amount: 1666.67, paid_periods: 3, partial_amount: 8.31, contract_periods: 12 }, 1658.36);
t("إكمال الجزئي يكتمل", r.completed === 1 && r.paid_periods === 4 && r.partial_amount === 0);
r = C.applyPayment({ rent_amount: 333.33, paid_periods: 0, partial_amount: 0, contract_periods: 12 }, 999.99);
t("3 أقساط 333.33", r.completed === 3 && r.partial_amount === 0);
r = C.applyPayment({ rent_amount: 1000, paid_periods: 0, partial_amount: 0.1, contract_periods: 12 }, 0.2);
t("هللات صغيرة", r.completed === 0 && Math.abs(r.partial_amount - 0.3) < 1e-9);
r = C.applyPayment({ rent_amount: 2083.33, paid_periods: 1, partial_amount: 0, contract_periods: 12 }, 6250);
t("زيادة هللة", r.completed === 3 && Math.abs(r.partial_amount - 0.01) < 1e-9);
console.log(`apply-payment-cents: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
