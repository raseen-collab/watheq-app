/**
 * رقم عقد إيجار لكل عقد — 14 ديسمبر 2026 (البند 4 من المخطط).
 *
 * الخانة موجودة من قبل (contract_no، «رقم العقد») وتُطبع في السندات والكشوف
 * والخطابات ويُبحث بها. الجديد: نعدّ العقود القائمة بلا رقم، ونكملها دفعة واحدة،
 * ونوحّد الكتابة (أرقام عربية ← لاتينية، بلا مسافات زائدة)، وننبّه — بلا منع —
 * إن تكرر الرقم في وحدتين (عقد واحد قد يغطي وحدتين، فلا نمنعه).
 */
import { isVacant } from "./contracts";

type T = { id: string; name?: string | null; unit?: string | null; status?: string | null; covered_by?: string | null; contract_no?: string | null };

/** أرقام عربية/فارسية ← لاتينية، والمسافات المتعددة واحدة، بحد 60 حرفًا. فارغ ← null */
export function normContractNo(raw: string | null | undefined): string | null {
  const s = String(raw ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/\s+/g, " ").trim().slice(0, 60);
  return s || null;
}

/** عقد قائم يُتوقع له رقم: مستأجر باسم، غير مُخلى، وليس وحدة مغطاة بعقد وحدة أخرى */
export const needsContractNo = (t: T) =>
  !!String(t.name || "").trim() && !isVacant(t) && !t.covered_by && !normContractNo(t.contract_no);

export function missingContractNos<X extends T>(tenants: X[]): X[] {
  return (tenants || []).filter(needsContractNo);
}

/** وحدات أخرى قائمة تحمل الرقم نفسه (للتنبيه فقط) */
export function sameContractNo<X extends T>(tenants: X[], no: string | null | undefined, selfId?: string | null): X[] {
  const n = normContractNo(no);
  if (!n) return [];
  return (tenants || []).filter((t) => t.id !== selfId && !isVacant(t) && normContractNo(t.contract_no) === n);
}

/** أسماء أعمدة الإكسل المقبولة لرقم العقد */
export const CONTRACT_NO_HEADERS = ["رقم العقد", "رقم عقد إيجار", "رقم عقد ايجار", "رقم عقد الإيجار", "رقم عقد الايجار",
  "رقم إيجار", "رقم ايجار", "عقد إيجار", "عقد ايجار", "contract no", "contract number", "ejar", "ejar contract", "ejar no"];
