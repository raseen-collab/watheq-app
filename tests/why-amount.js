/* «ليش هذا المبلغ؟» (v130، 12 ديسمبر 2026) — الشرح يطابق رقم البطاقة حرفيًّا.
   الحالتان الحقيقيتان اللتان وصلتا الدعم في يوم واحد: 4 مسدَّدة + 450 من الخامسة = 1,250،
   و7 مسدَّدة + 809 من الثامنة. التواريخ نسبية لليوم لأن contractState يحسب حتى اليوم.
   تشغيل: (bundles من test-all) node tests/why-amount.js */
const W = require("/tmp/b/why/why-amount.js");
const C = require("/tmp/b/why/contracts.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const riyadh = () => { const s = new Date().toLocaleString("en-CA", { timeZone: "Asia/Riyadh", hour12: false }).slice(0, 10); const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
/* بداية العقد قبل n شهرًا و6 أيام — فتكون حلّت n+1 دفعة شهرية بالضبط */
function startBack(months) {
  const d = riyadh(); d.setDate(d.getDate() - 6);
  const day = Math.min(d.getDate(), 28);
  return iso(new Date(d.getFullYear(), d.getMonth() - months, day));
}
const fmt = (d) => d;
const sar = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

// ── الحالة 1: 850 شهريًّا، حلّت 6، المسدَّد 4 + 450 ← 1,250
const t1 = { contract_start: startBack(5), payment_frequency: "monthly", rent_amount: 850, contract_periods: 12, paid_periods: 4, partial_amount: 450 };
const s1 = C.contractState(t1);
t("case1 due 6", s1.due === 6);
t("case1 owed 1250", s1.amountDue === 1250);
const w1 = W.whyAmount(t1, s1, { fmtDate: fmt });
t("case1 math ends 1,250", w1.math.includes("= 1,250 ريال"));
t("case1 math shows partial", w1.math.includes("− 450 مدفوعة"));
t("case1 math 2×850=1,700", w1.math.includes("دفعتان × 850 = 1,700"));
t("case1 paid line", w1.lines.some((l) => l.includes("4 دفعات كاملة") && l.includes("و450 ريال")));
t("case1 due line 6", w1.lines.some((l) => l.includes("6 دفعات")));
t("case1 hasPartial", w1.hasPartial === true);
t("case1 not ended", w1.ended === false);

// ── الحالة 2: 900 شهريًّا، حلّت 11، المسدَّد 7 + 809 ← 2,791
const t2 = { contract_start: startBack(10), payment_frequency: "monthly", rent_amount: 900, contract_periods: 12, paid_periods: 7, partial_amount: 809 };
const s2 = C.contractState(t2);
const w2 = W.whyAmount(t2, s2, { fmtDate: fmt });
t("case2 owed 2791", s2.amountDue === 2791);
t("case2 math", w2.math.includes("4 دفعات × 900 = 3,600 − 809 مدفوعة = 2,791 ريال"));

// ── عقد منتهٍ غير مجدَّد: يُسقَف بمدته ويُقال ذلك
const t3 = { contract_start: startBack(14), payment_frequency: "monthly", rent_amount: 900, contract_periods: 12, paid_periods: 5, partial_amount: 0 };
const s3 = C.contractState(t3);
const w3 = W.whyAmount(t3, s3, { fmtDate: fmt });
t("case3 capped at 12", s3.due === 12 && s3.amountDue === 6300);
t("case3 ended", w3.ended === true && w3.lines.some((l) => l.includes("انتهى العقد")));
t("case3 math 7×900", w3.math.includes("7 دفعات × 900 = 6,300 ريال"));

// ── دفعة واحدة بلا جزئي، ومع الضريبة
const t4 = { contract_start: startBack(0), payment_frequency: "monthly", rent_amount: 1000, contract_periods: 12, paid_periods: 0, partial_amount: 0 };
const s4 = C.contractState(t4);
const w4 = W.whyAmount(t4, s4, { fmtDate: fmt, vatTotal: 1150 });
t("case4 one due", s4.amountDue === 1000 && w4.math.startsWith("دفعة واحدة غير مسدَّدة = 1,000"));
t("case4 vat", w4.math.includes("+ الضريبة = 1,150 ريال"));
t("case4 paid none", w4.lines.some((l) => l.includes("لا شيء من دفعات هذا العقد")));

// ── قسط أخير مختلف: لا «× الإيجار»
const t5 = { contract_start: startBack(11), payment_frequency: "monthly", rent_amount: 1667, last_installment: 1663, contract_periods: 12, paid_periods: 10, partial_amount: 0 };
const s5 = C.contractState(t5);
const w5 = W.whyAmount(t5, s5, { fmtDate: fmt });
t("case5 gross = 1667+1663", s5.amountDue === 3330);
t("case5 no multiply", !w5.math.includes("×") && w5.math.includes("3,330"));

// ── متأخرات سابقة تُذكر على حدة
const t6 = { ...t1, carried_debt: 300 };
const w6 = W.whyAmount(t6, C.contractState(t6), { fmtDate: fmt });
t("case6 carried line", w6.lines.some((l) => l.includes("متأخرات سابقة 300")));

// ── مهلة السماح تُذكر
const w7 = W.whyAmount(t1, s1, { fmtDate: fmt, graceDays: 5 });
t("case7 grace", w7.lines.some((l) => l.includes("مهلة سماح 5 أيام")));

// ── اتساق على عيّنة واسعة: سطر الحساب ينتهي دائمًا بمبلغ البطاقة
let mism = 0;
for (let m = 0; m < 14; m++) for (let paid = 0; paid <= 12; paid++) for (const part of [0, 1, 299.5, 899]) {
  const tt = { contract_start: startBack(m), payment_frequency: "monthly", rent_amount: 900, contract_periods: 12, paid_periods: paid, partial_amount: part };
  const st = C.contractState(tt);
  if (st.amountDue <= 0) continue;
  const w = W.whyAmount(tt, st, { fmtDate: fmt });
  if (!w.math.includes(`${sar(st.amountDue)} ريال`)) { mism++; if (mism < 4) console.log("  mismatch", m, paid, part, st.amountDue, w.math); }
}
t("math always ends with card amount", mism === 0);

console.log(bad ? `❌ why-amount: ${bad} فشل، ${ok} نجح` : `✅ why-amount: ${ok} نجح`);
process.exit(bad ? 1 : 0);
