// ============================================================
// وثيق — سجل المعروضات (ترتيب داخلي للمكتب)
//
// المبدأ: المعروضات لا تضيع، بل تتعفّن. أسوأ ما يقع للمكتب أن يعرض
// عقارًا بيع قبل شهر أو بسعر قديم — لذلك «تاريخ آخر تأكيد للتوفر»
// حقل أول لا حقل ثانوي، والكود الموحّد هو ما يربط الصور والصك
// والإعلان ومحادثة واتساب بمعروض واحد.
//
// كل ما هنا دوال نقية بلا شبكة ولا حالة — تصلح للوحة والمستند والبوت.
// ============================================================

import { daysAr } from "@/lib/utils";
export type ListingKind = "land" | "apartment" | "villa" | "building" | "shop" | "other";
export type OfferType = "sale" | "rent";
export type ListingStatus = "available" | "reserved" | "contracted" | "withdrawn";

export type Listing = {
  id: string;
  code: string;
  kind: ListingKind;
  offer_type: OfferType;
  title?: string | null;
  district?: string | null;
  city?: string | null;
  price?: number | null;
  area?: number | null;
  owner_name?: string | null;
  owner_phone?: string | null;
  source?: "owner" | "broker" | null;
  deed_no?: string | null;
  plan_no?: string | null;
  parcel_no?: string | null;
  street_count?: number | null;
  unit_no?: string | null;
  floor_no?: number | null;
  rooms?: number | null;
  baths?: number | null;
  building_age?: number | null;
  furnished?: boolean | null;
  status?: ListingStatus | null;
  last_confirmed_at?: string | null;
  brokerage_id?: string | null;
  note?: string | null;
  created_at?: string | null;
  /* المسوّق العقاري (schema-v78، 2 نوفمبر 2026) */
  /** نسبة السعي الكلية % (2.5 في البيع عادةً) */
  commission_pct?: number | null;
  /** نصيب المسوّق من السعي % — 100 مع المالك مباشرة، ويُقسَم مع وسيط آخر */
  my_share_pct?: number | null;
  /** تفويض المالك بالتسويق: null لم يُحدَّد · true موجود · false لا يوجد */
  owner_authorized?: boolean | null;
  /** المسوّق قرأ تنبيه التفويض وأقرّ به (يُمسح للتراجع) */
  authorization_ack_at?: string | null;
  /** المالك يسوّقه عبر وسطاء آخرين (غير حصري) — تذكير بتأكيد السعر قبل كل عرض */
  others_marketing?: boolean | null;
  /** (v111) رابط الموقع في خرائط قوقل — يظهر للزبون في رابط المعروض */
  map_url?: string | null;
};

/**
 * تنبيه التفويض: العرض بلا تفويض من المالك مخالفة في نظام الوساطة العقارية.
 * «لا يوجد» ينبّه الجميع؛ و«لم يُحدَّد» ينبّه المسوّق وحده (المكاتب لها سجل
 * عقود وساطة مرتبط بالمعروض). الإقرار يُسكت التنبيه لا يُلغي المخالفة.
 */
export function authorizationWarning(l: Listing, marketer: boolean): "missing" | "unknown" | null {
  if (!isOpen(l)) return null;
  if (l.owner_authorized === false) return "missing";
  if (marketer && l.owner_authorized == null) return "unknown";
  return null;
}

/** «السعي 2.5% · نصيبك 50% ≈ 6,250 ريال» — null إن لم تُسجَّل النسبة */
export function commissionLine(l: Listing): string | null {
  const c = Number(l.commission_pct);
  if (!(c > 0)) return null;
  const share = l.my_share_pct == null ? 100 : Number(l.my_share_pct);
  const price = Number(l.price) || 0;
  const bits = [`السعي ${fmtPct(c)}%`];
  if (share !== 100) bits.push(`نصيبك ${fmtPct(share)}%`);
  if (price > 0) {
    const mine = Math.round(price * (c / 100) * (share / 100));
    if (mine > 0) bits.push(`≈ ${mine.toLocaleString("en-US")} ريال`);
  }
  return bits.join(" · ");
}
const fmtPct = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
/** نصيب المكتب المتوقع من السعي بالريال (السعر × النسبة × النصيب) — null إن نقصت المدخلات */
export function expectedCommission(l: Listing): number | null {
  const c = Number(l.commission_pct), price = Number(l.price) || 0;
  if (!(c > 0) || !(price > 0)) return null;
  const share = l.my_share_pct == null ? 100 : Number(l.my_share_pct);
  const mine = Math.round(price * (c / 100) * (share / 100));
  return mine > 0 ? mine : null;
}

