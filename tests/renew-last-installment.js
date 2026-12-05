/* (5 ديسمبر 2026 — محاكاة ٥٠ مكتبًا × ٩ أشهر) التجديد مع القسط الأخير المختلف
   عقد 20,000 سنويًّا شهريًّا = 1,667 × 11 + 1,663. أمثلة محسوبة يدويًّا. يحتاج /tmp/b/contracts.js */
const C = require("/tmp/b/contracts.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const base = { contract_start: "2025-12-01", contract_end: "2026-11-30", payment_frequency: "monthly", contract_periods: 12,
  rent_amount: 1667, last_installment: 1663, carried_debt: 0 };
const R = (paid, part, opts = {}) => C.renewContract({ ...base, paid_periods: paid, partial_amount: part }, { arrears: "carry", ...opts });

/* الدين المرحَّل = قيمة المدة 20,000 − المسدَّد */
t("all paid → 0", R(12, 0).carried_debt === 0);
t("11 paid, last unpaid → 1,663 (كان 1,667)", R(11, 0).carried_debt === 1663);
t("11 + 1,000 → 663 (كان 667)", R(11, 1000).carried_debt === 663);
t("10 paid → 1,667 + 1,663 = 3,330 (كان 3,334)", R(10, 0).carried_debt === 3330);
t("overpaid 500 → credit 500, no debt", R(12, 500).carried_debt === 0 && R(12, 500).partial_amount === 500);
t("existing carried kept + added", C.renewContract({ ...base, carried_debt: 1000, paid_periods: 11, partial_amount: 0 }, { arrears: "carry" }).carried_debt === 2663);

/* القسط الأخير في المدة الجديدة */
t("same structure → last kept (1,663)", R(12, 0).last_installment === 1663);
t("new amount 1,750 → last cleared (المدة 21,000 لا 20,913)", R(12, 0, { newAmount: 1750 }).last_installment === null);
const n = { ...base, ...R(12, 0, { newAmount: 1750 }) };
t("new term total = 12 × 1,750", C.installmentsSum(n, 12) === 21000);
t("new periods → last cleared", R(12, 0, { periods: 6 }).last_installment === null);
t("new frequency → last cleared", R(12, 0, { newFrequency: "quarterly", periods: 4 }).last_installment === null);
t("no last → stays null", C.renewContract({ ...base, last_installment: null, paid_periods: 12, partial_amount: 0 }).last_installment === null);
/* بلا قسط أخير: السلوك كما كان */
t("plain 1,000 × 12, 10 paid → 2,000", C.renewContract({ ...base, rent_amount: 1000, last_installment: null, paid_periods: 10, partial_amount: 0 }).carried_debt === 2000);

console.log(`renew-last-installment: ${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
