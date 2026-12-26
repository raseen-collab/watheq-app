import { unitTitle } from "./domain";
/**
 * فحص السلامة الليلي — صياغة نتيجة watheq_invariants() (schema-v142) سطورًا لنبض الصباح.
 *
 * (17 ديسمبر 2026) أخطاء «🔑 تأجير جديد» الخمسة كانت كامنة: الشاشة صحيحة لحظة الحفظ والقاعدة
 * لا. فصار فحص البيانات نفسها كل ليلة: قواعد يجب أن تبقى صحيحة دائمًا (المحصَّل = الدفعات،
 * العكس يطابق أصله، العدّاد لا يقلّ عن الدفعات المسجّلة…). لا مخالفة = سطر واحد «✅».
 *
 * دالة نقية: تُختبر بلا شبكة (tests/invariants.js).
 */

export type InvariantRow = {
  check: string;
  office?: string | null;
  property?: string | null;
  unit?: string | null;
  tenant?: string | null;
  detail?: string | null;
};

export const INVARIANT_TITLES: Record<string, string> = {
  collected: "المحصَّل لا يساوي مجموع الدفعات",
  reversal: "عكس دفعة غير سليم",
  orphan_payment: "دفعة بلا وحدة",
  past_debt: "دين مستأجر سابق غير متّسق",
  trust: "رصيد ضمان سالب",
  counters: "عدّاد سالب",
  counter_below_payments: "عدّاد الوحدة أقل من دفعاتها المسجّلة",
  covered: "وحدة «ضمن عقد» وحدة مُخلاة",
  relet_columns: "عمود جديد لم يُراجَع في «تأجير جديد»",
  /* (v144) */
  owner_link_orphan: "رابط مالك يفتح فارغًا (الاسم لا يطابق أي عقار)",
  custody_negative: "عهدة رصيدها سالب",
  ejar_orphan: "تحويل إيجار بانتظار البنك ودفعته معكوسة",
};

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * @param rows   ناتج الدالة
 * @param orgOf  اسم المكتب من معرّفه
 * @param skip   مكاتب لا تُعدّ (حسابات الإدارة)
 * @param maxPerCheck  أقصى سطور لكل فحص (البقية «و N أخرى»)
 */
export function invariantLines(rows: InvariantRow[] | null | undefined, orgOf: (id: string) => string | null | undefined,
  skip: string[] = [], maxPerCheck = 5): string[] {
  const kept = (rows || []).filter((r) => r && r.check && !(r.office && skip.includes(String(r.office))));
  if (!kept.length) return ["🩺 فحص سلامة البيانات: ✅ لا مخالفات"];
  const by = new Map<string, InvariantRow[]>();
  for (const r of kept) { const k = String(r.check); if (!by.has(k)) by.set(k, []); by.get(k)!.push(r); }
  const L = [`🩺 <b>فحص سلامة البيانات: ⚠️ ${kept.length} ${kept.length === 1 ? "مخالفة" : "مخالفات"}</b>`];
  for (const [k, list] of by) {
    L.push(`• <b>${esc(INVARIANT_TITLES[k] || k)}</b> (${list.length})`);
    for (const r of list.slice(0, maxPerCheck)) {
      const where = [r.office ? orgOf(String(r.office)) || "مكتب" : null, r.property, r.unit ? `${unitTitle("وحدة", r.unit, "plain")}` : null]
        .filter(Boolean).map(esc).join(" — ");
      L.push(`   ◦ ${where ? `${where}: ` : ""}${esc(r.detail || "")}`);
    }
    if (list.length > maxPerCheck) L.push(`   ◦ و${list.length - maxPerCheck} أخرى`);
  }
  return L;
}
