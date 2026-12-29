// ============================================================
// وثيق — «🗓️ مراجعة الشهر» (v136، 15 ديسمبر 2026)
//
// طلب عبيد: أن يُنبَّه المكتب إلى أخطاء الإدخال والأخطاء المحتملة، ومراجعة
// لحسابات المكتب مرة كل شهر — بدل أن ينتظر حتى يفتح «فحص البيانات» بنفسه.
//
// لا منطق جديد للحكم على البيانات: كل كاشف هنا يعيد استعمال قاعدة قائمة
//   • فحص البيانات: auditOffice + groupFindings (lib/integrity) — الحرج والمراجعة فقط
//   • المبلغ القريب من المتوقَّع: nearMissAmount (قاعدة v130: max(10 ريالات، 3٪))
//   • «متأخر بلا دفعات منذ 3 أشهر»: شرط صف «⚡ اليوم» حرفيًّا، ويحترم «صحيح، لم يدفع»
//   • الملخّص: buildCollection (معادلة كشف التحصيل وحسابات المكتب) لا حساب موازٍ
//
// «مراجعة» لا «إقفال محاسبي»: لا يُكتب شيء ولا يُصحَّح شيء آليًّا. كل بند سؤال
// للمكتب بزر إصلاح وزر «صحيح، لا خطأ». ومفتاح البند يحمل بصمة القيم التي بُني
// عليها: إن تغيّرت البيانات عاد البند، وإلا بقي مُخفًى.
//
// دوال نقية بلا شبكة: تستدعيها الصفحة ومهمة الملخّص اليومي، وتختبرها tests/monthly-review.js.
// ============================================================

import { unitTitle } from "./domain";
import { auditOffice, groupFindings, groupTitle } from "./integrity";
import { contractState, isVacant, unitVatApplies, splitVat, installmentsSum, defaultTermPeriods, type Frequency, type VatSettings } from "./contracts";
import { nearMissAmount, contractRemaining, statusWindows } from "./contract-state";
import { buildCollection } from "./collection";
import { sumAllExpenses, sumExpenses, feeAt, type FeeHistoryRow } from "./expenses";
import { periodBounds } from "./office-ledger";
import { countAr, dayAr } from "./utils";
import type { PastVat } from "./documents";

export type ReviewSeverity = "critical" | "warn";
export type ReviewItem = {
  /** مفتاح ثابت للإخفاء: نوع البند + معرّفاته + بصمة قيمه (≤ 200 حرف) */
  key: string;
  severity: ReviewSeverity;
  title: string;
  detail: string;
  propertyId?: string;
  tenantId?: string;
  paymentId?: string;
  fix: { label: string; href: string };
};
export type ReviewSectionKey = "data" | "payments" | "expenses" | "stale";
export type ReviewSection = { key: ReviewSectionKey; title: string; note: string; items: ReviewItem[] };
export type ReviewSummary = {
  /** مجموع دفعات الشهر بعد طرح العكوس — كـ«قُبض هذا الشهر» في اللوحة وكشف التحصيل */
  collected: number;
  /** كل مصروفات العقارات في الشهر، ومنها ما يُخصم من الملّاك */
  expenses: number;
  ownerExpenses: number;
  /** أتعاب الإدارة المحتسبة (قبل ضريبتها) وضريبتها — كدفتر «حسابات المكتب». null = لا أتعاب محدَّدة في أي عقار */
  fees: number | null;
  feeVat: number | null;
  /** سندات القبض الصادرة في الشهر (RC-) */
  receipts: number;
  /** عدد الدفعات الصحيحة في الشهر (بلا العكوس وما عُكس) */
  payments: number;
};
export type MonthlyReview = {
  month: string; from: string; to: string; label: string;
  sections: ReviewSection[];
  /** البنود التي أخفاها المكتب بـ«صحيح، لا خطأ» وما زالت بياناتها كما هي */
  dismissed: ReviewItem[];
  total: number;
  summary: ReviewSummary | null;
};

