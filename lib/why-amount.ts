// ============================================================
// وثيق — «ليش هذا المبلغ؟» (12 ديسمبر 2026)
//
// يشرح رقم المتأخر في كل وحدة بخطوات يتحقق منها المكتب بنفسه:
// كم دفعة حلّت ومتى، كم سُجّل أنه دُفع، والحساب. السبب: مكتبان راسلا
// الدعم في يوم واحد يسألان «ليش 1,250 وهو عليه 850؟» — والجواب كله في
// العدّاد (4 مسدَّدة + 450 من الخامسة)، لكنه لم يكن ظاهرًا لهما.
//
// لا يحسب شيئًا من عنده: الأرقام كلها من contractState نفسها التي ترسم
// البطاقة، والتواريخ من الجدول نفسه (addPeriods) — فلا يختلف الشرح عن الرقم.
// ============================================================

import {
  addPeriods, anchorOf, scheduleStart, parseDate, isoDate, installmentAt, defaultTermPeriods, freqShort,
  type Frequency,
} from "@/lib/contracts";
import { countAr, sar } from "@/lib/utils";

type St = {
  due: number; paid: number; unpaid: number; grossDue: number; partial: number; amountDue: number;
  carriedDebt: number; endDate: string | null; daysToEnd: number | null; vacant?: boolean;
};

export type WhyAmount = {
  lines: string[];
  /** سطر الحساب: 3 دفعات × 900 = 2,700 − 600 = 2,100 */
  math: string;
  ended: boolean;
  /** هل في المسجَّل جزء من دفعة — فيُقترح «سجّل الباقي» */
  hasPartial: boolean;
};

const dues = (n: number) => countAr(n, "دفعة واحدة", "دفعتان", "دفعات", "دفعة");
const duesObj = (n: number) => countAr(n, "دفعة واحدة", "دفعتين", "دفعات", "دفعة");

export function whyAmount(
  t: { contract_start?: string | null; first_due?: string | null; payment_frequency?: string | null; rent_amount?: number | string | null;
    contract_periods?: number | null; last_installment?: number | string | null; billing_anchor_day?: number | null; calendar?: string | null },
  st: St,
  o: { fmtDate: (iso: string) => string; graceDays?: number; vatTotal?: number | null },
): WhyAmount {
  const freq = (t.payment_frequency || "monthly") as Frequency;
  const cal = t.calendar === "hijri" ? "hijri" : "gregorian";
  const s0 = scheduleStart(t as any);
  const start = s0 ? parseDate(s0) : null;
  const anchor = anchorOf(t as any);
  const at = (i: number) => (start ? o.fmtDate(isoDate(addPeriods(start, freq, i, anchor, cal as any))) : "—");
  const term = t.contract_periods && t.contract_periods > 0 ? t.contract_periods : defaultTermPeriods(freq);
  const rent = Number(t.rent_amount) || 0;
  const lines: string[] = [];

  lines.push(`بداية العقد ${t.contract_start ? o.fmtDate(String(t.contract_start).slice(0, 10)) : "—"}، والدفعة ${sar(rent)} ريال كل ${freqShort(t.payment_frequency)}${cal === "hijri" ? " (بالتقويم الهجري)" : ""}.`
    + (t.first_due && String(t.first_due).slice(0, 10) !== String(t.contract_start || "").slice(0, 10) ? ` أول دفعة استحقت ${o.fmtDate(String(t.first_due).slice(0, 10))}.` : ""));

  const ended = st.daysToEnd !== null && st.daysToEnd < 0 && !!st.endDate;
  if (st.due <= 0) {
    lines.push("لم تحلّ أي دفعة بعد.");
  } else {
    lines.push(`حلّ عليه حتى ${ended ? "نهاية العقد" : "اليوم"} ${dues(st.due)}${st.due === 1 ? ` (${at(0)})` : `: أولها ${at(0)} وآخرها ${at(st.due - 1)}`}.`
      + ((o.graceDays || 0) > 0 && !st.vacant ? ` الدفعة تُعدّ متأخرة بعد مهلة سماح ${o.graceDays} ${(o.graceDays || 0) <= 10 ? "أيام" : "يومًا"} من موعدها.` : ""));
  }
  if (ended) lines.push(`انتهى العقد ${o.fmtDate(String(st.endDate).slice(0, 10))}، فلا يُحسب بعده شيء حتى يُجدَّد.`);
  else if (st.due >= term && term > 0) lines.push(`هذه كل دفعات مدة العقد (${term}).`);

  const paidTxt = st.paid <= 0 ? "لا شيء من دفعات هذا العقد"
    : `${duesObj(st.paid)} كاملة — آخرها دفعة ${at(st.paid - 1)}`;
  lines.push(`المسجَّل في وثيق أنه دفع: ${paidTxt}`
    + (st.partial > 0 ? `، و${sar(st.partial)} ريال من دفعة ${at(st.paid)}` : "") + ".");

  // الحساب — القسط الأخير المختلف يُعرض بمجموعه لا «× الإيجار»
  let math = "";
  if (st.unpaid > 0) {
    let uniform = true;
    for (let i = st.paid; i < Math.max(st.due, st.paid); i++) if (Math.abs(installmentAt({ ...t, contract_periods: term } as any, i) - rent) > 0.005) uniform = false;
    const gross = uniform && st.unpaid > 1 ? `${dues(st.unpaid)} × ${sar(rent)} = ${sar(st.grossDue)}`
      : `${dues(st.unpaid)} غير مسدَّدة = ${sar(st.grossDue)}`;
    math = st.partial > 0 ? `${gross} − ${sar(st.partial)} مدفوعة = ${sar(st.amountDue)} ريال` : `${gross} ريال`;
    if (o.vatTotal != null && Math.abs(o.vatTotal - st.amountDue) > 0.005) math += ` + الضريبة = ${sar(o.vatTotal)} ريال`;
  } else if (st.amountDue > 0) {
    math = `الباقي من الدفعة الجارية: ${sar(st.amountDue)} ريال`;
  } else {
    math = "لا متأخر عليه.";
  }
  if (st.carriedDebt > 0) lines.push(`وعليه فوق ذلك متأخرات سابقة ${sar(st.carriedDebt)} ريال — تُحسب على حدة.`);

  return { lines, math, ended, hasPartial: st.partial > 0 };
}