/** الأرض حقولها صك ومخطط وقطعة؛ والمبني حقوله دور وغرف — لا يخلطان */
export const KIND_META: Record<ListingKind, { label: string; prefix: string; land: boolean; icon: string }> = {
  land:      { label: "أرض",   prefix: "أ", land: true,  icon: "🗺️" },
  apartment: { label: "شقة",   prefix: "ش", land: false, icon: "🏢" },
  villa:     { label: "فيلا",  prefix: "ف", land: false, icon: "🏡" },
  building:  { label: "عمارة", prefix: "ع", land: false, icon: "🏬" },
  shop:      { label: "محل",   prefix: "م", land: false, icon: "🏪" },
  other:     { label: "أخرى",  prefix: "خ", land: false, icon: "📦" },
};

/**
 * (v111 — طلب مكتب الأولى) رابط خرائط قوقل فقط، https، 500 حرف حدًّا — نفس قيد القاعدة
 * listings_map_url_chk حرفيًّا. يُقبل رابط المشاركة القصير (maps.app.goo.gl) ورابط المتصفح.
 */
export const MAP_URL_RE = /^https:\/\/((www\.)?google\.[a-z.]{2,8}\/maps|maps\.google\.[a-z.]{2,8}\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/)/i;
export function cleanMapUrl(v: unknown): { ok: true; url: string | null } | { ok: false; error: string } {
  const u = String(v ?? "").trim();
  if (!u) return { ok: true, url: null };
  if (u.length > 500) return { ok: false, error: "رابط الموقع أطول من المعتاد — انسخ رابط المشاركة القصير من خرائط قوقل" };
  if (!MAP_URL_RE.test(u) || /\s/.test(u)) return { ok: false, error: "الصق رابط خرائط قوقل (من زر «مشاركة» في الخريطة) — يبدأ بـ https://maps.app.goo.gl أو https://www.google.com/maps" };
  return { ok: true, url: u };
}

export const OFFER_LABEL: Record<OfferType, string> = { sale: "للبيع", rent: "للإيجار" };

export const STATUS_META: Record<ListingStatus, { label: string; tone: "ok" | "warn" | "bad" | "muted" }> = {
  available:  { label: "متاح",           tone: "ok" },
  reserved:   { label: "محجوز بعربون",   tone: "warn" },
  contracted: { label: "متعاقد",          tone: "muted" },
  withdrawn:  { label: "مسحوب",           tone: "muted" },
};

/** المعروض المسحوب أو المتعاقد لا يُحذف: تاريخ من عُرض عندك رأس مال */
export const isOpen = (l: Listing) => (l.status || "available") === "available" || l.status === "reserved";

/** بعد هذه المدة يُطلب تأكيد التوفر من المالك قبل أي عرض */
export const STALE_DAYS = 30;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

