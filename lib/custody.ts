// ============================================================
// وثيق — دفتر العهد (v131، طلب عميل 14 ديسمبر 2026)
//
// مبلغ يُسلَّم للمكتب «على جنب» ويُصرف منه (صيانة ونحوها)، ولكل عهدة تقريرها:
//   الباقي = المستلم − المصروف منها − المُرجَع
// منفصل تمامًا: لا يقرأ الإيجارات ولا المصروفات ولا تقرير المالك ولا يُدخَل فيها.
// القيد ثابت: العكس قيد بمبلغ سالب يلغي أصله ويبقى في السجل.
// دوال نقية بلا شبكة — تُستعمل في الصفحة والتقرير والاختبار.
// ============================================================
import { unitTitle } from "./domain";
import { catLabel } from "./expenses";

export type CustodyFund = {
  id: string; user_id: string; name: string; giver?: string | null; property_id?: string | null;
  note?: string | null; closed_on?: string | null; created_at?: string | null;
};
export type CustodyKind = "in" | "spend" | "return";
export type CustodyEntry = {
  id: string; user_id?: string; fund_id: string; kind: CustodyKind | string; amount: number | string; entry_on: string;
  property_id?: string | null; unit?: string | null; category?: string | null; vendor?: string | null; invoice_no?: string | null;
  method?: string | null; reference?: string | null; note?: string | null; voucher_no?: string | null; reverses?: string | null;
  created_at?: string | null;
};

export const KIND_LABEL: Record<string, string> = { in: "استلام", spend: "صرف", return: "إرجاع لمن سلّمها" };
export const METHOD_LABEL: Record<string, string> = { transfer: "حوالة بنكية", cash: "نقدًا", cheque: "شيك", other: "أخرى" };

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** أثر القيد على الباقي: الاستلام يزيده، والصرف والإرجاع ينقصانه (والعكس بمبلغ سالب يقلب الأثر) */
export const effectOf = (e: Pick<CustodyEntry, "kind" | "amount">) => (e.kind === "in" ? 1 : -1) * (Number(e.amount) || 0);

const byDate = (a: CustodyEntry, b: CustodyEntry) =>
  a.entry_on < b.entry_on ? -1 : a.entry_on > b.entry_on ? 1 : String(a.created_at || "") < String(b.created_at || "") ? -1 : 1;

export type CustodyLine = CustodyEntry & { effect: number; balance: number; reversed: boolean };
export type CustodySummary = {
  /** الباقي قبل بداية الفترة (0 إن لم تُحدَّد فترة) */
  before: number;
  received: number; spent: number; returned: number;
  /** الباقي في نهاية الفترة */
  closing: number;
  /** قيود الفترة بترتيب التاريخ، مع الرصيد الجاري بعد كل قيد */
  lines: CustodyLine[];
  /** مجموع الصرف لكل نوع ولكل عقار — للتقرير */
  byCategory: { category: string; label: string; total: number }[];
  byProperty: { property_id: string | null; total: number }[];
};

/**
 * ملخص عهدة واحدة. range اختياري: بلا فترة = كل العمر.
 * القيود المعكوسة وعكسها يبقيان في السطور (موسومين) ويتلاشى أثرهما في المجاميع.
 */
export function summarize(entries: CustodyEntry[], range?: { from?: string | null; to?: string | null }): CustodySummary {
  const from = range?.from || null, to = range?.to || null;
  const list = [...(entries || [])].filter((e) => !to || e.entry_on <= to).sort(byDate);
  const reversedIds = new Set(list.filter((e) => e.reverses).map((e) => String(e.reverses)));
  let before = 0, received = 0, spent = 0, returned = 0;
  const lines: CustodyLine[] = [];
  const cat: Record<string, number> = {}, prop: Record<string, number> = {};
  for (const e of list) {
    const amt = Number(e.amount) || 0;
    const eff = effectOf(e);
    if (from && e.entry_on < from) { before += eff; continue; }
    if (e.kind === "in") received += amt;
    else if (e.kind === "spend") {
      spent += amt;
      const c = String(e.category || "other"); cat[c] = (cat[c] || 0) + amt;
      const p = String(e.property_id || ""); prop[p] = (prop[p] || 0) + amt;
    } else returned += amt;
    lines.push({ ...e, effect: r2(eff), balance: 0, reversed: reversedIds.has(e.id) });
  }
  before = r2(before);
  let run = before;
  for (const l of lines) { run = r2(run + l.effect); l.balance = run; }
  const byCategory = Object.entries(cat).map(([category, total]) => ({ category, label: catLabel(category), total: r2(total) }))
    .filter((x) => Math.abs(x.total) >= 0.005).sort((a, b) => b.total - a.total);
  const byProperty = Object.entries(prop).map(([k, total]) => ({ property_id: k || null, total: r2(total) }))
    .filter((x) => Math.abs(x.total) >= 0.005).sort((a, b) => b.total - a.total);
  received = r2(received); spent = r2(spent); returned = r2(returned);
  return { before, received, spent, returned, closing: r2(before + received - spent - returned), lines, byCategory, byProperty };
}

/** وصف سطر الصرف: «صيانة · وحدة 12 · تغيير خلاط» */
export function spendLabel(e: Pick<CustodyEntry, "category" | "unit" | "note">) {
  return [catLabel(e.category), e.unit ? `${unitTitle("وحدة", e.unit, "plain")}` : "", e.note || ""].filter(Boolean).join(" · ");
}

/** تحقق مدخلات قيد قبل الإرسال — رسالة واحدة واضحة أو null */
export function validateEntry(d: { kind: string; amount: string; entry_on: string; category?: string | null }, today: string): string | null {
  const a = String(d.amount || "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(a) || !(Number(a) > 0) || Number(a) >= 1e10) return "اكتب مبلغًا صحيحًا (حتى منزلتين عشريتين).";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.entry_on)) return "اختر التاريخ.";
  if (d.entry_on > today) return "التاريخ لا يكون في المستقبل — سجّله يوم حدوثه.";
  if (d.kind === "spend" && !d.category) return "اختر نوع الخدمة.";
  return null;
}

/** أرقام عربية/فارسية ← لاتينية، وتُحذف الفواصل والمسافات من المبلغ */
export const normAmount = (s: string) =>
  String(s || "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[,،\s]/g, "").replace(/٫/g, ".");
