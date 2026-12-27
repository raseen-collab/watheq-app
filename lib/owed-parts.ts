// ============================================================
// وثيق — المتأخر مفصَّلًا (27 ديسمبر 2026 — بلاغ مكتب التميز)
//
// «عليه 2» تحت «متأخر منذ 26 ديسمبر» لا تقول للمكتب إنها باقي دفعة، ولا أن
// تغيير «مسدَّد حتى» ينقل المبلغ الجزئي معه: 898 دُفعت عن نوفمبر، فلما اختار
// المكتب «نوفمبر» صارت 898 من ديسمبر، واختفى إيجار شهر كامل من المتأخر.
//
// لا يحسب متأخرًا من عنده: الأجزاء من الجدول نفسه، وإن لم يساوِ مجموعها
// amountDue من contractState لا يُعرض شيء.
// ============================================================
import {
  addPeriods, anchorOf, scheduleStart, parseDate, isoDate, installmentAt, defaultTermPeriods, type Frequency,
} from "@/lib/contracts";
import { countAr, sar } from "@/lib/utils";

export type OwedPart = { date: string; left: number; paidPart: number };
type St = { due: number; paid: number; unpaid: number; partial: number; amountDue: number; vacant?: boolean };
const r2 = (n: number) => Math.round(n * 100) / 100;

const dateAt = (t: any) => {
  const s0 = scheduleStart(t); if (!s0) return null;
  const start = parseDate(s0); if (!start) return null;
  const freq = (t.payment_frequency || "monthly") as Frequency;
  return (i: number) => isoDate(addPeriods(start, freq, i, anchorOf(t), t.calendar === "hijri" ? "hijri" : "gregorian"));
};
const termOf = (t: any) => (Number(t.contract_periods) > 0 ? Number(t.contract_periods) : defaultTermPeriods((t.payment_frequency || "monthly") as Frequency));

/** الدفعات غير المكتملة التي حلّت، الأقدم أولًا — أو null إن لم تطابق المتأخر المعتمد */
export function owedParts(t: any, st: St): OwedPart[] | null {
  if (st.vacant || t?.covered_by || !(st.unpaid > 0) || !(st.amountDue > 0)) return null;
  const at = dateAt(t); if (!at) return null;
  const tt = { ...t, contract_periods: termOf(t) };
  const out: OwedPart[] = [];
  for (let k = 0; k < st.unpaid; k++) {
    const paidPart = k === 0 ? st.partial : 0;
    out.push({ date: at(st.paid + k), left: r2(installmentAt(tt, st.paid + k) - paidPart), paidPart });
  }
  return Math.abs(out.reduce((a, x) => a + x.left, 0) - st.amountDue) < 0.01 ? out : null;
}

/** «2 باقي دفعة 26 نوفمبر + 900 دفعة 26 ديسمبر» — فقط حين يوجد سداد جزئي (وإلا فالمبلغ واضح) */
export function owedLine(t: any, st: St, fmt: (iso: string) => string): string | null {
  if (!(st.partial > 0)) return null;
  const p = owedParts(t, st); if (!p) return null;
  const first = `${sar(p[0].left)} باقي دفعة ${fmt(p[0].date)}`;
  if (p.length === 1) return first;
  if (p.length === 2) return `${first} + ${sar(p[1].left)} دفعة ${fmt(p[1].date)}`;
  const rest = r2(p.slice(1).reduce((a, x) => a + x.left, 0));
  return `${first} + ${sar(rest)} (${countAr(p.length - 1, "دفعة", "دفعتان", "دفعات", "دفعة")} بعدها)`;
}

/** تاريخ الدفعة التي يقع عليها المبلغ الجزئي حين يكون المسدَّد n دفعة */
export function partialLandsOn(t: any, n: number): string | null {
  const at = dateAt(t);
  return at && n >= 0 && n < termOf(t) ? at(n) : null;
}
