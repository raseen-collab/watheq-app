// ============================================================
// محرّك العقود — يستنتج كل شيء من: تاريخ البداية + الدورة + القيمة
// (v7) يدعم السداد الجزئي: partial_amount = مبلغ مدفوع على الدفعة الحالية
// ============================================================

/** تقريب لمنزلتين — قاعدة العرض والحساب في كل المبالغ */
const r2 = (n: number) => Math.round(n * 100) / 100;
/** (تدقيق الجزء 2 #4) ضريبة مبلغ «غير شامل» بالهللات الصحيحة — معادلة واحدة لكل المستندات.
 *  كانت ثلاث صيغ (base×rate/100، amount×rate/100، gross×(rate/100)) تختلف هللة في حالات كثيرة:
 *  أتعاب 1,137.10 ← 170.57 في التقرير و170.56 في التصدير */
export const vatOnAmount = (amount: number, rate: number) => Math.round(Math.round((Number(amount) || 0) * 100) * (Number(rate) || 0) / 100) / 100;

/**
 * «اليوم» بتوقيت الرياض — لا بتوقيت خادم Vercel (UTC) ولا جهاز المستخدم.
 * بدونه تختلف حالة الوحدة بين منتصف الليل والثالثة فجرًا، وبين موظف في
 * المكتب وآخر مسافر. اليوم التجاري واحد للجميع.
 */
/* (5 ديسمبر 2026) «خلال 4 أيام» لا «خلال 4 يوم» */
import { daysAr } from "./utils";

const RIYADH_DAY = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" })
  : null;
function riyadhNow(): Date {
  if (!RIYADH_DAY) return new Date();
  const [y, m, d] = RIYADH_DAY.format(new Date()).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/* «كل 4 أشهر» (ثلث سنوي) — 3 دفعات في السنة. دورة شائعة في العقود
   السعودية وكانت ناقصة: من عنده عقد بثلاث دفعات كان يضطر لاختيار
   «كل 3 أشهر» فينزاح جدوله شهرًا عن كل دفعة. */
/** الدورات الثابتة، أو مخصصة «كل N أشهر» بالصيغة m<N> (m5 = كل 5 أشهر) — طلب مكتب الأولى 22 نوفمبر 2026 */
export type Frequency = "daily" | "weekly" | "monthly" | "bimonthly" | "quarterly" | "trimester" | "semiannual" | "annual" | `m${number}`;

/** أشهر الدورة المخصصة m<N> (1–24)، وإلا null */
export function customMonths(f?: string | null): number | null {
  const m = /^m(\d{1,2})$/.exec(String(f || ""));
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 24 ? n : null;
}
const STD_MONTHS: Record<string, number> = { monthly: 1, bimonthly: 2, quarterly: 3, trimester: 4, semiannual: 6, annual: 12 };
/** طول الدورة بالأشهر (null لليومي والأسبوعي) */
export function freqMonths(f?: string | null): number | null {
  if (f && STD_MONTHS[f]) return STD_MONTHS[f];
  return customMonths(f);
}
/** الدورة المخصصة ذات الأشهر الموافقة لدورة ثابتة تُطبَّع إليها (m3 → quarterly) */
export function normalizeFreq(f?: string | null): Frequency {
  const n = customMonths(f);
  if (n) { const std = Object.keys(STD_MONTHS).find((k) => STD_MONTHS[k] === n); return (std || f) as Frequency; }
  return isValidFreq(f) ? (f as Frequency) : "monthly";
}
export const isValidFreq = (f?: string | null): boolean => f === "daily" || f === "weekly" || !!freqMonths(f);
const arMonths = (n: number) => n === 1 ? "شهر" : n === 2 ? "شهرين" : n <= 10 ? `${n} أشهر` : `${n} شهرًا`;

export const FREQUENCIES: { value: Frequency; label: string; short: string }[] = [
  { value: "daily",      label: "يومي",        short: "يوم" },
  { value: "weekly",     label: "أسبوعي",      short: "أسبوع" },
  { value: "monthly",    label: "شهري",        short: "شهر" },
  { value: "bimonthly",  label: "كل شهرين",    short: "شهرين" },
  { value: "quarterly",  label: "كل 3 أشهر",   short: "3 أشهر" },
  { value: "trimester",  label: "كل 4 أشهر",   short: "4 أشهر" },
  { value: "semiannual", label: "كل 6 أشهر",   short: "6 أشهر" },
  { value: "annual",     label: "سنوي",        short: "سنة" },
];

export const freqLabel = (f?: string | null) => {
  const n = customMonths(f);
  return n ? `كل ${arMonths(n)}` : FREQUENCIES.find((x) => x.value === f)?.label ?? "شهري";
};
export const freqShort = (f?: string | null) => {
  const n = customMonths(f);
  return n ? arMonths(n) : FREQUENCIES.find((x) => x.value === f)?.short ?? "شهر";
};

/** عدد الفترات في السنة — لحساب المدة الافتراضية للعقد. المخصصة: أقرب عدد صحيح (كل 5 أشهر ≈ 2 في السنة) */
export function periodsPerYear(f?: string | null): number {
  if (f === "daily") return 365;
  if (f === "weekly") return 52;
  const m = freqMonths(f) || 1;
  return Math.max(1, Math.round(12 / m));
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * 🕐 قراءة تاريخ مخزّن (YYYY-MM-DD) كتاريخ **محلي** لا عالمي.
 *
 * `new Date("2026-03-05")` يُفسَّر منتصف ليل UTC؛ وفي توقيت الرياض (+3)
 * يصير ذلك 03:00 صباح 5 مارس محليًّا، فإذا أعيد إلى نص بـtoISOString
 * عاد **4 مارس** — يوم كامل قبل الحقيقة. كان هذا يزيح كل تاريخ في
 * كل مستند بيوم واحد لكل مستخدم شرق غرينتش.
 */
export function parseDate(v: string | Date): Date {
  if (v instanceof Date) return startOfDay(v);
  /* المسافات الزائدة: تاريخ من إكسل أو CSV يحمل مسافة بادئة كثيرًا، وكان
     النمط المُثبَّت في البداية يفشل معها فيسقط إلى «اليوم» — فتظهر الوحدة
     «منتظمة» وعليها دفعات. المسافة ليست فسادًا، والتشذيب يحلّها. */
  const raw = String(v ?? "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(raw);
  return isNaN(d.getTime()) ? startOfDay(riyadhNow()) : startOfDay(d);
}

/**
 * (30 سبتمبر 2026) قراءة صارمة لتاريخ YYYY-MM-DD: تاريخ حقيقي أو null.
 * parseDate تُسقط النص الذي لا يُفهم إلى «اليوم» — مقبول للعرض، خطِر للمال:
 * تاريخ إخلاء مكتوب «15/07/2026» كان يصير NaN فتُصفَّر متأخرات المستأجر السابق.
 */
export function strictDate(v?: string | Date | null): Date | null {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : startOfDay(v);
  const s = String(v ?? "").trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const dt = new Date(y, mo, d);
  return dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d && y >= 1900 && y <= 2100 ? dt : null;
}

/** كتابة تاريخ بمكوّناته المحلية — البديل الآمن عن toISOString().slice(0,10) */
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type ContractCalendar = "gregorian" | "hijri";

/**
 * الدورة الهجرية: عقد يُكتب «كل 6 أشهر» بالهجري تكون أقساطه 1447/03/15 ثم
 * 1447/09/15 — أي 177 يومًا لا 182. حسابها بالأشهر الميلادية يزحف 3–5 أيام
 * في كل قسط، فيرى المكتب استحقاقًا لا يطابق عقده. هنا نضيف الأشهر بالتقويم
 * الهجري (أم القرى) ونحوّل، مع قصّ اليوم 30 إلى 29 في الأشهر القصيرة.
 */
const H_FMT = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" })
  : null;
/**
 * ذاكرة التحويل الهجري.
 *
 * كل استدعاء لـ Intl.formatToParts مكلف، وحساب حالة عقد هجري واحد كان
 * يستدعيه مئات المرات (بحث ±60 يومًا لكل دفعة) — 4.5ms للوحدة الواحدة،
 * أي نصف ثانية لمكتب فيه 200 عقد هجري في كل إعادة رسم. التخزين المؤقّت
 * يجعلها 0.04ms كالميلادي تمامًا، والنتيجة نفسها حرفيًّا.
 */
const H_CACHE = new Map<string, { y: number; m: number; d: number } | null>();
const G_CACHE = new Map<string, string>();
const CACHE_CAP = 20000;
function cachePut<K, V>(m: Map<K, V>, k: K, v: V) {
  if (m.size >= CACHE_CAP) m.clear();   // مسح كامل أبسط من LRU وكافٍ هنا
  m.set(k, v);
  return v;
}

function toH(d: Date): { y: number; m: number; d: number } | null {
  if (!H_FMT) return null;
  const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const hit = H_CACHE.get(key);
  if (hit !== undefined) return hit;
  const parts = H_FMT.formatToParts(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)));
  const g = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const y = g("year"), m = g("month"), dd = g("day");
  return cachePut(H_CACHE, key, y && m && dd ? { y, m, d: dd } : null);
}
function fromH(y: number, m: number, d: number): Date | null {
  if (!H_FMT) return null;
  const key = `${y}-${m}-${d}`;
  const hit = G_CACHE.get(key);
  if (hit !== undefined) return hit ? new Date(hit + "T00:00:00") : null;

  const approx = Date.UTC(1882, 10, 12) + ((y - 1300) * 354.367 + (m - 1) * 29.53 + (d - 1)) * 86400000;
  const localOf = (ms: number) => { const c = new Date(ms); return new Date(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()); };
  /* تقارب موجَّه: نقفز بفارق الأيام المقدَّر بدل المسح يومًا بيوم، فيكفي
     ثلاث محاولات بدل 121 — ثم مسح ضيّق ±3 أيام لضبط الحافة. */
  let ms = approx;
  for (let i = 0; i < 4; i++) {
    const h = toH(localOf(ms));
    if (!h) break;
    if (h.y === y && h.m === m && h.d === d) { const r = localOf(ms); cachePut(G_CACHE, key, isoDate(r)); return r; }
    const diffMonths = (y * 12 + m) - (h.y * 12 + h.m);
    const diffDays = diffMonths * 29.53 + (d - h.d);
    if (!diffDays) break;
    ms += Math.round(diffDays) * 86400000;
  }
  for (let off = -3; off <= 3; off++) {
    const local = localOf(ms + off * 86400000);
    const h = toH(local);
    if (h && h.y === y && h.m === m && h.d === d) { cachePut(G_CACHE, key, isoDate(local)); return local; }
  }
  cachePut(G_CACHE, key, "");
  return null;
}
function addHijriMonths(date: Date, months: number, anchorDay?: number | null): Date {
  const h = toH(date);
  if (!h) return date;
  const total = (h.y * 12 + (h.m - 1)) + months;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  const want = Math.min(30, Math.max(1, Number(anchorDay) || h.d));
  // اليوم المطلوب، وإن لم يوجد في الشهر (30 في شهر عدّته 29) فالأقرب قبله
  for (const d of [want, 29, 28].filter((x, i, a) => x <= want && a.indexOf(x) === i)) {
    const r = fromH(y, m, d);
    if (r) return r;
  }
  return date;
}

/** إضافة (n) فترة إلى تاريخ — يراعي اختلاف أطوال الأشهر، وبالهجري إن كان العقد هجريًّا */
export function addPeriods(date: Date, freq: Frequency, n: number, anchorDay?: number | null, cal?: ContractCalendar | null): Date {
  /* (محاكاة 10 ديسمبر) نموذج العقد يمرّر العدد نصًّا: «10 + "5"» = 105 يومًا في اليومي */
  n = Number(n) || 0;
  const d = new Date(date.getTime());
  if (cal === "hijri" && freq !== "daily" && freq !== "weekly") {
    const months = freqMonths(freq) || 1;
    /* يوم المرساة الميلادي (7 في 2025-09-07) لا معنى له في الهجري — اليوم الهجري
       للتاريخ نفسه (15 في 1447/03/15) هو المرساة. كان هذا يزحف الاستحقاق 8 أيام. */
    return n === 0 ? d : addHijriMonths(d, months * n, null);
  }
  switch (freq) {
    case "daily":  d.setDate(d.getDate() + n); break;
    case "weekly": d.setDate(d.getDate() + n * 7); break;
    default: {
      const months = freqMonths(freq) || 1;
      // المرساة تمنع «زحف التواريخ»: عقد يبدأ 31 يناير يُقصّ إلى 28 فبراير،
      // فلولا المرساة لبقي يوم السداد 28 في كل الفترات التالية وعند كل تجديد.
      const anchor = Number(anchorDay) || 0;
      const targetDay = anchor >= 1 && anchor <= 31 ? anchor : d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + months * n);
      // تثبيت اليوم مع مراعاة الأشهر القصيرة (31 → 30/28)
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(targetDay, lastDay));
    }
  }
  return d;
}

