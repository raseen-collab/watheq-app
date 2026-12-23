// ============================================================
// وثيق — «هل غيّر هذا التعديل الشخص؟» (23 ديسمبر 2026)
//
// السبب: مكتب التميز نقل غرفة من «وصال» إلى صديقها «لقمان» بتعديل الاسم في السطر
// بدل «إنهاء العقد وإخلاء» ثم «🔑 تأجير جديد». السطر يحمل تاريخ العقد والمسدَّد
// والدفعات، فورث لقمان عقد وصال ودفعتها. ونفس الخطأ ممكن في اتحاد الملاك: تغيير
// اسم مالك باع وحدته بدل «نقل ملكية الوحدة» فيرث المشتري ديون البائع.
//
// هذه الدوال نقية (تُختبر وحدها): تفرّق بين تصحيح إملاء أو إكمال اسم لنفس الشخص،
// وبين شخص آخر. لا تمنع شيئًا — النافذة تسأل والمكتب يقرّر.
// ============================================================
import { nameMatchKey } from "./owner-account";

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const toLatinDigits = (s: string) => s.replace(/[٠-٩]/g, (c) => String(ARABIC_DIGITS.indexOf(c)));

/** «بن/ابن/بنت» لا تميّز شخصًا: «سعد بن علي» = «سعد علي» */
const NASAB = new Set(["بن", "ابن", "بنت"]);

/** كلمات الاسم بعد التوحيد (ة/ه، ى/ي، الهمزات، التشكيل) بلا الفواصل والرموز */
function nameTokens(name: string | null | undefined): string[] {
  return nameMatchKey(name)
    .replace(/[\/\\|,،()\[\]\-_.:؛]+/g, " ")
    /* «عبد الله» = «عبدالله»، «أبو بكر» = «أبوبكر»: الكتابتان شائعتان لنفس الاسم */
    .replace(/(^|\s)(عبد|ابو|بو)\s+(?=\S)/g, "$1$2")
    .split(" ")
    .map((w) => w.replace(/^ال(?=..)/, "")) // «الحربي» = «حربي» عند المقارنة فقط
    .filter((w) => w.length >= 2 && !NASAB.has(w));
}

/**
 * نفس الشخص؟ — نعم إذا:
 *  • تطابق الاسمان بعد التوحيد (عائشة/عائشه، أحمد/احمد)، أو
 *  • كل كلمات الاسم الأقصر موجودة في الأطول (إكمال: «عبدالغنى» ← «محل مكيفات / عبدالغنى»،
 *    «وصال» ← «وصال احمد ربيع»).
 * اسم فارغ قبل أو بعد = لا حكم (true): أول إدخال أو حذف ليس «شخصًا آخر».
 */
export function sameName(before: string | null | undefined, after: string | null | undefined): boolean {
  const a = nameTokens(before), b = nameTokens(after);
  if (!a.length || !b.length) return true;
  if (a.join("") === b.join("")) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  /* (محاكاة 24 ديسمبر) الاسم الأول يجب أن يبقى: «محمد العتيبي» ← «فهد محمد العتيبي» ابنه لا هو —
     والبيع للابن هو بالضبط الحالة التي يرث فيها المشتري دين البائع. إكمال الاسم بعد الأول يبقى «نفسه». */
  if (short[0] !== long[0]) return false;
  const pool = new Set(long);
  return short.every((w) => pool.has(w));
}

/** رقم هوية/إقامة بعد التوحيد (أرقام لاتينية بلا فواصل) */
export const idKey = (v: string | null | undefined) => toLatinDigits(String(v || "")).replace(/\D+/g, "");

/** تغيّر رقم الهوية من رقم إلى رقم آخر (لا يُعدّ: أول إدخال، أو حذفه، أو إكمال خانات ناقصة) */
export function idChanged(before: string | null | undefined, after: string | null | undefined): boolean {
  const a = idKey(before), b = idKey(after);
  if (a.length < 8 || b.length < 8) return false;
  return a !== b;
}

/** تغيّر الشخص: اسم لشخص آخر، أو هوية مختلفة */
export function personChanged(
  before: { name?: string | null; national_id?: string | null },
  after: { name?: string | null; national_id?: string | null },
): boolean {
  return !sameName(before.name, after.name) || idChanged(before.national_id, after.national_id);
}

/** رقم الوحدة للمقارنة: «شقة 5» = «5» = «٥» */
export const unitKey = (x: string | null | undefined) =>
  toLatinDigits(String(x || ""))
    .replace(/^(شقة|شقه|محل|معرض|مكتب|فيلا|دور|غرفة|غرفه|وحدة|وحده|مستودع)\s*/u, "")
    .replace(/[\s\-_.#]+/g, "").toLowerCase();

/** تغيّر رقم الوحدة فعلًا (لا مجرد «شقة 5» ← «5») */
export const unitChanged = (before: string | null | undefined, after: string | null | undefined) =>
  !!unitKey(before) && !!unitKey(after) && unitKey(before) !== unitKey(after);

/** «دفعة مسجّلة» بالعدد العربي الصحيح: دفعة واحدة · دفعتان · 3–10 دفعات · 11+ دفعة */
export const paysAr = (n: number) =>
  n === 1 ? "دفعة مسجّلة واحدة" : n === 2 ? "دفعتان مسجّلتان" : n >= 3 && n <= 10 ? `${n} دفعات مسجّلة` : `${n} دفعة مسجّلة`;