export type ReviewInput = {
  /** عقارات المكتب الحقيقية (بلا التجريبي) ووحداتها في tenants — بإعداد الضريبة الفعلي (effectiveVatProperty) كاللوحة */
  properties: any[];
  /** كل دفعات المكتب (ليس الشهر وحده): التكرار وما قبل الدفعة يحتاجان ما حولها */
  payments: any[];
  /** كل مصروفات المكتب */
  expenses: any[];
  /** أرشيف المستأجرين السابقين — لفحص البيانات (إعادة التأجير لا تُعدّ تجديدًا مبكرًا) */
  past?: any[];
  /** اليوم بتوقيت الرياض YYYY-MM-DD */
  today: string;
  /** مفاتيح البنود المُخفاة (review_dismissals.item_key) */
  dismissed?: Iterable<string>;
  /** «صحيح، لم يدفع» (snoozeMap من review_dismissals، مع نسخة المتصفح القديمة): tenantId ← حتى تاريخ */
  snooze?: Record<string, string>;
  /** إعدادات المكتب لنوافذ الحالة */
  office?: { due_soon_days?: number | null; due_imminent_days?: number | null; expiring_days?: number | null; vat_number?: string | null } | null;
  /** الملخّص المالي — لمن له «الاطلاع على الأرقام المالية» فقط */
  withSummary?: boolean;
  /** عقارات الملخّص كما يقرأها دفتر «حسابات المكتب» (خام، والمؤرشفة معها). الافتراضي properties */
  summaryProperties?: any[];
  feeHistory?: FeeHistoryRow[];
  pastVat?: PastVat;
};