/** كم فترة حان استحقاقها منذ بداية العقد حتى اليوم */
export function periodsElapsed(
  startISO: string | null | undefined, freq: Frequency, asOf?: Date, anchorDay?: number | null, cal?: ContractCalendar | null
): number {
  if (!startISO) return 0;
  const start = parseDate(startISO);
  const today = startOfDay(asOf || riyadhNow());
  if (today < start) return 0;
  let n = 0;
  /* الدفعة تُعدّ متأخرة من اليوم التالي لاستحقاقها، لا في يوم الاستحقاق
     نفسه — للمستأجر يومه كاملًا ليسدّد. (كانت تُعدّ متأخرة صباح يوم الاستحقاق،
     فيرى المكتب «متأخر» قبل أن يتأخر أحد.) فترة السماح تُضاف فوق ذلك. */
  while (addPeriods(start, freq, n, anchorDay, cal) < today && n < 5000) n++;
  return n;
}

/**
 * الدخل المتوقع خلال اثني عشر شهرًا قادمة — لا «الإيجار مضروبًا في دفعات السنة».
 *
 * الحساب القديم يفترض أن كل عقد يدوم سنة: عقد ثلاثة أشهر بتسعة آلاف كان
 * يُعرض 36,000 (أربعة أضعاف)، وعقد ستة أشهر ضِعفين. ومع المدد المرنة التي
 * أضفناها صار الخطأ شائعًا.
 *
 * الصحيح: نجمع الدفعات المجدولة فعلًا التي تقع في السنة القادمة — فينتهي
 * العقد القصير عند نهايته، والطويل يُحسب سنةً فقط، والشاغرة بصفر.
 */
export function expectedNext12(t: {
  rent_amount?: number | null; payment_frequency?: string | null;
  contract_start?: string | null; contract_periods?: number | null; paid_periods?: number | null;
  status?: string | null; calendar?: string | null; billing_anchor_day?: number | null; first_due?: string | null;
}): number {
  if (isVacant(t)) return 0;
  const rent = Number(t.rent_amount) || 0;
  if (rent <= 0) return 0;
  const sched = buildSchedule(t);
  if (!sched.length) return 0;
  const from = riyadhNow();
  const to = new Date(from); to.setFullYear(to.getFullYear() + 1);
  const inWindow = sched.filter((x) => {
    const d = parseDate(x.date);
    return d >= from && d < to;
  }).length;
  /* عقد ينتهي قبل سنة: ما بقي من دفعاته فقط. وعقد بدأ قبل سنوات ولم يُجدَّد:
     صفر — لأن جدوله انتهى، وهذا صحيح لا نقص. */
  return r2(inWindow * rent);
}

/** المدة الافتراضية للعقد: سنة واحدة بعدد فترات الدورة */
export const defaultTermPeriods = (freq: Frequency) => periodsPerYear(freq);

/** تاريخ نهاية العقد المستنتج (إن لم يُدخل يدويًّا) */
export function derivedEndDate(
  startISO: string, freq: Frequency, periods?: number | null, anchorDay?: number | null, cal?: ContractCalendar | null
): string {
  const n = periods && periods > 0 ? periods : defaultTermPeriods(freq);
  return isoDate(addPeriods(parseDate(startISO), freq, n, anchorDay, cal));
}

/** يوم المرساة: المحفوظ، وإلا يوم بداية العقد */
export const anchorOf = (t: { billing_anchor_day?: number | null; contract_start?: string | null; first_due?: string | null }) =>
  Number(t?.billing_anchor_day) || (t?.first_due ? parseDate(t.first_due).getDate() : t?.contract_start ? parseDate(t.contract_start).getDate() : null);

/**
 * (30 سبتمبر 2026) «أول استحقاق» يختلف عن بداية العقد؟ — مصدر واحد للتنبيه في
 * النموذج والرفع وفحص البيانات. مكتبان كتبا فيه تاريخًا خاطئًا لمستأجر يدفع يوم
 * بداية العقد (١٢←٢٣، ٢٣←٢٩، و٣ أغسطس ٢٠٢٦ ← ٢٥ يونيو ٢٠٢٧)، فانزاح يوم الدفع
 * الشهري كله. null = لا اختلاف أو لا تاريخ.
 */
export function firstDueGap(start?: string | null, firstDue?: string | null):
  { days: number; startDay: number; dueDay: number; months: number } | null {
  if (!start || !firstDue || String(start).slice(0, 10) === String(firstDue).slice(0, 10)) return null;
  const s = parseDate(String(start)), f = parseDate(String(firstDue));
  if (isNaN(s.getTime()) || isNaN(f.getTime())) return null;
  const days = Math.round((f.getTime() - s.getTime()) / 86400000);
  const months = (f.getFullYear() - s.getFullYear()) * 12 + (f.getMonth() - s.getMonth());
  return { days, startDay: s.getDate(), dueDay: f.getDate(), months };
}

/**
 * بداية جدول الدفعات: أول استحقاق إن حُدّد (العقد يبدأ 1/1 والدفعة الأولى
 * 5/1)، وإلا بداية العقد. كل الدفعات التالية تُعدّ منها.
 */
export const scheduleStart = (t: { contract_start?: string | null; first_due?: string | null }) =>
  t?.first_due || t?.contract_start || null;

/** هل الوحدة شاغرة (أُخليت)؟ */
export const isVacant = (t: { status?: string | null }) => String(t?.status || "active") === "vacated";

