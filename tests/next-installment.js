/* (9 ديسمبر 2026 — تدقيق الذمم R1/R3/R4/R6/R8) المستحق القادم والقسط الأخير المختلف
   أمثلة محسوبة يدويًّا. يحتاج /tmp/b/contracts.js و/tmp/b/collection.js و/tmp/b/tenantMessages.js (scripts/test-all.sh) */
const K = require("/tmp/b/contracts.js");
const C = require("/tmp/b/collection.js");
const M = require("/tmp/b/tenantMessages.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

/* ── R1/R3: المستحق القادم ──
   عقد حقيقي: 1,667 × 11 + قسط أخير 796 (12 دفعة). */
const L = { rent_amount: 1667, contract_periods: 12, last_installment: 796, paid_periods: 11, partial_amount: 0 };
t("القسط الأخير = 796 لا 1,667", K.nextInstallmentDue(L) === 796);
t("قبل الأخير = 1,667", K.nextInstallmentDue({ ...L, paid_periods: 5 }) === 1667);
t("جزئي من الأخير: 796 − 300 = 496", K.nextInstallmentDue({ ...L, partial_amount: 300 }) === 496);
/* إيجار 3,000 سدّد 1,000 مقدّمًا ⇒ 2,000 */
t("سدّد مقدّمًا: 3,000 − 1,000 = 2,000", K.nextInstallmentDue({ rent_amount: 3000, contract_periods: 12, paid_periods: 2, partial_amount: 1000 }) === 2000);
t("بلا إيجار = 0", K.nextInstallmentDue({ rent_amount: 0, paid_periods: 0 }) === 0);
/* الاتجاه المعاكس: 11,333 × 2 + 11,334 ربع سنوي، القسط الثالث */
t("الأخير الأكبر 11,334", K.nextInstallmentDue({ rent_amount: 11333, contract_periods: 3, last_installment: 11334, paid_periods: 2, partial_amount: 0 }) === 11334);

/* ── R6: قسط أخير أكبر مع جزئي — 1,666 × 11 + 1,674، سدّد 1,670 من الأخير ⇒ الباقي 4 ──
   عقد شهري بدأ 2025-01-01 (12 دفعة) — كل الأقساط حلّت قبل ديسمبر 2026 */
const B = { rent_amount: 1666, contract_periods: 12, last_installment: 1674, paid_periods: 11, partial_amount: 1670,
  payment_frequency: "monthly", contract_start: "2025-01-01", contract_end: "2025-12-31" };
const st = K.contractState(B, { graceDays: 0 });
t("contractState: المتبقي 4 لا 8", Math.abs(st.amountDue - 4) < 0.005);
t("contractState: الجزئي 1,670 لا يُقصّ إلى 1,666", Math.abs(st.partial - 1670) < 0.005);
const sch = K.buildSchedule(B);
const row = sch[11];
t("جدول الدفعات: الأخير 1,674 مدفوع منه 1,670", row.amount === 1674 && Math.abs(row.paidAmount - 1670) < 0.005 && row.status === "partial");
/* عقد عادي بلا قسط أخير: جزئي أكبر من الإيجار يبقى مقصوصًا بالإيجار كما كان */
const N = { rent_amount: 2000, contract_periods: 12, paid_periods: 3, partial_amount: 500, payment_frequency: "monthly", contract_start: "2026-01-01" };
t("بلا قسط أخير: الجزئي كما هو", Math.abs(K.contractState(N, { graceDays: 0 }).partial - 500) < 0.005);

/* ── R4: رسالة التذكير — دفعة 3,000 سُدِّد منها 1,000 مقدّمًا ── */
const ri = { tenantName: "سالم", unitText: "شقة (5)", propertyName: "عمارة النور", hijri: false, unpaid: 0,
  nextDueDate: "2026-12-12", daysToNextDue: 3, upcomingDate: null, instalment: 3000, instalmentVat: 0, instalmentLeft: 2000,
  partial: 1000, owed: 0, owedVat: false, carried: 0, endDate: null, daysToEnd: null, expiringSoon: false, signer: "المكتب" };
const msg = M.reminderText(ri);
t("التذكير: المسدَّد مقدّمًا 1,000", msg.includes("المسدَّد منها مقدّمًا: 1,000 ريال"));
t("التذكير: المتبقّي 2,000", msg.includes("المتبقّي منها: 2,000 ريال"));
t("بلا جزئي: لا سطر مقدّم", !M.reminderText({ ...ri, instalmentLeft: 3000 }).includes("مقدّمًا"));
t("الإنجليزي: Remaining 2,000", M.reminderTextEn(ri).includes("Remaining: SAR 2,000"));
t("استدعاء قديم بلا instalmentLeft لا ينكسر", !M.reminderText({ ...ri, instalmentLeft: undefined }).includes("مقدّمًا"));

/* ── R8: كشف التحصيل — 1,667 × 11 + 1,663، كل الدفعات مسجّلة في وثيق ⇒ لا رصيد افتتاحي ──
   الدفعة الثانية عشرة 1,663 تُكتب «القسط 12» لا «إكمال القسط 12» */
const ten = { id: "a", name: "أحمد", unit: "1", rent_amount: 1667, contract_periods: 12, last_installment: 1663, paid_periods: 12, partial_amount: 0,
  payment_frequency: "monthly", contract_start: "2026-01-01", property_id: "p1", term_started_at: "-infinity" };
const all = Array.from({ length: 12 }, (_, i) => ({ id: "x" + i, tenant_id: "a", property_id: "p1", amount: i === 11 ? 1663 : 1667,
  paid_on: `2026-${String(i + 1).padStart(2, "0")}-02`, applies_to: "rent", method: "transfer" }));
const prop = { id: "p1", name: "عمارة", property_type: "residential", mgmt_fee_pct: 0, tenants: [ten] };
const col = C.buildCollection({ periodPayments: all.slice(11), allTenantPayments: all, expenses: [], tenants: [ten], properties: [prop], from: "2026-12-01", to: "2026-12-31" });
const r12 = (col.rows || []).find((r) => r.amount === 1663);
t("كشف التحصيل: «القسط الثاني عشر» لا «إكمال»", r12 && /الثاني عشر/.test(r12.statement) && !/إكمال/.test(r12.statement));
/* قسط أخير 796: السداد الأخير 796 = القسط 12 كاملًا */
const ten2 = { ...ten, id: "b", last_installment: 796 };
const all2 = all.map((x, i) => ({ ...x, id: "y" + i, tenant_id: "b", amount: i === 11 ? 796 : 1667 }));
const col2 = C.buildCollection({ periodPayments: all2.slice(11), allTenantPayments: all2, expenses: [], tenants: [ten2], properties: [{ ...prop, tenants: [ten2] }], from: "2026-12-01", to: "2026-12-31" });
const r796 = (col2.rows || []).find((r) => r.amount === 796);
t("كشف التحصيل: 796 = القسط 12 كاملًا (لا «جزء من»)", r796 && !/جزء من|إكمال/.test(r796.statement));
/* جزء من القسط الأخير: 400 من 796 ⇒ «جزء من القسط 12 — باقٍ 396» */
const ten3 = { ...ten2, id: "c", paid_periods: 11, partial_amount: 400 };
const all3 = all2.map((x, i) => ({ ...x, id: "z" + i, tenant_id: "c", amount: i === 11 ? 400 : 1667 }));
const col3 = C.buildCollection({ periodPayments: all3.slice(11), allTenantPayments: all3, expenses: [], tenants: [ten3], properties: [{ ...prop, tenants: [ten3] }], from: "2026-12-01", to: "2026-12-31" });
const r400 = (col3.rows || []).find((r) => r.amount === 400);
t("كشف التحصيل: جزء من الأخير باقٍ 396", r400 && /جزء من/.test(r400.statement) && /396/.test(r400.statement));

console.log(`next-installment: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
