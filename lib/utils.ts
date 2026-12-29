export const sar = (n: number | null | undefined) => (Number(n) || 0).toLocaleString("en-US");

export function daysLeft(iso?: string | null): number | null {
  if (!iso) return null;
  // المرجع يوم الرياض لا يوم الخادم
  const [by, bm, bd] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).split("-").map(Number);
  /* (30 سبتمبر 2026) الفرق بالأيام التقويمية كلها بـUTC: كان التاريخ يُقرأ
     new Date("2026-10-01") = منتصف ليل UTC ويُطرح منه منتصف ليل محلي، فعلى جهاز
     بتوقيت الرياض يزيد 3 ساعات ويقرّبها ceil يومًا كاملًا — شهادة تنتهي اليوم
     تظهر «بقي يوم»، والمنتهية أمس تظهر «0» لا «انتهت». */
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso).trim());
  const target = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso).getTime();
  return Math.round((target - Date.UTC(by, bm - 1, bd)) / 86400000);
}

/**
 * رقم واتساب دولي من أي صيغة يكتبها المكتب.
 * حالتان كانتا تُنتجان رابطًا ميتًا يفتح واتساب على «رقم غير صحيح»:
 *  • الأرقام العربية (٠٥٠…) — replace(/\D/) يحذفها كلها فيخرج فارغًا.
 *  • البادئة الدولية 00966 — تُترك كما هي فيصير الرقم 9660966…
 * كلاهما شائع في ملفات المكاتب المستوردة من إكسل.
 */