// ── أدوات صغيرة ─────────────────────────────────────────────
const num = (v: any) => Number(v) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;
const sar = (n: number) => { const v = r2(n); return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const day = (s: any) => String(s || "").slice(0, 10);
const RIYADH = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }) : null;
/** يوم الرياض لطابع زمني (created_at يُخزَّن UTC) */
const riyadhDay = (ts: any) => {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  return RIYADH ? RIYADH.format(d) : d.toISOString().slice(0, 10);
};
const daysApart = (a: string, b: string) => Math.abs(Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000));
const addDays = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** بصمة قصيرة ثابتة (FNV-1a 32) — مفتاح البند يتغيّر إن تغيّرت القيم التي بُني عليها */
export function fp(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** الشهر السابق لليوم (بتوقيت الرياض) بصيغة YYYY-MM */
export function previousMonth(todayISO: string): string {
  const y = Number(todayISO.slice(0, 4)), m = Number(todayISO.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

const unitHref = (pid?: string | null, unit?: string | null) =>
  pid ? `/dashboard/property?p=${pid}${unit ? `&q=${encodeURIComponent(String(unit))}` : ""}` : "/dashboard/property";

const vatOf = (t: any, p: any): VatSettings => ({ enabled: !!p?.vat_enabled && unitVatApplies(t, p), rate: num(p?.vat_rate) || 15, inclusive: p?.vat_inclusive !== false });
const termOf = (t: any) => ({ ...t, contract_periods: num(t.contract_periods) > 0 ? num(t.contract_periods) : defaultTermPeriods((t.payment_frequency || "monthly") as Frequency) });
/** الدفعة داخل مدة العقد الحالية؟ (التجديد يبدأ مدة جديدة) — نفس قاعدة كشف التحصيل */
const inTerm = (x: any, t: any) => {
  const b = t?.term_started_at ? String(t.term_started_at) : null;
  return !b || /infinity/.test(b) || String(x.created_at || "") >= b;
};

/**
 * الدفعات «الصحيحة»: موجبة ولم تُعكس. صفوف العكس (سالبة) ليست أخطاء، وتُسقط معها
 * الدفعة التي عكستها — بالمطابقة نفسها في كشف التحصيل: reverses أولًا، ثم (للعكوس
 * القديمة بلا reverses) أول دفعة للمستأجر نفسه بالمبلغ نفسه.
 */
export function cleanPayments(payments: any[]): any[] {
  const pos = (payments || []).filter((x) => num(x.amount) > 0 && !x.reverses);
  const dropped = new Set<string>();
  for (const rev of (payments || []).filter((x) => num(x.amount) < 0 || x.reverses)) {
    if (!(num(rev.amount) < 0)) continue;
    const amt = Math.abs(num(rev.amount));
    const hit = (rev.reverses && pos.find((x) => !dropped.has(x.id) && x.id === rev.reverses))
      || pos.find((x) => !dropped.has(x.id) && String(x.tenant_id) === String(rev.tenant_id) && Math.abs(num(x.amount) - amt) < 0.01);
    if (hit) dropped.add(hit.id);
  }
  return pos.filter((x) => !dropped.has(x.id));
}

const byTime = (a: any, b: any) => day(a.paid_on).localeCompare(day(b.paid_on)) || String(a.created_at || "").localeCompare(String(b.created_at || ""));

// ── الكاشفات ─────────────────────────────────────────────────

/** (أ) فحص البيانات: الحرج والمراجعة فقط، مجمّعة كصفحة «🔍 فحص البيانات» */
/** عنوان فحص البيانات الذي يكرّر بند «دفعة أكبر من المتبقي من العقد» لنفس المستأجر */
export const OVER_CONTRACT_TITLE = "المدفوع أكثر من قيمة العقد";

function dataItems(props: any[], payments: any[], expenses: any[], past: any[], overTenants: Set<string> = new Set()): ReviewItem[] {
  /* (16 ديسمبر، قرار عبيد) المستأجر الذي ظهرت دفعته في «دفعات الشهر» كأكبر من المتبقي لا يُعاد في
     فحص البيانات بـ«المدفوع أكثر من قيمة العقد» — نفس المشكلة، وبند الدفعة أدق (يسمّي الدفعة) */
  const findings = auditOffice(props, payments, expenses, past)
    .filter((f) => f.severity === "critical" || f.severity === "warn")
    .filter((f) => !(f.title === OVER_CONTRACT_TITLE && f.tenantId && overTenants.has(String(f.tenantId))));
  return groupFindings(findings).map((g) => {
    const n = g.items.length, f = g.items[0];
    const place = (x: any) => [x.propertyName, x.unit ? `${unitTitle("وحدة", x.unit, "plain")}` : "", x.tenantName].filter(Boolean).join(" · ");
    const sig = g.items.map((x) => `${x.id}|${x.detail || ""}|${x.title}`).sort().join(";");
    return {
      key: `d:${fp(g.key)}:${fp(sig)}`,
      severity: g.severity as ReviewSeverity,
      title: n === 1 ? f.title : `${groupTitle(g.title)} — ${countAr(n, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}`,
      detail: n === 1 ? [place(f), f.detail || f.why].filter(Boolean).join(" — ") : [g.why, g.fix ? `ما تفعله: ${g.fix}` : ""].filter(Boolean).join(" "),
      propertyId: n === 1 ? f.propertyId : undefined,
      tenantId: n === 1 ? f.tenantId : undefined,
      fix: n === 1 && f.propertyId ? { label: "افتح الوحدة", href: unitHref(f.propertyId, f.unit) } : { label: "افتح فحص البيانات", href: "/dashboard/health" },
    };
  });
}

/** (ب) دفعات الشهر التي تبدو غير صحيحة */
function paymentItems(props: any[], payments: any[], from: string, to: string, todayISO: string): ReviewItem[] {
  const out: ReviewItem[] = [];
  const tById: Record<string, { t: any; p: any }> = {};
  for (const p of props) for (const t of p.tenants || []) tById[t.id] = { t, p };
  const clean = cleanPayments(payments).filter((x) => !x.is_demo);
  const inMonth = (x: any) => day(x.paid_on) >= from && day(x.paid_on) <= to;
  const place = (t: any, p: any, x?: any) => [p?.name, (t?.unit ?? x?.unit_label) ? `وحدة ${t?.unit ?? x?.unit_label}` : "", t?.name ?? x?.payer_name].filter(Boolean).join(" · ");

  /* رصيد المدة لكل مستأجر قبل كل دفعة: الافتتاحي (ما يعكسه العدّاد ولم يُسجَّل) + دفعات المدة قبلها — كبناء كشف التحصيل */
  const rentByTenant: Record<string, any[]> = {};
  for (const x of clean) if (x.tenant_id && tById[x.tenant_id] && (x.applies_to || "rent") === "rent") (rentByTenant[x.tenant_id] ||= []).push(x);
  const before: Record<string, number> = {};
  const opening: Record<string, number> = {};
  for (const [tid, list] of Object.entries(rentByTenant)) {
    const { t } = tById[tid];
    list.sort(byTime);
    const term = list.filter((x) => inTerm(x, t));
    const recorded = term.reduce((a, x) => a + num(x.amount), 0);
    const counted = installmentsSum(termOf(t), num(t.paid_periods)) + num(t.partial_amount);
    opening[tid] = Math.max(0, r2(counted - recorded));
    let run = opening[tid];
    for (const x of term) { before[x.id] = r2(run); run += num(x.amount); }
  }

  for (const x of clean) {
    const tp = x.tenant_id ? tById[x.tenant_id] : null;
    const t = tp?.t, p = tp?.p;
    const amt = num(x.amount);
    const created = riyadhDay(x.created_at);

    // ١) بتاريخ في المستقبل: بعد يوم تسجيلها، أو بعد اليوم
    const future = (created && day(x.paid_on) > created) || day(x.paid_on) > todayISO;
    if (future && (inMonth(x) || (created >= from && created <= to))) {
      out.push({ key: `f:${x.id}:${fp(`${day(x.paid_on)}|${amt}`)}`, severity: "critical",
        title: `دفعة ${sar(amt)} بتاريخ في المستقبل (${dayAr(x.paid_on)})`,
        detail: `${place(t, p, x)} — سُجّلت يوم ${created || "—"} بتاريخ سداد بعده. تظهر في كشوف شهر لم يأتِ بعد.`,
        propertyId: x.property_id || p?.id, tenantId: x.tenant_id || undefined, paymentId: x.id,
        fix: { label: "افتح سجل الدفعات", href: unitHref(x.property_id || p?.id, t?.unit) } });
    }

    if (!inMonth(x) || !t || !p || isVacant(t) || t.covered_by) continue;
    if ((x.applies_to || "rent") !== "rent" || x.fee_exempt) continue;
    const v = vatOf(t, p);
    const term = inTerm(x, t);

    // ٢) قريبة من المتوقَّع وليست مثله — قاعدة v130 نفسها
    const inst = num(x.rent_at_payment) > 0 ? num(x.rent_at_payment) : num(t.rent_amount);
    if (inst > 0) {
      const prior = term ? num(before[x.id]) : 0;
      const part = term ? r2(prior - Math.floor(prior / inst + 1e-9) * inst) : 0;
      const sug = nearMissAmount(amt, { installment: inst, partialPaid: part > 0.009 ? part : 0, vat: v });
      if (sug !== null) {
        /* دفعة جزئية أكملتها دفعة تالية: «891 ثم 9» — الرصيد بعدهما يعود على حدّ قسط كامل */
        const unit = v.enabled && !v.inclusive ? splitVat(inst, v).total : inst;
        const next = (rentByTenant[x.tenant_id] || []).filter((y) => y.id !== x.id && byTime(y, x) > 0 && daysApart(day(y.paid_on), day(x.paid_on)) <= 45);
        let credit = part + amt, completed = false;
        for (const y of next) {
          credit = r2(credit + num(y.amount));
          const rem = r2(credit - Math.floor(credit / unit + 1e-9) * unit);
          if (rem < 0.5 || unit - rem < 0.5) { completed = true; break; }
        }
        if (!completed) {
          out.push({ key: `n:${x.id}:${fp(`${amt}|${sug}|${inst}`)}`, severity: "warn",
            title: `دفعة ${sar(amt)} قريبة من ${sar(sug)} وليست مثلها`,
            detail: `${place(t, p)} — بتاريخ ${dayAr(x.paid_on)}، ${amt > sug ? "زيادة" : "نقص"} ${sar(Math.abs(amt - sug))} ريال عن المتوقَّع. خطأ في الكتابة؟`,
            propertyId: p.id, tenantId: t.id, paymentId: x.id,
            fix: { label: "افتح سجل الدفعات", href: unitHref(p.id, t.unit) } });
        }
      }
    }

    // ٣) أكبر من المتبقي من قيمة العقد عند تسجيلها
    if (term && num(t.rent_amount) > 0) {
      const rem = contractRemaining(t, v);
      const totalMax = v.enabled && !v.inclusive ? splitVat(rem.total, v).total : rem.total;
      const left = r2(totalMax - num(before[x.id]));
      const tol = Math.max(1, rem.total * 0.001);
      if (amt > Math.max(0, left) + tol) {
        out.push({ key: `o:${x.id}:${fp(`${amt}|${totalMax}|${num(before[x.id])}`)}`, severity: "critical",
          title: `دفعة ${sar(amt)} أكبر من المتبقي من العقد`,
          detail: `${place(t, p)} — المتبقي من قيمة المدة (${sar(totalMax)}) كان ${sar(Math.max(0, left))} ريال يوم ${dayAr(x.paid_on)}، فالزيادة ${sar(amt - Math.max(0, left))}. مبلغ خاطئ، أو سداد مقدَّم لمدة جديدة يحتاج تجديد العقد.`,
          propertyId: p.id, tenantId: t.id, paymentId: x.id,
          fix: { label: "افتح سجل الدفعات", href: unitHref(p.id, t.unit) } });
      }
    }
  }

  // ٤) تكرار محتمل: المستأجر نفسه، المبلغ نفسه، خلال 3 أيام، وكلتاهما غير معكوسة
  const byTenant: Record<string, any[]> = {};
  for (const x of clean) if (x.tenant_id) (byTenant[x.tenant_id] ||= []).push(x);
  for (const list of Object.values(byTenant)) {
    list.sort(byTime);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (daysApart(day(a.paid_on), day(b.paid_on)) > 3) continue;
      if (Math.abs(num(a.amount) - num(b.amount)) >= 0.01) continue;
      if ((a.applies_to || "rent") !== (b.applies_to || "rent")) continue;
      if (!inMonth(a) && !inMonth(b)) continue;
      const tp = tById[a.tenant_id];
      const ids = [a.id, b.id].sort();
      out.push({ key: `p2:${ids[0]}:${ids[1]}`, severity: "warn",
        title: `دفعتان بالمبلغ نفسه (${sar(num(a.amount))}) خلال ${countAr(daysApart(day(a.paid_on), day(b.paid_on)) || 0, "يوم واحد", "يومين", "أيام", "يومًا").replace(/^0 يومًا$/, "اليوم نفسه")}`,
        detail: `${place(tp?.t, tp?.p, a)} — ${dayAr(a.paid_on)} و${dayAr(b.paid_on)}. إن سُجّلت مرتين بالخطأ فاعكس إحداهما؛ وإن كانتا دفعتين فعلًا فلا شيء عليك.`,
        propertyId: a.property_id || tp?.p?.id, tenantId: a.tenant_id, paymentId: b.id,
        fix: { label: "افتح سجل الدفعات", href: unitHref(a.property_id || tp?.p?.id, tp?.t?.unit) } });
    }
  }
  return out;
}

/** (ج) مصروفات الشهر: تكرار محتمل، ومبلغ صفر أو سالب */
function expenseItems(props: any[], expenses: any[], from: string, to: string): ReviewItem[] {
  const out: ReviewItem[] = [];
  const pName: Record<string, string> = Object.fromEntries(props.map((p) => [p.id, p.name]));
  const mine = (expenses || []).filter((e) => e.property_id && pName[e.property_id] !== undefined);
  const inMonth = (e: any) => day(e.spent_on) >= from && day(e.spent_on) <= to;
  for (const e of mine) {
    if (inMonth(e) && !(num(e.amount) > 0)) {
      out.push({ key: `e0:${e.id}:${fp(String(e.amount))}`, severity: "critical",
        title: `مصروف بمبلغ ${sar(num(e.amount))}`,
        detail: `${pName[e.property_id]} — بتاريخ ${day(e.spent_on)}. المصروف يجب أن يكون أكبر من صفر.`,
        propertyId: e.property_id, fix: { label: "افتح العقار ← المصروفات", href: `/dashboard/property?p=${e.property_id}` } });
    }
  }
  const byProp: Record<string, any[]> = {};
  for (const e of mine) if (num(e.amount) > 0) (byProp[e.property_id] ||= []).push(e);
  for (const list of Object.values(byProp)) {
    list.sort((a, b) => day(a.spent_on).localeCompare(day(b.spent_on)));
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (daysApart(day(a.spent_on), day(b.spent_on)) > 1) continue;
      if (Math.abs(num(a.amount) - num(b.amount)) >= 0.01) continue;
      if (String(a.category || "other") !== String(b.category || "other")) continue;
      if (!inMonth(a) && !inMonth(b)) continue;
      /* وحدتان مختلفتان (نظافة شقة 3 وشقة 5) ليستا تكرارًا، ولا مصروفان متكرران من قالبين (راتبا حارسين) */
      if (a.unit && b.unit && String(a.unit) !== String(b.unit)) continue;
      if (a.recurring_id && b.recurring_id) continue;
      const ids = [a.id, b.id].sort();
      out.push({ key: `e2:${ids[0]}:${ids[1]}`, severity: "warn",
        title: `مصروفان متطابقان (${sar(num(a.amount))})`,
        detail: `${pName[a.property_id]} — التصنيف نفسه والمبلغ نفسه يومَي ${day(a.spent_on)} و${day(b.spent_on)}. إن سُجّل مرتين فاحذف أحدهما.`,
        propertyId: a.property_id, fix: { label: "افتح العقار ← المصروفات", href: `/dashboard/property?p=${a.property_id}` } });
    }
  }
  return out;
}

/** (16 ديسمبر) «صحيح، لم يدفع» محفوظ في الخادم: review_dismissals بمفتاح snooze:<tenantId> وحقل until.
 *  يُقرأ في «⚡ اليوم» و«مراجعة الشهر» ورسالة تليجرام الشهرية، فيصحّ على كل الأجهزة. */
export const SNOOZE_PREFIX = "snooze:";
export function snoozeMap(rows: { item_key?: any; until?: any }[] | null | undefined, todayISO: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows || []) {
    const k = String(r?.item_key || "");
    const u = day(r?.until);
    if (!k.startsWith(SNOOZE_PREFIX) || !u || u <= todayISO) continue;
    const id = k.slice(SNOOZE_PREFIX.length);
    if (!out[id] || u > out[id]) out[id] = u;
  }
  return out;
}

