/**
 * أسعار وثيق — مرآة watheq_sub_price2 في schema-v115 (القاعدة هي الحَكَم:
 * المبلغ المسجَّل في الطلب يُحسب هناك من عدد الوحدات الفعلي، وهذا للعرض فقط).
 *
 * الأملاك (قرار عبيد 20 نوفمبر 2026): باقة واحدة بكل المزايا، سنوية فقط،
 * والسعر حسب عدد الوحدات. ⛔ لا تُعرض في الموقع ولا صفحة الهبوط — لمن يسأل فقط،
 * وصاحب الحساب يرى سعر شريحته وحدها في /subscribe.
 */
/** marketer (2 نوفمبر 2026): باقة المسوّق العقاري — سنوية فقط */
export type PropPlan = "basic" | "full" | "marketer";
export type HoaPlan = "basic" | "pro" | "full";

/** أسماء الباقات للعرض. «basic» قديمة (99 شهريًا قبل v115) — لا تُطلب من جديد، وتبقى لأسماء الطلبات/الدفعات السابقة. */
export const PROP_PLANS: { id: PropPlan; name: string; note: string }[] = [
  { id: "basic", name: "باقة المالك", note: "عقار واحد · وحدات غير محدودة" },
  { id: "full", name: "باقة المكتب", note: "عقارات ووحدات غير محدودة · كل المزايا" },
];
export const HOA_PLANS: { id: HoaPlan; name: string; monthly: number; note: string }[] = [
  { id: "basic", name: "الأساسية", monthly: 59, note: "جمعية واحدة حتى 20 وحدة" },
  { id: "pro", name: "الاحترافية", monthly: 99, note: "جمعية واحدة بلا حد للوحدات" },
  { id: "full", name: "الشاملة", monthly: 149, note: "جمعيات غير محدودة" },
];
/** شرائح الأملاك السنوية: الحد الأعلى للوحدات (شامل) ← السعر */
export const UNIT_TIERS: { maxUnits: number; yearly: number; label: string }[] = [
  { maxUnits: 20, yearly: 490, label: "حتى 20 وحدة" },              // (قرار عبيد 10 ديسمبر) الأفراد والمكاتب الصغيرة
  { maxUnits: 99, yearly: 990, label: "من 21 إلى 99 وحدة" },
  { maxUnits: 200, yearly: 1200, label: "من 100 إلى 200 وحدة" },
  { maxUnits: Infinity, yearly: 1990, label: "أكثر من 200 وحدة" },
];
export function unitTier(units: number | null | undefined) {
  const u = Number(units);
  if (units === null || units === undefined || !Number.isFinite(u) || u < 0) return null;
  return UNIT_TIERS.find((t) => Math.floor(u) <= t.maxUnits)!;
}
export const unitTierPrice = (units: number | null | undefined): number | null => unitTier(units)?.yearly ?? null;
/** باقة المسوّق العقاري: سنوية فقط — تجربة 30 يومًا قبلها */
export const MARKETER_YEARLY = 399;
export const MARKETER_PLAN = { id: "marketer" as const, name: "باقة المسوّق", yearly: MARKETER_YEARLY, note: "المعروضات والطلبات · رابط عام لكل عقار · إعلانات جاهزة" };

/**
 * null = تركيبة غير متاحة (نفس قواعد watheq_sub_price2 حرفيًّا).
 * units: وحدات المكتب الآن — لازمة لسعر الأملاك.
 */
export function subPrice(prop: PropPlan | null, hoa: HoaPlan | null, months: number, units: number | null): number | null {
  if (months !== 1 && months !== 12) return null;
  if (!prop && !hoa) return null;
  const h = hoa ? HOA_PLANS.find((x) => x.id === hoa) : null;
  if (hoa && !h) return null;
  if (prop === "marketer") return months === 12 && !hoa ? MARKETER_YEARLY : null;
  if (prop) {
    if (prop !== "full" || months !== 12) return null;   // لا شهري ولا «باقة المالك» بعد v115
    return unitTierPrice(units);                          // (10 ديسمبر) الجمعيات معها مجانًا بنفس المدة
  }
  return months === 1 ? h!.monthly : null;               // الجمعيات وحدها: شهري كما كانت
}

export const SUB_CLAIM_ERRORS: Record<string, string> = {
  not_signed_in: "انتهت الجلسة — سجّل الدخول من جديد.",
  not_owner: "الاشتراك لصاحب المكتب — اطلب منه إتمامه من حسابه.",
  bad_plan: "اختر باقة صالحة لنوع حسابك.",
  bad_name: "اكتب اسم المحوِّل كما يظهر في البنك (حرفان على الأقل).",
  bad_ref: "رقم المرجع طويل — 60 حرفًا كحد أقصى.",
  bad_date: "تاريخ التحويل يجب أن يكون اليوم أو خلال آخر 30 يومًا.",
  already_pending: "عندك طلب اشتراك قيد المراجعة — ننتظر تأكيده أولًا.",
};