export function waNumber(phone?: string | null): string {
  const latin = String(phone || "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  let p = latin.replace(/\D/g, "");
  if (!p) return "";
  if (p.startsWith("00")) p = p.slice(2);          // 00966… → 966…
  if (p.startsWith("966")) return p;
  if (p.startsWith("0")) return "966" + p.slice(1);
  if (p.length === 9) return "966" + p;
  return p;
}

/**
 * «عدد + يوم» بالعربية الصحيحة: يوم واحد · يومين · 3–10 أيام · 11–99 يومًا · 100 يوم.
 * كانت اللوحة تكتب «بعد 106 يوم» و«خلال 4 يومًا» — أول ما يقرؤه الزائر.
 * nominative: «يومان» بدل «يومين» حين يكون العدد مبتدأً أو فاعلًا («بقي يومان»).
 */
export function daysAr(n: number | null | undefined, nominative = false): string {
  const x = Math.abs(Math.round(Number(n) || 0));
  if (x === 1) return "يوم واحد";
  if (x === 2) return nominative ? "يومان" : "يومين";
  const r = x % 100;
  if (r >= 3 && r <= 10) return `${x} أيام`;
  if (r >= 11) return `${x} يومًا`;
  return `${x} يوم`;
}

/** «عدد + شهر»: شهر واحد · شهرين · 3–10 أشهر · 11–99 شهرًا · 100 شهر.
 *  كانت فاتورة الاشتراك تكتب «2 شهرًا» و«6 شهرًا». */
export function monthsAr(n: number | null | undefined): string {
  const x = Math.abs(Math.round(Number(n) || 0));
  if (x === 1) return "شهر واحد";
  if (x === 2) return "شهرين";
  const r = x % 100;
  if (r >= 3 && r <= 10) return `${x} أشهر`;
  if (r >= 11) return `${x} شهرًا`;
  return `${x} شهر`;
}

/**
 * «عدد + معدود» بالعربية الصحيحة لأي كلمة (30 سبتمبر 2026):
 * 1 → one («دفعة واحدة») · 2 → two («دفعتان») · 3–10 → «n few» («4 دفعات») · 11+ → «n many» («12 دفعة»).
 * كان التذكير الجماعي يكتب «4 دفعة». نسخة للعميل من arPlural في lib/reports.ts
 * (ذاك الملف يجرّ تبعيات الخادم فلا يُستورد في المتصفح).
 */
export function countAr(n: number | null | undefined, one: string, two: string, few: string, many = one): string {
  const x = Math.abs(Math.round(Number(n) || 0));
  if (x === 1) return one;
  if (x === 2) return two;
  const r = x % 100;
  if (r >= 3 && r <= 10) return `${x} ${few}`;
  return `${x} ${many}`;
}

/**
 * توحيد نص البحث (30 سبتمبر 2026): المكتب يكتب «٠٥٠…» والجوال مخزَّن «050…»،
 * ويكتب «مني» والاسم «منى»، و«فاطمه» والاسم «فاطمة»، و«احمد» والاسم «أحمد» —
 * فيقول البحث «لا نتائج» والمستأجر موجود. يُطبَّق على النص المبحوث وعلى المبحوث فيه معًا.
 */
export function normalizeSearch(v: unknown): string {
  return String(v ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[ً-ْٰـ]/g, "")   // التشكيل والتطويل
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * خلية CSV آمنة (30 سبتمبر 2026): نصّ يبدأ بـ = + - @ (أو Tab/CR) يقرؤه Excel
 * معادلةً — اسم مستأجر «=HYPERLINK(...)» يُصدَّر فينفّذ عند فتح الملف على جهاز
 * المالك. نسبقه بفاصلة علوية فيُعرض نصًّا. الأرقام الحقيقية (بما فيها السالبة) تبقى أرقامًا.
 */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  /* رقم جوال «+9665…» أو سالب «-250» أرقام لا معادلات — لا نشوّهها بفاصلة */
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function waLink(phone: string | undefined | null, text: string) {
  return `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
}

/**
 * فتح رابط خارجي — يعمل داخل تليجرام كما يعمل في المتصفح.
 *
 * حين تُفتح اللوحة كتطبيق مصغّر داخل تليجرام، يُعيد تليجرام ترميز الرابط
 * قبل تسليمه للنظام: فيصير %D8 مرة أخرى %25D8، وتصل رسالة واتساب مشوّهة
 * («%25D8%25A7%25D9…» بدل «السلام عليكم»). واجهة تليجرام نفسها تمرّره كما هو
 * فنستعملها عند وجودها، ونعود للسلوك العادي في المتصفح.
 */
export function openExternal(url: string) {
  const tg = (globalThis as any)?.Telegram?.WebApp;
  if (tg?.openLink) { try { tg.openLink(url); return; } catch { /* نكمل بالطريقة العادية */ } }
  if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer");
}

/** هل نحن داخل تطبيق تليجرام المصغّر؟ */
export const inTelegram = () => !!(globalThis as any)?.Telegram?.WebApp?.initData;

/**
 * «اليوم» بتوقيت الرياض دائمًا — لا بتوقيت الخادم ولا بتوقيت جهاز المستخدم.
 *
 * الخادم على Vercel يعمل بـUTC، والفارق ثلاث ساعات: بين منتصف الليل والثالثة
 * فجرًا بالرياض يكون الخادم ما زال في «أمس». فوحدة استحقّت الليلة تُحسب غدًا،
 * وملخّص التليجرام (يُرسل 3 فجرًا) يحمل تاريخ اليوم السابق. ومستخدم مسافر
 * خارج المملكة كان يرى حالات مختلفة عن زملائه في المكتب.
 * اليوم التجاري للمكتب هو يوم الرياض — فنثبّته لكل الحسابات.
 */
const RIYADH_FMT = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" })
  : null;

export const today = () => {
  if (RIYADH_FMT) return RIYADH_FMT.format(new Date());   // en-CA يعطي YYYY-MM-DD
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/**
 * تاريخ لحظةٍ ما بتوقيت الرياض (YYYY-MM-DD). خوادم Vercel تعمل بتوقيت غرينتش،
 * و toISOString().slice(0,10) يعطي تاريخ غرينتش دائمًا — فبين منتصف الليل و3
 * فجرًا بالرياض يظهر «أمس». كل تاريخ يومي يُعرض أو يُقارَن يمرّ من هنا.
 */
export const riyadhDate = (v: Date | string | number) => {
  const d = new Date(v);
  if (isNaN(d.getTime())) return "";
  if (RIYADH_FMT) return RIYADH_FMT.format(d);
  return d.toISOString().slice(0, 10);
};
/** بداية الشهر الحالي بتوقيت الرياض، كطابع زمني صالح للمقارنة في القاعدة */
export const riyadhMonthStartISO = () => `${today().slice(0, 7)}-01T00:00:00+03:00`;

/** بداية اليوم بتوقيت الرياض ككائن Date محلي — أساس كل مقارنات الاستحقاق */
export function riyadhToday(): Date {
  const [y, m, d] = today().split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export const WATHEQ_WA = "966550165210";

const DAY_AR = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
/** «20 نوفمبر 2026» من ISO — للشاشات؛ بلا منطقة زمنية تزحزح اليوم */
export function dayAr(v?: string | null): string {
  const s = String(v || "").slice(0, 10), d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) ? DAY_AR.format(d) : s;
}