export type ContractState = {
  due: number;            // فترات حان استحقاقها
  paid: number;           // فترات مسدّدة بالكامل
  unpaid: number;         // فترات غير مسدّدة (متأخرة)
  amountDue: number;      // المبلغ المتأخر بعد خصم السداد الجزئي
  grossDue: number;       // المبلغ المتأخر قبل خصم الجزئي
  partial: number;        // المبلغ المدفوع جزئيًّا على الدفعة الحالية
  hasPartial: boolean;    // هل يوجد سداد جزئي فعلي؟
  partialPct: number;     // نسبة اكتمال الدفعة الحالية (٪)
  nextDueDate: string | null;  // أقدم دفعة غير مسدَّدة — لا يتغيّر (يعتمد عليه البوت والتقارير)
  /**
   * الدفعة القادمة فعلًا: أول استحقاق في الجدول لم يحلّ بعد.
   * يختلف عن nextDueDate حين يوجد متأخر — فذاك في الماضي وهذا في المستقبل.
   * العرض كان يضع nextDueDate تحت عنوان «الاستحقاق القادم»، فمستأجر عليه
   * متبقٍ من دفعة سابقة يظهر «قادمه» تاريخًا مضى، والقادم الحقيقي مخفي.
   */
  upcomingDate: string | null;
  daysToUpcoming: number | null;
  daysToNextDue: number | null;
  endDate: string | null;
  daysToEnd: number | null;
  status: "late" | "soon" | "ok";  // أحمر / أصفر / أخضر — لم يتغيّر (يعتمد عليه البوت)
  statusLabel: string;
  /** داخل نافذة «قريب»: near = قريب، due = مستحق (النافذة الأقرب)، today = يستحق اليوم */
  soonTier: "near" | "due" | "today" | null;
  /** العقد ينتهي خلال نافذة «تنتهي قريبًا» التي يحددها المكتب */
  expiringSoon: boolean;
  /** الوحدة مُخلاة: لا استحقاق قادم ولا تجديد؛ وما بقي من مبلغ فهو متأخرات المستأجر السابق */
  vacant: boolean;
  /** بيانات العقد ناقصة (لا تاريخ بداية) — لا يمكن حساب أي استحقاق */
  incomplete: boolean;
  /** متأخرات بقيت على مستأجر أخلى الوحدة — تُتابَع كدين لا كتذكير إيجار */
  legacyArrears: number;
  /** دين مرحَّل من عقد سابق أو مستأجر سابق — خارج دفعات العقد الجاري */
  carriedDebt: number;
  /** كل ما على الوحدة: مستحق العقد الجاري + الدين المرحَّل */
  totalOwed: number;
  /** سدّد كل دفعات العقد — لا استحقاق قادم قبل انتهائه، والقادم يكون مع التجديد */
  fullyPaid: boolean;
  inGrace: boolean;        // مرّ الاستحقاق لكن ضمن فترة السماح — لا يُعدّ متأخرًا
  graceDaysLeft: number;   // كم يومًا تبقّى من السماح
  progress: number;       // نسبة إنجاز العقد (٪)
};

