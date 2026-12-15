/* (13 ديسمبر 2026) «909 بدل 900» — مبلغ قريب من المتوقَّع وليس هو يُسأل عنه قبل التسجيل.
   تشغيل: (bundle من test-all) node tests/near-miss-amount.js */
const { nearMissAmount: f } = require("/tmp/b/contract-state.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const vat = { enabled: true, inclusive: false, rate: 15 };

t("909 vs 900 → 900", f(909, { installment: 900 }) === 900);
t("891 vs 900 → 900", f(891, { installment: 900 }) === 900);
t("exact 900 → null", f(900, { installment: 900 }) === null);
t("exact 2,700 (3 months) → null", f(2700, { installment: 900 }) === null);
t("2,709 → 2,700", f(2709, { installment: 900 }) === 2700);
t("rounding .4 ignored", f(900.4, { installment: 900 }) === null);
t("real partial 450 → null", f(450, { installment: 850 }) === null);
t("half-ish 600 of 900 → null", f(600, { installment: 900 }) === null);
t("remaining of partial exact → null", f(400, { installment: 850, partialPaid: 450 }) === null);
t("remaining + 1 month exact → null", f(1250, { installment: 850, partialPaid: 450 }) === null);
t("remaining typo 409 → 400", f(409, { installment: 850, partialPaid: 450 }) === 400);
t("big rent 3% window: 30,500 vs 30,000 → 30,000", f(30500, { installment: 30000 }) === 30000);
t("big rent outside window: 31,500 → null", f(31500, { installment: 30000 }) === null);
t("small window floor 10: 1,010 vs 1,000", f(1010, { installment: 1000 }) === 1000);
t("11 off on 300 → null (beyond floor & 3%)", f(311, { installment: 300 }) === null);
t("vat exclusive exact 1,150 → null", f(1150, { installment: 1000, vat }) === null);
t("vat exclusive typo 1,159 → 1,150", f(1159, { installment: 1000, vat }) === 1150);
t("vat off: 1,150 vs 1,000 → null", f(1150, { installment: 1000 }) === null);
t("zero/neg → null", f(0, { installment: 900 }) === null && f(-9, { installment: 900 }) === null);
t("no installment → null", f(909, { installment: 0 }) === null);
t("beyond 12 installments → null", f(900 * 13 + 9, { installment: 900 }) === null);

console.log(bad ? `❌ near-miss-amount: ${bad} فشل، ${ok} نجح` : `✅ near-miss-amount: ${ok} نجح`);
process.exit(bad ? 1 : 0);