function parseISO(v: string): Date {
  // مكوّنات صريحة لا new Date(نص): الأخيرة تنزاح يومًا كاملًا بحسب المنطقة
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** كم يومًا مضى على آخر تأكيد للتوفر؟ null إن لم يُؤكَّد قط */
export function daysSinceConfirm(l: Listing, asOf?: Date): number | null {
  if (!l.last_confirmed_at) return null;
  const d = parseISO(l.last_confirmed_at);
  if (isNaN(d.getTime())) return null;
  return Math.floor((startOfDay(asOf || new Date()).getTime() - startOfDay(d).getTime()) / 86400000);
}

export type Freshness = {
  stale: boolean;                       // يستحق مراجعة قبل العرض
  days: number | null;
  label: string;
  tone: "ok" | "warn" | "muted";
};

/** حالة طزاجة المعروض — تُحتسب للمعروضات المفتوحة فقط */
export function freshness(l: Listing, asOf?: Date): Freshness {
  if (!isOpen(l)) return { stale: false, days: daysSinceConfirm(l, asOf), label: "—", tone: "muted" };
  const d = daysSinceConfirm(l, asOf);
  if (d === null) return { stale: true, days: null, label: "لم يُؤكَّد بعد", tone: "warn" };
  if (d >= STALE_DAYS) return { stale: true, days: d, label: `آخر تأكيد قبل ${daysAr(d)} — راجعه`, tone: "warn" };
  if (d === 0) return { stale: false, days: 0, label: "أُكِّد اليوم", tone: "ok" };
  return { stale: false, days: d, label: `أُكِّد قبل ${daysAr(d)}`, tone: "ok" };
}

/** سعر المتر — يُحسب ولا يُكتب، فهو ما يُفاوَض ويُقارَن به */
export function pricePerMeter(l: Pick<Listing, "price" | "area">): number | null {
  const p = Number(l.price) || 0, a = Number(l.area) || 0;
  if (p <= 0 || a <= 0) return null;
  return Math.round((p / a) * 100) / 100;
}

/**
 * الكود التالي لنوع معيّن: أ-101، أ-102…
 * يقرأ الأكواد الموجودة فيبدأ بعدها — ولو حُذف معروض لا يُعاد استخدام كوده.
 */
export function nextCode(existing: Listing[], kind: ListingKind): string {
  const prefix = KIND_META[kind].prefix;
  let max = 100;
  for (const l of existing || []) {
    const m = new RegExp(`^${prefix}-(\\d+)$`).exec(String(l.code || "").trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${max + 1}`;
}

/** الوصف المختصر الذي يميّز المعروض في السطر الواحد */
export function shortDesc(l: Listing): string {
  const meta = KIND_META[l.kind] || KIND_META.other;
  const bits: (string | null)[] = [
    `${meta.label} ${OFFER_LABEL[l.offer_type] || ""}`.trim(),
    l.district || null,
    l.city || null,
    Number(l.area) > 0 ? `${Number(l.area).toLocaleString("en-US")} م²` : null,
  ];
  if (meta.land) {
    bits.push(l.plan_no ? `مخطط ${l.plan_no}` : null, l.parcel_no ? `قطعة ${l.parcel_no}` : null);
  } else {
    bits.push(
      Number(l.rooms) > 0 ? `${l.rooms} غرف` : null,
      l.floor_no != null ? `الدور ${l.floor_no}` : null,
      l.furnished ? "مفروشة" : null,
    );
  }
  return bits.filter(Boolean).join(" · ");
}

/** فرز ثابت: المفتوح أولًا، ثم الأقدم تأكيدًا (ما يحتاج مراجعة يطفو) */
export function sortListings(items: Listing[]): Listing[] {
  const rank = (l: Listing) => (l.status === "available" ? 0 : l.status === "reserved" ? 1 : l.status === "contracted" ? 2 : 3);
  return [...(items || [])].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    const da = a.last_confirmed_at || "", db = b.last_confirmed_at || "";
    if (da !== db) return da < db ? -1 : 1; // الأقدم أولًا، وغير المؤكَّد قبل الجميع
    return String(a.code).localeCompare(String(b.code), "ar");
  });
}

/** عدد المعروضات المفتوحة التي تحتاج تأكيد توفر */
export function staleCount(items: Listing[], asOf?: Date): number {
  return (items || []).reduce((n, l) => n + (freshness(l, asOf).stale ? 1 : 0), 0);
}

export type ListingsSummary = {
  total: number; open: number; available: number; reserved: number;
  contracted: number; withdrawn: number; stale: number;
};

export function summarize(items: Listing[], asOf?: Date): ListingsSummary {
  const s: ListingsSummary = { total: 0, open: 0, available: 0, reserved: 0, contracted: 0, withdrawn: 0, stale: 0 };
  for (const l of items || []) {
    s.total++;
    const st = (l.status || "available") as ListingStatus;
    if (st === "available") s.available++;
    else if (st === "reserved") s.reserved++;
    else if (st === "contracted") s.contracted++;
    else s.withdrawn++;
    if (isOpen(l)) s.open++;
    if (freshness(l, asOf).stale) s.stale++;
  }
  return s;
}

/**
 * أسطر الملخّص اليومي: تنبيهان فقط حتى لا تُغرق الرسالة —
 * معروضات تحتاج تأكيد توفر، ومعروضات مفتوحة بعقد وساطة منتهٍ.
 */
export function listingsDigestLines(
  items: Listing[],
  expiredBrokerageIds: Set<string> = new Set(),
  asOf?: Date,
): string[] {
  const lines: string[] = [];
  const stale = (items || []).filter((l) => freshness(l, asOf).stale);
  if (stale.length) {
    const codes = stale.slice(0, 6).map((l) => l.code).join("، ");
    lines.push(`📋 ${stale.length} معروض يحتاج تأكيد توفر (${codes}${stale.length > 6 ? "…" : ""})`);
  }
  const orphan = (items || []).filter((l) => isOpen(l) && l.brokerage_id && expiredBrokerageIds.has(l.brokerage_id));
  if (orphan.length) {
    const codes = orphan.slice(0, 6).map((l) => l.code).join("، ");
    lines.push(`⚠️ ${orphan.length} معروض ما زال مفتوحًا وعقد وساطته انتهى (${codes}${orphan.length > 6 ? "…" : ""})`);
  }
  return lines;
}

/* ══════════════ بحث الزبون (29 أكتوبر 2026) ══════════════
   «زبون يبي شقة ٣ غرف للإيجار حتى ٤٠ ألف في النرجس» — كان البحث نصًّا حرًّا
   على الكود والحي فقط، والغرف والسعر والنوع لا تُفلتر. الشروط هنا نفس منطق
   المطابقة في lib/requests: الحقل المجهول في المعروض لا يُقصيه (معروض بلا
   عدد غرف يبقى ظاهرًا مع شرط الغرف)، لئلا يختفي عقار مناسب لأن خانته فارغة. */

export type StatusFilter = "open" | "all" | "stale" | ListingStatus;
export type ListingQuery = {
  status?: StatusFilter;
  kind?: ListingKind | "";
  offer?: OfferType | "";
  roomsMin?: number;          // 0 = لا يهم
  priceMax?: number;          // 0 = لا يهم
  q?: string;
};
export type ListingSort = "attention" | "newest" | "price_asc" | "price_desc" | "area_desc";

export const SORT_LABEL: Record<ListingSort, string> = {
  attention: "المراجعة أولًا",
  newest: "الأحدث",
  price_asc: "السعر: الأقل",
  price_desc: "السعر: الأعلى",
  area_desc: "المساحة: الأكبر",
};

/** تطبيع عربي خفيف للبحث النصي: الهمزات والتاء المربوطة والألف المقصورة */
function normAr(s: string): string {
  return String(s || "").toLowerCase()
    .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
}

export function filterListings(items: Listing[], f: ListingQuery, asOf?: Date): Listing[] {
  const status = f.status || "open";
  /* (محاكاة 10 ديسمبر) الزبون يقول «ش101» أو «ش 101» — الكود يُطابَق بلا شرطة ولا مسافة */
  const needle = normAr(f.q || "").replace(/^ال/, "");
  const codeNeedle = needle.replace(/[\s\-ـ]/g, "");
  const roomsMin = Number(f.roomsMin) || 0;
  const priceMax = Number(f.priceMax) || 0;
  return (items || []).filter((l) => {
    if (status === "open" && !isOpen(l)) return false;
    if (status === "stale" && !freshness(l, asOf).stale) return false;
    if (["available", "reserved", "contracted", "withdrawn"].includes(status) && (l.status || "available") !== status) return false;
    if (f.kind && l.kind !== f.kind) return false;
    if (f.offer && l.offer_type !== f.offer) return false;
    if (roomsMin > 0) {
      if (KIND_META[l.kind]?.land) return false;                 // الأرض لا غرف لها
      const r = Number(l.rooms) || 0;
      if (r > 0 && r < roomsMin) return false;                   // مجهول الغرف لا يُقصى
    }
    if (priceMax > 0) {
      const p = Number(l.price) || 0;
      if (p > 0 && p > priceMax) return false;                   // مجهول السعر لا يُقصى
    }
    if (needle) {
      const hay = [l.code, l.title, l.district, l.city, l.owner_name, l.owner_phone, l.deed_no, l.plan_no, l.parcel_no, l.unit_no, l.note]
        .filter(Boolean).map((x) => normAr(String(x))).join(" | ");
      const codeHit = codeNeedle.length >= 2 && normAr(String(l.code || "")).replace(/[\s\-ـ]/g, "") === codeNeedle;
      if (!hay.includes(needle) && !codeHit) return false;
    }
    return true;
  });
}

export function sortListingsBy(items: Listing[], by: ListingSort): Listing[] {
  if (by === "attention") return sortListings(items);
  const arr = [...(items || [])];
  /* الفارغ في آخر القائمة دائمًا — لا يتصدّر «السعر: الأقل» معروضٌ بلا سعر */
  const num = (v: any, dir: 1 | -1) => (Number(v) > 0 ? Number(v) * dir : Number.POSITIVE_INFINITY);
  if (by === "newest") arr.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  if (by === "price_asc") arr.sort((a, b) => num(a.price, 1) - num(b.price, 1));
  if (by === "price_desc") arr.sort((a, b) => num(a.price, -1) - num(b.price, -1));
  if (by === "area_desc") arr.sort((a, b) => num(a.area, -1) - num(b.area, -1));
  return arr;
}

/** هل في البحث شرط من شروط الزبون (لا فرز الحالة وحده)؟ — يُظهر «احفظه كطلب» */
export function hasSeekerCriteria(f: ListingQuery): boolean {
  return !!(f.kind || f.offer || (Number(f.roomsMin) || 0) > 0 || (Number(f.priceMax) || 0) > 0);
}