/** (د) متأخر بلا أي دفعة منذ 3 أشهر — شرط صف «⚡ اليوم» حرفيًّا، ويحترم «صحيح، لم يدفع» */
export function staleUnits(props: any[], payments: any[], todayISO: string, snooze: Record<string, string> = {}, office?: ReviewInput["office"]) {
  const since90 = addDays(todayISO, -90);
  const paidRecently = new Set((payments || []).filter((x) => day(x.paid_on) >= since90 && num(x.amount) > 0).map((x) => String(x.tenant_id)));
  const out: { t: any; p: any; st: ReturnType<typeof contractState> }[] = [];
  for (const p of props) {
    const g = statusWindows(p, office || undefined);
    for (const t of p.tenants || []) {
      const st = contractState(t, g);
      if (!(st.amountDue > 0 && st.unpaid >= 1 && !isVacant(t) && !t.covered_by && !t.litigation)) continue;
      const c = day(t.created_at);
      if (!c || c > since90) continue;
      if (paidRecently.has(String(t.id))) continue;
      if (snooze[t.id] && snooze[t.id] > todayISO) continue;
      out.push({ t, p, st });
    }
  }
  return out;
}

function staleItems(props: any[], payments: any[], todayISO: string, snooze: Record<string, string>, office?: ReviewInput["office"]): ReviewItem[] {
  return staleUnits(props, payments, todayISO, snooze, office).map(({ t, p, st }) => ({
    /* البصمة من بيانات الوحدة المُدخلة لا من مرور الوقت: يبقى «صحيح، لا خطأ» حتى تُسجَّل دفعة أو يُعدَّل العقد */
    key: `s:${t.id}:${fp(`${num(t.paid_periods)}|${num(t.partial_amount)}|${num(t.carried_debt)}|${num(t.rent_amount)}|${day(t.contract_start)}`)}`,
    severity: "warn" as const,
    title: `لا دفعة منذ 3 أشهر وعليه متأخر — ${t.name || "مستأجر"}`,
    detail: `${p.name} · ${unitTitle("وحدة", t.unit, "plain")} — متأخر ${sar(st.amountDue)} ريال (${countAr(st.unpaid, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}). فعلًا لم يدفع، أم استلمت ولم تسجّل؟`,
    propertyId: p.id, tenantId: t.id,
    fix: { label: "سجّل الدفعة", href: unitHref(p.id, t.unit) },
  }));
}

