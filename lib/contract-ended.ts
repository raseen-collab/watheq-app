// ============================================================
// وثيق — عقد انتهى والمستأجر ساكن: «وش صار؟» (26 ديسمبر 2026 — قرار عبيد)
//
// الحساب يقف عند نهاية العقد (صحيح: لا نخترع إيجارًا)، فإن تجدّد العقد في إيجار
// ولم يُسجَّل هنا بقي المتأخر صفرًا والمستأجر عليه أشهر. ولا نجدّد من أنفسنا: قد
// يكون التجديد أُلغي أو تغيّر الإيجار. نسأل المكتب، ونعرض ما ينتج قبل أن يؤكّد.
// ============================================================
import { contractState, defaultTermPeriods, renewContract, type Frequency } from "@/lib/contracts";
import { renewalDue } from "@/lib/contract-state";

/** عقد انقضت مدته، والوحدة مشغولة، وليس تحت التنفيذ ولا ضمن عقد وحدة أخرى */
export function contractEnded(t: any, st: { daysToEnd?: number | null; expiringSoon?: boolean }): boolean {
  return st.daysToEnd != null && st.daysToEnd < 0 && !t?.litigation && renewalDue(t, st);
}

/** ما يصير لو تجدّد بنفس المدة والإيجار والدورة — من دالة التجديد نفسها، لا حسابٌ موازٍ */
export function sameRenewal(t: any, vat: any, todayISO: string, stateOpts: any = {}) {
  const freq = (t.payment_frequency || "monthly") as Frequency;
  const opts = { periods: Number(t.contract_periods) || defaultTermPeriods(freq), newAmount: Number(t.rent_amount) || null, newFrequency: freq };
  const fields = renewContract(t, { ...opts, arrears: "carry", vat });
  const after: any = { ...t, ...fields };
  const st = contractState(after, stateOpts);
  return {
    opts, fields, after, st,
    /** المدة المجدَّدة نفسها مضت: ضغطة واحدة لا تكفي، يحدّد المكتب المدة */
    needsForm: !(Number(t.rent_amount) > 0) || !fields.contract_end || fields.contract_end < todayISO,
  };
}
