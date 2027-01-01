import type { LedgerSummary } from "@/lib/office-ledger";
import { logoSvg, LOGO_GOLD_SOFT } from "./logo";
import { contractState, buildSchedule, freqLabel, splitVat, settleDeposit, vacancyDays, isVacant, unitVatApplies, expectedNext12, lastInstallmentOf, paidValue } from "./contracts";
import { complianceState, brokerageEnd, expectedCommission, UI_LEGAL, LEGAL_DISCLAIMER, DEFAULT_COMMISSION_PCT, type ComplianceItem } from "./compliance";
import { KIND_META as L_KIND, OFFER_LABEL, STATUS_META, freshness, pricePerMeter, shortDesc, sortListings, summarize, STALE_DAYS, type Listing } from "./listings";
import { ownerNet, feeExemptOf, feeSpecOf, feeTimes, feeLabel, feeVatRateOf, type FeeSpec, sumByCategory, catLabel, sumAllExpenses, sumDue, isBillable, PAID_BY, type ExpenseRow } from "./expenses";
import { unitLabel, typeLabel, unitWordFor, unitTitle, unitRowPair } from "./domain";
import { hijriText, hijriShort } from "@/lib/hijri";
import { annualRentRoll } from "./income";
import { defaultTermPeriods, vatOnAmount } from "./contracts";
import { unitStatus, unitStatusLabel, arrearsOf, statusWindows, isPartialOnly, renewalDue } from "./contract-state";
import { daysAr, monthsAr, today as riyadhTodayISO, riyadhDate } from "./utils";
import { moneySigned } from "./hoaMoney";
import { metersCountLine, METER_TYPE_AR, type PropertyMeter } from "./meters";
import { riyalsInWords } from "./tafqit";
import { iconizeHtml } from "./emoji-icons";
import { trustDocTitle, isTrustIn, isDepositKind, type TrustRow } from "./trust";
import { summarize as custodySummarize, spendLabel as custodySpendLabel, METHOD_LABEL as CU_METHOD, type CustodyFund, type CustodyEntry } from "./custody";
import { sellerOf, isTaxInvoice, isValidVatNo, zatcaTlvBase64, qrTimestamp, isStandardKind, PAYMENT_MEANS, PAYMENT_MEANS_EN, type Seller, type InvoiceSnap } from "./einvoice";
import { feeInvoiceCalc, feeInvoiceExplain, feePeriodLabel, FEE_PAYMENT_MEANS, FEE_PAYMENT_MEANS_EN } from "./fee-invoice";
import { enDate, methodEn, freqEn, unitWordEn, propertyTypeEn, usageEn, periodLabelEn, riyalsInWordsEn, receiptStatementEn, instalmentsEn } from "./docEn";
import { fontFaces, FONT_ORIGIN } from "./font";

export const sar = (n: number) => {
  const v = Number(n) || 0;
  // الكسور بمنزلتين دائمًا (2,608.70 لا 2,608.7) — والصحيح بلا كسور. والسالب بعلامة طرح حقيقية
  const abs = Math.abs(v);
  const txt = Number.isInteger(abs) ? abs.toLocaleString("en-US") : abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `−${txt}` : txt;
};

/**
 * تعقيم المدخلات قبل بناء أي مستند HTML. الأسماء والملاحظات يكتبها
 * موظفون، والمستند قد يُفتح في نافذة طباعة أو يُقدَّم علنًا عبر رابط
 * المالك — فأي وسم في اسم مستأجر يصير سكربتًا يعمل عند من يفتح الصفحة.
 * نُهرّب < > & " في كل حقل نصي (عميقًا) ونترك الأرقام والتواريخ كما هي.
 */
/* (30 سبتمبر 2026) لا يُهرِّب مرتين: كانت & تُهرَّب دائمًا، فالنصّ الذي يمرّ على
   scrub مرتين (دالة تعقّم ثم تستدعي أخرى تعقّم، أو esc محلي بعده) يخرج
   «شركة أ &amp;amp; ب». & التي تبدأ كيانًا مكتملًا تُترك كما هي. والفاصلة
   العليا تُهرَّب أيضًا لأن بعض القيم تدخل سمات HTML. */
function scrub<T>(v: T): T {
  if (typeof v === "string") return escH(v) as any;
  if (Array.isArray(v)) return v.map(scrub) as any;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o: any = {};
    for (const k of Object.keys(v as any)) o[k] = scrub((v as any)[k]);
    return o;
  }
  return v;
}

const MONTHS_AR = ["يناير","فبراير","مارس","أبريل","مايو","يونيو",
                   "يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];

/**
 * 5 مارس 2026 — ميلادي بأسماء عربية.
 * لا يُستعمل Intl مع "ar-SA" لأنه يُخرج التاريخ **هجريًّا** على كثير من
 * الأجهزة، فيقرأ المستأجر تاريخًا لا يطابق عقده.
 */
export function arDate(v?: string | null): string {
  if (!v) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (!m) return String(v);
  const mo = Number(m[2]) - 1;
  if (mo < 0 || mo > 11) return String(v);
  return `${Number(m[3])} ${MONTHS_AR[mo]} ${m[1]}`;
}
/** التاريخ بالميلادي والهجري معًا — كما يقرأه المكتب السعودي في عقوده */
export function arDateH(v?: string | null): string {
  const g = arDate(v);
  if (!g || g === "—") return g;
  const h = hijriText(String(v).slice(0, 10));
  return h ? `${g} (${h})` : g;
}


/* (30 سبتمبر 2026) «اليوم» بتوقيت الرياض: كان بتوقيت الجهاز/الخادم، فرابط المالك
   (خادم UTC) بين منتصف الليل والثالثة فجرًا يطبع تاريخ الأمس في الترويسة. */
const today = () => riyadhTodayISO();

/** وقت لحظةٍ ما بتوقيت الرياض «14:05» — لوقت إصدار الفاتورة */
const riyadhTime = (v?: string | Date | null): string => {
  const d = v ? new Date(v) : new Date();
  if (isNaN(d.getTime())) return "";
  try { return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "2-digit", minute: "2-digit", hour12: false }).format(d); }
  catch { return ""; }
};

/**
 * العدد مع المعدود بالعربية (30 سبتمبر 2026): كانت المستندات تكتب «5 شقة»
 * و«1 غرف · 2 دورات مياه · 1 مكيف» و«3 عملية» — أول ما تقع عليه عين المالك.
 * 1 → «شقة واحدة» · 2 → «شقتان» · 3–10 → «3 شقق» · 11–99 → «11 شقة / 11 محلًا» · 100 → «100 شقة».
 */
const NOUNS: Record<string, [one: string, two: string, few: string, many: string]> = {
  "شقة": ["شقة واحدة", "شقتان", "شقق", "شقة"],
  "شقة ملحق": ["شقة ملحق واحدة", "شقتا ملحق", "شقق ملحق", "شقة ملحق"],
  "وحدة": ["وحدة واحدة", "وحدتان", "وحدات", "وحدة"],
  "محل": ["محل واحد", "محلان", "محلات", "محلًا"],
  "معرض": ["معرض واحد", "معرضان", "معارض", "معرضًا"],
  "فيلا": ["فيلا واحدة", "فيلتان", "فلل", "فيلا"],
  "مكتب": ["مكتب واحد", "مكتبان", "مكاتب", "مكتبًا"],
  "مستودع": ["مستودع واحد", "مستودعان", "مستودعات", "مستودعًا"],
  "استديو": ["استديو واحد", "استديوهان", "استديوهات", "استديو"],
  "غرفة": ["غرفة واحدة", "غرفتان", "غرف", "غرفة"],
  "أرض": ["أرض واحدة", "أرضان", "أراضٍ", "أرضًا"],
  "قطعة": ["قطعة واحدة", "قطعتان", "قطع", "قطعة"],
  "دورة مياه": ["دورة مياه واحدة", "دورتا مياه", "دورات مياه", "دورة مياه"],
  "مكيف": ["مكيف واحد", "مكيفان", "مكيفات", "مكيفًا"],
  "عملية": ["عملية واحدة", "عمليتان", "عمليات", "عملية"],
  "دفعة": ["دفعة واحدة", "دفعتان", "دفعات", "دفعة"],
  "عقار": ["عقار واحد", "عقاران", "عقارات", "عقارًا"],
  "عقد": ["عقد واحد", "عقدان", "عقود", "عقدًا"],
  "مالك": ["مالك واحد", "مالكان", "ملّاك", "مالكًا"],
  "بند": ["بند واحد", "بندان", "بنود", "بندًا"],
  "قيد": ["قيد واحد", "قيدان", "قيود", "قيدًا"],
  "معروض": ["معروض واحد", "معروضان", "معروضات", "معروضًا"],
  "قسط": ["قسط واحد", "قسطان", "أقساط", "قسطًا"],
  "مستأجر": ["مستأجر واحد", "مستأجران", "مستأجرين", "مستأجرًا"],
  "استحقاق": ["استحقاق واحد", "استحقاقان", "استحقاقات", "استحقاقًا"],
};
/** genitive: بعد حرف جر («على وحدتين» لا «على وحدتان») */
function countAr(n: number | null | undefined, noun: string, genitive = false): string {
  const f = NOUNS[noun];
  const x = Math.abs(Math.round(Number(n) || 0));
  if (!f) return `${x} ${noun}`;
  if (x === 1) return f[0];
  if (x === 2) return genitive ? f[1].replace(/تان$/, "تين").replace(/ان$/, "ين").replace(/^(\S+)تا /, "$1تي ") : f[1];
  const r = x % 100;
  if (r >= 3 && r <= 10) return `${x} ${f[2]}`;
  if (r >= 11) return `${x} ${f[3]}`;
  /* 0 و100 و101…: تمييز مجرور مفرد بلا تنوين النصب */
  return `${x} ${f[3].replace(/ًا$/, "")}`;
}
/** «منذ/خلال N يوم» بلا «0 يوم»: الصفر هو «اليوم» */
const daysOrToday = (n: number | null | undefined, nominative = false) =>
  Math.round(Math.abs(Number(n) || 0)) === 0 ? "اليوم" : daysAr(n, nominative);

type Tenant = {
  status?: string | null;
  id: string; name: string; unit: string | null; phone: string | null; national_id: string | null;
  rent_amount: number; contract_start: string | null; contract_end: string | null;
  payment_frequency: string | null; paid_periods: number | null; contract_periods: number | null;
  partial_amount?: number | null; contract_no?: string | null;
  unit_type?: string | null; vat_mode?: string | null; carried_debt?: number | null; rooms?: number | null; baths?: number | null; acs?: number | null; first_due?: string | null;
};
type Property = {
  usage?: string | null;
  name: string; address: string | null; city: string | null; manager: string | null; property_type: string | null;
  grace_days?: number | null;
  vat_enabled?: boolean | null; vat_rate?: number | null; vat_inclusive?: boolean | null;
};
export type PaymentRow = {
  id?: string; paid_on: string; amount: number;
  method?: string | null; periods_covered?: number | null; note?: string | null;
  /** (v80) رقم سند القبض — يُطبع في كشف الحساب بجانب الدفعة */
  receipt_no?: string | null;
  /** (v107) من استلم المبلغ: المكتب (الافتراضي) أو المالك مباشرة — لم يمرّ بالمكتب */
  received_by?: string | null;
};
/** (v107) مجموع ما استلمه المالك مباشرة من المستأجرين (صفوف العكس ترث القيمة فتتصفّى) */
export function directToOwnerOf(pays: { amount: number; received_by?: string | null }[]): number {
  return Math.round((pays || []).filter((x) => x && x.received_by === "owner")
    .reduce((a, x) => a + (Number(x.amount) || 0), 0) * 100) / 100;
}
/** (v107) سطور «المستحق تحويله للمالك»: الصافي + ما دفعه المالك من مصروفات − ما استلمه مباشرة.
 *  سالب = للمكتب على المالك (أتعاب على مبالغ لم تمرّ بالمكتب). */
export function ownerTransferOf(net: number, ownerPaid: number, direct: number) {
  const v = Math.round((net + (ownerPaid || 0) - (direct || 0)) * 100) / 100;
  return { value: v, label: v >= 0 ? "المستحق تحويله للمالك" : "المستحق للمكتب من المالك", abs: Math.abs(v),
    /* (تدقيق الجزء 2 #9) صافٍ سالب يُكتب صراحةً «المستحق للمكتب من المالك» — كان يقف عند «صافي المالك −5,000» */
    show: (ownerPaid || 0) > 0.005 || (direct || 0) > 0.005 || v < -0.005 };
}
const METHOD_AR: Record<string, string> = {
  transfer: "تحويل بنكي", ejar: "منصة إيجار", cash: "نقدًا", pos: "شبكة", card: "بطاقة", cheque: "شيك", other: "أخرى",
};
const methodAr = (m?: string | null) => METHOD_AR[String(m || "")] || "—";
/** صف السجل: الدفعة السالبة تراجعٌ موثّق — تُسمّى باسمها لا «أخرى» */
/**
 * الدخل السنوي المتوقع للعقار: إيجارات الوحدات المشغولة مُقيَّسة على سنة.
 * يجيب سؤال المالك الأول — «كم يُدخل هذا العقار في السنة؟» — ويجعل المحصَّل
 * خلال الفترة رقمًا له مرجع بدل أن يكون معلّقًا في الهواء.
 */
const UNIT_TYPE_AR: Record<string, string> = { apartment: "شقة", annex: "شقة ملحق", studio: "استديو", room: "غرفة", shop: "محل", office: "مكتب", warehouse: "مستودع", land: "أرض", villa: "فيلا", other: "وحدة" };
const USAGE_AR: Record<string, string> = { families: "سكني — عوائل", singles: "سكني — عزّاب", mixed: "سكني تجاري", commercial: "تجاري" };
/** وصف الوحدة في المستندات: «شقة ملحق رقم 3 — 2 غرف · 1 دورة مياه · 2 مكيف» */
function unitDesc(t: any, p: any): string {
  const type = t.unit_type ? (UNIT_TYPE_AR[t.unit_type] || "وحدة") : unitLabel(p?.property_type);
  return `${unitTitle(type, t.unit)}${unitSpecs(t) ? ` — ${unitSpecs(t)}` : ""}`;
}
/**
 * عدادات العقار الرئيسية (schema-v68) — جدول بعددها ونوعها ووصفها ورقم حسابها.
 * يصل العقار هنا معقَّمًا (scrub)، فلا يُعاد تنظيف النص (القصّ قد يقطع كيانًا).
 * عقار بلا عدادات = لا شيء، فلا يتغيّر مستنده عمّا كان.
 */
function propertyMetersHTML(p: any, heading: (t: string) => string): string {
  const list: PropertyMeter[] = (Array.isArray(p?.meters) ? p.meters : [])
    .filter((m: any) => m && String(m.account || "").trim());
  if (!list.length) return "";
  return `
${heading("عدادات العقار الرئيسية")}
<div class="sub" style="margin-bottom:6px">${metersCountLine(list)} — العدادات المشتركة للعقار، غير عدادات الوحدات.</div>
<table>
  <thead><tr><th>النوع</th><th>الوصف</th><th>رقم الحساب</th></tr></thead>
  <tbody>
    ${list.map((m) => `<tr><td>${METER_TYPE_AR[m.type === "water" ? "water" : "elec"]}</td><td>${m.label || "—"}</td><td dir="ltr"><b>${m.account}</b></td></tr>`).join("")}
  </tbody>
</table>`;
}

/** المواصفات بالعدد الصحيح: «غرفتان · دورة مياه واحدة · 3 مكيفات» (كانت «2 غرف · 1 دورات مياه · 1 مكيف») */
function unitSpecs(t: any): string {
  return [Number(t?.rooms) > 0 ? countAr(t.rooms, "غرفة") : "", Number(t?.baths) > 0 ? countAr(t.baths, "دورة مياه") : "",
    Number(t?.acs) > 0 ? countAr(t.acs, "مكيف") : ""].filter(Boolean).join(" · ");
}

/**
 * الدخل المتوقع خلال اثني عشر شهرًا — من جدول الدفعات الفعلي.
 *
 * كان «الإيجار × دفعات السنة»، فيفترض أن كل عقد يدوم سنة: عقد ثلاثة أشهر
 * بتسعة آلاف يُعرض 36,000 في كشف العقار وتقرير المالك. والمالك يقرأ رقمًا
 * لن يصله.
 */
/**
 * ما يراه المالك من الدفعات — لا سجلّ عمليات المكتب.
 *
 * كان الجدول يعرض كل صفّ كما هو: صفوفًا سالبة بعنوان «تراجع عن دفعة»،
 * وملاحظات داخلية مثل «سُجّلت عبر بوت تليجرام». والمالك يقرأها فيسأل عن
 * سبب التراجع ومن سجّله، ويتحوّل تقرير حساب إلى مراجعة أداء للمكتب.
 *
 * القاعدة: نُسقِط كل عكسٍ مع دفعته المقابلة (فلا يبقى إلا ما استُلم فعلًا
 * ولم يُعكس)، ونحذف الملاحظات التشغيلية. المبلغ النهائي لا يتغيّر — لأن
 * الصفّين كانا يلغيان بعضهما في المجموع أصلًا.
 */
function ownerVisiblePayments<T extends { amount: number; paid_on: string; tenant_name?: string | null; note?: string | null }>(rows: T[]): T[] {
  return visiblePayments(rows);
}

/**
 * ما يراه قارئ أي مستند خارج — مالكًا كان أو مستأجرًا.
 *
 * القاعدة: الدفعة المعكوسة لم تحدث من منظور القارئ، فتسقط هي وعكسها معًا.
 * والمجموع لا يتغيّر لأن الصفّين كانا يلغيان بعضهما أصلًا.
 *
 * الاقتران بالربط أولًا (reverses — schema-v44)، ثم بالمستأجر والمبلغ
 * والتاريخ (العكس يتبع تاريخ أصله)، ثم بالمستأجر والمبلغ وحدهما للبيانات
 * الأقدم.
 *
 * وما لم يُقرن — عكسٌ لدفعة خارج الفترة — يبقى صفًّا بعبارة واضحة. كان
 * يُسقَط بصمت فيصير مجموع صفوف الجدول غير الإجمالي المكتوب تحته، ومن
 * يجمع بيده يجد رقمًا آخر.
 *
 * ولا معرّف خام ولا ملاحظة تشغيلية تخرج في أي مستند.
 */
export function visiblePayments<T extends { amount: number; paid_on: string; tenant_name?: string | null; note?: string | null }>(rows: T[]): T[] {
  const src = [...(rows || [])] as any[];
  const pos = src.map((x, k) => ({ x, k })).filter((o) => Number(o.x.amount) > 0);
  const neg = src.filter((x) => Number(x.amount) < 0);
  const dropped = new Set<number>();
  const who = (x: any) => String(x.tenant_id || x.tenant_name || "");
  const take = (pred: (x: any) => boolean) => {
    const o = pos.find((o) => !dropped.has(o.k) && pred(o.x));
    if (o) { dropped.add(o.k); return true; }
    return false;
  };
  const unmatched: any[] = [];
  for (const r of neg) {
    const amt = Math.abs(Number(r.amount));
    const ok =
      (r.reverses && take((x) => x.id === r.reverses)) ||
      take((x) => who(x) === who(r) && Math.abs(Number(x.amount) - amt) < 0.01 && x.paid_on === r.paid_on) ||
      take((x) => who(x) === who(r) && Math.abs(Number(x.amount) - amt) < 0.01);
    if (!ok) unmatched.push(r);
  }
  const INTERNAL = /تراجع|تليجرام|بوت|عكس دفعة|رصيد افتتاحي|تصحيح عدّاد/i;
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  const clean = (x: any) => {
    let note = x.note ? String(x.note).replace(UUID, "").trim() : x.note;
    if (note && INTERNAL.test(note)) note = null;
    return { ...x, note };
  };
  const kept = pos.filter((o) => !dropped.has(o.k)).map((o) => clean(o.x));
  const adjustments = unmatched.map((r) => ({ ...clean(r), note: "تصحيح لدفعة مسجَّلة سابقًا", _adjust: true }));
  return [...kept, ...adjustments].sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on))) as T[];
}

function annualExpected(tenants: any[]): number {
  return (tenants || []).reduce((a, t) => a + expectedNext12(t as any), 0);
}

const payMethod = (x: { method?: string | null; amount?: number | null }) =>
  Number(x.amount) < 0 ? "تصحيح" : methodAr(x.method);

export type Issuer = { billing_name?: string | null; org_name?: string | null; vat_number?: string | null; cr_number?: string | null; billing_phone?: string | null;
  /** (v95) عنوان المنشأة — حقل إلزامي في الفاتورة الضريبية المبسطة */
  billing_address?: string | null;
  /** (v100/v104) هوية المكتب على المستندات: الشعار (data URL) واللون (#RRGGBB) */
  brand_logo?: string | null;
  brand_color?: string | null;
  /** true لأي حساب بلا باقة مدفوعة — يُضاف سطر «أُنشئ عبر وثيق» في التذييل فقط.
   *  المستند صالح للاستعمال كاملًا، بلا علامة مائية ولا تقييد. */
  trial?: boolean | null;
  /** true إذا انتهت التجربة ولم يشترك — هنا فقط تعود العلامة المائية. */
  expired?: boolean | null;
  /* عتبات المكتب من الإعدادات: بدونها تُحسب حالات المستند بالافتراضات
     بينما الشاشة تحسبها بعتبات المكتب — فيقرأ المالك «منتظم» في تقرير
     مطبوع لوحدة يراها المكتب «تنتهي قريبًا». */
  due_soon_days?: number | null;
  due_imminent_days?: number | null;
  expiring_days?: number | null };

/** ثلاث حالات: مشترك = نظيف · تجربة نشطة = سطر المصدر · انتهت بلا اشتراك = علامة مائية */
type Mark = "none" | "brand" | "wm";
const markOf = (i?: Issuer | null): Mark => (i?.expired ? "wm" : i?.trial ? "brand" : "none");

/**
 * سياسة أمان المحتوى داخل المستند نفسه (30 سبتمبر 2026).
 *
 * المستند يُكتب في نافذة من أصل التطبيق نفسه (document.write / srcdoc)،
 * فأي سكربت يتسرّب إليه من اسم مستأجر أو ملاحظة يقرأ جلسة المستخدم. التهريب
 * هو الخط الأول؛ وهذه السياسة الخط الثاني: لا يعمل إلا سكربت يحمل رمز الـnonce
 * العشوائي لهذا المستند (أزرار الطباعة ورسم رمز QR) — والرمز يُولَّد عند
 * الإصدار فلا يعرفه نصّ خُزّن قبله. اخترناها بدل iframe معزول (sandbox):
 * العزل يمنع زرّ الطباعة في الطبقة البديلة على الآيفون من الوصول إلى الإطار.
 * رابط المالك العام يُرسل السياسة نفسها ترويسةً أيضًا (app/r/[token]).
 */
const NONCE_MARK = "__WQ_NONCE__";
const newNonce = (): string => {
  try {
    const b = new Uint8Array(16);
    (globalThis as any).crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
};
export const docCsp = (nonce: string) =>
  `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; ` +
  `img-src data: blob:; font-src data: ${FONT_ORIGIN}; form-action 'self'; base-uri 'none'`;

/**
 * (18 نوفمبر 2026 — طلب مكتب «الأولى») نسخة إنجليزية داخل المستند نفسه: زرّ «English» في
 * شريط الطباعة يبدّل بين النسختين، والمطبوع هو الظاهر فقط. تُبنى النسختان من البيانات
 * نفسها لحظة الإصدار، فلا تختلف أرقامهما. ‎#en في الرابط يفتح الإنجليزية مباشرة.
 */
export type EnDoc = { title: string; inner: string };
const NW_CELL = new RegExp(`(<td[^>]*>)(\\d{1,2} (?:${MONTHS_AR.join("|")}) \\d{4}|[A-Z]{1,4}-[\\d-]{1,12})(?=<)`, "g");
const SHELL = (title: string, inner: string, mark: Mark = "none", en?: EnDoc | null) => {
  const nonce = newNonce();
  /* السكربتات الثابتة تحمل nonce="__WQ_NONCE__" ويُستبدل هنا. نصّ المستخدم لا
     يستطيع إنتاج هذه السمة: علامة " فيه مُهرَّبة دائمًا. */
  /* أيقونات المستند من مجموعة التطبيق نفسها، لا رموز ملوّنة يختلف شكلها بين الأجهزة */
  /* التاريخ ورقم السند لا ينكسران على سطرين في السجلات (table.wd)؛ الجداول الكثيرة الأعمدة تبقى مرنة */
  inner = inner.replace(NW_CELL, '$1<span class="nw">$2</span>');
  return iconizeHtml(SHELL_RAW(title, inner, mark, en)).split(`nonce="${NONCE_MARK}"`).join(`nonce="${nonce}"`)
    .replace(`content="${NONCE_MARK}"`, `content="${docCsp(nonce)}"`);
};
const SHELL_RAW = (title: string, inner: string, mark: Mark = "none", en?: EnDoc | null) => `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${NONCE_MARK}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  ${fontFaces()}
  @page{size:A4;margin:12mm 12mm 14mm;@bottom-center{content:"صفحة " counter(page) " من " counter(pages);font:9px "IBM Plex Sans Arabic",Tahoma,sans-serif;color:#5C6B67}}
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{max-width:100%;overflow-x:hidden}
  /* هوامش الجسم: بدونها يلتصق المحتوى بحافة النافذة ويُقصّ أول سطر في RTL */
  body{font-family:"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;color:#0B211F;line-height:1.7;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;word-wrap:break-word;
      padding:16px;max-width:900px;margin:0 auto}
  @media print{body{padding:0;max-width:none;margin:0}}
  *{box-sizing:border-box}
  .hd{background:#0E3A37;color:#EAF1EE;padding:18px 22px;border-radius:12px;display:table;width:100%;box-sizing:border-box}
  /* (30 سبتمبر 2026) اسم مكتب طويل كان يُقصّ على 375px: nowrap + overflow-x:hidden */
  .hd .lg{display:table-cell;vertical-align:middle;text-align:right}
  .hd .lg .seal{display:inline-block;vertical-align:middle;margin-inline-end:11px}
  .hd .lg>div:last-child{display:inline-block;vertical-align:middle}
  .seal{width:40px;height:40px;border-radius:10px;background:#0A2C2A;text-align:center;line-height:40px;color:#E7C877;font-weight:700;font-size:1.3rem;box-shadow:inset 0 0 0 2px rgba(231,200,119,.4)}
  .hd .t{font-weight:700;font-size:1.4rem;overflow-wrap:anywhere}
  .hd .meta{display:table-cell;vertical-align:middle;text-align:left;font-size:.8rem;color:#B9CCC7}
  .hd .meta b{color:#E7C877;display:block;font-size:1rem;overflow-wrap:anywhere}
  h1{font-size:1.25rem;margin:22px 0 4px;color:#0E3A37}
  h2{font-size:.95rem;margin:20px 0 8px;color:#0E3A37;font-weight:700;
      border-bottom:1px solid #E4DDCD;padding-bottom:5px}
  .sub{color:#5C6B67;font-size:.85rem;margin-bottom:16px}
  /* الهوامش السالبة كانت تدفع العنصر خارج النافذة، وoverflow-x:hidden يقصّه بلا تمرير */
  .grid{display:table;width:100%;border-collapse:separate;border-spacing:7px 0;margin:0 0 18px;table-layout:fixed}
  .box{display:table-cell;width:50%;vertical-align:top;border:1px solid #E4DDCD;border-radius:10px;padding:12px 14px;background:#FBF8F1}
  .box h3{font-size:.78rem;color:#8a5a11;margin-bottom:7px;font-weight:700}
  .box .r{display:table;width:100%;font-size:.84rem;padding:3px 0}
  .box .r>span{display:table-cell}
  .box .r>span:first-child{color:#5C6B67;text-align:right}
  /* (26 ديسمبر 2026) عناوين «صافي المالك» كانت رمادية على أخضر داكن — لا تُقرأ مطبوعة */
  .box.dk .r>span:first-child{color:#EAF1EE}
  .box .r>span:last-child{font-weight:600;text-align:left;padding-right:10px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
  /* (27 ديسمبر 2026) بطاقة السند وحدها خارج الشبكة: كانت أضيق من الترويسة وملتصقة بما تحتها */
  :where(body,#wq-ar,#wq-en)>.box{display:block;width:100%;margin-bottom:14px}
  /* لا يُقسم صندوق أو صفّ بين صفحتين عند الطباعة */
  .box,.due,.note,.tot,.sign,.ft,tr{break-inside:avoid;page-break-inside:avoid}
  /* العنوان لا يبقى وحده آخر الصفحة، والتوقيع والتذييل لا ينفردان بصفحة فارغة */
  h1,h2,thead,.sign{break-after:avoid;page-break-after:avoid}
  .sign+.note{margin-top:14px}
  .note:has(+.sign){break-after:avoid;page-break-after:avoid}
  .ft{break-before:avoid;page-break-before:avoid}
  thead{display:table-header-group}
  .wd .nw{white-space:nowrap}
  /* سطر المجموع لا ينفرد في أول صفحة جديدة */
  .wd tbody tr:last-child:not(:first-child){break-before:avoid;page-break-before:avoid}
  table{width:100%;border-collapse:collapse;font-size:.83rem;margin-bottom:16px}
  /* جدول أعرض من الشاشة يُمرَّر بدل أن يُقصّ */
  .scrollx{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-bottom:16px}
  .scrollx table{margin-bottom:0;min-width:520px}
  @media print{.scrollx{overflow:visible}.scrollx table{min-width:0}}
  th{background:#F3EEE2;padding:8px 10px;text-align:right;font-weight:700;border-bottom:2px solid #E4DDCD;font-size:.78rem}
  td{padding:8px 10px;border-bottom:1px solid #EFE9DA}
  tr:last-child td{border-bottom:0}
  .pill{font-size:.72rem;font-weight:700;padding:3px 9px;border-radius:6px;display:inline-block}
  .pill.p{background:#E6F4EC;color:#137a50}
  .pill.l{background:#FBE9E7;color:#a5322c}
  .pill.u{background:#F3EEE2;color:#5C6B67}
  .tot{display:table;width:100%;border-collapse:separate;border-spacing:5px 0;margin:0 0 18px;table-layout:fixed}
  .tot>div{display:table-cell;vertical-align:top;border:1px solid #E4DDCD;border-radius:10px;padding:11px;text-align:center;background:#FBF8F1}
  .tot .v{font-weight:700;font-size:1.15rem;color:#0E3A37}
  .tot .v.g{color:#1E9E6A}.tot .v.r{color:#D0453F}
  .tot .l{font-size:.7rem;color:#5C6B67;margin-top:3px}
  .due{background:#0E3A37;color:#EAF1EE;border-radius:12px;padding:16px 20px;display:table;width:100%;box-sizing:border-box;margin-bottom:18px}
  .due .l{display:table-cell;vertical-align:middle;text-align:right;font-size:.85rem;color:#B9CCC7}
  .due .v{display:table-cell;vertical-align:middle;text-align:left;font-weight:700;font-size:1.7rem;color:#E7C877;white-space:nowrap;padding-inline-start:14px}
  .note{border-inline-start:3px solid #B8791F;background:#FBF1DF;padding:11px 14px;border-radius:8px;font-size:.78rem;color:#8a5a11;margin-bottom:14px}
  .sign{display:table;width:100%;border-collapse:separate;border-spacing:15px 0;margin:26px 0 0;font-size:.82rem;table-layout:fixed}
  .sign>div{display:table-cell;width:50%;vertical-align:top;border-top:1px solid #E4DDCD;padding-top:8px;color:#5C6B67}
  .ft{margin-top:22px;border-top:1px solid #E4DDCD;padding-top:12px;font-size:.68rem;color:#5C6B67;line-height:1.6;text-align:center}
  .noprint{margin:18px 0;text-align:center}
  .noprint button{margin:0 4px}
  .noprint button{font-family:inherit;font-weight:600;font-size:.9rem;padding:10px 20px;border-radius:9px;border:0;cursor:pointer}
  .noprint .a{background:#0E3A37;color:#F6F1E4}
  .noprint .b{background:#fff;color:#0E3A37;border:1px solid #E4DDCD}
  @media print{
    .noprint{display:none}
    /* الورق: مسافات أضيق بنفس حجم الخط، فلا تخرج صفحة ثانية لسطر واحد */
    body{line-height:1.55}
    .hd{padding:13px 18px} h1{margin-top:15px} h2{margin:14px 0 7px} .sub{margin-bottom:11px}
    th,td{padding:6px 9px} table{margin-bottom:12px}
    .grid,.tot,.due{margin-bottom:12px} .box{padding:9px 13px} .tot>div{padding:8px} .due{padding:12px 18px}
    .note{padding:8px 12px;margin-bottom:10px} .sign{margin-top:16px} .ft{margin-top:14px;padding-top:9px;line-height:1.45}
  }
  /* الجوال (أقل من 480px): الترويسة والصندوقان المتجاوران والمربّعات تتراكب بدل أن تفيض */
  @media screen and (max-width:480px){
    body{padding:10px}
    .hd,.hd .lg,.hd .meta{display:block}
    .hd .meta{text-align:right;margin-top:10px}
    .grid,.sign{display:block}
    .grid .box,.sign>div{display:block;width:100%;margin-bottom:8px}
    .tot{display:flex;flex-wrap:wrap;gap:5px}
    .tot>div{display:block;flex:1 1 42%}
    .due,.due .l,.due .v{display:block;text-align:right}
    .due .v{padding:6px 0 0}
  }
  /* ── سطر المصدر: تجربة نشطة ── */
  .madeby{margin:18px 0 0;padding-top:9px;border-top:1px solid #E4DDCD;
      font-size:.72rem;color:#8C8579;text-align:center;letter-spacing:.2px}
  .madeby b{font-weight:700;color:#6E675C}
  /* ── علامة مائية: انتهت التجربة بلا اشتراك ── */
  .wm{position:fixed;top:0;right:0;bottom:0;left:0;z-index:9999;pointer-events:none;
      display:flex;align-items:center;justify-content:center}
  .wm span{transform:rotate(-32deg);font-size:3.6rem;font-weight:800;letter-spacing:2px;
      color:rgba(208,69,63,.14);border:6px solid rgba(208,69,63,.14);
      padding:16px 46px;border-radius:18px;white-space:nowrap}
  .trialbar{background:#FBE9E7;border:1px solid #F5C6C2;color:#8f2b26;border-radius:10px;
      padding:11px 15px;margin:14px 0 0;font-size:.82rem;font-weight:600;line-height:1.75}
  /* ── النسخة الإنجليزية: الاتجاه من اليسار، والمحاذاة الثابتة (right/left) تنقلب ── */
  #wq-en{font-family:"Segoe UI",Roboto,Helvetica,Arial,"IBM Plex Sans Arabic",sans-serif;line-height:1.6}
  #wq-en .hd .lg,#wq-en .box .r>span:first-child,#wq-en th,#wq-en .due .l{text-align:left}
  #wq-en .hd .meta,#wq-en .box .r>span:last-child,#wq-en .due .v{text-align:right}
  #wq-en .box .r>span:last-child{padding-right:0;padding-left:10px}
  @media screen and (max-width:480px){#wq-en .hd .meta,#wq-en .due,#wq-en .due .l,#wq-en .due .v{text-align:left}}
  [hidden]{display:none!important}
</style></head><body>
<div class="noprint"><button class="a" id="wq-print" type="button">🖨️ طباعة / حفظ PDF</button>${en ? `<button class="b" id="wq-lang" type="button" data-ar-title="${title}" data-en-title="${en.title}">English</button>` : ""}<button class="b" id="wq-close" type="button">إغلاق</button></div>
<script nonce="${NONCE_MARK}">(function(){var p=document.getElementById("wq-print"),c=document.getElementById("wq-close");if(p)p.addEventListener("click",function(){window.print()});if(c)c.addEventListener("click",function(){window.close()});
var l=document.getElementById("wq-lang");if(!l)return;
function show(en){var a=document.getElementById("wq-ar"),e=document.getElementById("wq-en");if(!a||!e)return;a.hidden=en;e.hidden=!en;
document.documentElement.setAttribute("lang",en?"en":"ar");document.documentElement.setAttribute("dir",en?"ltr":"rtl");
document.title=l.getAttribute(en?"data-en-title":"data-ar-title")||document.title;l.textContent=en?"العربية":"English";
p.textContent=en?"🖨️ Print / Save PDF":"🖨️ طباعة / حفظ PDF";if(c)c.textContent=en?"Close":"إغلاق";}
l.addEventListener("click",function(){var e=document.getElementById("wq-en");show(!!(e&&e.hidden));});
document.addEventListener("DOMContentLoaded",function(){if(/^#en$/i.test(location.hash)||document.documentElement.getAttribute("data-start")==="en")show(true);});})();</script>
${mark === "wm" ? `<div class="wm"><span>نسخة تجريبية — غير معتمدة${en ? " · Trial copy — not valid" : ""}</span></div>` : ""}
${en ? `<div id="wq-ar">${inner}</div><div id="wq-en" lang="en" dir="ltr" hidden>${en.inner}</div>` : inner}
${mark === "brand" ? `<div class="madeby">أُنشئ عبر <b>وثيق</b> · watheqapp.com</div>` : ""}
${mark === "wm" ? `<div class="trialbar">
  انتهت فترة التجربة المجانية ولم يُفعَّل اشتراك، لذا تخرج المستندات بعلامة «نسخة تجريبية».
  لإصدار نسخة نهائية بلا علامة: فعّل اشتراكك عبر watheqdocs@gmail.com
</div>` : ""}
</body></html>`;

/** إعدادات الضريبة الخاصة بالعقار */
/* رمز QR (TLV بخمس خانات) — lib/einvoice.ts: zatcaTlvBase64 · decodeZatcaTlv للاختبار */

/**
 * صندوق QR داخل الفاتورة. الرسم عبر مكتبة qrcodejs من CDN داخل نافذة
 * الطباعة؛ وإن تعذّرت الشبكة يبقى نص Base64 ظاهرًا — وهو المحتوى
 * النظامي نفسه، فالفاتورة لا تفقد صلاحيتها بغياب الرسم.
 */
function zatcaQrBlock(sellerName: string, vatNo: string, total: number, vat: number, at?: string | null, sfx = ""): string {
  /* (مراجعة 29 سبتمبر 2026)
     • الاسم يدخل الرمز كما سُجّل لا مُهرَّبًا: «شركة أ & ب» كان يُرمَّز
       «شركة أ &amp; ب» فلا يطابق الاسم لدى الهيئة.
     • طول الحقل بايت واحد في TLV: اسمٌ فوق 255 بايت (نحو 128 حرفًا عربيًّا)
       يُفسد الرمز كله — يُقصّ على حدّ حرفٍ كامل.
     • الوقت: وقت إصدار الفاتورة الأصلي عند إعادة الطباعة (at)، لا لحظة
       الطباعة؛ وبلا أجزاء الثانية كأمثلة الهيئة. */
  const tlv = zatcaTlvBase64(unesc(sellerName), vatNo, qrTimestamp(at), total, vat);
  return `
<div style="display:flex;justify-content:flex-end;margin-top:14px">
  <div style="text-align:center">
    <div id="zatca-qr${sfx}" style="width:120px;height:120px;margin-inline-start:auto"></div>
    <div style="font-size:8px;color:#8A8477;max-width:200px;word-break:break-all;margin-top:4px" id="zatca-tlv${sfx}" title="محتوى رمز الاستجابة السريعة (TLV/Base64) — يُرسم رمزًا عند توفر الاتصال">${tlv}</div>
  </div>
</div>
${sfx ? "" : `<script nonce="${NONCE_MARK}" src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"><\/script>`}
<script nonce="${NONCE_MARK}">(function(){
  /* حمولة زاتكا تبقى مخفية دائمًا: كانت تظهر نصًّا خامًا طويلًا لو تعذّر
     تحميل مكتبة الرمز (شبكة ضعيفة أو حجب CDN)، فتخرج الفاتورة مشوّهة أمام
     المستأجر. الآن إمّا رمز سليم أو سطر يشرح، ولا شيء بينهما. */
  var tlv=document.getElementById("zatca-tlv${sfx}");
  if(tlv) tlv.style.display="none";
  try{
    new QRCode(document.getElementById("zatca-qr${sfx}"),{text:tlv.textContent,width:120,height:120,correctLevel:QRCode.CorrectLevel.M});
  }catch(e){
    var box=document.getElementById("zatca-qr${sfx}");
    if(box) box.innerHTML='<span style="font-size:.62rem;color:#8A8477">${sfx ? "The QR code appears when the document is opened online" : "رمز الاستجابة السريعة يظهر عند فتح المستند متصلًا بالإنترنت"}</span>';
  }
})();<\/script>`;
}

/** إعدادات الضريبة — وإن مُرّرت الوحدة تُقرَّر بحسبها (العمارة المختلطة) */
export const vatOf = (p: Property, t?: { unit_type?: string | null; vat_mode?: string | null } | null) => ({
  enabled: t ? unitVatApplies(t, p) : !!p.vat_enabled,
  rate: Number(p.vat_rate) || 15, inclusive: p.vat_inclusive !== false,
});
/**
 * المتأخر كما يُطالَب به فعلًا — مصدرٌ واحد لكل المستندات (مراجعة 29 سبتمبر 2026).
 *
 * amountDue يُحسب من الإيجار المخزَّن. في «شاملة» الإيجار المخزَّن فيه الضريبة،
 * وفي «مضافة فوق الإيجار» هو قبل الضريبة. فكانت المستندات تطبع 30,000 على
 * معرضٍ متأخر ثلاث دفعات بـ10,000 والمطالَب به 34,500 — والكشف نفسه يقول في
 * سطرٍ فوقه «المتأخر (شامل الضريبة) 34,500». لا تغيير في «شاملة» ولا بلا ضريبة.
 */
export const dueIncl = (st: { amountDue?: number | null }, v: { enabled: boolean; rate: number; inclusive: boolean }) =>
  v.enabled ? splitVat(Number(st.amountDue) || 0, v).total : (Number(st.amountDue) || 0);
/**
 * الضريبة في الدفعات المسجَّلة — داخلها أم فوقها.
 *
 * في وضع «شاملة» الدفعة المسجَّلة فيها الضريبة (11,500 = 10,000 + 1,500).
 * وفي «غير شاملة» يُسجَّل الإيجار قبل الضريبة (زرّ الدفعة الكاملة يسجّل
 * rent_amount، والعدّاد يعدّ به)، والمستأجر دفع الضريبة فوقه. كانت
 * المواضع الثلاثة تعامل الحالتين كأن الضريبة داخل المبلغ، فتطرحها منه:
 * إيراد المالك يظهر 85% من حقيقته، و«إجمالي المقبوض» أقل مما قبضه المكتب.
 */
export type PastVat = Record<string, { unit_type?: string | null; vat_mode?: string | null }>;
/** إعدادات الضريبة للمستأجرين السابقين — من نسخة صفّهم المحفوظة في الأرشيف */
export function pastVatOf(rows: { id: string; snapshot?: any }[] | null | undefined): PastVat {
  const out: PastVat = {};
  for (const r of rows || []) out[r.id] = { unit_type: r.snapshot?.unit_type ?? null, vat_mode: r.snapshot?.vat_mode ?? null };
  return out;
}
function vatOfPayments(p: Property & { tenants?: any[] },
  payments: { amount: number | string; unit?: string | null; tenant_id?: string | null; past_tenancy_id?: string | null; applies_to?: string | null }[],
  pastVat?: PastVat): { inside: number; onTop: number } {
  /* ضريبة كل دفعة بإعدادات من دفعها — لا من يسكن الوحدة الآن. كان مستأجر
     سابق معفًى تُحسب على دفعاته ضريبة لأن من خلفه خاضع (والعكس). */
  const byUnit: Record<string, any> = {}, byId: Record<string, any> = {};
  (p.tenants || []).forEach((t: any) => { if (t.unit) byUnit[String(t.unit)] = t; if (t.id) byId[t.id] = t; });
  let inside = 0, onTop = 0;
  for (const x of payments || []) {
    const t = (x.past_tenancy_id && pastVat?.[x.past_tenancy_id])
      || (x.tenant_id && byId[x.tenant_id])
      || (x.unit ? byUnit[String(x.unit)] : null);
    if (!t) continue;
    const v = vatOf(p, t);
    if (!v.enabled) continue;
    /* (11 أكتوبر 2026) سداد دين مرحَّل/دين مستأجر سابق: الدين يُرحَّل شاملًا الضريبة
       (renewContract وإعادة التأجير) — فضريبته داخل المبلغ. كانت تُضاف فوقه مرة ثانية
       في «مضافة فوق الإيجار»: سداد 1,000 يظهر 1,150 وصافي المالك يزيد ~130. */
    const debt = !!x.applies_to && x.applies_to !== "rent";
    const sp = splitVat(Number(x.amount) || 0, debt ? { ...v, inclusive: true } : v);
    if (v.inclusive || debt) inside += sp.vat; else onTop += sp.vat;
  }
  return { inside: Math.round(inside * 100) / 100, onTop: Math.round(onTop * 100) / 100 };
}

/** للاستعمال خارج هذا الملف (كشف التحصيل) — الضريبة بإعدادات من دفع */
export const vatOfPaymentsFor = (p: Property & { tenants?: any[] }, payments: any[], pastVat?: PastVat) => vatOfPayments(p, payments, pastVat);

/**
 * سجل الوحدات — لكل وحدة بطاقة: نوعها ووصفها، والمستأجر، والإيجار (الدفعة ×
 * الدورة = السنوي)، ومدة العقد، ومسدَّد حتى متى، والقادمة، والمتأخر. والشاغرة:
 * منذ متى وبآخر إيجار. وفوقها ملخّص العمارة بدالة «دخل العمارة» نفسها في صفحة
 * العقار — فلا يرى المالك رقمًا غير الذي يراه المكتب.
 *
 * طلب مكتب: «بعض الملّاك لا يدري الشقة أو المحل، وصفها، وكم إيجارها». كان
 * تقرير العمارة جدولًا بسبعة أعمدة بلا نوع ولا وصف ولا سنوي، والكشف المجمّع
 * جدولًا عريضًا لا يُقرأ على الجوال — والملّاك يفتحون الرابط على الجوال.
 * بطاقات تلتفّ على أي عرض، وتُطبع اثنتين في السطر. لا جوال المستأجر ولا هويته.
 */
function unitsRegisterHTML(p: any, tenants: any[], g: any, issuer: any = {}): string {
  /* نسخة ثالثة من حلّ العتبات كانت هنا — الآن من lib/contract-state وحده.
     و`g` تصل محلولةً أصلًا، فنُبقيها إن جاءت كاملة ونحلّها إن لم تكن. */
  const win = (g && g.soonDays && g.imminentDays && g.expiringDays)
    ? g : statusWindows(p, issuer);
  const rr = annualRentRoll(tenants);
  const kinds: Record<string, number> = {};
  for (const t of tenants) { const k = t.unit_type ? (UNIT_TYPE_AR[String(t.unit_type)] || "وحدة") : unitLabel(p.property_type); kinds[k] = (kinds[k] || 0) + 1; }
  const kindLine = Object.entries(kinds).map(([k, n]) => countAr(n, k)).join(" · ");
  /* (30 سبتمبر 2026) الدخل السنوي بلا ضريبة: الضريبة أمانة للهيئة لا دخل للمالك،
     وannualRentRoll يجمع الإيجار المخزَّن (شاملًا الضريبة في وضع «شاملة»). نفس
     شرط الإدخال: مشغولة بعقد سارٍ. */
  const annualBase = Math.round(tenants.reduce((a, t) => {
    if (isVacant(t)) return a;
    const cs = contractState(t, {});
    if (cs.daysToEnd !== null && cs.daysToEnd < 0) return a;
    const per = defaultTermPeriods((t.payment_frequency || "monthly") as any) || 0;
    return a + splitVat(Number(t.rent_amount) || 0, vatOf(p, t)).base * per;
  }, 0));
  const anyVat = tenants.some((t) => vatOf(p, t).enabled);
  const incomeOf = PROP_THE[String(p.property_type || "")] || "العقار";
  const sorted = [...tenants].sort((a, b) => String(a.unit || "").localeCompare(String(b.unit || ""), "ar", { numeric: true }));
  const KV = (k: string, v: string) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px dashed #E3E8E6"><span style="color:#5C6B67;white-space:nowrap">${k}</span><span style="text-align:left">${v}</span></div>`;
  const card = (t: any) => {
    const vac = isVacant(t); const st = contractState(t, win);
    const type = t.unit_type ? (UNIT_TYPE_AR[String(t.unit_type)] || "وحدة") : unitLabel(p.property_type);
    /* العدد يطابق المعدود: غرفة واحدة · غرفتان · 3 غرف · 11 غرفة (countAr) */
    const desc = unitSpecs(t);
    const inst = splitVat(Number(t.rent_amount) || 0, vatOf(p, t)).total;
    const perYear = defaultTermPeriods((t.payment_frequency || "monthly") as any) || 0;
    const annual = Math.round(inst * perYear * 100) / 100;
    const hij = (d?: string | null) => (String(t.calendar) === "hijri" && d ? ` <span style="font-size:.7em;color:#5C6B67">(${hijriText(d)})</span>` : "");
    /* الشارة نفسها التي في اللوحة (unitStatus) — والعقد المنتهي يُسمّى باسمه */
    const key = unitStatus(t, st as any);
    const PC: Record<string, string> = { late: "l", partial: "l", due: "u", soon: "u", expiring: "u", incomplete: "u", ok: "p" };
    const pill = `<span class="pill ${PC[key] || ""}">${unitStatusLabel(key, st)}</span>`;
    /* الدفعة السنوية لا تُكرَّر: «12,000 سنوي = 12,000 سنويًّا» → «12,000 سنويًّا» */
    const rentLine = perYear === 1 && Math.abs(annual - inst) < 0.005
      ? `<b>${sar(inst)}</b> سنويًّا`
      : `${sar(inst)} ${freqLabel(t.payment_frequency)} = <b>${sar(annual)}</b> سنويًّا`;
    let body = "";
    if (vac) {
      const vd = vacancyDays(t.move_out_date);
      /* «منذ 3 يومًا» → «منذ 3 أيام»، و«منذ 0 يومًا» → «منذ اليوم» */
      body += KV("شاغرة منذ", vd !== null ? `${daysOrToday(vd)}${t.move_out_date ? ` (${arDate(t.move_out_date)})` : ""}` : "—");
      if (Number(t.rent_amount) > 0) body += KV("آخر إيجار", rentLine);
      const owed = dueIncl({ amountDue: st.legacyArrears || 0 }, vatOf(p, t)) + (Number(t.carried_debt) || 0);
      if (owed > 0) body += KV("على المستأجر السابق", `<b style="color:#a5322c">${sar(owed)}</b>`);
    } else {
      const sched = buildSchedule(t as any);
      const paidN = Math.min(Number(t.paid_periods) || 0, sched.length);
      body += KV("المستأجر", String(t.name || "—"));
      body += KV("الإيجار", rentLine);
      body += KV("العقد", `${arDate(t.contract_start)}${hij(t.contract_start)} ← ${arDate(st.endDate)}${hij(st.endDate)}`);
      body += KV("مسدَّد حتى", paidN > 0 ? `دفعة ${arDate(sched[paidN - 1].date)}${hij(sched[paidN - 1].date)} <span style="color:#5C6B67">(${paidN} من ${sched.length})</span>` : "لم تُسدَّد دفعة من هذا العقد");
      /* «القادمة» لتاريخ حلّ أو مضى تُقرأ «لم تحن بعد» — فتُسمّى «مستحقة» */
      if (st.upcomingDate) body += KV(st.upcomingDate <= today() ? "مستحقة" : "القادمة", `${arDate(st.upcomingDate)}${hij(st.upcomingDate)} · ${sar(inst)}`);
      const due = dueIncl(st, vatOf(p, t)), car = Number(t.carried_debt) || 0;
      /* «المتأخر 0 + 4,000 دين مرحَّل» يُقرأ متناقضًا — الصفر لا يُطبع */
      body += KV("المتأخر", due + car > 0
        ? (due > 0 ? `<b style="color:#a5322c">${sar(due)}</b>${car > 0 ? ` <span style="color:#9A4B00">+ ${sar(car)} متأخرات سابقة</span>` : ""}`
          : `<span style="color:#9A4B00"><b>${sar(car)}</b> متأخرات من مدة سابقة</span>`)
        /* في فترة السماح: مستحق لم يتأخر بعد — كما تقول اللوحة، لا «لا شيء» وحدها */
        : st.inGrace ? `<span style="color:#9A4B00">لا شيء بعد — فترة سماح ${st.graceDaysLeft > 0 ? `(${daysAr(st.graceDaysLeft, true)})` : ""}</span>`
        : `<span style="color:#137a50">لا شيء</span>`);
    }
    /* عدادا الوحدة (v15) — للشاغرة والمؤجّرة: الرقم يتبع الوحدة لا المستأجر */
    if (t.elec_account && t.water_account) body += KV("العدادات", `كهرباء <span dir="ltr">${t.elec_account}</span> · ماء <span dir="ltr">${t.water_account}</span>`);
    else if (t.elec_account) body += KV("عداد الكهرباء", `<span dir="ltr">${t.elec_account}</span>`);
    else if (t.water_account) body += KV("عداد الماء", `<span dir="ltr">${t.water_account}</span>`);
    return `<div style="border:1px solid #D9E2DF;border-radius:10px;padding:8px 10px;break-inside:avoid;page-break-inside:avoid">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><b>${unitTitle(type, t.unit, "plain")}</b>${pill}</div>
      ${desc ? `<div style="font-size:.78em;color:#5C6B67;margin:2px 0 4px">${desc}</div>` : `<div style="height:4px"></div>`}
      <div style="font-size:.82em">${body}</div></div>`;
  };
  return `<div class="box" style="margin-bottom:8px">
    <div class="r"><span>الوحدات</span><span>${Object.keys(kinds).length > 1 ? `<b>${tenants.length}</b> — ${kindLine}` : `<b>${kindLine || tenants.length}</b>`}</span></div>
    <div class="r"><span>مؤجّرة بعقد سارٍ</span><span>${rr.occupied}${rr.vacant ? ` · شاغرة ${rr.vacant}` : ""}${rr.expired ? ` · انتهى عقدها ولم يُجدَّد ${rr.expired}` : ""}</span></div>
    <div class="r"><span>دخل ${incomeOf} السنوي</span><span><b>${sar(annualBase)}</b> ريال <span style="font-size:.72rem;color:#5C6B67">(إيجار سنة بالعقود السارية${anyVat ? "، قبل الضريبة" : ""})</span></span></div>
  </div>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px">${sorted.map(card).join("")}</div>`;
}

/** «دخل العمارة» كان ثابتًا حتى لمعرض أو فيلا — الاسم بنوع العقار */
const PROP_THE: Record<string, string> = { residential: "العمارة", mixed: "العمارة", showroom: "المعرض", office: "المبنى", warehouse: "المستودع", villa: "الفيلا", land: "الأرض" };

/** فترة السماح الخاصة بالعقار */
/** عتبات العقار مع عتبات المكتب — التعريف في lib/contract-state */
export const winOf = (p: Property, issuer?: Issuer | null) => statusWindows(p as any, issuer as any);

/* لا يُهرِّب مرتين (مراجعة 29 سبتمبر 2026): المدخلات تمرّ على scrub أولًا ثم
   تصل هنا، فكان «شركة أ & ب» يُطبع «شركة أ &amp; ب» في رأس كل مستند وتذييله.
   & التي تبدأ كيانًا مكتملًا تُترك؛ غيرها يُهرَّب كما كان. */
function escH(s: any): string {
  return String(s ?? "").replace(/&(?!(?:amp|lt|gt|quot|#39|#\d+);)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
/** عكس scrub — للنصّ الذي يدخل رمز QR لا صفحة HTML */
const unesc = (s: any) => String(s ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** اسم المكتب كما سجّله: اسم الفوترة أولًا ثم اسم المنشأة */
const issuerName = (i?: Issuer | null): string =>
  String((i as any)?.billing_name || (i as any)?.org_name || "").trim();

/**
 * ترويسة المستند = هوية **المكتب**، لا هوية وثيق.
 *
 * كانت ثابتة: ختم «و» واسم «وثيق» في صدر كل مستند تُصدره المكاتب — ومنها
 * رابط المالك الذي يفتحه مالك العقار وهو لا يعرف وثيق أصلًا، فيصل المستند
 * وكأن مُصدِره وثيق واسم المكتب سطر في المتن. اشتكى منها مكتب مشترك
 * (28 سبتمبر 2026) وهو محقّ: المُصدِر هو المكتب، ووثيق الأداة التي أعدّته.
 *
 * فإن سجّل المكتب اسمه فهو الترويسة، وأول حرف من اسمه هو الختم. وإن لم
 * يُسجَّل اسم بعد تبقى ترويسة وثيق كما كانت — فلا يخرج مستند بلا هوية.
 * وفاتورة الاشتراك تُستثنى: مُصدِرها وثيق فعلًا (تُستدعى بلا issuer).
 */
/**
 * (25 نوفمبر 2026 — طلب «الأولى») هوية المكتب على كل مستند: شعاره ولونه.
 *  - الشعار: إن رفعه المكتب يحلّ محلّ الختم، على بطاقة بيضاء (شعار داكن على ترويسة
 *    داكنة كان سيختفي). بلا شعار يبقى الختم بأول حرف من اسم المكتب.
 *  - اللون: لون الترويسة وصندوق المستحق والعناوين وزرّ الطباعة. بلا لون = لون وثيق.
 *    لون فاتح يقلب نص الترويسة داكنًا فيبقى مقروءًا.
 * القيمتان تُتحقَّقان هنا أيضًا (لا نثق بأي مصدر): لون #RRGGBB فقط، وشعار data:image
 * png/jpeg/webp فقط — فلا svg ولا رابط خارجي (سياسة المستند لا تسمح إلا بـ data:).
 */
export const brandColorOf = (issuer?: any): string | null => {
  const c = String(issuer?.brand_color || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : null;
};
export const brandLogoOf = (issuer?: any): string | null => {
  const l = String(issuer?.brand_logo || "");
  return l.length <= 120000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(l) ? l : null;
};
const hexMix = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + pa.map((x, i) => Math.round(x + (pb[i] - x) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
};
const luminance = (c: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const brandCss = (issuer?: any): string => {
  const c = brandColorOf(issuer);
  const logo = brandLogoOf(issuer);
  let css = logo ? `.hd .logo{display:inline-block;vertical-align:middle;margin-inline-end:11px;background:#fff;border-radius:10px;padding:4px 6px;height:48px;max-width:130px;object-fit:contain}` : "";
  if (c) {
    const light = luminance(c) > 0.4;
    const ink = light ? "#0B211F" : "#FFFFFF";
    const soft = light ? hexMix(c, "#000000", 0.55) : hexMix(c, "#FFFFFF", 0.7);
    const dark = light ? hexMix(c, "#000000", 0.15) : hexMix(c, "#000000", 0.3);
    /* العناوين على ورق أبيض: لون فاتح لا يُقرأ — نغمّقه */
    const head = light ? hexMix(c, "#000000", 0.55) : c;
    css += `.hd,.due,.noprint .a{background:${c}}.hd,.due{color:${ink}}.hd .meta,.due .l{color:${soft}}`
      + `.seal{background:${dark};color:${ink};box-shadow:inset 0 0 0 2px ${soft}55}`
      + (light ? `.hd .meta b,.due .v{color:${ink}}.noprint .a{color:${ink}}` : "")
      + `h1,h2,.tot .v,.noprint .b{color:${head}}`;
  }
  return css ? `<style>${css}</style>` : "";
};
/** لون المكتب مقروءًا على ورق أبيض (يُغمَّق إن كان فاتحًا) — للعناوين خارج الترويسة */
export const brandInkOf = (issuer?: any): string | null => {
  const c = brandColorOf(issuer);
  return c ? (luminance(c) > 0.4 ? hexMix(c, "#000000", 0.55) : c) : null;
};
/** حرف الختم: «مكتب تميز» ← «ت»، و«مكتب الأفق» ← «أ» لا «ا» */
const sealOf = (name: string) => name.replace(/^(مكتب|شركة|مؤسسة|وكالة)\s+/, "").trim().replace(/^ال(?=\S{2})/, "")[0] || name[0];
const brandMark = (issuer: any, seal: string) => {
  const logo = brandLogoOf(issuer);
  return logo ? `<img class="logo" src="${logo}" alt="">` : `<div class="seal">${escH(seal)}</div>`;
};

const header = (docTitle: string, docNo: string, issuer?: Issuer | null, date?: string | null) => {
  const name = issuerName(issuer);
  /* الختم حرف واحد: «مكتب تميز» → «ت» لا «م» */
  const seal = name ? (sealOf(name)) : "و";
  return `${name ? brandCss(issuer) : ""}
<div class="hd">
  <div class="lg">${name ? `${brandMark(issuer, seal)}<div><div class="t">${escH(name)}</div></div>` : logoSvg(46, "#FFFFFF", LOGO_GOLD_SOFT)}</div>
  <div class="meta">${docTitle}<b>${docNo}</b>التاريخ: ${arDate(date || today())}</div>
</div>`;
};

/**
 * التذييل: بيانات تواصل **المكتب** لا وثيق.
 *
 * كان يضع بريد وثيق ورقمها ورقم وثيقة العمل الحر في مستند يسلّمه المكتب
 * لمالكه أو مستأجره — أي أننا نضع قناة اتصالنا أمام عميل المكتب. يبقى
 * سطر إخلاء المسؤولية لأنه يحمي الطرفين، ويُختصر إلى سطر واحد هادئ.
 * وبلا مكتب (فاتورة اشتراك وثيق) يعود التذييل الأصلي كاملًا.
 */
const footer = (issuer?: Issuer | null) => {
  const name = issuerName(issuer);
  if (!name) return `
<div class="ft">
  صدر هذا المستند عبر منصة وثيق — أداة تنظيمية لإدارة الأملاك.<br>
  وثيق لا يقدّم خدمات قانونية أو محاسبية، ولا يستلم أو يحوّل أي مبالغ. هذا المستند للاستخدام الإداري بين الطرفين، ومسؤولية اعتماده على مُصدِره.<br>
  <b>وثيقة عمل حر رقم FL-763162251</b> — وزارة الموارد البشرية والتنمية الاجتماعية<br>
  watheqdocs@gmail.com · تليجرام: ‎+966550165210
</div>`;
  const phone = String((issuer as any)?.billing_phone || "").trim();
  const cr = String((issuer as any)?.cr_number || "").trim();
  const line = [escH(name), phone ? escH(phone) : "", cr ? `س.ت ${escH(cr)}` : ""].filter(Boolean).join(" · ");
  return `
<div class="ft">
  <b>${line}</b><br>
  مستند إداري صادر عن ${escH(name)} للاستخدام بين الطرفين، ومسؤولية اعتماده على مُصدِره.<br>
  أُعدّ عبر منصة وثيق — أداة تنظيمية لا تقدّم خدمات قانونية أو محاسبية، ولا تستلم ولا تحوّل أي مبالغ.
</div>`;
};

/** ترويسة النسخة الإنجليزية — هوية المكتب كما سجّلها (الاسم لا يُترجم) */
const headerEn = (docTitle: string, docNo: string, issuer?: Issuer | null, date?: string | null) => {
  const name = issuerName(issuer);
  const seal = name ? (sealOf(name)) : "W";
  return `${name ? brandCss(issuer) : ""}
<div class="hd">
  <div class="lg">${name ? `${brandMark(issuer, seal)}<div><div class="t">${escH(name)}</div></div>` : logoSvg(46, "#FFFFFF", LOGO_GOLD_SOFT)}</div>
  <div class="meta">${docTitle}<b dir="auto">${docNo}</b>Date: ${enDate(date || today())}</div>
</div>`;
};
const footerEn = (issuer?: Issuer | null) => {
  const name = issuerName(issuer);
  const phone = String((issuer as any)?.billing_phone || "").trim();
  const cr = String((issuer as any)?.cr_number || "").trim();
  const line = [name ? escH(name) : "", phone ? `<span dir="ltr">${escH(phone)}</span>` : "", cr ? `CR ${escH(cr)}` : ""].filter(Boolean).join(" · ");
  return `
<div class="ft">
  ${line ? `<b>${line}</b><br>` : ""}
  Administrative document issued by ${name ? escH(name) : "the issuer"} for use between the parties; the issuer is responsible for it.<br>
  Prepared with Watheq — an organisational tool that provides no legal or accounting services and does not receive or transfer any funds.
</div>`;
};

/** كشف حساب مستأجر — كامل الدفعات والأرصدة */
/**
 * كشف حساب المستأجر بنمطين:
 *  - brief  (مختصر): بيانات العقد الأساسية + الملخص المالي + الرصيد + المدفوعات المستلمة.
 *  - full   (شامل): كل ذلك + مواصفات الوحدة والعدادات وحسابات المرافق + جدول كل الدفعات
 *    بحالاتها + استخدام العقار والمالك. بعض الملّاك يريدونه كاملًا للتوثيق، وبعضهم صفحة واحدة.
 */
export function statementHTML(t: Tenant, p: Property, issuer: Issuer = {}, payments: PaymentRow[] = [], mode: "brief" | "full" = "full") {
  // تعقيم المدخلات (انظر scrub أعلاه)
  t = scrub(t);
  p = scrub(p);
  issuer = scrub(issuer);
  payments = scrub(payments);
  /* الكشف يُرسل للمستأجر: الدفعة المعكوسة وعكسها يسقطان معًا، ولا معرّف
     ولا ملاحظة تشغيلية تخرج. والإجمالي يبقى من الدفتر كاملًا — فهو واحد. */
  const shownPays = visiblePayments(payments as any[]);
  const st = contractState(t, winOf(p, issuer));
  const rows = buildSchedule(t);
  const ul = unitWordFor((t as any).unit_type, p.property_type);
  const who = issuer.billing_name || issuer.org_name || p.manager || "إدارة الأملاك";
  const v = vatOf(p, t);
  /* المبلغ كما دفعه المستأجر: قسط «مضافة فوق الإيجار» يُسجَّل قبل الضريبة فنُظهره شاملًا؛
     سداد المتأخرات السابقة/دين سابق شاملٌ أصلًا فلا يُضاف عليه (11 أكتوبر 2026) */
  const grossPay = (r: any) => (v.enabled && !v.inclusive && (!r.applies_to || r.applies_to === "rent"))
    ? splitVat(Number(r.amount) || 0, v).total : (Number(r.amount) || 0);
  const unit = splitVat(Number(t.rent_amount) || 0, v);      // تفصيل الدفعة الواحدة
  /* (v101) القسط الأخير المختلف: الفرق عن القسط المعتاد يُضاف للإجمالي والمسدَّد */
  const lastAdj = (() => { const l = lastInstallmentOf({ ...t, contract_periods: rows.length || t.contract_periods }); return l === null ? 0 : splitVat(l - (Number(t.rent_amount) || 0), v).total; })();
  const totalContract = Math.round((unit.total * rows.length + lastAdj) * 100) / 100;
  /* (30 سبتمبر 2026) السداد الجزئي بالضريبة كبقية الأرقام: في «غير شاملة» كان
     يُطبع قبل الضريبة (5,000) بجوار دفعات شاملة (11,500)، و«المسدَّد» لا يشمله
     أصلًا — فالمسدَّد + المتأخر لا يساوي قيمة ما حلّ. */
  const partialIncl = st.hasPartial ? splitVat(Number(st.partial) || 0, v).total : 0;
  const totalPaid = Math.round((st.paid * unit.total + (rows.length && st.paid >= rows.length ? lastAdj : 0) + partialIncl) * 100) / 100;
  const dueSplit = splitVat(st.amountDue, v);                 // تفصيل الرصيد المستحق
  /* حالة صفّ الجدول من contractState لا من buildSchedule: الجدول كان يَسِم قسطًا
     حلّ اليوم (داخل فترة السماح) «متأخرة» والمربّع فوقه يقول «0 متأخرة». القسط
     متأخر فقط إن كان ضمن ما حلّ بعد السماح (st.due). */
  const rowStatus = (r: { n: number; status: string }) =>
    r.status === "late" && r.n > (Number(st.due) || 0) ? "grace" : r.status;
  /* الدين المرحَّل من مدة سابقة: كان غائبًا عن الكشف كله، فيستلم المستأجر
     كشفًا لا يذكر 4,500 عليه. الآن سطرٌ ظاهر، ويدخل الرصيد الإجمالي. */
  const carried = Math.max(0, Number((t as any).carried_debt) || 0);
  const balance = Math.round((dueIncl(st, v) + carried) * 100) / 100;
  /* (24 نوفمبر 2026 — فحص محاسبي) «مسدَّد قبل بدء التسجيل»: العقد المرفوع من إكسل بدفعات سُدّدت
     يُحسب مسدَّدًا ولا سندات لها، فلا يطابق «إجمالي المستلم» «المسدَّد» ويسأل المحاسب أين الفرق.
     الفرق يُذكر سطرًا صريحًا ولا يدخل المستلم. الدفعات هنا دفعات المدة الحالية (term_started_at). */
  const rentReceived = Math.round(payments.filter((r: any) => !r.applies_to || r.applies_to === "rent")
    .reduce((a, r) => a + grossPay(r), 0) * 100) / 100;
  const opening = Math.round((totalPaid - rentReceived) * 100) / 100;
  const openingRow = opening > 0.5;

  const body = `
${header(mode === "full" ? "كشف حساب شامل" : "كشف حساب مختصر", `${t.name}`, issuer)}
<h1>كشف حساب ${unitTitle(ul, t.unit)}</h1>
<div class="sub">${p.name}${p.address ? ` — ${p.address}` : ""}${p.city ? `، ${p.city}` : ""} · ${typeLabel(p.property_type)}</div>

<div class="grid">
  <div class="box">
    <h3>بيانات المؤجّر</h3>
    <div class="r"><span>الاسم</span><span>${who}</span></div>
    ${issuer.cr_number ? `<div class="r"><span>السجل التجاري</span><span>${issuer.cr_number}</span></div>` : ""}
    ${issuer.vat_number ? `<div class="r"><span>الرقم الضريبي</span><span>${issuer.vat_number}</span></div>` : ""}
    ${issuer.billing_phone ? `<div class="r"><span>للتواصل</span><span>${issuer.billing_phone}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>بيانات المستأجر</h3>
    <div class="r"><span>الاسم</span><span>${t.name}</span></div>
    ${t.national_id ? `<div class="r"><span>الهوية / السجل</span><span>${t.national_id}</span></div>` : ""}
    ${t.phone ? `<div class="r"><span>الجوال</span><span>${t.phone}</span></div>` : ""}
    ${(() => { const r = unitRowPair(ul, t.unit); return r ? `<div class="r"><span>${r[0]}</span><span>${r[1]}</span></div>` : ""; })()}
  </div>
</div>

<div class="grid">
  <div class="box">
    <h3>بيانات العقد</h3>
    ${t.contract_no ? `<div class="r"><span>رقم العقد</span><span dir="ltr"><b>${t.contract_no}</b></span></div>` : ""}
    <div class="r"><span>الوحدة</span><span>${unitDesc(t, p)}</span></div>
    ${p.usage ? `<div class="r"><span>استخدام العقار</span><span>${USAGE_AR[String(p.usage)] || p.usage}</span></div>` : ""}
    ${t.first_due ? `<div class="r"><span>أول استحقاق</span><span>${arDateH(t.first_due)}</span></div>` : ""}
    <div class="r"><span>بداية العقد</span><span>${arDateH(t.contract_start)}</span></div>
    <div class="r"><span>نهاية العقد</span><span>${arDateH(st.endDate)}</span></div>
    <div class="r"><span>دورة السداد</span><span>${freqLabel(t.payment_frequency)}</span></div>
    <div class="r"><span>دفعة الإيجار${v.enabled ? " (شاملة الضريبة)" : ""}</span><span>${sar(unit.total)} ريال</span></div>
    ${v.enabled ? `<div class="r"><span>منها إيجار أساسي</span><span>${sar(unit.base)} ريال</span></div>
    <div class="r"><span>ضريبة القيمة المضافة (${v.rate}%)</span><span>${sar(unit.vat)} ريال</span></div>` : ""}
  </div>
  <div class="box">
    <h3>ملخّص مالي</h3>
    <div class="r"><span>إجمالي قيمة العقد</span><span>${sar(totalContract)} ريال</span></div>
    <div class="r"><span>المسدَّد${v.enabled ? " (شامل الضريبة)" : ""}</span><span>${sar(totalPaid)} ريال</span></div>
    ${/* «غير شاملة»: المتأخر المسجَّل قبل الضريبة، والمستأجر مطالَب بها فوقه.
         كان الكشف يقول «المتأخر 10,000 — منه ضريبة 1,500» والمطالَب به 11,500. */ ""}
    <div class="r"><span>المتأخر${v.enabled ? " (شامل الضريبة)" : ""}</span><span>${sar(v.enabled ? dueSplit.total : st.amountDue)} ريال</span></div>
    ${v.enabled && st.amountDue > 0 ? `<div class="r"><span>منه ضريبة</span><span>${sar(dueSplit.vat)} ريال</span></div>` : ""}
    ${st.hasPartial ? `<div class="r"><span>منه سداد جزئي${v.enabled ? " (شامل الضريبة)" : ""}</span><span>${sar(partialIncl)} ريال</span></div>` : ""}
    ${carried > 0 ? `<div class="r"><span>متأخرات من مدة سابقة</span><span>${sar(carried)} ريال</span></div>` : ""}
    ${/* كانت «الدفعة القادمة» تعرض أقدم دفعة غير مسدَّدة — تاريخًا ماضيًا حين
         يكون على المستأجر متبقٍّ من دفعة سابقة. والكشف يُرسل للمستأجر نفسه.
         الآن: المتأخر بتاريخه، والقادمة بتاريخها الحقيقي. */
      st.amountDue > 0 && st.nextDueDate && (st.daysToNextDue ?? 0) < 0
        ? `<div class="r"><span>متأخر منذ</span><span>${arDate(st.nextDueDate)}</span></div>` : ""}
    ${/* غياب الحقل (undefined) غير انعدام الدفعات (null): الأول يعني نسخة أقدم
         من contracts.ts لم تحسبه — فنعود للتاريخ القديم بدل أن نقول للمستأجر
         كذبًا «لا دفعات قادمة». */ ""}
    <div class="r"><span>الدفعة القادمة</span><span>${
      st.upcomingDate ? arDate(st.upcomingDate)
      : st.upcomingDate === null
        ? (st.endDate && (st.daysToEnd ?? -1) >= 0 ? `مع تجديد العقد (ينتهي ${arDate(st.endDate)})` : "لا دفعات قادمة في العقد")
      : arDate(st.nextDueDate)}</span></div>
  </div>
</div>

<div class="tot">
  <div><div class="v">${rows.length}</div><div class="l">إجمالي الدفعات</div></div>
  <div><div class="v g">${st.paid}</div><div class="l">مسدّدة</div></div>
  <div><div class="v r">${st.unpaid}</div><div class="l">متأخرة</div></div>
  ${/* «قادمة» = ما لم يُسدَّد ولم يحلّ. كانت rows − due، فمن سدّد مقدّمًا
       ظهرت مربّعاته «12 إجمالي · 8 مسدّدة · 0 متأخرة · 8 قادمة» = 16 */ ""}
  <div><div class="v">${Math.max(0, rows.length - Math.max(st.paid, st.due))}</div><div class="l">قادمة</div></div>
</div>

${balance > 0 ? `<div class="due"><span class="l">الرصيد المستحق حتى تاريخه${v.enabled ? " (شامل الضريبة)" : ""}</span><span class="v">${sar(balance)} ريال</span></div>` : ""}

${mode === "full" ? `
<h1 style="font-size:1rem">بيانات الوحدة</h1>
<div class="grid">
  <div class="box">
    <div class="r"><span>الوحدة</span><span>${unitDesc(t, p)}</span></div>
    ${(t as any).elec_account ? `<div class="r"><span>حساب الكهرباء</span><span dir="ltr">${(t as any).elec_account}</span></div>` : ""}
    ${(t as any).water_account ? `<div class="r"><span>حساب الماء</span><span dir="ltr">${(t as any).water_account}</span></div>` : ""}
    ${(t as any).meter_elec_in ? `<div class="r"><span>قراءة الكهرباء عند التسليم</span><span dir="ltr">${(t as any).meter_elec_in}</span></div>` : ""}
    ${(t as any).meter_water_in ? `<div class="r"><span>قراءة الماء عند التسليم</span><span dir="ltr">${(t as any).meter_water_in}</span></div>` : ""}
    ${(t as any).deposit_amount ? `<div class="r"><span>مبلغ الضمان</span><span>${sar(Number((t as any).deposit_amount) || 0)} ريال</span></div>` : ""}
  </div>
  <div class="box">
    <div class="r"><span>العقار</span><span>${p.name}${p.city ? ` — ${p.city}` : ""}</span></div>
    ${p.address ? `<div class="r"><span>العنوان</span><span>${p.address}</span></div>` : ""}
    ${(p as any).owner_name ? `<div class="r"><span>المالك</span><span>${(p as any).owner_name}</span></div>` : ""}
    ${p.usage ? `<div class="r"><span>الاستخدام</span><span>${USAGE_AR[String(p.usage)] || p.usage}</span></div>` : ""}
    <div class="r"><span>التقويم المعتمد للأقساط</span><span>${(t as any).calendar === "hijri" ? "هجري (أم القرى)" : "ميلادي"}</span></div>
  </div>
</div>

<h1 style="font-size:1rem">تفصيل الدفعات</h1>
<table>
  <thead><tr><th>#</th><th>تاريخ الاستحقاق</th>${v.enabled ? "<th>الأساس</th><th>الضريبة</th>" : ""}<th>الإجمالي (ريال)</th><th>الحالة</th></tr></thead>
  <tbody>
    ${rows.map((r) => { const x = splitVat(r.amount, v); return `<tr>
      <td>${r.n}</td><td>${arDate(r.date)}</td>
      ${v.enabled ? `<td>${sar(x.base)}</td><td>${sar(x.vat)}</td>` : ""}
      <td>${sar(x.total)}</td>
      <td>${rowStatus(r) === "paid" ? '<span class="pill p">مسدّدة</span>'
          : rowStatus(r) === "partial" ? '<span class="pill u">سداد جزئي</span>'
          : rowStatus(r) === "late" ? '<span class="pill l">متأخرة</span>'
          : rowStatus(r) === "grace" ? `<span class="pill u">${st.inGrace ? "مستحقة — فترة سماح" : "مستحقة — لم تتأخر بعد"}</span>`
          : '<span class="pill u">قادمة</span>'}</td>
    </tr>`; }).join("")}
  </tbody>
</table>` : ""}

${shownPays.length ? `
<h1 style="font-size:1rem">المدفوعات المستلمة</h1>
<table>
  <thead><tr><th>#</th><th>تاريخ الاستلام</th><th>المبلغ (ريال)${v.enabled && !v.inclusive ? " شامل الضريبة" : ""}</th><th>طريقة السداد</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${shownPays.map((r: any, i: number) => `<tr>
      <td>${i + 1}</td>
      <td>${r.paid_on ? arDate(r.paid_on) : "—"}</td>
      <td>${sar(grossPay(r))}</td>
      <td>${payMethod(r)}</td>
      <td>${[r.receipt_no ? `<span dir="ltr" style="font-variant-numeric:tabular-nums">سند ${escH(r.receipt_no)}</span>` : "", r.applies_to === "carried" ? "سداد متأخرات سابقة" : r.applies_to === "past_debt" ? "سداد دين سابق" : "", r.note ? escH(r.note) : ""].filter(Boolean).join(" · ") || "—"}</td>
    </tr>`).join("")}
    <tr style="background:#F3EEE2;font-weight:700">
      <td colspan="2">إجمالي المستلم</td>
      <td>${sar(payments.reduce((a, r) => a + grossPay(r), 0))}</td>
      <td colspan="2">${countAr(shownPays.length, "عملية")}</td>
    </tr>
    ${openingRow ? `<tr><td colspan="2">مسدَّد قبل بدء التسجيل في المنصة (رصيد افتتاحي)</td><td>${sar(opening)}</td><td colspan="2">بلا سندات — أُدخل عددَ دفعات مسدَّدة</td></tr>
    <tr style="font-weight:700"><td colspan="2">إجمالي المسدَّد من العقد</td><td>${sar(totalPaid)}</td><td colspan="2">يطابق «المسدَّد» أعلاه</td></tr>` : ""}
  </tbody>
</table>
<div class="note" style="border-inline-start-color:#1E9E6A;background:#E6F4EC;color:#137a50">
  هذا الجدول مستخرج من سجل المدفوعات الموثّق في المنصة بتواريخه وطرق سداده، ويصلح للمطابقة مع سجلاتكم.
</div>` : `
<div class="note">لا توجد مدفوعات موثّقة في سجل المنصة لهذا العقد حتى تاريخه. الأرصدة أعلاه مستنتجة من دورة العقد وعدد الدفعات المسجّلة.${openingRow ? ` المسدَّد (${sar(opening)} ريال) سُدّد قبل بدء التسجيل في المنصة (رصيد افتتاحي).` : ""}</div>`}

<div class="note">كشف استرشادي صادر آليًّا من بيانات العقد المسجّلة. يُرجى مطابقته مع سجلاتكم، وإشعارنا بأي فرق.</div>

<div class="sign">
  <div>المؤجّر / الوكيل: ${who}<br><br>التوقيع: ________________</div>
  <div>المستأجر: ${t.name}<br><br>التوقيع: ________________</div>
</div>
${footer(issuer)}`;
  /* ── النسخة الإنجليزية: القيم نفسها المحسوبة أعلاه ── */
  const ulE = unitWordEn((t as any).unit_type, p.property_type);
  const whoE = issuer.billing_name || issuer.org_name || p.manager || "Property management";
  const unitDescE = `${ulE} no. (<bdi>${t.unit || "—"}</bdi>)${[
    Number((t as any).rooms) > 0 ? `${(t as any).rooms} ${Number((t as any).rooms) === 1 ? "room" : "rooms"}` : "",
    Number((t as any).baths) > 0 ? `${(t as any).baths} ${Number((t as any).baths) === 1 ? "bathroom" : "bathrooms"}` : "",
    Number((t as any).acs) > 0 ? `${(t as any).acs} ${Number((t as any).acs) === 1 ? "A/C" : "A/Cs"}` : ""].filter(Boolean).map((x, i) => (i ? " · " : " — ") + x).join("")}`;
  const vatE = v.enabled ? " (incl. VAT)" : "";
  const titleE = mode === "full" ? "Full account statement" : "Brief account statement";
  const upcomingE = st.upcomingDate ? enDate(st.upcomingDate)
    : st.upcomingDate === null
      ? (st.endDate && (st.daysToEnd ?? -1) >= 0 ? `With contract renewal (ends ${enDate(st.endDate)})` : "No further instalments in the contract")
    : enDate(st.nextDueDate);
  const statusE = (r: { n: number; status: string }) => rowStatus(r) === "paid" ? '<span class="pill p">Paid</span>'
    : rowStatus(r) === "partial" ? '<span class="pill u">Partly paid</span>'
    : rowStatus(r) === "late" ? '<span class="pill l">Overdue</span>'
    : rowStatus(r) === "grace" ? `<span class="pill u">${st.inGrace ? "Due — grace period" : "Due — not yet late"}</span>`
    : '<span class="pill u">Upcoming</span>';
  const enInner = `
${headerEn(titleE, `${t.name}`, issuer)}
<h1>Account statement — ${ulE} no. (<span dir="auto">${t.unit || "—"}</span>)</h1>
<div class="sub"><span dir="auto">${p.name}${p.address ? ` — ${p.address}` : ""}${p.city ? `, ${p.city}` : ""}</span> · ${propertyTypeEn(p.property_type)}</div>

<div class="grid">
  <div class="box">
    <h3>Lessor</h3>
    <div class="r"><span>Name</span><span dir="auto">${whoE}</span></div>
    ${issuer.cr_number ? `<div class="r"><span>CR no.</span><span dir="ltr">${issuer.cr_number}</span></div>` : ""}
    ${issuer.vat_number ? `<div class="r"><span>VAT no.</span><span dir="ltr">${issuer.vat_number}</span></div>` : ""}
    ${issuer.billing_phone ? `<div class="r"><span>Contact</span><span dir="ltr">${issuer.billing_phone}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>Tenant</h3>
    <div class="r"><span>Name</span><span dir="auto">${t.name}</span></div>
    ${t.national_id ? `<div class="r"><span>ID / CR</span><span dir="ltr">${t.national_id}</span></div>` : ""}
    ${t.phone ? `<div class="r"><span>Mobile</span><span dir="ltr">${t.phone}</span></div>` : ""}
    <div class="r"><span>${ulE}</span><span dir="auto">${t.unit || "—"}</span></div>
  </div>
</div>

<div class="grid">
  <div class="box">
    <h3>Contract</h3>
    ${t.contract_no ? `<div class="r"><span>Contract no.</span><span dir="ltr"><b>${t.contract_no}</b></span></div>` : ""}
    <div class="r"><span>Unit</span><span>${unitDescE}</span></div>
    ${p.usage ? `<div class="r"><span>Property use</span><span>${usageEn(p.usage)}</span></div>` : ""}
    ${t.first_due ? `<div class="r"><span>First due date</span><span>${enDate(t.first_due)}</span></div>` : ""}
    <div class="r"><span>Contract start</span><span>${enDate(t.contract_start)}</span></div>
    <div class="r"><span>Contract end</span><span>${enDate(st.endDate)}</span></div>
    <div class="r"><span>Payment cycle</span><span>${freqEn(t.payment_frequency)}</span></div>
    <div class="r"><span>Instalment amount${vatE}</span><span>SAR ${sar(unit.total)}</span></div>
    ${v.enabled ? `<div class="r"><span>of which base rent</span><span>SAR ${sar(unit.base)}</span></div>
    <div class="r"><span>VAT (${v.rate}%)</span><span>SAR ${sar(unit.vat)}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>Financial summary</h3>
    <div class="r"><span>Total contract value</span><span>SAR ${sar(totalContract)}</span></div>
    <div class="r"><span>Paid${vatE}</span><span>SAR ${sar(totalPaid)}</span></div>
    <div class="r"><span>Overdue${vatE}</span><span>SAR ${sar(v.enabled ? dueSplit.total : st.amountDue)}</span></div>
    ${v.enabled && st.amountDue > 0 ? `<div class="r"><span>of which VAT</span><span>SAR ${sar(dueSplit.vat)}</span></div>` : ""}
    ${st.hasPartial ? `<div class="r"><span>of which partial payment${vatE}</span><span>SAR ${sar(partialIncl)}</span></div>` : ""}
    ${carried > 0 ? `<div class="r"><span>Balance carried from a previous term</span><span>SAR ${sar(carried)}</span></div>` : ""}
    ${st.amountDue > 0 && st.nextDueDate && (st.daysToNextDue ?? 0) < 0 ? `<div class="r"><span>Overdue since</span><span>${enDate(st.nextDueDate)}</span></div>` : ""}
    <div class="r"><span>Next instalment</span><span>${upcomingE}</span></div>
  </div>
</div>

<div class="tot">
  <div><div class="v">${rows.length}</div><div class="l">Total instalments</div></div>
  <div><div class="v g">${st.paid}</div><div class="l">Paid</div></div>
  <div><div class="v r">${st.unpaid}</div><div class="l">Overdue</div></div>
  <div><div class="v">${Math.max(0, rows.length - Math.max(st.paid, st.due))}</div><div class="l">Upcoming</div></div>
</div>

${balance > 0 ? `<div class="due"><span class="l">Balance due to date${vatE}</span><span class="v">SAR ${sar(balance)}</span></div>` : ""}

${mode === "full" ? `
<h1 style="font-size:1rem">Unit details</h1>
<div class="grid">
  <div class="box">
    <div class="r"><span>Unit</span><span>${unitDescE}</span></div>
    ${(t as any).elec_account ? `<div class="r"><span>Electricity account</span><span dir="ltr">${(t as any).elec_account}</span></div>` : ""}
    ${(t as any).water_account ? `<div class="r"><span>Water account</span><span dir="ltr">${(t as any).water_account}</span></div>` : ""}
    ${(t as any).meter_elec_in ? `<div class="r"><span>Electricity reading at handover</span><span dir="ltr">${(t as any).meter_elec_in}</span></div>` : ""}
    ${(t as any).meter_water_in ? `<div class="r"><span>Water reading at handover</span><span dir="ltr">${(t as any).meter_water_in}</span></div>` : ""}
    ${(t as any).deposit_amount ? `<div class="r"><span>Security deposit</span><span>SAR ${sar(Number((t as any).deposit_amount) || 0)}</span></div>` : ""}
  </div>
  <div class="box">
    <div class="r"><span>Property</span><span dir="auto">${p.name}${p.city ? ` — ${p.city}` : ""}</span></div>
    ${p.address ? `<div class="r"><span>Address</span><span dir="auto">${p.address}</span></div>` : ""}
    ${(p as any).owner_name ? `<div class="r"><span>Owner</span><span dir="auto">${(p as any).owner_name}</span></div>` : ""}
    ${p.usage ? `<div class="r"><span>Use</span><span>${usageEn(p.usage)}</span></div>` : ""}
    <div class="r"><span>Instalment calendar</span><span>${(t as any).calendar === "hijri" ? "Hijri (Umm al-Qura)" : "Gregorian"}</span></div>
  </div>
</div>

<h1 style="font-size:1rem">Instalment schedule</h1>
<table>
  <thead><tr><th>#</th><th>Due date</th>${v.enabled ? "<th>Base</th><th>VAT</th>" : ""}<th>Total (SAR)</th><th>Status</th></tr></thead>
  <tbody>
    ${rows.map((r) => { const x = splitVat(r.amount, v); return `<tr>
      <td>${r.n}</td><td>${enDate(r.date)}</td>
      ${v.enabled ? `<td>${sar(x.base)}</td><td>${sar(x.vat)}</td>` : ""}
      <td>${sar(x.total)}</td>
      <td>${statusE(r)}</td>
    </tr>`; }).join("")}
  </tbody>
</table>` : ""}

${shownPays.length ? `
<h1 style="font-size:1rem">Payments received</h1>
<table>
  <thead><tr><th>#</th><th>Date received</th><th>Amount (SAR)${v.enabled && !v.inclusive ? " incl. VAT" : ""}</th><th>Method</th><th>Note</th></tr></thead>
  <tbody>
    ${shownPays.map((r: any, i: number) => `<tr>
      <td>${i + 1}</td>
      <td>${r.paid_on ? enDate(r.paid_on) : "—"}</td>
      <td>${sar(grossPay(r))}</td>
      <td>${Number(r.amount) < 0 ? "Correction" : methodEn(r.method)}</td>
      <td>${[r.receipt_no ? `<span dir="ltr" style="font-variant-numeric:tabular-nums">Receipt ${escH(r.receipt_no)}</span>` : "", r.applies_to === "carried" ? "Carried-debt payment" : r.applies_to === "past_debt" ? "Previous-debt payment" : "", r._adjust ? "Correction to a previously recorded payment" : r.note ? `<span dir="auto">${escH(r.note)}</span>` : ""].filter(Boolean).join(" · ") || "—"}</td>
    </tr>`).join("")}
    <tr style="background:#F3EEE2;font-weight:700">
      <td colspan="2">Total received</td>
      <td>${sar(payments.reduce((a, r) => a + grossPay(r), 0))}</td>
      <td colspan="2">${shownPays.length} ${shownPays.length === 1 ? "transaction" : "transactions"}</td>
    </tr>
    ${openingRow ? `<tr><td colspan="2">Paid before recording started on the platform (opening balance)</td><td>${sar(opening)}</td><td colspan="2">No receipts — entered as instalments already paid</td></tr>
    <tr style="font-weight:700"><td colspan="2">Total paid on this contract</td><td>${sar(totalPaid)}</td><td colspan="2">Matches “Paid” above</td></tr>` : ""}
  </tbody>
</table>
<div class="note" style="border-inline-start-color:#1E9E6A;background:#E6F4EC;color:#137a50">
  This table is taken from the payment log recorded on the platform, with dates and methods, and can be reconciled with your records.
</div>` : `
<div class="note">No payments are recorded on the platform for this contract to date. The balances above are derived from the contract cycle and the number of instalments recorded.</div>`}

<div class="note">Indicative statement generated from the recorded contract data. Please reconcile it with your records and let us know of any difference.</div>

<div class="sign">
  <div>Lessor / agent: <span dir="auto">${whoE}</span><br><br>Signature: ________________</div>
  <div>Tenant: <span dir="auto">${t.name}</span><br><br>Signature: ________________</div>
</div>
${footerEn(issuer)}`;
  return SHELL(`كشف حساب — ${t.name}`, body, markOf(issuer), { title: `Account statement — ${t.name}`, inner: enInner });
}

/** صف الفاتورة المحفوظ كما يُمرَّر للطباعة (schema-v95: لقطة البائع والمشتري + الإشعار الدائن) */
export type InvoiceDoc = {
  invoice_no: string; amount: number; due_date: string; period_label: string;
  /** عند إعادة الطباعة: تُطبع الفاتورة بتاريخها وحالتها ووقت إصدارها الأصلي */
  issue_date?: string | null; status?: string | null; created_at?: string | null;
  /** إعادة الطباعة: هل صدرت الفاتورة بضريبة؟ (invoices.vat_enabled المحفوظ) — null للأقدم */
  vat_snapshot?: boolean | null;
  /** (v95) 'invoice' | 'credit_note' */
  doc_type?: string | null;
  /** (v95) الإشعار الدائن: رقم الفاتورة الأصلية وتاريخها وسبب الإصدار */
  ref_invoice_no?: string | null; ref_issue_date?: string | null; reason?: string | null;
  /** (v95) الفاتورة الملغاة: رقم الإشعار الدائن الذي ألغاها */
  credit_note_no?: string | null;
  buyer_name?: string | null; buyer_id?: string | null; unit_label?: string | null; property_name?: string | null;
  /** (v96) قياسية للمستأجر المسجَّل في الضريبة: رقمه وعنوانه ووسيلة الدفع */
  invoice_kind?: string | null; buyer_vat?: string | null; buyer_address?: string | null; payment_means?: string | null;
} & InvoiceSnap;

/** فاتورة دفعة واحدة — أو إشعارها الدائن (doc_type = credit_note) */
export function invoiceHTML(t: Tenant, p: Property, inv: InvoiceDoc, issuer: Issuer = {}) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  t = scrub(t);
  p = scrub(p);
  inv = scrub(inv);
  issuer = scrub(issuer);
  const ul = unitWordFor((t as any).unit_type, p.property_type);
  const isCN = inv.doc_type === "credit_note";
  /* البائع: لقطة الفاتورة لحظة إصدارها (v95) — وإلا بيانات المكتب الحالية للفواتير الأقدم.
     المؤجّر المالك (وكيل معلَن): الفاتورة باسمه ورقمه الضريبي، ولا تظهر بيانات المكتب
     (دليل الوكلاء §5.1 و§11.1.1). */
  const S: Seller = sellerOf(inv, issuer, p as any);
  const ownerMode = S.mode === "owner";
  const who = S.name;
  /* ما يُمرَّر للترويسة والتذييل: هوية البائع لا المكتب حين يكون البائع المالك */
  const iss: Issuer = ownerMode
    ? { billing_name: S.name, trial: issuer.trial, expired: issuer.expired }
    : { ...issuer, billing_name: S.name, vat_number: S.vat, cr_number: S.cr };
  const buyer = inv.buyer_name || t.name;
  const buyerId = inv.buyer_id ?? t.national_id;
  const unitNo = inv.unit_label ?? t.unit;
  const propName = inv.property_name || p.name;
  const v = vatOf(p, t);
  const x = splitVat(Number(inv.amount) || 0, v);
  /* الفاتورة الملغاة تُعرض للأرشيف لا للتداول (مراجعة 29 سبتمبر 2026) */
  const voided = !isCN && inv.status === "void";
  /* (30 سبتمبر 2026) إعادة طباعة فاتورة صدرت بلا ضريبة لا تصير «ضريبية» لأن المكتب
     سجّل رقمه الضريبي لاحقًا. والعكس: صدرت ضريبية ثم حُذف الرقم — نسخة بلا رمز. */
  const snapOff = inv.vat_snapshot === false;
  const vatNoOk = isValidVatNo(S.vat);
  const reprint = !!inv.issue_date;
  /* «نسخة من فاتورة صدرت ضريبية» للفواتير الأقدم من v95 فقط (بلا لقطة بائع): حُذف الرقم بعد
     إصدارها. أما ما بعد v95 فلقطة البائع تقول بالضبط هل صدرت ضريبية — وفاتورة جديدة بلا رقم
     ضريبي ليست «نسخة»، بل «فاتورة» مع تنبيه. */
  const hasSnap = inv.seller_mode === "office" || inv.seller_mode === "owner";
  const snapOnNoVatNo = !hasSnap && reprint && inv.vat_snapshot === true && v.enabled && !vatNoOk;
  /* (v95) ضريبية = ضريبة مفعّلة + رقم ضريبي صحيح (١٥ رقمًا يبدأ وينتهي بـ3) */
  const isTax = isTaxInvoice(S, v.enabled) && !snapOff;
  /* (v96) قياسية: المستأجر مسجَّل في الضريبة — «فاتورة ضريبية» بنسبة الضريبة ومبلغها لكل بند،
     ورقم المشتري وعنوانه ووسيلة الدفع (ملحق قرار الضوابط). المبسطة لا تتغيّر. */
  const std = isTax && isStandardKind(inv.invoice_kind);
  const buyerVat = std ? inv.buyer_vat || null : null;
  const buyerAddr = std ? inv.buyer_address || [unitNo ? unitTitle(ul, unitNo, "plain") : "", propName, p.address, p.city].filter((x) => String(x || "").trim()).join("، ") : null;
  const pm = inv.payment_means && PAYMENT_MEANS[inv.payment_means] ? inv.payment_means : null;
  const issueDay = inv.issue_date || today();
  /* وقت الإصدار: من created_at المحفوظ، أو لحظة الإصدار الأولى (بلا issue_date) */
  const issueTime = inv.created_at ? riyadhTime(inv.created_at) : !reprint ? riyadhTime() : "";
  /* (25 نوفمبر 2026 — قرار عبيد) المرحلة الثانية: كل مسجَّل في الضريبة ملزم بالربط مع منصة «فاتورة»
     (الموجة 25 حتى 1 فبراير 2027)، ووثيق لا يربط. فللمورّد المسجَّل يُصدر وثيق «مطالبة» لا «فاتورة
     ضريبية»، والفاتورة الضريبية تُصدر من نظامه المربوط. غير المسجَّل كما كان («فاتورة»). بلا رمز QR. */
  const taxWord = "مطالبة";
  const kindAr = isCN ? (isTax ? "إلغاء مطالبة" : "إشعار دائن") : voided ? (isTax ? "مطالبة ملغاة" : "فاتورة ملغاة") : isTax ? taxWord : "فاتورة";
  const h1Ar = isCN ? kindAr : isTax ? "مطالبة بالأجرة" : snapOnNoVatNo ? "فاتورة ضريبية مبسطة — أجرة" : "فاتورة أجرة";
  const claimNoteAr = isTax && !isCN && !voided ? `<div class="note"><b>مطالبة بمبلغ مستحق — ليست فاتورة ضريبية.</b> الفاتورة الضريبية يُصدرها ${escH(who)} من نظام الفوترة الإلكترونية المربوط بمنصة «فاتورة» لدى هيئة الزكاة والضريبة والجمارك.</div>` : "";
  const claimNoteEn = isTax && !isCN && !voided ? `<div class="note"><b>Payment request — not a tax invoice.</b> The tax invoice is issued by <span dir="auto">${escH(who)}</span> from its e-invoicing system integrated with ZATCA's FATOORA platform.</div>` : "";
  const vatNoWarn = v.enabled && !vatNoOk && !snapOnNoVatNo && !voided && !snapOff;
  const body = `
${header(kindAr, inv.invoice_no, iss, issueDay)}
${voided ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;font-size:1.4rem;padding:10px;margin:10px 0;border-radius:10px;letter-spacing:.5px">ملغاة — لا يُعتدّ بها ولا تُحصَّل${inv.credit_note_no ? `<div style="font-size:.85rem;font-weight:600;margin-top:4px">أُلغيت بالإشعار الدائن رقم ${inv.credit_note_no}</div>` : ""}</div>` : ""}
<h1>${h1Ar}</h1>
<div class="sub">${inv.period_label} · ${freqLabel(t.payment_frequency)}</div>
${isCN ? `<div class="note" style="border-inline-start-color:#B8791F">
  <div class="r"><b>مرجع الفاتورة الأصلية:</b> ${inv.ref_invoice_no || "—"}${inv.ref_issue_date ? ` — بتاريخ ${arDate(inv.ref_issue_date)}` : ""}</div>
  <div class="r"><b>سبب الإصدار:</b> ${inv.reason || "—"}</div>
  <div>يُلغي هذا الإشعار الفاتورة المذكورة بكامل قيمتها.</div>
</div>` : ""}

<div class="grid">
  <div class="box">
    <h3>${ownerMode ? "المورّد (المؤجّر)" : "المُصدِر"}</h3>
    <div class="r"><span>الاسم</span><span>${who}</span></div>
    ${S.address ? `<div class="r"><span>العنوان</span><span>${S.address}</span></div>` : ""}
    ${S.cr ? `<div class="r"><span>السجل التجاري</span><span>${S.cr}</span></div>` : ""}
    ${S.vat ? `<div class="r"><span>الرقم الضريبي</span><span>${S.vat}</span></div>` : ""}
    ${!ownerMode && issuer.billing_phone ? `<div class="r"><span>للتواصل</span><span>${issuer.billing_phone}</span></div>` : ""}
    ${ownerMode ? `<div class="r" style="color:#5C6B67;font-size:.8rem"><span>صدرت هذه ${isCN ? "الوثيقة" : "الفاتورة"} نيابةً عن المورّد</span></div>` : ""}
  </div>
  <div class="box">
    <h3>إلى</h3>
    <div class="r"><span>الاسم</span><span>${buyer}</span></div>
    ${buyerAddr ? `<div class="r"><span>العنوان</span><span>${buyerAddr}</span></div>` : ""}
    ${buyerVat ? `<div class="r"><span>الرقم الضريبي</span><span>${buyerVat}</span></div>` : ""}
    ${buyerId ? `<div class="r"><span>الهوية / السجل</span><span>${buyerId}</span></div>` : ""}
    ${(() => { const r = unitRowPair(ul, unitNo); return r ? `<div class="r"><span>${r[0]}</span><span>${r[1]}</span></div>` : ""; })()}
    <div class="r"><span>العقار</span><span>${propName}</span></div>
  </div>
</div>

${std ? `<table>
  <thead><tr><th>البيان</th><th>الفترة</th><th>الكمية</th><th>سعر الوحدة</th><th>المبلغ قبل الضريبة</th><th>نسبة الضريبة</th><th>مبلغ الضريبة</th><th>الإجمالي شامل الضريبة</th></tr></thead>
  <tbody>
    <tr>
      <td>${isCN ? "إلغاء " : ""}أجرة ${unitTitle(ul, unitNo)} بعقار ${propName}</td>
      <td>${inv.period_label}${!isCN && inv.due_date ? `<div style="font-size:.75rem;color:#5C6B67">الاستحقاق ${arDate(inv.due_date)}</div>` : ""}</td>
      <td>1</td>
      <td>${sar(x.base)}</td>
      <td>${sar(x.base)}</td>
      <td>${v.rate}%</td>
      <td>${sar(x.vat)}</td>
      <td>${sar(x.total)}</td>
    </tr>
  </tbody>
</table>` : `<table>
  <thead><tr><th>البيان</th><th>الفترة</th><th>الكمية</th><th>سعر الوحدة${v.enabled ? " قبل الضريبة" : ""}</th>${isCN ? "" : "<th>تاريخ الاستحقاق</th>"}<th>المبلغ${v.enabled ? " قبل الضريبة" : ""} (ريال)</th></tr></thead>
  <tbody>
    <tr>
      <td>${isCN ? "إلغاء " : ""}أجرة ${unitTitle(ul, unitNo)} بعقار ${propName}</td>
      <td>${inv.period_label}</td>
      <td>1</td>
      <td>${sar(x.base)}</td>
      ${isCN ? "" : `<td>${inv.due_date ? arDate(inv.due_date) : "—"}</td>`}
      <td>${sar(x.base)}</td>
    </tr>
  </tbody>
</table>`}

${v.enabled ? `<table style="max-width:340px;margin-inline-start:auto">
  <tbody>
    <tr><td>الإجمالي قبل الضريبة</td><td style="text-align:left;font-weight:600">${sar(x.base)}</td></tr>
    <tr><td>ضريبة القيمة المضافة (${v.rate}%)</td><td style="text-align:left;font-weight:600">${sar(x.vat)}</td></tr>
    <tr><td style="font-weight:700">الإجمالي شامل الضريبة</td><td style="text-align:left;font-weight:700">${sar(x.total)}</td></tr>
  </tbody>
</table>` : ""}

<div class="due"><span class="l">${isCN ? "إجمالي الإشعار الدائن" : "الإجمالي المستحق"}${v.enabled ? " (شامل الضريبة)" : ""}</span><span class="v">${sar(x.total)} ريال</span></div>
${pm && !isCN ? `<div class="sub" style="margin-top:6px">وسيلة الدفع: <b>${PAYMENT_MEANS[pm]}</b></div>` : ""}

${claimNoteAr}

${snapOnNoVatNo && !voided ? `<div class="note">
  <b>نسخة من فاتورة صدرت ضريبية:</b> الرقم الضريبي ${S.vat ? "المحفوظ غير صحيح" : "غير محفوظ"}، فلا يُرسم رمز الاستجابة السريعة في هذه النسخة.
</div>` : ""}
${vatNoWarn ? `<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c">
  <b>تنبيه:</b> الضريبة مفعّلة لكن ${S.vat ? "الرقم الضريبي المسجَّل غير صحيح (الرقم الصحيح ١٥ رقمًا يبدأ وينتهي بـ3)" : `الرقم الضريبي ${ownerMode ? "للمالك" : "للمُصدِر"} غير مسجَّل`}، لذا صدرت الوثيقة بعنوان «${isCN ? "إشعار دائن" : "فاتورة"}» لا «ضريبية».
  ${ownerMode ? "أضِف الرقم الضريبي للمالك في بيانات العقار." : "صحّح الرقم الضريبي في الإعدادات."}
</div>` : ""}

${isCN ? "" : `<div class="note">
  ${isTax ? "" : "فاتورة صادرة عن المؤجّر لغرض التوثيق بين الطرفين. "}السداد يتم مباشرةً للمؤجّر بالوسيلة المتفق عليها.
</div>`}
${isTax && isCN && !voided ? `<div class="note">
  <b>عن الفوترة الإلكترونية:</b> هذا المستند ${isCN ? "إشعار دائن لمطالبة" : "مطالبة"} وليس فاتورة ضريبية — وثيق لا يُصدر فواتير ضريبية ولا يرتبط بمنصة «فاتورة».
  إن كانت المنشأة مسجّلة في الضريبة فتُصدر فاتورتها الضريبية من نظام فوترة مرتبط.
</div>` : ""}

<div class="sign">
  <div>${ownerMode ? "المورّد" : "المُصدِر"}: ${who}<br><br>التوقيع: ________________</div>
  <div>تاريخ الإصدار: ${arDate(issueDay)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""}<br><br>${isCN ? "رقم الإشعار" : "رقم الفاتورة"}: ${inv.invoice_no}</div>
</div>
${footer(iss)}`;
  /* النسخة الإنجليزية من القيم نفسها — لا تُعاد الحسابات */
  const ulEn = unitWordEn((t as any).unit_type, p.property_type);
  const taxWordEn = "Payment request";
  const titleEn = isCN ? (isTax ? "Payment request cancellation" : "Credit note") : voided ? (isTax ? "Void payment request" : "Void invoice") : isTax ? taxWordEn : "Invoice";
  const enInner = `
${headerEn(titleEn, inv.invoice_no, iss, issueDay)}
${voided ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;font-size:1.4rem;padding:10px;margin:10px 0;border-radius:10px;letter-spacing:.5px">VOID — not valid and not payable${inv.credit_note_no ? `<div style="font-size:.85rem;font-weight:600;margin-top:4px">Cancelled by credit note <span dir="ltr">${inv.credit_note_no}</span></div>` : ""}</div>` : ""}
<h1>${isCN ? titleEn : isTax ? "Rent payment request" : snapOnNoVatNo ? "Simplified tax invoice — rent" : "Rent invoice"}</h1>
<div class="sub">${periodLabelEn(inv.period_label)} · ${freqEn(t.payment_frequency)}</div>
${isCN ? `<div class="note" style="border-inline-start-color:#B8791F">
  <div><b>Original invoice:</b> <span dir="ltr">${inv.ref_invoice_no || "—"}</span>${inv.ref_issue_date ? ` — ${enDate(inv.ref_issue_date)}` : ""}</div>
  <div><b>Reason:</b> <span dir="auto">${inv.reason || "—"}</span></div>
  <div>This note cancels the invoice above in full.</div>
</div>` : ""}

<div class="grid">
  <div class="box">
    <h3>${ownerMode ? "Supplier (lessor)" : "Issuer"}</h3>
    <div class="r"><span>Name</span><span dir="auto">${who}</span></div>
    ${S.address ? `<div class="r"><span>Address</span><span dir="auto">${S.address}</span></div>` : ""}
    ${S.cr ? `<div class="r"><span>CR no.</span><span dir="ltr">${S.cr}</span></div>` : ""}
    ${S.vat ? `<div class="r"><span>VAT no.</span><span dir="ltr">${S.vat}</span></div>` : ""}
    ${!ownerMode && issuer.billing_phone ? `<div class="r"><span>Contact</span><span dir="ltr">${issuer.billing_phone}</span></div>` : ""}
    ${ownerMode ? `<div class="r" style="color:#5C6B67;font-size:.8rem"><span>Issued on behalf of the supplier</span></div>` : ""}
  </div>
  <div class="box">
    <h3>Bill to</h3>
    <div class="r"><span>Name</span><span dir="auto">${buyer}</span></div>
    ${buyerAddr ? `<div class="r"><span>Address</span><span dir="auto">${buyerAddr}</span></div>` : ""}
    ${buyerVat ? `<div class="r"><span>VAT no.</span><span dir="ltr">${buyerVat}</span></div>` : ""}
    ${buyerId ? `<div class="r"><span>ID / CR</span><span dir="ltr">${buyerId}</span></div>` : ""}
    <div class="r"><span>${ulEn}</span><span dir="auto">${unitNo || "—"}</span></div>
    <div class="r"><span>Property</span><span dir="auto">${propName}</span></div>
  </div>
</div>

${std ? `<table>
  <thead><tr><th>Description</th><th>Period</th><th>Qty</th><th>Unit price</th><th>Taxable amount</th><th>VAT rate</th><th>VAT</th><th>Total incl. VAT</th></tr></thead>
  <tbody>
    <tr>
      <td>${isCN ? "Cancellation of rent" : "Rent"} for ${ulEn} no. (<span dir="auto">${unitNo || "—"}</span>) — <span dir="auto">${propName}</span></td>
      <td>${periodLabelEn(inv.period_label)}${!isCN && inv.due_date ? `<div style="font-size:.75rem;color:#5C6B67">Due ${enDate(inv.due_date)}</div>` : ""}</td>
      <td>1</td>
      <td>${sar(x.base)}</td>
      <td>${sar(x.base)}</td>
      <td>${v.rate}%</td>
      <td>${sar(x.vat)}</td>
      <td>${sar(x.total)}</td>
    </tr>
  </tbody>
</table>` : `<table>
  <thead><tr><th>Description</th><th>Period</th><th>Qty</th><th>Unit price${v.enabled ? " before VAT" : ""}</th>${isCN ? "" : "<th>Due date</th>"}<th>Amount${v.enabled ? " before VAT" : ""} (SAR)</th></tr></thead>
  <tbody>
    <tr>
      <td>${isCN ? "Cancellation of rent" : "Rent"} for ${ulEn} no. (<span dir="auto">${unitNo || "—"}</span>) — <span dir="auto">${propName}</span></td>
      <td>${periodLabelEn(inv.period_label)}</td>
      <td>1</td>
      <td>${sar(x.base)}</td>
      ${isCN ? "" : `<td>${inv.due_date ? enDate(inv.due_date) : "—"}</td>`}
      <td>${sar(x.base)}</td>
    </tr>
  </tbody>
</table>`}

${v.enabled ? `<table style="max-width:340px;margin-inline-start:auto">
  <tbody>
    <tr><td>Total before VAT</td><td style="text-align:right;font-weight:600">${sar(x.base)}</td></tr>
    <tr><td>VAT (${v.rate}%)</td><td style="text-align:right;font-weight:600">${sar(x.vat)}</td></tr>
    <tr><td style="font-weight:700">Total including VAT</td><td style="text-align:right;font-weight:700">${sar(x.total)}</td></tr>
  </tbody>
</table>` : ""}

<div class="due"><span class="l">${isCN ? "Credit note total" : "Total due"}${v.enabled ? " (incl. VAT)" : ""}</span><span class="v">SAR ${sar(x.total)}</span></div>
${pm && !isCN ? `<div class="sub" style="margin-top:6px">Payment means: <b>${PAYMENT_MEANS_EN[pm]}</b></div>` : ""}

${claimNoteEn}
${isTax && !voided ? `<div class="note">${isCN ? "This is a payment request, not a tax invoice. " : ""}The Arabic version of this document (same number) is the binding one; this English copy is for reference.</div>` : ""}

${snapOnNoVatNo && !voided ? `<div class="note"><b>Copy of a document issued as a tax invoice:</b> no valid VAT number is stored, so the QR code is not drawn on this copy.</div>` : ""}
${vatNoWarn ? `<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c">
  <b>Note:</b> VAT is enabled but the ${ownerMode ? "owner's" : "issuer's"} VAT number is ${S.vat ? "invalid (must be 15 digits starting and ending with 3)" : "not registered"}, so this document is not titled as a tax document.
</div>` : ""}

${isCN ? "" : `<div class="note">
  ${isTax ? "" : "Invoice issued by the lessor as a record between the parties. "}Payment is made directly to the lessor by the agreed method.
</div>`}

<div class="sign">
  <div>${ownerMode ? "Supplier" : "Issuer"}: <span dir="auto">${who}</span><br><br>Signature: ________________</div>
  <div>Issue date: ${enDate(issueDay)}${issueTime ? ` at <span dir="ltr">${issueTime}</span>` : ""}<br><br>${isCN ? "Note no." : "Invoice no."}: <span dir="ltr">${inv.invoice_no}</span></div>
</div>
${footerEn(iss)}`;
  return SHELL(`${kindAr} ${inv.invoice_no} — ${buyer}`, body, markOf(issuer),
    { title: `${titleEn} ${inv.invoice_no} — ${buyer}`, inner: enInner });
}

/* ═══════════════════ فاتورة أتعاب الإدارة — من المكتب على المالك (v99) ═══════════════════ */

export type FeeInvoiceDoc = InvoiceDoc & {
  subject?: string | null;
  period_from?: string | null; period_to?: string | null;
  fee_basis?: number | null; fee_pct?: number | null; fee_fixed?: number | null; fee_times?: number | null;
};

/**
 * فاتورة أتعاب إدارة الأملاك: المورّد المكتب (باسمه ورقمه الضريبي)، والمشتري مالك العقار.
 * الأتعاب خاضعة 15% حتى للسكني (دليل الوكلاء §5.2). تُطبع من الصف المحفوظ: لقطة البائع
 * والمشتري من القاعدة، وأرقام الحساب (الأساس، النسبة/الثابت) كما حُسبت في تقرير المالك.
 */
export function feeInvoiceHTML(p: Property, inv: FeeInvoiceDoc, issuer: Issuer = {}) {
  const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  p = scrub(p); inv = scrub(inv); issuer = scrub(issuer);
  const isCN = inv.doc_type === "credit_note";
  const S: Seller = sellerOf(inv, issuer, p as any);
  const who = S.name;
  const iss: Issuer = { ...issuer, billing_name: S.name, vat_number: S.vat, cr_number: S.cr };
  const buyer = inv.buyer_name || (p as any).owner_name || "المالك";
  const propName = inv.property_name || p.name;
  const voided = !isCN && inv.status === "void";
  /* الضريبة كما صدرت بها الفاتورة (القاعدة تضبطها: مفعّلة فقط للرقم الصحيح) */
  const vatOn = inv.vat_snapshot === true;
  const rate = Number((inv as any).vat_rate) > 0 ? Number((inv as any).vat_rate) : 15;
  const inclusive = (inv as any).vat_inclusive === true;
  const c = feeInvoiceCalc({ basis: Number(inv.fee_basis) || 0, pct: inv.fee_pct, fixed: inv.fee_fixed, times: inv.fee_times,
                             officeVatValid: vatOn, vatRate: rate, inclusive });
  /* المبلغ المحفوظ هو الحجة: إن اختلف عن إعادة الحساب (تغيّر إعداد لاحقًا) نطبع المحفوظ */
  const amount = Number(inv.amount) || 0;
  const x = vatOn ? (inclusive ? { base: r2(amount / (1 + rate / 100)), vat: 0, total: amount } : { base: amount, vat: vatOnAmount(amount, rate), total: r2(amount + vatOnAmount(amount, rate)) }) : { base: amount, vat: 0, total: amount };
  if (vatOn && inclusive) x.vat = r2(x.total - x.base);
  const isTax = vatOn && isValidVatNo(S.vat);
  const std = isTax && isStandardKind(inv.invoice_kind);
  const buyerVat = std ? inv.buyer_vat || null : null;
  const buyerAddr = inv.buyer_address || null;
  const pm = inv.payment_means && FEE_PAYMENT_MEANS[inv.payment_means] ? inv.payment_means : null;
  const issueDay = inv.issue_date || today();
  const issueTime = inv.created_at ? riyadhTime(inv.created_at) : !inv.issue_date ? riyadhTime() : "";
  const periodTxt = inv.period_from && inv.period_to ? feePeriodLabel(inv.period_from, inv.period_to) : inv.period_label || "";
  /* (25 نوفمبر 2026) المكتب المسجَّل في الضريبة: «مطالبة» بالأتعاب — الفاتورة الضريبية من نظامه المربوط بـ«فاتورة» */
  const taxWord = "مطالبة";
  const kindAr = isCN ? (isTax ? "إلغاء مطالبة" : "إشعار دائن") : voided ? (isTax ? "مطالبة ملغاة" : "فاتورة ملغاة") : isTax ? taxWord : "فاتورة";
  const h1Ar = isCN ? kindAr : `${isTax ? "مطالبة" : "فاتورة"} — أتعاب إدارة الأملاك`;
  const claimNoteAr = isTax && !isCN && !voided ? `<div class="note"><b>مطالبة بمبلغ مستحق — ليست فاتورة ضريبية.</b> الفاتورة الضريبية يُصدرها ${escH(who)} من نظام الفوترة الإلكترونية المربوط بمنصة «فاتورة» لدى هيئة الزكاة والضريبة والجمارك.</div>` : "";
  const claimNoteEn = isTax && !isCN && !voided ? `<div class="note"><b>Payment request — not a tax invoice.</b> The tax invoice is issued by <span dir="auto">${escH(who)}</span> from its e-invoicing system integrated with ZATCA's FATOORA platform.</div>` : "";
  const basisTxt = c.mode === "pct"
    ? `${inv.fee_pct}% من صافي المحصَّل في الفترة (${sar(Number(inv.fee_basis) || 0)} ريال)`
    : `مبلغ ثابت ${sar(Number(inv.fee_fixed) || 0)} ريال × ${inv.fee_times || 1}`;
  const explain = feeInvoiceExplain({ ...c, amount, base: x.base, vat: x.vat, total: x.total });
  const body = `
${header(kindAr, inv.invoice_no, iss, issueDay)}
${voided ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;font-size:1.4rem;padding:10px;margin:10px 0;border-radius:10px;letter-spacing:.5px">ملغاة — لا يُعتدّ بها</div>` : ""}
<h1>${h1Ar}</h1>
<div class="sub">${periodTxt} · عقار ${propName}</div>
${isCN ? `<div class="note" style="border-inline-start-color:#B8791F">
  <div class="r"><b>مرجع الفاتورة الأصلية:</b> ${inv.ref_invoice_no || "—"}${inv.ref_issue_date ? ` — بتاريخ ${arDate(inv.ref_issue_date)}` : ""}</div>
  <div class="r"><b>سبب الإصدار:</b> ${inv.reason || "—"}</div>
  <div>يُلغي هذا الإشعار الفاتورة المذكورة بكامل قيمتها.</div>
</div>` : ""}

<div class="grid">
  <div class="box">
    <h3>المورّد (مكتب إدارة الأملاك)</h3>
    <div class="r"><span>الاسم</span><span>${who}</span></div>
    ${S.address ? `<div class="r"><span>العنوان</span><span>${S.address}</span></div>` : ""}
    ${S.cr ? `<div class="r"><span>السجل التجاري</span><span>${S.cr}</span></div>` : ""}
    ${S.vat ? `<div class="r"><span>الرقم الضريبي</span><span>${S.vat}</span></div>` : ""}
    ${issuer.billing_phone ? `<div class="r"><span>للتواصل</span><span>${issuer.billing_phone}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>إلى (المالك)</h3>
    <div class="r"><span>الاسم</span><span>${buyer}</span></div>
    ${buyerAddr ? `<div class="r"><span>العنوان</span><span>${buyerAddr}</span></div>` : ""}
    ${buyerVat ? `<div class="r"><span>الرقم الضريبي</span><span>${buyerVat}</span></div>` : ""}
    <div class="r"><span>العقار</span><span>${propName}</span></div>
    <div class="r"><span>الفترة</span><span>${periodTxt}</span></div>
  </div>
</div>

<table>
  <thead><tr><th>البيان</th><th>الأساس</th><th>الكمية</th><th>المبلغ${vatOn ? " قبل الضريبة" : ""}</th>${vatOn ? `<th>نسبة الضريبة</th><th>مبلغ الضريبة</th><th>الإجمالي</th>` : ""}</tr></thead>
  <tbody>
    <tr>
      <td>${isCN ? "إلغاء " : ""}أتعاب إدارة عقار ${propName} عن ${periodTxt}</td>
      <td style="font-size:.85rem">${basisTxt}</td>
      <td>1</td>
      <td>${sar(x.base)}</td>
      ${vatOn ? `<td>${rate}%</td><td>${sar(x.vat)}</td><td>${sar(x.total)}</td>` : ""}
    </tr>
  </tbody>
</table>

${vatOn ? `<table style="max-width:340px;margin-inline-start:auto">
  <tbody>
    <tr><td>الإجمالي قبل الضريبة</td><td style="text-align:left;font-weight:600">${sar(x.base)}</td></tr>
    <tr><td>ضريبة القيمة المضافة (${rate}%)</td><td style="text-align:left;font-weight:600">${sar(x.vat)}</td></tr>
    <tr><td style="font-weight:700">الإجمالي شامل الضريبة</td><td style="text-align:left;font-weight:700">${sar(x.total)}</td></tr>
  </tbody>
</table>` : ""}

<div class="due"><span class="l">${isCN ? "إجمالي الإشعار الدائن" : "إجمالي الأتعاب"}${vatOn ? " (شامل الضريبة)" : ""}</span><span class="v">${sar(x.total)} ريال</span></div>
${pm && !isCN ? `<div class="sub" style="margin-top:6px">وسيلة السداد: <b>${FEE_PAYMENT_MEANS[pm]}</b>${pm === "deduction" ? ` — تُخصم من المحصَّل قبل تحويل صافي المالك` : ""}</div>` : ""}

${claimNoteAr}

<div class="note">
  <b>كيف حُسبت:</b> ${explain.map((l) => `<div>• ${l}</div>`).join("")}
</div>
${isTax && isCN && !voided ? `<div class="note">
  <b>عن الفوترة الإلكترونية:</b> هذا المستند ${isCN ? "إشعار دائن لمطالبة أتعاب" : "مطالبة أتعاب"} وليس فاتورة ضريبية — وثيق لا يُصدر فواتير ضريبية ولا يرتبط بمنصة «فاتورة».
</div>` : vatOn ? "" : `<div class="note">فاتورة صادرة عن المكتب لتوثيق أتعاب الإدارة بين الطرفين، بلا ضريبة قيمة مضافة لأن المكتب غير مسجَّل في الضريبة.</div>`}

<div class="sign">
  <div>المورّد: ${who}<br><br>التوقيع: ________________</div>
  <div>تاريخ الإصدار: ${arDate(issueDay)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""}<br><br>${isCN ? "رقم الإشعار" : "رقم الفاتورة"}: ${inv.invoice_no}</div>
</div>
${footer(iss)}`;

  const taxWordEn = "Payment request";
  const titleEn = isCN ? (isTax ? "Payment request cancellation" : "Credit note") : voided ? (isTax ? "Void payment request" : "Void invoice") : isTax ? taxWordEn : "Invoice";
  const basisEn = c.mode === "pct" ? `${inv.fee_pct}% of net collections for the period (SAR ${sar(Number(inv.fee_basis) || 0)})` : `Fixed fee SAR ${sar(Number(inv.fee_fixed) || 0)} × ${inv.fee_times || 1}`;
  const enInner = `
${headerEn(titleEn, inv.invoice_no, iss, issueDay)}
${voided ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;font-size:1.4rem;padding:10px;margin:10px 0;border-radius:10px;letter-spacing:.5px">VOID — not valid</div>` : ""}
<h1>${isCN ? titleEn : `${isTax ? "Payment request" : "Invoice"} — property management fee`}</h1>
<div class="sub"><span dir="auto">${periodTxt}</span> · <span dir="auto">${propName}</span></div>
${isCN ? `<div class="note" style="border-inline-start-color:#B8791F">
  <div><b>Original invoice:</b> <span dir="ltr">${inv.ref_invoice_no || "—"}</span>${inv.ref_issue_date ? ` — ${enDate(inv.ref_issue_date)}` : ""}</div>
  <div><b>Reason:</b> <span dir="auto">${inv.reason || "—"}</span></div>
  <div>This note cancels the invoice above in full.</div>
</div>` : ""}
<div class="grid">
  <div class="box">
    <h3>Supplier (property manager)</h3>
    <div class="r"><span>Name</span><span dir="auto">${who}</span></div>
    ${S.address ? `<div class="r"><span>Address</span><span dir="auto">${S.address}</span></div>` : ""}
    ${S.cr ? `<div class="r"><span>CR</span><span dir="ltr">${S.cr}</span></div>` : ""}
    ${S.vat ? `<div class="r"><span>VAT no.</span><span dir="ltr">${S.vat}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>To (owner)</h3>
    <div class="r"><span>Name</span><span dir="auto">${buyer}</span></div>
    ${buyerAddr ? `<div class="r"><span>Address</span><span dir="auto">${buyerAddr}</span></div>` : ""}
    ${buyerVat ? `<div class="r"><span>VAT no.</span><span dir="ltr">${buyerVat}</span></div>` : ""}
    <div class="r"><span>Property</span><span dir="auto">${propName}</span></div>
  </div>
</div>
<table>
  <thead><tr><th>Description</th><th>Basis</th><th>Qty</th><th>Amount${vatOn ? " before VAT" : ""}</th>${vatOn ? `<th>VAT rate</th><th>VAT</th><th>Total</th>` : ""}</tr></thead>
  <tbody><tr>
    <td>${isCN ? "Cancellation of management" : "Management"} fee — <span dir="auto">${propName}</span>, <span dir="auto">${periodTxt}</span></td>
    <td style="font-size:.85rem">${basisEn}</td><td>1</td><td>${sar(x.base)}</td>
    ${vatOn ? `<td>${rate}%</td><td>${sar(x.vat)}</td><td>${sar(x.total)}</td>` : ""}
  </tr></tbody>
</table>
<div class="due"><span class="l">${isCN ? "Credit note total" : "Total"}${vatOn ? " (incl. VAT)" : ""}</span><span class="v">SAR ${sar(x.total)}</span></div>
${pm && !isCN ? `<div class="sub" style="margin-top:6px">Payment means: <b>${FEE_PAYMENT_MEANS_EN[pm]}</b></div>` : ""}
${claimNoteEn}
<div class="note">Management fees are a standard-rated supply (15%) even where the rent itself is VAT-exempt residential rent.</div>
<div class="sign">
  <div>Supplier: <span dir="auto">${who}</span><br><br>Signature: ________________</div>
  <div>Issue date: ${enDate(issueDay)}${issueTime ? ` at <span dir="ltr">${issueTime}</span>` : ""}<br><br>${isCN ? "Note no." : "Invoice no."}: <span dir="ltr">${inv.invoice_no}</span></div>
</div>
${footerEn(iss)}`;
  return SHELL(`${kindAr} ${inv.invoice_no} — ${buyer}`, body, markOf(issuer), { title: `${titleEn} ${inv.invoice_no} — ${buyer}`, inner: enInner });
}

/* ═══════════════════ عرض سعر تأجير وحدة ═══════════════════ */

export type ChargeRow = { label: string; who: "owner" | "tenant" };

export const DEFAULT_CHARGES: ChargeRow[] = [
  { label: "استهلاك الكهرباء", who: "tenant" },
  { label: "استهلاك المياه", who: "tenant" },
  { label: "الإنترنت والاتصالات", who: "tenant" },
  { label: "النظافة الداخلية للوحدة", who: "tenant" },
  { label: "الصيانة الإنشائية والتمديدات الأساسية", who: "owner" },
  { label: "صيانة المصعد والأجزاء المشتركة", who: "owner" },
  { label: "رسوم جمعية الملاك / الخدمات المشتركة", who: "owner" },
];

export type QuoteInput = {
  quote_no: string;
  tenant_name: string;
  unit: string;
  rent_amount: number;        // إيجار الدفعة الواحدة
  payment_frequency: string;
  contract_periods: number;
  start_date: string;
  deposit: number;
  valid_until: string;
  charges: ChargeRow[];
  notes?: string | null;
  /** لتحديد الضريبة في العمارة المختلطة — كنوع الوحدة في العقد */
  unit_type?: string | null;
  vat_mode?: string | null;
};

/** عرض سعر تأجير — يُرسل لمستأجر محتمل قبل التعاقد */
export function quotationHTML(p: Property, q: QuoteInput, issuer: Issuer = {}) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  p = scrub(p);
  q = scrub(q);
  issuer = scrub(issuer);
  const ul = unitWordFor((q as any).unit_type, p.property_type);
  const who = issuer.billing_name || issuer.org_name || p.manager || "إدارة الأملاك";
  const v = vatOf(p, { unit_type: q.unit_type, vat_mode: q.vat_mode });
  const periods = Math.max(1, Number(q.contract_periods) || 1);
  const perPeriod = Number(q.rent_amount) || 0;
  const gross = perPeriod * periods;
  const x = splitVat(gross, v);
  const xp = splitVat(perPeriod, v);
  const rows = buildSchedule({
    contract_start: q.start_date, payment_frequency: q.payment_frequency,
    rent_amount: perPeriod, contract_periods: periods, paid_periods: 0,
  });
  const tenantRows = q.charges.filter((c) => c.who === "tenant");
  const ownerRows = q.charges.filter((c) => c.who === "owner");

  const body = `
${header("عرض سعر", q.quote_no, issuer)}
<h1>عرض سعر تأجير ${ul}</h1>
<div class="sub">${p.name}${p.city ? ` · ${p.city}` : ""} · ${ul} رقم ${q.unit || "—"}</div>

<div class="grid">
  <div class="box">
    <h3>المُصدِر</h3>
    <div class="r"><span>الاسم</span><span>${who}</span></div>
    ${issuer.cr_number ? `<div class="r"><span>السجل التجاري</span><span>${issuer.cr_number}</span></div>` : ""}
    ${issuer.vat_number ? `<div class="r"><span>الرقم الضريبي</span><span>${issuer.vat_number}</span></div>` : ""}
    ${issuer.billing_phone ? `<div class="r"><span>للتواصل</span><span>${issuer.billing_phone}</span></div>` : ""}
    ${p.address ? `<div class="r"><span>العنوان</span><span>${p.address}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>العرض مُقدَّم إلى</h3>
    <div class="r"><span>الاسم</span><span>${q.tenant_name || "—"}</span></div>
    ${(() => { const r = unitRowPair(ul, q.unit); return r ? `<div class="r"><span>${r[0]}</span><span>${r[1]}</span></div>` : ""; })()}
    <div class="r"><span>تاريخ الإصدار</span><span>${arDate(today())}</span></div>
    <div class="r"><span>صالح حتى</span><span>${arDate(q.valid_until)}</span></div>
  </div>
</div>

<h2>شروط العرض</h2>
<table>
  <tbody>
    <tr><td>إيجار الدفعة الواحدة${v.enabled ? " (قبل الضريبة)" : ""}</td><td style="text-align:left;font-weight:600">${sar(xp.base)} ريال</td></tr>
    <tr><td>دورية السداد</td><td style="text-align:left;font-weight:600">${freqLabel(q.payment_frequency)}</td></tr>
    <tr><td>عدد الدفعات</td><td style="text-align:left;font-weight:600">${periods}</td></tr>
    <tr><td>تاريخ بداية العقد المقترح</td><td style="text-align:left;font-weight:600">${arDate(q.start_date)}</td></tr>
    <tr><td>مبلغ الضمان المسترد</td><td style="text-align:left;font-weight:600">${sar(q.deposit)} ريال</td></tr>
  </tbody>
</table>

<h2>إجمالي قيمة العقد</h2>
<table style="max-width:380px;margin-inline-start:auto">
  <tbody>
    <tr><td>الإجمالي قبل الضريبة</td><td style="text-align:left;font-weight:600">${sar(x.base)}</td></tr>
    ${v.enabled ? `<tr><td>ضريبة القيمة المضافة (${v.rate}%)</td><td style="text-align:left;font-weight:600">${sar(x.vat)}</td></tr>` : ""}
    <tr><td style="font-weight:700">الإجمالي${v.enabled ? " شامل الضريبة" : ""}</td><td style="text-align:left;font-weight:700">${sar(x.total)}</td></tr>
    <tr><td>مبلغ الضمان المسترد</td><td style="text-align:left;font-weight:600">${sar(q.deposit)}</td></tr>
    <tr><td style="font-weight:700">المطلوب عند التعاقد (الدفعة الأولى + مبلغ الضمان)</td><td style="text-align:left;font-weight:700">${sar(xp.total + (Number(q.deposit) || 0))}</td></tr>
  </tbody>
</table>

<h2>جدول الدفعات المقترح</h2>
<table>
  <thead><tr><th>#</th><th>تاريخ الاستحقاق</th><th>المبلغ${v.enabled ? " (شامل الضريبة)" : ""} (ريال)</th></tr></thead>
  <tbody>
    ${rows.map((r) => `<tr><td>${r.n}</td><td>${arDate(r.date)}</td><td>${sar(splitVat(r.amount, v).total)}</td></tr>`).join("")}
  </tbody>
</table>

<h2>من يتحمّل ماذا</h2>
<div class="grid">
  <div class="box">
    <h3>على المستأجر</h3>
    ${tenantRows.length ? tenantRows.map((c) => `<div class="r"><span>${c.label}</span><span>✔</span></div>`).join("") : `<div class="r"><span>—</span><span></span></div>`}
  </div>
  <div class="box">
    <h3>على المؤجّر</h3>
    ${ownerRows.length ? ownerRows.map((c) => `<div class="r"><span>${c.label}</span><span>✔</span></div>`).join("") : `<div class="r"><span>—</span><span></span></div>`}
  </div>
</div>

${q.notes ? `<h2>ملاحظات إضافية</h2><div class="note">${q.notes}</div>` : ""}

<div class="note">
  هذا <b>عرض سعر مبدئي غير مُلزم</b>، وصلاحيته تنتهي بتاريخ ${arDate(q.valid_until)}. لا يُنشئ هذا المستند
  علاقة إيجارية ولا يقوم مقام العقد.
</div>
<div class="note" style="border-inline-start-color:#8a5a11;background:#FBF1DF;color:#8a5a11">
  <b>التعاقد النهائي:</b> يُوثَّق عقد الإيجار عبر <b>منصة إيجار</b> التابعة للهيئة العامة للعقار، وهي المرجع
  المعتمد لتوثيق العقود ومطالباتها. توثيق العقد وتحصيل مقابله يتمّان بين الطرفين عبر القنوات الرسمية —
  منصة وثيق تُجهّز المستندات فقط ولا تستلم ولا تحوّل أي مبالغ.
</div>

<div class="sign">
  <div>المؤجّر / وكيله: ${who}<br><br>التوقيع: ________________</div>
  <div>اطّلع المستأجر المحتمل<br><br>التوقيع: ________________</div>
</div>
${footer(issuer)}`;
  return SHELL(`عرض سعر ${q.quote_no} — ${q.tenant_name || p.name}`, body, markOf(issuer));
}

/** كشف حساب عقار كامل — كل الوحدات */
/**
 * كشف حساب العقار بنمطين — كنمطَي كشف الوحدة:
 *  - brief (مختصر): الملخص وجدول الوحدات بحالتها. صفحة واحدة للمالك المستعجل.
 *  - full (شامل): يضيف بيانات العقار الكاملة، ومواصفات كل وحدة وعدّاداتها
 *    وعقودها وتواريخها بالتقويمين، والوحدات الشاغرة، وتحليل الدخل السنوي
 *    مقابل المحصَّل، وتوزيع الحالات — للتوثيق ولتسليم المحفظة.
 */
export function propertyStatementHTML(
  p: Property & { tenants: Tenant[] },
  issuer: Issuer = {},
  mode: "brief" | "full" = "brief",
  /** فترة اختيارية: عندها يُضاف المحصَّل والمصروفات وتفصيل الدفعات فيها */
  period?: { from: string; to: string; label: string } | null,
  payments: PaymentRow[] = [],
  expenses: ExpenseRow[] = [],
  /** إعدادات الضريبة للمستأجرين السابقين — لضريبة دفعاتهم */
  pastVat?: PastVat,
) {
  if (period) period = scrub(period);   /* عنوان الفترة يُعرض في المستند */
  /* تعقيم ما يدخل المستند من نصّ مستخدم — كانت هذه الدالة تُدخله خامًا */
  payments = scrub(payments); expenses = scrub(expenses);
  // تعقيم المدخلات (انظر scrub أعلاه)
  p = scrub(p);
  issuer = scrub(issuer);
  const ul = unitLabel(p.property_type);
  const who = issuer.billing_name || issuer.org_name || p.manager || "إدارة الأملاك";
  const rows = p.tenants.map((t) => ({ t, st: contractState(t, winOf(p, issuer)) }));
  /* العمارة المختلطة: كل وحدة بضريبتها — الشقة السكنية معفاة والمحل خاضع */
  const vFor = (t: any) => vatOf(p, t);
  /* شاملًا الضريبة المضافة — كان يطبع «30,000 (منه ضريبة 4,500)» والدين 34,500 */
  const totalDue = rows.reduce((s, r) => s + dueIncl(r.st, vFor(r.t)), 0);
  const totalPaid = rows.reduce((s, r) => s + r.st.paid * splitVat(Number(r.t.rent_amount) || 0, vFor(r.t)).total, 0);
  const totalVat = rows.reduce((s, r) => s + splitVat(r.st.amountDue, vFor(r.t)).vat, 0);
  // المُخلاة ذات الدين لا تُعدّ «وحدة متأخرة» — دينها على من غادر
  const late = rows.filter((r) => !r.st.vacant && r.st.status === "late").length;
  const vacantCount = rows.filter((r) => isVacant(r.t)).length;
  const occupied = p.tenants.length - vacantCount;
  /**
   * كشف الحساب يذكر ما حدث لا ما يُتوقَّع.
   *
   * كان يعرض «الدخل السنوي المتوقع» — رقمًا تقديريًّا وسط مستند يُسلَّم
   * للمالك كبيان حساب، فيُقرأ كالتزام. والمكتب طلبها صراحةً: «أبغى كشف
   * حساب العمارة بالضبط، ما أحتاج المتوقع».
   *
   * بدلها حقائق: ما تأخّر فعلًا، وما حُصِّل خلال الفترة إن حُدّدت.
   */
  /* رقم واحد مجمَّع كان يخالف تقرير المالك لنفس العقار بلا تفسير
     (40,700 هنا مقابل 36,200 هناك). نعرضه مفصَّلًا بمصدر واحد. */
  const stArr = arrearsOf((p.tenants || []).map((t: any) =>
    ({ t, st: contractState(t, winOf(p, issuer)), p })));
  const arrearsTotal = stArr.grand;
  const soonCount = rows.filter((r) => r.st.status === "soon").length;
  /* أرقام الفترة: تُحسب من الدفعات والمصروفات المسجّلة داخلها فقط —
     لا من الحالة اللحظية، وإلا اختلف الرقم عن تقرير المالك لنفس المدة. */
  const inRange = (d?: string | null) => !!d && !!period && String(d) >= period.from && String(d) <= period.to;
  const periodPayments = period ? payments.filter((x) => inRange(x.paid_on)) : [];
  /* الجدول والعدّ من المرئي: العكوس تسقط مع أصولها. والمجموع من الدفتر
     كاملًا (periodCollected) فلا يتغيّر. */
  const periodShown = visiblePayments(periodPayments as any[]);
  const periodCollected = periodPayments.reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const periodExpenses = period ? expenses.filter((x) => inRange((x as any).spent_on)).reduce((a, x) => a + (Number(x.amount) || 0), 0) : 0;
  const byUnitP: Record<string, any> = {};
  (p.tenants || []).forEach((t: any) => { if (t.unit) byUnitP[String(t.unit)] = t; });
  const pvt = vatOfPayments(p, periodPayments as any[], pastVat);
  /**
   * «الصافي» بمعادلة تقرير المالك نفسها.
   *
   * كان المحصَّل − كل المصروفات: يطرح مصروفات المكتب نفسه، ولا يطرح الأتعاب
   * ولا ضريبة الهيئة، ويُخفي السالب بـ max(0). فلعقار واحد في فترة واحدة
   * رقمان باسم «الصافي» في مستندين. الآن رقم واحد: المحصَّل − الضريبة −
   * مصروفات المالك − الأتعاب (وضريبتها) — كتقرير المالك حرفيًّا.
   */
  const periodExpRows = period ? expenses.filter((x) => inRange((x as any).spent_on)) : [];
  /* (v86) نسبة أو مبلغ ثابت × مرات الاستحقاق في الفترة (شهري/٦ أشهر/سنوي/مرة واحدة) */
  const pFin = ownerNet(periodCollected + pvt.onTop, periodExpRows, feeSpecOf(p as any, feeTimes(p as any, period?.from, period?.to)),
    pvt.inside + pvt.onTop, feeVatRateOf(issuer, p), feeExemptOf(periodPayments as any));
  const periodVat = pvt.inside + pvt.onTop;
  /* (تدقيق الجزء 2 #7) «المستحق تحويله» كتقرير المالك: الصافي + ما دفعه المالك − ما استلمه مباشرة */
  const pOwnerPaid = Math.round(periodExpRows.filter((e: any) => isBillable(e) && e.paid_by === "owner").reduce((a, e: any) => a + (Number(e.amount) || 0), 0) * 100) / 100;
  const pTransfer = ownerTransferOf(pFin.net, pOwnerPaid, directToOwnerOf(periodPayments as any[]));
  const expiringCount = rows.filter((r) => renewalDue(r.t, r.st)).length;

  const body = `
${header(mode === "full" ? "كشف حساب عقار — شامل" : "كشف حساب عقار", p.name, issuer)}
<h1>كشف حساب ${p.name}${mode === "full" ? " — شامل" : ""}</h1>
<div class="sub">${typeLabel(p.property_type)}${p.address ? ` — ${p.address}` : ""}${p.city ? `، ${p.city}` : ""} · ${countAr(p.tenants.length, ul)}${period ? ` · الفترة: ${period.label}` : ""}</div>

<div class="tot">
  <div><div class="v">${p.tenants.length}</div><div class="l">إجمالي الوحدات</div></div>
  <div><div class="v g">${Math.max(0, occupied - late)}</div><div class="l">منتظمة</div></div>
  <div><div class="v">${vacantCount}</div><div class="l">شاغرة</div></div>
  <div><div class="v r">${late}</div><div class="l">متأخرة</div></div>
  ${/* (30 سبتمبر 2026) ليس «المُحصَّل»: هو الدفعات المسدَّدة × الإيجار للعقود القائمة
       الآن (بلا دفعات المستأجرين السابقين ولا التواريخ) — والاسم نفسه في حركة الفترة
       تحته برقم آخر. */ ""}
  <div><div class="v">${sar(totalPaid)}</div><div class="l">المسدَّد من العقود الحالية (ريال)</div></div>
</div>

${period ? `
<h1 style="font-size:1rem">حركة الفترة — ${period.label}</h1>
<div class="tot">
  <div><div class="v g">${sar(periodCollected)}</div><div class="l">المُحصَّل (ريال)</div></div>
  <div><div class="v">${periodShown.length}</div><div class="l">عدد الدفعات</div></div>
  <div><div class="v r">${sar(pFin.expenses)}</div><div class="l">مصروفات على المالك (ريال)</div></div>
  <div><div class="v">${sar(pFin.net)}</div><div class="l">صافي المالك (ريال)${pFin.feePct !== null || (pFin.fee || 0) > 0 || (pFin.vatCollected || 0) > 0 ? " — بعد " + [(pFin.vatCollected || 0) > 0 ? "الضريبة" : "", pFin.feePct !== null || (pFin.fee || 0) > 0 ? "الأتعاب" : ""].filter(Boolean).join(" و") : ""}</div></div>
</div>
<div class="sub" style="margin-bottom:10px">من ${arDateH(period.from)} إلى ${arDateH(period.to)}${pvt.inside > 0 ? ` · منه ضريبة قيمة مضافة ${sar(pvt.inside)} ريال` : ""}${pvt.onTop > 0 ? ` · وضريبة قيمة مضافة دُفعت فوقه ${sar(pvt.onTop)} ريال` : ""}</div>` : ""}
${pTransfer.show ? `<div class="sub" style="margin-bottom:10px"><b>${pTransfer.label}: ${sar(pTransfer.abs)} ريال</b>${directToOwnerOf(periodPayments as any[]) > 0.005 ? ` · منه دفعات استلمها المالك مباشرة ${sar(directToOwnerOf(periodPayments as any[]))} ريال` : ""}${pOwnerPaid > 0.005 ? ` · ومصروفات دفعها المالك ${sar(pOwnerPaid)} ريال` : ""}</div>` : ""}

${mode === "full" ? `
<h1 style="font-size:1rem">بيانات العقار</h1>
<div class="grid">
  <div class="box">
    <div class="r"><span>النوع</span><span>${typeLabel(p.property_type)}</span></div>
    ${p.usage ? `<div class="r"><span>الاستخدام</span><span>${USAGE_AR[String(p.usage)] || p.usage}</span></div>` : ""}
    ${(p as any).owner_name ? `<div class="r"><span>المالك</span><span>${(p as any).owner_name}</span></div>` : ""}
    ${p.address ? `<div class="r"><span>العنوان</span><span>${p.address}</span></div>` : ""}
    ${p.city ? `<div class="r"><span>المدينة</span><span>${p.city}</span></div>` : ""}
  </div>
  <div class="box">
    <div class="r"><span>الوحدات</span><span>${p.tenants.length} (${occupied} مؤجّرة · ${vacantCount} شاغرة)</span></div>
    <div class="r"><span>نسبة الإشغال</span><span>${p.tenants.length ? Math.round((occupied / p.tenants.length) * 100) : 0}%</span></div>
    <div class="r"><span>إجمالي المستحق على العقار</span><span><b style="color:${arrearsTotal > 0 ? "#a5322c" : "#137a50"}">${sar(arrearsTotal)} ريال</b></span></div>
    ${stArr.current > 0 ? `<div class="r"><span style="padding-inline-start:12px">— قيد المطالبة</span><span>${sar(stArr.current)} ريال</span></div>` : ""}
    ${stArr.litigation > 0 ? `<div class="r"><span style="padding-inline-start:12px">— تحت التنفيذ القضائي</span><span>${sar(stArr.litigation)} ريال</span></div>` : ""}
    ${stArr.carried > 0 ? `<div class="r"><span style="padding-inline-start:12px">— دين مُرحَّل من مدة سابقة</span><span>${sar(stArr.carried)} ريال</span></div>` : ""}
    ${stArr.legacy > 0 ? `<div class="r"><span style="padding-inline-start:12px">— على مستأجرين سابقين (وحدات شاغرة)</span><span>${sar(stArr.legacy)} ريال</span></div>` : ""}
    ${/* الرقم نفسه في مربّع «حركة الفترة» أعلاه (دفعات داخل الفترة فقط) */ ""}
    ${period ? `<div class="r"><span>المحصَّل خلال الفترة</span><span><b>${sar(periodCollected)} ريال</b></span></div>` : ""}
    ${feeLabel(p as any) ? `<div class="r"><span>أتعاب الإدارة</span><span>${feeLabel(p as any)}</span></div>` : ""}
    ${Number(p.grace_days) > 0 ? `<div class="r"><span>فترة السماح</span><span>${daysAr(Number(p.grace_days))}</span></div>` : ""}
    ${p.vat_enabled ? `<div class="r"><span>ضريبة القيمة المضافة</span><span>${Number(p.vat_rate) || 15}% على الوحدات التجارية</span></div>` : ""}
  </div>
</div>
${propertyMetersHTML(p, (t) => `<h1 style="font-size:1rem">${t}</h1>`)}` : ""}

${totalDue > 0 ? `<div class="due"><span class="l">إجمالي الإيجار المتأخر${totalVat > 0 ? ` (منه ضريبة ${sar(totalVat)} ريال)` : ""}</span><span class="v">${sar(totalDue)} ريال</span></div>` : ""}
${/* (30 سبتمبر 2026) المتأخرات السابقة ودين المستأجرين السابقين كانا يُذكران فقط إن
     وُجد متأخر حالي — عقار كل دينه مرحَّل كان يخرج كشفه بلا أي ذكر له. */
  stArr.carried + stArr.legacy > 0 ? `<div class="note">${totalDue > 0 ? "ويُضاف إليه" : "لا متأخر على العقود الحالية، لكن على العقار"}
  ${[stArr.carried > 0 ? `<b>${sar(stArr.carried)}</b> ريال دينًا مُرحَّلًا من مدد سابقة` : "", stArr.legacy > 0 ? `<b>${sar(stArr.legacy)}</b> ريال على مستأجرين سابقين` : ""].filter(Boolean).join(" و")}
  — إجمالي المستحق على العقار <b>${sar(stArr.grand)}</b> ريال.</div>` : ""}

<table>
  <thead><tr><th>${ul}</th>${mode === "full" ? "<th>النوع والمواصفات</th>" : ""}<th>المستأجر</th>${mode === "full" ? "<th>الجوال</th><th>رقم العقد</th>" : ""}<th>الدفعة</th><th>الدورة</th>${mode === "full" ? "<th>بداية العقد</th><th>نهايته</th>" : ""}<th>القادمة</th><th>المتأخر</th><th>الحالة</th></tr></thead>
  <tbody>
    ${rows.map(({ t, st }) => { const vc = isVacant(t); return `<tr>
      <td><b>${t.unit || "—"}</b></td>
      ${mode === "full" ? `<td>${t.unit_type ? (UNIT_TYPE_AR[String(t.unit_type)] || "—") : unitLabel(p.property_type)}${unitSpecs(t) ? `<div style="font-size:.68rem;color:#5C6B67">${unitSpecs(t)}</div>` : ""}${(t as any).elec_account ? `<div style="font-size:.65rem;color:#5C6B67">كهرباء <span dir="ltr">${(t as any).elec_account}</span></div>` : ""}${(t as any).water_account ? `<div style="font-size:.65rem;color:#5C6B67">ماء <span dir="ltr">${(t as any).water_account}</span></div>` : ""}</td>` : ""}
      <td>${vc ? "<span style='color:#5C6B67'>— شاغرة —</span>" : t.name}</td>
      ${mode === "full" ? `<td dir="ltr">${vc ? "—" : (t.phone || "—")}</td><td dir="ltr">${t.contract_no || "—"}</td>` : ""}
      <td>${vc ? "—" : (t as any).covered_by ? `<span style="font-size:.7rem;color:#5C6B67">ضمن عقد ${((p.tenants || []) as any[]).find((x) => x.id === (t as any).covered_by)?.unit || "وحدة أخرى"}</span>` : sar(splitVat(Number(t.rent_amount) || 0, vatOf(p, t)).total)}</td>
      <td>${vc || (t as any).covered_by ? "—" : freqLabel(t.payment_frequency)}</td>
      ${mode === "full" ? `<td>${vc ? "—" : arDateH(t.contract_start)}</td><td>${vc ? "—" : arDateH(st.endDate)}</td>` : ""}
      ${/* «القادمة» من upcomingDate: nextDueDate هو أقدم قسط غير مسدَّد — تاريخ ماضٍ للمتأخر */ ""}
      <td>${vc ? "—" : st.upcomingDate ? arDate(st.upcomingDate) : st.upcomingDate === null ? "—" : arDate(st.nextDueDate)}</td>
      <td>${st.totalOwed ? `${(() => { const d = dueIncl(vc ? { amountDue: st.legacyArrears } : st, vatOf(p, t)); return d > 0
        ? `${sar(d)}${st.carriedDebt > 0 ? `<div style="font-size:.62rem;color:#9A4B00">+ ${sar(st.carriedDebt)} متأخرات سابقة</div>` : ""}`
        : `${sar(st.carriedDebt)}<div style="font-size:.62rem;color:#9A4B00">متأخرات سابقة</div>`; })()}${vc ? '<div style="font-size:.65rem;color:#5C6B67">على المستأجر السابق</div>' : ""}` : "—"}</td>
      <td>${vc ? '<span class="pill">شاغرة</span>'
          : st.inGrace ? '<span class="pill u">فترة سماح</span>'
          : isPartialOnly(st) && st.status === "late" ? '<span class="pill u">سداد جزئي</span>'
          : st.status === "late" ? '<span class="pill l">متأخر</span>'
          : (st.daysToEnd ?? 0) < 0 ? '<span class="pill l">انتهى العقد</span>'
          : st.status === "soon" ? '<span class="pill u">يستحق قريبًا</span>'
          : '<span class="pill p">منتظم</span>'}</td>
    </tr>`; }).join("")}
  </tbody>
</table>

${period && mode === "full" && periodShown.length ? `
<h1 style="font-size:1rem">تفصيل دفعات الفترة</h1>
<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>${ul}</th><th>المستأجر</th><th>المبلغ</th><th>الطريقة</th><th>المرجع</th></tr></thead>
  <tbody>
    ${periodShown
      /* كان payMethod(x.method) يمرّر نصّ الطريقة لدالة تنتظر الصفّ — فظهرت «—» في كل صفّ */
      .map((x: any) => `<tr><td>${arDate(x.paid_on)}</td><td>${x.unit || "—"}</td><td>${x.tenant_name || "—"}</td><td>${sar(Number(x.amount) || 0)}</td><td>${x._adjust ? "تصحيح" : payMethod(x)}</td><td dir="ltr">${(x as any).reference || "—"}</td></tr>`).join("")}
    <tr><td colspan="3"><b>إجمالي المُحصَّل</b></td><td colspan="2"><b>${sar(periodCollected)}</b></td></tr>
  </tbody>
</table></div>` : ""}

${mode === "full" ? `
<h1 style="font-size:1rem">توزيع الحالات</h1>
<table>
  <thead><tr><th>الحالة</th><th>عدد الوحدات</th><th>النسبة</th></tr></thead>
  <tbody>
    ${[["مؤجّرة ومنتظمة", occupied - late - soonCount], ["تستحق قريبًا", soonCount], ["متأخرة", late], ["شاغرة", vacantCount], ["منها عقود انتهت أو تنتهي قريبًا", expiringCount]]
      .filter(([, n]) => Number(n) > 0)
      .map(([l, n]) => `<tr><td>${l}</td><td>${n}</td><td>${p.tenants.length ? Math.round((Number(n) / p.tenants.length) * 100) : 0}%</td></tr>`).join("")}
  </tbody>
</table>` : ""}

<div class="note">كشف استرشادي صادر آليًّا من بيانات العقود المسجّلة بتاريخ ${arDate(today())}.${mode === "full" ? " المتأخرات والمحصَّل من السجلات المسجّلة في وثيق." : ""}</div>
<div class="sign"><div>المؤجّر / الوكيل: ${who}<br><br>التوقيع: ________________</div><div>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`كشف حساب — ${p.name}`, body, markOf(issuer));
}

/** فتح المستند في نافذة جديدة للطباعة */
/**
 * يعرض المستند للمستخدم.
 *
 * كان يعتمد على window.open وحدها، وسفاري على الآيفون يحجبها افتراضيًّا
 * (وكذلك وضع التطبيق المثبَّت)، فكان المستخدم يرى «اسمح بالنوافذ المنبثقة»
 * ولا يصل إلى مستنده أبدًا — وهو جوهر المنتج.
 *
 * الآن: تُجرَّب النافذة أولًا (أفضل تجربة على الحاسب للطباعة)، وإن حُجبت
 * يُعرض المستند داخل التطبيق نفسه في طبقة ملء الشاشة، فلا يعتمد على إذن.
 */
/** زر إضافي في شريط المستند (مثل «💬 واتساب» في سند القبض) — يظهر في العرض داخل التطبيق */
export type DocAction = { label: string; aria?: string; run: () => void };

/** يعيد "inline" إن عُرض داخل التطبيق (فظهرت الأزرار الإضافية)، و"window" إن فُتح في تبويب جديد */
export function openDoc(html: string, opts?: { actions?: DocAction[] }): "inline" | "window" {
  /* (28 نوفمبر — التقييم الرابع) على الجوال أو التطبيق المثبَّت يُعرض داخل التطبيق مباشرة:
     التبويب الجديد كان يُخرج المستخدم من مكانه، والرجوع يعيد تحميل اللوحة. الحاسب كما كان. */
  try {
    const narrow = window.matchMedia("(max-width: 767px)").matches
      || window.matchMedia("(display-mode: standalone)").matches;
    if (narrow) { showDocInline(html, opts?.actions); return "inline"; }
  } catch { /* نكمل */ }
  try {
    const w = window.open("", "_blank");
    if (w && w.document) {
      w.document.write(html);
      w.document.close();
      /* المستند لا يحتاج مرجعًا إلى نافذة التطبيق — نقطع الطريق احتياطًا */
      try { (w as any).opener = null; } catch { /* لا شيء */ }
      return "window";
    }
  } catch {
    /* محجوبة — نكمل إلى البديل */
  }
  showDocInline(html, opts?.actions);
  return "inline";
}

/** صفحات الروابط العامة (رابط المالك، كشف المستأجر) تُفتح من واتساب أو المتصفح مباشرة،
 *  والمتصفح لا يسمح للصفحة أن تغلق نفسها — فزرّ «إغلاق» فيها لا يفعل شيئًا. يُزال هناك فقط. */
export const stripCloseButton = (html: string) =>
  html.replace('<button class="b" id="wq-close" type="button">إغلاق</button>', "");

/** عرض المستند داخل الصفحة في طبقة ملء الشاشة مع أزرار طباعة وإغلاق */
function showDocInline(html: string, actions?: DocAction[]) {
  const prev = document.getElementById("watheq-doc-overlay");
  if (prev) prev.remove();

  const overlay = document.createElement("div");
  overlay.id = "watheq-doc-overlay";
  overlay.setAttribute("dir", "rtl");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "مستند وثيق");
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:99999;background:#F6F1E4;display:flex;flex-direction:column";

  const bar = document.createElement("div");
  bar.style.cssText =
    "flex:0 0 auto;display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;background:#0E3A37;" +
    "align-items:center;padding-top:calc(10px + env(safe-area-inset-top))";

  const setLabel = (b: HTMLElement, label: string) => { b.innerHTML = iconizeHtml(escH(label)); };
  const mkBtn = (label: string, bg: string, color: string) => {
    const b = document.createElement("button");
    setLabel(b, label);
    b.style.cssText =
      `appearance:none;border:0;border-radius:10px;padding:10px 16px;font-size:15px;` +
      `font-weight:700;cursor:pointer;background:${bg};color:${color};` +
      `font-family:inherit;min-height:44px`;
    return b;
  };

  const printBtn = mkBtn("🖨️ طباعة / حفظ PDF", "#E7C877", "#0E3A37");
  const closeBtn = mkBtn("✕ إغلاق", "transparent", "#F6F1E4");
  closeBtn.setAttribute("aria-label", "إغلاق المستند والعودة");
  closeBtn.style.border = "1px solid rgba(246,241,228,.45)";

  const frame = document.createElement("iframe");
  frame.style.cssText = "flex:1 1 auto;width:100%;border:0;background:#fff";
  frame.setAttribute("title", "مستند وثيق");

  printBtn.onclick = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.print();
    }
  };
  /* قفل تمرير الصفحة خلف المستند، والإغلاق بزر Esc أو «رجوع» المتصفح يُعيد المستخدم لمكانه */
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  const onPop = () => close(true);
  function close(fromPop = false) {
    overlay.remove();
    document.body.style.overflow = prevOverflow;
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("popstate", onPop);
    if (!fromPop) { try { if (history.state && (history.state as any).watheqDoc) history.back(); } catch { /* */ } }
  }
  window.addEventListener("keydown", onKey);
  try { history.pushState({ ...(history.state || {}), watheqDoc: 1 }, ""); window.addEventListener("popstate", onPop); } catch { /* */ }
  closeBtn.onclick = () => close();

  bar.appendChild(printBtn);
  /* (اختبار المستخدم 20 ديسمبر 2026) إرسال سند القبض للمستأجر من شاشة السند نفسها —
     كان في الإشعار الذي يختفي بعد ثوانٍ، أو في سجل المدفوعات */
  /* بزرّ إضافي تضيق الشاشة: نختصر «طباعة» وحشو الأزرار حتى تبقى في سطر واحد على 390px */
  if (actions?.length) {
    setLabel(printBtn, "🖨️ طباعة / PDF");
    [printBtn, closeBtn].forEach((b) => { b.style.paddingInline = "12px"; });
  }
  (actions || []).forEach((a) => {
    const b = mkBtn(a.label, "#1F7A4D", "#fff");
    b.style.paddingInline = "12px";
    if (a.aria) b.setAttribute("aria-label", a.aria);
    b.onclick = () => a.run();
    bar.appendChild(b);
  });
  bar.appendChild(closeBtn);
  overlay.appendChild(bar);
  overlay.appendChild(frame);
  document.body.appendChild(overlay);

  /* شريط المستند الداخلي له «طباعة» و«إغلاق» (window.close لا يعمل داخل الإطار) —
     نخفيهما لأن الشريط العلوي يؤديهما، ونُبقي زر اللغة إن وُجد. */
  frame.onload = () => {
    try {
      const d = frame.contentDocument;
      if (!d) return;
      ["wq-print", "wq-close"].forEach((id) => { const el = d.getElementById(id); if (el) (el as HTMLElement).style.display = "none"; });
      const bar = d.querySelector(".noprint") as HTMLElement | null;
      if (bar && !d.getElementById("wq-lang")) bar.style.display = "none";
    } catch { /* لا شيء */ }
  };
  // srcdoc بدل document.write: يعمل في كل المتصفحات ولا يحتاج إذنًا
  frame.srcdoc = html;
}

// ============================================================
// كشوف حساب جمعيات الملاك — بنفس هوية مستندات الأملاك
// ============================================================

type OwnerRow = {
  id?: string; name: string; unit: string | null; phone: string | null;
  months_late: number; last_paid: string | null; partial_amount?: number | null; prepaid_months?: number | null;
  /** v63: رسم خاص بالمالك (من حصته) وحصته ومساحته */
  fee_override?: number | null; share_pct?: number | null; area_m2?: number | null;
  /** v127: نقل الملكية */
  left_on?: string | null; acquired_on?: string | null; transfer_balance?: number | string | null;
};
type AssociationDoc = {
  name: string; units?: number; fee: number;
  mullak_reg_no?: string | null; unified_no?: string | null;
  quorum_first_pct?: number | null; quorum_second_pct?: number | null;
  cert_expiry?: string | null; fund_balance?: number | null;
  /** v63: فترة الرسم وأساسه — الافتراضي شهري ومتساوٍ كما قبلها */
  fee_period?: string | null; fee_basis?: string | null; total_budget?: number | null;
  owners?: OwnerRow[];
};

/** رسم المالك الفعلي للفترة: الخاص (من حصته) وإلا رسم الجمعية */
const ownerFee = (o: OwnerRow, fee: number) => (Number(o.fee_override) > 0 ? Number(o.fee_override) : fee);
const owed = (o: OwnerRow, fee: number) =>
  Math.max(0, Math.round(((Number(o.months_late) || 0) * ownerFee(o, fee) - (Number(o.partial_amount) || 0)) * 100) / 100);
/** (30 سبتمبر 2026) الرسم يُطبع بفترته: كان الرسم الشهري يظهر في محضر الاجتماع
 *  السنوي تحت «اشتراك الصيانة لعام …» فيُقرأ رسمًا سنويًّا. */
const isAnnual = (a?: { fee_period?: string | null } | null) => a?.fee_period === "annual";
const perWord = (a?: { fee_period?: string | null } | null) => (isAnnual(a) ? "سنويًّا" : "شهريًّا");
const perAdj = (a?: { fee_period?: string | null } | null) => (isAnnual(a) ? "السنوي" : "الشهري");
const periodsWord = (n: number, a?: { fee_period?: string | null } | null) => {
  const x = Math.abs(Math.round(Number(n) || 0)), r = x % 100;
  if (isAnnual(a)) return x === 1 ? "سنة واحدة" : x === 2 ? "سنتان" : r >= 3 && r <= 10 ? `${x} سنوات` : `${x} سنة`;
  return x === 1 ? "شهر واحد" : x === 2 ? "شهران" : r >= 3 && r <= 10 ? `${x} أشهر` : r >= 11 ? `${x} شهرًا` : `${x} شهر`;
};

// ─── نصاب الجمعية العامة ─────────────────────────────────────────
/** حضور الاجتماع: مالك/وحدة وحصته (إن وُزّعت) وهل حضر (أصالةً أو وكالة) */
export type HoaAttendance = { name: string; unit?: string | null; share_pct?: number | null; present: boolean };
export type HoaQuorum = {
  basis: "shares" | "units" | "none"; present: number; total: number; pct: number | null;
  met: boolean | null; round: 1 | 2; threshold: number;
};
/**
 * النصاب (النظام الأساسي الاسترشادي لجمعية الملاك — المرجع المعتمد في وثيق):
 *  • الاجتماع الأول: يصح بحضور ملاك يملكون 75٪ على الأقل من الحصص (نسب الملكية/المساحة).
 *  • الاجتماع الثاني (بعد عدم اكتمال الأول): يصح بأي عدد من الحاضرين.
 * إن أُدخلت الحصص لكل الملاك يُحتسب بها؛ وإلا بعدد الوحدات (تقريب يُذكر صراحةً في المحضر).
 * بلا بيانات حضور ⇒ met = null (لم يُعقد بعد) فلا يُطبع أي قرار كأنه أُقرّ.
 */
export function hoaQuorum(d: { attendance?: HoaAttendance[] | null; attendees?: number | string | null; total_units?: number | string | null; round?: number | string | null;
  /** حسب النظام الأساسي للجمعية: نصاب الاجتماع الأول (افتراضي 75٪) والثاني (null = أي عدد) */
  first_pct?: number | string | null; second_pct?: number | string | null }): HoaQuorum {
  const round: 1 | 2 = Number(d.round) === 2 ? 2 : 1;
  const firstPct = Number(d.first_pct) > 0 && Number(d.first_pct) <= 100 ? Number(d.first_pct) : 75;
  const secondPct = Number(d.second_pct) > 0 && Number(d.second_pct) <= 100 ? Number(d.second_pct) : null;
  const threshold = round === 2 ? (secondPct ?? 0) : firstPct;
  const list = Array.isArray(d.attendance) ? d.attendance : [];
  const mk = (basis: HoaQuorum["basis"], present: number, total: number): HoaQuorum => {
    const pct = total > 0 ? Math.round((present / total) * 10000) / 100 : null;
    const met = basis === "none" ? null : round === 2 && secondPct === null ? present > 0 : pct !== null && pct >= threshold;
    return { basis, present, total, pct, met, round, threshold };
  };
  /* قائمة حضور بلا أي حاضر = لم يُسجَّل الحضور بعد (لا «غير متحقق») */
  if (list.length && !list.some((a) => a.present)) return mk("none", 0, list.length);
  if (list.length) {
    const u = (x: any) => Math.round((Number(x) || 0) * 10000);
    const allShares = list.every((a) => Number(a.share_pct) > 0);
    const sum = list.reduce((s, a) => s + u(a.share_pct), 0);
    if (allShares && Math.abs(sum - 1000000) <= 100) {
      return mk("shares", list.filter((a) => a.present).reduce((s, a) => s + u(a.share_pct), 0) / 10000, sum / 10000);
    }
    const anyPresent = list.some((a) => a.present);
    if (anyPresent || d.attendees === "" || d.attendees == null) {
      return anyPresent ? mk("units", list.filter((a) => a.present).length, list.length) : mk("none", 0, list.length);
    }
  }
  if (d.attendees !== "" && d.attendees != null && Number(d.total_units) > 0) {
    return mk("units", Math.max(0, Number(d.attendees) || 0), Number(d.total_units));
  }
  return mk("none", 0, Number(d.total_units) || list.length || 0);
}

/** سطر النصاب في المحضر */
function quorumBlock(q: HoaQuorum): string {
  const pctTxt = q.pct === null ? "—" : `${q.pct.toLocaleString("en-US", { maximumFractionDigits: 2 })}٪`;
  const what = q.basis === "shares" ? `الحاضرون يملكون ${pctTxt} من الحصص`
    : q.basis === "units" ? `حضر ${q.present} من ${q.total} وحدة (${pctTxt}) — احتُسب بعدد الوحدات لعدم إدخال حصص الملكية`
    : "لم تُدخل بيانات الحضور بعد";
  const need = q.round === 2
    ? (q.threshold > 0 ? `المطلوب في الاجتماع الثاني ${q.threshold}٪ حسب النظام الأساسي للجمعية` : "الاجتماع الثاني يصح بأي عدد من الحاضرين حسب النظام الأساسي للجمعية")
    : `المطلوب في الاجتماع الأول ${q.threshold}٪ من الحصص حسب النظام الأساسي للجمعية`;
  const law = "ويُشترط نظامًا لإقرار القرارات موافقة ملاك ثلاثة أرباع المساحة الإجمالية للوحدات (المادة 18/6).";
  if (q.met === true) return `<div class="note" style="border-inline-start-color:#1E9E6A;background:#E6F4EC;color:#137a50"><b>النصاب متحقق ✓</b> — ${what}. (${need}.) ${law}</div>`;
  if (q.met === false) return `<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c"><b>النصاب غير متحقق ✗</b> — ${what}، و${need}.
    لذلك لم يُتّخذ أي قرار في هذا الاجتماع، ويُدعى إلى اجتماع ثانٍ.</div>`;
  return `<div class="note"><b>النصاب: يُحتسب عند الانعقاد</b> — ${need}. تُدوَّن القرارات بعد التحقق من النصاب والتصويت. ${law}</div>`;
}
/** نص القرار: يُطبع «أُقرّ» فقط إن تحقق النصاب */
/* لا يُثبت المحضر وقائع لم تقع: القرار يُطبع «مُقرًّا» فقط إن تحقق النصاب وأكّد المدير
   أن البند أُقرّ فعلًا (approved[n] من «عُقد الاجتماع وأُقرّ البند»). وإلا فراغ يُدوَّن بعد التصويت. */
const decided = (q: HoaQuorum, text: string, ticked?: boolean) =>
  q.met === true && ticked ? text : q.met === false ? `<span style="color:#a5322c">لم يُتّخذ قرار — النصاب غير مكتمل</span>` : "________________________________ <span style=\"color:#5C6B67;font-size:.75rem\">(يُدوَّن بعد التصويت)</span>";

/** جدول الحضور والتوقيعات — بالحصص إن وُجدت */
function attendanceTable(a: AssociationDoc, list: HoaAttendance[] | null | undefined, esc: (s: any) => string): string {
  const rows = Array.isArray(list) && list.length ? list : null;
  const shares = !!rows && rows.some((r) => Number(r.share_pct) > 0);
  if (rows) {
    return `<table>
  <thead><tr><th>#</th><th>اسم المالك</th><th>الوحدة</th>${shares ? "<th>الحصة</th>" : ""}<th>الحضور</th><th>التوقيع</th></tr></thead>
  <tbody>${rows.map((o, i) => `<tr><td>${i + 1}</td><td>${esc(o.name)}</td><td>${esc(o.unit || "—")}</td>${shares ? `<td>${Number(o.share_pct) > 0 ? `${Number(o.share_pct).toLocaleString("en-US", { maximumFractionDigits: 4 })}٪` : "—"}</td>` : ""}<td>${o.present ? "حاضر" : "غائب"}</td><td>${o.present ? "________________" : ""}</td></tr>`).join("")}</tbody>
</table>`;
  }
  return `<table>
  <thead><tr><th>#</th><th>اسم المالك</th><th>الوحدة</th><th>التوقيع</th></tr></thead>
  <tbody>
    ${(a.owners && a.owners.length
      ? a.owners.map((o, i) => `<tr><td>${i + 1}</td><td>${esc(o.name)}</td><td>${esc(o.unit || "—")}</td><td>________________</td></tr>`).join("")
      : Array.from({ length: 8 }, (_, i) => `<tr><td>${i + 1}</td><td>________________</td><td>____</td><td>________________</td></tr>`).join(""))}
  </tbody>
</table>`;
}

/**
 * المُصدِر في مستندات الجمعية = المكتب (اسم الفوترة ثم اسم المنشأة) وإلا «إدارة الجمعية».
 * لا تظهر بيانات تواصل وثيق أبدًا كمُصدِر لمستند جمعية (التذييل الأصلي يعود إليها حين لا اسم).
 */
function hoaIssuer(issuer: Issuer, a: { name: string }): Issuer {
  const name = String(issuer?.billing_name || issuer?.org_name || "").trim() || `إدارة ${a.name}`;
  return { ...(issuer || {}), billing_name: name };
}
/** سطر رقم التسجيل في «ملاك» والرقم الموحّد — النظام يشترط اسم الجمعية ورقم تسجيلها في مراسلاتها */
const regLine = (a: any) => {
  const parts = [a?.mullak_reg_no ? `رقم التسجيل في «ملاك»: ${a.mullak_reg_no}` : "", a?.unified_no ? `الرقم الموحّد: ${a.unified_no}` : ""].filter(Boolean);
  return parts.length ? `<div class="sub" style="margin-top:-12px">${parts.join(" · ")}</div>` : "";
};

/** بند الرسوم في المحضر: بفترته، أو حسب الحصص */
const feeClause = (fee: number, a: AssociationDoc, basis?: string | null, dueDay?: string | null) =>
  (basis || a.fee_basis) === "share"
    ? `توزيع رسوم الاشتراك على الوحدات حسب حصة كل وحدة من الموازنة المعتمدة، وتُستحق ${perWord(a)}${dueDay ? `، وتُسدَّد ${dueDay}` : ""}.`
    : fee ? `تحديد الاشتراك بمبلغ <b>${sar(fee)}</b> ريال لكل وحدة ${perWord(a)}${dueDay ? `، يُسدَّد ${dueDay}` : ""}.` : "";

/** كشف حساب مالك واحد في جمعية */
export function ownerStatementHTML(
  o: OwnerRow, a: AssociationDoc, issuer: Issuer = {}, payments: PaymentRow[] = [],
  /** v127: اسم المالك السابق (لمن اشترى) واسم المشتري (لمن باع) */
  rel: { predecessor?: string | null; successor?: string | null } = {}
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  o = scrub(o);
  a = scrub(a);
  issuer = scrub(issuer);
  payments = scrub(payments);
  const fee = ownerFee(o, Number(a.fee) || 0);
  issuer = hoaIssuer(issuer, a);
  const who = issuer.billing_name as string;
  const due = owed(o, fee);
  const partial = Number(o.partial_amount) || 0;
  const received = Math.round(payments.reduce((x, r) => x + (Number(r.amount) || 0), 0) * 100) / 100;
  /* الرصيد لكم (مقدَّم + جزئي حين لا متأخرات) — لموازنة «الاستحقاقات = المستلم + المتبقي − الرصيد لكم» */
  const credit = (Number(o.months_late) || 0) > 0 ? 0 : Math.round(((Number(o.prepaid_months) || 0) * fee + partial) * 100) / 100;
  /* v127: رصيد انتقل مع الوحدة عند الشراء (سالب = دين على البائع تحمّله المشتري، موجب = رصيد مقدَّم) —
     يُفصل عن استحقاقات المالك نفسه: استحقاقاته = المستلم + المتبقي − الرصيد لكم + المنقول */
  const tb = Math.round((Number(o.transfer_balance) || 0) * 100) / 100;
  const former = !!o.left_on;
  rel = scrub(rel);

  const body = `
${header("كشف حساب مالك", o.name, issuer)}
<h1>${former ? "كشف حساب المالك السابق للوحدة رقم" : "كشف حساب الوحدة رقم"} (${o.unit || "—"})</h1>
<div class="sub">${a.name} · جمعية ملاك${a.units ? ` · ${countAr(a.units, "وحدة")}` : ""}</div>
${regLine(a)}

<div class="grid">
  <div class="box">
    <h3>بيانات الجمعية</h3>
    <div class="r"><span>الاسم</span><span>${a.name}</span></div>
    <div class="r"><span>الاشتراك ${perAdj(a)}${Number(o.fee_override) > 0 ? " للوحدة" : ""}</span><span>${sar(fee)} ريال</span></div>
    ${Number(o.share_pct) > 0 && a.fee_basis === "share" ? `<div class="r"><span>حصة الوحدة</span><span>${Number(o.share_pct).toLocaleString("en-US", { maximumFractionDigits: 4 })}٪</span></div>` : ""}
    ${a.cert_expiry ? `<div class="r"><span>انتهاء الشهادة</span><span>${arDate(a.cert_expiry)}</span></div>` : ""}
    ${issuer.billing_phone ? `<div class="r"><span>للتواصل</span><span>${issuer.billing_phone}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>بيانات المالك</h3>
    <div class="r"><span>الاسم</span><span>${o.name}</span></div>
    <div class="r"><span>الوحدة</span><span>${o.unit || "—"}</span></div>
    <div class="r"><span>آخر سداد</span><span>${arDate(o.last_paid)}</span></div>
    ${o.acquired_on ? `<div class="r"><span>تاريخ التملّك</span><span>${arDate(o.acquired_on)}</span></div>` : ""}
    ${former ? `<div class="r"><span>باع الوحدة في</span><span>${arDate(o.left_on)}${rel.successor ? ` · إلى ${rel.successor}` : ""}</span></div>` : ""}
  </div>
</div>
${former ? `<div class="note">انتقلت ملكية الوحدة${rel.successor ? ` إلى ${rel.successor}` : ""} بتاريخ ${arDate(o.left_on)}. يبيّن هذا الكشف حسابكم حتى تاريخ البيع وما سُدِّد بعده، ولا تُستحق عليكم اشتراكات بعده.</div>` : ""}

<div class="tot">
  <div><div class="v r">${o.months_late || 0}</div><div class="l">${isAnnual(a) ? "سنوات متأخرة" : "أشهر متأخرة"}</div></div>
  <div><div class="v">${sar(fee)}</div><div class="l">الاشتراك ${perAdj(a)} (ريال)</div></div>
  ${(Number(o.months_late) || 0) === 0 && (Number(o.prepaid_months) || 0) > 0
    ? `<div><div class="v g">${Number(o.prepaid_months) || 0}</div><div class="l">${isAnnual(a) ? "سنوات" : "أشهر"} مسدَّدة مقدَّمًا</div></div>`
    : `<div><div class="v g">${sar(partial)}</div><div class="l">${(Number(o.months_late) || 0) > 0 ? "مدفوع جزئيًّا" : "رصيد لكم"} (ريال)</div></div>`}
  <div><div class="v g">${sar(received)}</div><div class="l">إجمالي المستلم (ريال)</div></div>
</div>

<table><tbody>
  ${tb !== 0 ? `<tr><td>${tb < 0 ? "رصيد على الوحدة انتقل إليكم" : "رصيد مقدَّم انتقل إليكم"} من المالك السابق${rel.predecessor ? ` (${rel.predecessor})` : ""} عند الشراء</td><td style="text-align:left;font-weight:600">${sar(Math.abs(tb))} ريال ${tb < 0 ? "عليكم" : "لكم"}</td></tr>` : ""}
  <tr><td>إجمالي الاستحقاقات ${o.acquired_on ? "منذ التملّك" : "حتى تاريخه"} <span style="color:#5C6B67;font-size:.75rem">(المستلم + المتبقي − الرصيد لكم${tb !== 0 ? (tb < 0 ? " − المنقول عليكم" : " + المنقول لكم") : ""})</span></td><td style="text-align:left;font-weight:600">${sar(Math.round((received + due - credit + tb) * 100) / 100)} ريال</td></tr>
  <tr><td>إجمالي المستلم</td><td style="text-align:left;font-weight:600">${sar(received)} ريال</td></tr>
  <tr style="background:#F3EEE2;font-weight:700"><td>${due > 0 ? "المتبقي عليكم" : "الرصيد لكم"}</td><td style="text-align:left">${sar(due > 0 ? due : credit)} ريال</td></tr>
</tbody></table>
${due > 0 ? `<div class="due"><span class="l">الرصيد المستحق حتى تاريخه</span><span class="v">${sar(due)} ريال</span></div>`
  : `<div class="note">لا مستحقات على الوحدة حتى تاريخه${(Number(o.prepaid_months) || 0) > 0 ? ` — مسدَّد مقدَّمًا لـ ${periodsWord(Number(o.prepaid_months), a)}` : ""}${partial > 0 && !(Number(o.months_late) > 0) ? ` — ورصيد لكم ${sar(partial)} ريال يُخصم من ${isAnnual(a) ? "السنة القادمة" : "الشهر القادم"}` : ""}.</div>`}

${payments.length ? `
<h1 style="font-size:1rem">المدفوعات المستلمة</h1>
<table>
  <thead><tr><th>#</th><th>تاريخ الاستلام</th><th>المبلغ (ريال)</th><th>طريقة السداد</th><th>السند / المرجع</th></tr></thead>
  <tbody>
    ${payments.map((r, i) => `<tr>
      <td>${i + 1}</td><td>${r.paid_on ? arDate(r.paid_on) : "—"}</td><td>${sar(r.amount)}</td>
      <td>${payMethod(r)}</td><td>${r.note ? r.note /* مُعقَّم بـscrub أعلاه — escH هنا كان يهرّب مرتين */ : "—"}</td>
    </tr>`).join("")}
    <tr style="background:#F3EEE2;font-weight:700">
      <td colspan="2">إجمالي المستلم</td><td>${sar(received)}</td><td colspan="2">${countAr(payments.length, "عملية")}</td>
    </tr>
  </tbody>
</table>` : `<div class="note">لا توجد مدفوعات موثّقة في سجل المنصة لهذه الوحدة حتى تاريخه.</div>`}

<div class="note">
  تُخصَّص اشتراكات الصيانة لتشغيل الأجزاء المشتركة وصيانتها وفق الموازنة المعتمدة، ويكون السداد في الحساب البنكي للجمعية.
  هذا كشف استرشادي صادر آليًّا — يُرجى مطابقته مع سجلاتكم وإشعارنا بأي فرق.
</div>

<div class="sign">
  <div>إدارة الجمعية: ${who}<br><br>التوقيع: ________________</div>
  <div>المالك: ${o.name}<br><br>التوقيع: ________________</div>
</div>
${footer(issuer)}`;
  return SHELL(`كشف حساب — ${o.name}`, body, markOf(issuer));
}

/** كشف حساب الجمعية كاملة — كل الملّاك */
export function associationStatementHTML(a: AssociationDoc, issuer: Issuer = {}) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  a = scrub(a);
  issuer = scrub(issuer);
  const fee = Number(a.fee) || 0;
  issuer = hoaIssuer(issuer, a);
  const who = issuer.billing_name as string;
  const rows = a.owners || [];
  /* (محاكاة 15 سنة — 24 ديسمبر 2026) البائع (left_on) يبقى في الكشف بدينه، لكنه ليس مالكًا حاليًّا:
     كان يُعدّ في «إجمالي الملّاك» والإيراد المتوقع ونسبة الانتظام (144 مالكًا لجمعية من 120 وحدة) */
  const current = rows.filter((o: any) => !o.left_on);
  const late = current.filter((o) => (Number(o.months_late) || 0) > 0);
  const totalDue = Math.round(rows.reduce((s, o) => s + owed(o, fee), 0) * 100) / 100;
  const expected = Math.round(current.reduce((s, o) => s + ownerFee(o, fee), 0) * 100) / 100;
  const pct = current.length ? Math.round(((current.length - late.length) / current.length) * 100) : 0;

  const body = `
${header("كشف حساب جمعية", a.name, issuer)}
<h1>كشف حساب ${a.name}</h1>
${regLine(a)}
<div class="sub">جمعية ملاك · ${countAr(current.length, "مالك")}${a.units ? ` من ${countAr(a.units, "وحدة")}` : ""} · ${a.fee_basis === "share" ? `الاشتراك ${perAdj(a)} حسب حصة كل وحدة` : `الاشتراك ${perAdj(a)} ${sar(fee)} ريال`}</div>

<div class="tot">
  <div><div class="v">${current.length}</div><div class="l">إجمالي الملّاك</div></div>
  <div><div class="v g">${rows.length - late.length}</div><div class="l">منتظم</div></div>
  <div><div class="v r">${late.length}</div><div class="l">متأخر</div></div>
  <div><div class="v">${pct}%</div><div class="l">نسبة السداد</div></div>
</div>

<div class="grid">
  <div class="box">
    <h3>الوضع المالي</h3>
    <div class="r"><span>الإيرادات المتوقّعة ${isAnnual(a) ? "للسنة" : "للشهر"}</span><span>${sar(expected)} ريال</span></div>
    <div class="r"><span>إجمالي المتأخر</span><span>${sar(totalDue)} ريال</span></div>
    ${a.fund_balance != null ? `<div class="r"><span>رصيد الصندوق</span><span>${moneySigned(a.fund_balance)} ريال</span></div>` : ""}
  </div>
  <div class="box">
    <h3>الوضع النظامي</h3>
    <div class="r"><span>انتهاء الشهادة</span><span>${arDate(a.cert_expiry)}</span></div>
    ${issuer.cr_number ? `<div class="r"><span>السجل التجاري</span><span>${issuer.cr_number}</span></div>` : ""}
    ${issuer.billing_phone ? `<div class="r"><span>للتواصل</span><span>${issuer.billing_phone}</span></div>` : ""}
  </div>
</div>

${totalDue > 0 ? `<div class="due"><span class="l">إجمالي المستحق على الملّاك</span><span class="v">${sar(totalDue)} ريال</span></div>` : ""}

<table>
  <thead><tr><th>الوحدة</th><th>المالك</th><th>${isAnnual(a) ? "سنوات" : "أشهر"} متأخرة</th><th>المتأخر (ريال)</th><th>آخر سداد</th><th>الحالة</th></tr></thead>
  <tbody>
    ${rows.map((o) => {
      const d = owed(o, fee); const m = Number(o.months_late) || 0;
      return `<tr>
        <td>${o.unit || "—"}</td>
        <td>${o.name}</td>
        <td>${m || "—"}</td>
        <td>${d ? sar(d) : "—"}</td>
        <td>${arDate(o.last_paid)}</td>
        <td>${m >= 3 ? '<span class="pill l">متأخر 3+</span>'
            : (Number(o.partial_amount) || 0) > 0 && m > 0 ? '<span class="pill u">دفع جزءًا</span>'
            : m > 0 ? '<span class="pill l">متأخر</span>'
            : '<span class="pill p">لا متأخرات</span>'}</td>
      </tr>`;
    }).join("")}
  </tbody>
</table>

<div class="note">كشف استرشادي صادر آليًّا من بيانات الجمعية المسجّلة بتاريخ ${arDate(today())}. يُصرف من الاشتراكات وفق الموازنة المعتمدة من الجمعية العامة.</div>
<div class="sign"><div>إدارة الجمعية: ${who}<br><br>التوقيع: ________________</div><div>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`كشف حساب — ${a.name}`, body, markOf(issuer));
}

// ============================================================
// الموازنة التقديرية ومحضر الجمعية العمومية التأسيسية
// ============================================================

export type BudgetItem = { label: string; monthly: number; note?: string | null };

/** بنود مصروفات نموذجية لعقار سكني مشترك — نقطة بداية يعدّلها المستخدم */
export const DEFAULT_BUDGET_ITEMS: BudgetItem[] = [
  { label: "النظافة العامة للأجزاء المشتركة", monthly: 0 },
  { label: "الأمن والحراسة", monthly: 0 },
  { label: "صيانة المصاعد (عقد دوري)", monthly: 0 },
  { label: "صيانة التكييف والتهوية", monthly: 0 },
  { label: "كهرباء ومياه الأجزاء المشتركة", monthly: 0 },
  { label: "صيانة المضخات والخزانات", monthly: 0 },
  { label: "مكافحة الحشرات", monthly: 0 },
  { label: "أعمال سباكة وكهرباء طارئة", monthly: 0 },
  { label: "أجرة مدير العقار", monthly: 0 },
  { label: "مصروفات إدارية وبنكية", monthly: 0 },
];

/** الموازنة التقديرية السنوية — أساس اعتماد الاشتراك من الجمعية العامة */
export function budgetHTML(
  a: AssociationDoc & { units?: number },
  budget: { year: number; items: BudgetItem[]; reserve_pct?: number; notes?: string | null },
  issuer: Issuer = {}
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  a = scrub(a);
  budget = scrub(budget);
  issuer = scrub(issuer);
  issuer = hoaIssuer(issuer, a);
  const who = issuer.billing_name as string;
  const items = (budget.items || []).filter((i) => i && i.label);
  const monthlyTotal = items.reduce((s, i) => s + (Number(i.monthly) || 0), 0);
  const annualOps = monthlyTotal * 12;
  const reservePct = Number(budget.reserve_pct ?? 10) || 0;
  const reserve = Math.round(annualOps * (reservePct / 100));
  const annualTotal = annualOps + reserve;

  /* (محاكاة 24 ديسمبر) الملاك الحاليون وحدهم: البائع يبقى برسمه المجمّد فكان يُضاف للإيراد الحالي */
  const curOwners = (a.owners || []).filter((o: any) => !o.left_on);
  const units = Number(a.units) || curOwners.length || 0;
  const perUnitYear = units ? Math.round(annualTotal / units) : 0;
  const perUnitMonth = units ? Math.round(annualTotal / units / 12) : 0;
  const currentFee = Number(a.fee) || 0;
  /* (30 سبتمبر 2026) الرسم بفترته: السنوي لا يُضرب في 12. وبالحصص: مجموع رسوم الملاك الفعلية */
  const ppy = isAnnual(a) ? 1 : 12;
  const byShares = a.fee_basis === "share" && curOwners.length > 0;
  const currentAnnual = byShares
    ? Math.round(curOwners.reduce((s, o) => s + ownerFee(o, currentFee), 0) * ppy * 100) / 100
    : currentFee * ppy * units;
  const gap = annualTotal - currentAnnual;

  const body = `
${header("موازنة تقديرية", String(budget.year), issuer)}
<h1>الموازنة التقديرية لعام ${budget.year}</h1>
<div class="sub">${a.name} · جمعية ملاك${units ? ` · ${countAr(units, "وحدة")}` : ""}</div>

<div class="note">
  هذه موازنة تقديرية تُعرض على الجمعية العامة لاعتمادها، وعلى أساسها يُحدَّد اشتراك الصيانة.
  الأرقام أدناه مدخلة من إدارة الجمعية وقابلة للتعديل قبل التصويت.
</div>

<h1 style="font-size:1rem">أولًا: المصروفات التشغيلية</h1>
<table>
  <thead><tr><th>#</th><th>البند</th><th>شهريًّا (ريال)</th><th>سنويًّا (ريال)</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${items.map((i, n) => `<tr>
      <td>${n + 1}</td>
      <td>${String(i.label).replace(/</g, "&lt;")}</td>
      <td>${sar(i.monthly)}</td>
      <td>${sar((Number(i.monthly) || 0) * 12)}</td>
      <td>${i.note ? String(i.note).replace(/</g, "&lt;") : "—"}</td>
    </tr>`).join("")}
    <tr style="background:#F3EEE2;font-weight:700">
      <td colspan="2">إجمالي المصروفات التشغيلية</td>
      <td>${sar(monthlyTotal)}</td>
      <td>${sar(annualOps)}</td>
      <td>—</td>
    </tr>
  </tbody>
</table>

<h1 style="font-size:1rem">ثانيًا: احتياطي الصيانة الرأسمالية</h1>
<table>
  <tbody>
    <tr><td>نسبة الاحتياطي من المصروفات التشغيلية</td><td style="text-align:left;font-weight:600">${reservePct}%</td></tr>
    <tr><td>مبلغ الاحتياطي السنوي</td><td style="text-align:left;font-weight:600">${sar(reserve)} ريال</td></tr>
  </tbody>
</table>
<div class="note">
  يُخصَّص الاحتياطي للأعمال الكبيرة غير الدورية (تجديد المصاعد، العزل، الأصباغ الخارجية، استبدال المضخات)،
  ويقي الملّاك من مطالبات مالية مفاجئة.
</div>

<div class="due">
  <span class="l">إجمالي الموازنة التقديرية لعام ${budget.year}</span>
  <span class="v">${sar(annualTotal)} ريال</span>
</div>

<h1 style="font-size:1rem">ثالثًا: الاشتراك المقترح لكل وحدة</h1>
${units > 0 ? `<div class="tot">
  <div><div class="v">${units}</div><div class="l">عدد الوحدات</div></div>
  <div><div class="v">${sar(perUnitYear)}</div><div class="l">سنويًّا لكل وحدة (ريال)</div></div>
  <div><div class="v">${sar(perUnitMonth)}</div><div class="l">شهريًّا لكل وحدة (ريال)</div></div>
  ${currentAnnual > 0
    ? `<div><div class="v ${gap > 0 ? "r" : "g"}">${sar(Math.abs(gap))}</div><div class="l">${gap > 0 ? "عجز متوقّع (ريال)" : "فائض متوقّع (ريال)"}</div></div>`
    : `<div><div class="v">—</div><div class="l">لم يُعتمد اشتراك بعد</div></div>`}
</div>` : `<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c">
  <b>لم يُحدَّد عدد الوحدات.</b> أدخل عدد وحدات العقار في إعدادات الجمعية ليُحتسب الاشتراك المقترح لكل وحدة —
  وهو الرقم الذي تُبنى عليه الموازنة.
</div>`}

${currentAnnual > 0 ? `<table>
  <tbody>
    <tr><td>الاشتراك الحالي المعتمد</td><td style="text-align:left;font-weight:600">${byShares ? `حسب حصة كل وحدة (${isAnnual(a) ? "سنويًّا" : "شهريًّا"})` : `${sar(currentFee)} ريال / ${isAnnual(a) ? "سنة" : "شهر"} لكل وحدة`}</td></tr>
    <tr><td>إيرادات الاشتراك الحالي سنويًّا</td><td style="text-align:left;font-weight:600">${sar(currentAnnual)} ريال</td></tr>
    <tr style="background:${gap > 0 ? "#FBE9E7" : "#E6F4EC"};font-weight:700">
      <td>${gap > 0 ? "الفرق المطلوب تغطيته" : "الفائض المرحّل"}</td>
      <td style="text-align:left">${sar(Math.abs(gap))} ريال</td>
    </tr>
  </tbody>
</table>` : ""}

${budget.notes ? `<div class="note">${String(budget.notes).replace(/</g, "&lt;")}</div>` : ""}

<div class="note">
  يُحدَّد مبلغ الاشتراك السنوي بقرار من الجمعية العامة وفق النظام الأساسي للجمعية،
  ويُودَع في الحساب البنكي للجمعية ويُصرف منه وفق هذه الموازنة المعتمدة.
</div>

<div class="sign">
  <div>أعدّها: ${who}<br><br>التوقيع: ________________</div>
  <div>اعتماد رئيس الجمعية<br><br>التوقيع: ________________</div>
</div>
${footer(issuer)}`;
  return SHELL(`الموازنة التقديرية ${budget.year} — ${a.name}`, body, markOf(issuer));
}

/** محضر الجمعية العمومية التأسيسية */
export function foundingMinutesHTML(
  a: AssociationDoc & { units?: number },
  d: {
    meeting_date?: string; place?: string; mode?: string;
    attendees?: number; total_units?: number;
    president?: string; manager?: string;
    fee?: number; due_day?: string; bank?: string;
    year?: number; annual_budget?: number;
    /** v63: فترة الرسم وأساسه، والحضور بالحصص، ورقم الاجتماع (1 أول · 2 ثانٍ) */
    fee_period?: string; fee_basis?: string; attendance?: HoaAttendance[]; round?: number;
    /** approved[n] = المدير أكّد «عُقد الاجتماع وأُقرّ البند n» */
    approved?: boolean[];
  },
  issuer: Issuer = {}
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  a = scrub(a);
  d = scrub(d);
  issuer = scrub(issuer);
  issuer = hoaIssuer(issuer, a);
  const who = issuer.billing_name as string;
  const date = d.meeting_date || today();
  const units = Number(d.total_units) || Number(a.units) || (a.owners || []).length || 0;
  const q = hoaQuorum({ attendance: d.attendance, attendees: d.attendees as any, total_units: units, round: d.round,
    first_pct: a.quorum_first_pct, second_pct: a.quorum_second_pct });
  const ap1 = (n: number) => !!(d.approved || [])[n];
  const att = q.basis === "units" ? q.present : (d.attendance || []).filter((x) => x.present).length || Number(d.attendees) || 0;
  const fee = Number(d.fee) || Number(a.fee) || 0;
  const ap = { fee_period: d.fee_period || a.fee_period };

  const body = `
${header("محضر اجتماع", "الجمعية العمومية التأسيسية", issuer)}
<h1>محضر الجمعية العمومية التأسيسية</h1>
<div class="sub">${a.name}${units ? ` · ${countAr(units, "وحدة")}` : ""}</div>
${regLine(a)}

<div class="grid">
  <div class="box">
    <h3>بيانات الاجتماع</h3>
    <div class="r"><span>التاريخ</span><span>${arDate(date)}</span></div>
    <div class="r"><span>طريقة الانعقاد</span><span>${d.mode || "حضوري"}</span></div>
    ${d.place ? `<div class="r"><span>المكان</span><span>${d.place}</span></div>` : ""}
    <div class="r"><span>الاجتماع</span><span>${q.round === 2 ? "الثاني (بعد عدم اكتمال نصاب الأول)" : "الأول"}</span></div>
    <div class="r"><span>عدد الحاضرين</span><span>${q.basis === "none" ? "—" : att} من ${(d.attendance || []).length || units || "—"}</span></div>
    <div class="r"><span>${q.basis === "shares" ? "الحصص الحاضرة" : "نسبة الحضور"}</span><span>${q.pct === null || q.basis === "none" ? "—" : q.pct.toLocaleString("en-US", { maximumFractionDigits: 2 }) + "٪"}</span></div>
  </div>
  <div class="box">
    <h3>الأساس النظامي</h3>
    <div class="r"><span>النظام</span><span>ملكية الوحدات العقارية وفرزها وإدارتها</span></div>
    <div class="r"><span>المرسوم الملكي</span><span>م/85 وتاريخ 02/07/1441هـ</span></div>
    <div class="r"><span>الجهة المشرفة</span><span>الهيئة العامة للعقار</span></div>
  </div>
</div>
${quorumBlock(q)}

<div class="note">
  عُقد هذا الاجتماع لتأسيس جمعية ملاك العقار المشترك المذكور أعلاه، وفقًا لنظام ملكية الوحدات العقارية
  وفرزها وإدارتها ولائحته التنفيذية، وبما أن عدد ملّاك الوحدات المفرزة ثلاثة أو أكثر.
</div>

<h1 style="font-size:1rem">جدول الأعمال والقرارات</h1>
<table>
  <thead><tr><th>#</th><th>البند</th><th>القرار</th></tr></thead>
  <tbody>
    <tr><td>1</td><td>تأسيس جمعية الملاك واعتماد نظامها الأساسي</td>
        <td>${decided(q, "الموافقة على التأسيس واعتماد النظام الأساسي (الاسترشادي الصادر من الهيئة).", ap1(1))}</td></tr>
    <tr><td>2</td><td>انتخاب رئيس الجمعية</td>
        <td>${decided(q, d.president ? `انتخاب المكرَّم <b>${escH(d.president)}</b> رئيسًا للجمعية.` : "________________________________", ap1(2))}</td></tr>
    <tr><td>3</td><td>تعيين مدير العقار</td>
        <td>${decided(q, d.manager ? `تعيين <b>${escH(d.manager)}</b> مديرًا للعقار.` : "________________________________", ap1(3))}</td></tr>
    <tr><td>4</td><td>اعتماد الموازنة التقديرية${d.year ? ` لعام ${d.year}` : ""}</td>
        <td>${decided(q, d.annual_budget ? `اعتماد موازنة بإجمالي <b>${sar(d.annual_budget)}</b> ريال سنويًّا.` : "________________________________", ap1(4))}</td></tr>
    <tr><td>5</td><td>تحديد اشتراك الصيانة وموعد سداده</td>
        <td>${decided(q, feeClause(fee, ap as any, d.fee_basis, d.due_day) || "________________________________", ap1(5))}</td></tr>
    <tr><td>6</td><td>فتح الحساب البنكي للجمعية</td>
        <td>${decided(q, d.bank ? `تفويض إدارة الجمعية بفتح حساب لدى <b>${escH(d.bank)}</b> باسم الجمعية.` : "تفويض إدارة الجمعية بفتح حساب بنكي باسم الجمعية.", ap1(6))}</td></tr>
    <tr><td>7</td><td>تسجيل الجمعية لدى الهيئة العامة للعقار</td>
        <td>${decided(q, "تفويض رئيس الجمعية بإتمام التسجيل عبر منصة «ملاك» واستكمال المتطلبات النظامية.", ap1(7))}</td></tr>
  </tbody>
</table>

<div class="note">
  تُودَع الاشتراكات في الحساب البنكي للجمعية، ولا يجوز الصرف منها إلا وفق الموازنة المعتمدة.
  ولا يملك مدير العقار صلاحية تعديل النظام الأساسي أو فرض رسوم جديدة.
</div>

<h1 style="font-size:1rem">${d.attendance && d.attendance.length ? "الحضور والتوقيعات" : "توقيعات الحاضرين"}</h1>
${attendanceTable(a, d.attendance, escH)}

<div class="sign">
  <div>رئيس الجمعية: ${d.president || "________________"}<br><br>التوقيع: ________________</div>
  <div>مدير العقار: ${d.manager || "________________"}<br><br>التوقيع: ________________</div>
</div>
<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c">
  <b>تنويه:</b> هذا نموذج محضر استرشادي أعدّته إدارة الجمعية للاستخدام الإداري.
  وثيق لا يقدّم خدمات قانونية ولا يمثّل الجمعية أمام أي جهة — راجع النموذج مع مختص مرخّص
  وطابقه مع النظام الأساسي المعتمد قبل تقديمه رسميًّا.
</div>
${footer(issuer)}`;
  return SHELL(`محضر تأسيسي — ${a.name}`, body, markOf(issuer));
}

// ============================================================
// مخالصة إخلاء وحدة — تسوية مبلغ الضمان وقراءات العدادات
// ============================================================

export function moveOutSettlementHTML(
  t: Tenant & {
    status?: string | null; move_out_date?: string | null; notice_date?: string | null;
    deposit_amount?: number | null; deposit_deductions?: number | null; deposit_notes?: string | null;
    meter_elec_in?: string | null; meter_elec_out?: string | null;
    meter_water_in?: string | null; meter_water_out?: string | null;
    elec_account?: string | null; water_account?: string | null;
    turnover_checklist?: { label: string; done?: boolean; note?: string | null }[] | null;
  },
  p: Property, issuer: Issuer = {}
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  t = scrub(t);
  p = scrub(p);
  issuer = scrub(issuer);
  const st = contractState(t as any, winOf(p, issuer));
  const ul = unitWordFor((t as any).unit_type, p.property_type);
  const who = issuer.billing_name || issuer.org_name || p.manager || "إدارة الأملاك";
  /* كل ما على المستأجر — متأخر المدة شاملًا الضريبة المضافة + الدين المرحَّل
     (مراجعة 29 سبتمبر 2026). كان متأخر المدة وحده قبل الضريبة. */
  const rentOwed = dueIncl(st, vatOf(p, t));
  const carriedOwed = Math.max(0, Number((t as any).carried_debt) || 0);
  const s = settleDeposit(t as any, Math.round((rentOwed + carriedOwed) * 100) / 100);
  const list = Array.isArray(t.turnover_checklist) ? t.turnover_checklist : [];
  const doneCount = list.filter((x) => x?.done).length;
  const vac = vacancyDays(t.move_out_date);
  /* (30 سبتمبر 2026) قراءة التسليم «0» قيمة حقيقية (عدّاد جديد) لا غياب قراءة —
     كان الفرق يظهر «—» كلما كانت قراءة التسليم صفرًا. */
  const hasNum = (x: any) => x !== null && x !== undefined && String(x).trim() !== "" && Number.isFinite(Number(x));
  const meterCell = (x: any) => (hasNum(x) ? String(x) : "—");
  const meterDiff = (inV: any, outV: any) => (hasNum(inV) && hasNum(outV) ? sar(Number(outV) - Number(inV)) : "—");
  const body = `
${header("مخالصة إخلاء", t.name, issuer)}
<h1>مخالصة إخلاء ${unitTitle(ul, t.unit)}</h1>
<div class="sub">${p.name}${p.address ? ` — ${p.address}` : ""}${p.city ? `، ${p.city}` : ""} · ${typeLabel(p.property_type)}</div>

<div class="grid">
  <div class="box">
    <h3>بيانات الطرفين</h3>
    <div class="r"><span>المؤجّر / الوكيل</span><span>${who}</span></div>
    <div class="r"><span>المستأجر</span><span>${t.name}</span></div>
    ${t.national_id ? `<div class="r"><span>الهوية / السجل</span><span>${t.national_id}</span></div>` : ""}
    ${t.phone ? `<div class="r"><span>الجوال</span><span>${t.phone}</span></div>` : ""}
  </div>
  <div class="box">
    <h3>بيانات الإخلاء</h3>
    ${t.contract_no ? `<div class="r"><span>رقم العقد</span><span dir="ltr"><b>${t.contract_no}</b></span></div>` : ""}
    <div class="r"><span>الوحدة</span><span>${unitDesc(t, p)}</span></div>
    ${p.usage ? `<div class="r"><span>استخدام العقار</span><span>${USAGE_AR[String(p.usage)] || p.usage}</span></div>` : ""}
    ${t.first_due ? `<div class="r"><span>أول استحقاق</span><span>${arDateH(t.first_due)}</span></div>` : ""}
    <div class="r"><span>بداية العقد</span><span>${arDateH(t.contract_start)}</span></div>
    <div class="r"><span>نهاية العقد</span><span>${arDateH(st.endDate)}</span></div>
    ${t.notice_date ? `<div class="r"><span>تاريخ الإشعار</span><span>${arDate(t.notice_date)}</span></div>` : ""}
    <div class="r"><span>تاريخ الإخلاء الفعلي</span><span>${arDate(t.move_out_date)}</span></div>
    ${vac !== null ? `<div class="r"><span>مدة الشغور حتى تاريخه</span><span>${vac > 0 ? daysAr(vac) : vac === 0 ? "أُخليت اليوم" : "—"}</span></div>` : ""}
  </div>
</div>

<h1 style="font-size:1rem">أولًا: قراءات العدادات</h1>
${(t.elec_account || t.water_account) ? `<div class="sub" style="margin-bottom:6px">حساب الكهرباء: <b dir="ltr">${t.elec_account || "—"}</b> · حساب الماء: <b dir="ltr">${t.water_account || "—"}</b> — على المستأجر سداد ما استُهلك حتى قراءة الإخلاء وعلى الطرفين إتمام نقل الخدمة.</div>` : ""}
<table>
  <thead><tr><th>العدّاد</th><th>عند التسليم</th><th>عند الإخلاء</th><th>الفرق</th></tr></thead>
  <tbody>
    <tr>
      <td>الكهرباء</td><td>${meterCell(t.meter_elec_in)}</td><td>${meterCell(t.meter_elec_out)}</td>
      <td>${meterDiff(t.meter_elec_in, t.meter_elec_out)}</td>
    </tr>
    <tr>
      <td>المياه</td><td>${meterCell(t.meter_water_in)}</td><td>${meterCell(t.meter_water_out)}</td>
      <td>${meterDiff(t.meter_water_in, t.meter_water_out)}</td>
    </tr>
  </tbody>
</table>
<div class="note">يتحمّل المستأجر استهلاك الخدمات حتى تاريخ الإخلاء، ويلتزم بنقل أو فصل الاشتراكات باسمه.</div>

<h1 style="font-size:1rem">ثانيًا: تسوية مبلغ الضمان</h1>
<table>
  <tbody>
    <tr><td>مبلغ الضمان المستلم</td><td style="text-align:left;font-weight:600">${sar(s.deposit)} ريال</td></tr>
    <tr><td>يُخصم: إيجار متأخر حتى تاريخ الإخلاء${vatOf(p, t).enabled ? " (شامل الضريبة)" : ""}</td><td style="text-align:left;font-weight:600">${sar(rentOwed)} ريال</td></tr>
    ${carriedOwed > 0 ? `<tr><td>يُخصم: متأخرات من مدة سابقة</td><td style="text-align:left;font-weight:600">${sar(carriedOwed)} ريال</td></tr>` : ""}
    <tr><td>يُخصم: تلفيات وأعمال إصلاح</td><td style="text-align:left;font-weight:600">${sar(s.deductions)} ريال</td></tr>
    ${s.refund > 0
      ? `<tr style="background:#E6F4EC;font-weight:700"><td>المستحق ردّه للمستأجر</td><td style="text-align:left">${sar(s.refund)} ريال</td></tr>`
      : `<tr style="background:#FBE9E7;font-weight:700"><td>المستحق على المستأجر بعد استنفاد مبلغ الضمان</td><td style="text-align:left">${sar(s.dueFromTenant)} ريال</td></tr>`}
  </tbody>
</table>
${t.deposit_notes ? `<div class="note">تفصيل الخصومات: ${String(t.deposit_notes).replace(/</g, "&lt;")}</div>` : ""}

${list.length ? `
<h1 style="font-size:1rem">ثالثًا: قائمة تحقّق التسليم (${doneCount} من ${list.length})</h1>
<table>
  <thead><tr><th>#</th><th>البند</th><th>الحالة</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${list.map((x, i) => `<tr>
      <td>${i + 1}</td>
      <td>${String(x.label || "").replace(/</g, "&lt;")}</td>
      <td>${x.done ? '<span class="pill p">تم</span>' : '<span class="pill u">لم يتم</span>'}</td>
      <td>${x.note ? String(x.note).replace(/</g, "&lt;") : "—"}</td>
    </tr>`).join("")}
  </tbody>
</table>` : ""}

<div class="note">
  بتوقيع الطرفين على هذه المخالصة، تُعدّ العلاقة الإيجارية منتهية عن ${unitTitle(ul, t.unit)}،
  ${/* (30 سبتمبر 2026) «يُقرّ كل طرف باستلام مستحقاته» كانت تُطبع حتى والمستأجر
       مدين بعد استنفاد مبلغ الضمان — فيوقّع المؤجّر على إبراءٍ لم يقصده. */
    s.dueFromTenant > 0
    ? `ويُقرّ المستأجر بأن في ذمّته للمؤجّر مبلغ <b>${sar(s.dueFromTenant)}</b> ريال بعد استنفاد مبلغ الضمان، يلتزم بسداده، ولا تُعدّ هذه المخالصة إبراءً منه`
    : s.refund > 0
      ? `ويلتزم المؤجّر بردّ مبلغ <b>${sar(s.refund)}</b> ريال للمستأجر، ويُقرّ كل طرف بأنه لا مطالبة له على الآخر فيما سُوّي أعلاه بعد ذلك`
      : "ويُقرّ كل طرف بأنه لا مطالبة له على الآخر فيما سُوّي أعلاه"}،
  مع بقاء أي التزام لم يُذكر صراحةً خاضعًا لأحكام العقد والأنظمة المعمول بها.
</div>

<div class="sign">
  <div>المؤجّر / الوكيل: ${who}<br><br>التوقيع: ________________</div>
  <div>المستأجر: ${t.name}<br><br>التوقيع: ________________</div>
</div>
<div class="note" style="border-inline-start-color:#B8791F;background:#FBF1DF;color:#8a5a11">
  مستند إداري صادر عن إدارة الأملاك لتوثيق التسليم بين الطرفين. وثيق لا يقدّم خدمات قانونية ولا يستلم أي مبالغ —
  راجعه مع مختص مرخّص قبل الاعتماد الرسمي.
</div>
${footer(issuer)}`;
  return SHELL(`مخالصة إخلاء — ${t.name}`, body, markOf(issuer));
}

// ============================================================
// محضر الاجتماع السنوي للجمعية العمومية
// النظام يوجب انعقاد الجمعية العامة مرة على الأقل سنويًّا خلال ثلاثة أشهر من نهاية السنة
// المالية؛ وما زاد على ذلك (عدد الاجتماعات، المدد) من النظام الأساسي النموذجي وقابل للتعديل. والمادة (التاسعة)
// تجعل اعتماد الميزانية وتقرير المدير وإبراء ذمّته من اختصاصات الجمعية العامة.
// ملاحظة: إصدار شهادة الجمعية إجراء إلكتروني مباشر في منصة «ملاك» ولا يتطلّب رفع مستندات.
// ============================================================

export function renewalMinutesHTML(
  a: AssociationDoc & { units?: number },
  d: {
    meeting_date?: string; place?: string; mode?: string;
    attendees?: number; total_units?: number;
    president?: string; manager?: string;
    fee?: number; year?: number; annual_budget?: number;
    collected?: number; spent?: number; fund_balance?: number;
    notes?: string;
    /** v63: فترة الرسم وأساسه، والحضور بالحصص، ورقم الاجتماع */
    fee_period?: string; fee_basis?: string; attendance?: HoaAttendance[]; round?: number;
    approved?: boolean[];
  },
  issuer: Issuer = {}
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  a = scrub(a);
  d = scrub(d);
  issuer = hoaIssuer(scrub(issuer), a);
  const esc = (s: any) => String(s ?? "").replace(/</g, "&lt;");
  const date = d.meeting_date || today();
  const units = Number(d.total_units) || Number(a.units) || (a.owners || []).length || 0;
  const q = hoaQuorum({ attendance: d.attendance, attendees: d.attendees as any, total_units: units, round: d.round,
    first_pct: a.quorum_first_pct, second_pct: a.quorum_second_pct });
  const ap1 = (n: number) => !!(d.approved || [])[n];
  const att = q.basis === "units" ? q.present : (d.attendance || []).filter((x) => x.present).length || Number(d.attendees) || 0;
  const fee = Number(d.fee) || Number(a.fee) || 0;
  const ap = { fee_period: d.fee_period || a.fee_period };
  /* السنة بتوقيت الرياض لا الجهاز */
  const nextYear = Number(d.year) || Number(today().slice(0, 4)) + 1;
  const collected = Number(d.collected) || 0;
  const spent = Number(d.spent) || 0;
  const fund = d.fund_balance !== undefined ? Number(d.fund_balance) || 0 : Number(a.fund_balance) || 0;

  const body = `
${header("محضر اجتماع", "الجمعية العمومية السنوية", issuer)}
<h1>محضر اجتماع الجمعية العمومية السنوي</h1>
<div class="sub">${a.name}${units ? ` · ${countAr(units, "وحدة")}` : ""} · الاجتماع السنوي واعتماد موازنة عام ${nextYear}</div>
${regLine(a)}

<div class="grid">
  <div class="box">
    <h3>بيانات الاجتماع</h3>
    <div class="r"><span>التاريخ</span><span>${arDate(date)}</span></div>
    <div class="r"><span>طريقة الانعقاد</span><span>${d.mode || "حضوري"}</span></div>
    ${d.place ? `<div class="r"><span>المكان</span><span>${esc(d.place)}</span></div>` : ""}
    <div class="r"><span>الاجتماع</span><span>${q.round === 2 ? "الثاني (بعد عدم اكتمال نصاب الأول)" : "الأول"}</span></div>
    <div class="r"><span>عدد الحاضرين</span><span>${q.basis === "none" ? "—" : att} من ${(d.attendance || []).length || units || "—"}</span></div>
    <div class="r"><span>${q.basis === "shares" ? "الحصص الحاضرة" : "نسبة الحضور"}</span><span>${q.pct === null || q.basis === "none" ? "—" : q.pct.toLocaleString("en-US", { maximumFractionDigits: 2 }) + "٪"}</span></div>
  </div>
  <div class="box">
    <h3>الأساس النظامي</h3>
    <div class="r"><span>النظام</span><span>ملكية الوحدات العقارية وفرزها وإدارتها</span></div>
    <div class="r"><span>المرسوم الملكي</span><span>م/85 وتاريخ 02/07/1441هـ</span></div>
    <div class="r"><span>الجهة المشرفة</span><span>الهيئة العامة للعقار — منصة ملاك</span></div>
    <div class="r"><span>سند الانعقاد</span><span>النظام الأساسي — المادتان (9) و(14/2)</span></div>
  </div>
</div>
${quorumBlock(q)}

<div class="note">
  عُقد هذا الاجتماع السنوي لاستعراض أعمال الجمعية عن العام المنقضي، واعتماد الموازنة التقديرية
  لعام ${nextYear}، وتقرير مبلغ اشتراك الصيانة تمهيدًا لإدخاله في قرار رسوم الاشتراك بمنصة «ملاك»
  وطرحه للتصويت.
</div>

<h1 style="font-size:1rem">أولًا: الموقف المالي للعام المنقضي</h1>
<table>
  <tbody>
    <tr><td>إجمالي الاشتراكات المحصَّلة</td><td style="text-align:left;font-weight:600">${collected ? sar(collected) + " ريال" : "________________"}</td></tr>
    <tr><td>إجمالي المصروفات (تشغيل وصيانة)</td><td style="text-align:left;font-weight:600">${spent ? sar(spent) + " ريال" : "________________"}</td></tr>
    <tr style="background:#F3EEE2;font-weight:700"><td>رصيد صندوق الجمعية</td><td style="text-align:left">${moneySigned(fund)} ريال</td></tr>
  </tbody>
</table>

<h1 style="font-size:1rem">ثانيًا: جدول الأعمال والقرارات</h1>
<table>
  <thead><tr><th>#</th><th>البند</th><th>القرار</th></tr></thead>
  <tbody>
    <tr><td>1</td><td>تقرير أعمال الجمعية عن العام المنقضي</td>
        <td>${decided(q, "استُعرض التقرير وصودق عليه.", ap1(1))}</td></tr>
    <tr><td>2</td><td>المصادقة على الحساب الختامي والموقف المالي</td>
        <td>${decided(q, "صودق على الموقف المالي الموضّح أعلاه.", ap1(2))}</td></tr>
    <tr><td>3</td><td>اعتماد الموازنة التقديرية لعام ${nextYear}</td>
        <td>${decided(q, d.annual_budget ? `اعتماد موازنة بإجمالي <b>${sar(d.annual_budget)}</b> ريال سنويًّا (الموازنة التقديرية المعروضة).` : "اعتماد الموازنة التقديرية المعروضة.", ap1(3))}</td></tr>
    <tr><td>4</td><td>اشتراك الصيانة لعام ${nextYear}</td>
        <td>${decided(q, (d.fee_basis || a.fee_basis) === "share"
          ? `توزيع رسوم الاشتراك على الوحدات حسب حصة كل وحدة من الموازنة المعتمدة، وتُستحق ${perWord(ap)}.`
          : fee ? `إقرار الاشتراك بمبلغ <b>${sar(fee)}</b> ريال لكل وحدة ${perWord(ap)}${isAnnual(ap) ? "" : ` (${sar(Math.round(fee * 12 * 100) / 100)} ريال في السنة)`}.` : "________________________________", ap1(4))}</td></tr>
    <tr><td>5</td><td>مدير العقار</td>
        <td>${decided(q, d.manager ? `تجديد تعيين <b>${esc(d.manager)}</b> مديرًا للعقار.` : "________________________________", ap1(5))}</td></tr>
    <tr><td>6</td><td>إدخال قرار رسوم الاشتراك في المنصة</td>
        <td>${decided(q, `تفويض ${d.president ? `رئيس الجمعية <b>${esc(d.president)}</b>` : "رئيس الجمعية"} ومدير العقار بإنشاء قرار
            «إعادة تحديد رسوم الاشتراك» في منصة «ملاك» ببنود موازنة عام ${nextYear} وطرحه لتصويت الأعضاء،
            ثم إصدار الفواتير وفق موعد الاستحقاق المعتمد.`, ap1(6))}</td></tr>
    ${d.notes ? `<tr><td>7</td><td>بنود إضافية</td><td>${decided(q, esc(d.notes), ap1(7))}</td></tr>` : ""}
  </tbody>
</table>

<div class="note">
  تُودَع الاشتراكات في الحساب البنكي للجمعية، ولا يُصرف منها إلا وفق الموازنة المعتمدة.
  وعُرضت في الاجتماع: الموازنة التقديرية لعام ${nextYear}.
</div>

<h1 style="font-size:1rem">${d.attendance && d.attendance.length ? "الحضور والتوقيعات" : "توقيعات الحاضرين"}</h1>
${attendanceTable(a, d.attendance, escH)}

<div class="sign">
  <div>رئيس الجمعية: ${d.president ? esc(d.president) : "________________"}<br><br>التوقيع: ________________</div>
  <div>مدير العقار: ${d.manager ? esc(d.manager) : "________________"}<br><br>التوقيع: ________________</div>
</div>
<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c">
  <b>تنويه:</b> هذا نموذج محضر استرشادي أعدّته إدارة الجمعية للاستخدام الإداري.
  وثيق لا يقدّم خدمات قانونية ولا يمثّل الجمعية أمام أي جهة — طابق النموذج مع النظام الأساسي
  المعتمد ومتطلبات منصة «ملاك» قبل رفعه رسميًّا.
</div>
${footer(issuer)}`;
  return SHELL(`محضر الاجتماع السنوي — ${a.name}`, body, markOf(issuer));
}

// ============================================================
// فاتورة اشتراك وثيق — من وثيق إلى المشترك (تُصدر من لوحة الإدارة فقط)
// ============================================================

export type SubInvoice = {
  invoice_no: string;
  /** اسم المشترك ومنشأته */
  to_name: string;
  to_org?: string | null;
  to_phone?: string | null;
  /** الباقة كما تُعرض للمشترك، مثل: باقة المالك · الاحترافية */
  plan_label: string;
  months: number;
  amount: number;
  /** بداية ونهاية الفترة المشمولة (YYYY-MM-DD) */
  from_date: string;
  to_date: string;
  method?: string | null;
  paid_at?: string | null;
  /** الرقم الضريبي لوثيق — إن وُجد تُحتسب الضريبة، وإن غاب تُطبع فاتورة بلا ضريبة */
  vat_number?: string | null;
  vat_rate?: number | null;
  /** تاريخ الإصدار المحفوظ (YYYY-MM-DD) — عند إعادة الطباعة لا يصير تاريخ اليوم */
  issue_date?: string | null;
  /** توقيع المُصدِر صورةً (data:image/png|jpeg;base64,…) — يُطبع بدل خط التوقيع الفارغ */
  signature?: string | null;
};

/** صورة توقيع مقبولة فقط: data URL لـ PNG/JPEG بلا أي محتوى آخر */
export const isSignatureDataUrl = (v?: string | null): v is string =>
  !!v && v.length <= 400000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v);

/**
 * فاتورة/إيصال اشتراك تُسلَّم للمشترك.
 * لا علامة مائية ولا سطر «أُنشئ عبر وثيق» — المُصدِر هنا وثيق نفسه.
 */
export function subscriptionInvoiceHTML(inv: SubInvoice) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  inv = scrub(inv);
  const rate = Number(inv.vat_rate ?? 15);
  /* (تدقيق 9 ديسمبر #14) رقم ضريبي سعودي صالح فقط: 15 رقمًا يبدأ وينتهي بـ3 */
  const hasVat = /^3\d{13}3$/.test(String(inv.vat_number || "").replace(/\s+/g, ""));
  const total = Number(inv.amount) || 0;
  const base = hasVat ? Math.round((total / (1 + rate / 100)) * 100) / 100 : total;
  const vat = Math.round((total - base) * 100) / 100;
  const paid = inv.paid_at || today();
  /* (30 سبتمبر 2026) تاريخ الإصدار المحفوظ أو تاريخ السداد — كان «اليوم» دائمًا،
     فإعادة طباعة فاتورة يناير في مارس تحمل تاريخ مارس. */
  const issued = String(inv.issue_date || inv.paid_at || today()).slice(0, 10);
  const body = `
${header(hasVat ? "فاتورة ضريبية مبسطة" : "فاتورة اشتراك", inv.invoice_no, null, issued)}
<h1>${hasVat ? "فاتورة ضريبية مبسطة — اشتراك وثيق" : "فاتورة اشتراك وثيق"}</h1>
<div class="sub">الفترة: ${arDate(inv.from_date)} حتى ${arDate(inv.to_date)} · ${monthsAr(inv.months)}</div>

<div class="grid">
  <div class="box">
    <h3>المُصدِر</h3>
    <div class="r"><span>الاسم</span><span>وثيق — منصة إدارة الأملاك</span></div>
    <div class="r"><span>وثيقة العمل الحر</span><span>FL-763162251</span></div>
    ${inv.vat_number ? `<div class="r"><span>الرقم الضريبي</span><span>${inv.vat_number}</span></div>` : ""}
    <div class="r"><span>للتواصل</span><span>watheqdocs@gmail.com</span></div>
  </div>
  <div class="box">
    <h3>إلى</h3>
    <div class="r"><span>الاسم</span><span>${inv.to_name || "—"}</span></div>
    ${inv.to_org ? `<div class="r"><span>المنشأة</span><span>${inv.to_org}</span></div>` : ""}
    ${inv.to_phone ? `<div class="r"><span>الجوال</span><span>${inv.to_phone}</span></div>` : ""}
    <div class="r"><span>الباقة</span><span>${inv.plan_label}</span></div>
  </div>
</div>

<table>
  <thead><tr><th>البيان</th><th>الفترة</th><th>المدة</th><th>المبلغ${hasVat ? " قبل الضريبة" : ""} (ريال)</th></tr></thead>
  <tbody>
    <tr>
      <td>اشتراك منصة وثيق — ${inv.plan_label}</td>
      <td>${arDate(inv.from_date)} ← ${arDate(inv.to_date)}</td>
      <td>${monthsAr(inv.months)}</td>
      <td>${sar(base)}</td>
    </tr>
  </tbody>
</table>

${hasVat ? `<table style="max-width:340px;margin-inline-start:auto">
  <tbody>
    <tr><td>الإجمالي قبل الضريبة</td><td style="text-align:left;font-weight:600">${sar(base)}</td></tr>
    <tr><td>ضريبة القيمة المضافة (${rate}%)</td><td style="text-align:left;font-weight:600">${sar(vat)}</td></tr>
    <tr><td style="font-weight:700">الإجمالي شامل الضريبة</td><td style="text-align:left;font-weight:700">${sar(total)}</td></tr>
  </tbody>
</table>` : ""}

<div class="due"><span class="l">الإجمالي المدفوع${hasVat ? " (شامل الضريبة)" : ""}</span><span class="v">${sar(total)} ريال</span></div>

${hasVat ? zatcaQrBlock("وثيق", String(inv.vat_number), total, vat, inv.paid_at || issued) : ""}

<div class="note">
  ${methodAr(inv.method) !== "—" ? `وسيلة السداد: <b>${methodAr(inv.method)}</b> · ` : ""}تاريخ السداد: <b>${arDate(paid)}</b>.
  يسري الاشتراك حتى <b>${arDate(inv.to_date)}</b>، وتبقى بيانات الحساب ومستنداته متاحة للمشترك طوال الفترة.
</div>

${hasVat ? `<div class="note" style="border-inline-start-color:#D0453F;background:#FBE9E7;color:#a5322c">
  ${/* (30 سبتمبر 2026) الاسم الرسمي «هيئة الزكاة والضريبة والجمارك» منذ 2021؛ وكان
       التنويه ينفي وجود رمز QR مطبوع في الصفحة نفسها. */ ""}
  <b>تنويه:</b> فاتورة ضريبية مبسطة برمز الاستجابة السريعة أعلاه، تصدر من وثيق؛
  ولا تشمل الربط والتكامل مع منصة «فاتورة» لدى هيئة الزكاة والضريبة والجمارك.
</div>` : `<div class="note">
  <b>لا تشمل هذه الفاتورة ضريبة القيمة المضافة</b> — المُصدِر غير مسجَّل في ضريبة القيمة المضافة،
  وهي مستند إداري لإثبات السداد وليست فاتورة إلكترونية معتمدة من هيئة الزكاة والضريبة والجمارك.
</div>`}

<div class="sign">
  <div>المُصدِر: وثيق<br>${isSignatureDataUrl(inv.signature)
    ? `<div style="margin-top:6px">التوقيع:</div><img src="${inv.signature}" alt="التوقيع" style="display:block;max-height:70px;max-width:220px;margin-top:4px">`
    : `<br>التوقيع: ________________`}</div>
  <div>تاريخ الإصدار: ${arDate(issued)}<br><br>رقم الفاتورة: ${inv.invoice_no}</div>
</div>
${footer()}`;
  return SHELL(`فاتورة ${inv.invoice_no} — ${inv.to_name}`, body, "none");
}

// ============================================================
// تقرير المالك الدوري — أهم مستند يقدّمه مكتب إدارة الأملاك لمالكه:
// إشغال + محصَّل الفترة فعليًّا (من سجل الدفعات) + المتأخرات الحالية.
// يختلف عن «كشف حساب العقار»: ذاك لقطة لحظية، وهذا حصاد فترة.
// ============================================================

export type OwnerReportPayment = PaymentRow & { tenant_name?: string | null; unit?: string | null };
/** (تدقيق الجزء 2 #1) صفّ دفعة → صفّ تقرير المالك — مصدر واحد للنافذة والرابط، حتى لا تسقط
 *  حقول مثل received_by من نسخة دون أخرى (أسقطتها النافذة فاختلف رقم المكتب عن رقم المالك) */
export function toOwnerReportPayment(x: any, byId: Record<string, any>): OwnerReportPayment {
  const t = x?.tenant_id ? byId[x.tenant_id] : null;
  return { ...x, received_by: x?.received_by || "office", tenant_name: t?.name || x?.payer_name || null, unit: t?.unit || x?.unit_label || null };
}

/**
 * (v99) الأرقام المالية لتقرير المالك — مصدر واحد يستعمله التقرير وفاتورة الأتعاب:
 * المحصَّل، ضريبة الإيجار المستبعدة، صافي الإيراد (أساس النسبة)، والأتعاب وضريبتها.
 */
export function ownerReportFinance(
  p: Property & { tenants?: any[] }, period: { from: string; to: string },
  payments: { amount: number; [k: string]: any }[], issuer: Issuer,
  extra: { expenses?: ExpenseRow[]; fee_pct?: number | null; pastVat?: PastVat } = {},
) {
  const collected = payments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  /* مصروفات المكتب الداخلية (billable:false) لا تُعرض للمالك */
  const exp = (extra.expenses || []).filter(isBillable);
  /* الضريبة داخل المقبوض تُستبعد: أمانة للهيئة لا إيراد للمالك — لكل دفعة بحسب وحدتها */
  const vt = vatOfPayments(p, payments as any[], extra.pastVat);
  const vatCollected = vt.inside + vt.onTop;
  // أتعاب إدارة الأملاك خدمة خاضعة للضريبة إن كان المكتب مسجَّلًا ضريبيًّا (رقم صحيح)
  const feeVatRate = feeVatRateOf(issuer, p);
  /* (v86) الأتعاب من إعداد العقار (نسبة أو ثابت × مرات الاستحقاق)؛ extra.fee_pct احتياط للقديم؛ (v99) شاملة الضريبة؟ */
  const feeSpec: FeeSpec = (p as any).mgmt_fee_mode === "fixed"
    ? feeSpecOf(p as any, feeTimes(p as any, period.from, period.to))
    : { pct: extra.fee_pct ?? (p as any).mgmt_fee_pct ?? null, fixed: null, times: 1, inclusive: !!(p as any).fee_vat_inclusive };
  const fin = ownerNet(collected + vt.onTop, exp, feeSpec, vatCollected, feeVatRate, feeExemptOf(payments as any));
  /* (v126) أساس فاتورة الأتعاب = أساس النسبة نفسه (بعد استبعاد تعويض التلفيات إن قرّر المكتب) */
  return { collected, exp, vt, vatCollected, feeVatRate, feeSpec, fin, basis: fin.feeBasis ?? fin.collected };
}

export function ownerReportHTML(
  p: Property & { tenants: (Tenant & { status?: string | null; move_out_date?: string | null })[] },
  period: { label: string; from: string; to: string },
  payments: OwnerReportPayment[] = [],
  issuer: Issuer = {},
  // المصروفات وأتعاب الإدارة اختيارية — بدونها يبقى التقرير كما كان (توافق خلفي)
  extra: { expenses?: ExpenseRow[]; fee_pct?: number | null;
    /** أقساط الإيجار المسجَّلة لكل ساكن في مدته الحالية — كل الأوقات لا الفترة.
     *  منها تُحسب ملاحظة «دفعات سُدّدت قبل بدء التسجيل». بدونها لا ملاحظة. */
    termRentPaid?: Record<string, number>;
    /** إعدادات الضريبة للمستأجرين السابقين (pastVatOf) — لضريبة دفعاتهم */
    pastVat?: PastVat } = {},
  /** شامل: مواصفات كل وحدة وعقدها وتفصيل كل دفعة ومصروف · مختصر: الأرقام والجدول */
  mode: "full" | "brief" = "full",
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  p = scrub(p);
  period = scrub(period);
  payments = scrub(payments);
  issuer = scrub(issuer);
  extra = scrub(extra);
  const ul = unitLabel(p.property_type);
  const who = issuer.billing_name || issuer.org_name || p.manager || "إدارة الأملاك";
  const g = winOf(p, issuer);

  const rows = (p.tenants || []).map((t) => ({ t, st: contractState(t, g), vacant: isVacant(t) }));
  const total = rows.length;
  const vacant = rows.filter((r) => r.vacant).length;
  const occupied = total - vacant;
  const occupancy = total ? Math.round((occupied / total) * 100) : 0;
  const late = rows.filter((r) => !r.vacant && r.st.status === "late").length;
  const totalDue = rows.reduce((s, r) => s + (r.vacant ? 0 : dueIncl(r.st, vatOf(p, r.t))), 0);
  /* التقرير يعرض الإجمالي (حق المالك أن يراه كاملًا)، لكن اللوحة تعرض
     «المتأخر» بلا وحدات التنفيذ. بلا هذا التفصيل يرى المكتب رقمين
     مختلفين ولا يعرف أيهما الصحيح — فنُظهر الشقّين ومجموعهما. */
  const arr = arrearsOf(rows.map((r) => ({ ...r, p })) as any[]);
  /* (v99) الأرقام المالية من دالة واحدة تشاركها فاتورة الأتعاب — فلا تخالف الفاتورةُ التقريرَ */
  const RF = ownerReportFinance(p, period, payments, issuer, extra);
  const collected = RF.collected;
  /* المالك يرى ما استُلم فعلًا: العكس يُسقَط مع دفعته، والملاحظات الداخلية تُحذف */
  const shownPays = ownerVisiblePayments(payments as any[]);
  /* (30 سبتمبر 2026) مصروفات المكتب الداخلية (billable:false) لا تُعرض للمالك:
     كانت تظهر في جداول التقرير فيجمعها المالك (1,300) بينما «الحساب الختامي»
     يخصم القابل للخصم وحده (800) — ثلاثة مجاميع لمصروفات فترة واحدة. */
  const exp = RF.exp, vt = RF.vt, vatCollected = RF.vatCollected, feeVatRate = RF.feeVatRate;
  /* المالك يجمع عمود «المتأخر» فيخرج رقمًا يخالف بطاقة «المتأخرات القائمة»:
     البطاقة تستبعد الشاغرة والجدول يعرضها. صف الإجمالي يفصلهما صراحةً. */
  const stRows = (p.tenants || []).map((t: any) => ({ t, cs: contractState(t, winOf(p, issuer)) }));
  const activeOwed = stRows.reduce((a, r) => a + (r.cs.vacant ? 0 : dueIncl(r.cs, vatOf(p, r.t))), 0);
  const legacyOwed = stRows.reduce((a, r) => a + (r.cs.vacant ? dueIncl({ amountDue: r.cs.legacyArrears }, vatOf(p, r.t)) : 0), 0);
  const activeLate = stRows.filter((r) => !r.cs.vacant && r.cs.amountDue > 0).length;
  const vacantOwing = stRows.filter((r) => r.cs.vacant && r.cs.legacyArrears > 0).length;
  /* «غير شاملة»: المقبوض فعلًا = المسجَّل + الضريبة التي دُفعت فوقه */
  const fin = RF.fin;
  /* «صافي المالك» صافي دخل العقار: يخصم كل مصروفاته — ومنها ما دفعه المالك
     بنفسه. فمن حوّل له «الصافي» خصم ذلك مرتين. (دراسة 685 احتمالًا: 53
     تقريرًا.) السطر الإضافي يقول المحوَّل صراحةً، ويظهر حين يلزم فقط. */
  const ownerPaid = Math.round(exp.filter((e: any) => isBillable(e) && e.paid_by === "owner")
    .reduce((a: number, e: any) => a + (Number(e.amount) || 0), 0) * 100) / 100;
  /* (v107) دفعات استلمها المالك مباشرة من المستأجر: محصَّلة (القسط مسدَّد، والأتعاب عليها)
     لكنها لم تدخل المكتب — فتُطرح مما يحوّله المكتب له. */
  const direct = directToOwnerOf(payments as any[]);
  const transfer = ownerTransferOf(fin.net, ownerPaid, direct);
  /* ومع الضريبة: بدونه يرى المالك «المحصَّل» شاملًا ضريبة الهيئة بلا سطر
     يطرحها — في عقار تجاري بلا أتعاب وشهر بلا مصروفات. */
  /* (تدقيق الجزء 2 #6) الأتعاب الثابتة تُظهر الحساب الختامي أيضًا — كان يختفي كليًّا بلا مصروفات */
  /* (1 يناير 2027) وكذلك حين استلم المالك دفعة مباشرة: كان سطر «المستحق تحويله» يختفي بلا أتعاب ولا مصروفات */
  const showFinance = exp.length > 0 || fin.feePct !== null || (fin.fee || 0) > 0 || (fin.vatCollected || 0) > 0 || direct > 0.005;
  /**
   * الرصيد الافتتاحي.
   *
   * من دخل وثيق ومعه دفعات سابقة يُدخلها عدّادًا («دفعات سُدّدت حتى اليوم»)
   * لا دفعات — فتضبط حالة الوحدة ولا تظهر في المحصَّل. والمالك يرى وحدة
   * سدّدت أربعة أشهر ومحصَّلًا يعادل شهرًا، فيظن أن الباقي ضاع.
   * دراسة عشرة مكاتب أظهرت مكتبًا واحدًا بـ1,217,500 ريال كهذه.
   * نقدّر ما سُدّد قبل التسجيل ونذكره صراحةً — لا نُدخله في الأرقام.
   */
  /**
   * ملاحظة «دفعات سُدّدت قبل بدء التسجيل».
   *
   * كانت تقارن ما سدّده الساكن في مدته بكل دفعات الوحدة **في فترة التقرير**:
   * فتقرير شهر واحد يقول للمالك إن مئات الآلاف «سُدّدت قبل التسجيل» (كل ما
   * دُفع في الأشهر الأخرى)، وتقرير كامل المدة يُنقصها بدفعات المستأجرين
   * السابقين وسداد الديون. دراسة 685 احتمالًا: خاطئة في 260 تقريرًا من 260.
   *
   * الصحيح: رصيد الساكن في مدته − أقساط الإيجار المسجَّلة له في المدة نفسها
   * (كل الأوقات). وبلا هذه البيانات لا ملاحظة — الصمت خير من رقم خاطئ.
   */
  let openingUnits = 0, openingAmount = 0;
  if (extra.termRentPaid) {
    for (const t of (p.tenants || []) as any[]) {
      const rent = Number(t.rent_amount) || 0;
      if (rent <= 0 || isVacant(t)) continue;
      const counted = paidValue(t);
      const gap = Math.round((counted - (extra.termRentPaid[t.id] || 0)) * 100) / 100;
      if (gap > 0.5) { openingUnits++; openingAmount += gap; }
    }
  }
  const expiring = rows.filter((r) => !r.vacant && r.st.daysToEnd !== null && r.st.daysToEnd >= 0 && r.st.daysToEnd <= 60).length;

  const body = `
${header("تقرير دوري للمالك", p.name, issuer)}
<h1>تقرير المالك — ${p.name}</h1>
<div class="sub">${typeLabel(p.property_type)}${p.address ? ` — ${p.address}` : ""}${p.city ? `، ${p.city}` : ""} · الفترة: <b>${period.label}</b> (${arDate(period.from)} إلى ${arDate(period.to)})</div>

<div class="tot">
  <div><div class="v">${total}</div><div class="l">إجمالي الوحدات</div></div>
  <div><div class="v">${occupancy}%</div><div class="l">الإشغال (${vacant} شاغرة)</div></div>
  <div><div class="v g">${sar(collected)}</div><div class="l">المُحصَّل خلال الفترة (ريال)</div></div>
  <div><div class="v${totalDue ? " r" : ""}">${sar(totalDue)}</div><div class="l">المتأخرات القائمة (ريال)</div></div>
</div>

${totalDue > 0 || expiring > 0 ? `<div class="note">${[
    late ? `متأخرات على ${countAr(late, "وحدة", true)} بإجمالي ${sar(totalDue)} ريال` : "",
    arr.litigation > 0 ? `منها <b>${sar(arr.litigation)}</b> ريال على ${countAr(arr.litigationCount, "وحدة", true)} تحت التنفيذ القضائي، و<b>${sar(arr.current)}</b> ريال قيد المطالبة` : "",
    expiring ? `${expiring === 1 ? "عقد واحد ينتهي" : expiring === 2 ? "عقدان ينتهيان" : `${countAr(expiring, "عقد")} تنتهي`} خلال 60 يومًا — قرار التجديد مطلوب` : "",
  ].filter(Boolean).join(" · ")}</div>` : ""}

${/* (27 ديسمبر 2026) المالك يسأل «كم لي؟» أولًا: كان الجواب في الصفحة السابعة بعد بطاقات الوحدات */ ""}
${showFinance ? `
<h2>الحساب الختامي للمالك</h2>
<table>
  <tbody>
    ${(fin.vatCollected || 0) > 0 ? `<tr><td>إجمالي المقبوض خلال الفترة${vt.onTop > 0 ? ` <span style="font-size:.72rem;color:#5C6B67">(يشمل ${sar(vt.onTop)} ضريبة دُفعت فوق الإيجار)</span>` : ""}</td><td style="text-align:left">${sar(fin.grossCollected || 0)}</td></tr>
    <tr><td>(−) ضريبة القيمة المضافة المحصَّلة <span style="font-size:.72rem;color:#5C6B67">(تُورَّد للهيئة — ليست إيرادًا للمالك)</span></td><td style="text-align:left">${sar(fin.vatCollected || 0)}</td></tr>` : ""}
    <tr><td>${(fin.vatCollected || 0) > 0 ? "صافي إيراد المالك من الإيجار" : "المحصَّل خلال الفترة"}</td><td style="text-align:left"><b>${sar(fin.collected)}</b></td></tr>
    <tr><td>(−) مصروفات الفترة</td><td style="text-align:left">${sar(fin.expenses)}</td></tr>
    ${fin.feePct !== null || (fin.fee || 0) > 0 ? `<tr><td>(−) أتعاب الإدارة (${fin.feePct !== null ? `${fin.feePct}% من صافي الإيجار${(fin.feeExempt || 0) > 0 ? ` عدا تعويض التلفيات ${sar(fin.feeExempt || 0)}` : ""}` : escH(feeLabel(p as any) || "مبلغ ثابت")}${(p as any).fee_vat_inclusive && (fin.feeVat || 0) > 0 ? " — شاملة الضريبة" : ""})</td><td style="text-align:left">${sar(fin.feeBase ?? fin.fee)}</td></tr>${(fin.feeVat || 0) > 0 ? `<tr><td>(−) ضريبة على أتعاب الإدارة (${feeVatRate}%)</td><td style="text-align:left">${sar(fin.feeVat || 0)}</td></tr>` : ""}` : ""}
    <tr><td><b>صافي المالك عن ${period.label}</b></td><td style="text-align:left"><b style="font-size:1.1rem">${sar(fin.net)} ريال</b></td></tr>
    ${ownerPaid > 0.005 ? `<tr><td>(+) مصروفات دفعها المالك بنفسه <span style="font-size:.72rem;color:#5C6B67">(خُصمت أعلاه لأنها من مصروفات العقار، ولم تمرّ بالمكتب)</span></td><td style="text-align:left">${sar(ownerPaid)}</td></tr>` : ""}
    ${direct > 0.005 ? `<tr><td>(−) دفعات استلمها المالك مباشرة من المستأجرين <span style="font-size:.72rem;color:#5C6B67">(محصَّلة أعلاه لأن أقساطها سُدّدت، ولم تمرّ بالمكتب)</span></td><td style="text-align:left">${sar(direct)}</td></tr>` : ""}
    ${transfer.show ? `<tr style="background:#F3EEE2"><td><b>${transfer.label}</b>${transfer.value < 0 ? ` <span style="font-size:.72rem;color:#5C6B67">${directToOwnerOf(payments as any[]) > 0.005 ? "(أتعاب ومصروفات على مبالغ وصلت المالك مباشرة)" : "(المصروفات والأتعاب أكثر من المحصَّل في الفترة)"}</span>` : ""}</td><td style="text-align:left"><b style="font-size:1.1rem">${sar(transfer.abs)} ريال</b></td></tr>` : ""}
  </tbody>
</table>
` : ""}
${(fin.feeExceedsCollected || (fin.feePct !== null && fin.feePct >= 30)) ? `
<div class="note" style="border-inline-start-color:#a5322c;background:#FBE9E7;color:#a5322c">
  <b>راجع نسبة أتعاب الإدارة (${fin.feePct}%):</b>
  ${fin.feeExceedsCollected
    ? `الأتعاب وضريبتها (${sar(fin.fee)} ريال) تتجاوز المُحصَّل خلال الفترة (${sar(fin.collected)} ريال)، فيظهر الصافي سالبًا.`
    : `الأتعاب (${sar(fin.fee)} ريال) تلتهم أغلب المُحصَّل (${sar(fin.collected)} ريال).`}
  وأتعاب الإدارة في السوق 2.5–15% عادةً، فالأرجح أن النسبة أُدخلت خطأً —
  صحّحها من إعدادات العقار وأعد إصدار التقرير.
</div>` : ""}

<h2>الدفعات المستلمة خلال الفترة (${shownPays.length})</h2>
${shownPays.length ? `<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>المستأجر</th><th>${ul}</th><th>المبلغ</th><th>الطريقة</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${shownPays.map((x) => `<tr>
      <td>${arDate(x.paid_on)}</td>
      <td>${x.tenant_name || "—"}</td>
      <td>${x.unit || "—"}</td>
      <td><b>${sar(x.amount)}</b></td>
      <td>${payMethod(x)}${(x as any).received_by === "owner" ? ` <span style="font-size:.7rem;color:#9A4B00">— استلمها المالك مباشرة</span>` : ""}</td>
      <td>${x.note ? escH(x.note) : "—"}</td>
    </tr>`).join("")}
    <tr><td colspan="3"><b>الإجمالي</b>${direct > 0.005 ? ` <span style="font-weight:400;font-size:.72rem;color:#5C6B67">(منها ${sar(direct)} استلمها المالك مباشرة)</span>` : ""}</td><td><b>${sar(collected)}</b></td><td colspan="2">—</td></tr>
  </tbody>
</table></div>` : `<div class="sub">لم تُسجَّل دفعات خلال هذه الفترة.</div>`}

${showFinance ? `
<h2>مصروفات الفترة (${exp.length})</h2>
${exp.length ? `<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>التصنيف</th><th>${ul}</th><th>المبلغ</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${exp.map((x) => `<tr>
      <td>${arDate(x.spent_on)}</td>
      <td>${catLabel(x.category)}</td>
      <td>${x.unit || "—"}</td>
      <td><b>${sar(Number(x.amount) || 0)}</b></td>
      <td>${x.note ? escH(x.note) : "—"}${(x as any).status === "due" ? ` <span style="font-size:.72rem;color:#9A4B00">(مستحقة — محجوزة لسداد المورّد)</span>` : ""}</td>
    </tr>`).join("")}
    <tr><td colspan="3"><b>إجمالي المصروفات</b></td><td><b>${sar(fin.expenses)}</b></td><td>${sumByCategory(exp).map((c) => `${c.label} ${sar(c.total)}`).join(" · ") || "—"}</td></tr>
  </tbody>
</table></div>` : `<div class="sub">لا مصروفات مسجّلة خلال هذه الفترة.</div>`}

` : ""}
${mode === "full" ? `
<h2>بيانات العقار</h2>
<div class="grid">
  <div class="box">
    <div class="r"><span>النوع</span><span>${typeLabel(p.property_type)}</span></div>
    ${p.usage ? `<div class="r"><span>الاستخدام</span><span>${USAGE_AR[String(p.usage)] || p.usage}</span></div>` : ""}
    ${p.address ? `<div class="r"><span>العنوان</span><span>${p.address}</span></div>` : ""}
    ${p.city ? `<div class="r"><span>المدينة</span><span>${p.city}</span></div>` : ""}
  </div>
  <div class="box">
    <div class="r"><span>عدد الوحدات</span><span>${p.tenants.length}</span></div>
    ${/* (30 سبتمبر 2026) المربّع أعلاه «المُحصَّل خلال الفترة» = إجمالي المقبوض (14,500)،
         وهذا بعد استبعاد الضريبة (13,000) — رقمان مختلفان تحت اسم واحد. */ ""}
    <div class="r"><span>${(fin.vatCollected || 0) > 0 ? "صافي الإيجار بعد الضريبة" : "المحصَّل خلال الفترة"}</span><span><b style="color:#137a50">${sar(fin.collected)}</b> ريال</span></div>
    ${direct > 0.005 ? `<div class="r"><span style="padding-inline-start:12px">— منها استلمها المالك مباشرة</span><span>${sar(direct)} ريال</span></div>` : ""}
    <div class="r"><span>المتأخرات القائمة</span><span><b style="color:${totalDue > 0 ? "#a5322c" : "#137a50"}">${sar(totalDue)}</b> ريال</span></div>
    ${arr.litigation > 0 ? `<div class="r"><span style="padding-inline-start:12px">— قيد المطالبة</span><span>${sar(arr.current)} ريال</span></div>
    <div class="r"><span style="padding-inline-start:12px">— تحت التنفيذ القضائي</span><span>${sar(arr.litigation)} ريال</span></div>` : ""}
    ${arr.carried > 0 ? `<div class="r"><span>دين مُرحَّل من مدة سابقة</span><span><b style="color:#9A4B00">${sar(arr.carried)}</b> ريال</span></div>` : ""}
    ${arr.legacy > 0 ? `<div class="r"><span>على مستأجرين سابقين (وحدات شاغرة)</span><span><b style="color:#9A4B00">${sar(arr.legacy)}</b> ريال</span></div>` : ""}
    ${arr.grand !== arr.total ? `<div class="r"><span><b>إجمالي المستحق على العقار</b></span><span><b style="color:${arr.grand > 0 ? "#a5322c" : "#137a50"}">${sar(arr.grand)}</b> ريال</span></div>` : ""}
    ${feeLabel({ ...(p as any), mgmt_fee_pct: extra.fee_pct ?? (p as any).mgmt_fee_pct }) ? `<div class="r"><span>أتعاب الإدارة</span><span>${feeLabel({ ...(p as any), mgmt_fee_pct: extra.fee_pct ?? (p as any).mgmt_fee_pct })}${fin.feeFixed && fin.feeTimes !== undefined && fin.feeTimes !== 1 ? (fin.feeTimes === 0 ? " — لا استحقاق في هذه الفترة" : ` × ${fin.feeTimes}`) : ""}</span></div>` : ""}
    ${Number(p.grace_days) > 0 ? `<div class="r"><span>فترة السماح</span><span>${daysAr(Number(p.grace_days))}</span></div>` : ""}
  </div>
</div>
${propertyMetersHTML(p, (t) => `<h2>${t}</h2>`)}` : ""}


<h2>الوحدات — وصفها وإيجارها وحالتها في نهاية الفترة</h2>
${unitsRegisterHTML(p, p.tenants || [], g, issuer)}
<div class="box" style="margin-top:8px">
  <div class="r"><span><b>إجمالي المتأخر</b> <span style="font-size:.72rem;color:#5C6B67">(${activeLate ? `متأخرات على ${countAr(activeLate, "وحدة", true)}` : "لا وحدات متأخرة"}${vacantOwing ? ` · شاغرة عليها دين سابق: ${vacantOwing}` : ""})</span></span>
    <span><b>${sar(activeOwed)}</b>${legacyOwed > 0 ? ` <span style="font-size:.72rem;color:#5C6B67">+ ${sar(legacyOwed)} على مستأجرين سابقين</span>` : ""}</span></div>
</div>

${mode === "full" && exp.length && !showFinance ? `
<h1 style="font-size:1rem">تفصيل مصروفات الفترة</h1>
<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>${unitLabel(p.property_type)}</th><th>التصنيف</th><th>المبلغ</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${exp.slice().sort((a, b) => String(a.spent_on).localeCompare(String(b.spent_on)))
      .map((e) => `<tr><td>${arDate(e.spent_on)}</td><td>${(e as any).unit || "—"}</td><td>${catLabel(e.category)}</td><td>${sar(e.amount)}</td><td>${(e as any).note ? escH((e as any).note) : "—"}</td></tr>`).join("")}
    <tr><td colspan="3"><b>الإجمالي</b></td><td colspan="2"><b>${sar(exp.reduce((a, e) => a + (Number(e.amount) || 0), 0))}</b></td></tr>
  </tbody>
</table></div>` : ""}

${openingUnits > 0 ? `<div class="note" style="border-inline-start-color:#B8791F;background:#FDF6E3">
  <b>عن المحصَّل:</b> يشمل الدفعات المسجَّلة في وثيق بتاريخ استلامها فقط.
  ${countAr(openingUnits, "وحدة")} فيها دفعات سُدّدت قبل بدء التسجيل
  (نحو ${sar(Math.round(openingAmount))} ريال) — حالتها محسوبة صحيحًا في الجدول، لكنها لا تظهر ضمن المحصَّل أعلاه.
</div>` : ""}
<div class="note">تقرير استرشادي صادر آليًّا من سجل الدفعات والمصروفات وبيانات العقود المسجّلة في وثيق بتاريخ ${arDate(today())}. الأرقام تعكس ما وثّقه المكتب في النظام.</div>
<div class="sign"><div>إدارة الأملاك: ${who}<br><br>التوقيع: ________________</div><div>المالك: ____________________<br><br>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`تقرير المالك — ${p.name} — ${period.label}`, body, markOf(issuer));
}

// ============================================================
// كشف المالك المجمّع — كل عقارات المالك في كشف واحد لفترة يحددها
// المكتب (من شهر إلى شهر). طُلب من أول مكتب فعلي (160 وحدة، ملّاك
// متعددو العقارات) في سبتمبر 2026.
//
// التصميم: ملخص أعلى الكشف (كل عقار في صف: محصَّل − مصروفات − أتعاب
// = صافي، ثم الإجمالي) لأن المالك يسأل «كم لي؟» أولًا؛ ثم تفصيل كل
// عقار (دفعات ومصروفات) لمن يريد التحقق. الحسابات نفسها التي يستخدمها
// تقرير العقار الواحد (ownerNet) حتى لا يختلف رقم هنا عن رقم هناك.
// ============================================================

export type OwnerStatementSection = {
  property: Property & { tenants: (Tenant & { status?: string | null; move_out_date?: string | null })[] };
  payments: OwnerReportPayment[];
  expenses: ExpenseRow[];
  fee_pct?: number | null;
  pastVat?: PastVat;
};

/**
 * (v121) «حركة الفترة» لحساب المالك الجاري = «المستحق تحويله للمالك» لهذه الأقسام في الفترة،
 * بالمعادلة نفسها حرفيًّا في ownerConsolidatedStatementHTML (الصافي + ما دفعه المالك − ما استلمه مباشرة).
 * موجب = للمالك · سالب = للمكتب على المالك.
 */
export function ownerSectionsDelta(sections: OwnerStatementSection[], period: { from: string; to: string }, issuer: Issuer = {}) {
  let net = 0, ownerPaid = 0, direct = 0;
  for (const s0 of sections) {
    const s = { ...s0, expenses: (s0.expenses || []).filter(isBillable) };
    const collected = s.payments.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const vt = vatOfPayments(s.property, s.payments as any[], s.pastVat);
    const fin = ownerNet(collected + vt.onTop, s.expenses,
      (s.property as any).mgmt_fee_mode === "fixed" ? feeSpecOf(s.property as any, feeTimes(s.property as any, period.from, period.to)) : { pct: s.fee_pct ?? (s.property as any).mgmt_fee_pct ?? null, inclusive: !!(s.property as any).fee_vat_inclusive },
      vt.inside + vt.onTop, feeVatRateOf(issuer, s.property), feeExemptOf(s.payments as any));
    net += fin.net;
    ownerPaid += s.expenses.filter((e: any) => e.paid_by === "owner").reduce((b: number, e: any) => b + (Number(e.amount) || 0), 0);
    direct += directToOwnerOf((s.payments || []) as any[]);
  }
  const r2x = (n: number) => Math.round(n * 100) / 100;
  return { net: r2x(net), ownerPaid: r2x(ownerPaid), direct: r2x(direct), value: ownerTransferOf(r2x(net), r2x(ownerPaid), r2x(direct)).value };
}

/** (v121) قسم «حسابك معنا» — يُمرَّر للكشف المجمّع ورابط المالك */
export type OwnerAccountBlock = {
  /** بداية الحساب الجاري (الرصيد الافتتاحي) — null = لم يُحدَّد: يُعرض حساب الفترة وحدها */
  asOf: string | null;
  opening: number;
  /** المرحَّل إلى بداية الفترة (الافتتاحي + حركات ما قبلها − تحويلات ما قبلها) */
  carryIn: number;
  /** حركة الفترة (المستحق تحويله في الفترة) */
  delta: number;
  transfers: { transferred_on: string; direction: string; amount: number; voucher_no?: string | null; reference?: string | null; method?: string | null }[];
  closing: number;
};
const OT_METHOD: Record<string, string> = { transfer: "حوالة بنكية", cash: "نقدًا", cheque: "شيك", other: "أخرى" };
export function ownerAccountHTML(a: OwnerAccountBlock): string {
  a = scrub(a);
  const sign = (v: number) => (v >= 0 ? "للمالك" : "على المالك");
  const rows = a.transfers.map((x) => {
    const out = x.direction === "to_owner";
    const amt = Number(x.amount) || 0;
    /* أثر القيد على رصيد المالك: التحويل له يُنقصه، والعكس (مبلغ سالب) يردّه */
    const eff = out ? -amt : amt;
    return `<tr><td>${arDate(x.transferred_on)}</td><td>${amt < 0 ? "عكس: " : ""}${out ? "تحويل للمالك" : "مبلغ استلمه المكتب من المالك"}${x.method ? ` · ${OT_METHOD[x.method] || ""}` : ""}${x.reference ? ` · مرجع ${x.reference}` : ""}</td><td dir="ltr">${x.voucher_no || "—"}</td><td class="num">${eff >= 0 ? "+" : "−"}${sar(Math.abs(eff))}</td></tr>`;
  }).join("");
  return `
<h1 style="font-size:1rem">حسابك معنا (الحساب الجاري)</h1>
<table>
  <tr><td>${a.asOf ? `المرحَّل من قبل الفترة${a.asOf ? ` (الحساب منذ ${arDate(a.asOf)})` : ""}` : "المرحَّل من قبل الفترة"}</td><td class="num">${a.asOf ? `${sar(Math.abs(a.carryIn))} ${sign(a.carryIn)}` : "— (لم يُحدَّد رصيد افتتاحي)"}</td></tr>
  <tr><td>المستحق تحويله عن هذه الفترة</td><td class="num">${sar(Math.abs(a.delta))} ${sign(a.delta)}</td></tr>
  ${rows ? `<tr><td colspan="2" style="padding:0"><table style="margin:0"><tr><th>التاريخ</th><th>الحركة</th><th>السند</th><th>المبلغ</th></tr>${rows}</table></td></tr>` : `<tr><td>التحويلات في الفترة</td><td class="num">لا تحويلات</td></tr>`}
  <tr><td><b>الرصيد في نهاية الفترة</b></td><td class="num"><b>${sar(Math.abs(a.closing))} ${a.closing >= 0 ? "للمالك عند المكتب" : "للمكتب على المالك"}</b></td></tr>
</table>
<p class="sub" style="font-size:.78rem">الرصيد = المرحَّل + المستحق عن الفترة − ما حُوِّل للمالك + ما استلمه المكتب من المالك.${a.asOf ? "" : " بلا رصيد افتتاحي يُحسب على هذه الفترة وحدها."}</p>`;
}

export function ownerConsolidatedStatementHTML(
  ownerName: string,
  sections: OwnerStatementSection[],
  period: { label: string; from: string; to: string },
  issuer: Issuer = {},
  /** full: كل شيء · brief: بلا سجل الوحدات · arrears: المتأخر والمستحق فقط */
  detail: "full" | "brief" | "arrears" = "full",
  /** (v121) قسم «حسابك معنا» — اختياري */
  account?: OwnerAccountBlock | null,
) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  ownerName = scrub(ownerName);
  sections = scrub(sections);
  period = scrub(period);
  issuer = scrub(issuer);
  /* (30 سبتمبر 2026) كبقية المستندات: اسم الفوترة ثم اسم المنشأة — كان مكتب بلا
     اسم فوترة يوقّع كشف مالكه «إدارة الأملاك» والترويسة تحمل اسمه. */
  const who = issuer.billing_name || issuer.org_name || "إدارة الأملاك";
  /* مصروفات المكتب الداخلية (billable:false) لا تظهر للمالك في أي جدول — وإلا جمعها
     المالك فخرج بمجموع يخالف «المصروفات» المخصومة من صافيه. */
  sections = sections.map((s) => ({ ...s, expenses: (s.expenses || []).filter(isBillable) }));

  const rows = sections.map((s) => {
    const g = winOf(s.property, issuer);
    const ten = (s.property.tenants || []).map((t) => ({ t, st: contractState(t, g), vacant: isVacant(t) }));
    const units = ten.length;
    const vacant = ten.filter((r) => r.vacant).length;
    const due = ten.reduce((a, r) => a + (r.vacant ? 0 : dueIncl(r.st, vatOf(s.property, r.t))), 0);
    const collected = s.payments.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    /* الضريبة المحصَّلة تُستبعد قبل الأتعاب والصافي (أمانة للهيئة) */
    const vt = vatOfPayments(s.property, s.payments as any[], s.pastVat);
    const vatCollected = vt.inside + vt.onTop;
    const feeVatRate = feeVatRateOf(issuer, s.property);
    const fin = ownerNet(collected + vt.onTop, s.expenses,
      (s.property as any).mgmt_fee_mode === "fixed" ? feeSpecOf(s.property as any, feeTimes(s.property as any, period.from, period.to)) : { pct: s.fee_pct ?? (s.property as any).mgmt_fee_pct ?? null, inclusive: !!(s.property as any).fee_vat_inclusive },
      vatCollected, feeVatRate, feeExemptOf(s.payments as any));
    /* الدين المرحَّل (كل الوحدات) ودين المستأجرين السابقين — لسطر المتأخرات */
    const carried = ten.reduce((a, r) => a + (Number(r.st.carriedDebt) || 0), 0);
    const legacy = ten.reduce((a, r) => a + (r.vacant ? dueIncl({ amountDue: r.st.legacyArrears }, vatOf(s.property, r.t)) : 0), 0);
    return { s, units, vacant, due, collected, fin, ten, vt, carried, legacy };
  });

  /* المالك يقارن «المحصَّل» بشيء: بلا مرجع للفترة يبدو التحصيل كارثيًّا
     (122,900 مقابل دخل سنوي 3.4 مليون). المتوقع للفترة يعطيه المرجع. */
  const periodDays = Math.max(1, Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86400000) + 1);
  /* ما دفعه المالك بنفسه من مصروفات العقارات — يُضاف للصافي عند التحويل */
  const ownerPaidAll = Math.round(rows.reduce((a, r) => a + (r.s.expenses || [])
    .filter((e: any) => isBillable(e) && e.paid_by === "owner")
    .reduce((b: number, e: any) => b + (Number(e.amount) || 0), 0), 0) * 100) / 100;
  /* (v107) ما استلمه المالك مباشرة من المستأجرين — يُطرح من المحوَّل */
  const directAll = Math.round(rows.reduce((a, r) => a + directToOwnerOf((r.s.payments || []) as any[]), 0) * 100) / 100;
  const T = rows.reduce((a, r) => ({
    units: a.units + r.units, vacant: a.vacant + r.vacant, due: a.due + r.due,
    collected: a.collected + r.fin.collected, expenses: a.expenses + r.fin.expenses,
    fee: a.fee + r.fin.fee, net: a.net + r.fin.net,
    gross: a.gross + (r.fin.grossCollected ?? r.fin.collected), vat: a.vat + (r.fin.vatCollected ?? 0),
    carried: a.carried + r.carried, legacy: a.legacy + r.legacy,
  }), { units: 0, vacant: 0, due: 0, collected: 0, expenses: 0, fee: 0, net: 0, gross: 0, vat: 0, carried: 0, legacy: 0 });
  const anyFee = rows.some((r) => r.fin.feePct !== null || (r.fin.fee || 0) > 0);

  /* ═══════════ وضع «المتأخرات والمستحق فقط» ═══════════
     صاحب المكتب يرسل للمالك ورقة سؤالها واحد: مَن عليه مبلغ وكم؟ الكشف
     الشامل يُغرقها في سجل دفعات ومصروفات ووحدات منتظمة لا تحتاج قرارًا.
     هنا لا تظهر إلا وحدة عليها متأخر أو استحقاق قائم — والباقي سطر واحد. */
  if (detail === "arrears") {
    const propRows = rows.map((r) => {
      /* «المتأخر» و«المستحق» شيئان مختلفان: الأول مبلغ حلّ أجله ولم يُدفع
         (amountDue)، والثاني قسط قادم قرُب موعده ولم يحلّ بعد — وقيمته
         الإيجار لا amountDue (وهو صفر قبل الاستحقاق). خلطهما في رقم واحد
         يجعل المالك يظن أن عليه مبلغًا لم يتأخر أحد فيه. */
      /* (30 سبتمبر 2026) الدين المرحَّل ودين المستأجر السابق كانا خارج هذا الكشف كليًّا:
         وحدة عليها 4,000 مرحَّلة ولا متأخر حالي لا تظهر، والإجمالي ينقصها — والمالك
         يرى الرقم نفسه في تقرير العقار. الآن: المرحَّل يُضاف لمبلغ وحدته، والشاغرة
         المدينة صفٌّ باسم «على المستأجر السابق». */
      const owe = r.ten
        .filter((x) => x.vacant
          ? (Number(x.st.legacyArrears) || 0) + (Number(x.st.carriedDebt) || 0) > 0
          : (x.st.amountDue > 0 || x.st.status === "soon" || (Number(x.st.carriedDebt) || 0) > 0))
        .map((x) => {
          const v = vatOf(r.s.property, x.t);
          const carried = Number(x.st.carriedDebt) || 0;
          const legacy = x.vacant ? dueIncl({ amountDue: x.st.legacyArrears }, v) : 0;
          const lateAmt = x.vacant ? 0 : x.st.amountDue > 0 ? dueIncl(x.st, v) : 0;
          const soonAmt = !x.vacant && x.st.amountDue <= 0 && x.st.status === "soon" ? splitVat(Number(x.t.rent_amount) || 0, v).total : 0;
          return {
            ...x, key: unitStatus(x.t, x.st), carried, legacy, lateAmt, soonAmt,
            amount: Math.round((lateAmt + soonAmt + carried + legacy) * 100) / 100,
            /* «متأخر» = عليه مبلغ حلّ فعلًا: متأخر المدة أو مرحَّل أو دين سابق */
            isLate: lateAmt + carried + legacy > 0,
          };
        })
        .sort((a, b) => (a.st.daysToNextDue ?? 0) - (b.st.daysToNextDue ?? 0));
      const late = owe.filter((x) => x.isLate);
      const lit = owe.filter((x) => (x.t as any)?.litigation && !x.vacant);
      const soon = owe.filter((x) => !x.isLate);
      const total = owe.reduce((a, x) => a + x.amount, 0);
      /* المتأخر = ما حلّ فعلًا (بلا قسط قادم لوحدة عليها مرحَّل) */
      const lateTotal = owe.reduce((a, x) => a + x.lateAmt + x.carried + x.legacy, 0);
      const litTotal = lit.reduce((a, x) => a + x.lateAmt, 0);
      const carriedTotal = owe.reduce((a, x) => a + x.carried, 0);
      const legacyTotal = owe.reduce((a, x) => a + x.legacy, 0);
      return { r, owe, late, soon, lit, total, lateTotal, litTotal, carriedTotal, legacyTotal };
    });
    const G = propRows.reduce((a, x) => ({
      total: a.total + x.total, lateTotal: a.lateTotal + x.lateTotal,
      litTotal: a.litTotal + x.litTotal, litN: a.litN + x.lit.length,
      lateN: a.lateN + x.late.length, soonN: a.soonN + x.soon.length,
      carried: a.carried + x.carriedTotal, legacy: a.legacy + x.legacyTotal,
    }), { total: 0, lateTotal: 0, litTotal: 0, litN: 0, lateN: 0, soonN: 0, carried: 0, legacy: 0 });

    const unitRow = (x: any, p: any) => {
      const d = x.st.daysToNextDue;
      const when = x.vacant ? `<span style="color:#9A4B00">دين سابق</span>`
        : x.lateAmt > 0 && d != null && d < 0
        ? `<span style="color:#D0453F;font-weight:600">متأخر ${daysAr(d)}</span>`
        : x.st.upcomingDate ? ((x.st.daysToUpcoming ?? 0) <= 0 ? "يستحق اليوم" : `يستحق خلال ${daysAr(x.st.daysToUpcoming)}`) : "—";
      /* تاريخ ما حلّ للمتأخر، وتاريخ القسط القادم لغيره؛ والشاغرة بلا تاريخ */
      const dueOn: string | null = x.vacant ? null : x.lateAmt > 0 ? (x.st.nextDueDate || null) : (x.st.upcomingDate || null);
      const sub = (t: string) => `<div style="font-size:.72rem;color:#5C6B67">${t}</div>`;
      return `<tr>
        <td>${x.t.unit || "—"}</td>
        <td>${x.vacant ? `<span style="color:#5C6B67">— شاغرة —</span>${sub("على المستأجر السابق")}` : `${x.t.name || "—"}${x.t.phone ? `<div style="font-size:.72rem;color:#5C6B67" dir="ltr">${x.t.phone}</div>` : ""}`}</td>
        <td><b>${sar(x.amount)}</b>${x.lateAmt > 0 && x.st.hasPartial ? sub(`سدّد ${sar(x.st.partial)} جزئيًّا`) : ""}${x.soonAmt > 0 ? sub(`${x.carried > 0 ? `منه ${sar(x.soonAmt)} ` : ""}لم يحلّ بعد`) : ""}${x.carried > 0 && (x.lateAmt > 0 || x.soonAmt > 0 || x.legacy > 0) ? sub(`منه ${sar(x.carried)} متأخرات سابقة`) : x.carried > 0 ? sub("متأخرات من مدة سابقة") : ""}</td>
        <td>${dueOn ? `${arDate(dueOn)}<div style="font-size:.72rem;color:#5C6B67">${hijriShort(dueOn)}</div>` : "—"}</td>
        <td>${when}</td>
        <td>${x.vacant ? "شاغرة — دين سابق" : x.lateAmt <= 0 && x.soonAmt <= 0 ? "متأخرات سابقة" : unitStatusLabel(x.key, x.st)}</td>
      </tr>`;
    };

    const body = `
${header("كشف المتأخرات والمستحق", ownerName, issuer)}
<h1>المتأخرات والمستحق — ${ownerName}</h1>
<div class="sub">${countAr(rows.length, "عقار")} · ${countAr(T.units, "وحدة")} · حتى ${arDate(today())}</div>

<div class="tot">
  ${/* كان class="v l" فيأخذ خطّ التسمية الرمادي الصغير — المتأخر أحمر ظاهر */ ""}
  <div><div class="v r" style="font-size:1.35rem">${sar(G.lateTotal)}</div><div class="l"><b>المتأخر (ريال)</b></div></div>
  <div><div class="v">${sar(Math.round((G.total - G.lateTotal) * 100) / 100)}</div><div class="l">أقساط قرُب موعدها (ريال)</div></div>
  <div><div class="v">${sar(G.total)}</div><div class="l">إجمالي المطلوب (ريال)</div></div>
  <div><div class="v">${G.lateN} / ${G.soonN}</div><div class="l">وحدة متأخرة / قرُب قسطها</div></div>
</div>

${G.carried + G.legacy > 0 ? `<div class="sub" style="margin-top:8px">المتأخر يشمل ${[G.carried > 0 ? `<b>${sar(G.carried)}</b> ريال دينًا مُرحَّلًا من مدد سابقة` : "", G.legacy > 0 ? `<b>${sar(G.legacy)}</b> ريال على مستأجرين سابقين (وحدات شاغرة)` : ""].filter(Boolean).join(" و")}.</div>` : ""}
${G.litTotal > 0 ? `<div class="sub" style="margin-top:8px">منها <b>${sar(G.litTotal)}</b> ريال على ${countAr(G.litN, "وحدة", true)} تحت التنفيذ القضائي، و<b>${sar(Math.round((G.lateTotal - G.litTotal) * 100) / 100)}</b> ريال قيد المطالبة.</div>` : ""}

${G.total === 0 ? `<div class="note" style="margin-top:14px">لا توجد متأخرات ولا مستحقات قائمة على وحدات هذه العقارات حتى تاريخه.</div>` : ""}

${propRows.filter((x) => x.owe.length).map((x) => `
<h2 style="margin-top:20px">${x.r.s.property.name}</h2>
<div class="sub" style="margin-bottom:6px">${typeLabel(x.r.s.property.property_type)}${x.r.s.property.city ? ` · ${x.r.s.property.city}` : ""} · ${countAr(x.r.units, "وحدة")} (${x.r.units - x.r.vacant} مؤجّرة، ${x.r.vacant} شاغرة) · المطلوب <b>${sar(x.total)}</b> ريال</div>
<div class="scrollx"><table>
  <thead><tr><th>${unitLabel(x.r.s.property.property_type)}</th><th>المستأجر</th><th>المبلغ</th><th>تاريخ الاستحقاق</th><th>المدة</th><th>الحالة</th></tr></thead>
  <tbody>
    ${x.late.map((u: any) => unitRow(u, x.r.s.property)).join("")}
    ${x.soon.map((u: any) => unitRow(u, x.r.s.property)).join("")}
    <tr><td colspan="2"><b>إجمالي العقار</b></td><td colspan="4"><b>${sar(x.total)}</b> ريال${x.lateTotal ? ` (منها ${sar(x.lateTotal)} متأخر)` : ""}</td></tr>
  </tbody>
</table></div>
`).join("")}

${propRows.filter((x) => !x.owe.length).length ? `
<h2 style="margin-top:20px">عقارات بلا متأخرات</h2>
<div class="sub">${propRows.filter((x) => !x.owe.length).map((x) => `${x.r.s.property.name} (${countAr(x.r.units, "وحدة")})`).join(" · ")}</div>` : ""}

<div class="note">كشف استرشادي بالمتأخرات والمستحقات القائمة حتى ${arDate(today())}، مُستخرج من عقود الوحدات ودفعاتها المسجّلة في وثيق، شاملًا المتأخرات السابقة من مدد سابقة. لا يشمل المحصَّل ولا المصروفات ولا صافي المالك — لتلك اطلب الكشف الشامل. الوحدات الشاغرة لا تُدرج إلا إن بقي دين على مستأجرها السابق.</div>
<div class="sign"><div>إدارة الأملاك: ${who}<br><br>التوقيع: ________________</div><div>المالك: ${ownerName}<br><br>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
    return SHELL(`المتأخرات والمستحق — ${ownerName}`, body, markOf(issuer));
  }

  const body = `
${header("كشف حساب مالك — مجمّع", ownerName, issuer)}
<h1>كشف حساب المالك — ${ownerName}</h1>
<div class="sub">${countAr(rows.length, "عقار")} · ${countAr(T.units, "وحدة")} · الفترة: <b>${period.label}</b> (${arDate(period.from)} إلى ${arDate(period.to)})</div>

<div class="tot">
  <div><div class="v g">${sar(T.collected)}</div><div class="l">المُحصَّل للمالك (ريال)</div></div>
  <div><div class="v">${sar(T.expenses)}</div><div class="l">المصروفات (ريال)</div></div>
  ${anyFee ? `<div><div class="v">${sar(T.fee)}</div><div class="l">أتعاب الإدارة (ريال)</div></div>` : ""}
  <div><div class="v g" style="font-size:1.35rem">${sar(T.net)}</div><div class="l"><b>صافي المالك (ريال)</b></div></div>
</div>
${(() => { const tr = ownerTransferOf(T.net, ownerPaidAll, directAll); if (!tr.show) return "";
  const parts = [
    ownerPaidAll > 0.005 ? `يخصم كل مصروفات العقارات، ومنها ${sar(ownerPaidAll)} ريال دفعها المالك بنفسه ولم تمرّ بالمكتب` : "",
    directAll > 0.005 ? `يشمل ${sar(directAll)} ريال استلمها المالك مباشرة من المستأجرين ولم تدخل المكتب` : "",
  ].filter(Boolean).join("، و");
  return `<div class="note" style="border-inline-start-color:#B8791F;background:#FDF6E3">
  <b>${tr.label}: ${sar(tr.abs)} ريال</b> — الصافي أعلاه (${sar(T.net)}) ${parts}.
</div>`; })()}
${account ? ownerAccountHTML(account) : ""}

<div class="box" style="margin:12px 0 6px">
  <!-- حقائق لا تقديرات: المستند يُسلَّم للمالك كبيان حساب -->
  ${T.vat > 0 ? `<div class="r"><span>إجمالي المقبوض من المستأجرين</span><span>${sar(T.gross)} ريال — منه ${sar(T.vat)} ضريبة تُورَّد للهيئة</span></div>` : ""}
  <div class="r"><span>${T.vat > 0 ? "صافي الإيجار للمالك بعد الضريبة" : "المُحصَّل خلال الفترة"}</span><span><b style="color:#137a50">${sar(T.collected)}</b> ريال من ${countAr(rows.length, "عقار")}</span></div>
  <div class="r"><span>المتأخرات القائمة</span><span><b style="color:${T.due > 0 ? "#a5322c" : "#137a50"}">${sar(T.due)}</b> ريال — تراكمية لكل المدد لا الفترة</span></div>
  ${T.carried + T.legacy > 0 ? `<div class="r"><span style="padding-inline-start:12px">— ويُضاف إليها</span><span>${[T.carried > 0 ? `${sar(T.carried)} متأخرات سابقة` : "", T.legacy > 0 ? `${sar(T.legacy)} على مستأجرين سابقين` : ""].filter(Boolean).join(" · ")}</span></div>` : ""}
</div>
<div class="note" style="margin-bottom:12px">
  المُحصَّل والمصروفات والأتعاب عن <b>الفترة المحددة وحدها</b>؛ أما «المتأخرات القائمة» فرقم تراكمي لكامل العقود — فلا يُقارن بها مباشرة.
</div>
<h2>ملخص العقارات</h2>
<div class="scrollx"><table>
  <thead><tr><th>العقار</th><th>الوحدات</th><th>شاغرة</th><th>${T.vat > 0 ? "صافي الإيجار" : "المُحصَّل"}</th><th>المصروفات</th>${anyFee ? "<th>الأتعاب</th>" : ""}<th>الصافي</th><th>متأخرات قائمة<div style="font-size:.62rem;font-weight:400;opacity:.8">كل المدد لا الفترة</div></th></tr></thead>
  <tbody>
    ${rows.map((r) => `<tr>
      <td><b>${r.s.property.name}</b><div style="font-size:.72rem;color:#5C6B67">${typeLabel(r.s.property.property_type)}${r.s.property.city ? ` · ${r.s.property.city}` : ""}</div></td>
      <td>${r.units}</td><td>${r.vacant || "—"}</td>
      <td>${sar(r.fin.collected)}</td><td>${sar(r.fin.expenses)}</td>
      ${anyFee ? `<td>${r.fin.feePct !== null ? `${sar(r.fin.fee)} <span style="font-size:.7rem;color:#5C6B67">(${r.fin.feePct}%${(r.fin.feeVat || 0) > 0 ? " + ضريبتها" : ""})</span>` : (r.fin.fee || 0) > 0 ? `${sar(r.fin.fee)} <span style="font-size:.7rem;color:#5C6B67">(ثابت)</span>` : "—"}</td>` : ""}
      <td><b>${sar(r.fin.net)}</b></td>
      <td>${r.due ? `<span class="pill l">${sar(r.due)}</span>` : "—"}</td>
    </tr>`).join("")}
    <tr>
      <td><b>الإجمالي</b></td><td><b>${T.units}</b></td><td>${T.vacant || "—"}</td>
      <td><b>${sar(T.collected)}</b></td><td><b>${sar(T.expenses)}</b></td>
      ${anyFee ? `<td><b>${sar(T.fee)}</b></td>` : ""}
      <td><b style="font-size:1.05rem">${sar(T.net)}</b></td>
      <td>${T.due ? `<b>${sar(T.due)}</b>` : "—"}</td>
    </tr>
  </tbody>
</table></div>

${rows.map((r) => `
<h2 style="margin-top:22px">${r.s.property.name} — التفصيل</h2>
<div class="sub" style="margin-bottom:6px">${typeLabel(r.s.property.property_type)}${r.s.property.city ? ` · ${r.s.property.city}` : ""}${r.s.property.address ? ` · ${r.s.property.address}` : ""}${r.s.property.usage ? ` · ${USAGE_AR[String(r.s.property.usage)] || r.s.property.usage}` : ""} · ${countAr(r.units, "وحدة")} (${r.units - r.vacant} مؤجّرة، ${r.vacant} شاغرة)</div>
${detail === "full" ? `
<h3 style="font-size:.85rem;margin:10px 0 4px">الوحدات — وصفها وإيجارها وحالتها</h3>
${unitsRegisterHTML(r.s.property, r.s.property.tenants || [], winOf(r.s.property, issuer), issuer)}
${propertyMetersHTML(r.s.property, (t) => `<h3 style="font-size:.85rem;margin:10px 0 4px">${t}</h3>`)}` : ""}
${ownerVisiblePayments(r.s.payments as any[]).length ? `<h3 style="font-size:.85rem;margin:12px 0 4px">الدفعات المستلمة خلال الفترة (${ownerVisiblePayments(r.s.payments as any[]).length})</h3>
<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>المستأجر</th><th>${unitLabel(r.s.property.property_type)}</th><th>المبلغ</th><th>الطريقة</th></tr></thead>
  <tbody>
    ${ownerVisiblePayments(r.s.payments as any[]).map((x: any) => `<tr><td>${arDate(x.paid_on)}</td><td>${x.tenant_name || "—"}</td><td>${x.unit || "—"}</td><td><b>${sar(x.amount)}</b></td><td>${payMethod(x)}</td></tr>`).join("")}
    ${/* (30 سبتمبر 2026) الإجمالي مجموع الصفوف نفسها: كان صافي الإيجار بعد الضريبة
         (13,000) تحت صفّين مجموعهما 14,500، فيجمع المالك بيده ويجد فرقًا بلا تفسير.
         الضريبة وصافي المالك سطران مسمّيان تحته. */ ""}
    <tr><td colspan="3"><b>إجمالي الدفعات المستلمة</b></td><td colspan="2"><b>${sar(r.collected)}</b></td></tr>
    ${r.vt.onTop > 0 ? `<tr><td colspan="3">(+) ضريبة دُفعت فوق الإيجار</td><td colspan="2">${sar(r.vt.onTop)}</td></tr>` : ""}
    ${(r.fin.vatCollected || 0) > 0 ? `<tr><td colspan="3">(−) ضريبة القيمة المضافة <span style="font-size:.72rem;color:#5C6B67">(تُورَّد للهيئة)</span></td><td colspan="2">${sar(r.fin.vatCollected || 0)}</td></tr>
    <tr><td colspan="3"><b>صافي الإيجار للمالك</b></td><td colspan="2"><b>${sar(r.fin.collected)}</b></td></tr>` : ""}
  </tbody>
</table></div>` : `<div class="sub">لا دفعات مسجّلة لهذا العقار خلال الفترة.</div>`}
${r.s.expenses.length ? `<h3 style="font-size:.85rem;margin:12px 0 4px">مصروفات الفترة (${r.s.expenses.length})</h3>
<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>التصنيف</th><th>${unitLabel(r.s.property.property_type)}</th><th>المبلغ</th><th>ملاحظة</th></tr></thead>
  <tbody>
    ${r.s.expenses.map((x) => `<tr><td>${arDate(x.spent_on)}</td><td>${catLabel(x.category)}</td><td>${x.unit || "—"}</td><td><b>${sar(Number(x.amount) || 0)}</b></td><td>${x.note ? escH(x.note) : "—"}</td></tr>`).join("")}
    <tr><td colspan="3"><b>إجمالي المصروفات</b></td><td colspan="2"><b>${sar(r.fin.expenses)}</b></td></tr>
  </tbody>
</table></div>` : ""}
`).join("")}

<div class="note">كشف استرشادي صادر آليًّا من سجل الدفعات والمصروفات المسجّلة في وثيق بتاريخ ${arDate(today())}. الأرقام تعكس ما وثّقه المكتب في النظام، وصافي كل عقار يُحسب بنفس طريقة تقرير العقار المنفرد.</div>
<div class="sign"><div>إدارة الأملاك: ${who}<br><br>التوقيع: ________________</div><div>المالك: ${ownerName}<br><br>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`كشف حساب المالك — ${ownerName} — ${period.label}`, body, markOf(issuer));
}

// ============================================================
// سجل التزامات المكتب العقاري — نسخة مطبوعة لملف المكتب:
// رخصة فال · عقود الوساطة ونوافذ عمولتها · تراخيص الإعلانات،
// مع الحدود النظامية بصياغة استرشادية موحّدة (UI_LEGAL).
// ============================================================

const DEAL_AR: Record<string, string> = { sale: "بيع", rent: "إيجار" };
const phasePill = (tone: "ok" | "warn" | "bad" | "muted", label: string) =>
  `<span class="pill ${tone === "ok" ? "p" : tone === "bad" ? "l" : "u"}">${label}</span>`;

export function complianceRegisterHTML(items: ComplianceItem[], orgName: string, issuer: Issuer = {}) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  items = scrub(items);
  orgName = scrub(orgName);
  issuer = scrub(issuer);
  const who = issuer.billing_name || orgName || "المكتب العقاري";
  const fal = items.filter((x) => x.kind === "fal_license");
  const bro = items.filter((x) => x.kind === "brokerage");
  const ads = items.filter((x) => x.kind === "ad_license");

  const falRows = fal.map((it) => {
    const st = complianceState(it);
    return `<tr>
      <td>${it.title}</td>
      <td>${it.ref_no || "—"}</td>
      <td>${arDate(it.start_date)}</td>
      <td>${arDate(st.endDate)}</td>
      <td>${phasePill(st.tone, st.label)}</td>
    </tr>`;
  }).join("");

  const broRows = bro.map((it) => {
    const st = complianceState(it);
    const be = brokerageEnd(it);
    const fee = expectedCommission(it);
    return `<tr>
      <td>${it.title}${it.exclusive ? ' <span class="pill u">حصري</span>' : ""}</td>
      <td>${it.party || "—"}</td>
      <td>${DEAL_AR[String(it.deal_type || "")] || "—"}</td>
      <td>${it.ref_no || "—"}</td>
      <td>${arDate(it.start_date)}</td>
      <td>${arDate(st.endDate)}${be.derived ? ' <span class="pill u">مستنتج 90 يومًا</span>' : ""}</td>
      <td>${st.windowEnd ? arDate(st.windowEnd) : "—"}</td>
      <td>${fee ? `${sar(fee)} <span style="font-size:.7rem;color:#5C6B67">(${Number(it.commission_pct) > 0 ? it.commission_pct : DEFAULT_COMMISSION_PCT}%)</span>` : "—"}</td>
      <td>${phasePill(st.tone, st.label)}</td>
    </tr>`;
  }).join("");

  const adRows = ads.map((it) => {
    const st = complianceState(it);
    return `<tr>
      <td>${it.title}</td>
      <td>${it.platform || "—"}</td>
      <td>${it.ref_no || "—"}</td>
      <td>${arDate(it.start_date)}</td>
      <td>${arDate(st.endDate)}</td>
      <td>${phasePill(st.tone, st.label)}</td>
    </tr>`;
  }).join("");

  const body = `
${header("سجل التزامات المكتب", who, issuer)}
<h1>سجل التزامات المكتب العقاري</h1>
<div class="sub">${who} · تاريخ الإصدار: ${arDate(today())} · ${countAr(items.length, "بند")}</div>

<h2>🪪 رخصة فال</h2>
${fal.length ? `<div class="scrollx"><table>
  <thead><tr><th>الرخصة</th><th>رقمها</th><th>الإصدار</th><th>الانتهاء</th><th>الحالة</th></tr></thead>
  <tbody>${falRows}</tbody>
</table></div>` : `<div class="sub">لم تُسجَّل رخصة فال بعد — سجّلها ليصلك تنبيه قبل انتهائها بثلاثين يومًا.</div>`}

<h2>🤝 عقود الوساطة (${bro.length})</h2>
${bro.length ? `<div class="scrollx"><table>
  <thead><tr><th>العقد</th><th>المالك</th><th>النوع</th><th>رقم الإيداع</th><th>الإبرام</th><th>الانتهاء</th><th>نافذة العمولة حتى</th><th>العمولة المتوقعة</th><th>الحالة</th></tr></thead>
  <tbody>${broRows}</tbody>
</table></div>` : `<div class="sub">لا عقود وساطة مسجّلة.</div>`}

<h2>📢 تراخيص الإعلانات (${ads.length})</h2>
${ads.length ? `<div class="scrollx"><table>
  <thead><tr><th>الإعلان</th><th>المنصة</th><th>رقم الترخيص</th><th>البداية</th><th>الانتهاء</th><th>الحالة</th></tr></thead>
  <tbody>${adRows}</tbody>
</table></div>` : `<div class="sub">لا تراخيص إعلانات مسجّلة.</div>`}

<h2>الحدود النظامية — استرشاديًّا</h2>
<table>
  <tbody>
    ${UI_LEGAL.map((x) => `<tr><td style="width:90px"><b>${x.ref}</b></td><td>${x.text}</td></tr>`).join("")}
  </tbody>
</table>

<div class="note">${LEGAL_DISCLAIMER}</div>
<div class="sign"><div>أعدّه: ${who}<br><br>التوقيع: ________________</div><div>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`سجل التزامات المكتب — ${who}`, body, markOf(issuer));
}

// ============================================================
// سجل المعروضات — نسخة مطبوعة تحلّ محلّ الأوراق المتفرقة:
// كل معروض بكوده وحالته وسعر متره وتاريخ آخر تأكيد لتوفره.
// ============================================================

export function listingsRegisterHTML(items: Listing[], orgName: string, issuer: Issuer = {}) {
  // تعقيم المدخلات (انظر scrub أعلاه)
  items = scrub(items);
  orgName = scrub(orgName);
  issuer = scrub(issuer);
  const who = issuer.billing_name || orgName || "المكتب العقاري";
  const rows = sortListings(items || []);
  const s = summarize(rows);

  const line = (l: Listing) => {
    const meta = L_KIND[l.kind] || L_KIND.other;
    const st = STATUS_META[(l.status || "available") as keyof typeof STATUS_META] || STATUS_META.available;
    const fr = freshness(l);
    const ppm = pricePerMeter(l);
    return `<tr>
      <td style="white-space:nowrap"><b>${l.code || "—"}</b></td>
      <td>${meta.icon} ${meta.label} — ${OFFER_LABEL[l.offer_type] || ""}</td>
      <td>${shortDesc(l)}${l.title ? `<div style="font-size:.72rem;color:#5C6B67">${l.title}</div>` : ""}</td>
      <td>${Number(l.price) > 0 ? sar(Number(l.price)) : "—"}</td>
      <td>${ppm ? sar(ppm) : "—"}</td>
      <td>${l.owner_name || "—"}${l.owner_phone ? `<div style="font-size:.72rem;color:#5C6B67">${l.owner_phone}</div>` : ""}</td>
      <td>${arDate(l.last_confirmed_at)}${fr.stale ? ' <span class="pill u">راجعه</span>' : ""}</td>
      <td><span class="pill ${st.tone === "ok" ? "p" : st.tone === "warn" ? "u" : "u"}">${st.label}</span></td>
    </tr>`;
  };

  const body = `
${header("سجل المعروضات", who, issuer)}
<h1>سجل المعروضات</h1>
<div class="sub">${who} · تاريخ الإصدار: ${arDate(today())} · ${countAr(s.total, "معروض")}</div>

<div class="tot">
  <div><div class="v">${s.total}</div><div class="l">إجمالي المعروضات</div></div>
  <div><div class="v g">${s.available}</div><div class="l">متاح</div></div>
  <div><div class="v">${s.reserved}</div><div class="l">محجوز بعربون</div></div>
  <div><div class="v${s.stale ? " r" : ""}">${s.stale}</div><div class="l">يحتاج تأكيد توفر</div></div>
</div>

${s.stale > 0 ? `<div class="note">${s.stale === 1 ? "معروض واحد لم يُؤكَّد توفره" : `${countAr(s.stale, "معروض")} لم يُؤكَّد توفرها`} منذ ${daysAr(STALE_DAYS)} أو أكثر — تأكّد من المالك قبل عرضها على أي عميل.</div>` : ""}

<h2>المعروضات</h2>
${rows.length ? `<div class="scrollx"><table class="wd">
  <thead><tr><th>الكود</th><th>النوع</th><th>الوصف</th><th>السعر</th><th>سعر المتر</th><th>المالك</th><th>آخر تأكيد</th><th>الحالة</th></tr></thead>
  <tbody>${rows.map(line).join("")}</tbody>
</table></div>` : `<div class="sub">لا معروضات مسجّلة بعد.</div>`}

<div class="note">سجل داخلي للمكتب صادر آليًّا من وثيق بتاريخ ${arDate(today())}. الأسعار والحالات تعكس ما وثّقه المكتب، ولا يُعدّ هذا المستند عرضًا أو إعلانًا عقاريًّا.</div>
<div class="sign"><div>أعدّه: ${who}<br><br>التوقيع: ________________</div><div>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`سجل المعروضات — ${who}`, body, markOf(issuer));
}


// ============================================================
// محضر عرض معروض — دليل المسوّق في نزاع السعي (2 نوفمبر 2026)
//
// المحاكم تطلب من الوسيط إثبات أنه أول من عرّف الزبون بالعقار: سجل مؤرّخ
// بالأسماء والتواريخ. «عُرض على» شاشة لا قيمة لها خارج الحساب — هذا المستند
// يُخرجها ورقةً مؤرّخة بصيغة ثابتة: من، متى، بأي وسيلة، وكم مرة فُتح الرابط.
// لا يذكر جوال المالك ولا السعي: المستند قد يُعرض على طرف ثالث.
// ============================================================
export type ListingShowRow = { customer_name?: string | null; customer_phone?: string | null; shown_at: string; note?: string | null; created_at?: string | null };
export type ListingLinkRow = { token: string; revoked: boolean; views: number; last_view_at?: string | null; created_at: string };

export function listingShowsHTML(l: Listing, shows: ListingShowRow[], links: ListingLinkRow[], orgName: string, issuer: Issuer = {}) {
  l = scrub(l); shows = scrub(shows); links = scrub(links); orgName = scrub(orgName); issuer = scrub(issuer);
  const who = issuer.billing_name || orgName || "المسوّق العقاري";
  const meta = L_KIND[l.kind] || L_KIND.other;
  const st = STATUS_META[(l.status || "available") as keyof typeof STATUS_META] || STATUS_META.available;
  const rows = (shows || []).slice().sort((a, b) => String(a.shown_at).localeCompare(String(b.shown_at)) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
  const views = (links || []).reduce((n, k) => n + (Number(k.views) || 0), 0);
  const lastView = (links || []).map((k) => k.last_view_at || "").filter(Boolean).sort().pop() || null;
  const mask = (p?: string | null) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 7 ? `${d.slice(0, 4)}…${d.slice(-3)}` : (p || "—"); };

  const body = `
${header("محضر عرض معروض", who, issuer)}
<h1>محضر عرض معروض</h1>
<div class="sub">${who} · تاريخ الإصدار: ${arDate(today())} · ${countAr(rows.length, "عرض")}</div>

<h2>المعروض</h2>
<table>
  <tbody>
    <tr><th>الكود</th><td style="white-space:nowrap"><b>${l.code || "—"}</b></td><th>النوع</th><td>${meta.icon} ${meta.label} — ${OFFER_LABEL[l.offer_type] || ""}</td></tr>
    <tr><th>الوصف</th><td>${shortDesc(l)}${l.title ? ` · ${l.title}` : ""}</td><th>الحالة الآن</th><td><span class="pill ${st.tone === "ok" ? "p" : "u"}">${st.label}</span></td></tr>
    <tr><th>السعر المعلن</th><td>${Number(l.price) > 0 ? `${sar(Number(l.price))} ريال${l.offer_type === "rent" ? " سنويًّا" : ""}` : "—"}</td><th>آخر تأكيد للتوفر</th><td>${arDate(l.last_confirmed_at)}</td></tr>
    <tr><th>تفويض المالك</th><td>${l.owner_authorized === true ? "موجود" : l.owner_authorized === false ? "لا يوجد" : "غير محدَّد"}</td><th>الرابط العام</th><td>${(links || []).length ? `${countAr(views, "مشاهدة")}${lastView ? ` · آخرها ${arDate(lastView)}` : ""}` : "لم يُنشأ"}</td></tr>
  </tbody>
</table>

<h2>عُرض على</h2>
${rows.length ? `<div class="scrollx"><table>
  <thead><tr><th>#</th><th>الزبون</th><th>الجوال</th><th>تاريخ العرض</th><th>الوسيلة / ملاحظة</th><th>سُجّل في</th></tr></thead>
  <tbody>${rows.map((r, i) => `<tr>
    <td>${i + 1}</td><td><b>${r.customer_name || "—"}</b></td><td dir="ltr">${mask(r.customer_phone)}</td>
    <td>${arDate(r.shown_at)}</td><td>${r.note || "—"}</td><td>${r.created_at ? arDate(r.created_at) : "—"}</td></tr>`).join("")}</tbody>
</table></div>` : `<div class="sub">لم يُسجَّل عرض على أحد بعد.</div>`}

<div class="note">سجل داخلي للمسوّق صادر آليًّا من وثيق بتاريخ ${arDate(today())}. التواريخ كما سجّلها المسوّق وقت العرض، و«سُجّل في» تاريخ إدخال السطر في النظام. أرقام الجوال مُقنَّعة حمايةً للزبائن. لا يُعدّ هذا المستند عقد وساطة ولا إثباتًا قضائيًّا بذاته — بل سجلًا يُرفق مع عقد الوساطة الموثَّق والمراسلات.</div>
<div class="sign"><div>أعدّه: ${who}<br><br>التوقيع: ________________</div><div>تاريخ الإصدار: ${arDate(today())}</div></div>
${footer(issuer)}`;
  return SHELL(`محضر عرض ${l.code || ""} — ${who}`, body, markOf(issuer));
}

// ============================================================
// اتفاق سعي (صفحة واحدة) — بين المسوّق والمالك/الطرف الذي يدفع السعي
//
// أكثر نزاعات السعي سببها اتفاق شفهي: النسبة؟ من يدفع؟ إلى متى؟ حصري أم لا؟
// هذه الورقة تُولَّد من بيانات المعروض نفسها فلا يُعاد إدخال شيء، وتُطبع أو
// تُرسل PDF ليوقّعها الطرفان. ليست بديلًا عن توثيق عقد الوساطة في منصة
// الهيئة — بل ملحقًا يُثبت ما اتُّفق عليه قبل أي عرض.
// ============================================================
export type CommissionTerms = {
  payer: "owner" | "buyer" | "split";
  exclusive: boolean;
  start: string;           // yyyy-mm-dd
  end: string;             // yyyy-mm-dd
  note?: string | null;
};

export function commissionAgreementHTML(l: Listing, t: CommissionTerms, orgName: string, issuer: Issuer = {}) {
  l = scrub(l); t = scrub(t); orgName = scrub(orgName); issuer = scrub(issuer);
  const who = issuer.billing_name || orgName || "المسوّق العقاري";
  const meta = L_KIND[l.kind] || L_KIND.other;
  const pct = Number(l.commission_pct) > 0 ? Number(l.commission_pct) : null;
  const rent = l.offer_type === "rent";
  const base = Number(l.price) || 0;
  const est = pct && base ? Math.round(base * pct / 100) : null;
  const payerAr = t.payer === "owner" ? (rent ? "المؤجّر (المالك)" : "البائع (المالك)") : t.payer === "buyer" ? (rent ? "المستأجر" : "المشتري") : "مناصفةً بين الطرفين";
  const land = meta.land;
  const propLine = [land ? (l.plan_no ? `مخطط ${l.plan_no}` : "") : (l.unit_no ? `وحدة ${l.unit_no}` : ""), land ? (l.parcel_no ? `قطعة ${l.parcel_no}` : "") : (l.floor_no != null ? `الدور ${l.floor_no}` : ""), l.area ? `${sar(Number(l.area))} م²` : ""].filter(Boolean).join(" · ");

  const body = `
${header("اتفاق سعي", l.code || "", issuer)}
<h1>اتفاق سعي — ${meta.label} ${OFFER_LABEL[l.offer_type] || ""}</h1>
<div class="sub">${who} · حُرّر بتاريخ ${arDate(today())}</div>

<h2>الطرفان</h2>
<table><tbody>
  <tr><th style="width:22%">الطرف الأول (المسوّق)</th><td>${who}${issuer.billing_phone ? ` · جوال: <bdi dir="ltr">${issuer.billing_phone}</bdi>` : ""}${(issuer as any).fal_license ? ` · رخصة فال: ${(issuer as any).fal_license}` : ""}</td></tr>
  <tr><th>الطرف الثاني (المالك)</th><td>${l.owner_name || "________________"}${l.owner_phone ? ` · جوال: <bdi dir="ltr">${l.owner_phone}</bdi>` : " · جوال: ____________"}</td></tr>
</tbody></table>

<h2>العقار</h2>
<table><tbody>
  <tr><th style="width:22%">الوصف</th><td>${meta.icon} ${meta.label} ${OFFER_LABEL[l.offer_type] || ""}${l.district ? ` — ${l.district}` : ""}${l.city ? `، ${l.city}` : ""}${propLine ? ` · ${propLine}` : ""}</td></tr>
  <tr><th>${land ? "رقم الصك" : "رقم الصك / الوحدة"}</th><td>${l.deed_no || "____________"}</td></tr>
  <tr><th>${rent ? "الإيجار السنوي المطلوب" : "السعر المطلوب"}</th><td>${base ? `${sar(base)} ريال` : "____________ ريال"}</td></tr>
  <tr><th>الكود المرجعي</th><td>${l.code || "—"}</td></tr>
</tbody></table>

<h2>شروط السعي</h2>
<table><tbody>
  <tr><th style="width:22%">نسبة السعي</th><td>${pct != null ? `${pct}%` : "____ %"} ${rent ? "من إيجار السنة الأولى" : "من قيمة البيع"}${est ? ` (تقديرًا ≈ ${sar(est)} ريال على السعر المطلوب)` : ""}</td></tr>
  <tr><th>يدفعه</th><td>${payerAr}</td></tr>
  <tr><th>الاستحقاق</th><td>عند إتمام الصفقة خلال مدة هذا الاتفاق أو خلال شهرين من انتهائه إذا كان الطرف الأول هو من عرّف الطرفين ببعضهما.</td></tr>
  <tr><th>المدة</th><td>من ${arDate(t.start)} إلى ${arDate(t.end)}</td></tr>
  <tr><th>الحصرية</th><td>${t.exclusive ? "<b>حصري:</b> لا يُسوَّق العقار عبر وسيط آخر خلال المدة." : "<b>غير حصري:</b> يحق للمالك التسويق عبر وسطاء آخرين، ويستحق السعي من عرّف الطرفين ببعضهما."}</td></tr>
  <tr><th>التفويض بالإعلان</th><td>يفوّض الطرف الثاني الطرفَ الأول بعرض العقار والإعلان عنه بالصور والمواصفات المذكورة، مع الالتزام بترخيص الإعلان من الهيئة العامة للعقار.</td></tr>
  ${t.note ? `<tr><th>شروط إضافية</th><td>${t.note}</td></tr>` : ""}
</tbody></table>

<div class="note">نظام الوساطة العقارية: السعي لا يزيد على 2.5% من قيمة الصفقة (وفي الإيجار من إيجار السنة الأولى) ما لم يُتفق كتابةً على غير ذلك. هذا الاتفاق ملحق تنظيمي يُثبت ما اتُّفق عليه، ولا يغني عن توثيق عقد الوساطة في منصة الهيئة العامة للعقار. صدر عبر وثيق بتاريخ ${arDate(today())}.</div>
<div class="sign"><div>الطرف الأول (المسوّق): ${who}<br><br>التوقيع: ________________</div><div>الطرف الثاني (المالك): ${l.owner_name || "____________"}<br><br>التوقيع: ________________</div></div>
${footer(issuer)}`;
  return SHELL(`اتفاق سعي ${l.code || ""} — ${who}`, body, markOf(issuer));
}

// ============================================================
// سجل المصروفات المجمّع — كل العقارات في تقرير واحد
//
// صاحب المكتب كان يفتح كل عقار ليرى مصروفاته، فلا تتكوّن عنده صورة واحدة
// ولا يستطيع أن يطبع للمالك ما صُرف على عقاراته كلها. هذا التقرير يجمعها
// بفلترة على المالك والفترة والتصنيف، ويفصل بوضوح:
//   ما يُخصم من المالك · ما على المكتب · ما هو مستحق لم يُدفع بعد.
// ============================================================
export function expensesRegisterHTML(
  rows: (ExpenseRow & { property_name?: string | null; owner_name?: string | null })[],
  period: { label: string; from: string; to: string },
  issuer: Issuer = {},
  filters: { owner?: string | null; category?: string | null } = {},
) {
  if (period) period = scrub(period);   /* عنوان الفترة يُعرض في المستند */
  /* تعقيم ما يدخل المستند من نصّ مستخدم — كانت هذه الدالة تُدخله خامًا */
  filters = scrub(filters);
  rows = scrub(rows); issuer = scrub(issuer);
  const list = [...(rows || [])].sort((a, b) => String(a.spent_on).localeCompare(String(b.spent_on)));

  const billable = sumExpensesLocal(list.filter(isBillable));
  const onOffice = sumExpensesLocal(list.filter((e) => !isBillable(e)));
  const due = sumExpensesLocal(list.filter((e) => e.status === "due"));
  const total = sumExpensesLocal(list);

  // تجميع حسب العقار ثم حسب التصنيف
  const byProp: Record<string, typeof list> = {};
  list.forEach((e) => { const k = e.property_name || "—"; (byProp[k] ||= []).push(e); });
  const cats = sumByCategory(list as ExpenseRow[]);

  const inner = `
${header("سجل المصروفات", filters.owner ? `مالك: ${filters.owner}` : "كل العقارات", issuer)}
<h1>سجل المصروفات — ${period.label}</h1>
<div class="sub">من ${arDateH(period.from)} إلى ${arDateH(period.to)}${filters.owner ? ` · المالك: ${filters.owner}` : ""}${filters.category ? ` · التصنيف: ${catLabel(filters.category)}` : ""} · ${countAr(list.length, "قيد")}</div>

<div class="tot">
  <div><div class="v">${sar(total)}</div><div class="l">إجمالي المصروفات (ريال)</div></div>
  <div><div class="v r">${sar(billable)}</div><div class="l">تُخصم من المالك</div></div>
  <div><div class="v">${sar(onOffice)}</div><div class="l">على المكتب</div></div>
  ${due > 0 ? `<div><div class="v u">${sar(due)}</div><div class="l">مستحقة لم تُدفع</div></div>` : ""}
</div>

${cats.length ? `
<h2>حسب التصنيف</h2>
<div class="scrollx"><table>
  <thead><tr><th>التصنيف</th><th>عدد القيود</th><th>المبلغ</th><th>النسبة</th></tr></thead>
  <tbody>
    ${cats.map((c) => `<tr><td>${c.label}</td><td>${list.filter((e) => String(e.category || "other") === c.category).length}</td><td>${sar(c.total)}</td><td>${total > 0 ? Math.round((c.total / total) * 100) : 0}%</td></tr>`).join("")}
    <tr><td><b>الإجمالي</b></td><td><b>${list.length}</b></td><td><b>${sar(total)}</b></td><td>100%</td></tr>
  </tbody>
</table></div>` : ""}

${Object.entries(byProp).map(([name, items]) => `
<h2 style="margin-top:18px">${name} — ${sar(sumExpensesLocal(items))} ريال</h2>
<div class="scrollx"><table class="wd">
  <thead><tr><th>التاريخ</th><th>الوحدة</th><th>التصنيف</th><th style="width:33%">المورّد والبيان</th><th>المبلغ</th><th style="width:15%">على من</th><th>الحالة</th></tr></thead>
  <tbody>
    ${items.map((e) => `<tr>
      <td>${arDate(e.spent_on)}</td>
      <td>${e.unit || "—"}</td>
      <td>${catLabel(e.category)}</td>
      <td>${`${e.vendor || ""}${e.invoice_no || e.note ? `<div style="font-size:.72rem;color:#5C6B67;line-height:1.5">${[e.invoice_no ? `فاتورة <bdi>${e.invoice_no}</bdi>` : "", e.note ? escH(e.note) : ""].filter(Boolean).join(" · ")}</div>` : ""}` || "—"}</td>
      <td><b>${sar(e.amount)}</b></td>
      <td>${isBillable(e) ? "المالك" : "<span style='color:#5C6B67'>المكتب</span>"}${e.paid_by ? `<div style="font-size:.65rem;color:#5C6B67">${PAID_BY[String(e.paid_by)] || ""}</div>` : ""}</td>
      <td>${e.status === "due" ? '<span class="pill u">مستحقة</span>' : '<span class="pill p">مدفوعة</span>'}</td>
    </tr>`).join("")}
    <tr><td colspan="4"><b>مجموع ${name}</b></td><td colspan="3"><b>${sar(sumExpensesLocal(items))} ريال</b></td></tr>
  </tbody>
</table></div>`).join("")}

<div class="note">
  «تُخصم من المالك» تدخل في حساب صافيه في تقرير المالك، و«على المكتب» لا تدخل.
  والمستحقة غير المدفوعة معروضة للعلم ولا تُعدّ نقدًا خارجًا بعد.
  سجل استرشادي صادر آليًّا بتاريخ ${arDate(today())}.
</div>`;
  return SHELL(`سجل المصروفات — ${period.label}`, inner + footer(issuer), markOf(issuer));
}

// ============================================================
// حسابات المكتب — دخل المكتب ومصروفاته وصافيه في فترة (27 ديسمبر 2026)
//
// كان زر الطباعة يطبع شاشة التطبيق نفسها. الأرقام كلها من ledgerSummary كما
// تعرضها الشاشة، ولا يُعاد حسابها هنا.
// ============================================================
export function officeLedgerHTML(
  sum: LedgerSummary, period: { label: string; from: string; to: string }, issuer: Issuer = {},
  o: { only?: "income" | "expense" | null } = {},
) {
  sum = scrub(sum); period = scrub(period); issuer = scrub(issuer);
  const only = o.only || null;
  const money = (n: number) => `${n < 0 ? "−" : ""}${sar(Math.abs(n))}`;
  /* رسالة تحويل ملصقة كاملة تبلغ 1000 حرف: السجل يكتفي بأولها، ونصّها الكامل في السند */
  const short = (v?: string | null) => {
    const x = unesc(v).replace(/\s+/g, " ").trim();
    return escH(x.length > 110 ? x.slice(0, 110).trim() + "…" : x);
  };
  const part = (kind: "income" | "expense") => {
    const income = kind === "income";
    const rows = sum.lines.filter((l) => l.kind === kind)
      .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const total = income ? sum.income.total : sum.expense.total;
    const title = income ? "الدخل" : "المصروفات";
    if (!rows.length) return `<h2>${title}</h2><p class="sub">لا ${income ? "دخل مسجَّل" : "مصروفات مسجَّلة"} في هذه الفترة.</p>`;
    return `
<h2>تفصيل ${title} (${countAr(rows.length, "قيد", true)})</h2>
<div class="scrollx"><table class="lg-rows wd"><thead><tr><th>التاريخ</th><th>البيان</th><th>${income ? "من" : "إلى"}</th><th>رقم السند</th><th>المبلغ</th></tr></thead><tbody>
${rows.map((l) => `<tr>
<td>${l.date ? arDate(l.date) : "الفترة كلها"}</td>
<td><b>${l.label}</b>${l.property ? `<div class="lg-n">${l.property}${l.unit ? ` · وحدة ${l.unit}` : ""}</div>` : ""}${l.note ? `<div class="lg-n">${short(l.note)}</div>` : ""}${l.reference ? `<div class="lg-n">مرجع: <bdi>${l.reference}</bdi></div>` : ""}</td>
<td>${l.party || "—"}</td>
<td><bdi>${l.docNo || "—"}</bdi></td>
<td>${sar(l.amount)}</td></tr>`).join("")}
<tr class="lg-sum"><td colspan="4">إجمالي ${title}</td><td>${sar(total)}</td></tr>
</tbody></table></div>`;
  };
  const catBox = (kind: "income" | "expense") => {
    const x = kind === "income" ? sum.income : sum.expense;
    return `<div class="box"><h3>${kind === "income" ? "الدخل" : "المصروفات"} حسب النوع</h3>${x.byCat.length
      ? x.byCat.map((c) => `<div class="r"><span>${c.label}</span><span>${sar(c.total)}${x.total > 0 ? ` <span class="lg-n">(${Math.round((c.total / x.total) * 100)}%)</span>` : ""}</span></div>`).join("")
      : `<div class="r"><span>لا قيود في هذه الفترة</span><span></span></div>`}</div>`;
  };
  const title = only === "income" ? "دخل المكتب" : only === "expense" ? "مصروفات المكتب" : "حسابات المكتب";
  const notes = [
    only !== "expense" && sum.income.fees > 0 ? "أتعاب الإدارة محتسبة من المبالغ المحصَّلة في الفترة حسب أتعاب كل عقار." : "",
    only !== "expense" && sum.income.feeVat > 0 ? `ضريبة القيمة المضافة على الأتعاب ${sar(sum.income.feeVat)} ريال، وهي غير داخلة في الدخل أعلاه.` : "",
    only !== "expense" && sum.feeDoubleRisk ? `للمراجعة: أتعاب مسجَّلة يدويًّا على ${sum.feeDoubleProps.join("، ")} قد تكون محتسبة تلقائيًّا أيضًا.` : "",
    only !== "income" && sum.advances > 0 ? `سلف دفعها المكتب عن الملّاك ${sar(sum.advances)} ريال، تُستردّ منهم ولا تدخل في المصروفات.` : "",
    "سجل داخلي للمكتب، لا يظهر في كشوف الملّاك.",
  ].filter(Boolean);
  const inner = `
<style>
.lg-rows td:last-child,.lg-rows th:last-child{text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}
.lg-rows{table-layout:fixed}.lg-rows th:nth-child(1){width:17%}.lg-rows th:nth-child(3){width:20%}.lg-rows th:nth-child(4){width:12%}.lg-rows th:nth-child(5){width:12%}
.lg-rows td{vertical-align:top;overflow-wrap:anywhere}.lg-rows td:last-child{font-weight:700}
.lg-n{font-size:.72rem;color:#5C6B67;overflow-wrap:anywhere;line-height:1.5}
.lg-sum td{font-weight:700;background:#F3EEE2;border-top:2px solid #E4DDCD}
.lg-sum{break-before:avoid;page-break-before:avoid}
</style>
${header(title, period.label, issuer)}
<h1>${title} — ${period.label}</h1>
<div class="sub">من ${arDate(period.from)} إلى ${arDate(period.to)}</div>
${only ? "" : `<div class="tot">
  <div><div class="v g">${sar(sum.income.total)}</div><div class="l">الدخل (ريال)</div></div>
  <div><div class="v r">${sar(sum.expense.total)}</div><div class="l">المصروفات (ريال)</div></div>
  <div><div class="v${sum.net < 0 ? " r" : ""}">${money(sum.net)}</div><div class="l">صافي المكتب (ريال)</div></div>
</div>`}
${only ? catBox(only) : `<div class="grid">${catBox("income")}${catBox("expense")}</div>`}
${only === "expense" ? "" : part("income")}
${only === "income" ? "" : part("expense")}
<div class="note">${notes.join("<br>")}</div>`;
  return SHELL(`${title} — ${period.label}`, inner + footer(issuer), markOf(issuer));
}

/** سجل العمليات مطبوعًا: ما هو معروض على الشاشة الآن بتصفيته (28 ديسمبر 2026) */
export type ActivityDocRow = { day: string; time: string; title: string; who: string; place: string; by: string; amount: number | null; extra: string[]; changes: { label: string; from: string; to: string }[]; undo: boolean };
export function activityLogHTML(rows: ActivityDocRow[], scope: string, issuer: Issuer = {}, o: { totals?: { count: number; received: number; spent: number }; partial?: boolean; max?: number } = {}) {
  rows = scrub(rows); scope = scrub(scope); issuer = scrub(issuer);
  const max = o.max || 1500, list = rows.slice(0, max);
  let day = "";
  const body = list.map((r) => {
    const head = r.day !== day ? `<tr class="al-d"><td colspan="4">${(day = r.day)}</td></tr>` : "";
    return `${head}<tr${r.undo ? ' class="al-u"' : ""}><td>${r.time}</td>
<td><b>${r.title}</b><div>${r.who}${r.place ? ` <span class="al-n">· ${r.place}</span>` : ""}</div>${r.changes.map((c) => `<div class="al-n">${c.label}: <bdi>${c.from}</bdi> ← <b><bdi>${c.to}</bdi></b></div>`).join("")}${r.extra.length ? `<div class="al-n">${r.extra.map((x) => `<bdi>${x.length > 140 ? `${x.slice(0, 140)}…` : x}</bdi>`).join(" · ")}</div>` : ""}</td>
<td>${r.by}</td><td>${r.amount ? `<bdi dir="ltr">${r.amount < 0 ? "−" : ""}${sar(Math.abs(r.amount))}</bdi>` : "—"}</td></tr>`;
  }).join("");
  const inner = `
<style>
.al{table-layout:fixed}.al th:nth-child(1){width:13%}.al th:nth-child(3){width:22%}.al th:nth-child(4){width:14%}
.al td{vertical-align:top;overflow-wrap:anywhere}.al td:last-child,.al th:last-child{text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}
.al tr{break-inside:avoid;page-break-inside:avoid}.al-n{font-size:.74rem;color:#5C6B67;line-height:1.55}
.al-d td{background:#F3EEE2;font-weight:700;font-size:.8rem;text-align:right!important}.al-d{break-after:avoid;page-break-after:avoid}.al-u td{background:#FBE9E7}
</style>
${header("سجل العمليات", scope, issuer)}
<h1>سجل العمليات</h1>
<div class="sub">${scope}</div>
${o.totals ? `<div class="tot"><div><div class="v">${o.totals.count}</div><div class="l">عدد العمليات</div></div><div><div class="v g">${sar(o.totals.received)}</div><div class="l">المحصَّل (ريال)</div></div><div><div class="v r">${sar(o.totals.spent)}</div><div class="l">مصروفات العقارات (ريال)</div></div></div>` : ""}
<div class="scrollx"><table class="al wd"><thead><tr><th>الوقت</th><th>العملية</th><th>بواسطة</th><th>المبلغ</th></tr></thead><tbody>${body}</tbody></table></div>
<div class="note">الوقت بتوقيت السعودية. الصفوف الملوّنة حذف أو تراجع.${rows.length > max ? `<br>طُبعت أحدث ${max} عملية من ${rows.length}. اختر مدة أقصر لطباعة الباقي.` : ""}${o.partial ? "<br>هذه أحدث العمليات، وقد توجد أقدم منها لم تُطبع." : ""}</div>`;
  return SHELL("سجل العمليات", inner + footer(issuer), markOf(issuer));
}

/** مجموع بسيط بلا فلترة — داخلي لهذا التقرير */
function sumExpensesLocal(rows: ExpenseRow[]): number {
  return Math.round((rows || []).reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100;
}

// ============================================================
// كشف التحصيل — على نمط الكشف الذي يعدّه المكتب بيده
//
// المكتب كان يكتبه في إكسل: صفٌّ لكل دفعة عبر كل العمائر، ثم المصروفات،
// ثم صافي الدخل. وهو مختلف عن كشوفنا: تلك تعرض حالة العقد، وهذا يعرض
// حركة النقد في فترة.
//
// حافظتُ على ترتيب أعمدته كما هي — لأن المكتب يقرأها بعينه من سنوات،
// وتغيير الترتيب يجعله يعيد التعلّم بلا سبب.
// ============================================================

export type CollectionRow = {
  property: string;
  unit?: string | null;
  tenant?: string | null;
  paid_on: string;
  amount: number;
  /** «القسط الأول» · «جزء من القسط الثاني باقي 2,500» */
  statement?: string | null;
  /** رقم عقد إيجار، أو «ورقي» حين لا يوجد */
  contract_no?: string | null;
  calendar?: string | null;
  /** (v107) 'owner' = استلمها المالك مباشرة ولم تدخل المكتب */
  received_by?: string | null;
};

export function collectionStatementHTML(
  rows: CollectionRow[],
  expenses: { note?: string | null; category?: string | null; amount: number; spent_on?: string | null; property?: string | null; unit?: string | null }[],
  period: { label: string; from: string; to: string },
  issuer: any,
  opts?: { title?: string; feePct?: number | null;
    /** الصافي بمعادلة تقرير المالك (lib/collection) — بدونه يبقى «المسجَّل − المصروفات» */
    fin?: { gross: number; vat: number; collected: number; expenses: number; fee: number; feeVat: number; net: number; ownerPaid: number; feePcts: number[]; direct?: number; byOwner?: { owner: string; value: number }[] } },
) {
  if (period) period = scrub(period);   /* عنوان الفترة يُعرض في المستند */
  /* تعقيم ما يدخل المستند من نصّ مستخدم — كانت هذه الدالة تُدخله خامًا */
  rows = scrub(rows); expenses = scrub(expenses); issuer = scrub(issuer);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  /* (30 سبتمبر 2026) esc بعد scrub كان يُهرِّب مرتين («أ &amp;amp; ب») — escH لا يُكرِّر */
  const esc = (v: any) => escH(v);
  const sorted = [...(rows || [])].sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on)));
  const collected = round2(sorted.reduce((a, x) => a + (Number(x.amount) || 0), 0));
  const direct = directToOwnerOf(sorted as any[]);
  const exp = (expenses || []).filter((e) => Number(e.amount) > 0);
  const expTotal = round2(exp.reduce((a, x) => a + (Number(x.amount) || 0), 0));
  const F = opts?.fin;
  const net = F ? F.net : round2(collected - expTotal);

  /* التاريخ بالتقويمين: المكتب يكتب الهجري، والمحاسب يحتاج الميلادي */
  const both = (iso: string, cal?: string | null) => {
    if (!iso) return "—";
    return String(cal) === "hijri"
      ? `${hijriText(iso)}<div style="font-size:.62rem;color:#5C6B67">${arDate(iso)}</div>`
      : `${arDate(iso)}<div style="font-size:.62rem;color:#5C6B67">${hijriText(iso)}</div>`;
  };

  const inner = `
${header(esc(opts?.title || "كشف حساب لعمائر المكتب"), esc(period.label), issuer)}

<div class="sub" style="margin-bottom:14px">
  تاريخ التحصيل من <b>${arDate(period.from)}</b> إلى <b>${arDate(period.to)}</b>
  · ${sorted.length ? `${countAr(sorted.length, "عملية")} تحصيل` : "لا عمليات تحصيل"}
</div>

${sorted.length ? `<div class="scrollx"><table>
  <thead><tr>
    <th>عمارة</th><th>رقم الوحدة</th><th>اسم المستأجر</th>
    <th>تاريخ السداد</th><th>البيان</th><th>المبلغ</th><th>رقم العقد</th>
  </tr></thead>
  <tbody>
    ${sorted.map((x) => `<tr>
      <td>${esc(x.property || "—")}</td>
      <td>${esc(String(x.unit ?? "—"))}</td>
      <td>${esc(x.tenant || "—")}</td>
      <td>${both(x.paid_on, x.calendar)}</td>
      <td>${esc(x.statement || "—")}${x.received_by === "owner" ? ` <span style="font-size:.7rem;color:#9A4B00">— استلمها المالك مباشرة</span>` : ""}</td>
      <td><b>${sar(Number(x.amount) || 0)}</b></td>
      <td style="font-size:.7rem">${esc(x.contract_no || "ورقي")}</td>
    </tr>`).join("")}
    <tr style="background:#F6F2E8">
      <td colspan="5"><b>إجمالي المحصَّل</b></td>
      <td><b>${sar(collected)}</b></td><td>—</td>
    </tr>
    ${direct > 0.005 ? `<tr><td colspan="5">منها استلمها المالك مباشرة — لم تدخل المكتب</td><td>${sar(direct)}</td><td>—</td></tr>
    <tr style="background:#F6F2E8"><td colspan="5"><b>ما دخل المكتب فعلًا</b></td><td><b>${sar(round2(collected - direct))}</b></td><td>—</td></tr>` : ""}
  </tbody>
</table></div>` : `<div class="sub">لم تُسجَّل عمليات تحصيل في هذه الفترة.</div>`}

<h2>كشف مصروفات</h2>
<div class="scrollx"><table>
  <thead><tr><th>التاريخ</th><th>العقار</th><th>البيان</th><th>المبلغ</th></tr></thead>
  <tbody>
    ${exp.length ? exp.map((e) => `<tr>
      <td>${e.spent_on ? arDate(e.spent_on) : "—"}</td>
      <td>${esc(e.property || "—")}${e.unit ? ` · ${esc(unitTitle("وحدة", e.unit, "plain"))}` : ""}</td>
      <td>${esc(e.note || catLabel(e.category || "other"))}</td>
      <td><b>${sar(Number(e.amount) || 0)}</b></td>
    </tr>`).join("") : `<tr><td colspan="3">لا مصروفات في الفترة</td><td>0</td></tr>`}
    <tr style="background:#F6F2E8"><td colspan="3"><b>إجمالي المصروفات</b></td><td><b>${sar(expTotal)}</b></td></tr>
  </tbody>
</table></div>

${F ? `<div class="box" style="display:block;width:auto;margin-top:16px">
  ${F.vat > 0 ? `<div class="r"><span>إجمالي المقبوض</span><span>${sar(F.gross)}</span></div>
  <div class="r"><span>(−) ضريبة القيمة المضافة المحصَّلة <span style="font-size:.72rem;color:#5C6B67">(تُورَّد للهيئة)</span></span><span>${sar(F.vat)}</span></div>` : ""}
  <div class="r"><span>${F.vat > 0 ? "صافي إيراد المالك من الإيجار" : "المحصَّل خلال الفترة"}</span><span>${sar(F.collected)}</span></div>
  <div class="r"><span>(−) المصروفات على المالك</span><span>${sar(F.expenses)}</span></div>
  ${F.fee > 0 ? `<div class="r"><span>(−) أتعاب الإدارة${F.feePcts.length === 1 ? ` (${F.feePcts[0]}%)` : ""}</span><span>${sar(F.fee)}</span></div>` : ""}
  ${F.feeVat > 0 ? `<div class="r"><span>(−) ضريبة على أتعاب الإدارة</span><span>${sar(F.feeVat)}</span></div>` : ""}
</div>` : ""}
<div class="box dk" style="display:block;width:auto;margin-top:${F ? 8 : 16}px;background:#0E3A37;color:#EAF1EE;border:0">
  <div class="r" style="border:0">
    <span style="font-size:1rem">${F ? "صافي المالك" : "صافي الدخل"}</span>
    <span style="font-size:1.35rem;font-weight:800;color:#E7C877">${sar(net)} ريال</span>
  </div>
  ${(() => { if (!F) return ""; const tr = ownerTransferOf(net, F.ownerPaid, F.direct || 0);
    /* (تدقيق الجزء 2 #7) أكثر من مالك: لا رقم مقاصّة واحد باسم «المالك» — سطر لكل مالك */
    const many = (F.byOwner || []).length > 1;
    if (many) return `<div class="r" style="border:0"><span>صافي المستحق لكل الملاك <span style="font-size:.72rem;opacity:.8">(مقاصّة بين ملّاك مختلفين — التفصيل أدناه)</span></span><span style="font-weight:800;color:#E7C877">${sar(Math.round(((F.byOwner || []).reduce((a: number, o: any) => a + o.value, 0)) * 100) / 100)} ريال</span></div>`
      + (F.byOwner || []).filter((o: any) => Math.abs(o.value) > 0.005).map((o: any) => `<div class="r" style="border:0;font-size:.85rem"><span>• ${esc(o.owner)}: ${o.value >= 0 ? "المستحق تحويله له" : "المستحق للمكتب منه"}</span><span>${sar(Math.abs(o.value))} ريال</span></div>`).join("");
    return tr.show ? `<div class="r" style="border:0"><span>${tr.label} <span style="font-size:.72rem;opacity:.8">(${[F.ownerPaid > 0.005 ? `+ ${sar(F.ownerPaid)} مصروفات دفعها بنفسه` : "", (F.direct || 0) > 0.005 ? `− ${sar(F.direct || 0)} استلمها مباشرة` : ""].filter(Boolean).join(" · ")})</span></span>
    <span style="font-weight:800;color:#E7C877">${sar(tr.abs)} ريال</span></div>` : ""; })()}
</div>

<div class="note">
  ${F ? "صافي المالك بالمعادلة نفسها في تقرير المالك: المقبوض − ضريبة الهيئة − المصروفات على المالك − أتعاب الإدارة."
      : `صافي الدخل = إجمالي المحصَّل (${sar(collected)}) − إجمالي المصروفات (${sar(expTotal)}).`}
  والمبالغ من الدفعات المسجَّلة في وثيق بتاريخ استلامها.
</div>
`;
  return SHELL(`كشف حساب لعمائر المكتب — ${esc(period.label)}`, inner + footer(issuer), markOf(issuer));
}

/**
 * أقساط الإيجار المسجَّلة لكل ساكن في مدته الحالية — لملاحظة الرصيد الافتتاحي
 * في تقرير المالك. تُمرَّر دفعات العقار كلها (لا دفعات الفترة) مع وحداته.
 * المقارنة نصّية: PostgREST يُرجع الطوابع بصيغة واحدة، فتبقى دقة الميكروثانية.
 */
/**
 * (24 نوفمبر 2026) مطابقة التحصيل لكل ساكن — ورقة في التصدير يطلبها المحاسب:
 *   المسدَّد حسب العقد = الدفعات المسدَّدة × القسط + الجزئي
 *   المستلم بسندات      = أقساط الإيجار المسجّلة في مدته (termRentPaidOf)
 *   رصيد افتتاحي        = الفرق إن كان موجبًا (سُدّد قبل التسجيل في المنصة)
 *   مستلم يزيد          = الفرق إن كان سالبًا — يستحق المراجعة (تعديل يدوي للعدّاد غالبًا)
 * المبالغ قبل الضريبة كما في «قيمة الدفعة»، مثل تقرير المالك.
 */
export function collectionRecon(
  tenants: { id: string; rent_amount?: number | string | null; paid_periods?: number | null; partial_amount?: number | string | null; term_started_at?: string | null }[],
  payments: { tenant_id?: string | null; amount: number | string; applies_to?: string | null; created_at?: string | null }[],
): Record<string, { counted: number; received: number; opening: number; excess: number }> {
  const got = termRentPaidOf(tenants, payments);
  const out: Record<string, { counted: number; received: number; opening: number; excess: number }> = {};
  for (const t of tenants || []) {
    const counted = paidValue(t as any);
    const received = got[t.id] || 0;
    const d = Math.round((counted - received) * 100) / 100;
    out[t.id] = { counted, received, opening: d > 0.5 ? d : 0, excess: d < -0.5 ? -d : 0 };
  }
  return out;
}

export function termRentPaidOf(
  tenants: { id: string; term_started_at?: string | null }[],
  payments: { tenant_id?: string | null; amount: number | string; applies_to?: string | null; created_at?: string | null }[],
): Record<string, number> {
  const since: Record<string, string | null> = {};
  for (const t of tenants || []) {
    const v = t.term_started_at ? String(t.term_started_at) : null;
    since[t.id] = v && !/infinity/.test(v) ? v : null;
  }
  const out: Record<string, number> = {};
  for (const x of payments || []) {
    if (!x.tenant_id || !(x.tenant_id in since)) continue;
    if ((x.applies_to || "rent") !== "rent") continue;          // سداد الديون ليس قسطًا
    const b = since[x.tenant_id];
    if (b && String(x.created_at || "") < b) continue;          // دفعات مدة سابقة
    out[x.tenant_id] = Math.round(((out[x.tenant_id] || 0) + (Number(x.amount) || 0)) * 100) / 100;
  }
  return out;
}

// ============================================================
// محاضر الجمعية لبوابة الملاك (30 سبتمبر 2026)
// HTML دلالي بسيط يمرّ على منقّي البوابة كما هو (h2 · p · b · table):
// بلا ترويسة ولا تذييل ولا جداول توقيع ولا أنماط — المالك يقرأ ويعتمد من جواله.
// ============================================================
type MinutesInput = {
  meeting_date?: string; place?: string; mode?: string; attendees?: number | string; total_units?: number | string;
  president?: string; manager?: string; fee?: number | string; due_day?: string; bank?: string;
  year?: number | string; annual_budget?: number | string; collected?: number | string; spent?: number | string;
  fund_balance?: number | string; notes?: string;
  fee_period?: string; fee_basis?: string; attendance?: HoaAttendance[]; round?: number; approved?: boolean[];
};
const pEsc = (v: any) => escH(unesc(String(v ?? "")));
const decidedPlain = (q: HoaQuorum, text: string, ticked?: boolean) =>
  q.met === true && ticked ? text : q.met === false ? "لم يُتّخذ قرار — النصاب غير مكتمل" : "يُدوَّن بعد التصويت";
function portalMinutes(kind: "founding" | "renewal", a: AssociationDoc, d: MinutesInput): { title: string; html: string; draft: boolean } {
  const units = Number(d.total_units) || Number(a.units) || (a.owners || []).length || 0;
  const q = hoaQuorum({ attendance: d.attendance, attendees: d.attendees as any, total_units: units, round: d.round,
    first_pct: a.quorum_first_pct, second_pct: a.quorum_second_pct });
  const ap1 = (n: number) => !!(d.approved || [])[n];
  const draft = !(q.met === true && (d.approved || []).some(Boolean));
  const ap = { fee_period: d.fee_period || a.fee_period };
  const fee = Number(d.fee) || Number(a.fee) || 0;
  const share = (d.fee_basis || a.fee_basis) === "share";
  const feeTxt = share ? `توزيع رسوم الاشتراك حسب حصة كل وحدة، وتُستحق ${perWord(ap)}`
    : fee ? `الاشتراك ${sar(fee)} ريال لكل وحدة ${perWord(ap)}` : "";
  const nextYear = Number(d.year) || Number(today().slice(0, 4)) + (kind === "renewal" ? 1 : 0);
  const items: [string, string][] = kind === "founding" ? [
    ["تأسيس جمعية الملاك واعتماد نظامها الأساسي", decidedPlain(q, "الموافقة على التأسيس واعتماد النظام الأساسي", ap1(1))],
    ["انتخاب رئيس الجمعية", decidedPlain(q, d.president ? `انتخاب ${pEsc(d.president)} رئيسًا للجمعية` : "يُدوَّن بعد التصويت", ap1(2))],
    ["تعيين مدير العقار", decidedPlain(q, d.manager ? `تعيين ${pEsc(d.manager)} مديرًا للعقار` : "يُدوَّن بعد التصويت", ap1(3))],
    [`اعتماد الموازنة التقديرية${d.year ? ` لعام ${pEsc(d.year)}` : ""}`, decidedPlain(q, d.annual_budget ? `اعتماد موازنة بإجمالي ${sar(Number(d.annual_budget))} ريال سنويًّا` : "يُدوَّن بعد التصويت", ap1(4))],
    ["تحديد اشتراك الصيانة", decidedPlain(q, feeTxt || "يُدوَّن بعد التصويت", ap1(5))],
    ["فتح الحساب البنكي للجمعية", decidedPlain(q, d.bank ? `تفويض الإدارة بفتح حساب لدى ${pEsc(d.bank)}` : "تفويض الإدارة بفتح حساب بنكي باسم الجمعية", ap1(6))],
    ["التسجيل في منصة «ملاك»", decidedPlain(q, "تفويض رئيس الجمعية بإتمام التسجيل", ap1(7))],
  ] : [
    ["تقرير أعمال الجمعية عن العام المنقضي", decidedPlain(q, "استُعرض التقرير وصودق عليه", ap1(1))],
    ["الموقف المالي", decidedPlain(q, "صودق على الموقف المالي", ap1(2))],
    [`اعتماد الموازنة التقديرية لعام ${nextYear}`, decidedPlain(q, d.annual_budget ? `اعتماد موازنة بإجمالي ${sar(Number(d.annual_budget))} ريال سنويًّا (الموازنة المعروضة)` : "اعتماد الموازنة التقديرية المعروضة", ap1(3))],
    [`اشتراك الصيانة لعام ${nextYear}`, decidedPlain(q, feeTxt || "يُدوَّن بعد التصويت", ap1(4))],
    ["مدير العقار", decidedPlain(q, d.manager ? `تجديد تعيين ${pEsc(d.manager)} مديرًا للعقار` : "يُدوَّن بعد التصويت", ap1(5))],
    ["قرار رسوم الاشتراك في منصة «ملاك»", decidedPlain(q, "تفويض الرئيس ومدير العقار بإنشاء القرار وطرحه للتصويت", ap1(6))],
    ...(d.notes ? [["بنود إضافية", decidedPlain(q, pEsc(d.notes), ap1(7))] as [string, string]] : []),
  ];
  const base = kind === "founding" ? "محضر الجمعية العمومية التأسيسية" : "محضر اجتماع الجمعية العمومية السنوي";
  const title = draft ? `مشروع محضر — للاطلاع والاعتماد: ${base.replace(/^محضر /, "")}` : base;
  const pct = q.pct === null || q.basis === "none" ? "—" : `${q.pct.toLocaleString("en-US", { maximumFractionDigits: 2 })}٪`;
  const qTxt = q.met === true ? `النصاب متحقق (${pct}${q.basis === "shares" ? " من الحصص" : ""})`
    : q.met === false ? `النصاب غير متحقق (${pct}) — لم يُتّخذ أي قرار`
    : `يُحتسب النصاب عند الانعقاد — المطلوب ${q.round === 2 && !q.threshold ? "أي عدد في الاجتماع الثاني" : `${q.threshold}٪ من الحصص`} حسب النظام الأساسي للجمعية`;
  const reg = [a.mullak_reg_no ? `رقم التسجيل في «ملاك»: ${pEsc(a.mullak_reg_no)}` : "", a.unified_no ? `الرقم الموحّد: ${pEsc(a.unified_no)}` : ""].filter(Boolean).join(" · ");
  const html = [
    `<h2>${pEsc(title)} — ${pEsc(a.name)}</h2>`,
    reg ? `<p>${reg}</p>` : "",
    `<p><b>التاريخ:</b> ${arDate(d.meeting_date || today())}${hijriText(String(d.meeting_date || today()).slice(0, 10)) ? ` (${hijriText(String(d.meeting_date || today()).slice(0, 10))})` : ""}</p>`,
    `<p><b>طريقة الانعقاد:</b> ${pEsc(d.mode || "حضوري")}${d.place ? ` — ${pEsc(d.place)}` : ""}</p>`,
    `<p><b>الاجتماع:</b> ${q.round === 2 ? "الثاني" : "الأول"} · <b>الحضور:</b> ${q.basis === "none" ? "—" : `${q.present} من ${q.total}`} · <b>النصاب:</b> ${qTxt}</p>`,
    kind === "renewal" ? `<p><b>الموقف المالي:</b> المحصَّل ${Number(d.collected) ? sar(Number(d.collected)) + " ريال" : "—"} · المصروف ${Number(d.spent) ? sar(Number(d.spent)) + " ريال" : "—"} · رصيد الصندوق ${moneySigned(Number(d.fund_balance ?? a.fund_balance) || 0)} ريال</p>` : "",
    `<table><thead><tr><th>البند</th><th>القرار</th></tr></thead><tbody>${items.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</tbody></table>`,
    `<p>${draft ? "هذا مشروع محضر للاطلاع قبل الاجتماع أو قبل تدوين القرارات — لا يُعدّ إقرارًا لأي بند." : "تُتّخذ القرارات بموافقة ملاك ثلاثة أرباع المساحة الإجمالية للوحدات (المادة 18/6)."} نموذج استرشادي أعدّته إدارة الجمعية؛ يُطابَق مع النظام الأساسي المعتمد.</p>`,
  ].filter(Boolean).join("\n");
  return { title, html, draft };
}
export const foundingMinutesPortalHTML = (a: AssociationDoc, d: MinutesInput) => portalMinutes("founding", a, d);
export const renewalMinutesPortalHTML = (a: AssociationDoc, d: MinutesInput) => portalMinutes("renewal", a, d);

/**
 * سند صرف مصروف عقار (schema-v74 — طلب مكتب، 6 أكتوبر 2026).
 *
 * المكتب يصرف من حساب العقار لصيانة أو غيرها، ويسلّم المبلغ لشخص يكتب
 * اسمه يدويًا (مستأجر، أحد الورثة، فنّي). السند: رقم متسلسل من القاعدة،
 * المبلغ رقمًا وبالحروف، البيان، وخانتا توقيع المستلم والمكتب.
 * المصروف نفسه يبقى في المصروفات ويدخل صافي المالك كما هو.
 */
export type ExpenseVoucher = ExpenseRow & {
  voucher_no?: string | null; payee_name?: string | null; payee_ref?: string | null;
  /** (v138) تعديلات السند بنفس الرقم */
  voucher_rev?: number | null; voucher_revised_on?: string | null;
};
export function expenseVoucherHTML(e: ExpenseVoucher, p: { name: string; property_type?: string | null; owner_name?: string | null }, issuer: Issuer = {}) {
  e = scrub(e); p = scrub(p); issuer = scrub(issuer);
  const who = issuerName(issuer) || "إدارة الأملاك";
  const amount = Number(e.amount) || 0;
  const ul = unitLabel(p.property_type as any);
  const rev = Math.max(0, Number(e.voucher_rev) || 0);
  const body = `
${header("سند صرف", e.voucher_no || "—", issuer, e.spent_on)}
<h1>سند صرف${rev > 0 ? ` <span style="font-size:.6em;color:#B3261E;border:1px solid #B3261E;border-radius:6px;padding:1px 8px;vertical-align:middle">معدّل</span>` : ""}</h1>
<div class="sub">${p.name}${e.unit ? ` · ${unitTitle(ul, e.unit, "plain")}` : ""}</div>

<div class="box" style="margin-top:10px">
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${e.voucher_no || "—"}</span></div>
  ${rev > 0 ? `<div class="r"><span>حالة السند</span><span style="color:#B3261E;font-weight:700">معدّل${rev > 1 ? ` (التعديل ${rev})` : ""}${e.voucher_revised_on ? ` — ${arDateH(e.voucher_revised_on)}` : ""}<br><span style="font-weight:400;font-size:.85em;color:#555">هذه النسخة تحل محل أي نسخة سابقة بنفس الرقم</span></span></div>` : ""}
  <div class="r"><span>التاريخ</span><span>${arDateH(e.spent_on)}</span></div>
  <div class="r"><span>صُرف إلى</span><span style="font-weight:700">${e.payee_name || "—"}</span></div>
  ${e.payee_ref ? `<div class="r"><span>هوية / جوال المستلم</span><span dir="ltr">${e.payee_ref}</span></div>` : ""}
  <div class="r"><span>المبلغ</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  <div class="r"><span>البند</span><span>${catLabel(e.category)}</span></div>
  ${e.note ? `<div class="r"><span>البيان</span><span style="overflow-wrap:anywhere;white-space:pre-line">${e.note}</span></div>` : ""}
  ${e.vendor ? `<div class="r"><span>المورّد</span><span>${e.vendor}</span></div>` : ""}
  ${e.invoice_no ? `<div class="r"><span>رقم الفاتورة</span><span dir="ltr">${e.invoice_no}</span></div>` : ""}
  <div class="r"><span>مصدر الصرف</span><span>${PAID_BY[String(e.paid_by || "collections")] || PAID_BY.collections}${isBillable(e) ? (p.owner_name ? ` — يُخصم من صافي ${p.owner_name}` : " — يُخصم من صافي المالك") : " — على المكتب"}</span></div>
</div>

<div class="note">أقرّ أنا المستلم بأنني استلمت المبلغ الموضح أعلاه كاملًا للغرض المذكور في البيان.</div>

<div class="sign">
  <div>المستلم: ${e.payee_name || "________________"}<br><br>التوقيع: ________________<br><br>التاريخ: ____ / ____ / ________</div>
  <div>عن ${who}<br><br>التوقيع والختم: ________________</div>
</div>
${footer(issuer)}`;
  return SHELL(`سند صرف ${e.voucher_no || ""} — ${p.name}`, body, markOf(issuer));
}

/* ═══════════════════ سندات الأمانات (schema-v87) ═══════════════════ */
/**
 * سند قبض أمانة (TR-) أو سند صرف أمانة (TV-) — تأمين أو حصة عداد مشترك.
 * (16 نوفمبر 2026 — طلب مكتب «الأولى»). السند يقول صراحة إن المبلغ أمانة
 * وليس إيجارًا: لا يدخل المحصَّل ولا تقرير المالك ولا أتعاب المكتب.
 */
export function trustDocHTML(r: TrustRow, p: { name: string; property_type?: string | null }, issuer: Issuer = {},
  unit?: { unit?: string | null; unit_type?: string | null; name?: string | null } | null) {
  r = scrub(r); p = scrub(p); issuer = scrub(issuer); unit = unit ? scrub(unit) : null;
  const who = issuerName(issuer) || "إدارة الأملاك";
  const amount = Math.abs(Number(r.amount) || 0);
  const incoming = isTrustIn(r.kind);
  /* (v122) خصم من الضمان: ليس صرفًا لأحد — قيد تسوية يقابله سند قبض في دفتر الإيجار */
  const applied = r.kind === "deposit_applied";
  const title = trustDocTitle(r.kind);
  const ul = unitWordFor(unit?.unit_type, p.property_type);
  const unitNo = String(unit?.unit || r.unit || "").trim();
  const party = String(r.party || unit?.name || "").trim();
  const statement = applied
    ? `خُصم من مبلغ ضمان ${unitNo ? unitTitle(ul, unitNo) : ""} عند الإخلاء — سُجّل دفعة في دفتر الإيجار`
    : isDepositKind(r.kind)
    ? (incoming ? `مبلغ ضمان ${unitNo ? unitTitle(ul, unitNo) : ""} — أمانة تُردّ عند انتهاء العقد بعد خصم ما يثبت استحقاقه`
                : `استرداد مبلغ الضمان ${unitNo ? unitTitle(ul, unitNo) : ""}`)
    : (incoming ? `حصة من فاتورة عداد مشترك${r.meter ? ` رقم ${r.meter}` : ""}${r.bill_period ? ` عن ${r.bill_period}` : ""}`
                : `سداد فاتورة عداد مشترك${r.meter ? ` رقم ${r.meter}` : ""}${r.bill_period ? ` عن ${r.bill_period}` : ""}`);
  const body = `
${header(title, r.doc_no || "—", issuer, r.entry_on)}
<h1>${title}</h1>
<div class="sub">${p.name}${unitNo ? ` · ${unitTitle(ul, unitNo, "plain")}` : ""}</div>

<div class="box" style="margin-top:10px">
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${r.doc_no || "—"}</span></div>
  <div class="r"><span>التاريخ</span><span>${arDateH(r.entry_on)}</span></div>
  <div class="r"><span>${applied ? "المستأجر" : incoming ? "استلمنا من" : "صُرف إلى"}</span><span style="font-weight:700">${party || "________________"}</span></div>
  <div class="r"><span>المبلغ</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  ${applied ? "" : `<div class="r"><span>طريقة ${incoming ? "الدفع" : "الصرف"}</span><span>${methodAr(r.method)}</span></div>`}
  ${r.reference ? `<div class="r"><span>المرجع</span><span dir="ltr">${r.reference}</span></div>` : ""}
  <div class="r"><span>البيان</span><span style="overflow-wrap:anywhere">${statement}</span></div>
  ${r.note ? `<div class="r"><span>ملاحظة</span><span style="overflow-wrap:anywhere;white-space:pre-line">${r.note}</span></div>` : ""}
</div>

<div class="note">مبلغ أمانة — ليس إيجارًا ولا يُحتسب من الأجرة${isDepositKind(r.kind) ? "" : "، ويُسدَّد به المستحق لجهة الخدمة"}.</div>

<div class="sign">
  ${incoming || applied
    ? `<div>عن ${who}<br><br>التوقيع والختم: ________________</div><div>رقم السند: <span dir="ltr">${r.doc_no || "—"}</span></div>`
    : `<div>المستلم: ${party || "________________"}<br><br>التوقيع: ________________<br><br>التاريخ: ____ / ____ / ________</div><div>عن ${who}<br><br>التوقيع والختم: ________________</div>`}
</div>
${footer(issuer)}`;
  return SHELL(`${title} ${r.doc_no || ""} — ${p.name}`, body, markOf(issuer));
}

/* ═══════════════════ سند قبض دفعة إيجار (schema-v80) ═══════════════════ */
/**
 * سند قبض لدفعة إيجار مسجَّلة (14 نوفمبر 2026 — طلب مكتب «الأولى»).
 *
 * الرقم من القاعدة (RC-00001 لكل مكتب، يُمنح لحظة التسجيل — لا يُخمَّن هنا).
 * السند يحمل ما سُجِّل فعلًا: المبلغ والتاريخ والطريقة والمرجع والبيان؛
 * ولا يطبع «المتبقي الآن» لأن إعادة طباعته بعد شهر تعطي رقمًا آخر.
 * الجوهر مشترك بين مستند المكتب (SHELL) وصفحة المستأجر (إطار البوابة).
 */
export type ReceiptPayment = {
  id: string; receipt_no?: string | null; paid_on: string; amount: number; method?: string | null;
  reference?: string | null; periods_covered?: number | null; applies_to?: string | null;
  payer_name?: string | null; unit_label?: string | null; created_at?: string | null; note?: string | null;
  /** دفعة عُكست لاحقًا: يُطبع السند بختم «معكوس» لا أن يختفي */
  reversed_on?: string | null;
  /** (v107) 'owner' = سُدّدت للمالك مباشرة ولم تمرّ بالمكتب؛ السند يثبت السداد لا القبض */
  received_by?: string | null;
  /** (تدقيق الجزء 3 #3) تعديلات المبلغ بعد صدور السند (payment_edits) — تُطبع سطرًا في السند */
  amount_edits?: { from: number; to: number; at: string }[] | null;
};
export type ReceiptTenant = { name: string; unit?: string | null; unit_type?: string | null; contract_no?: string | null;
  payment_frequency?: string | null; vat_mode?: string | null; national_id?: string | null };
export type ReceiptProperty = { name: string; property_type?: string | null; city?: string | null;
  vat_enabled?: boolean | null; vat_rate?: number | null; vat_inclusive?: boolean | null };

const receiptStatement = (pay: ReceiptPayment, ul: string, unit: string, freq?: string | null) => {
  if (pay.applies_to === "carried") return "سداد متأخرات من مدة سابقة";
  if (pay.applies_to === "past_debt") return "سداد متأخرات مستأجر سابق";
  const n = Number(pay.periods_covered) || 0;
  const cov = n > 0 ? ` — ${n === 1 ? "دفعة واحدة" : n === 2 ? "دفعتان" : `${n} دفعات`}${freq ? ` (${freqLabel(freq)})` : ""}` : " — دفعة جزئية";
  return `أجرة ${unitTitle(ul, unit)}${cov}`;
};

/** جوهر السند (صفوف «r») — يُستعمل في مستند المكتب وصفحة المستأجر */
/**
 * ملاحظة الدفعة كما تُطبع في السند (17 نوفمبر 2026 — طلب مكتب «الأولى»: «يحتاج ملاحظات في سند القبض»).
 * بلا المعرّفات الداخلية التي تضيفها القاعدة لصفوف العكس/النقل، وبلا مسافات زائدة.
 */
export function receiptNoteText(note?: string | null): string {
  return String(note || "")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
    .replace(/\s*[—-]\s*$/, "")
    .replace(/[ \t]+/g, " ")
    .trim()
    .slice(0, 1000);
}

/** (تدقيق الجزء 3 #1) ضريبة السند: في «مضافة فوق الإيجار» المسجَّل هو الأساس والمستأجر دفع الضريبة فوقه —
 *  فالسند يذكر الأساس والضريبة والإجمالي المستلَم، والتفقيط على الإجمالي (كبوابة المستأجر وكشف الحساب).
 *  في «شاملة» الضريبة داخل المبلغ فيُذكر مقدارها. سداد المتأخرات السابقة شامل دائمًا (يُرحَّل شاملًا). */
export function receiptVat(pay: ReceiptPayment, t: ReceiptTenant, p: ReceiptProperty) {
  const v = vatOf(p as any, t);
  const amount = Number(pay.amount) || 0;
  if (!v.enabled || amount <= 0) return { on: false, base: amount, vat: 0, total: amount, rate: 0, onTop: false };
  const debt = !!pay.applies_to && pay.applies_to !== "rent";
  const sp = splitVat(amount, debt ? { ...v, inclusive: true } : v);
  return { on: true, base: sp.base, vat: sp.vat, total: sp.total, rate: v.rate, onTop: !v.inclusive && !debt };
}

export function receiptRowsHTML(pay: ReceiptPayment, t: ReceiptTenant, p: ReceiptProperty, who: string): string {
  const ul = unitWordFor(t.unit_type, p.property_type);
  const unit = String(pay.unit_label || t.unit || "—");
  const rv = receiptVat(pay, t, p);
  const amount = rv.total;
  return `
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${pay.receipt_no || "—"}</span></div>
  <div class="r"><span>التاريخ</span><span>${arDateH(pay.paid_on)}</span></div>
  <div class="r"><span>${pay.received_by === "owner" ? "المسدِّد" : "استلمنا من"}</span><span style="font-weight:700">${pay.payer_name || t.name}</span></div>
  ${(() => { const r = unitRowPair(ul, unit); return r ? `<div class="r"><span>${r[0]}</span><span>${r[1]} — ${p.name}</span></div>` : `<div class="r"><span>العقار</span><span>${p.name}</span></div>`; })()}
  ${t.contract_no ? `<div class="r"><span>رقم العقد</span><span dir="ltr">${t.contract_no}</span></div>` : ""}
  ${rv.onTop ? `<div class="r"><span>الإيجار</span><span>${sar(rv.base)} ريال</span></div>
  <div class="r"><span>ضريبة القيمة المضافة ${rv.rate}%</span><span>${sar(rv.vat)} ريال</span></div>` : ""}
  <div class="r"><span>${rv.onTop ? "الإجمالي المستلَم" : "المبلغ"}</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال${rv.on && !rv.onTop && rv.vat > 0 ? ` <span style="font-size:.75em;font-weight:400;color:#5C6B67">(شامل ضريبة ${sar(rv.vat)})</span>` : ""}</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  ${(pay.amount_edits || []).map((e) => `<div class="r" style="color:#9A4B00"><span>تعديل على السند</span><span>عُدّل المبلغ المسجَّل من ${sar(e.from)} إلى ${sar(e.to)} ريال بتاريخ ${arDate(String(e.at).slice(0, 10))}</span></div>`).join("")}
  <div class="r"><span>طريقة الدفع</span><span>${methodAr(pay.method)}</span></div>
  ${pay.reference ? `<div class="r"><span>المرجع</span><span dir="ltr">${pay.reference}</span></div>` : ""}
  <div class="r"><span>البيان</span><span>${receiptStatement(pay, ul, unit, t.payment_frequency)}</span></div>
  ${receiptNoteText(pay.note) ? `<div class="r"><span>ملاحظة</span><span style="overflow-wrap:anywhere;white-space:pre-line">${receiptNoteText(pay.note)}</span></div>` : ""}
  <div class="r"><span>المستلِم</span><span>${pay.received_by === "owner" ? `المالك مباشرة <span style="font-size:.78em;color:#5C6B67">(سُدّد للمالك ولم يمرّ بالمكتب — أثبته ${who})</span>` : who}</span></div>`;
}

export function receiptHTML(pay: ReceiptPayment, t: ReceiptTenant, p: ReceiptProperty, issuer: Issuer = {}) {
  pay = scrub(pay); t = scrub(t); p = scrub(p); issuer = scrub(issuer);
  const who = issuerName(issuer) || "إدارة الأملاك";
  const reversed = !!pay.reversed_on;
  const issueTime = pay.created_at ? riyadhTime(pay.created_at) : "";
  const body = `
${header(reversed ? "سند معكوس" : "سند قبض", pay.receipt_no || "—", issuer, pay.paid_on)}
${reversed ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;font-size:1.25rem;padding:10px;margin:10px 0;border-radius:10px">معكوس — أُلغيت هذه الدفعة${pay.reversed_on ? ` بتاريخ ${arDate(String(pay.reversed_on).slice(0, 10))}` : ""} ولا يُعتدّ بهذا السند</div>` : ""}
<h1>سند قبض</h1>
<div class="sub">${p.name}${t.unit ? ` · ${unitTitle(unitWordFor(t.unit_type, p.property_type), t.unit, "plain")}` : ""}</div>

<div class="box" style="margin-top:10px">${receiptRowsHTML(pay, t, p, who)}</div>

<div class="note">سند استلام مبلغ صادر عن ${who} للتوثيق بين الطرفين، ولا يُعدّ إبراءً عمّا سواه من مستحقات.${receiptVat(pay, t, p).on ? " ليس فاتورة ضريبية." : ""}</div>

<div class="sign">
  <div>عن ${who}<br><br>التوقيع والختم: ________________</div>
  <div>تاريخ التسجيل: ${arDate(pay.created_at ? riyadhDate(pay.created_at) : pay.paid_on)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""}<br><br>رقم السند: <span dir="ltr">${pay.receipt_no || "—"}</span></div>
</div>
${footer(issuer)}`;
  return SHELL(`${reversed ? "سند معكوس" : "سند قبض"} ${pay.receipt_no || ""} — ${pay.payer_name || t.name}`, body, markOf(issuer),
    receiptEnDoc(pay, t, p, issuer));
}

/**
 * سند قبض لدخل المكتب (schema-v110 — 7 ديسمبر 2026، طلب مكتب الأولى).
 * قيد دخل من «حسابات المكتب»: سعي، رسوم توثيق، أتعاب يدوية، دخل آخر — سلسلة «OR-…»
 * مستقلة عن سندات الإيجار. ليس فاتورة ضريبية (وثيق ليس نظامًا محاسبيًّا).
 */
export type OfficeReceiptEntry = {
  receipt_no?: string | null; amount: number; entry_on: string; category: string; categoryLabel: string;
  party?: string | null; note?: string | null; reference?: string | null; property?: string | null; unit?: string | null;
  created_at?: string | null;
};
export function officeReceiptHTML(e: OfficeReceiptEntry, issuer: Issuer = {}) {
  e = scrub(e); issuer = scrub(issuer);
  const who = issuerName(issuer) || "إدارة الأملاك";
  const amount = Number(e.amount) || 0;
  const no = e.receipt_no || "—";
  const where = [e.property, e.unit].filter(Boolean).join(" · ");
  const statement = `${e.categoryLabel}${where ? ` — ${where}` : ""}`;
  const issueTime = e.created_at ? riyadhTime(e.created_at) : "";
  const body = `
${header("سند قبض", no, issuer, e.entry_on)}
<h1>سند قبض</h1>
<div class="sub">${e.categoryLabel}</div>

<div class="box" style="margin-top:10px">
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${no}</span></div>
  <div class="r"><span>التاريخ</span><span>${arDateH(e.entry_on)}</span></div>
  <div class="r"><span>استلمنا من</span><span style="font-weight:700">${e.party || "—"}</span></div>
  <div class="r"><span>المبلغ</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  <div class="r"><span>البيان</span><span>${statement}</span></div>
  ${e.reference ? `<div class="r"><span>المرجع</span><span dir="ltr">${e.reference}</span></div>` : ""}
  ${e.note ? `<div class="r"><span>ملاحظة</span><span style="overflow-wrap:anywhere;white-space:pre-line">${e.note}</span></div>` : ""}
  <div class="r"><span>المستلِم</span><span>${who}</span></div>
</div>

<div class="note">سند استلام مبلغ صادر عن ${who} للتوثيق بين الطرفين. ليس فاتورة ضريبية، ولا يُعدّ إبراءً عمّا سواه من مستحقات.</div>

<div class="sign">
  <div>عن ${who}<br><br>التوقيع والختم: ________________</div>
  <div>تاريخ التسجيل: ${arDate(e.created_at ? riyadhDate(e.created_at) : e.entry_on)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""}<br><br>رقم السند: <span dir="ltr">${no}</span></div>
</div>
${footer(issuer)}`;
  return SHELL(`سند قبض ${e.receipt_no || ""} — ${e.party || e.categoryLabel}`, body, markOf(issuer));
}

/**
 * سند صرف لمصروف المكتب (schema-v111 — 8 ديسمبر 2026، طلب مكتب الأولى).
 * قيد مصروف من «حسابات المكتب» (إيجار المكتب، رواتب، اشتراكات…) — سلسلة «OV-…»
 * مستقلة عن صرف العقار «PV-». المكتب يدفع من ماله لا من مال المالك.
 */
export type OfficeVoucherEntry = Omit<OfficeReceiptEntry, "receipt_no"> & { voucher_no?: string | null };
export function officeVoucherHTML(e: OfficeVoucherEntry, issuer: Issuer = {}) {
  e = scrub(e); issuer = scrub(issuer);
  const who = issuerName(issuer) || "إدارة الأملاك";
  const amount = Number(e.amount) || 0;
  const no = e.voucher_no || "—";
  const where = [e.property, e.unit].filter(Boolean).join(" · ");
  const statement = `${e.categoryLabel}${where ? ` — ${where}` : ""}`;
  const issueTime = e.created_at ? riyadhTime(e.created_at) : "";
  const body = `
${header("سند صرف", no, issuer, e.entry_on)}
<h1>سند صرف</h1>
<div class="sub">${e.categoryLabel}</div>

<div class="box" style="margin-top:10px">
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${no}</span></div>
  <div class="r"><span>التاريخ</span><span>${arDateH(e.entry_on)}</span></div>
  <div class="r"><span>صُرف إلى</span><span style="font-weight:700">${e.party || "—"}</span></div>
  <div class="r"><span>المبلغ</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  <div class="r"><span>البيان</span><span>${statement}</span></div>
  ${e.reference ? `<div class="r"><span>المرجع</span><span dir="ltr">${e.reference}</span></div>` : ""}
  ${e.note ? `<div class="r"><span>ملاحظة</span><span style="overflow-wrap:anywhere;white-space:pre-line">${e.note}</span></div>` : ""}
  <div class="r"><span>مصدر الصرف</span><span>${who} — من حساب المكتب</span></div>
</div>

<div class="note">سند صرف مبلغ من ${who} للتوثيق بين الطرفين. ليس فاتورة ضريبية.</div>

<div class="sign">
  <div>توقيع المستلم: ________________<br><br>الاسم: ${e.party || "________________"}</div>
  <div>عن ${who}<br><br>التوقيع والختم: ________________</div>
</div>
<div class="note" style="margin-top:6px">تاريخ التسجيل: ${arDate(e.created_at ? riyadhDate(e.created_at) : e.entry_on)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""} · رقم السند: <span dir="ltr">${no}</span></div>
${footer(issuer)}`;
  return SHELL(`سند صرف ${e.voucher_no || ""} — ${e.party || e.categoryLabel}`, body, markOf(issuer));
}

/**
 * (v121) سند تحويل للمالك / استلام من المالك — سلسلة «OT-…» من «حساب المالك الجاري».
 * التحويل للمالك = صرف من أمانة المالك عند المكتب؛ والاستلام منه = سداد عجز (مستحق للمكتب).
 */
export type OwnerTransferDoc = { voucher_no?: string | null; direction: string; amount: number; transferred_on: string;
  method?: string | null; reference?: string | null; note?: string | null; created_at?: string | null; reverses?: string | null };
export function ownerTransferVoucherHTML(e: OwnerTransferDoc, ownerName: string, issuer: Issuer = {}, balanceAfter?: number | null) {
  e = scrub(e); ownerName = scrub(ownerName); issuer = scrub(issuer);
  const who = issuerName(issuer) || "إدارة الأملاك";
  const out = e.direction === "to_owner";
  const amount = Math.abs(Number(e.amount) || 0);
  const reversal = (Number(e.amount) || 0) < 0;
  const no = e.voucher_no || "—";
  const title = reversal ? "قيد عكس" : out ? "سند تحويل للمالك" : "سند استلام من المالك";
  const issueTime = e.created_at ? riyadhTime(e.created_at) : "";
  const body = `
${header(title, no, issuer, e.transferred_on)}
<h1>${title}</h1>
<div class="sub">حساب المالك الجاري — ${ownerName}</div>
${reversal ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;padding:8px;margin:10px 0;border-radius:10px">عكسٌ لقيد سابق — يُلغي أثره على رصيد المالك</div>` : ""}
<div class="box" style="margin-top:10px">
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${no}</span></div>
  <div class="r"><span>التاريخ</span><span>${arDateH(e.transferred_on)}</span></div>
  <div class="r"><span>${out ? "حُوِّل إلى" : "استُلم من"}</span><span style="font-weight:700">${ownerName}</span></div>
  <div class="r"><span>المبلغ</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  ${e.method ? `<div class="r"><span>الطريقة</span><span>${({ transfer: "حوالة بنكية", cash: "نقدًا", cheque: "شيك", other: "أخرى" } as Record<string, string>)[e.method] || "—"}</span></div>` : ""}
  ${e.reference ? `<div class="r"><span>المرجع</span><span dir="ltr">${e.reference}</span></div>` : ""}
  ${e.note ? `<div class="r"><span>ملاحظة</span><span style="overflow-wrap:anywhere;white-space:pre-line">${e.note}</span></div>` : ""}
  ${typeof balanceAfter === "number" ? `<div class="r"><span>رصيد المالك بعد القيد</span><span>${sar(Math.abs(balanceAfter))} ريال ${balanceAfter >= 0 ? "للمالك عند المكتب" : "للمكتب على المالك"}</span></div>` : ""}
</div>
<div class="note">${out ? `تحويل من أمانة المالك المحصَّلة لدى ${who} — يُخصم من رصيده في «حسابك معنا».` : `مبلغ استلمه ${who} من المالك سدادًا لما عليه — يُضاف لرصيده.`} ليس فاتورة ضريبية.</div>
<div class="sign">
  <div>${out ? "توقيع المستلم (المالك أو وكيله)" : "توقيع المالك"}: ________________</div>
  <div>عن ${who}<br><br>التوقيع والختم: ________________</div>
</div>
<div class="note" style="margin-top:6px">تاريخ التسجيل: ${arDate(e.created_at ? riyadhDate(e.created_at) : e.transferred_on)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""} · رقم السند: <span dir="ltr">${no}</span></div>
${footer(issuer)}`;
  return SHELL(`${title} ${e.voucher_no || ""} — ${ownerName}`, body, markOf(issuer));
}

/** سند القبض بالإنجليزية — المدخلات معقَّمة سلفًا في receiptHTML */
function receiptEnDoc(pay: ReceiptPayment, t: ReceiptTenant, p: ReceiptProperty, issuer: Issuer): EnDoc {
  const who = issuerName(issuer) || "Property management";
  const reversed = !!pay.reversed_on;
  const ul = unitWordEn(t.unit_type, p.property_type);
  const unit = String(pay.unit_label || t.unit || "—");
  const rv = receiptVat(pay, t, p);
  const amount = rv.total;
  const issueTime = pay.created_at ? riyadhTime(pay.created_at) : "";
  const note = receiptNoteText(pay.note);
  const title = reversed ? "Reversed receipt" : "Receipt voucher";
  const inner = `
${headerEn(title, pay.receipt_no || "—", issuer, pay.paid_on)}
${reversed ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;font-size:1.25rem;padding:10px;margin:10px 0;border-radius:10px">REVERSED — this payment was cancelled${pay.reversed_on ? ` on ${enDate(String(pay.reversed_on).slice(0, 10))}` : ""}; this receipt is void</div>` : ""}
<h1>Receipt voucher</h1>
<div class="sub"><span dir="auto">${p.name}</span>${t.unit ? ` · ${ul} <span dir="auto">${t.unit}</span>` : ""}</div>

<div class="box" style="margin-top:10px">
  <div class="r"><span>Receipt no.</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${pay.receipt_no || "—"}</span></div>
  <div class="r"><span>Date</span><span>${enDate(pay.paid_on)}</span></div>
  <div class="r"><span>Received from</span><span dir="auto" style="font-weight:700">${pay.payer_name || t.name}</span></div>
  <div class="r"><span>${ul}</span><span dir="auto">${unit} — ${p.name}</span></div>
  ${t.contract_no ? `<div class="r"><span>Contract no.</span><span dir="ltr">${t.contract_no}</span></div>` : ""}
  ${rv.onTop ? `<div class="r"><span>Rent</span><span>SAR ${sar(rv.base)}</span></div>
  <div class="r"><span>VAT ${rv.rate}%</span><span>SAR ${sar(rv.vat)}</span></div>` : ""}
  <div class="r"><span>${rv.onTop ? "Total received" : "Amount"}</span><span style="font-weight:700;font-size:1.1em">SAR ${sar(amount)}${rv.on && !rv.onTop && rv.vat > 0 ? ` <span style="font-size:.75em;font-weight:400;color:#5C6B67">(incl. VAT SAR ${sar(rv.vat)})</span>` : ""}</span></div>
  <div class="r"><span>Amount in words</span><span>${riyalsInWordsEn(amount)}</span></div>
  <div class="r"><span>Payment method</span><span>${methodEn(pay.method)}</span></div>
  ${pay.reference ? `<div class="r"><span>Reference</span><span dir="ltr">${pay.reference}</span></div>` : ""}
  <div class="r"><span>Description</span><span>${receiptStatementEn(pay, ul, unit, t.payment_frequency)}</span></div>
  ${note ? `<div class="r"><span>Note</span><span dir="auto" style="overflow-wrap:anywhere;white-space:pre-line">${note}</span></div>` : ""}
  <div class="r"><span>Received by</span><span dir="auto">${who}</span></div>
</div>

<div class="note">Receipt of payment issued by <span dir="auto">${who}</span> as a record between the parties; it is not a release from any other dues.</div>

<div class="sign">
  <div>For <span dir="auto">${who}</span><br><br>Signature &amp; stamp: ________________</div>
  <div>Recorded on: ${enDate(pay.created_at ? riyadhDate(pay.created_at) : pay.paid_on)}${issueTime ? ` at <span dir="ltr">${issueTime}</span>` : ""}<br><br>Receipt no.: <span dir="ltr">${pay.receipt_no || "—"}</span></div>
</div>
${footerEn(issuer)}`;
  return { title: `${title} ${pay.receipt_no || ""} — ${pay.payer_name || t.name}`, inner };
}

/**
 * كشف المستحقات القادمة — ورقة المحصّل (27 أكتوبر 2026).
 *
 * بلا دخل ولا مصروفات ولا صافٍ: من يستحق عليه، ومتى، وكم. وعمود فارغ
 * يكتب فيه المحصّل بيده ما تمّ — الورقة تُطبع وتُحمل في الجولة.
 */
export function dueListHTML(
  rows: { property_name: string; name: string; phone: string | null; unit: string | null;
    n: number; of: number; date: string; amount: number; kind: "late" | "upcoming"; count?: number }[],
  period: { label: string; from: string; to: string },
  issuer: Issuer = {},
  opts: { showAmount?: boolean; scopeLabel?: string } = {},
) {
  rows = scrub(rows); issuer = scrub(issuer); period = scrub(period);
  const showAmount = opts.showAmount !== false;
  const byProp: Record<string, typeof rows> = {};
  rows.forEach((r) => { (byProp[r.property_name] ||= []).push(r); });
  const lateN = rows.filter((r) => r.kind === "late").length;
  const upN = rows.length - lateN;
  const tenantsN = new Set(rows.map((r) => `${r.property_name}|${r.name}|${r.unit || ""}`)).size;

  const rowHTML = (r: (typeof rows)[number], i: number) => `<tr>
      <td>${i + 1}</td>
      <td><b>${r.name}</b></td>
      <td>${r.unit || "—"}</td>
      <td dir="ltr" style="white-space:nowrap">${r.phone || "—"}</td>
      <td style="white-space:nowrap">${arDate(r.date)}<div style="font-size:.68rem;color:#5C6B67">${hijriText(r.date.slice(0, 10))}</div></td>
      <td>${r.kind === "late"
        ? `<span class="pill l">متأخر${(r.count || 1) > 1 ? ` ${countAr(r.count || 1, "قسط", true)}` : ""}</span>`
        : `<span class="pill u">القسط ${r.n} من ${r.of}</span>`}</td>
      ${showAmount ? `<td style="white-space:nowrap"><b>${sar(r.amount)}</b></td>` : ""}
      <td style="min-width:90px"></td>
    </tr>`;

  const inner = `
${header("كشف المستحقات", opts.scopeLabel || "كل العقارات", issuer)}
<h1>المستحقات — ${period.label}</h1>
<div class="sub">من ${arDateH(period.from)} إلى ${arDateH(period.to)}${opts.scopeLabel ? ` · ${opts.scopeLabel}` : ""} · ${countAr(tenantsN, "مستأجر")}${lateN ? ` · ${lateN === 1 ? "واحد منهم عليه" : `${lateN} منهم عليهم`} متأخرات` : ""}</div>

${rows.length ? Object.entries(byProp).map(([name, items]) => `
<h2 style="margin-top:18px">${name} — ${countAr(items.length, "استحقاق")}</h2>
<div class="scrollx"><table>
  <thead><tr><th>#</th><th>المستأجر</th><th>الوحدة</th><th>الجوال</th><th>تاريخ الاستحقاق</th><th>البيان</th>${showAmount ? "<th>المطلوب (ريال)</th>" : ""}<th>ملاحظة المحصّل</th></tr></thead>
  <tbody>${items.map(rowHTML).join("")}</tbody>
</table></div>`).join("")
  : `<div class="note">لا استحقاقات في هذه الفترة.</div>`}

<div class="note">
  ${upN ? `${upN === 1 ? "قسط واحد قادم" : upN === 2 ? "قسطان قادمان" : `${countAr(upN, "قسط")} قادمة`} في الفترة. ` : ""}${lateN ? "«متأخر» = حلّ موعده ولم يُسدَّد بعد، وتاريخه هو أقدم قسط متأخر. " : ""}${showAmount ? "المبلغ شامل الضريبة إن انطبقت، وبعد خصم أي سداد جزئي. " : ""}
  صادر آليًّا بتاريخ ${arDate(today())} — قد تتغيّر الحالة بعد الطباعة إن سُجّلت دفعات.
</div>`;
  return SHELL(`كشف المستحقات — ${period.label}`, inner + footer(issuer), markOf(issuer));
}


/**
 * (24 نوفمبر 2026 — v105) مستند يُفتح بالإنجليزية لمستأجر لغته English.
 * المستند فيه النسختان وزرّ التبديل — هذا يختار البداية فقط. لا أثر على مستند بلا نسخة إنجليزية.
 */
export function startInEnglish(html: string): string {
  return html.includes('id="wq-en"') ? html.replace(/<html lang="ar" dir="rtl">/, '<html lang="ar" dir="rtl" data-start="en">') : html;
}


/* ═══════════════════ دفتر العهد (schema-v131) ═══════════════════ */
/**
 * تقرير عهدة واحدة — منفصل عن الإيجارات وتقرير المالك: المستلم · كل خدمة صُرفت منها · المُرجَع · الباقي.
 * range اختياري (بلا فترة = كل العمر). propNames: معرّف العقار ← اسمه.
 */
export function custodyReportHTML(fund: CustodyFund, entries: CustodyEntry[], issuer: Issuer = {},
  o: { from?: string | null; to?: string | null; label?: string | null; propNames?: Record<string, string> } = {}) {
  const s = custodySummarize(entries, { from: o.from, to: o.to });
  const f = scrub(fund); issuer = scrub(issuer);
  const pn: Record<string, string> = scrub(o.propNames || {});
  /* الإشارة تلتصق بالرقم في الاتجاه الصحيح داخل نص عربي */
  const sgn = (v: number) => `<span dir="ltr">${v < 0 ? `−${sar(-v)}` : v > 0 ? `+${sar(v)}` : "0"}</span>`;
  const rows = s.lines.map((l0) => {
    const l = scrub(l0);
    const rev = Number(l.amount) < 0;
    const what = l.kind === "spend"
      ? `${custodySpendLabel(l)}${l.property_id && pn[l.property_id] ? ` — ${pn[l.property_id]}` : ""}${l.vendor ? `<div style="font-size:.72rem;color:#5C6B67">${l.vendor}${l.invoice_no ? ` · فاتورة <span dir="ltr">${l.invoice_no}</span>` : ""}</div>` : l.invoice_no ? `<div style="font-size:.72rem;color:#5C6B67">فاتورة <span dir="ltr">${l.invoice_no}</span></div>` : ""}`
      : l.kind === "in" ? `استلام${f.giver ? ` من ${f.giver}` : ""}${l.method ? ` · ${CU_METHOD[l.method] || ""}` : ""}${l.reference ? ` · مرجع ${l.reference}` : ""}${l.note ? ` · ${l.note}` : ""}`
      : `إرجاع${f.giver ? ` إلى ${f.giver}` : ""}${l.method ? ` · ${CU_METHOD[l.method] || ""}` : ""}${l.note ? ` · ${l.note}` : ""}`;
    return `<tr${rev || l0.reversed ? ' style="color:#8a8a8a"' : ""}><td>${arDate(l.entry_on)}</td><td>${rev ? "عكس: " : ""}${what}${l0.reversed ? ' <span style="font-size:.72rem">(معكوس)</span>' : ""}</td><td dir="ltr">${l.voucher_no || "—"}</td><td class="num">${sgn(l0.effect)}</td><td class="num"><span dir="ltr">${sar(l0.balance)}</span></td></tr>`;
  }).join("");
  const over = s.closing < 0;
  const period = o.label || (o.from || o.to ? `${o.from ? arDate(o.from) : "البداية"} — ${o.to ? arDate(o.to) : "اليوم"}` : "منذ البداية");
  const catRows = s.byCategory.map((c) => `<tr><td>${escH(c.label)}</td><td class="num">${sar(c.total)}</td></tr>`).join("");
  const propRows = s.byProperty.length > 1 ? s.byProperty.map((p) => `<tr><td>${p.property_id ? (pn[p.property_id] || "عقار") : "بلا عقار محدد"}</td><td class="num">${sar(p.total)}</td></tr>`).join("") : "";
  const body = `
${header("تقرير عهدة", "", issuer, riyadhTodayISO())}
<h1>تقرير عهدة: ${f.name}</h1>
<div class="sub">${f.giver ? `سلّمها: ${f.giver} · ` : ""}${f.property_id && pn[f.property_id] ? `${pn[f.property_id]} · ` : ""}الفترة: ${escH(period)}${f.closed_on ? ` · مقفلة في ${arDate(f.closed_on)}` : ""}</div>
<table style="margin-top:10px">
  ${o.from ? `<tr><td>الباقي قبل الفترة</td><td class="num">${sar(s.before)} ريال</td></tr>` : ""}
  <tr><td>المستلم</td><td class="num">${sgn(s.received)} ريال</td></tr>
  <tr><td>المصروف منها</td><td class="num">${sgn(-s.spent)} ريال</td></tr>
  ${s.returned ? `<tr><td>المُرجَع</td><td class="num">${sgn(-s.returned)} ريال</td></tr>` : ""}
  <tr><td><b>${over ? "صُرف أكثر من العهدة بـ" : "الباقي من العهدة"}</b></td><td class="num"><b>${sar(Math.abs(s.closing))} ريال</b></td></tr>
</table>
${catRows ? `<h2>المصروف حسب النوع</h2><table>${catRows}</table>` : ""}
${propRows ? `<h2>المصروف حسب العقار</h2><table>${propRows}</table>` : ""}
<h2>الحركات</h2>
${rows ? `<div class="scrollx"><table class="wd"><thead><tr><th>التاريخ</th><th style="width:53%">البيان</th><th>السند</th><th>المبلغ</th><th>الباقي</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="sub">لا حركات في هذه الفترة.</p>`}
${f.note ? `<p class="sub" style="font-size:.8rem">ملاحظة: ${f.note}</p>` : ""}
<p class="sub" style="font-size:.78rem">هذه العهدة منفصلة عن إيجارات العقارات وتقرير المالك: لا يُخصم منها شيء ولا تُضاف إليها.${over ? " الصرف تجاوز المستلم — الفرق دفعه المكتب ويُسوّى مع من سلّم العهدة." : ""} القيود لا تُعدَّل ولا تُحذف، والتصحيح بقيد عكس يظهر في السجل.</p>
${footer(issuer)}`;
  return SHELL(`تقرير عهدة — ${f.name}`, body, markOf(issuer));
}

/** سند قيد عهدة: استلام (قبض) · صرف خدمة · إرجاع — أو قيد عكس */
export function custodyVoucherHTML(e: CustodyEntry, fund: CustodyFund, issuer: Issuer = {}, o: { propertyName?: string | null; balanceAfter?: number | null } = {}) {
  e = scrub(e); const f = scrub(fund); issuer = scrub(issuer);
  const propertyName = o.propertyName ? escH(o.propertyName) : "";
  const who = issuerName(issuer) || "إدارة الأملاك";
  const amount = Math.abs(Number(e.amount) || 0);
  const reversal = (Number(e.amount) || 0) < 0;
  const no = e.voucher_no || "—";
  const title = reversal ? "قيد عكس — عهدة" : e.kind === "in" ? "سند استلام عهدة" : e.kind === "spend" ? "سند صرف من عهدة" : "سند إرجاع عهدة";
  const issueTime = e.created_at ? riyadhTime(e.created_at) : "";
  const body = `
${header(title, no, issuer, e.entry_on)}
<h1>${title}</h1>
<div class="sub">العهدة: ${f.name}${f.giver ? ` · سلّمها ${f.giver}` : ""}</div>
${reversal ? `<div style="border:3px solid #a5322c;color:#a5322c;text-align:center;font-weight:800;padding:8px;margin:10px 0;border-radius:10px">عكسٌ لقيد سابق — يُلغي أثره على باقي العهدة</div>` : ""}
<div class="box" style="margin-top:10px">
  <div class="r"><span>رقم السند</span><span dir="ltr" style="font-variant-numeric:tabular-nums;font-weight:700">${no}</span></div>
  <div class="r"><span>التاريخ</span><span>${arDateH(e.entry_on)}</span></div>
  <div class="r"><span>المبلغ</span><span style="font-weight:700;font-size:1.1em">${sar(amount)} ريال</span></div>
  <div class="r"><span>المبلغ بالحروف</span><span>${riyalsInWords(amount)}</span></div>
  ${e.kind === "spend" ? `<div class="r"><span>الخدمة</span><span>${catLabel(e.category)}${e.unit ? ` · وحدة ${e.unit}` : ""}</span></div>` : ""}
  ${e.kind === "spend" && propertyName ? `<div class="r"><span>العقار</span><span>${propertyName}</span></div>` : ""}
  ${e.vendor ? `<div class="r"><span>${e.kind === "spend" ? "الفني / المورّد" : "الطرف"}</span><span>${e.vendor}</span></div>` : ""}
  ${e.invoice_no ? `<div class="r"><span>رقم الفاتورة</span><span dir="ltr">${e.invoice_no}</span></div>` : ""}
  ${e.method ? `<div class="r"><span>الطريقة</span><span>${CU_METHOD[e.method] || "—"}</span></div>` : ""}
  ${e.reference ? `<div class="r"><span>المرجع</span><span dir="ltr">${e.reference}</span></div>` : ""}
  ${e.note ? `<div class="r"><span>البيان</span><span style="overflow-wrap:anywhere;white-space:pre-line">${e.note}</span></div>` : ""}
  ${typeof o.balanceAfter === "number" ? `<div class="r"><span>باقي العهدة بعد القيد</span><span>${sar(o.balanceAfter)} ريال</span></div>` : ""}
</div>
<div class="note">${e.kind === "in" ? `استلم ${who} هذا المبلغ عهدةً${f.giver ? ` من ${f.giver}` : ""} للصرف منها، ويُقدَّم بها تقرير مستقل.` : e.kind === "spend" ? `صُرف من العهدة للغرض المذكور — لا يُخصم من إيجارات العقار ولا من تقرير المالك.` : `أُرجع من باقي العهدة${f.giver ? ` إلى ${f.giver}` : ""}.`} ليس فاتورة ضريبية.</div>
<div class="sign">
  <div>${e.kind === "in" ? "المُسلِّم" : e.kind === "return" ? "المستلم" : "المستلم (الفني/المورّد)"}: ________________<br><br>التوقيع: ________________</div>
  <div>عن ${who}<br><br>التوقيع والختم: ________________</div>
</div>
<div class="note" style="margin-top:6px">تاريخ التسجيل: ${arDate(e.created_at ? riyadhDate(e.created_at) : e.entry_on)}${issueTime ? ` — الساعة <span dir="ltr">${issueTime}</span>` : ""} · رقم السند: <span dir="ltr">${no}</span></div>
${footer(issuer)}`;
  return SHELL(`${title} ${e.voucher_no || ""} — ${f.name}`, body, markOf(issuer));
}