/** (هـ) ملخّص حسابات الشهر — من حاسبات اللوحة نفسها، لا أرقام موازية */
export function monthSummary(input: { properties: any[]; payments: any[]; expenses: any[]; from: string; to: string;
  feeHistory?: FeeHistoryRow[]; pastVat?: PastVat; issuer?: { vat_number?: string | null } | null }): ReviewSummary {
  const props = (input.properties || []).filter((p) => !p.is_demo);
  const ids = new Set(props.map((p) => p.id));
  const inM = (d: any) => day(d) >= input.from && day(d) <= input.to;
  const pays = (input.payments || []).filter((x) => !x.is_demo && !x.association_id && !x.owner_id && ids.has(x.property_id) && inM(x.paid_on))
    .sort((a, b) => day(a.paid_on).localeCompare(day(b.paid_on)));
  const exps = (input.expenses || []).filter((e) => ids.has(e.property_id) && inM(e.spent_on));
  const tenants = props.flatMap((p) => (p.tenants || []).map((t: any) => ({ ...t, property_id: t.property_id || p.id })));
  const { fin } = buildCollection({
    periodPayments: pays, allTenantPayments: [], expenses: exps, tenants,
    properties: props.map((p) => feeAt(p, input.feeHistory || [], input.to)),
    pastVat: input.pastVat, issuer: input.issuer || {}, from: input.from, to: input.to,
  });
  const hasFees = props.some((p) => (p.mgmt_fee_mode === "fixed" ? num(p.mgmt_fee_amount) > 0 : num(p.mgmt_fee_pct) > 0))
    || (input.feeHistory || []).some((h) => ids.has(h.property_id));
  return {
    collected: r2(pays.reduce((a, x) => a + num(x.amount), 0)),
    expenses: sumAllExpenses(exps as any),
    ownerExpenses: sumExpenses(exps as any),
    fees: hasFees ? fin.fee : null,
    feeVat: hasFees ? fin.feeVat : null,
    receipts: pays.filter((x) => x.receipt_no && num(x.amount) > 0 && !x.reverses).length,
    payments: cleanPayments(pays).length,
  };
}