const daysBetween = (a: Date, b: Date) =>
  Math.ceil((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86400000);

/**
 * الحالة الكاملة للعقد — مستنتجة بالكامل.
 * كل ما يحتاجه: تاريخ البداية + الدورة + القيمة + عدد الفترات المسدّدة + السداد الجزئي.
 */
/**
 * (24 نوفمبر 2026) القسط الأخير المختلف — عقود إيجار تقسّم الإجمالي على أقساط
 * متساوية مقرَّبة ويأخذ الأخير الكسر: 20,000 سنويًّا شهريًّا = 1,667 × 11 + 1,663.
 * last_installment فارغ = كل الأقساط بقيمة rent_amount (السلوك السابق كما هو).
 * يُطبَّق فقط حين تكون مدة العقد معروفة (contract_periods > 1).
 */
export function lastInstallmentOf(t: { rent_amount?: number | string | null; contract_periods?: number | null; last_installment?: number | string | null }): number | null {
  const v = Number(t.last_installment);
  const n = Number(t.contract_periods) || 0;
  const rent = Number(t.rent_amount) || 0;
  if (!(v > 0) || n < 2 || rent <= 0 || Math.abs(v - rent) < 0.005) return null;
  return Math.round(v * 100) / 100;
}
/** قيمة القسط رقم i (يبدأ من 0) */
export function installmentAt(t: { rent_amount?: number | string | null; contract_periods?: number | null; last_installment?: number | string | null }, i: number): number {
  const rent = Number(t.rent_amount) || 0;
  const last = lastInstallmentOf(t);
  return last !== null && i === (Number(t.contract_periods) || 0) - 1 ? last : rent;
}
/** مجموع أول n قسطًا */
export function installmentsSum(t: { rent_amount?: number | string | null; contract_periods?: number | null; last_installment?: number | string | null }, n: number): number {
  const rent = Number(t.rent_amount) || 0;
  const k = Math.max(0, Math.floor(Number(n) || 0));
  const last = lastInstallmentOf(t);
  const total = Number(t.contract_periods) || 0;
  return Math.round((k * rent + (last !== null && k >= total ? last - rent : 0)) * 100) / 100;
}
/**
 * (9 ديسمبر 2026 — تدقيق الذمم R1/R3/R4) المستحق القادم بوحدة التسجيل (قبل الضريبة المضافة):
 * قيمة القسط الجاري — بقيمة القسط الأخير إن كان هو — ناقص ما سُدِّد منه جزئيًّا.
 * كانت ست نسخ متفرّقة تحسب «الإيجار − الجزئي» فتطلب 1,667 حيث القسط الأخير 796.
 * نفس صيغة نافذة «💰 تسجيل دفعة» حرفيًّا (installmentAt − partial).
 */
export function nextInstallmentDue(t: { rent_amount?: number | string | null; contract_periods?: number | null; last_installment?: number | string | null; paid_periods?: number | null; partial_amount?: number | string | null }): number {
  const rent = Number(t.rent_amount) || 0;
  if (rent <= 0) return 0;
  const cur = installmentAt(t, Math.max(0, Number(t.paid_periods) || 0));
  const part = Math.max(0, Math.min(cur, Number(t.partial_amount) || 0));
  return Math.round((cur - part) * 100) / 100;
}

/** المسدَّد من العقد بالمال: الأقساط المسدَّدة كاملة + الجزئي */
export function paidValue(t: { rent_amount?: number | string | null; contract_periods?: number | null; last_installment?: number | string | null; paid_periods?: number | null; partial_amount?: number | string | null }): number {
  return Math.round((installmentsSum(t, Math.max(0, Number(t.paid_periods) || 0)) + Math.max(0, Number(t.partial_amount) || 0)) * 100) / 100;
}

export function contractState(t: {
  contract_start?: string | null;
  contract_end?: string | null;
  payment_frequency?: string | null;
  rent_amount?: number | null;
  paid_periods?: number | null;
  contract_periods?: number | null;
  partial_amount?: number | null;
  billing_anchor_day?: number | null;
  status?: string | null;
  move_out_date?: string | null;
  calendar?: string | null; first_due?: string | null; carried_debt?: number | null;
  /** (schema-v79) الوحدة ضمن عقد وحدة أخرى: المبلغ والدفعات على الرئيسية */
  covered_by?: string | null;
  /** (schema-v101) القسط الأخير المختلف */
  last_installment?: number | null;
}, opts: { graceDays?: number | null; soonDays?: number | null; imminentDays?: number | null; expiringDays?: number | null } = {}): ContractState {
  const anchor = anchorOf(t);
  // الوحدة المُخلاة تتوقّف عن تراكم المتأخرات من تاريخ الإخلاء — لا تبقى "متأخرة" للأبد
  /* (30 سبتمبر 2026) تاريخ الإخلاء يُقرأ صارمًا: «15/07/2026» كان يُعطي NaN فتُحسب
     متأخرات السابق صفرًا وتُؤرشف الوحدة بلا دين. التاريخ المفقود أو غير الصالح
     «بيانات ناقصة»، والاحتساب يقف عند آخر تاريخ معروف (نهاية العقد) لا يُصفَّر. */
  const moveOut = isVacant(t) ? strictDate(t.move_out_date) : null;
  const vacated = isVacant(t) && !!moveOut;
  const moveOutBad = isVacant(t) && !moveOut;
  /* مهلة السماح تؤخّر وصف الساكن «متأخرًا» — لا تُسقط القسط عمّن غادر.
     كانت تُطبَّق على المُخلي أيضًا: من خرج بعد 3 أيام من حلول قسطه وسماح
     العقار 5 يُؤرشَف بلا ذلك القسط، فيضيع من الدفاتر. (دراسة 685 احتمالًا
     موسّعة: 49 مستأجرًا مُخليًا، كل فرق = أقساط حلّت في المهلة قبل الخروج.) */
  const grace = isVacant(t) ? 0 : Math.max(0, Math.min(30, Number(opts.graceDays) || 0));
  // نافذة «يستحق قريبًا» — يختارها كل مكتب (افتراضيًّا 7 أيام)
  const soon = Math.max(1, Math.min(60, Number(opts.soonDays) || 10));
  // «مستحق»: نافذة أقرب داخل «قريب» — إن ضُبطت أكبر من «قريب» تُقصّ إليها
  const imminent = Math.min(soon, Math.max(1, Number(opts.imminentDays) || 5));
  const cal = (t.calendar === "hijri" ? "hijri" : "gregorian") as ContractCalendar;
  const freq = (t.payment_frequency || "monthly") as Frequency;
  const rent = Number(t.rent_amount) || 0;
  const paid = Math.max(0, Number(t.paid_periods) || 0);
  /* السداد الجزئي لا يتجاوز قيمة الدفعة الجارية. (تدقيق R6) السقف قيمة القسط الجاري لا الإيجار:
     قسط أخير أكبر (1,674) سُدِّد منه 1,670 كان يُقصّ إلى 1,666 فيظهر المتبقي 8 بدل 4 */
  const curInstallment = installmentAt({ ...t, contract_periods: t.contract_periods && t.contract_periods > 0 ? t.contract_periods : defaultTermPeriods(freq) }, paid);
  const partial = Math.min(Math.max(0, Number(t.partial_amount) || 0), curInstallment || rent || Infinity);
  /* (مراجعة 29 سبتمبر 2026) كان new Date(): على خادم Vercel (UTC) بين منتصف الليل
     والثالثة فجرًا بالرياض يكون «اليوم» أمسًا، بينما عدّ الدفعات المستحقة أدناه
     يستعمل riyadhNow — فتظهر «يستحق اليوم» في تليجرام لدفعة تأخرت يومًا. */
  const today = riyadhNow();

  /* (13 نوفمبر 2026) وحدة ضمن عقد وحدة أخرى: لا مبلغ عليها ولا دفعات — المال كله
     على الوحدة الرئيسية. ليست «ناقصة» (إيجارها صفر عمدًا) ولا «متأخرة» أبدًا. */
  if (t.covered_by && !isVacant(t)) {
    const endD = t.contract_end || null;
    return {
      due: 0, paid: 0, unpaid: 0, amountDue: 0, grossDue: 0, partial: 0, hasPartial: false, partialPct: 0, fullyPaid: false,
      soonTier: null, expiringSoon: false, vacant: false, legacyArrears: 0, carriedDebt: 0, totalOwed: 0,
      nextDueDate: null, daysToNextDue: null, upcomingDate: null, daysToUpcoming: null,
      endDate: endD, daysToEnd: null, // التجديد والانتهاء يُتابَعان على الرئيسية
      status: "ok", incomplete: false, progress: 0, statusLabel: "ضمن عقد وحدة أخرى",
      inGrace: false, graceDaysLeft: 0,
    };
  }

  /**
   * «بيانات ناقصة» تشمل كل ما يمنع حسابًا موثوقًا — لا غياب التاريخ وحده.
   *
   * اختبار البيانات القذرة أظهر أن سبعة أنماط عطب كانت تُعرض «منتظم» أخضر:
   * تاريخ نصّي لا يُفهم (١٥/٣/٢٠٢٦) فيُستبدل باليوم فيبدو العقد جديدًا،
   * وتاريخ مستحيل (2026-02-31) ينزلق لمارس، وإيجار صفر أو سالب فلا يُحتسب
   * له مستحق. في كل هذه الوحدة خارج المتابعة بينما المكتب يراها سليمة.
   */
  const startTxt = String(t.contract_start ?? "").trim().slice(0, 10);   /* التشذيب أولًا: المسافة لا تُبطل تاريخًا صحيحًا، والقصّ يقبل صيغة datetime */
  const startY = Number(startTxt.slice(0, 4)) || 0;
  const startOk = /^\d{4}-\d{2}-\d{2}$/.test(startTxt) && (() => {
    const [y, m, d] = startTxt.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  })() && startY >= 1900 && startY <= 2100;
  const rentOk = Number(t.rent_amount) > 0;
  /* دورة سداد غير معروفة تكسر جدول الدفعات كله: الافتراضي «شهري» قد يخالف
     عقدًا نصف سنوي فتخرج كل التواريخ غلطًا — وهذا نقص لا افتراض آمن. */
  const freqOk = !t.payment_frequency || isValidFreq(t.payment_frequency);
  /* الشاغرة بلا عقد ليست «ناقصة» بل شاغرة عمدًا: مكتب يُدخل عمارة جديدة
     نصفها فارغ يسجّل شواغره قبل أن يؤجّرها، ولا معنى لتاريخ بداية لها.
     أما الشاغرة التي كان لها عقد فتاريخها موجود ويبقى للسجل. */
  const vacantNoContract = isVacant(t) && !t.contract_start;
  if (vacantNoContract || !t.contract_start || !startOk || !freqOk || (!isVacant(t) && !rentOk)) {
    return {
      due: 0, paid, unpaid: 0, amountDue: 0, grossDue: 0, partial, hasPartial: partial > 0, fullyPaid: false, soonTier: null, expiringSoon: false, vacant: isVacant(t), legacyArrears: 0, carriedDebt: Math.max(0, Number(t.carried_debt) || 0), totalOwed: Math.max(0, Number(t.carried_debt) || 0),
      partialPct: rent ? Math.round((partial / rent) * 100) : 0,
      nextDueDate: null, daysToNextDue: null, upcomingDate: null, daysToUpcoming: null,
      endDate: t.contract_end || null,
      daysToEnd: t.contract_end ? daysBetween(new Date(t.contract_end), today) : null,
      status: "ok", incomplete: !vacantNoContract, progress: 0,
      statusLabel: vacantNoContract ? "شاغرة"
        : !t.contract_start ? "بيانات ناقصة — لا تاريخ بداية"
        : !startOk ? `بيانات ناقصة — تاريخ بداية غير صحيح (${startTxt || "—"})`
        : !freqOk ? `بيانات ناقصة — دورة سداد غير معروفة (${t.payment_frequency})`
        : "بيانات ناقصة — الإيجار غير محدَّد",
      inGrace: false, graceDaysLeft: 0,
    };
  }

  const schedStart = scheduleStart(t) as string;
  const start = parseDate(schedStart);
  // مرجع الاحتساب: اليوم، أو تاريخ الإخلاء إن كانت الوحدة مُخلاة (أيّهما أسبق)
  const now = riyadhNow();
  /* نهاية العقد تُعدّ من بداية العقد بيومها هي — لا من يوم أول استحقاق. حين
     يختلف أول الاستحقاق عن البداية فالمرساة المحفوظة يوم الدفع (20) لا يوم
     البداية (1)، فكانت النهاية المستنتجة تصير يوم 20. (30 سبتمبر 2026) */
  const startDay0 = parseDate(t.contract_start as string).getDate();
  const endAnchor0 = t.first_due && String(t.first_due).slice(0, 10) !== String(t.contract_start).slice(0, 10)
    ? startDay0 : (Number(t.billing_anchor_day) || startDay0);
  const cutoff = vacated ? new Date(Math.min(moveOut!.getTime(), now.getTime()))
    : moveOutBad ? (() => {
        const e = strictDate(t.contract_end) || strictDate(derivedEndDate(t.contract_start as string, freq, t.contract_periods, endAnchor0, cal));
        return e && e < now ? e : now;
      })()
    : now;
  // فترة السماح: تُحتسب الدفعة مستحقّة رسميًّا بعد مرور أيام السماح
  const graceRef = new Date(cutoff); graceRef.setDate(graceRef.getDate() - grace);
  const dueRaw = periodsElapsed(schedStart, freq, graceRef, anchor, cal);
  const dueStrictRaw = grace > 0 ? periodsElapsed(schedStart, freq, cutoff, anchor, cal) : dueRaw;
  const totalPeriods = t.contract_periods && t.contract_periods > 0 ? t.contract_periods : defaultTermPeriods(freq);
  /**
   * سقف المتأخرات بمدة العقد.
   *
   * بلا هذا السقف يواصل النظام احتساب دفعات بعد انتهاء العقد: عقد سنة
   * أُدخل بتاريخ قديم ولم يُجدَّد كان يُظهر 129 دفعة متأخرة (645,000 ريال)
   * بدل 12 — فيتضخّم «إجمالي المتأخر» في اللوحة والملخص اليومي وتقرير
   * المالك. العقد المنتهي يُجدَّد فتمتد مدته؛ ولا يُطالَب بما بعد مدته.
   */
  const due = Math.min(dueRaw, totalPeriods);
  const dueStrict = Math.min(dueStrictRaw, totalPeriods);
  const unpaid = Math.max(0, due - paid);
  /* القسط الأخير المختلف: إن كان ضمن المستحق غير المسدَّد يُحسب بقيمته (installmentsSum) */
  const grossDue = r2(installmentsSum({ ...t, contract_periods: totalPeriods }, Math.max(due, paid)) - installmentsSum({ ...t, contract_periods: totalPeriods }, paid));
  const amountDue = Math.max(0, r2(grossDue - partial));
  const hasPartial = partial > 0;
  const partialPct = rent ? Math.round((partial / rent) * 100) : 0;

  // تاريخ الدفعة القادمة = بداية العقد + عدد الفترات المسدّدة
  const nextDue = addPeriods(start, freq, paid, anchor, cal);
  let nextDueDate: string | null = isoDate(nextDue);
  let daysToNextDue: number | null = daysBetween(nextDue, today);

  /* القادم فعلًا:
     • أقدم غير مسدَّد في المستقبل ← هو القادم نفسه (منتظم أو مسدَّد مقدّمًا)
     • في الماضي (متأخر) ← أول موعد لم يحلّ بعد في الجدول
     الصيغة الأولى أخذت دائمًا «أول موعد لم يحلّ» فأظهرت لمن سدّد ثلاثة
     أشهر مقدّمًا موعدًا مسدَّدًا أصلًا. */
  let upcomingDate: string | null = null, daysToUpcoming: number | null = null;
  if (daysToNextDue !== null && daysToNextDue >= 0) {
    upcomingDate = nextDueDate; daysToUpcoming = daysToNextDue;
  } else if (totalPeriods === null || due < totalPeriods) {
    const up = addPeriods(start, freq, due, anchor, cal);
    upcomingDate = isoDate(up);
    daysToUpcoming = daysBetween(up, today);
  }

  // نهاية العقد: يدوية أو مستنتجة
  // نهاية العقد تُعدّ من بداية العقد بيومها هي — لا من يوم أول استحقاق
  const endDate = t.contract_end || derivedEndDate(t.contract_start, freq, t.contract_periods, endAnchor0, cal);
  const daysToEnd = daysBetween(parseDate(endDate), today);

  // استُحقّت دفعة فعليًّا لكنها لم تُحتسب متأخرة بعد بفضل السماح
  const inGrace = grace > 0 && dueStrict > due && dueStrict > paid;
  const graceDaysLeft = inGrace
    ? Math.max(0, grace + daysBetween(addPeriods(start, freq, dueStrict - 1, anchor, cal), today))
    : 0;

  const progress = Math.min(100, Math.round((due / totalPeriods) * 100));

  let status: ContractState["status"] = "ok";
  let statusLabel = "منتظم";
  if (unpaid > 0) {
    status = "late";
    /* (30 سبتمبر 2026) الجزئي لا يُخفي أقساطًا كاملة متأخرة خلفه */
    /* (24 نوفمبر — التقييم الثاني) العدد بقاعدة العربية: دفعتان، 3–10 دفعات، 11+ دفعة — كان «2 دفعات» */
    const n = unpaid === 2 ? "دفعتين" : unpaid >= 3 && unpaid <= 10 ? `${unpaid} دفعات` : `${unpaid} دفعة`;
    statusLabel = hasPartial && unpaid > 1
      ? `متأخر ${n} (${unpaid === 2 ? "إحداهما" : "إحداها"} مسدَّدة جزئيًّا) — متبقٍ ${Math.round(amountDue).toLocaleString("en-US")}`
      : hasPartial
      ? `سداد جزئي — متبقٍ ${Math.round(amountDue).toLocaleString("en-US")}`
      : unpaid === 1 ? "متأخر دفعة واحدة" : `متأخر ${n}`;
  } else if (inGrace) {
    status = "soon";
    statusLabel = graceDaysLeft > 0 ? `فترة سماح — ${daysAr(graceDaysLeft)}` : "فترة سماح";
  }
  /**
   * العقد المنتهي لا يُعدّ «مستحقًّا».
   *
   * العطل: وحدة عقدها انتهى قبل سنتين وسُدّدت دفعاته كلها كانت تُعرض
   * «يستحق اليوم» — لأن «القادمة» تقع في الماضي فتدخل نافذة «قريب».
   * فتُحتسب في «تستحق خلال 7 أيام» وفي فلتر «مستحق»، بينما صفحة فحص
   * البيانات تقول عنها «عقد منتهٍ لا تُحتسب له دفعات». تناقض بين شاشتين.
   *
   * القاعدة: انتهت المدة وسُدّد كل ما استُحقّ ⇒ لا استحقاق قادم، بل عقد
   * يحتاج تجديدًا — وهذا إجراء آخر يُعرض بلونه.
   */
  const termEnded = daysToEnd !== null && daysToEnd < 0;
  let soonTier: ContractState["soonTier"] = null;
  /* وكذلك عقد ساري سُدّدت كل أقساطه: «القسط التالي لآخر مسدَّد» هو تاريخ
     النهاية لا قسطٌ فيه — فكان يُعرض «الدفعة القادمة 1,500 في 4 يوليو» لعقد
     لا يطالب بشيء، وتتحوّل حالته «مستحق قريبًا» إذا اقترب التاريخ. (دراسة
     685 احتمالًا: 116 وحدة.) التجديد يُنبَّه له من «ينتهي قريبًا». */
  const allPaid = paid >= totalPeriods;
  if ((termEnded && unpaid === 0) || allPaid) {
    nextDueDate = null;
    daysToNextDue = null;
    upcomingDate = null;
    daysToUpcoming = null;
  }
  if (status === "ok" && daysToNextDue !== null && daysToNextDue <= soon) {
    status = "soon";
    soonTier = daysToNextDue <= 0 ? "today" : daysToNextDue <= imminent ? "due" : "near";
    statusLabel = soonTier === "today" ? "يستحق اليوم"
      : soonTier === "due" ? `مستحق — خلال ${daysAr(daysToNextDue)}`
      : `قريب — خلال ${daysAr(daysToNextDue)}`;
  }
  /* سدّد العقد كله مقدّمًا (سنة كاملة مثلًا): لا «القادمة» بعد اليوم — ما يهم
     المكتب أن يرى «مسدَّد كامل العقد» ومتى ينتهي ليجدّده، لا صفًا صامتًا */
  let fullyPaid = unpaid === 0 && paid >= totalPeriods;
  const expWin = expiringWindowDays(Math.max(1, Math.min(180, Number(opts.expiringDays) || 60)), t.contract_start, endDate);
  let expiringSoon = daysToEnd !== null && daysToEnd >= 0 && daysToEnd <= expWin;
  /* «مسدَّد كامل العقد» وحدها تُخفي خطأ الإدخال: مكتب استلم 3 دفعات من 4
     رأى «كامل» لأن مدة العقد مسجّلة 3. إظهار العدّاد يكشف الخلل في نظرة. */
  if (fullyPaid && status === "ok") {
    /* المنتهي المسدَّد: العدّاد وحده يُخفي أن العقد انقضى — والمكتب يحتاج
       أن يرى أنه يحتاج تجديدًا لا أن يطمئن لأنه «مسدَّد». */
    statusLabel = termEnded
      ? `مسدَّد ${paid} من ${totalPeriods} · انتهى العقد منذ ${Math.abs(daysToEnd!)} يومًا`
      : `مسدَّد ${paid} من ${totalPeriods}`;
  }

  /**
   * الوحدة المُخلاة — تُحسم هنا مرة واحدة لا في عشرين مستهلكًا:
   * كانت تظهر «متأخر» و«ينتهي قريبًا» و«مستحق» كأن فيها ساكنًا، فتدخل في
   * تذكيرات واتساب والملخص اليومي وقوائم التجديد، وتُعدّ ضمن المتأخرين.
   * الصحيح: لا استحقاق قادم ولا تجديد ولا «مسدَّد كاملًا»؛ وما بقي عليها
   * دين على من أخلاها (legacyArrears) يُتابَع كدين لا كإيجار متأخر.
   */
  const vacant = isVacant(t);
  const legacyArrears = vacant ? amountDue : 0;
  const carriedDebt = Math.max(0, Number(t.carried_debt) || 0);
  let nextDueOut: string | null = nextDueDate;
  let daysToNextOut: number | null = daysToNextDue;
  let daysToEndOut: number | null = daysToEnd;
  if (vacant) {
    nextDueOut = null; daysToNextOut = null; daysToEndOut = null;
    soonTier = null; expiringSoon = false; fullyPaid = false;
    status = amountDue > 0 ? "late" : "ok";
    statusLabel = amountDue > 0
      ? `شاغرة — متأخرات على المستأجر السابق ${Math.round(amountDue).toLocaleString("en-US")}`
      : "شاغرة";
    if (moveOutBad) statusLabel += t.move_out_date
      ? ` · تاريخ الإخلاء غير صحيح (${String(t.move_out_date).slice(0, 20)}) — صحّحه`
      : " · تاريخ الإخلاء غير مسجَّل — المتأخرات محسوبة حتى نهاية العقد";
  }

  return {
    due, paid, unpaid, amountDue, grossDue, partial, hasPartial, partialPct, fullyPaid, soonTier, expiringSoon, vacant, legacyArrears, incomplete: moveOutBad,
    carriedDebt, totalOwed: r2(amountDue + carriedDebt),
    nextDueDate: nextDueOut, daysToNextDue: daysToNextOut, endDate, daysToEnd: daysToEndOut, status, statusLabel, progress,
    upcomingDate: vacant ? null : upcomingDate, daysToUpcoming: vacant ? null : daysToUpcoming,
    inGrace, graceDaysLeft,
  };
}

/** جدول الدفعات الكامل — للعرض والكشوف */
export function buildSchedule(t: {
  contract_start?: string | null;
  payment_frequency?: string | null;
  rent_amount?: number | null;
  paid_periods?: number | null;
  contract_periods?: number | null;
  partial_amount?: number | null;
  billing_anchor_day?: number | null; calendar?: string | null; first_due?: string | null;
  last_installment?: number | null;
}) {
  const schedStart = scheduleStart(t);
  if (!schedStart) return [];
  const anchor = anchorOf(t);
  const freq = (t.payment_frequency || "monthly") as Frequency;
  /* يبدأ من «أول استحقاق» إن حُدّد — كما تفعل contractState تمامًا. كان يبدأ
     من بداية العقد، فيخرج جدول دفعات مطبوع بتواريخ تخالف «الاستحقاق القادم»
     في اللوحة وفي كشف الحساب: تناقض يراه المستأجر في مستندين رسميين. */
  const start = parseDate(schedStart);
  const total = t.contract_periods && t.contract_periods > 0 ? t.contract_periods : defaultTermPeriods(freq);
  const paid = Math.max(0, Number(t.paid_periods) || 0);
  const rent = Number(t.rent_amount) || 0;
  /* (تدقيق R6) سقف الجزئي قيمة القسط الجاري — كما في contractState */
  const partial = Math.min(Math.max(0, Number(t.partial_amount) || 0), installmentAt({ ...t, contract_periods: total }, paid) || rent || Infinity);
  const today = startOfDay(riyadhNow());

  return Array.from({ length: Math.min(total, 400) }, (_, i) => {
    const date = addPeriods(start, freq, i, anchor, (t.calendar === "hijri" ? "hijri" : "gregorian"));
    const isPaid = i < paid;
    /* (29 أكتوبر 2026) «متأخرة» تعني فات موعدها — لا حلّ اليوم. دفعة اليوم كانت
       تُطبع «متأخرة» في كشف الحساب بينما اللوحة تقول «يستحق اليوم» (عدّ الحالة
       strict): تناقض يراه المستأجر صباح يوم استحقاقه. اليوم = قادمة تُسدَّد. */
    const isDue = date < today;
    // أول دفعة غير مسدّدة هي التي يقع عليها السداد الجزئي
    const isPartialRow = !isPaid && i === paid && partial > 0;
    const amt = installmentAt({ ...t, contract_periods: total }, i);
    return {
      n: i + 1,
      date: isoDate(date),
      amount: amt,
      paidAmount: isPaid ? amt : isPartialRow ? Math.min(partial, amt) : 0,
      status: isPaid ? ("paid" as const)
        : isPartialRow ? ("partial" as const)
        : isDue ? ("late" as const)
        : ("upcoming" as const),
    };
  });
}

/**
 * (30 سبتمبر 2026) حالة العقد كأن المستأجر أخلى في تاريخ بعينه — لمخالصة الإخلاء.
 * كانت المخالصة تحسب المتأخر حتى اليوم: إخلاء مؤرَّخ بالأسبوع الماضي يُسقط قسطًا
 * حلّ بينهما أو يضيف قسطًا لم يحلّ قبل الخروج. التاريخ غير الصالح ⟵ incomplete.
 */
export function vacatedStateAt(
  t: Parameters<typeof contractState>[0], moveOutISO: string,
  opts: Parameters<typeof contractState>[1] = {},
): ContractState {
  return contractState({ ...t, status: "vacated", move_out_date: moveOutISO }, opts);
}

/** الفجوة غير المفوترة حين تبدأ المدة الجديدة من اليوم لا من نهاية السابقة */
export type RenewalGap = { from: string; to: string; days: number; periods: number } | null;

/**
 * تجديد العقد — يبدأ مدة جديدة من تاريخ انتهاء المدة الحالية (الافتراضي)،
 * أو من اليوم إن طُلب صراحةً (opts.fromToday) لعقد انتهى منذ زمن.
 * يعيد الحقول الجاهزة للحفظ؛ ومعها `gap` غير قابلة للعدّ (لا تُرسل للقاعدة
 * ولا تظهر في spread) تصف ما لم يُفوتَر بين نهاية السابقة واليوم.
 */
export function renewContract(t: {
  contract_start?: string | null;
  contract_end?: string | null;
  payment_frequency?: string | null;
  contract_periods?: number | null;
  rent_amount?: number | null;
  billing_anchor_day?: number | null;
  carried_debt?: number | null;
  paid_periods?: number | null;
  partial_amount?: number | null;
  first_due?: string | null;
  calendar?: string | null;
  /** (v101) القسط الأخير المختلف */
  last_installment?: number | null;
}, opts: { periods?: number | null; newAmount?: number | null; newFrequency?: Frequency | null;
           /** ما يُفعل بمتأخرات العقد المنتهي: ترحيلها دينًا (الافتراضي) أو اعتبارها مسدَّدة */
           arrears?: "carry" | "settled";
           /** ضريبة الوحدة (unitVat) — في «مضافة فوق الإيجار» يُرحَّل الرصيد شاملًا الضريبة */
           vat?: VatSettings | null;
           /** تبدأ المدة الجديدة اليوم لا من نهاية السابقة — وما بينهما لا يُفوتَر (يُعاد في gap) */
           fromToday?: boolean } = {}) {
  const anchor = anchorOf(t);
  const oldFreq = (t.payment_frequency || "monthly") as Frequency;
  const freq = (opts.newFrequency || oldFreq) as Frequency;
  const cal = (t.calendar === "hijri" ? "hijri" : "gregorian") as ContractCalendar;
  const st = contractState(t);
  const periods = opts.periods && opts.periods > 0 ? opts.periods : (t.contract_periods || defaultTermPeriods(freq));
  const amount = opts.newAmount && opts.newAmount > 0 ? opts.newAmount : (Number(t.rent_amount) || 0);

  /* رصيد المدة المنتهية كاملةً — لا ما حلّ منها فقط (مراجعة 29 سبتمبر 2026).
     كان يُرحَّل st.amountDue وحده: ما حلّ حتى اليوم بعد مهلة السماح. فضاعت
     ثلاثة مبالغ حقيقية بلا أثر:
       • قسط لم يحلّ بعد عند التجديد المبكر (شهري 11/12 يُجدَّد قبل الأخير)
       • قسط حلّ داخل مهلة السماح لحظة التجديد
       • ما دفعه المستأجر مقدّمًا زيادةً على المدة (يُصفَّر مع paid_periods)
     الآن: الرصيد = قيمة المدة − ما دُفع لها. موجبٌ يُرحَّل دينًا، وسالبٌ
     رصيدٌ دائن يُحتسب دفعاتٍ مسدَّدة من المدة الجديدة. */
  const oldRent = Number(t.rent_amount) || 0;
  const oldTotal = t.contract_periods && t.contract_periods > 0 ? t.contract_periods : defaultTermPeriods(oldFreq);
  const oldPaid = Math.max(0, Number(t.paid_periods) || 0);
  const oldPartial = Math.max(0, Number(t.partial_amount) || 0);
  /* (5 ديسمبر 2026 — محاكاة ٥٠ مكتبًا) القسط الأخير المختلف داخل في قيمة المدة والمسدَّد:
     كان «الفترات × الإيجار» فيُرحَّل على عقد 1,667 × 11 + 1,663 لم يُسدَّد أخيره 1,667 بدل 1,663. */
  const oldT = { ...t, contract_periods: oldTotal };
  const termBalance = r2(installmentsSum(oldT, oldTotal) - (installmentsSum(oldT, oldPaid) + oldPartial));
  /* (30 سبتمبر 2026) في «مضافة فوق الإيجار» الأقساط بلا ضريبة، والدين المرحَّل
     يُعرض ويُحصَّل كما هو (arrearsOf لا يضيف عليه ضريبة) — فكان ترحيل 10,000
     متأخرة يُسقط 1,500 ضريبة من المطالبة إلى الأبد. نرحّله شاملًا. */
  const owedBase = Math.max(0, termBalance);
  const owedFromTerm = opts.vat?.enabled && opts.vat?.inclusive === false ? splitVat(owedBase, opts.vat).total : owedBase;
  const credit = Math.max(0, -termBalance);
  const creditPeriods = amount > 0 ? Math.floor(credit / amount) : 0;
  const creditPartial = amount > 0 ? r2(credit - creditPeriods * amount) : 0;

  /* (30 سبتمبر 2026) استمرار الجدول عبر التجديد.
     كان «أول استحقاق» يُصفَّر والمدة الجديدة تُجدوَل من بداية العقد، فإن كان
     أول استحقاق غير البداية (عقد 1 أكتوبر وأول دفعة 1 نوفمبر) وقع آخر قسط
     قديم وأول قسط جديد في اليوم نفسه (فوترة مزدوجة)، أو انزاح يوم الدفع (20←1،
     وفي الهجري 10←1). الآن: أول استحقاق للمدة الجديدة = الموعد التالي لآخر قسط
     في الجدول القديم بالمرساة والتقويم نفسيهما — لا تكرار ولا فجوة. */
  const oldSchedStart = scheduleStart(t);
  const nextDue = oldSchedStart ? addPeriods(parseDate(oldSchedStart), oldFreq, oldTotal, anchor, cal) : null;

  /* نهاية المدة الجديدة تُعدّ من بدايتها بيوم البداية — لا بيوم الدفع. عقد يبدأ
     الأول ويدفع يوم 20 كانت نهايته تصير يوم 20. واستثناء واحد: بداية قُصّت
     لآخر الشهر (31 أغسطس + 6 أشهر = 28 فبراير) تستعيد يومها الأصلي. */
  const endDayFor = (newStart: Date) => {
    const lastDay = new Date(newStart.getFullYear(), newStart.getMonth() + 1, 0).getDate();
    /* بلا «أول استحقاق» مختلف تكون المرساة المحفوظة هي يوم البداية الأصلي (29 فبراير
       يبقى 29 بعد ثلاثة تجديدات مرّت على 28) */
    const fdDiffers = !!t.first_due && String(t.first_due).slice(0, 10) !== String(t.contract_start).slice(0, 10);
    const oldStartDay = Math.max(t.contract_start ? parseDate(t.contract_start).getDate() : 0, fdDiffers ? 0 : Number(anchor) || 0);
    return newStart.getDate() === lastDay && oldStartDay > lastDay ? Math.min(31, oldStartDay) : newStart.getDate();
  };

  const todayD = riyadhNow();
  const todayISO = isoDate(todayD);
  let startISO: string, firstDue: string | null, payAnchor: number | null, gap: RenewalGap = null;
  if (opts.fromToday) {
    /* بداية من اليوم: عقد جديد فعليًّا — يوم الدفع يوم البداية. ما بين نهاية
       السابقة واليوم لا يُفوتَر، ويُعاد وصفه ليقوله المكتب صراحةً لا صمتًا. */
    startISO = todayISO; firstDue = null; payAnchor = todayD.getDate();
    if (nextDue && nextDue < todayD) {
      let n = 0;
      while (n < 5000 && addPeriods(nextDue, oldFreq, n, anchor, cal) < todayD) n++;
      gap = { from: isoDate(nextDue), to: todayISO, days: Math.round((todayD.getTime() - nextDue.getTime()) / 86400000), periods: n };
    }
  } else {
    startISO = st.endDate || todayISO;
    const fd = nextDue ? isoDate(nextDue) : null;
    /* أول استحقاق يساوي البداية ⟵ لا حاجة له (null نظيف كما كان) */
    firstDue = fd && fd !== startISO ? fd : null;
    payAnchor = anchor;
  }
  const endDay = cal === "hijri" ? null : endDayFor(parseDate(startISO));

  const out = {
    contract_start: startISO,
    contract_end: derivedEndDate(startISO, freq, periods, endDay, cal),
    payment_frequency: freq,
    contract_periods: periods,
    rent_amount: amount,
    /* (5 ديسمبر 2026) القسط الأخير المختلف يبقى فقط إن تكرّر العقد بالبنية نفسها
       (القيمة والعدد والدورة). كان يبقى دائمًا: تجديد 1,667 × 11 + 1,663 بقيمة 1,750
       جعل أخير المدة الجديدة 1,663 — المدة 20,913 بدل 21,000. */
    last_installment: amount === oldRent && periods === oldTotal && freq === oldFreq ? (t.last_installment ?? null) : null,
    /* المدة الجديدة تبدأ بما دفعه المستأجر مقدّمًا — لا بالصفر دائمًا */
    paid_periods: creditPeriods,
    partial_amount: creditPartial,
    /* رصيد المدة المنتهية لا يُمحى بالتجديد: يُرحَّل دينًا ظاهرًا، إلا أن
       يؤكّد المكتب صراحةً أنه سُوّي. */
    carried_debt: opts.arrears === "settled" ? Math.max(0, Number(t.carried_debt) || 0)
      : r2(Math.max(0, Number(t.carried_debt) || 0) + owedFromTerm),
    /* «أول استحقاق» القديم لا يبقى (كان يُعيد الجدول لتاريخه القديم بصفر مسدَّد
       فيظهر من سدّد سنته متأخرًا بسنة)؛ بل يُكتب الموعد التالي في الجدول. */
    first_due: firstDue,
    billing_anchor_day: payAnchor, // ← تثبيت يوم السداد عبر كل التجديدات
    /* إعلان التجديد (schema-v49): القاعدة تبدأ مدة جديدة بهذه العلامة وحدها وتضع
       وقتها بنفسها. كانت تخمّنه من «البداية تقفز + المسدَّد صفر» — فتصحيح بيانات
       من نموذج التعديل صار «تجديدًا» ونقل دفعات مسجّلة إلى «العقد السابق». */
    term_started_at: new Date().toISOString(),
  };
  Object.defineProperty(out, "gap", { value: gap, enumerable: false });
  return out as typeof out & { readonly gap: RenewalGap };
}

/**
 * (جولة 4) نافذة «ينتهي قريبًا» لا تتجاوز نصف مدة العقد: عقد ستة أشهر مع نافذة
 * مكتب 180 يومًا كان «ينتهي قريبًا» من أسبوعه الأول فيظهر زرّ «تجديد» — مسار حادثة
 * «التميز». مصدر واحد للّوحة والبوت والملخص اليومي (يُعاد تصديره من contract-state).
 * طول العقد غير معروف ⇒ النافذة كما هي.
 */
export function expiringWindowDays(days: number, start?: string | null, end?: string | null): number {
  const s = strictDate(start ? String(start).slice(0, 10) : null), e = strictDate(end ? String(end).slice(0, 10) : null);
  if (!s || !e || e <= s) return days;
  const half = Math.floor((e.getTime() - s.getTime()) / 86400000 / 2);
  return Math.max(1, Math.min(days, half));
}

/** هل العقد يستحق التجديد؟ (منتهٍ أو يقترب — والنافذة لا تتجاوز نصف مدته) */
export function needsRenewal(t: Parameters<typeof contractState>[0], withinDays = 60): boolean {
  const st = contractState(t);
  return st.daysToEnd !== null && st.daysToEnd <= expiringWindowDays(withinDays, t.contract_start, st.endDate);
}

/**
 * تسجيل مبلغ مستلم — يحوّل الجزئي إلى دفعات كاملة تلقائيًّا.
 * مثال: إيجار 3000، مدفوع جزئيًّا 1000، واستلمت 2500
 *        → تكتمل دفعة (3000) ويتبقّى 500 جزئيًّا.
 * يعيد الحقول الجاهزة للحفظ في جدول tenants.
 */
export function applyPayment(t: {
  rent_amount?: number | null;
  paid_periods?: number | null;
  partial_amount?: number | null;
  contract_periods?: number | null;
  last_installment?: number | null;
}, received: number): { paid_periods: number; partial_amount: number; completed: number } {
  const rent = Number(t.rent_amount) || 0;
  const paid = Math.max(0, Number(t.paid_periods) || 0);
  const partial = Math.max(0, Number(t.partial_amount) || 0);
  const amount = Math.max(0, Number(received) || 0);

  if (rent <= 0) return { paid_periods: paid, partial_amount: 0, completed: 0 };

  /* القسط الأخير المختلف: نكمل قسطًا قسطًا بقيمة كل قسط — الأخير بقيمته */
  if (lastInstallmentOf(t) !== null) {
    let pool = Math.round((partial + amount) * 100) / 100, k = paid, done = 0;
    for (let guard = 0; guard < 10000; guard++) {
      const need = installmentAt(t, k);
      if (pool + 0.005 < need) break;
      pool = Math.round((pool - need) * 100) / 100; k++; done++;
    }
    return { paid_periods: k, partial_amount: pool, completed: done };
  }

  /* (محاكاة 24 ديسمبر) بالهللات كما تحسب القاعدة (numeric): 8.31 + 1658.36 كانت 1666.6699… فتُعرض
     «لن تكتمل الدفعة» والقاعدة تكملها (410 اختلافًا في 40 ألف حالة عشوائية) */
  const poolC = Math.round((partial + amount) * 100), rentC = Math.round(rent * 100);
  const completed = rentC > 0 ? Math.floor(poolC / rentC) : 0;
  const remainder = (poolC - completed * rentC) / 100;

  return { paid_periods: paid + completed, partial_amount: remainder, completed };
}

// ============================================================
// ضريبة القيمة المضافة — لفصل الإيجار الأساسي عن الضريبة
// في كشوف الحساب والفواتير (مطلب أساسي للعقارات التجارية)
// ============================================================

export type VatSettings = {
  enabled?: boolean | null;
  rate?: number | null;        // النسبة المئوية (15 في السعودية)
  inclusive?: boolean | null;  // هل المبلغ المُدخل شامل الضريبة؟
};

export type VatSplit = {
  base: number;    // الإيجار الأساسي قبل الضريبة
  vat: number;     // مبلغ الضريبة
  total: number;   // الإجمالي المستحق على المستأجر
  rate: number;    // النسبة المطبّقة
  enabled: boolean;
};

/**
 * يفصل مبلغًا إلى (أساس + ضريبة + إجمالي).
 * inclusive=true  → المبلغ المُدخل هو الإجمالي، فيُستخرج الأساس منه.
 * inclusive=false → المبلغ المُدخل هو الأساس، وتُضاف الضريبة فوقه.
 */
export function splitVat(amount: number, v?: VatSettings | null): VatSplit {
  const gross = Number(amount) || 0;
  const enabled = !!v?.enabled;
  const rate = Number(v?.rate ?? 15) || 0;
  if (!enabled || rate <= 0) {
    return { base: gross, vat: 0, total: gross, rate: 0, enabled: false };
  }
  const inclusive = v?.inclusive !== false; // الافتراضي: شامل
  if (inclusive) {
    const base = r2(gross / (1 + rate / 100));
    return { base, vat: r2(gross - base), total: r2(gross), rate, enabled: true };
  }
  const vat = vatOnAmount(gross, rate);
  return { base: r2(gross), vat, total: r2(gross + vat), rate, enabled: true };
}

/** أنواع العقارات التي تُفعَّل لها الضريبة عادةً */
export const COMMERCIAL_TYPES = ["commercial", "office", "warehouse", "shop", "showroom", "land"];   // (تدقيق الجزء 3 #11ج) الأرض كوحدة «أرض» في COMMERCIAL_UNITS
export const isCommercial = (propertyType?: string | null) =>
  COMMERCIAL_TYPES.includes(String(propertyType || "").toLowerCase());

/**
 * (قرار عبيد 10 ديسمبر) الضريبة تُحتسب فقط إن كان للمؤجّر رقم ضريبي صحيح:
 * المكتب (الافتراضي) أو المالك إن كانت «الفاتورة باسم المالك». من لم يسجّل لا يحصّلها —
 * كانت تُطرح من صافي المالك وتُذكر في رسالة التذكير بلا وجه (3 عقارات حيّة).
 * effectiveVatProperty تُطبَّق حيث تُحمَّل العقارات مع ملف المكتب، فيمرّ كل حساب ضريبة
 * (الكشوف، التقارير، التذكير، رابط المالك، تليجرام) من مكان واحد. الإعداد الأصلي
 * يبقى في vat_enabled_setting لنموذج التعديل. متطابقة الدالة على نفسها (idempotent).
 */
const VAT_NO_RE = /^3\d{13}3$/;
export const validVatNo = (v?: string | null) => VAT_NO_RE.test(String(v || "").replace(/\s+/g, ""));
export function vatSellerNumber(p: { rent_seller?: string | null; owner_vat_number?: string | null } | null | undefined, officeVat?: string | null) {
  return p?.rent_seller === "owner" ? (p?.owner_vat_number || null) : (officeVat || null);
}
export function effectiveVatProperty<T extends Record<string, any>>(p: T, officeVat?: string | null): T & { vat_enabled_setting: boolean; vat_blocked: boolean } {
  const raw = typeof (p as any)?.vat_enabled_setting === "boolean" ? !!(p as any).vat_enabled_setting : !!(p as any)?.vat_enabled;
  const ok = validVatNo(vatSellerNumber(p as any, officeVat));
  return { ...(p as any), vat_enabled_setting: raw, vat_enabled: raw && ok, vat_blocked: raw && !ok };
}

/** أنواع الوحدات التي يخضع إيجارها لضريبة القيمة المضافة */
const COMMERCIAL_UNITS = ["shop", "showroom", "office", "warehouse", "land"];

/**
 * هل تُطبَّق الضريبة على هذه الوحدة؟
 * العمارة المختلطة (شقق ومحلات) هي سبب هذه الدالة: السكني معفى والتجاري
 * خاضع، فلا يصحّ أن يقرّرها العقار كله. القرار: تجاوز الوحدة الصريح إن
 * وُجد، وإلا نوع الوحدة، وإلا نوع العقار.
 */
export function unitVatApplies(
  t: { unit_type?: string | null; vat_mode?: string | null },
  p: { property_type?: string | null; vat_enabled?: boolean | null },
): boolean {
  if (!p?.vat_enabled) return false;
  if (t?.vat_mode === "on") return true;
  if (t?.vat_mode === "off") return false;
  if (t?.unit_type) return COMMERCIAL_UNITS.includes(String(t.unit_type).toLowerCase());
  return isCommercial(p?.property_type);
}

/**
 * (مراجعة 29 سبتمبر 2026) مصدر واحد لـ«ما يُطالَب به فعلًا» في شاشات المكتب.
 * amountDue بوحدة الإيجار المخزَّن: في «شاملة» فيه الضريبة أصلًا فلا يتغيّر شيء،
 * وفي «مضافة فوق الإيجار» هو قبل الضريبة — فكانت اللوحة وتليجرام والملخّص اليومي
 * تعرض 30,000 لمعرض المطالَب فيه 34,500، والكشف المطبوع يقول 34,500.
 * بلا عقار (p) يُعاد المبلغ كما هو.
 */
export function unitVat(t: any, p: any): VatSettings {
  return { enabled: !!p && unitVatApplies(t || {}, p), rate: Number(p?.vat_rate) || 15, inclusive: p?.vat_inclusive !== false };
}
export function withVat(amount: number, t: any, p: any): number {
  const a = Number(amount) || 0;
  if (!p) return a;
  const v = unitVat(t, p);
  return v.enabled ? splitVat(a, v).total : a;
}
export const dueWithVat = (st: { amountDue?: number | null } | null | undefined, t: any, p: any) => withVat(Number(st?.amountDue) || 0, t, p);
export const rentWithVat = (t: any, p: any) => withVat(Number(t?.rent_amount) || 0, t, p);

// ============================================================
// دورة الإخلاء: مخالصة مبلغ التأمين
// ============================================================

export type Settlement = {
  deposit: number;       // مبلغ الضمان المستلم
  deductions: number;    // خصومات التلفيات
  outstanding: number;   // إيجار متأخر عند الإخلاء
  refund: number;        // المستحق للمستأجر (لا يقلّ عن صفر)
  dueFromTenant: number; // ما يبقى على المستأجر بعد استنفاد مبلغ الضمان
};

/**
 * تسوية مبلغ التأمين عند الإخلاء.
 * التأمين يغطّي أولًا الإيجار المتأخر ثم التلفيات، والباقي يُردّ للمستأجر.
 */
export function settleDeposit(t: {
  deposit_amount?: number | null;
  deposit_deductions?: number | null;
}, outstanding = 0): Settlement {
  const deposit = Math.max(0, Number(t?.deposit_amount) || 0);
  const deductions = Math.max(0, Number(t?.deposit_deductions) || 0);
  const owed = Math.max(0, Number(outstanding) || 0);
  const claims = owed + deductions;
  const refund = Math.max(0, +(deposit - claims).toFixed(2));
  const dueFromTenant = Math.max(0, +(claims - deposit).toFixed(2));
  return { deposit, deductions, outstanding: owed, refund, dueFromTenant };
}

/**
 * (v122) ما يُقيَّد فعلًا من مخالصة الإخلاء — الترتيب نفسه في settleDeposit:
 * الضمان يغطّي الإيجار المتأخر أولًا، ثم المتأخرات السابقة، ثم التلفيات، والباقي يُردّ.
 *  - rentGross: ما يغطيه من الإيجار كما يُطالَب به (شاملًا الضريبة المضافة).
 *  - rent: المبلغ نفسه بوحدة الإيجار التي يسجّل بها وثيق الدفعات (في «مضافة فوق الإيجار» قبل الضريبة).
 *  - damagesLeft: تلفيات لم يغطّها الضمان — تبقى دينًا على المستأجر.
 */
export type DepositPlan = { deposit: number; rentGross: number; rent: number; carried: number; damages: number;
  damagesPaid: number; damagesLeft: number; applied: number; refund: number; rentLeftGross: number; carriedLeft: number };
export function depositPlan(a: { deposit: number; deductions: number; rentOwedGross: number; rentOwedCounter: number; carriedOwed: number;
  vat?: { enabled: boolean; rate: number; inclusive: boolean } | null }): DepositPlan {
  const c2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const deposit = Math.max(0, c2(a.deposit));
  const damages = Math.max(0, c2(a.deductions));
  const rentOwedGross = Math.max(0, c2(a.rentOwedGross));
  const carriedOwed = Math.max(0, c2(a.carriedOwed));
  let left = deposit;
  const rentGross = Math.min(left, rentOwedGross); left = c2(left - rentGross);
  const carried = Math.min(left, carriedOwed); left = c2(left - carried);
  const damagesPaid = Math.min(left, damages); left = c2(left - damagesPaid);
  /* المغطّى كاملًا = العدّاد بالضبط (بلا فرق هللة من القسمة)؛ وجزئيًّا في «مضافة فوق الإيجار» يُقسم على 1+النسبة */
  const exclusive = !!a.vat?.enabled && a.vat.inclusive === false;
  const rent = rentGross <= 0 ? 0
    : rentGross >= rentOwedGross - 0.005 ? Math.max(0, c2(a.rentOwedCounter))
    : exclusive ? c2(rentGross / (1 + (Number(a.vat?.rate) || 15) / 100)) : rentGross;
  return { deposit, rentGross: c2(rentGross), rent: Math.min(rent, c2(rentGross)), carried: c2(carried), damages, damagesPaid: c2(damagesPaid),
    damagesLeft: c2(damages - damagesPaid), applied: c2(rentGross + carried + damagesPaid), refund: left,
    rentLeftGross: c2(rentOwedGross - rentGross), carriedLeft: c2(carriedOwed - carried) };
}

/** بنود قائمة تحقق الإخلاء — نقطة بداية يعدّلها المستخدم */
export const TURNOVER_CHECKLIST: { label: string; done: boolean }[] = [
  { label: "استلام المفاتيح وأجهزة التحكّم", done: false },
  { label: "قراءة عدّاد الكهرباء وتوثيقها", done: false },
  { label: "قراءة عدّاد المياه وتوثيقها", done: false },
  { label: "نقل/فصل خدمات الكهرباء والمياه", done: false },
  { label: "فحص السباكة والتمديدات", done: false },
  { label: "فحص التكييف والأجهزة المثبّتة", done: false },
  { label: "معاينة الدهانات والأرضيات", done: false },
  { label: "تنظيف الوحدة وتجهيزها للعرض", done: false },
  { label: "تصوير الوحدة بعد التجهيز", done: false },
  { label: "إخلاء طرف من إدارة العقار", done: false },
];

/** عدد أيام الشغور حتى اليوم */
export function vacancyDays(moveOutISO?: string | null): number | null {
  if (!moveOutISO) return null;
  const out = new Date(moveOutISO);
  if (isNaN(out.getTime())) return null;
  const ms = riyadhNow().setHours(0, 0, 0, 0) - out.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round(ms / 86400000));
}