// ── المراجعة كاملة ───────────────────────────────────────────

export const SECTION_META: Record<ReviewSectionKey, { title: string; note: string }> = {
  data:     { title: "🔍 أخطاء في البيانات", note: "من «فحص البيانات» — حالتها اليوم، لا في الشهر وحده." },
  payments: { title: "💰 دفعات الشهر تحتاج نظرة", note: "مبلغ قريب من المتوقَّع وليس هو، أو مكرّر، أو بتاريخ في المستقبل، أو أكبر من المتبقي من العقد." },
  expenses: { title: "🧾 مصروفات الشهر تحتاج نظرة", note: "مصروف مسجّل مرتين على ما يبدو، أو بمبلغ غير صحيح." },
  stale:    { title: "🔎 متأخر بلا دفعات منذ 3 أشهر", note: "حالتها اليوم: فعلًا لم يدفع، أم استلمت ولم تسجّل؟" },
};

/**
 * يبني مراجعة شهر واحد (YYYY-MM، بتوقيت الرياض).
 * البنود المُخفاة تخرج من الأقسام إلى dismissed — وتعود إن تغيّرت بصمتها.
 */
export function buildMonthlyReview(input: ReviewInput, month: string): MonthlyReview {
  const b = periodBounds(month) || periodBounds(previousMonth(input.today))!;
  const live = (input.properties || []).filter((p) => !p.is_demo && !p.archived_at);
  const payItems = paymentItems(live, input.payments || [], b.from, b.to, input.today);
  const overTenants = new Set(payItems.filter((it) => it.key.startsWith("o:") && it.tenantId).map((it) => String(it.tenantId)));
  const sections: ReviewSection[] = [
    { key: "data", ...SECTION_META.data, items: dataItems(live, input.payments || [], input.expenses || [], input.past || [], overTenants) },
    { key: "payments", ...SECTION_META.payments, items: payItems },
    { key: "expenses", ...SECTION_META.expenses, items: expenseItems(live, input.expenses || [], b.from, b.to) },
    { key: "stale", ...SECTION_META.stale, items: staleItems(live, input.payments || [], input.today, input.snooze || {}, input.office) },
  ];
  const gone = new Set(input.dismissed || []);
  const dismissed: ReviewItem[] = [];
  const rank: Record<ReviewSeverity, number> = { critical: 0, warn: 1 };
  for (const s of sections) {
    /* مفتاح واحد لكل بند — دفعة واحدة لا تظهر مرتين في القسم نفسه */
    const seen = new Set<string>();
    s.items = s.items.filter((it) => (seen.has(it.key) ? false : (seen.add(it.key), true)));
    dismissed.push(...s.items.filter((it) => gone.has(it.key)));
    s.items = s.items.filter((it) => !gone.has(it.key)).sort((x, y) => rank[x.severity] - rank[y.severity]);
  }
  const summary = input.withSummary
    ? monthSummary({ properties: input.summaryProperties || input.properties, payments: input.payments, expenses: input.expenses,
        from: b.from, to: b.to, feeHistory: input.feeHistory, pastVat: input.pastVat, issuer: input.office || null })
    : null;
  return { month: b.from.slice(0, 7), from: b.from, to: b.to, label: b.label, sections, dismissed,
    total: sections.reduce((a, s) => a + s.items.length, 0), summary };
}

/** كل البنود الظاهرة مرتّبة بالخطورة — للرسالة الشهرية */
export const reviewItems = (r: MonthlyReview) => r.sections.flatMap((s) => s.items)
  .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));

export const REVIEW_URL = "https://app.watheqapp.com/dashboard/review";

/** رسالة تليجرام الشهرية (HTML): العدد وثلاثة أمثلة والرابط — أو «لا شيء يحتاج مراجعة» */
export function reviewNudgeText(r: MonthlyReview): string {
  const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (!r.total) return `🗓️ <b>مراجعة شهر ${esc(r.label)}</b>: ✓ لا شيء يحتاج مراجعة`;
  const n = countAr(r.total, "شيء واحد يحتاج", "شيئان يحتاجان", "أشياء تحتاج", "شيئًا يحتاج");
  const lines = [`🗓️ <b>مراجعة شهر ${esc(r.label)}</b>: ${n} نظرة`];
  for (const it of reviewItems(r).slice(0, 3)) lines.push(`• ${esc(it.title)}`);
  if (r.total > 3) lines.push(`… و${r.total - 3} غيرها`);
  lines.push("", REVIEW_URL);
  return lines.join("\n");
}
