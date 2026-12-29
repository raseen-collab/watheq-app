"use client";
import EndedContracts from "@/components/EndedContracts";
import { contractEnded } from "@/lib/contract-ended";
import { searchTenants } from "@/lib/tenant-search";
import { PropertyPicker, PICK_MIN } from "@/components/PropertySelect";
import { withUnitWord } from "@/lib/domain";
import { wqConfirm } from "@/lib/confirm";
import { TransferNote } from "@/components/TransferNote";
import { friendlyError, systemGap } from "@/lib/friendlyError";
import { LIMIT_MSG, atLimit, type LimitsWire } from "@/lib/entitlements";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { InfoTip } from "@/components/HoaRound3";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase-client";
import { cleanMeters, metersCountLine, METER_TYPE_AR, MAX_METERS, type PropertyMeter } from "@/lib/meters";
import { officeId, getOffice, ROLE_LABEL, OWNER_PERMS } from "@/lib/office";
import { snoozeMap, SNOOZE_PREFIX } from "@/lib/monthly-review";
import { arDate, termRentPaidOf, pastVatOf , startInEnglish , toOwnerReportPayment } from "@/lib/documents";
import { sellerOf, taxInvoiceGaps, isValidVatNo, cleanVatNo } from "@/lib/einvoice";
import { annualRentRoll } from "@/lib/income";
import { unitStatus, unitStatusLabel, arrearsOf, firstDueOutOfRange, dateDistanceAr, contractRemaining, excessOverRemaining, nearDuplicatePayment, renewalTooEarly, gregorianAr, recentCovers, vatInclusiveSlip, renewalDue, nearMissAmount } from "@/lib/contract-state";
import type { ComplianceItem } from "@/lib/compliance";
import { fetchAllRows } from "@/lib/fetch-all";
import { hijriShort, hijriText, parseHijriInput } from "@/lib/hijri";
import { sar, waLink, today, WATHEQ_WA, openExternal, daysAr, countAr, normalizeSearch, csvCell, riyadhDate, dayAr } from "@/lib/utils";
import { endNoticeText, endNoticeTextEn, meterNoticeText, meterNoticeTextEn, noticeTermsOf, acDripNoticeText, acDripNoticeTextEn, ownerAlertText,
  reminderText, reminderTextEn, receiptMsg, receiptMsgEn, type ReminderInput } from "@/lib/tenant-messages";
import { pickMsg, normLang, suggestLang, MSG_LANGS, langLabel, type MsgLang } from "@/lib/msg-lang";
import { unitWordEn } from "@/lib/docEn";
import { effectiveVatProperty, contractState, expectedNext12, buildSchedule, FREQUENCIES, freqLabel, freqShort, freqMonths, periodsPerYear, customMonths, normalizeFreq, derivedEndDate, renewContract, needsRenewal, applyPayment, splitVat, isCommercial, isVacant, settleDeposit, depositPlan, type DepositPlan, unitVatApplies,
  vacancyDays, TURNOVER_CHECKLIST, defaultTermPeriods, parseDate, dueWithVat, rentWithVat, withVat, unitVat, firstDueGap, installmentAt, nextInstallmentDue, type Frequency } from "@/lib/contracts";
import { PROPERTY_TYPES, typeLabel, unitLabel, typeIcon, unitWordFor, unitTitle, unitInMsg } from "@/lib/domain";
import { statementHTML, invoiceHTML, propertyStatementHTML, moveOutSettlementHTML, quotationHTML, ownerReportHTML, ownerReportFinance, feeInvoiceHTML, receiptHTML, DEFAULT_CHARGES, openDoc, type ChargeRow, type OwnerReportPayment } from "@/lib/documents";
import { whyAmount } from "@/lib/why-amount";
import { owedLine, partialLandsOn } from "@/lib/owed-parts";
import { personChanged, unitChanged, paysAr } from "@/lib/identity-edit";
import { parseDocQuery, paymentsFilter } from "@/lib/doc-search";
import { feeInvoiceCalc, feeInvoiceGaps, feeInvoiceExplain, feePeriodLabel } from "@/lib/fee-invoice";
import OwnerStatementModal from "@/components/OwnerStatementModal";
import ActivityLog from "@/components/ActivityLog";
import { useChoice } from "@/components/ChoiceDialog";
import StatusLegend from "@/components/StatusLegend";
import PropertyStatementModal, { type StatementPeriod } from "@/components/PropertyStatementModal";
import DemoGuide from "@/components/DemoGuide";
import DebtFollowUp from "@/components/DebtFollowUp";
import UnitInvoicesModal from "@/components/UnitInvoicesModal";
import TenantFilesModal from "@/components/TenantFilesModal";
import PropertyDocsModal from "@/components/PropertyDocsModal";
import CollectionStatementModal from "@/components/CollectionStatementModal";
import DueListModal from "@/components/DueListModal";
import ExpensesModal from "@/components/ExpensesModal";
import TrustLedgerModal from "@/components/TrustLedgerModal";
import OwnerLinkModal from "@/components/OwnerLinkModal";
import { TenantLinkModal, TenantPortalInbox, type TenantClaim } from "@/components/TenantPortal";
import { FEE_PERIODS, feeAt, loadFeeHistory, type ExpenseRow } from "@/lib/expenses";
import DateField from "@/components/DateField";
import FirstSteps from "@/components/FirstSteps";
import SetupRequestModal from "@/components/SetupRequestModal";
import EjarNumbersModal from "@/components/EjarNumbersModal";
import EjarTransfers, { saveEjarTransfer, type EjarDraft } from "@/components/EjarTransfers";
import { idHint, phoneHint, sameUnitNo, tenantInputError } from "@/lib/input-limits";
import { missingContractNos, normContractNo, sameContractNo } from "@/lib/ejar";

/** تحويل كل دورة إلى مكافئ شهري لحساب الدخل التقريبي */
const PERIODS_PER_MONTH = new Proxy({} as Record<Frequency, number>, {
  get: (_o, f: string) => f === "daily" ? 30 : f === "weekly" ? 4.33 : 1 / (freqMonths(f) || 1),
});

type Tenant = {
  /** (v105) لغة المراسلة: ar · en · both */
  msg_lang?: string | null;
  id: string; name: string; unit: string | null; phone: string | null; national_id: string | null;
  /** (v85) جوال إضافي اختياري — الأول يبقى الأساسي */
  phone2?: string | null;
  rent_amount: number; contract_start: string | null; contract_end: string | null;
  payment_frequency: string | null; paid_periods: number | null; contract_periods: number | null;
  partial_amount?: number | null;
  /** (schema-v79) ضمن عقد وحدة أخرى — المبلغ والدفعات على الرئيسية */
  covered_by?: string | null;
  litigation?: boolean | null; enforcement_no?: string | null; enforcement_order?: string | null;
  billing_anchor_day?: number | null;
  status?: string | null; notice_date?: string | null; move_out_date?: string | null;
  deposit_amount?: number | null; deposit_deductions?: number | null; deposit_notes?: string | null;
  meter_elec_in?: string | null; meter_elec_out?: string | null;
  elec_account?: string | null; water_account?: string | null;
  /** آخر إشعار «سجّل العداد باسمك» وعدد مراته (schema-v74) */
  elec_notice_at?: string | null; elec_notice_count?: number | null;
  /** لمن أُرسل وعلى أي عداد (v74b) — بعد إعادة التأجير لا يُحسب إشعار السابق للجديد */
  elec_notice_name?: string | null; elec_notice_account?: string | null;
  contract_no?: string | null; calendar?: string | null; first_due?: string | null; vat_mode?: string | null;
  carried_debt?: number | null; carried_debt_note?: string | null;
  /** (v101) القسط الأخير المختلف */
  last_installment?: number | null;
  unit_type?: string | null; rooms?: number | null; baths?: number | null; acs?: number | null;
  meter_water_in?: string | null; meter_water_out?: string | null;
  turnover_checklist?: { label: string; done?: boolean; note?: string | null }[] | null;
};
/** ملاحظة السجل صارت مهمة قابلة للمتابعة: موعد وحالة ونوع */
type Note = {
  id: string; note_date: string; text: string;
  due_date?: string | null; done_at?: string | null; kind?: string | null; unit?: string | null;
};

/** أنواع المهام — للفرز وللونها في السجل */
const NOTE_KINDS: Record<string, { label: string; icon: string }> = {
  maintenance: { label: "صيانة", icon: "🔧" },
  renewal:     { label: "تجديد", icon: "🔁" },
  government:  { label: "حكومي", icon: "🏛️" },
  financial:   { label: "مالي", icon: "💰" },
  other:       { label: "أخرى", icon: "📌" },
};
type Property = {
  id: string; name: string; address: string | null; city: string | null; manager: string | null;
  property_type: string | null; collected: number;
  grace_days?: number | null; soon_days?: number | null; imminent_days?: number | null; expiring_days?: number | null; usage?: string | null;
  vat_enabled?: boolean | null; vat_rate?: number | null; vat_inclusive?: boolean | null;
  mgmt_fee_pct?: number | null;
  /** (v86) نسبة أو مبلغ شهري ثابت */
  mgmt_fee_mode?: "pct" | "fixed" | string | null; mgmt_fee_amount?: number | null;
  mgmt_fee_period?: "month" | "half" | "year" | "once" | string | null; mgmt_fee_on?: string | null;
  owner_name?: string | null;
  /** (v98) جوال المالك — لإبلاغه من صف الوحدة حين لا يتجاوب المستأجر */
  owner_phone?: string | null;
  /** (v99) «أتعابي شاملة الضريبة» — فاتورة الأتعاب وتقرير المالك */
  fee_vat_inclusive?: boolean | null;
  /** (v95) من المؤجّر في الفاتورة: المكتب (العقد باسمه) أو المالك (وكيل معلَن) */
  rent_seller?: "office" | "owner" | string | null; owner_vat_number?: string | null; owner_address?: string | null;
  /** عدادات العقار الرئيسية (schema-v68) — المصعد، الخدمات، الماء… */
  meters?: PropertyMeter[] | null;
  tenants: Tenant[]; property_notes: Note[];
};

/** حالة الصف المعروضة (تشمل «في التنفيذ») */
type RowKey = "vacant" | "litigation" | "incomplete" | "late" | "partial" | "due" | "soon" | "expiring" | "ok";
type Row = { t: Tenant; st: ReturnType<typeof contractState>; key: RowKey };

const ROW_META: Record<RowKey, { label: string; dot: string; cls: string }> = {
  vacant:     { label: "شاغرة",        dot: "bg-[#94A3B8]", cls: "bg-[#F1F5F9] text-[#475569]" },
  litigation: { label: "في التنفيذ",  dot: "bg-[#64748B]", cls: "bg-[#EEF1F4] text-[#475569]" },
  late:       { label: "متأخر",        dot: "bg-late",      cls: "bg-[#FBE9E7] text-[#a5322c]" },
  partial:    { label: "سداد جزئي",    dot: "bg-[#EA8C00]", cls: "bg-[#FDF0DC] text-[#9A5B00]" },
  incomplete: { label: "بيانات ناقصة",  dot: "bg-[#7C3AED]", cls: "bg-[#F1EBFC] text-[#5B21B6]" },
  due:        { label: "مستحق",        dot: "bg-[#D97706]", cls: "bg-[#FDECD2] text-[#9A4B00]" },
  soon:       { label: "قريب",         dot: "bg-gold",      cls: "bg-[#FBF1DF] text-[#8a5a11]" },
  /* (26 ديسمبر 2026) الأحمر لما فات أوانه وحده: «ينتهي قريبًا» كهرماني، و«انتهى العقد» أحمر (ENDED_CLS) */
  expiring:   { label: "ينتهي قريبًا", dot: "bg-gold", cls: "bg-[#FBF1DF] text-[#8a5a11]" },
  ok:         { label: "منتظم",        dot: "bg-paid",      cls: "bg-[#E6F4EC] text-[#137a50]" },
};


/**
 * سطر «الدفعة القادمة» تحت المتأخر.
 *
 * طلب مكتب: أن يرى مبلغ القادمة لا تاريخها وحده. والمتأخر يبقى الرقم
 * البارز لأنه المستحق الآن — تقديم القادمة عليه يُنزل المبلغ المتأخر
 * الصغير إلى سطر ثانوي فيُنسى تحصيله.
 * وحين تقع القادمة داخل نافذة «مستحق قريبًا» نجمع الاثنين: المحصّل يزور
 * المستأجر مرة واحدة ويأخذ الكل.
 */

/**
 * حين لا تبقى دفعات في العقد: نقول متى ينتهي وأن التالية مع التجديد.
 * «لا دفعات قادمة في العقد» كانت صحيحة ومُربكة معًا — المكتب يرى
 * دفعة بعد أيام في عقده الورقي، وهي في الحقيقة أول دفعة من التجديد.
 */
function renewalNote(st: ReturnType<typeof contractState>): string {
  if (st.endDate && st.daysToEnd !== null && st.daysToEnd >= 0)
    return `العقد ينتهي ${arDate(st.endDate)} (${st.daysToEnd === 0 ? "اليوم" : `بعد ${daysAr(st.daysToEnd)}`}) — الدفعة التالية مع التجديد`;
  if (st.endDate) return `انتهى العقد ${arDate(st.endDate)} — جدّده لتظهر الدفعات القادمة`;
  return "لا دفعات قادمة في العقد";
}

function UpcomingLine({ st, rent, imminentDays, due: dueIn }: {
  st: ReturnType<typeof contractState>; rent: number; imminentDays: number;
  /** المتأخر شاملًا الضريبة (dueWithVat) — بدونه يُستعمل amountDue كما هو */
  due?: number;
}) {
  if (!st.upcomingDate) return null;
  const due = dueIn ?? st.amountDue;
  const d = st.daysToUpcoming ?? 0;
  const soon = d <= imminentDays;
  return (
    <span className="block font-normal text-muted mt-0.5">
      القادمة {rent > 0 ? <b className="text-ink">{sar(rent)} ريال</b> : null} · <span className="whitespace-nowrap">{arDate(st.upcomingDate)}</span>
      {" · "}{d < 0 ? `حلّت قبل ${d === -1 ? "يوم" : d === -2 ? "يومين" : `${-d} ${-d <= 10 ? "أيام" : "يومًا"}`} — ضمن مهلة السداد` : d === 0 ? "اليوم" : d === 1 ? "غدًا" : d === 2 ? "بعد يومين" : `بعد ${d} ${d <= 10 ? "أيام" : "يومًا"}`}
      {soon && rent > 0 && due > 0 && (
        /* المجموع وحده يُخفي أن جزءًا منه متأخر أصلًا — والمكتب يحتاج أن
           يقول للمستأجر «منها 500 متأخرة من الشهر الماضي». */
        <span className="block text-[#8a5a11] font-semibold">
          اجمعها معًا: {sar(due + rent)} ريال
          <span className="block font-normal">
            <span className="text-late font-semibold">{sar(due)} متأخرة</span> + {sar(rent)} القادمة
          </span>
        </span>
      )}
    </span>
  );
}

/* التصنيف في lib/contract-state (unitStatus) — مشترك مع رابط المالك وتقاريره،
   فلا تعرض اللوحة «مستحق» والتقرير «منتظم» للوحدة نفسها */
function rowKey(t: Tenant, st: ReturnType<typeof contractState>): RowKey {
  return unitStatus(t, st as any) as RowKey;
}

const UNIT_TYPES: Record<string, string> = {
  apartment: "شقة", annex: "شقة ملحق", studio: "استديو", room: "غرفة", shop: "محل", showroom: "معرض", office: "مكتب", warehouse: "مستودع", land: "أرض", villa: "فيلا", other: "أخرى",
};
const PROPERTY_USAGE: Record<string, string> = { families: "سكني — عوائل", singles: "سكني — عزّاب", mixed: "سكني تجاري — عزّاب أو عوائل", commercial: "تجاري" };

/** جمع عربي صحيح: 1 وحدة · 2 وحدتان · 3–10 وحدات · 11+ وحدة */
const LAST_PROP = "watheq.property.last";
/** البحث في وحدات العقار — نفس القاعدة للصفوف ولعدّادات الشرائح ولـ«نظرة عامة» (lib/tenant-search) */
function searchRows<R extends { t: any }>(rows: R[], q: string): R[] {
  return searchTenants(rows, q, ({ t }) => ({ name: t.name, unit: t.unit,
    codes: [t.phone, t.phone2, t.national_id, t.contract_no, t.elec_account, t.water_account] }));
}
function plural(n: number, one: string, two: string, few: string, many = one): string {
  const x = Math.abs(Math.round(n));
  if (x === 1) return `${one}`;
  if (x === 2) return `${two}`;
  if (x >= 3 && x <= 10) return `${x} ${few}`;
  return `${x} ${many}`;
}

const URGENCY: Record<RowKey, number> = { incomplete: 0, late: 1, partial: 2, due: 3, soon: 4, expiring: 5, litigation: 6, vacant: 7, ok: 8 };

export default function PropertyView({ initial, orgName, issuer, compliance, dueSoonDays, dueImminentDays, expiringDays, db, demo = false, limits, archivedFull }: {
  initial: Property[]; orgName: string; issuer?: any; compliance?: ComplianceItem[];
  /** العقارات المؤرشفة كاملة — للكشوف عن فترات قبل أرشفتها فقط */
  archivedFull?: Property[];
  /** حدود الباقة (v67) — القاعدة تمنع، وهذا ينبّه قبل ملء نموذج سيُرفض */
  limits?: LimitsWire;
  dueSoonDays?: number | null; dueImminentDays?: number | null; expiringDays?: number | null;
  /** عميل بديل — صفحة التجربة العامة تمرّر قاعدة في الذاكرة بلا خادم */
  db?: any;
  /** وضع التجربة قبل التسجيل: لا حفظ دائم، وبعض المسارات تُستبدل بدعوة للتسجيل */
  demo?: boolean;
}) {
  const officeExpiring = Math.max(1, Math.min(180, Number(expiringDays) || 60));
  // نوافذ الحالة: افتراضي المكتب، وكل عقار يستطيع تجاوزه من إعداداته
  const officeSoon = Math.max(1, Math.min(60, Number(dueSoonDays) || 10));
  const officeImminent = Math.max(1, Math.min(60, Number(dueImminentDays) || 5));
  const windowsOf = (p?: { soon_days?: number | null; imminent_days?: number | null; expiring_days?: number | null } | null) => ({
    soonDays: Number(p?.soon_days) || officeSoon,
    imminentDays: Number(p?.imminent_days) || officeImminent,
    expiringDays: Number(p?.expiring_days) || officeExpiring,
  });
  const supabase: any = useMemo(() => db || createClient(), [db]);
  const router = useRouter();
  /** يضمن أن كل عقار يحمل مصفوفتيه — يمنع انكسار العرض عند صفٍّ جديد */
  const normalize = (list: Property[]): Property[] =>
    (list || []).map((p) => ({
      ...p,
      tenants: Array.isArray(p?.tenants) ? p.tenants : [],
      property_notes: Array.isArray(p?.property_notes) ? p.property_notes : [],
    }));

  const [rawItems, setItems] = useState<Property[]>(() => normalize(initial));
  /* (10 ديسمبر) بوابة الضريبة: كل حفظ يعيد صف القاعدة الخام — نعيد تطبيقها هنا فلا يرجع الاحتساب بعد التعديل */
  const officeVatNo: string | null = issuer?.vat_number || null;
  /** (v128) «أدير أملاكي بنفسي» — يُخفي لغة المكتب وحقوله (من ملف المكتب، فيراه الموظف والقريب المدعو كذلك) */
  const selfMode = !!issuer?.self_managed;
  const items = useMemo(() => rawItems.map((p) => effectiveVatProperty(p as any, officeVatNo) as unknown as Property), [rawItems, officeVatNo]);
  const [activeId, setActiveId] = useState<string | null>(initial[0]?.id || null);
  // وصول مباشر من صفحة النظرة العامة: ?p=<معرّف العقار>&q=<نص بحث>
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const pid = sp.get("p"); const qq = sp.get("q");
      if (pid && initial.some((x) => x.id === pid)) setActiveId(pid);
      /* (26 ديسمبر 2026) آخر عقار مفتوح: كان كل تحديث للصفحة أو رجوع من قسم آخر يعيد المكتب إلى أول عقار فيبحث من جديد */
      else if (!demo) { const last = localStorage.getItem(LAST_PROP); if (last && initial.some((x) => x.id === last)) setActiveId(last); }
      if (qq) setQ(qq);
      if (sp.get("ended")) { setEndedOpen(true); setTodayOpen(true); sp.delete("ended"); }
      /* (5 ديسمبر 2026 — شكوى مكتب: «مستأجرون لا يظهرون») كان ?q=103 يبقى في العنوان، فكل تحديث
         للصفحة (أو سحب للأسفل على الجوال) يعيد رقم الوحدة إلى خانة البحث بعد مسحها ويُخفي البقية. */
      if (pid || qq || window.location.search.includes("ended=")) { sp.delete("p"); sp.delete("q"); const rest = sp.toString();
        window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash); }
    } catch { /* */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (demo || !activeId) return; try { localStorage.setItem(LAST_PROP, activeId); } catch { /* */ } }, [activeId, demo]);
  /* التجربة العامة: «فتح» من «نظرة عامة» يرجع لهذا العقار ويبحث بالوحدة (DemoClient يبعث الحدث) */
  useEffect(() => {
    const h = (e: any) => { const pid = e?.detail?.pid, qq = e?.detail?.q;
      if (pid && initial.some((x) => x.id === pid)) setActiveId(pid);
      setQ(qq ? String(qq) : ""); if (e?.detail?.ended) setEndedOpen(true); };
    window.addEventListener("watheq:open-prop", h);
    return () => window.removeEventListener("watheq:open-prop", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [modal, setModal] = useState<null | { kind: "newProp" | "editProp" | "tenant" | "afterProp"; id?: string }>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  // ⚖️ التزامات المكتب: تُدار محليًّا وتُزامَن مع بيانات السيرفر عند كل refresh
  const [ownerStmtOpen, setOwnerStmtOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [logFor, setLogFor] = useState<{ id: string; name: string; unit: string } | null>(null);
  const whoEdited = (t: Tenant) => (may("view_activity") ? [{ label: "🕘 مين عدّل هنا؟", run: () => { setLogFor({ id: t.id, name: isVacant(t) ? "الوحدة" : t.name, unit: String(t.unit || "") }); setLogOpen(true); } }] : []);
  const [chatTenant, setChatTenant] = useState<Tenant | null>(null);
  /* حارس النقر المزدوج: على شبكة جوال بطيئة يضغط المحصّل «✔» مرتين قبل أن
     يرد الخادم، فتُسجَّل دفعتان — مال يُضاف للمستأجر بلا سبب. مجموعة
     العمليات الجارية تمنع تكرار العملية نفسها على الوحدة نفسها. */
  const busyRef = useRef<Set<string>>(new Set());
  const [busyTick, setBusyTick] = useState(0);
  const isBusy = (id: string) => busyRef.current.has(id);
  async function once<T>(id: string, fn: () => Promise<T>): Promise<T | undefined> {
    if (busyRef.current.has(id)) return undefined;
    busyRef.current.add(id); setBusyTick((n) => n + 1);
    try { return await fn(); }
    finally { busyRef.current.delete(id); setBusyTick((n) => n + 1); }
  }
  /* عدد رسائل الفريق لكل وحدة — تظهر شارة على الصف فيعرف الجميع أن هناك نقاشًا */
  const [msgCount, setMsgCount] = useState<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    supabase.from("office_messages").select("tenant_id").not("tenant_id", "is", null).limit(2000)
      .then(({ data }: any) => {
        if (!alive) return;
        const m: Record<string, number> = {};
        (data || []).forEach((x: any) => { if (x.tenant_id) m[x.tenant_id] = (m[x.tenant_id] || 0) + 1; });
        setMsgCount(m);
      });
    return () => { alive = false; };
  }, [supabase, items]);
  const chatLookup = useMemo(() => {
    const props: Record<string, string> = {}; const tenants: Record<string, string> = {};
    items.forEach((p) => { props[p.id] = p.name; (p.tenants || []).forEach((t) => { tenants[t.id] = `${unitLabel(p.property_type)} ${t.unit || "—"} — ${t.name}`; }); });
    return { props, tenants };
  }, [items]);
  /* الدخل الشهري في البطاقة = ما قُبض فعلًا هذا الشهر (طلب مكتب تميز)، والمتوقع بجانبه */
  const [collectedThisMonth, setCollectedThisMonth] = useState<number | null>(null);
  /* مصروفات الشهر: ما على المالك (يُخصم في تقريره) وما على المكتب نفسه */
  const [expThisMonth, setExpThisMonth] = useState<{ owner: number; office: number } | null>(null);
  const [expKey, setExpKey] = useState(0);
  /**
   * مفتاح إعادة الجلب: كان الاعتماد على «items» نفسها — وهي مصفوفة تتغيّر
   * هويتها مع كل رسم، فيتكرّر الاستعلام مرتين وثلاثًا في كل تنقّل (ظهر في
   * سجل Sentry). الرقم المجمَّع يتغيّر عند تسجيل دفعة فعلًا لا قبلها،
   * فتُجلب الأرقام مرة واحدة ويخفّ الحمل على القاعدة إلى النصف.
   */
  const paidKey = useMemo(
    () => items.reduce((a, p) => a + (Number(p.collected) || 0)
      + (p.tenants || []).reduce((b, t) => b + (Number(t.paid_periods) || 0), 0), 0),
    [items],
  );
  useEffect(() => {
    if (!activeId) return;
    let alive = true;
    const d = new Date(today() + "T12:00:00"); d.setDate(d.getDate() - 90);
    supabase.from("payments").select("tenant_id").eq("property_id", activeId).gte("paid_on", d.toISOString().slice(0, 10)).gt("amount", 0).limit(5000)
      .then(({ data, error }: any) => { if (alive) setPaidRecently(error ? null : new Set((data || []).map((x: any) => String(x.tenant_id)))); },
        () => { if (alive) setPaidRecently(null); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, items]);
  useEffect(() => {
    if (!activeId) return;
    /* حدود الشهر بتوقيت الرياض — لا بساعة الجهاز */
    const to = today(), from = `${to.slice(0, 7)}-01`;
    let alive = true;
    setCollectedThisMonth(null); setExpThisMonth(null);
    supabase.from("payments").select("amount").eq("property_id", activeId).gte("paid_on", from).lte("paid_on", to).limit(1000)
      .then(({ data }: any) => { if (alive) setCollectedThisMonth((data || []).reduce((a: number, x: any) => a + (Number(x.amount) || 0), 0)); });
    supabase.from("expenses").select("amount, billable").eq("property_id", activeId).gte("spent_on", from).lte("spent_on", to).limit(1000)
      .then(({ data, error }: any) => {
        if (!alive) return;
        if (error) { setExpThisMonth({ owner: 0, office: 0 }); return; }
        let owner = 0, office = 0;
        (data || []).forEach((e: any) => { if (e.billable === false) office += Number(e.amount) || 0; else owner += Number(e.amount) || 0; });
        setExpThisMonth({ owner, office });
      });
    return () => { alive = false; };
  }, [activeId, paidKey, expKey, supabase]);
  /**
   * عرض الوحدات: بطاقات (الجوال دائمًا) أو جدول (الكمبيوتر). الجدول يعرض
   * 25 وحدة في شاشة بدل 5، والعين تمسح عمود الحالة في ثانية — وهو ما
   * يحتاجه مكتب بمئات الوحدات. الاختيار يُحفظ في المتصفح. الترقيم 50/صفحة
   * حتى لا يثقل عقار بـ400 وحدة الصفحة.
   */
  const [view, setView] = useState<"cards" | "table">("cards");
  const [tSort, setTSort] = useState<"urgent" | "due" | "amount" | "unit" | "name">("urgent");
  const [tPage, setTPage] = useState(0);
  /* البطاقات كانت تُرسم كلها: 500 وحدة = 500 عنصر في الصفحة فيثقل الجوال.
     نعرض دفعة ونزيد بالطلب — الجدول مرقَّم أصلًا بـ50. */
  const [cardsShown, setCardsShown] = useState(60);
  /* كثافة الجدول: «مضغوط» يعرض نحو 40% صفوفًا أكثر في الشاشة نفسها —
     فرق محسوس مع مئات الوحدات. الاختيار يُحفظ في المتصفح. */
  const [dense, setDense] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  useEffect(() => { try { setDense(localStorage.getItem("watheq.units.dense") === "1"); } catch { /* */ } }, []);
  const setDensity = (v: boolean) => { setDense(v); try { localStorage.setItem("watheq.units.dense", v ? "1" : "0"); } catch { /* */ } };
  const cellY = dense ? "py-1" : "py-2";
  const PAGE = 50;
  useEffect(() => {
    try {
      const saved = localStorage.getItem("watheq.units.view");
      const wide = window.matchMedia("(min-width: 768px)").matches;
      /* الجدول على شاشة ضيّقة يُخفي أعمدة الحالة والمبلغ والأزرار خارج
         الشاشة. فالبطاقات هي الافتراضي تحت 768px حتى لو حُفظ الجدول —
         والمفتاح ظاهر لمن أرادها. */
      setView(!wide ? "cards" : (saved === "table" || saved === "cards" ? (saved as any) : "table"));
    } catch { /* */ }
  }, []);
  /* (28 نوفمبر — التقييم) «/» يقفز إلى بحث الوحدات من أي مكان في الصفحة (كما في أغلب الأدوات) */
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const el = document.getElementById("units-q") as HTMLInputElement | null;
      if (el) { e.preventDefault(); el.focus(); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  function pickView(v: "cards" | "table") { setView(v); try { localStorage.setItem("watheq.units.view", v); } catch { /* */ } }
  /**
   * دور المستخدم في هذا المكتب. القاعدة تمنع ما لا يحق له (v9) — لكن عرض
   * أزرار سترفضها القاعدة تجربة سيئة، وإظهار أرقام المكتب (أتعاب الإدارة،
   * صافي المالك، روابط الملّاك) لمحصّلٍ ليس من شأنه. نخفيها عرضًا،
   * والحماية الحقيقية تبقى في القاعدة لا هنا.
   */
  const [role, setRole] = useState<string | null>(null);   // null = المالك نفسه
  const [perms, setPerms] = useState<Record<string, boolean>>(OWNER_PERMS);
  useEffect(() => { getOffice(supabase).then((o) => {
    setRole(o?.isOwner ? null : o?.role || null);
    setPerms(o?.isOwner === false ? (o.perms || {}) : OWNER_PERMS);
  }); }, [supabase]);
  const may = (k: string) => perms[k] !== false;           // صلاحية دقيقة
  const canTrust = may("view_financials") || may("record_payments") || may("manage_expenses");
  /* (v140) عدّاد «بانتظار البنك» ومعرّف المكتب لحفظ رسائل إيجار — يُعاد بعد تحميل الصلاحيات */
  const seeMoney = may("view_financials");
  useEffect(() => {
    if (!seeMoney) return;
    void (async () => { try { setEjarOffice(await officeId(supabase)); } catch { /* يبقى بلا حفظ */ } })();
    void loadEjarWaiting();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, seeMoney]);
  const isManager = role === null || role === "manager";   // المالك أو المدير
  /* (15 ديسمبر 2026، طلب مكتب التميز) «إضافة العقارات» صلاحية تُعطى لغير المدير (محاسب مثلًا).
     صريحة (=== true) لا «غير مطفأة»: الموظف قبل v135 لا يحمل المفتاح فلا يظهر له الزر.
     الإضافة لمن صلاحيته «كل العقارات» فقط — العقار الجديد خارج أي قائمة محددة. */
  const canEditProps = isManager || perms.add_properties === true;
  const canAddProps = canEditProps && may("all_properties");
  const canCollect = may("record_payments");
  const ownerNames = Array.from(new Set(items.map((p) => (p.owner_name || "").trim()).filter(Boolean))).sort();
  const [reporting, setReporting] = useState(false);
  const [expensesOpen, setExpensesOpen] = useState(false);
  const [ownerLinkOpen, setOwnerLinkOpen] = useState(false);
  const [doc, setDoc] = useState<null | { title: string; body: string }>(null);
  const [history, setHistory] = useState<null | { tenant: Tenant; rows: any[] }>(null);
  /* (24 نوفمبر 2026) قرارات المال بأزرار مسمّاة — لا «موافق/إلغاء» */
  const [choiceEl, askChoice] = useChoice();
  /* (24 نوفمبر 2026) شريط المحفظة على الجوال: سطر واحد مطوي — كان ~170px قبل العقار نفسه */
  const [pfOpen, setPfOpen] = useState(false);
  /* (24 نوفمبر 2026) الفلاتر: أربعة ظاهرة، والباقي تحت «المزيد» — كانت ثمانية في سطرين */
  const [moreChips, setMoreChips] = useState(false);
  /* (v87) الأمانات: تأمين + حصص عداد مشترك — null مغلقة، tenantId لفتحها على وحدة */
  const [trustFor, setTrustFor] = useState<null | { tenantId: string | null }>(null);
  const [schedule, setSchedule] = useState<Tenant | null>(null);
  /* (12 ديسمبر) «ليش هذا المبلغ؟» — شرح رقم المتأخر بخطوات يتحقق منها المكتب */
  const [why, setWhy] = useState<Tenant | null>(null);
  /* (13 ديسمبر) مراجعة «متأخر بلا أي دفعة مسجّلة منذ 3 أشهر» — حادثة حسام: 6,300 متأخر
     وكل ما عليه رصيد افتتاحي؛ المكتب يستلم ولا يسجّل. مَن دُفع له خلال 90 يومًا لا يُسأل عنه. */
  const [paidRecently, setPaidRecently] = useState<Set<string> | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [snooze, setSnooze] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("wq-review-snooze") || "{}") || {}; } catch { return {}; }
  });
  /* (16 ديسمبر) «صحيح، لم يدفع» يُحفظ في الخادم (review_dismissals: snooze:<id> + until) فيصحّ على
     كل الأجهزة ولا تعدّ رسالة تليجرام الشهرية الوحدة. المتصفح نسخة احتياطية فقط. */
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const oid = await officeId(supabase);
        if (!oid) return;
        const { data, error } = await supabase.from("review_dismissals").select("item_key,until").eq("user_id", oid).ilike("item_key", `${SNOOZE_PREFIX}%`).limit(2000);
        if (error || off) return;
        const srv = snoozeMap(data || [], today());
        setSnooze((m) => { const next = { ...m }; for (const [k, v] of Object.entries(srv)) if (!next[k] || v > next[k]) next[k] = v; return next; });
      } catch { /* بلا جدول أو بلا شبكة: تبقى نسخة المتصفح */ }
    })();
    return () => { off = true; };
  }, [supabase]);
  function snoozeTenant(id: string, until: string | null) {
    setSnooze((m) => {
      const next = { ...m };
      if (until) next[id] = until; else delete next[id];
      const t0 = today();
      for (const k of Object.keys(next)) if (next[k] <= t0) delete next[k];
      try { localStorage.setItem("wq-review-snooze", JSON.stringify(next)); } catch { /* المتصفح يمنع التخزين: يبقى للجلسة */ }
      return next;
    });
    (async () => {
      try {
        const oid = await officeId(supabase);
        if (!oid) return;
        const key = `${SNOOZE_PREFIX}${id}`;
        /* لا تعديل على الجدول: يُحذف القديم ثم يُضاف الجديد */
        await supabase.from("review_dismissals").delete().eq("user_id", oid).eq("item_key", key);
        if (until) await supabase.from("review_dismissals").insert({ user_id: oid, item_key: key, month: `${today().slice(0, 7)}-01`, until });
      } catch { /* تبقى نسخة المتصفح */ }
    })();
  }
  const [renewing, setRenewing] = useState<Tenant | null>(null);
  /* «انتهى العقد، وش صار؟» — تُفتح أيضًا من «نظرة عامة» (?ended=1) */
  const [endedOpen, setEndedOpen] = useState(false);
  const [enforcing, setEnforcing] = useState<Tenant | null>(null);
  const [paying, setPaying0] = useState<Tenant | null>(null);
  /* (13 نوفمبر 2026) الوحدة ضمن عقد وحدة أخرى لا تُسجَّل عليها دفعة: الدفعة على الرئيسية */
  const coverLead = (t: Tenant | null | undefined) => t?.covered_by ? (active?.tenants || []).find((x: Tenant) => x.id === t.covered_by) || null : null;
  function setPaying(t: Tenant | null) {
    if (t?.covered_by) {
      const lead = coverLead(t);
      notify("err", lead ? `${t.unit || ""} ضمن عقد ${lead.unit || lead.name} — سجّل الدفعة على ${lead.unit || lead.name}.` : "هذه الوحدة ضمن عقد وحدة أخرى — سجّل الدفعة على الوحدة الرئيسية.");
      return;
    }
    setPaying0(t);
  }
  /** (جولة 4) دفعات المستأجر الأخيرة لحارس «دفعة مشابهة»، ومبلغ مقترح حين يحوّل ✔ إلى النافذة */
  const [payRecent, setPayRecent] = useState<any[] | null>(null);
  const [payInit, setPayInit] = useState<{ amount: number; why: string; paidOn?: string; reference?: string | null; method?: string; note?: string } | null>(null);
  /* (v140) تحويلات إيجار: النافذة، وعدّاد ما ينتظر البنك، ومسودة رسالة إيجار تُربط بالدفعة بعد حفظها */
  const [ejarTxOpen, setEjarTxOpen] = useState(false);
  const [ejarWaiting, setEjarWaiting] = useState<{ n: number; late: number }>({ n: 0, late: 0 });
  const [ejarOffice, setEjarOffice] = useState<string | null>(null);
  const ejarRef = useRef<EjarDraft | null>(null);
  /* v70: رابط المستأجر — نافذة الرابط، والحوالة المُبلَّغ عنها قيد الاعتماد، ومفتاح تحديث صندوق البلاغات */
  const [tenantLinkFor, setTenantLinkFor] = useState<Tenant | null>(null);
  const [payClaim, setPayClaim] = useState<TenantClaim | null>(null);
  const [inboxKey, setInboxKey] = useState(0);
  /** (جولة 4) تجديد مبكر: سؤال داخل التطبيق قبل فتح نافذة التجديد */
  const [renewAsk, setRenewAsk] = useState<Tenant | null>(null);
  const renewAcked = useRef<string | null>(null);
  const [turnover, setTurnover] = useState<Tenant | null>(null);
  const [remindAll, setRemindAll] = useState(false);

  // ---------- أدوات العرض: بحث / تصفية / فرز / إشعار ----------
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | RowKey>("all");
  /* (25 نوفمبر) «اليوم» مطوي على الجوال افتراضيًّا (يُفتح بلمسة)، ومفتوح على الكمبيوتر */
  const [todayOpen, setTodayOpen] = useState(true);
  /* (26 ديسمبر 2026) الجوال: قائمة مجمّعة وشريط سفلي بدل البطاقات */
  const [phone, setPhone] = useState(false);
  useLayoutEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const f = () => setPhone(m.matches);
    f(); m.addEventListener("change", f);
    document.body.classList.add("wq-prop");
    return () => { m.removeEventListener("change", f); document.body.classList.remove("wq-prop"); };
  }, []);
  const [teamUnread, setTeamUnread] = useState(0);
  useEffect(() => {
    const h = (e: any) => setTeamUnread((Number(e.detail?.unread) || 0) + (Number(e.detail?.myTasks) || 0));
    window.addEventListener("watheq:unread", h);
    return () => window.removeEventListener("watheq:unread", h);
  }, []);
  /* (22 نوفمبر 2026) «أرقام العقار والعدادات» مطويّة افتراضيًّا — ويُتذكّر اختيار المستخدم */
  /* (27 نوفمبر 2026 — مكتب التميز: «خانة دخل العقار اختفت») أرقام العقار مفتوحة افتراضيًّا؛
     من يطويها يبقى اختياره محفوظًا في متصفحه. كانت مطويّة افتراضيًّا منذ 22 نوفمبر فظنّها المكتب حُذفت. */
  /* (28 نوفمبر) على الجوال تبقى مطويّة افتراضيًّا: فتحها يدفع جدول الوحدات ~600px للأسفل.
     والرقمان الأهم (المحصَّل والدخل السنوي) يظهران في سطر العنوان نفسه وهي مطويّة،
     فلا تبدو الخانة «مختفية». الكمبيوتر: مفتوحة. اختيار المستخدم بيده يُحفظ ويغلب. */
  const [detailsOpen, setDetailsOpen] = useState(true);
  const detailsByUser = useRef(false);
  useEffect(() => { try {
    const pref = localStorage.getItem("wq_prop_details");
    if (pref === "0") setDetailsOpen(false);
    else if (pref !== "1" && window.matchMedia("(max-width: 639px)").matches) setDetailsOpen(false);
  } catch { /* */ } }, []);
  useEffect(() => { setTPage(0); }, [filter, q, tSort, activeId]);
  useEffect(() => { setCardsShown(60); }, [filter, q, activeId]);
  const [sort, setSortRaw] = useState<"urgent" | "due" | "amount" | "name" | "unit">("urgent");
  /* (28 نوفمبر — التقييم) ترتيب الوحدات يُتذكَّر للمتصفح: من يعمل بـ«الأكبر متأخرًا» لا يعيد اختياره كل مرة */
  const setSort = (v: "urgent" | "due" | "amount" | "name" | "unit") => { setSortRaw(v); try { localStorage.setItem("watheq.units.sort", v); } catch { /* */ } };
  useEffect(() => { try { const v = localStorage.getItem("watheq.units.sort"); if (v === "due" || v === "amount" || v === "name" || v === "unit") setSortRaw(v); } catch { /* */ } }, []);
  const [toast, setToast] = useState<null | { k: "ok" | "err"; m: string; undo?: () => void; extra?: { label: string; run: () => void }; extra2?: { label: string; run: () => void } }>(null);
  /* ديون المستأجرين السابقين المفتوحة (schema-v45). قبل الترحيل لا يوجد
     الجدول — فالخطأ يُتجاهَل ويبقى المؤشر كما كان. */
  const [past, setPast] = useState<{ id: string; property_id: string; name: string; unit: string | null;
    debt_amount: number; debt_paid: number; debt_status: string }[]>([]);
  async function loadPast() {
    try {
      const data = await fetchAllRows(supabase as any, "past_tenancies", "id, property_id, name, unit, debt_amount, debt_paid, debt_status",
        (qb: any) => qb.not("debt_status", "in", "(settled,written_off)"));
      /* الفلتر يُعاد هنا: قاعدة التجربة لا تطبّق .not() */
      setPast((data as any[]).filter((x) => !["settled", "written_off"].includes(String(x.debt_status))));
    } catch { /* قاعدة قبل v45 أو وضع التجربة */ }
  }
  useEffect(() => { loadPast(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [supabase]);
  const pastOwed = (pid?: string) => past
    .filter((x) => !pid || x.property_id === pid)
    .reduce((a, x) => a + Math.max(0, (Number(x.debt_amount) || 0) - (Number(x.debt_paid) || 0)), 0);
  // الحسابات تعتمد على تاريخ اليوم، وتوقيت السيرفر يختلف عن توقيت الجهاز.
  // لذلك نرسم المحتوى المعتمد على التاريخ بعد الإماهة فقط — يمنع خطأ hydration.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => { setHydrated(true); }, []);
  // يزامن اللوحة مع أحدث بيانات السيرفر — يمنع اختلاف الأرقام بعد تسجيل دفعة من البوت
  /* (28 نوفمبر — التقييم) وقت آخر مزامنة مع الخادم يظهر بجانب ↻ — حتى يعرف الموظف هل يرى أحدث دفعة */
  const [syncedAt, setSyncedAt] = useState<string>("");
  useEffect(() => { setItems(normalize(initial)); try { setSyncedAt(new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date())); } catch { /* */ } }, [initial]);
  const [refreshing, setRefreshing] = useState(false);
  function refreshNow() {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => { setRefreshing(false); notify("ok", "تم تحديث البيانات ✓"); }, 1200);
  }
  /* (24 نوفمبر 2026) زرّ ↻ صار مخفيًّا على الجوال: نحدّث تلقائيًّا حين يرجع المستخدم للتطبيق
     بعد دقيقة أو أكثر (دفعة من البوت أو من موظف ثانٍ أثناء غيابه). التجربة العامة بلا خادم: لا شيء. */
  useEffect(() => {
    if (demo) return;
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60000) { hiddenAt = 0; router.refresh(); }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);
  function notify(k: "ok" | "err", m: string, undo?: () => void, extra?: { label: string; run: () => void }, extra2?: { label: string; run: () => void }) {
    setToast({ k, m, undo, extra, extra2 });
    /* الإشعار القابل للتراجع يبقى أطول: زرّ ✔ ينفّذ بنقرة واحدة وهو ملاصق
       لزر السداد الجزئي — فالخطأ وارد، والتراجع كان مدفونًا في قائمة ⋯. */
    setTimeout(() => setToast(null), undo || extra ? 9000 : 3600);
  }

  /**
   * (schema-v80) سند قبض دفعة إيجار: يُفتح بمعرّف الدفعة بعد تسجيلها، أو من
   * «سجل المدفوعات»، أو «آخر دفعة» من قائمة الوحدة. الرقم من القاعدة.
   */
  async function openReceipt(t: Tenant, paymentId?: string) {
    if (!active) return;
    let q = supabase.from("payments").select("*").eq("tenant_id", t.id).gt("amount", 0).is("reverses", null);
    q = paymentId ? q.eq("id", paymentId) : q.order("created_at", { ascending: false }).limit(1);
    const { data, error } = await q;
    if (error) return notify("err", friendlyError(error.message));
    const pay = (data || [])[0];
    if (!pay) return notify("err", `لا دفعة مسجّلة لـ${t.name} بعد.`);
    /* دفعة سُجّلت قبل ترقيم السندات (v80) لا رقم لها — نقول ذلك بلغة المكتب لا بلغة القاعدة */
    /* (5 ديسمبر) العقار التجريبي لا يأخذ أرقام سندات (حتى لا يبدأ ترقيم المكتب الحقيقي من رقم مستهلَك) —
       كانت الرسالة تقول «دفعة قديمة» فيحتار من يجرّب */
    if (!pay.receipt_no && (active as any).is_demo) return notify("err", "في المكتب التجريبي لا تصدر سندات قبض مرقّمة، حتى لا تُستهلك أرقام سنداتك الحقيقية. سجّل دفعة في عقارك ويصدر سندها برقمه.");
    if (!pay.receipt_no) return notify("err", "هذه دفعة قديمة سُجّلت قبل ترقيم السندات، فلا يصدر لها سند قبض. الدفعات الجديدة كلها لها سند.");
    const { data: rv } = await supabase.from("payments").select("created_at").eq("reverses", pay.id).limit(1);
    /* (تدقيق الجزء 3 #3) دفعة عُدّل مبلغها بعد صدور سندها: السند المعاد يقول ذلك صراحةً بدل نسختين مختلفتين بالرقم نفسه */
    let amount_edits: { from: number; to: number; at: string }[] = [];
    try {
      const { data: ed } = await supabase.from("payment_edits").select("edited_at, before, after").eq("payment_id", pay.id).order("edited_at", { ascending: true }).limit(20);
      amount_edits = (ed || []).filter((e: any) => e?.before?.amount != null && e?.after?.amount != null && Math.abs(Number(e.before.amount) - Number(e.after.amount)) > 0.005)
        .map((e: any) => ({ from: Number(e.before.amount), to: Number(e.after.amount), at: String(e.edited_at) }));
    } catch { /* السجل ثانوي — السند يصدر بدونه */ }
    const rh = receiptHTML({ ...pay, reversed_on: rv && rv[0] ? rv[0].created_at : null, amount_edits }, t as any, active as any, issuer || {});
    /* (اختبار المستخدم 20 ديسمبر 2026) «أرسله للمستأجر» من شاشة السند نفسها — نفس شروط زر الإشعار:
       جوال مسجّل، وليس تجريبيًا، وصلاحية الرسائل، والسند غير معكوس */
    const canWa = !!t.phone && !demo && may("send_reminders") && !(rv && rv[0]);
    const runWa = () => { void sendReceiptWa(t, { id: pay.id, amount: Number(pay.amount), paid_on: pay.paid_on, receipt_no: pay.receipt_no }); };
    const how = openDoc(normLang(t.msg_lang) === "en" ? startInEnglish(rh) : rh,
      canWa ? { actions: [{ label: "💬 واتساب", aria: `أرسل السند لـ${t.name} واتساب`, run: runWa }] } : undefined);
    /* على الحاسب يُفتح السند في تبويب جديد بلا شريط التطبيق — الزر في إشعار هنا */
    if (how === "window" && canWa) notify("ok", `فُتح السند ${pay.receipt_no} في تبويب جديد`, undefined, { label: "💬 أرسله واتساب", run: runWa });
  }

  /** إرسال السند للمستأجر واتساب: رابط سنده في صفحته الخاصة (يُنشأ إن لم يوجد) */
  async function sendReceiptWa(t: Tenant, pay: { id: string; amount: number; receipt_no?: string | null; paid_on: string }) {
    if (!active) return;
    if (demo) return notify("err", "في المكتب التجريبي لا تُرسل رسائل.");
    const { data, error } = await supabase.rpc("watheq_tenant_link_get_or_create", { p_tenant: t.id });
    if (error || !data?.token) return notify("err", friendlyError(String(error?.message || "تعذّر تجهيز رابط السند")));
    const url = `${window.location.origin}/r/t/${data.token}/p/${pay.id}`;
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    const ri = { tenantName: t.name, amount: Number(pay.amount), paidOn: pay.paid_on, receiptNo: pay.receipt_no, url, signer: who };
    const msg = pickMsg(t.msg_lang, () => receiptMsg(ri), () => receiptMsgEn(ri));
    openExternal(waLink(t.phone || "", msg));
  }

  /** «+ عقار»: الحساب المنتهي للقراءة فقط، وباقة المالك عقار واحد (التجريبي لا يُحسب) */
  function openNewProperty() {
    if (limits?.readOnly) return notify("err", LIMIT_MSG.readOnly);
    if (atLimit(items.filter((p: any) => !p.is_demo).length, limits?.maxProperties)) return notify("err", LIMIT_MSG.properties);
    setModal({ kind: "newProp" });
  }

  const active = useMemo(() => items.find((p) => p.id === activeId) || null, [items, activeId]);

  // ── تُحسب قبل أي خروج مبكر حتى يبقى ترتيب الـhooks ثابتًا ──
  const allRowsForFilter: Row[] = useMemo(() => {
    const prop = active;
    if (!prop) return [];
    const g = { graceDays: Number(prop.grace_days) || 0, ...windowsOf(prop) };
    const list = Array.isArray(prop.tenants) ? prop.tenants : [];
    return list.map((t) => { const st = contractState(t, g); return { t, st, key: rowKey(t, st) }; });
  }, [active]);

  // الصفوف المعروضة: بحث ← تصفية ← فرز
  const rows = useMemo(() => {
    let out = searchRows(allRowsForFilter, q).filter((r) => {
      /* (25 نوفمبر — تطابق الأرقام) «تجديد» = كل عقد انتهى أو ينتهي خلال النافذة (renewalDue)، حتى لو
         كان متأخرًا أيضًا — نفس تعريف «نظرة عامة» وشريط المحفظة ولوحة اليوم. كان يعدّ الحالة
         الطاغية وحدها فيقول «تجديد 2» والنظرة العامة «10». التنفيذ القضائي خارجه في كل مكان. */
      if (filter === "expiring") { if (!(renewalDue(r.t, r.st) && !r.t.litigation)) return false; }
      else if (filter !== "all" && r.key !== filter && !(filter === "soon" && r.key === "due")) return false;
      return true;
    });
    out = [...out].sort((a, b) => {
      if (sort === "amount") return b.st.amountDue - a.st.amountDue;
      if (sort === "unit") return String(a.t.unit || "").localeCompare(String(b.t.unit || ""), "ar", { numeric: true });
      if (sort === "name") return String(a.t.name || "").localeCompare(String(b.t.name || ""), "ar");
      if (sort === "due") return String(a.st.nextDueDate || "9999").localeCompare(String(b.st.nextDueDate || "9999"));
      // urgent: الأهم أولًا، ثم الأكبر مبلغًا
      const d = URGENCY[a.key] - URGENCY[b.key];
      return d !== 0 ? d : b.st.amountDue - a.st.amountDue;
    });
    return out;
  }, [allRowsForFilter, q, filter, sort]);

  /* (اختبار المستخدم 20 ديسمبر 2026) البحث برقم سند القبض داخل صفحة العقار: كان «RC-00149» يقول
     «لا نتائج» لأن البحث في الوحدات فقط، والبحث بالسند كان في «نظرة عامة» وحدها. نفس قواعد
     doc-search (RC-00034 · rc34 · سند 34 · 34)، محصورًا في هذا العقار، وRLS تحصره في المكتب. */
  type RcHit = { id: string; tenant_id: string | null; no: string | null; amount: number; date: string; who: string; unit: string; reversed: boolean };
  const [rcHits, setRcHits] = useState<RcHit[] | null>(null);
  useEffect(() => {
    const dq = parseDocQuery(q);
    /* رقم فقط: النص يطابق الأسماء في ملاحظات الحوالات فيزحم قائمة المستأجرين بلا داعٍ */
    const pf = dq.n ? paymentsFilter({ ...dq, text: "" }) : null;
    if (!pf || !active?.id) { setRcHits(null); return; }
    let live = true;
    const tm = setTimeout(async () => {
      const { data } = await supabase.from("payments")
        .select("id, tenant_id, amount, paid_on, receipt_no, payer_name, unit_label, reverses")
        .eq("property_id", active.id).or(pf).gt("amount", 0).order("paid_on", { ascending: false }).limit(5);
      if (live) setRcHits((data || []).map((x: any) => ({ id: x.id, tenant_id: x.tenant_id || null, no: x.receipt_no || null, amount: Number(x.amount) || 0,
        date: x.paid_on, who: x.payer_name || "", unit: x.unit_label || "", reversed: !!x.reverses })));
    }, 350);
    return () => { live = false; clearTimeout(tm); };
  }, [q, active?.id, supabase]);


  /** هوية المستخدم الحالي — تشترطها سياسة الصلاحيات (RLS) عند الإدراج */
  /** معرّف المكتب لا المستخدم — دفعة الموظف تُحفظ تحت مكتبه (v9) */
  async function currentUserId(): Promise<string | null> {
    const oid = await officeId(supabase);
    if (oid) return oid;
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) return null;
    return data.user.id;
  }

  /**
   * تسجيل مبلغ مستلم — عملية ذرّية واحدة في القاعدة (schema-v12):
   * قفل صف المستأجر، تحقق الصلاحية، تحديث العدّاد والمحصَّل وسطر السجل
   * معًا أو لا شيء. لا حساب في المتصفح ولا كتابات متفرقة — فلا سباق
   * بين موظفين ولا رفض صامت للمحصّل. القيم المعروضة تأتي من القاعدة.
   */
  /**
   * (v107) بعد تسجيل الدفعة: إن استلمها المالك مباشرة تُوسم كذلك في القاعدة.
   * خطوة ثانية مقصودة (لا تغيير في توقيع دوال التسجيل)؛ فشلها لا يُسقط الدفعة
   * لكنه يُقال صراحةً حتى يصحّحها المكتب من «سجل المدفوعات».
   */
  async function markReceivedBy(payId: string | undefined, receivedBy?: ReceivedBy) {
    if (!payId || receivedBy !== "owner") return;
    /* التجربة: قاعدة المتصفح بلا دوال — نحدّث الحقل مباشرة ليظهر «استلمها المالك» في التقرير كما في الحساب الحقيقي */
    if (demo) { await supabase.from("payments").update({ received_by: "owner" }).eq("id", payId); return; }
    const { error } = await supabase.rpc("watheq_set_received_by", { p_payment: payId, p_by: "owner" });
    if (error) notify("err", /does not exist|function|schema cache/i.test(String(error.message || ""))
      ? systemGap("PropertyView:v107") : `سُجّلت الدفعة، لكن لم يُحفظ أن المالك استلمها — عدّلها من «سجل المدفوعات وتصحيحها».`);
  }

  async function recordPayment(t: Tenant, amount: number, method = "transfer", note?: string, paidOn?: string, reference?: string, guarded = false, receivedBy?: ReceivedBy) {
    /**
     * حارس التكرار.
     *
     * سجل مكتب حقيقي أظهر 35,000 مسجَّلة أربع مرات في يوم واحد لنفس الوحدة،
     * و2,500 أربع مرات لوحدة أخرى — فانتفخ «المحصَّل هذا الشهر» وظنّ المكتب
     * أن الحساب خاطئ. حارس النقر المزدوج يمنع النقرتين المتتاليتين، لا
     * التسجيل المتكرر بعد دقائق أو من موظف آخر.
     *
     * تنبيه لا منع: قد يدفع مستأجر دفعتين فعلًا في يوم واحد.
     */
    const day = paidOn || today();
    const { data: dup } = await supabase.from("payments")
      .select("*")
      .eq("tenant_id", t.id).eq("paid_on", day).limit(20);
    const same = (dup || []).filter((x: any) => Math.abs(Number(x.amount) - amount) < 0.01);
    /* guarded: النافذة سألت عن «دفعة مشابهة» (±3 أيام، فرق ≤1٪ أو 5 ريالات) — لا سؤال ثانٍ */
    if (same.length && !guarded && !(await wqConfirm(
      `⚠️ سُجّلت دفعة مطابقة اليوم نفسه لهذه الوحدة.\n\n`
      + `${t.name} — ${unitTitle(ul, t.unit, "plain")}\n`
      + `${sar(amount)} ريال بتاريخ ${day}${same.length > 1 ? ` (مسجّلة ${same.length} مرات)` : ""}\n\n`
      + `تسجيلها مرة أخرى يضاعف المحصَّل ويقدّم عدّاد الدفعات.\n`
      + `راجع «سجل المدفوعات» قبل المتابعة.\n\nتسجيلها على أي حال؟`
    ))) return;

    /* (17 نوفمبر — اختبار 500 سيناريو) هللتان كحدّ: 2083.335 كان يُحفظ خامًا والرصيد مقرّبًا */
    const amt = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
    if (!amt || !active) return;
    return once(`pay:${t.id}`, async () => {
    const { data, error } = await supabase.rpc("watheq_record_payment", {
      p_tenant: t.id, p_amount: amt, p_method: method, p_note: note || null,
      p_paid_on: paidOn || today(), p_reference: reference || null,
    });
    if (error) {
      const m = String(error.message || "");
      return notify("err", /not authorized/.test(m) ? "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."
        : /does not exist|function/.test(m) ? systemGap("PropertyView:557", m) : friendlyError(m));
    }
    const r = data as { paid_periods: number; partial_amount: number; completed: number };
    /* تحديث وظيفي: «سداد الدين المرحَّل + الأقساط» يسجّل عمليتين متتاليتين —
       items من الإغلاق كانت ستمحو تحديث الدين الذي سبقها */
    const aid = active.id;
    setItems((cur) => cur.map((p) => p.id === aid ? {
      ...p,
      collected: (p.collected || 0) + amt,
      tenants: p.tenants.map((x) => (x.id === t.id ? { ...x, paid_periods: r.paid_periods, partial_amount: r.partial_amount } : x)),
    } : p));
    const payId = (r as any).payment_id as string | undefined;
    await markReceivedBy(payId, receivedBy);
    notify("ok", r.completed > 0
      ? `سُجّل ${sar(amt)} ريال — اكتملت ${countAr(Number(r.completed), "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}`
      : `سُجّل ${sar(amt)} ريال كسداد جزئي`,
      /* تراجع بنقرة واحدة لسبع ثوانٍ: أقرب من قائمة ⋯ حين يكون الخطأ طازجًا */
      may("undo_actions") ? () => undoPayment(t) : undefined,
      /* (v80) سند القبض بنقرة من الإشعار نفسه — أكثر ما يُطلب بعد التسجيل */
      payId ? { label: "🧾 سند قبض", run: () => { void openReceipt(t, payId); } } : undefined,
      /* (محاكاة الأفراد) إرسال السند للمستأجر من الإشعار نفسه — كان مدفونًا في ⋯ ← سجل المدفوعات */
      payId && t.phone && !demo && may("send_reminders")
        ? { label: "💬 أرسله واتساب", run: () => { void sendReceiptWa(t, { id: payId, amount: amt, paid_on: paidOn || today(), receipt_no: (r as any).receipt_no ?? null }); } }
        : undefined);
    /* (v140) يعيد رقم الدفعة — لربطها برسالة إيجار. القيمة تبقى «صحيحة» لمن يفحصها كنعم/لا */
    return payId || true;
    });
  }

  /** (v140) عدّاد «بانتظار البنك» في رأس الصفحة — لمن يرى الأرقام المالية */
  async function loadEjarWaiting() {
    if (!may("view_financials")) return;
    const { data, error } = await supabase.from("ejar_transfers").select("ejar_paid_on").eq("status", "pending").limit(500);
    if (error) return;   // الجدول غير موجود بعد (قبل الترحيل) — لا عدّاد ولا خطأ
    const t0 = today();
    const rows = (data || []) as { ejar_paid_on: string }[];
    setEjarWaiting({ n: rows.length, late: rows.filter((r) => Math.round((Date.parse(t0) - Date.parse(r.ejar_paid_on)) / 86400000) > 20).length });
  }
  /** (v140) «💰 تسجيل الدفعة» من رسالة إيجار: نافذة التسجيل المعتادة بالمبلغ والتاريخ وطريقة «منصة إيجار» */
  function startEjarPayment(propertyId: string, tenantId: string, d: EjarDraft) {
    const prop = items.find((x) => x.id === propertyId);
    const t = prop?.tenants.find((x) => x.id === tenantId);
    if (!prop || !t) return notify("err", "الوحدة غير موجودة في القائمة — حدّث الصفحة ثم أعد المحاولة.");
    const v = unitVat(t, prop);
    const exVat = v.enabled && !v.inclusive;
    const amt = exVat ? Math.round((d.amount / (1 + (Number(v.rate) || 15) / 100)) * 100) / 100 : d.amount;
    setActiveId(prop.id);
    ejarRef.current = d;
    setPayInit({
      amount: amt, paidOn: d.paidOn, method: "ejar",
      note: `منصة إيجار${d.contractNo ? ` — عقد ${d.contractNo}` : ""}`,
      why: exVat
        ? `رسالة إيجار: ${sar(d.amount)} ريال شاملة الضريبة — يُسجَّل قبل الضريبة ${sar(amt)}. بعد الحفظ تنتظر وصولها للبنك.`
        : `رسالة إيجار بتاريخ ${arDate(d.paidOn)} — بعد الحفظ تنتظر وصولها للبنك في «📩 تحويلات إيجار».`,
    });
    setEjarTxOpen(false);
    setPaying(t);
  }
  async function linkEjar(d: EjarDraft | null, payId: unknown) {
    if (!d) return;
    const err = await saveEjarTransfer(supabase, d, typeof payId === "string" ? payId : null);
    if (err) notify("err", `سُجّلت الدفعة، لكن لم تُحفظ متابعة وصولها للبنك: ${err}`);
    void loadEjarWaiting();
  }

  /**
   * (11 أكتوبر 2026 — مكتب التميز) سداد الدين المرحَّل من نافذة «تسجيل مبلغ مستلم»:
   * مستأجر دفع 3,600 عن دينه القديم فسجّلها المكتب بالزر المعتاد فسكّرت 4 أقساط
   * من العقد الحالي. الدالة نفسها التي يستعملها «المتأخرات السابقة» (schema-v45):
   * نقد في الدفتر يظهر في تقرير المالك، ولا يمسّ عدّاد الأقساط.
   */
  async function recordCarried(t: Tenant, amount: number, method = "transfer", paidOn?: string, reference?: string, receivedBy?: ReceivedBy): Promise<boolean> {
    const amt = Math.round((Number(amount) || 0) * 100) / 100;
    if (!amt || !active) return false;
    const aid = active.id;
    const res = await once(`carried:${t.id}`, async () => {
      const { data, error } = await supabase.rpc("watheq_record_carried_payment", {
        p_tenant: t.id, p_amount: amt, p_paid_on: paidOn || today(), p_method: method, p_reference: reference || null,
      });
      if (error) {
        const m = String(error.message || "");
        notify("err", /not authorized/.test(m) ? "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."
          : /does not exist|function/.test(m) ? systemGap("PropertyView:597", m) : friendlyError(m));
        return false;
      }
      const left = Math.max(0, Number((data as any)?.remaining) || 0);
      await markReceivedBy((data as any)?.payment_id, receivedBy);
      setItems((cur) => cur.map((p) => p.id === aid ? {
        ...p,
        collected: (p.collected || 0) + amt,
        tenants: p.tenants.map((x) => (x.id === t.id ? { ...x, carried_debt: left } as Tenant : x)),
      } : p));
      notify("ok", left > 0
        ? `سُجّل ${sar(amt)} ريال سدادًا للدين المرحَّل — يتبقّى منه ${sar(left)} ريال`
        : `سُجّل ${sar(amt)} ريال — سُدّدت المتأخرات السابقة كاملة`);
      return true;
    });
    return !!res;
  }

  /**
   * v70: «اعتماد وتسجيل» حوالة أبلغ عنها المستأجر من رابطه.
   * تفتح نافذة التسجيل المعتادة (بحرّاس «يزيد على المتبقي» و«يشبه دفعة») بمبلغ
   * البلاغ وتاريخه ومرجعه. في «مضافة فوق الإيجار» يُقترح المبلغ قبل الضريبة —
   * فكل تسجيل في وثيق بوحدة الإيجار — مع ذكر ما حوّله المستأجر فعلًا.
   */
  function startClaimApprove(c: TenantClaim) {
    const prop = items.find((x) => x.id === c.property_id);
    const t = prop?.tenants.find((x) => x.id === c.tenant_id);
    if (!prop || !t) return notify("err", "الوحدة غير موجودة في القائمة — حدّث الصفحة ثم أعد المحاولة.");
    const v = unitVat(t, prop);
    const exVat = v.enabled && !v.inclusive;
    const amt = exVat ? Math.round((Number(c.amount) / (1 + (Number(v.rate) || 15) / 100)) * 100) / 100 : Number(c.amount);
    setActiveId(prop.id);
    setPayInit({
      amount: amt,
      why: exVat
        ? `بلاغ حوالة من المستأجر: ${sar(Number(c.amount))} ريال شاملة الضريبة — يُسجَّل قبل الضريبة ${sar(amt)}`
        : `بلاغ حوالة من المستأجر بتاريخ ${arDate(c.transfer_date)} — طابقه مع كشف البنك`,
      paidOn: c.transfer_date, reference: c.bank_ref,
    });
    setPayClaim(c);
    setPaying(t);
  }
  async function approveClaimPayment(t: Tenant, c: TenantClaim, amount: number, method: string, note?: string, paidOn?: string, reference?: string, receivedBy?: ReceivedBy) {
    const amt = Math.max(0, Number(amount) || 0);
    if (!amt) return;
    return once(`pay:${t.id}`, async () => {
      const { data, error } = await supabase.rpc("watheq_tenant_claim_approve", {
        p_claim: c.id, p_amount: amt, p_method: method, p_note: note || null, p_paid_on: paidOn || c.transfer_date, p_reference: reference || null,
      });
      if (error) {
        const m = String(error.message || "");
        return notify("err", /not authorized/.test(m) ? "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."
          : /does not exist|schema cache|Could not find/.test(m) ? systemGap("PropertyView:648", m) : friendlyError(m));
      }
      const r = data as { duplicate?: boolean; paid_periods?: number; partial_amount?: number; completed?: number };
      setInboxKey((k) => k + 1);
      if (r?.duplicate) return notify("ok", "هذا البلاغ معتمد سابقًا — لم تُسجَّل دفعة جديدة.");
      await markReceivedBy((r as any)?.payment_id, receivedBy);
      setItems((list) => list.map((p) => p.id === c.property_id ? {
        ...p,
        collected: (p.collected || 0) + amt,
        tenants: p.tenants.map((x) => (x.id === t.id ? { ...x, paid_periods: r.paid_periods ?? x.paid_periods, partial_amount: r.partial_amount ?? x.partial_amount } : x)),
      } : p));
      notify("ok", `اعتُمدت حوالة ${t.name} وسُجّل ${sar(amt)} ريال${(r.completed || 0) > 0 ? ` — اكتملت ${countAr(Number(r.completed), "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}` : " كسداد جزئي"}`);
    });
  }

  /**
   * زرّ ✔ (30 سبتمبر 2026): «استلمتُ ما يُكمل الدفعة الحالية».
   * كان يسجّل الإيجار كاملًا ولو على الدفعة جزئيٌّ مدفوع — فمستأجر دفع 1,000 من
   * 3,000 ثم أكمل 2,000 يُسجَّل له 3,000، ويظهر 1,000 زائدًا على الدفعة التالية.
   * المبلغ بوحدة الإيجار كما يُسجَّل كل سداد (قبل الضريبة في وضع «مضافة»).
   */
  async function quickPay(t: Tenant, st: ReturnType<typeof contractState>) {
    /* (تدقيق R1) بقيمة القسط الجاري — الأخير المختلف بقيمته — لا الإيجار */
    const rent = installmentAt(t as any, Number(t.paid_periods) || 0);
    const part = st.hasPartial ? Math.min(rent, Math.max(0, Number(st.partial) || 0)) : 0;
    const amt = Math.round((rent - part) * 100) / 100;
    if (!(amt > 0)) return notify("err", `دفعة الإيجار غير محدَّدة — أدخل إيجار ${ul} ${t.unit || t.name} أولًا.`);
    /* (جولة 4) ✔ يسجّل مبلغًا محسوبًا: إن زاد على المتبقي من العقد أو شابه دفعة قريبة
       نفتح نافذة التسجيل بالمبلغ نفسه — والسؤال فيها داخل التطبيق لا نافذة المتصفح. */
    const rem = contractRemaining(t);
    let why = excessOverRemaining(amt, rem.remaining) > 0 ? `المبلغ يزيد على المتبقي من العقد (${sar(Math.max(0, rem.remaining))})` : "";
    if (!why) {
      try {
        const { data: rp } = await supabase.from("payments").select("id, amount, paid_on, reverses").eq("tenant_id", t.id).order("paid_on", { ascending: false }).limit(60);
        const near = nearDuplicatePayment(amt, today(), (rp || []) as any[]);
        if (near) why = `يشبه دفعة ${sar(Number(near.amount))} بتاريخ ${arDate(String(near.paid_on).slice(0, 10))}`;
      } catch { /* بلا قراءة: يبقى التأكيد المعتاد */ }
    }
    /* (11 أكتوبر 2026) عليه دين مرحَّل ⇒ النافذة تسأل: الأقساط أم الدين؟ — لا تسجيل صامت على الأقساط */
    const cd = Math.max(0, Number((t as any).carried_debt) || 0);
    if (!why && cd > 0) why = `على المستأجر متأخرات سابقة ${sar(cd)} ريال — اختر على ماذا يُحسب المبلغ`;
    if (why) { setPayInit({ amount: amt, why }); setPaying(t); return; }
    const vatNote = active && unitVatApplies(t, active) && active.vat_inclusive === false ? " (قبل الضريبة المضافة)" : "";
    const head = part > 0
      ? `تسجيل استلام باقي الدفعة الحالية؟\n\n${sar(amt)} ريال${vatNote} = الدفعة ${sar(rent)} − مدفوع منها سابقًا ${sar(part)}`
      : `تسجيل استلام دفعة كاملة؟\n\n${sar(amt)} ريال${vatNote}`;
    if ((await wqConfirm(`${head}\nمن ${t.name} — ${unitTitle(ul, t.unit, "plain")} — ${active?.name}\n\nتاريخ السداد: اليوم (${today()})\nلمبلغ أو تاريخ مختلف أو مرجع حوالة استعمل «💰 تسجيل دفعة».\n\n(تُسجَّل باسمك في سجل العمليات)`))) recordPayment(t, amt);
  }

  useEffect(() => {
    if (!paying) { setPayRecent(null); return; }
    let live = true;
    supabase.from("payments").select("id, amount, paid_on, reverses").eq("tenant_id", paying.id).order("paid_on", { ascending: false }).limit(60)
      /* (F2) خطأ القراءة = null (لم يُفحص) — لا قائمة فارغة توهم أن لا دفعات قريبة */
      .then(({ data, error }: any) => { if (live) setPayRecent(!error && Array.isArray(data) ? data : null); }, () => { if (live) setPayRecent(null); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paying?.id]);
  /** (جولة 4 · F1b) دفعات الوحدة المفتوحة في «تعديل البيانات» — لتنبيه إلغاء «شاغرة» */
  const [editPayInfo, setEditPayInfo] = useState<null | { any: number; inTerm: number }>(null);
  const editId = modal?.kind === "tenant" ? ((modal as any).id as string | undefined) : undefined;
  useEffect(() => {
    if (!editId) { setEditPayInfo(null); return; }
    let on = true;
    const t0: any = items.flatMap((p) => p.tenants || []).find((x: any) => x.id === editId);
    const since = String(t0?.term_started_at || "");
    const useSince = !!since && !/infinity/i.test(since);
    supabase.from("payments").select("id, amount, created_at, reverses").eq("tenant_id", editId).limit(1000)
      .then(({ data, error }: any) => {
        if (!on) return;
        if (error || !Array.isArray(data)) { setEditPayInfo(null); return; }
        const rev = new Set(data.filter((x: any) => x.reverses).map((x: any) => String(x.reverses)));
        const liveP = data.filter((x: any) => Number(x.amount) > 0 && !x.reverses && !rev.has(String(x.id)));
        setEditPayInfo({ any: liveP.length, inTerm: liveP.filter((x: any) => !useSince || String(x.created_at || "") >= since).length });
      });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);
  /** (جولة 4) «تجديد العقد» قبل نهايته بأكثر من 30 يومًا ⇒ سؤال داخل التطبيق أولًا */
  function askRenew(t: Tenant) {
    const end = contractState(t).endDate;
    if (renewalTooEarly(end, today())) { setRenewAsk(t); return; }
    setRenewing(t);
  }

  /** التراجع عن آخر دفعة — ذرّي في القاعدة، للمدير فقط، بصف سالب في السجل */
  async function undoPayment(t: Tenant) {
    if (!active) return;
    if (isBusy(`pay:${t.id}`) || isBusy(`undo:${t.id}`)) return;
    return once(`undo:${t.id}`, async () => {
    /* (30 سبتمبر 2026) التأكيد كان يقول «سيُخصم <الإيجار>» — والدالة تعكس آخر
       دفعة إيجار حيّة بمبلغها الفعلي (جزئية 500 مثلًا). نقرؤها بقاعدة الدالة
       نفسها (v44: إيجار موجب، لم يُعكس، ضمن المدة الحالية)؛ وإن تعذّر نصوغ بلا رقم. */
    let last: { amount: number; paid_on: string } | null = null, known = false;
    try {
      const { data: pr, error: pe } = await supabase.from("payments")
        .select("id, amount, paid_on, created_at, applies_to, reverses")
        .eq("tenant_id", t.id).order("created_at", { ascending: false }).limit(100);
      if (!pe && Array.isArray(pr)) {
        known = true;
        const since = String((t as any).term_started_at || "");
        const useSince = !!since && !/infinity/i.test(since);
        const reversed = new Set(pr.filter((x: any) => x.reverses).map((x: any) => String(x.reverses)));
        const live = [...pr]
          .filter((x: any) => Number(x.amount) > 0 && (x.applies_to || "rent") === "rent" && !reversed.has(String(x.id))
            && (!useSince || String(x.created_at || "") >= since))
          .sort((a: any, b: any) => String(b.created_at || b.paid_on || "").localeCompare(String(a.created_at || a.paid_on || "")))[0];
        if (live) last = { amount: Number(live.amount) || 0, paid_on: String(live.paid_on || "").slice(0, 10) };
      }
    } catch { /* نصوغ التأكيد بلا رقم */ }
    const what = last
      ? `سيُعكس ${sar(last.amount)} ريال (دفعة ${arDate(last.paid_on)}) ويُخصم من المحصَّل`
      : known ? "لا دفعة مسجّلة في الدفتر لهذه المدة — سيُصحَّح عدّاد الدفعات وحده بلا أثر نقدي (رصيد افتتاحي)"
      : "سيُعكس آخر مبلغ إيجار مسجَّل (تجده في «سجل المدفوعات») ويُخصم من المحصَّل";
    if (!(await wqConfirm(`التراجع عن آخر دفعة مسجّلة؟\n\n${t.name} — ${unitTitle(ul, t.unit, "plain")} — ${active.name}\n${what}، ويُسجَّل التراجع باسمك في سجل العمليات.`))) return;
    const amt = last?.amount || 0;
    const { data, error } = await supabase.rpc("watheq_undo_payment", { p_tenant: t.id });
    if (error) {
      const m = String(error.message || "");
      return notify("err", /not authorized/.test(m) ? "التراجع عن الدفعات للمدير أو صاحب المكتب." : friendlyError(m));
    }
    const r = data as { paid_periods: number; partial_amount?: number; reversed: number; paid_on?: string; opening_balance?: boolean };
    setItems(items.map((p) => p.id === active.id ? {
      ...p,
      /* الرصيد الافتتاحي لم يمسّ الدفتر — و«0 || amt» كان يُنقص المحصَّل رغمه */
      collected: (p.collected || 0) - (r.opening_balance ? 0 : (r.reversed || amt)),
      /* v44 يُرجع الجزئي بعد العكس — كانت الشاشة تُبقي القديم حتى التحديث */
      tenants: p.tenants.map((x) => (x.id === t.id ? { ...x, paid_periods: r.paid_periods,
        ...(r.partial_amount !== undefined ? { partial_amount: r.partial_amount } : {}) } : x)),
    } : p));
    /* نذكر شهر الدفعة الأصلية: التراجع يُصحّح الشهر الذي دخلت فيه لا الشهر
       الجاري، وبدون ذكره يظن المكتب أن تحصيل هذا الشهر نقص بلا سبب. */
    /* رصيد افتتاحي: لا نقد في الدفتر عُكس — صُحّح العدّاد وحده (v42).
       كان «|| amt» يُظهر «خُصم 13,000» والدالة لم تخصم شيئًا. */
    /* v70: دفعة جاءت من بلاغ حوالة ⇒ عاد البلاغ «بانتظار المراجعة» — نحدّث الصندوق */
    setInboxKey((k) => k + 1);
    notify("ok", r.opening_balance
      ? "صُحّح عدّاد الدفعات — كانت دفعة سُدّدت قبل وثيق، فلا تُسجَّل في الدفتر"
      : ((r.reversed || amt) ? `تم التراجع — خُصم ${sar(r.reversed || amt)} ريال` : "تم التراجع")
        + (r.paid_on ? ` من تحصيل ${arDate(r.paid_on)}` : "") + " وسُجّل في سجل العمليات");
    });
  }

  /** تسجيل الإخلاء: تتحوّل الوحدة إلى «شاغرة» ويُوثَّق التسليم */
  async function saveTurnover(t: Tenant, d: any) {
    if (!active) return;
    /* (v122) المخالصة تُقيَّد قبل الإخلاء وفي معاملة واحدة: الإيجار المتأخر من الضمان دفعةً في الدفتر،
       والتلفيات دينًا ثم يُسدَّد منها ما غطّاه الضمان، وقيد «خصم من الضمان» وردّ الباقي في الأمانات.
       كانت المخالصة ورقة فقط: اللوحة تبقى «على المستأجر 3,200» وتقرير المالك بلا أثر. إن فشلت لا يُسجَّل الإخلاء. */
    const plan = d._plan as DepositPlan | undefined;
    let settled: any = null;
    if (plan && !(t as any).deposit_settled_at && (plan.applied > 0 || plan.damages > 0 || (d._refundNow && plan.refund > 0))) {
      const { data, error } = await supabase.rpc("watheq_settle_deposit", {
        p_tenant: t.id, p_deposit: plan.deposit, p_deductions: plan.damages,
        p_rent: plan.rent, p_rent_gross: plan.rentGross, p_carried: plan.carried, p_damages_paid: plan.damagesPaid,
        p_refund: plan.refund, p_refund_now: !!d._refundNow, p_refund_method: d._refundMethod || "transfer",
        /* تاريخ التسوية اليوم لا تاريخ الإخلاء: إخلاء بأثر رجعي لا يغيّر كشف مالك صدر عن شهر مضى */
        p_on: today(),
      });
      if (error) {
        const m = String(error.message || "");
        return notify("err", /not authorized/.test(m) ? "تسوية الضمان تسجّل دفعات — تحتاج صلاحية «تسجيل الدفعات» مع الإخلاء. لم يُسجَّل الإخلاء."
          : /does not exist|function/.test(m) ? systemGap("PropertyView:settle", m) : `${friendlyError(m)} — لم يُسجَّل الإخلاء.`);
      }
      settled = data;
    }
    const patch = {
      status: "vacated",
      notice_date: d.notice_date || null,
      move_out_date: d.move_out_date || today(),
      deposit_amount: Number(d.deposit_amount) || 0,
      deposit_deductions: Number(d.deposit_deductions) || 0,
      deposit_notes: (d.deposit_notes || "").trim() || null,
      meter_elec_out: (d.meter_elec_out || "").trim() || null,
      meter_water_out: (d.meter_water_out || "").trim() || null,
      turnover_checklist: d.checklist || [],
    };
    await patchTenant(t.id, patch);
    /* (13 نوفمبر 2026) الوحدات «ضمن عقد» هذه الوحدة تخرج معها — العقد واحد */
    const covered = active.tenants.filter((x: Tenant) => x.covered_by === t.id && !isVacant(x));
    for (const c of covered) await patchTenant(c.id, { status: "vacated", covered_by: null, notice_date: patch.notice_date, move_out_date: patch.move_out_date });
    // توثيق في سجل العقار حتى لا يضيع تاريخ المستأجر السابق
    /* الملاحظة توثيق لا شرط: إن رفضتها الصلاحيات نُكمل ونُعلم بلا إفشال العملية */
    const noteRes = await supabase.from("property_notes").insert({
      property_id: active.id, note_date: today(),
      text: `إخلاء ${unitLabel(active.property_type)} ${t.unit || "—"} — ${t.name} بتاريخ ${arDate(patch.move_out_date)}` +
            (patch.deposit_amount ? ` · ضمان ${sar(patch.deposit_amount)} ريال` : "") +
            (patch.deposit_deductions ? ` · خصومات ${sar(patch.deposit_deductions)} ريال` : "") +
            (covered.length ? ` · ومعها ${covered.map((c: Tenant) => c.unit || "—").join("، ")} (ضمن العقد نفسه)` : ""),
    });
    setTurnover(null);
    const parts: string[] = [];
    if (plan && settled) {
      if (plan.applied > 0) parts.push(`${sar(plan.applied)} من الضمان سُجّلت دفعة (تظهر في تقرير المالك)`);
      if (plan.damagesLeft > 0 || plan.rentLeftGross > 0 || plan.carriedLeft > 0) parts.push(`يبقى على المستأجر ${sar(plan.damagesLeft + plan.rentLeftGross + plan.carriedLeft)}`);
      if (Number(settled.trust_refund) > 0) parts.push(`ورُدّ له ${sar(Number(settled.trust_refund))} (سند ${settled.trust_refund_doc || ""})`);
      else if (plan.refund > 0) parts.push(d._refundNow ? `ردّ ${sar(plan.refund)} لا يقابله استلام مسجَّل في «الأمانات»` : `باقي الضمان ${sar(plan.refund)} يُردّ لاحقًا من «الضمان والعدادات»`);
    }
    notify("ok", (noteRes.error ? "سُجّل الإخلاء — الوحدة صارت شاغرة. (تعذّر كتابة الملاحظة في السجل)" : "سُجّل الإخلاء — الوحدة صارت شاغرة.")
      + (parts.length ? ` ${parts.join(" · ")}.` : ""));
    router.refresh();
  }

  /**
   * إعادة التأجير (schema-v45).
   *
   * كانت تكتب المستأجر الجديد فوق صفّ السابق: اسمه وجواله يُمحيان، ودينه
   * يُرحَّل على صفّ الجديد فيُطالَب به من لا يدين به. الآن يُؤرشَف السابق
   * بصاحبه ودينه ودفعاته، ويُكتب الجديد نظيفًا — في عملية واحدة عند الحفظ.
   *
   * والنموذج يُفتح بحقول المستأجر فارغة: كان يُفتح ببيانات السابق، فمن
   * غيّر الاسم ونسي الجوال أرسل تذكيرات الجديد إلى جوال السابق.
   */
  async function reLet(t: Tenant) {
    /* v78: وحدة شاغرة لم تُؤجَّر قط (أُنشئت شاغرة، بلا عقد ولا دفعات): لا سابق
       يُؤرشف ولا دين يُسأل عنه — تُملأ مباشرة بنموذج المستأجر الجديد كاملًا، بسؤال
       «ساكن الآن؟» و«مسدَّد حتى». كانت تمرّ بالأرشفة فيظهر «شاغرة» مستأجرًا سابقًا،
       ويُفتح النموذج بلا سؤال السكن فيُسجَّل الساكن منذ سنة عقدًا يبدأ اليوم. */
    if (isVacant(t) && !t.contract_start && !(Number(t.paid_periods) > 0) && !(Number((t as any).carried_debt) > 0)) {
      setModal({ kind: "tenant", id: t.id, preset: {
        _fill: true, name: "", phone: "", national_id: "", vat_number: null, billing_address: null, status: "active", move_out_date: null,
        contract_start: today(), paid_periods: 0, partial_amount: 0,
      } } as any);
      return;
    }
    const st = contractState(t, { graceDays: Number(active?.grace_days) || 0, ...windowsOf(active) });
    /* (30 سبتمبر 2026) تاريخ إخلاء غير صالح يجعل المتأخر تقديرًا — لا يُؤرشف دين على تقدير */
    if (st.incomplete && isVacant(t)) {
      notify("err", "تاريخ الإخلاء غير صالح أو غير مسجَّل — صحّحه من «تعديل البيانات» قبل إعادة التأجير، حتى يُحسب دين المستأجر السابق صحيحًا.");
      return;
    }
    /* المتأخر في «مضافة فوق الإيجار» قبل الضريبة — يُؤرشف شاملًا لها وإلا ضاعت ضريبته */
    const debt = Math.round((withVat(st.legacyArrears || 0, t, active) + (Number(t.carried_debt) || 0)) * 100) / 100;
    /**
     * مصير دين السابق: ثلاثة لا اثنان.
     *
     * كان «إلغاء = سُوّي بالكامل» يمحو الدين بلا أثر: إن استلم المكتب المبلغ
     * نقدًا عند الإخلاء لم يدخل أي دفتر ولا تقرير مالك، وإن تنازل عنه ضاع أنه
     * كان دينًا أصلًا. (دراسة 685 احتمالًا: 144 قصة، وكل فروق المحصَّل منها.)
     * الآن الدين يُحفظ دائمًا باسم صاحبه، ثم: يبقى مفتوحًا، أو يُسجَّل سداده
     * نقدًا في الدفتر، أو يُشطب بسببه — ولكلٍّ أثر.
     */
    let fate: "none" | "open" | "paid" | "forgiven" = "none";
    if (debt > 0) {
      const pick = await askChoice({
        title: `على ${t.name} ${sar(debt)} ريال — ماذا نفعل بها؟`,
        body: "المستأجر الجديد لا يتحمّل هذا المبلغ في كل الأحوال.",
        options: [
          { value: "open", label: "يبقى دينًا على المستأجر السابق", hint: "يُحفظ باسمه وجواله في «المتأخرات السابقة» وتتابعه لاحقًا.", tone: "primary" },
          { value: "paid", label: "استلمتُه منه", hint: "يُسجَّل سداده في الدفتر ويظهر في تقرير المالك." },
          { value: "forgiven", label: "تنازلتُ عنه", hint: "يُشطب ويبقى أثره في السجل — لا يظهر في المحصَّل.", tone: "danger" },
        ],
      });
      if (!pick) return;   // رجوع: لا تأجير ولا تغيير
      fate = pick as "open" | "paid" | "forgiven";
    }
    const keepDebt = debt > 0 ? debt : 0;
    /* (v122) ضمان السابق المحتجز ينتقل معه عند الحفظ — نقولها حتى لا يُردّ باسم الجديد أو يُنسى */
    let heldPrev = 0;
    {
      const { data: tr } = await supabase.from("trust_ledger").select("kind,amount").eq("tenant_id", t.id).limit(500);
      for (const r of (tr || []) as any[]) {
        if (r.kind === "deposit_in") heldPrev += Math.abs(Number(r.amount) || 0);
        else if (r.kind === "deposit_out" || r.kind === "deposit_applied") heldPrev -= Math.abs(Number(r.amount) || 0);
      }
      heldPrev = Math.round(heldPrev * 100) / 100;
    }
    const x = t as any;
    setModal({ kind: "tenant", id: t.id, preset: {
      _relet: true, _reletDebt: keepDebt, _reletFate: fate, _prevName: t.name,
      _prevMoveOut: (t as any).move_out_date || null,
      /* ما يخصّ المستأجر: فارغ */
      /* (17 ديسمبر 2026) جوال السابق الإضافي ولغة رسائله كانا يظهران معبّأين للجديد */
      name: "", phone: "", phone2: "", msg_lang: null, national_id: "", vat_number: null, billing_address: null, contract_no: "", contract_start: today(), contract_end: null,
      first_due: null, paid_periods: 0, partial_amount: 0, carried_debt: 0, carried_debt_note: null,
      status: "active", move_out_date: null,
      /* (محاكاة 10 ديسمبر) المدة والتقويم كانا يُورثان من العقد السابق («2 شهرًا» هجري) فيمرّ عقد قصير بصمت.
         المدة الافتراضية لدورة السداد، والتقويم ميلادي إلا إن غيّره المكتب أو أدخل البداية بالهجري */
      contract_periods: null, calendar: "gregorian", last_installment: null,
      /* (17 ديسمبر 2026) يوم سداد العقد السابق لا يُورث: كان الاستنتاج يعرض عقدًا يبدأ 17 ديسمبر
         «متأخرًا منذ 1 ديسمبر» لأن يوم السداد المحفوظ للسابق هو الأول من الشهر */
      billing_anchor_day: null,
      /* قراءة التسليم للجديد = قراءة الخروج للسابق */
      meter_elec_in: x.meter_elec_out || x.meter_elec_in || "", meter_water_in: x.meter_water_out || x.meter_water_in || "",
    } } as any);
    notify("ok", (fate === "open"
      ? `أدخل بيانات المستأجر الجديد — ودين ${t.name} (${sar(keepDebt)} ريال) يُحفظ باسمه عند الحفظ.`
      : fate === "paid" ? `أدخل بيانات المستأجر الجديد — وسداد ${t.name} (${sar(keepDebt)} ريال) يُسجَّل في الدفتر عند الحفظ.`
      : fate === "forgiven" ? `أدخل بيانات المستأجر الجديد — ودين ${t.name} يُشطب بأثر عند الحفظ.`
      : "أدخل بيانات المستأجر الجديد — ستعود الوحدة مؤجّرة عند الحفظ.")
      + (heldPrev > 0.005 ? ` · ضمان ${t.name} المحتجز (${sar(heldPrev)} ريال) يبقى باسمه في «الضمان والعدادات» — سجّل ردّه له من هناك.` : ""));
  }


  /** مخالصة الإخلاء (مستند) */
  function openSettlement(t: Tenant) {
    if (!active) return;
    openDoc(moveOutSettlementHTML(t as any, active as any, issuer || {}));
  }

  /** يفتح سجل دفعات مستأجر معيّن */
  async function openHistory(t: Tenant) {
    /* (محاكاة 15 سنة — 24 ديسمبر 2026) كل الدفعات لا آخر 200: الوحدة الشهرية تتجاوز 200 عملية في 15 سنة،
       فكان «الإجمالي» أعلى النافذة ناقصًا (182,136 بدل 266,586) بلا تنبيه */
    const { data, error } = await fetchAllRows(supabase as any, "payments", "*", (q: any) => q.eq("tenant_id", t.id).order("paid_on", { ascending: false }))
      .then((d) => ({ data: d, error: null as any }), (e) => ({ data: null as any, error: e }));
    if (error) { console.error("Watheq history error:", error); return notify("err", friendlyError(error.message)); }
    setHistory({ tenant: t, rows: data || [] });
  }
  async function saveProperty(d: any, id?: string) {
    /* أول عقار حقيقي بينما التجريبي قائم: نسأل ونحذف — الخلط بين الاثنين
       أخطر ما في الفكرة، ولا نتركه لذاكرة المستخدم. */
    if (!id && hasDemo) {
      const pick = await askChoice({
        title: "تضيف عقارك الحقيقي الأول",
        body: "البيانات التجريبية ما زالت في حسابك. نحذفها الآن حتى لا تختلط بأرقامك الحقيقية؟",
        options: [
          { value: "clear", label: "احذف التجريبي وابدأ نظيفًا", hint: "تُحذف العقارات التجريبية فقط — لا يُمسّ عقارك الجديد.", tone: "primary" },
          { value: "keep", label: "أبقِ التجريبي مؤقتًا", hint: "تحذفه لاحقًا من زر «حذف البيانات التجريبية»." },
        ],
        backLabel: "رجوع — لا تحفظ العقار الآن",
      });
      if (!pick) return;
      if (pick === "clear") await clearDemo(true);
    }
    /* (5 ديسمبر 2026 — اختبار المدخلات) نسبة 150 أو «15%» كانت تُحفظ «لا أتعاب» بصمت فيخرج تقرير المالك بلا خصم */
    if (d.mgmt_fee_mode !== "fixed" && String(d.mgmt_fee_pct ?? "").trim() !== "" && !(Number(d.mgmt_fee_pct) >= 0 && Number(d.mgmt_fee_pct) <= 100)) {
      return notify("err", `نسبة الأتعاب «${d.mgmt_fee_pct}» غير صالحة — اكتب رقمًا من 0 إلى 100 (مثال: 5).`);
    }
    /* (محاكاة 24 ديسمبر) أتعاب ثابتة كل 6 أشهر/سنوية/مرة بلا تاريخ استحقاق كانت تُحسب مرة لكل كشف:
       12 كشفًا شهريًّا = الأتعاب السنوية 12 مرة. التاريخ مطلوب */
    if (d.mgmt_fee_mode === "fixed" && Number(d.mgmt_fee_amount) > 0 && d.mgmt_fee_period && d.mgmt_fee_period !== "month"
        && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.mgmt_fee_on || ""))) {
      return notify("err", "حدّد «تاريخ استحقاق الأتعاب» — بدونه تُحسب الأتعاب الثابتة مرة في كل كشف أيًّا كانت فترته.");
    }
    const payload = {
      name: d.name, address: d.address || null, city: d.city || null,
      manager: d.manager || orgName || null, property_type: d.property_type || "residential",
      grace_days: Math.max(0, Math.min(30, Number(d.grace_days) || 0)),
      usage: d.usage || null,
      expiring_days: d.expiring_days ? Math.max(1, Math.min(180, Number(d.expiring_days))) : null,
      soon_days: d.soon_days ? Math.max(1, Math.min(60, Number(d.soon_days))) : null,
      imminent_days: d.imminent_days ? Math.max(1, Math.min(60, Number(d.imminent_days))) : null,
      vat_enabled: !!d.vat_enabled,
      vat_rate: Number(d.vat_rate) || 15,
      vat_inclusive: d.vat_inclusive !== false,
      // نسبة أتعاب الإدارة: تُخصم من المحصَّل في تقرير المالك (فارغة = لا أتعاب)
      mgmt_fee_pct: Number(d.mgmt_fee_pct) > 0 && Number(d.mgmt_fee_pct) <= 100 ? Number(d.mgmt_fee_pct) : null,
      /* (v86) مبلغ شهري ثابت بدل النسبة — عمارة تُدار بمبلغ مقتطع كل شهر */
      mgmt_fee_mode: d.mgmt_fee_mode === "fixed" ? "fixed" : "pct",
      mgmt_fee_amount: d.mgmt_fee_mode === "fixed" && Number(d.mgmt_fee_amount) > 0 ? Math.round(Number(d.mgmt_fee_amount) * 100) / 100 : null,
      mgmt_fee_period: ["month", "half", "year", "once"].includes(String(d.mgmt_fee_period)) ? d.mgmt_fee_period : "month",
      mgmt_fee_on: d.mgmt_fee_mode === "fixed" && d.mgmt_fee_period && d.mgmt_fee_period !== "month" && /^\d{4}-\d{2}-\d{2}$/.test(String(d.mgmt_fee_on || "")) ? d.mgmt_fee_on : null,
      /* (v99) الأتعاب شاملة الضريبة؟ — تُطبَّق في تقرير المالك وفاتورة الأتعاب */
      fee_vat_inclusive: !!d.fee_vat_inclusive,
      // اسم المالك يجمع عقاراته في كشف واحد (schema-v10) — يُقصّ حتى لا تتشتت الأسماء بمسافات
      owner_name: (d.owner_name || "").trim() || null,
      /* (v98) جوال المالك — يُحفظ كما كُتب (يُطبَّع عند الإرسال) */
      owner_phone: String(d.owner_phone || "").trim().slice(0, 20) || null,
      /* (v95) الفاتورة باسم من؟ المالك = وكيل معلَن: اسم المالك ورقمه الضريبي وعنوانه */
      rent_seller: d.rent_seller === "owner" ? "owner" : "office",
      owner_vat_number: cleanVatNo(d.owner_vat_number) || null,
      owner_address: String(d.owner_address || "").trim().slice(0, 200) || null,
      // عدادات العقار الرئيسية: الصف بلا رقم حساب يُسقط، والفارغ يُحفظ null
      meters: cleanMeters(d.meters),
    };
    if (payload.owner_vat_number && !isValidVatNo(payload.owner_vat_number))
      return notify("err", "الرقم الضريبي للمالك غير صحيح — 15 رقمًا يبدأ بـ3 وينتهي بـ3، أو اتركه فارغًا.");
    /**
     * (25 نوفمبر 2026 — مراجعة المدخلات) بيانات المالك مخزّنة مع كل عقار، والمالك الواحد
     * يجمع عقاراته **بالاسم**. فكان:
     *  - «عبدالله  السعد» (مسافتان) أو «عبد الله السعد» يصير مالكًا ثانيًا وينقسم كشفه.
     *  - تغيير جوال المالك أو رقمه الضريبي يلزم تعديله في كل عقار له واحدًا واحدًا.
     *  - عقار جديد لمالك موجود يبدأ بلا جواله ورقمه.
     * الآن: المسافات تُوحَّد، والاسم الشبيه بمالك موجود يُسأل عنه، والعقار الجديد يأخذ
     * بيانات المالك الموجودة، والتعديل يُعرض تطبيقه على بقية عقاراته.
     */
    const ownerKey = (x: any) => normalizeSearch(String(x || "")).replace(/\s+/g, "");
    if (payload.owner_name) {
      payload.owner_name = payload.owner_name.replace(/\s+/g, " ").trim();
      const twin = ownerNames.find((n) => n !== payload.owner_name && ownerKey(n) === ownerKey(payload.owner_name));
      if (twin && await wqConfirm(`يوجد مالك مسجَّل باسم «${twin}».\n\nهل هو نفسه «${payload.owner_name}»؟ إن كان نفسه نكتب الاسم كما هو مسجَّل حتى تجتمع عقاراته في كشف واحد.`)) payload.owner_name = twin;
    }
    const sameOwner = payload.owner_name ? items.filter((p) => p.id !== id && String((p as any).owner_name || "").trim() === payload.owner_name) : [];
    if (sameOwner.length) {
      const src: any = sameOwner.find((p: any) => p.owner_phone || p.owner_vat_number || p.owner_address) || {};
      if (!payload.owner_phone && src.owner_phone) payload.owner_phone = src.owner_phone;
      if (!payload.owner_vat_number && src.owner_vat_number) payload.owner_vat_number = src.owner_vat_number;
      if (!payload.owner_address && src.owner_address) payload.owner_address = src.owner_address;
    }
    /* ما غيّره المستخدم الآن في بيانات المالك (غير الفارغ) — يُعرض على بقية عقاراته */
    const prevProp: any = id ? items.find((p) => p.id === id) : null;
    const ownerPatch: Record<string, string> = {};
    for (const k of ["owner_phone", "owner_vat_number", "owner_address"] as const) {
      const v = (payload as any)[k];
      if (v && (!prevProp || String(prevProp[k] || "") !== v)) ownerPatch[k] = v;
    }
    const toSync = Object.keys(ownerPatch).length
      ? sameOwner.filter((p: any) => Object.entries(ownerPatch).some(([k, v]) => String(p[k] || "") !== v)) : [];
    const syncOwner = async () => {
      if (!toSync.length) return;
      const what = [ownerPatch.owner_phone && "الجوال", ownerPatch.owner_vat_number && "الرقم الضريبي", ownerPatch.owner_address && "العنوان"].filter(Boolean).join(" و");
      if (!(await wqConfirm(`للمالك «${payload.owner_name}» ${toSync.length === 1 ? "عقار آخر" : `${toSync.length} عقارات أخرى`}: ${toSync.map((p) => p.name).slice(0, 4).join("، ")}${toSync.length > 4 ? "…" : ""}.\n\nنحدّث ${what} فيها أيضًا حتى تتطابق؟`))) return;
      const ids = toSync.map((p) => p.id);
      const { data: up, error: ue } = await supabase.from("properties").update(ownerPatch).in("id", ids).select("id");
      if (ue) return notify("err", `حُفظ العقار، لكن تعذّر تحديث بقية عقارات المالك: ${friendlyError(ue)}`);
      const done = new Set((up || []).map((r: any) => r.id));
      setItems((cur) => cur.map((p) => (done.has(p.id) ? { ...p, ...ownerPatch } as Property : p)));
      notify("ok", `حُدّثت بيانات المالك في ${done.size} ${done.size === 1 ? "عقار" : "عقارات"} أخرى.`);
    };
    if (id) {
      const { data: _u1, error } = await supabase.from("properties").update(payload).eq("id", id).select("id");
      if (error) { console.error("Watheq save error:", error); return notify("err", friendlyError(error)); }
      if (!_u1 || _u1.length === 0) return notify("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب.");
      setItems(items.map((p) => (p.id === id ? { ...p, ...payload } as Property : p)));
      await syncOwner();
    } else {
      const uid = await currentUserId();
      if (!uid) return notify("err", "انتهت الجلسة — أعد تسجيل الدخول ثم حاول مرة أخرى.");
      const { data, error } = await supabase.from("properties")
        .insert({ ...payload, collected: 0, user_id: uid }).select("*").single();
      if (error) { console.error("Watheq save error:", error); return notify("err", friendlyError(error)); }
      const next = { ...(data as any), tenants: [], property_notes: [] };
      setItems([next, ...items]); setActiveId(next.id);
      await syncOwner();
      /* v78: عقار جديد ⇒ الخطوة التالية أمامه مباشرة. كان النموذج يُغلق بلا كلمة،
         فيرى «لا توجد وحدات بعد» ولا يعرف أنه في الخطوة 2 من 3 — مستخدمان
         وقفا عند «عقار · 0 وحدة». */
      setModal({ kind: "afterProp", id: next.id });
      return;
    }
    setModal(null);
  }

  /**
   * إنشاء وحدات شاغرة دفعة واحدة (v78).
   *
   * عمارة 20 شقة كانت تعني 20 نموذجًا كاملًا قبل أن يرى المكتب شيئًا. هنا:
   * عدد + أول رقم + إيجار معتاد ⇒ صفوف «شاغرة» مرقّمة، ثم يؤجّر كل وحدة
   * بزر «إعادة تأجير» حين يصل لها. الشاغرة نفسها نمط قائم (مربع «الوحدة
   * شاغرة») — لا عمود ولا دالة جديدة.
   */
  async function bulkVacant(count: number, startNo: number, rent: number, prefix: string) {
    if (!active) return false;
    if (limits?.readOnly) { notify("err", LIMIT_MSG.readOnly); return false; }
    const n = Math.max(1, Math.min(200, Math.floor(count) || 0));
    const first = Math.max(0, Math.floor(startNo) || 1);
    const taken = new Set(active.tenants.map((t) => String(t.unit || "").trim()));
    const pre = String(prefix || "").trim().slice(0, 10);
    const rows = Array.from({ length: n }, (_, i) => `${pre}${first + i}`)
      .filter((u) => !taken.has(u))
      .map((u) => ({
        property_id: active.id, name: "شاغرة", unit: u, status: "vacated", move_out_date: today(),
        rent_amount: Math.max(0, Number(rent) || 0), payment_frequency: "monthly",
        paid_periods: 0, partial_amount: 0, contract_start: null, calendar: "gregorian", vat_mode: "auto",
      }));
    if (!rows.length) { notify("err", "كل هذه الأرقام موجودة من قبل في العقار."); return false; }
    const { data, error } = await supabase.from("tenants").insert(rows).select("*");
    if (error) { console.error("Watheq bulk vacant error:", error); notify("err", friendlyError(error)); return false; }
    const added = (Array.isArray(data) ? data : []) as Tenant[];
    setItems(items.map((p) => (p.id === active.id ? { ...p, tenants: [...p.tenants, ...added] } : p)));
    notify("ok", `أُنشئت ${countAr(added.length, "وحدة شاغرة واحدة", "وحدتان شاغرتان", "وحدات شاغرة", "وحدة شاغرة")}`
      + (rows.length < n ? ` (تُركت ${n - rows.length} رقمًا موجودًا من قبل)` : "")
      + " — اضغط «🔑 تأجير» على كل وحدة لتسجيل مستأجرها.");
    return true;
  }

  /** (v117) أرشفة بدل الحذف: يختفي من اللوحة والتذكيرات، وتبقى دفعاته وتقاريره ودفتر المكتب كما هي */
  /** (12 ديسمبر — قرار عبيد: الضريبة قرار كل مكتب) زرّ «أطفئ الضريبة» في تنبيه
   *  «مفعّلة بلا رقم ضريبي»، مع تراجع. لا يغيّر أي مبلغ: الضريبة أصلًا لا تُحتسب
   *  بلا رقم صحيح — يغيّر الإعداد فقط فيختفي التنبيه. */
  async function setPropertyVat(id: string, on: boolean) {
    const name = items.find((x) => x.id === id)?.name || "";
    const { data, error } = await supabase.from("properties").update({ vat_enabled: on }).eq("id", id).select("id");
    if (error) { console.error("Watheq vat toggle error:", error); return notify("err", friendlyError(error.message)); }
    if (!data?.length) return notify("err", "تعديل الضريبة يحتاج صلاحية تعديل العقار — اطلبها من صاحب المكتب.");
    setItems((cur) => cur.map((x) => x.id === id ? effectiveVatProperty({ ...(x as any), vat_enabled: on, vat_enabled_setting: on }, officeVatNo) as any : x));
    if (on) notify("ok", `أُعيدت الضريبة في إعداد «${name}» كما كانت.`);
    else notify("ok", `أُطفئت الضريبة في «${name}». لا تتغيّر أي مبالغ.`, () => setPropertyVat(id, true));
  }

  async function archiveProperty() {
    if (!active) return;
    /* (تدقيق 5 #8) أمانات العقار (ضمانات وحصص فواتير) لا تظهر في شاشة بعد أرشفته — نقولها قبل الأرشفة */
    let dep = 0, util = 0;
    {
      const tr = await fetchAllRows(supabase as any, "trust_ledger", "id,kind,amount", (qb: any) => qb.eq("property_id", active.id)).catch(() => []);
      for (const r of tr as any[]) {
        const a = Math.abs(Number(r.amount) || 0);
        if (r.kind === "deposit_in") dep += a; else if (r.kind === "deposit_out" || r.kind === "deposit_applied") dep -= a;
        else if (r.kind === "utility_in") util += a; else if (r.kind === "utility_out") util -= a;
      }
    }
    const trustWarn = Math.abs(dep) > 0.005 || Math.abs(util) > 0.005
      ? `\n\n⚠️ فيه أمانات برصيد: ضمانات ${sar(Math.round(dep * 100) / 100)} ريال · حصص فواتير ${sar(Math.round(util * 100) / 100)} ريال. سجّل ردّها أو سدادها من «الضمان والعدادات» قبل الأرشفة — لا تظهر بعدها إلا بالاسترجاع.` : "";
    if (!(await wqConfirm(`أرشفة «${active.name}»؟\n\nيختفي من اللوحة والتذكيرات والتقرير اليومي، ولا يُعدّ في وحدات اشتراكك.\nتبقى دفعاته ومصروفاته وسنداته وتقارير أشهره السابقة كما هي (تدخل كشوف الفترات قبل أرشفته)، وتسترجعه متى شئت من «العقارات المؤرشفة» أسفل اللوحة.${trustWarn}`))) return;
    const { data, error } = await supabase.from("properties").update({ archived_at: new Date().toISOString() }).eq("id", active.id).select("id");
    if (error) { console.error("Watheq archive error:", error); return notify("err", friendlyError(error.message)); }
    if (!data?.length) return notify("err", "الأرشفة تحتاج صلاحية تعديل العقار — اطلبها من صاحب المكتب.");
    const rest = items.filter((p) => p.id !== active.id);
    setItems(rest); setActiveId(rest[0]?.id || null); setModal(null);
    notify("ok", `أُرشف «${active.name}» — تجده في «العقارات المؤرشفة» أسفل اللوحة.`);
    router.refresh();
  }

  async function deleteProperty() {
    if (!active) return;
    /**
     * الحذف يمسح الوحدات والدفعات والمصروفات معه (cascade في القاعدة).
     * مع عقار فيه 100 وحدة، سؤال «حذف العقار وكل وحداته؟» لا يكفي —
     * نسمّي ما سيضيع بالأرقام ونطلب كتابة اسم العقار حرفيًّا.
     */
    const n = active.tenants.length;
    const warn = `⚠️ حذف نهائي لا رجعة فيه\n\nالعقار: ${active.name}\nسيُحذف معه: ${n} ${n === 1 ? ul : ul + " (وكل عقودها)"}, وكل الدفعات والمصروفات والملاحظات المرتبطة به.\n\nلا يُحذف عقار فيه أمانات برصيد، ولا عقار قديم فيه دفعات أشهر سابقة (تتغيّر تقاريرها) — أرشفه بدلًا من ذلك.\n\nإن كنت تريد نسخة، صدّرها أولًا من الإعدادات.\n\nاكتب اسم العقار للتأكيد:`;
    const typed = prompt(warn);
    if (typed === null) return;
    if (typed.trim() !== active.name.trim()) return notify("err", "الاسم غير مطابق — أُلغي الحذف.");
    const { data: _del, error } = await supabase.from("properties").delete().eq("id", active.id).select("id");
    /* حذف رفضته السياسات يرجع بلا خطأ وبصفر صفوف — لا نوهم الموظف أنه نجح */
    if (!error && (!_del || _del.length === 0)) { notify("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."); return; }
    if (error) { console.error("Watheq save error:", error); return notify("err", friendlyError(error.message)); }
    const rest = items.filter((p) => p.id !== active.id);
    setItems(rest); setActiveId(rest[0]?.id || null); setModal(null);
  }

  async function saveTenant(d: any, id?: string) {
    if (!active) return;
    setSaveErr(null); setSaving(true);
    /**
     * تحذير التكرار: مع 100+ وحدة يسهل إدخال نفس رقم الوحدة مرتين، فتظهر
     * وحدتان بالرقم نفسه وتنقسم بينهما الدفعات. لا نمنع (قد يكون تأجيرًا
     * جديدًا لوحدة أُخليت) — لكن لا نتركه يمرّ بصمت.
     */
    const unitTxt = String(d.unit || "").trim();
    if (unitTxt) {
      /* «شقة 5» و«5» و«٥» و«5 » وحدة واحدة — كانت المقارنة حرفية فتمرّ */
      const uKey = (x: any) => String(x || "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
        .replace(/^(شقة|شقه|محل|معرض|مكتب|فيلا|دور|غرفة|وحدة|مستودع)\s*/u, "").replace(/[\s\-_.#]+/g, "").toLowerCase();
      const clash = active.tenants.find((t) => t.id !== id && uKey(t.unit) === uKey(unitTxt) && !isVacant(t));
      if (clash && !(await wqConfirm(`${ul} ${unitTxt} مشغولة حاليًّا بـ«${clash.name}».\n\nإن كان مستأجرًا جديدًا، سجّل إخلاء السابق أولًا حتى لا تظهر الوحدة مرتين.\n\nمتابعة الإضافة على أي حال؟`))) { setSaving(false); return; }
    }
    /* أشيع خطأ عند النقل من إكسل: كتابة 1447-03-15 في منتقي التاريخ الميلادي.
       المتصفح يقبلها كسنة 1447 ميلادية فيصير العقد قبل ستة قرون. */
    const y0 = Number(String(d.contract_start || "").slice(0, 4));
    if (y0 && y0 < 1900) {
      fail(`تاريخ البداية «${d.contract_start}» يبدو هجريًّا أُدخل في خانة ميلادية. اضغط زر «هجري» فوق الخانة ثم أدخله.`);
      return;
    }
    if (y0 && y0 > 2100) { fail(`تاريخ البداية «${d.contract_start}» غير معقول.`); return; }
    /* الوحدة المؤجّرة بلا تاريخ بداية لا تُحسب لها أقساط ولا استحقاق — وكان
       الحفظ يمرّ بصمت فتبقى الوحدة بلا مواعيد ويظن الموظف أن التعديل «لا يعمل». */
    /* الوحدة الشاغرة: لا مستأجر ولا عقد. عمود الاسم NOT NULL في القاعدة،
       فنضع «شاغرة» بدل اسم وهمي يختلط ببيانات حقيقية. */
    if (String(d.status || "active") === "vacated") {
      /* (17 ديسمبر 2026 — التميز، عمارة الملحم) وحدة كانت شاغرة قبل التعديل: عدّادها عدّاد المستأجر
         السابق، ومنه يُحسب ما عليه حتى الإخلاء. كان كل حفظ هنا (ولو لتغيير رقم الوحدة) يصفّره فيصير
         مدينًا بكل المدة: 955 صارت 3,820. التصفير للوحدة الجديدة الشاغرة وحدها. */
      const wasVacant = !!id && isVacant(active.tenants.find((x: Tenant) => x.id === id) as Tenant);
      d = { ...d, name: (d.name || "").trim() || "شاغرة", contract_start: d.contract_start || null,
            ...(wasVacant ? {} : { paid_periods: 0, partial_amount: 0 }), move_out_date: d.move_out_date || today() };
    }
    if (!d.contract_start && String(d.status || "active") !== "vacated") {
      fail("أدخل تاريخ بداية العقد — بدونه لا يستطيع النظام حساب الاستحقاقات لهذه الوحدة.");
      return;
    }
    if (d.vat_number && !isValidVatNo(d.vat_number)) {
      fail("الرقم الضريبي للمستأجر غير صحيح — 15 رقمًا يبدأ بـ3 وينتهي بـ3، أو اتركه فارغًا.");
      return;
    }
    const freq = (d.payment_frequency || "monthly") as Frequency;
    const periods = d.contract_periods ? Number(d.contract_periods) : null;
    const payload = {
      /**
       * الحالة تُرسل صراحةً.
       *
       * كانت غائبة عن الحمولة كلها، فالوحدة التي يُعلَّم لها «الوحدة شاغرة»
       * تُحفظ بالحالة الافتراضية «مؤجّرة» بلا تاريخ بداية — فتظهر «بيانات
       * ناقصة — لا تاريخ بداية». المربع كان يعمل في النموذج ولا يصل للقاعدة.
       */
      status: String(d.status || "active") === "vacated" ? "vacated" : "active",
      move_out_date: String(d.status || "active") === "vacated" ? (d.move_out_date || today()) : null,
      property_id: active.id, name: d.name, unit: d.unit || null, phone: d.phone || null,
      phone2: String(d.phone2 || "").trim() || null,
      /* (v105) لغة المراسلة */
      msg_lang: normLang(d.msg_lang),
      national_id: d.national_id || null, rent_amount: Number(d.rent_amount) || 0,
      /* (v96) المستأجر المسجَّل في الضريبة: تصدر له «فاتورة ضريبية» قياسية برقمه وعنوانه */
      vat_number: cleanVatNo(d.vat_number) || null,
      billing_address: String(d.billing_address || "").trim().slice(0, 200) || null,
      contract_start: d.contract_start || null,
      payment_frequency: freq,
      contract_periods: periods,
      /* (v101) القسط الأخير المختلف: يُحفظ فقط إن اختلف عن القسط والمدة ≥ 2 */
      last_installment: (() => { const l = Math.round((Number(d.last_installment) || 0) * 100) / 100; const r = Number(d.rent_amount) || 0;
        return l > 0 && (Number(periods) || 0) >= 2 && Math.abs(l - r) >= 0.005 ? l : null; })(),
      /**
       * نهاية العقد تُحسب بتقويم العقد نفسه.
       *
       * كانت تُحسب ميلاديًّا دائمًا ثم تُخزَّن — وحالة العقد تستعمل المخزَّنة
       * إن وُجدت، فتتجاوز الحساب الهجري الصحيح. النتيجة: عقد يبدأ 1448/02/18
       * هجريًّا كان ينتهي 1449/02/28 بدل 1449/02/18 (فرق عشرة أيام)، ولا
       * يُصلحه أي تعديل لاحق لأن القيمة الخاطئة محفوظة في القاعدة.
       */
      contract_end: d.contract_start
        ? derivedEndDate(d.contract_start, freq, periods, null, d.calendar === "hijri" ? "hijri" : "gregorian")
        : null,
      /* يوم السداد (مراجعة 29 سبتمبر 2026): من «أول استحقاق» إن أُدخل — هو ما
         كتبه المكتب صراحةً — لا من بداية العقد. كان عقدٌ يبدأ 1 يناير وأول
         استحقاقه 20 يناير يُجدوَل على الأول من كل شهر، فيظهر المستأجر «متأخرًا»
         من يوم 2 إلى 19 وهو لم يتأخر.
         وعند التعديل بلا «أول استحقاق» وبلا تغيير في البداية، يبقى اليوم المحفوظ:
         عقدٌ جُدِّد (فصُفِّر أول استحقاقه) لا يفقد يومه بتعديل اسم أو جوال. */
      billing_anchor_day: (() => {
        const dayOf = (v?: string | null) => (v ? parseDate(v).getDate() : null);
        if (d.first_due) return dayOf(d.first_due);
        const orig: any = id ? tenants.find((x) => x.id === id) : null;
        if (orig?.billing_anchor_day && orig.contract_start === d.contract_start) return Number(orig.billing_anchor_day);
        return dayOf(d.contract_start);
      })(),
      // المرافق: رقما حساب الكهرباء والماء ثابتان للوحدة ويبقيان مع تغيّر المستأجر؛
      // وقراءتا التسليم تُثبتان في مخالصة الإخلاء لاحقًا
      contract_no: normContractNo(d.contract_no),   // (14 ديسمبر) أرقام عربية ← لاتينية
      calendar: d.calendar === "hijri" ? "hijri" : "gregorian",  // _calAuto واجهة فقط
      vat_mode: ["on", "off"].includes(String(d.vat_mode)) ? d.vat_mode : "auto",
      carried_debt: Math.max(0, Number(d.carried_debt) || 0),
      first_due: d.first_due || null,
      unit_type: d.unit_type || null,
      rooms: d.rooms === "" || d.rooms == null ? null : Math.max(0, Math.min(50, Number(d.rooms) || 0)),
      baths: d.baths === "" || d.baths == null ? null : Math.max(0, Math.min(50, Number(d.baths) || 0)),
      acs: d.acs === "" || d.acs == null ? null : Math.max(0, Math.min(50, Number(d.acs) || 0)),
      elec_account: (d.elec_account || "").trim() || null,
      water_account: (d.water_account || "").trim() || null,
      meter_elec_in: (d.meter_elec_in || "").trim() || null,
      meter_water_in: (d.meter_water_in || "").trim() || null,
    };
    if (id) {
      // إن كانت الوحدة شاغرة فهذا تأجير جديد: تُصفَّر عدّادات المدة السابقة
      const prev = active.tenants.find((x) => x.id === id);
      /* القيم التي فُتح بها النموذج (30 سبتمبر 2026) — أساس «هل غيّر الموظف العدّادات؟»
         وأساس حارس التزامن أدناه. بدونها: النموذج المفتوح دقائق يحمل نسخة قديمة. */
      const init: { paid_periods: number | null; carried_debt: number | null; partial_amount?: number | null } =
        (d as any)._init || { paid_periods: prev?.paid_periods ?? null, carried_debt: (prev as any)?.carried_debt ?? null, partial_amount: (prev as any)?.partial_amount ?? null };
      /* (17 ديسمبر 2026 — مكتب الأولى، محل م8) «🔑 تأجير جديد» يكتب عقدًا جديدًا لمستأجر جديد:
         عدّادات السابق (دفعاته ودورته وإيجاره) تُؤرشف معه ولا تخصّ الجديد. كانت حرّاس «تغيير
         دورة السداد» و«تغيير الإيجار» تقرأ دفعات السابق فتمنع الحفظ («4 دفعات بالدورة القديمة»). */
      const reletNew = !!prev && isVacant(prev) && !!(d as any)._relet;
      /* «تعديل البيانات» على وحدة شاغرة لتأجيرها: نوجّه لـ«🔑 تأجير جديد» قبل أي حارس آخر —
         كان حارس «تغيير دورة السداد» يسبقه برسالة عن دفعات المستأجر السابق لا تفيد */
      if (prev && isVacant(prev) && !(d as any)._relet && payload.status === "active" && !(d as any)._fill) {
        return fail("لتأجير الوحدة لمستأجر جديد: اضغط «إلغاء» ثم «🔑 تأجير جديد» على بطاقة الوحدة — يحفظ المستأجر السابق ودينه ودفعاته ويفتح عقدًا جديدًا نظيفًا. «تعديل البيانات» هنا يُبقي الوحدة شاغرة.");
      }
      /* (17 ديسمبر 2026 — فحص الكتّاب) «الوحدة شاغرة» على مستأجر حالي كان يُخليه من التعديل: بلا تسوية
         ضمان ولا توثيق تسليم، والوحدات «ضمن عقده» تبقى مؤجّرة، وعدّاد دفعاته يُصفَّر فيظهر مدينًا بكل المدة. */
      if (prev && !isVacant(prev) && payload.status === "vacated" && !(d as any)._fill) {
        return fail("لإخلاء الوحدة: اضغط «إلغاء» ثم من قائمة الوحدة ⋯ «إنهاء العقد وإخلاء» — يسوّي الضمان ويوثّق التسليم ويُبقي دفعات المستأجر محسوبة له. «تعديل البيانات» لا يُخلي وحدة مؤجّرة.");
      }
      /* (17 ديسمبر 2026 — التميز، عمارة الملحم) وحدة شاغرة: الدورة والبداية والعدّاد والإيجار فيها هي عقد المستأجر
         السابق، ومنها يُحسب ما عليه حتى الإخلاء. تعديل لتجهيز الوحدة صفّر عدّاده (3 ← 0) فصار عليه 3,820 بدل 955.
         نعرض أثر التعديل على دينه ونسأل؛ وشروط العقد الجديد مكانها «🔑 تأجير جديد». */
      if (prev && isVacant(prev) && payload.status === "vacated" && !(d as any)._relet && String(prev.name || "").trim()) {
        const opts = { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) };
        const pNew = Math.max(0, Math.floor(Number(d.paid_periods) || 0));
        const before = contractState(prev, opts).legacyArrears || 0;
        const after = contractState({ ...(prev as any), ...payload, paid_periods: pNew } as any, opts).legacyArrears || 0;
        if (Math.abs(before - after) > 0.5) {
          const pick = await askChoice({
            title: `هذا التعديل يغيّر ما على ${prev.name}`,
            body: `ما عليه حتى الإخلاء: ${sar(before)} ريال ← ${sar(after)} ريال.\n`
              + "الدورة والبداية والإيجار و«مسدَّد حتى» في الوحدة الشاغرة هي عقده المنتهي. لتجهيز الوحدة لمستأجر جديد أدخل شروطه في «🔑 تأجير جديد».",
            options: [
              { value: "keep", label: "أبقِ ما عليه كما هو — لا تحفظ", hint: "ارجع للنموذج وأعد الحقول كما كانت، أو اضغط «إلغاء».", tone: "primary" },
              { value: "fix", label: "هذا تصحيح لبيانات عقده — احفظ", tone: "danger" },
            ],
          });
          if (pick !== "fix") { setSaving(false); return; }
        }
      }
      /* (23 ديسمبر 2026 — التميز، عمارة الملحم) نُقلت غرفة من «وصال» لصديقها «لقمان» بتغيير الاسم في السطر،
         فورث لقمان تاريخ عقدها ودفعتها، ثم «صُحّح» عدّادها فصار عليها 3,820. تغيير الشخص على وحدة لها تاريخ
         مالي = سؤال: مستأجر جديد (إخلاء ثم «🔑 تأجير جديد») أم تصحيح اسم نفس الشخص؟ تصحيح الإملاء
         (عائشة/عائشه) وإكمال الاسم لا يُسأل عنهما. lib/identity-edit.ts */
      let recordedPays: number | null = null;
      const recordedCount = async () => {
        if (recordedPays === null) {
          const { count } = await supabase.from("payments").select("id", { count: "exact", head: true }).eq("tenant_id", id);
          recordedPays = Number(count) || 0;
        }
        return recordedPays;
      };
      if (prev && !isVacant(prev) && !reletNew && payload.status !== "vacated"
          && personChanged({ name: prev.name, national_id: (prev as any).national_id }, { name: payload.name, national_id: payload.national_id })) {
        /* (التقييم العاشر) المال في الاتجاهين: مستأجر لم يدفع شيئًا وعليه متأخرات أو دين مُرحَّل —
           تغيير اسمه يحمّل الجديد دينه وتذهب له التذكيرات. كان الحارس يسأل عن الدفعات فقط. */
        const owed = (() => { try { return contractState(prev, { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) }).amountDue || 0; } catch { return 0; } })();
        const hist = (Number(prev.paid_periods) || 0) > 0 || (Number((prev as any).partial_amount) || 0) > 0
          || (Number((prev as any).carried_debt) || 0) > 0 || owed > 0.5 || (await recordedCount()) > 0;
        if (hist) {
          const n = await recordedCount();
          const pick = await askChoice({
            title: `غيّرت المستأجر من «${String(prev.name || "").trim()}» إلى «${String(payload.name || "").trim()}»`,
            body: `هذا السطر يحمل عقد «${String(prev.name || "").trim()}»: بدايته، والأقساط المسدَّدة`
              + (n > 0 ? `، و${paysAr(n)}` : "")
              + (owed > 0.5 ? `، وعليه ${sar(owed)} ريال لم تُسدَّد` : "")
              + `. لو حفظت، ينتقل كل هذا للاسم الجديد كأنه هو من دفع وعليه ما عليه.

`
              + `مستأجر جديد؟ أنهِ عقد السابق ثم سجّل الجديد — فيبقى حساب كل واحد له.`,
            options: [
              { value: "new", label: "مستأجر جديد — أنهِ عقد السابق أولًا", hint: `يفتح «إنهاء العقد وإخلاء» لـ«${String(prev.name || "").trim()}» الآن، ثم «🔑 تأجير جديد». لا يُحفظ هذا التعديل.`, tone: "primary" },
              { value: "fix", label: "نفس الشخص — تصحيح الاسم فقط، احفظ", tone: "danger" },
            ],
          });
          if (pick === "new") {
            /* مباشرة إلى المسار الصحيح بدل رسالة خطأ ونموذج مفتوح: نغلق التعديل (لا شيء حُفظ)
               ونفتح «إنهاء العقد وإخلاء» للمستأجر الحالي؛ بعده «🔑 تأجير جديد» على بطاقة الوحدة */
            const nm = String(payload.name || "").trim();
            setSaving(false); setModal(null);
            if (may("move_out")) {
              setTurnover(prev as any);
              notify("ok", `لم يتغيّر شيء. أنهِ عقد «${String(prev.name || "").trim()}» هنا، ثم اضغط «🔑 تأجير جديد» على بطاقة ${unitTitle(ul, prev.unit, "plain")} وسجّل «${nm}».`);
            } else {
              notify("err", `لم يتغيّر شيء. تسجيل «${nm}» مستأجرًا جديدًا يحتاج «إنهاء العقد وإخلاء» ثم «🔑 تأجير جديد» — اطلبه من صاحب المكتب.`);
            }
            return;
          }
          if (pick !== "fix") { setSaving(false); return; }
        }
      }
      /* (23 ديسمبر 2026) تغيير رقم وحدة لها دفعات: السندات المسجّلة تبقى برقمها القديم، وتاريخها ينتقل
         للرقم الجديد. عند التميز بُدّل رقما غرفتين فانعكست أرقام السندات. */
      if (prev && !reletNew && unitChanged(prev.unit, payload.unit) && (await recordedCount()) > 0) {
        const n = await recordedCount();
        if (!(await wqConfirm(
          `تغيير رقم ${ul} من «${prev.unit}» إلى «${payload.unit}».

`
          + `عليها ${paysAr(n)}: السندات تبقى برقم «${prev.unit}»، وعقدها ودفعاتها تنتقل مع الرقم الجديد.

`
          + `إن كان المستأجر انتقل فعلًا لوحدة أخرى، فالأصح «إنهاء العقد وإخلاء» ثم «🔑 تأجير جديد» في الوحدة الأخرى.

متابعة؟`
        ))) { setSaving(false); return; }
      }
      /**
       * تعديل الإيجار وسط عقد فيه دفعات مسجَّلة يُعيد تقييمها كلها بالسعر
       * الجديد: من دفع شهرين بـ5,000 يصير كأنه دفع بـ8,000، فتتغيّر متأخراته
       * دون أن يدفع شيئًا. هذا صحيح حسابيًّا (النظام يعدّ دفعات لا مبالغ)
       * لكنه مفاجئ — فنُنبّه ونقترح التجديد الذي يبدأ مدة جديدة بسعر جديد.
       */
      /**
       * تغيير دورة السداد وسط عقد عليه دفعات: العدّاد يعدّ دفعات بالدورة القديمة.
       * «مسدَّد 7» شهرية (سبعة أشهر) تُقرأ بعد التغيير سبع دفعات نصف سنوية —
       * ثلاث سنوات ونصف مقدّمًا، فيظهر المستأجر منتظمًا لسنوات. لم يكن عليه حارس
       * (بخلاف تغيير الإيجار أدناه). نمنع الحفظ ما لم يُراجَع «مسدَّد حتى»، ونعرض
       * ما يعادله بالدورة الجديدة.
       */
      if (prev && !reletNew && (prev.paid_periods || 0) > 0 && (d.payment_frequency || "monthly") !== (prev.payment_frequency || "monthly")
          && Number(d.paid_periods) === Number(init.paid_periods) && !(d as any)._paidPicked) {
        const oldM = freqMonths(prev.payment_frequency || "monthly"), newM = freqMonths(d.payment_frequency || "monthly");
        const months = (prev.paid_periods || 0) * (oldM || 0);
        const eq = oldM && newM ? months / newM : null;
        fail(`غيّرت دورة السداد لعقد عليه ${prev.paid_periods} دفعة مسجَّلة بالدورة القديمة`
          + (eq !== null ? ` (= ${months} ${months === 1 ? "شهر" : "أشهر"}${Number.isInteger(eq) ? `، أي ${eq} بالدورة الجديدة` : `، أي ${Math.floor(eq)} دفعة وجزء من التالية بالدورة الجديدة`})` : "")
          + `. راجع «مسدَّد حتى» واختر آخر دفعة سُدّدت فعلًا بالدورة الجديدة، ثم احفظ. أو جدّد العقد بالدورة الجديدة.`);
        return;
      }
      if (prev && !reletNew && (prev.paid_periods || 0) > 0 && Number(d.rent_amount) !== Number(prev.rent_amount)) {
        const st0 = contractState(prev, { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) });
        const after = contractState({ ...prev, rent_amount: Number(d.rent_amount) || 0 }, { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) });
        const diff = Math.round(after.amountDue - st0.amountDue);
        if (!(await wqConfirm(
          `تغيير الإيجار من ${sar(prev.rent_amount)} إلى ${sar(d.rent_amount)} ريال.\n\n`
          + `على هذا العقد ${prev.paid_periods} دفعة مسجَّلة، وستُقيَّم بالسعر الجديد — `
          + (diff > 0 ? `فيرتفع المتأخر ${sar(diff)} ريال.` : diff < 0 ? `فينخفض المتأخر ${sar(-diff)} ريال.` : "بلا أثر على المتأخر.")
          + `\n\nإن كان السعر الجديد يبدأ من مدة قادمة فالأفضل «تجديد العقد» بدل التعديل.\n\nمتابعة التعديل؟`
        ))) { setSaving(false); return; }
      }
      /* الرصيد الافتتاحي يُعدَّل يدويًّا، لكنه لا يقابله سجل دفعات — فإن
         كان للوحدة دفعات مسجّلة ننبّه، لأن التعديل يفكّ ارتباط العدّاد
         بالسجل ويجعل تقرير المالك يخالف حالة الوحدة. */
      const paidNew = Math.max(0, Math.floor(Number(d.paid_periods) || 0));
      const paidChanged = paidNew !== (Number(init.paid_periods) || 0);
      /* (27 ديسمبر 2026) جواب «الجزئي لأي دفعة؟»: «الشهر مدفوع كامل» يُدخل الجزئي في المسدَّد، فلا ينتقل للشهر التالي */
      const partNew = Math.max(0, Number(d.partial_amount) || 0);
      const partAnswered = !!(d as any)._partAnswered;
      const partChanged = partAnswered && !reletNew && Math.abs(partNew - (Number(init.partial_amount) || 0)) > 0.005;
      const carriedChanged = Math.abs((Number(payload.carried_debt) || 0) - (Number(init.carried_debt) || 0)) > 0.005;
      if (prev && paidChanged && !reletNew) {
        const recorded = await recordedCount();
        /* (23 ديسمبر 2026) الأثر بالريال — كان التحذير عامًّا بلا رقم، فصفّر موظف عدّادًا وقفز الدين 955 ← 3,820.
           (للوحدة الشاغرة حارسها أعلاه يعرض «ما عليه حتى الإخلاء».) */
        let moneyLine = "", debtUp = false;
        if (!isVacant(prev)) {
          const opts = { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) };
          const before = contractState(prev, opts).amountDue || 0;
          const after = contractState({ ...(prev as any), ...payload, paid_periods: paidNew, ...(partChanged ? { partial_amount: partNew } : {}) } as any, opts).amountDue || 0;
          debtUp = after - before > 0.5;
          if (Math.abs(before - after) > 0.5) moneyLine = `ما على ${String(prev.name || "").trim() || "المستأجر"} الآن: ${sar(before)} ريال ← بعد الحفظ: ${sar(after)} ريال.\n\n`;
        }
        /* بلا دفعات مسجّلة لا نسأل إلا إذا ارتفع الدين: رفع «مسدَّد حتى» عند إدخال البيانات أول مرة لا يزعج */
        /* أجاب عن الجزئي ورأى ما يصير عليه: لا نسأله مرة ثانية */
        if (!partAnswered && (recorded > 0 || debtUp) && !(await wqConfirm(
          `تغيير «الدفعات المسدَّدة» من ${Number(init.paid_periods) || 0} إلى ${paidNew}؟\n\n`
          + moneyLine
          + (recorded > 0 ? `على هذه الوحدة ${paysAr(recorded)} في السجل.\n` : "")
          + `التعديل اليدوي لا يضيف ولا يحذف دفعة — فقد يختلف العدّاد عن سجل المدفوعات وتقرير المالك.\n\n`
          + `للتراجع عن دفعة سُجّلت خطأً استعمل «↩︎ تراجع عن آخر دفعة».\n\nمتابعة؟`
        ))) { setSaving(false); return; }
      }

      const reletting = prev && isVacant(prev);
      /* إعادة التأجير عبر دالة واحدة لا تتجزأ (schema-v45): أرشفة السابق
         بدينه ودفعاته، ثم كتابة الجديد نظيفًا. لا يُترك نصف عملية. */
      if (reletting && (d as any)._relet) {
        const opening = Math.max(0, Math.min(Math.floor(Number(d.paid_periods) || 0), periods || 9999));
        const { data: rr, error: re } = await supabase.rpc("watheq_relet_unit", {
          p_tenant: id, p_debt: Number((d as any)._reletDebt) || 0, p_new: payload,
        });
        if (re) {
          console.error("Watheq relet error:", re);
          return fail(/does not exist|function/i.test(re.message)
            ? systemGap("PropertyView:1187", re)
            : friendlyError(re.message));
        }
        /* الجديد دفع عند التوقيع؟ رصيده الافتتاحي بعد الأرشفة (يُسجَّل أثره) */
        /* كان فشله يُعرض نجاحًا فيظهر الجديد متأخرًا بعد أول تحديث */
        if (opening > 0) {
          const { error: oe } = await supabase.from("tenants").update({ paid_periods: opening }).eq("id", id);
          if (oe) notify("err", `أُعيد تأجير الوحدة، لكن تعذّر حفظ ما دفعه ${payload.name} عند التوقيع (${opening} ${opening === 1 ? "دفعة" : "دفعات"}) — عدّله من «تعديل البيانات».`);
        }
        /* (v105) لغة المستأجر الجديد — دالة إعادة التأجير لا تكتب هذا العمود */
        if (normLang(payload.msg_lang) !== normLang(prev.msg_lang)) {
          await supabase.from("tenants").update({ msg_lang: normLang(payload.msg_lang) }).eq("id", id);
        }
        const fresh = { ...prev, ...payload, status: "active", paid_periods: opening, partial_amount: 0,
          carried_debt: 0, carried_debt_note: null, move_out_date: null } as Tenant;
        setItems(items.map((p) => p.id === active.id
          ? { ...p, tenants: p.tenants.map((t) => (t.id === id ? fresh : t)) } : p));
        /* مصير الدين: سداد نقدي في الدفتر، أو شطب بأثر. إن فشل هذا الجزء يبقى
           الدين مفتوحًا باسم صاحبه — لا يضيع شيء، ويُسوّى من «المتأخرات السابقة». */
        const arch = (rr as any)?.past_tenancy_id, fateD = (d as any)._reletFate;
        let fateErr: string | null = null;
        if (arch && Number((rr as any)?.debt) > 0 && fateD === "paid") {
          const mo = String((d as any)._prevMoveOut || "").slice(0, 10);
          const on = mo && mo <= today() ? mo : today();
          const { error: pe } = await supabase.rpc("watheq_record_past_payment", { p_past: arch, p_amount: Number((rr as any).debt), p_paid_on: on });
          if (pe) fateErr = pe.message;
        } else if (arch && Number((rr as any)?.debt) > 0 && fateD === "forgiven") {
          const { error: we } = await supabase.rpc("watheq_set_past_debt", { p_past: arch, p_status: "written_off", p_note: "تنازل عند إعادة التأجير" });
          if (we) fateErr = we.message;
        }
        const moved = Number((rr as any)?.payments_moved) || 0, dbt = Number((rr as any)?.debt) || 0;
        notify(fateErr ? "err" : "ok", `سُجّل ${payload.name} في الوحدة ${payload.unit || ""}`
          + (fateErr ? ` — لكن تعذّرت تسوية دين ${(d as any)._prevName || "السابق"} (${fateErr}). هو محفوظ مفتوحًا في «المتأخرات السابقة» — سوِّه من هناك.`
            : dbt > 0 && fateD === "paid" ? ` — وسداد ${(d as any)._prevName || "السابق"} (${sar(dbt)}) سُجّل في الدفتر`
            : dbt > 0 && fateD === "forgiven" ? ` — ودين ${(d as any)._prevName || "السابق"} (${sar(dbt)}) شُطب وحُفظ أثره`
            : dbt > 0 ? ` — ودين ${(d as any)._prevName || "السابق"} (${sar(dbt)}) محفوظ باسمه في «المتأخرات السابقة»` : "")
          + (moved ? ` · ودفعاته (${moved}) انتقلت معه` : ""));
        setSaving(false); setSaveErr(null); setModal(null);
        loadPast();
        router.refresh();
        return;
      }
      /* إعادة التأجير طريقها زرّ «إعادة تأجير» وحده. كان أي حفظ لوحدة شاغرة
         يُعدّ إعادة تأجير: «تعديل البيانات» لتصحيح رقم عدّاد مثلًا يُعيد
         المستأجر الذي غادر «مؤجّرًا» بعدّاد صفر — فيبدو مطالَبًا بالعقد كله. */
      if (reletting && payload.status === "active" && !(d as any)._fill) {
        return fail("لتأجير الوحدة لمستأجر جديد: اضغط «إلغاء» ثم «🔑 تأجير جديد» على بطاقة الوحدة — يحفظ المستأجر السابق ودينه ودفعاته ويفتح عقدًا جديدًا نظيفًا. «تعديل البيانات» هنا يُبقي الوحدة شاغرة.");
      }
      /* تعديل ينقل البداية للأمام ويصفّر المسدَّد وعلى المدة متأخرات: يُحفظ تصحيحًا
         (schema-v49) فتختفي متأخرات تلك المدة. إن كان المقصود تجديدًا فطريقه
         «تجديد العقد» الذي يسأل عنها. كان التعديل «يجدّد» صامتًا ويمحوها. */
      if (prev && prev.contract_start && payload.contract_start && paidNew === 0) {
        const jump = (Date.parse(String(payload.contract_start)) - Date.parse(String(prev.contract_start))) / 86400000;
        const st0 = contractState(prev, { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) });
        if (jump >= 25 && (st0.amountDue || 0) > 0) {
          const pick = await askChoice({
            title: `على المدة الحالية متأخرات ${sar(st0.amountDue)} ريال`,
            body: `نقلتَ بداية العقد ${plural(jump, "يومًا واحدًا", "يومين", "أيام", "يومًا")} للأمام وصفّرت المسدَّد — بهذا الحفظ تختفي هذه المتأخرات.`,
            options: [
              { value: "renew", label: "هذا تجديد — سأستعمل «تجديد العقد»", hint: "من قائمة الوحدة: يسألك عن المتأخرات ولا يضيّعها.", tone: "primary" },
              { value: "fix", label: "هذا تصحيح لبيانات أُدخلت خطأً — احفظ", tone: "danger" },
            ],
          });
          if (pick !== "fix") { setSaving(false); return; }
        }
      }
      /* (20 أكتوبر 2026) تخفيض «الدين المرحَّل» من التعديل يمسحه بلا سجل نقدي ولا سبب:
         المستأجر سدّد 3,600 فيصفّرها الموظف هنا — لا تدخل المحصَّل ولا تقرير المالك.
         السداد والشطب لهما طريقان مسجَّلان؛ الرفع (دين جديد) يبقى مسموحًا. */
      if (prev && carriedChanged && (Number(payload.carried_debt) || 0) < (Number(init.carried_debt) || 0) - 0.005) {
        return fail(`لا تُخفَّض المتأخرات السابقة من التعديل (${sar(Number(init.carried_debt) || 0)} ← ${sar(Number(payload.carried_debt) || 0)}) — يضيع بلا سجل. `
          + `إن استلمت سدادها: «💰 تسجيل دفعة» واختر «المتأخرات السابقة». وإن تنازل عنها المالك أو كان إدخالًا خاطئًا: «المتأخرات السابقة» ← شطب مع السبب.`);
      }
      /* (20 أكتوبر 2026) تغيير بداية العقد أو أول استحقاق أو التقويم وعليه دفعات مسدَّدة:
         العدّاد يُعاد حسابه من البداية الجديدة فيتغيّر المتأخر بصمت (3 مسدَّدة من يوليو
         «متأخر 2,000» ← نقل البداية لأكتوبر ← «منتظم»). نعرض قبل/بعد ونسأل. */
      if (prev && paidNew > 0) {
        const moved = prev.contract_start && payload.contract_start
          ? Math.abs((Date.parse(String(payload.contract_start)) - Date.parse(String(prev.contract_start))) / 86400000) : 0;
        const fdChanged = String((prev as any).first_due || "") !== String(payload.first_due || "");
        const calChanged = String((prev as any).calendar || "gregorian") !== String(payload.calendar || "gregorian");
        if (moved >= 25 || fdChanged || calChanged) {
          const opts = { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) };
          const before = contractState(prev, opts).amountDue || 0;
          const after = contractState({ ...(prev as any), ...payload, paid_periods: paidNew } as any, opts).amountDue || 0;
          if (Math.abs(before - after) > 0.5 && !(await wqConfirm(
            `تغيير ${moved >= 25 ? "بداية العقد" : fdChanged ? "أول تاريخ استحقاق" : "التقويم"} وعلى العقد ${paidNew} دفعة مسدَّدة يغيّر المتأخر:\n\n`
            + `قبل: ${sar(before)} ريال\nبعد: ${sar(after)} ريال\n\n`
            + `الدفعات المسدَّدة تُحسب من البداية الجديدة. إن كنت ترجّع العقد لبدايته الحقيقية لتُدخل دفعات قديمة، فسجّلها كلها بعد الحفظ حتى يرجع المتأخر صحيحًا.\n\nمتابعة؟`
          ))) { setSaving(false); return; }
        }
      }
      /**
       * كتابة قديمة فوق دفعة زميل (30 سبتمبر 2026).
       *
       * كان الحفظ يكتب «الدفعات المسدَّدة» و«الدين المرحَّل» من نسخة النموذج دائمًا:
       * موظف يفتح التعديل لتصحيح جوال، وزميله يسجّل دفعة في هذه الأثناء (العدّاد
       * صار 4)، فيحفظ الأول ويُعيد العدّاد 3 — دفعة مستلمة تختفي من الحساب.
       * الآن: العدّادات المالية لا تُكتب إلا إن غيّرها الموظف فعلًا، وحين تُكتب
       * يُشترط أن تكون في القاعدة كما فُتح بها النموذج؛ وإلا لا يُكتب شيء.
       */
      const { carried_debt: _cdNew, ...base } = payload as any;
      const full: any = { ...base,
        ...(paidChanged ? { paid_periods: paidNew } : {}),
        ...(partChanged ? { partial_amount: partNew } : {}),
        ...(carriedChanged ? { carried_debt: _cdNew } : {}) };
      let upd: any = supabase.from("tenants").update(full).eq("id", id);
      const guard = (col: string, v: any) => { upd = v === null || v === undefined ? upd.is(col, null) : upd.eq(col, v); };
      if (paidChanged || partChanged) guard("paid_periods", init.paid_periods);
      if (paidChanged || partChanged) guard("partial_amount", init.partial_amount);
      if (carriedChanged) guard("carried_debt", init.carried_debt);
      const { data: _u2, error } = await upd.select("id");
      if (error) { console.error("Watheq save error:", error); return fail(friendlyError(error.message)); }
      if (!_u2 || _u2.length === 0) {
        if (paidChanged || partChanged || carriedChanged) {
          /* صفر صفوف مع حارس: إمّا تغيّر العدّاد في القاعدة، وإمّا الصلاحيات. نقرأ لنعرف */
          const { data: cur } = await supabase.from("tenants").select("*").eq("id", id).limit(1);
          const row = Array.isArray(cur) ? cur[0] : null;
          if (row && (Number(row.paid_periods) !== Number(init.paid_periods ?? 0) || Math.abs((Number(row.partial_amount) || 0) - (Number(init.partial_amount) || 0)) > 0.005 || Math.abs((Number(row.carried_debt) || 0) - (Number(init.carried_debt) || 0)) > 0.005)) {
            setItems(items.map((pp) => pp.id === active.id
              ? { ...pp, tenants: pp.tenants.map((x) => (x.id === id ? { ...x, ...row } as Tenant : x)) } : pp));
            return fail(`لم يُحفظ شيء: سجّل أحد الزملاء دفعة أو عدّل رصيد هذه ${ul} أثناء فتحك النموذج `
              + `(الدفعات المسدَّدة الآن ${Number(row.paid_periods) || 0}${Number(row.carried_debt) > 0 ? ` · المتأخرات السابقة ${sar(row.carried_debt)}` : ""}). `
              + `أغلق النموذج وافتحه من جديد لترى الأرقام الحالية، ثم أعد تعديلك.`);
          }
        }
        return fail("هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب.");
      }
      setItems(items.map((p) => p.id === active.id
        ? { ...p, tenants: p.tenants.map((t) => (t.id === id ? { ...t, ...full } as Tenant : t)) } : p));
    } else {
      const paidSoFar = Math.max(0, Math.min(Math.floor(Number(d.paid_periods) || 0), periods || 9999));
      const { data, error } = await supabase.from("tenants").insert({ ...payload, paid_periods: paidSoFar }).select("*").single();
      if (error) { console.error("Watheq save error:", error); return fail(friendlyError(error.message)); }
      setItems(items.map((p) => (p.id === active.id ? { ...p, tenants: [...p.tenants, data as Tenant] } : p)));
    }
    setSaving(false); setSaveErr(null);
    setModal(null);
  }

  /** (v105) لغة رسائل المستأجر — من قائمة الوحدة بضغطة، وتُحفظ على الوحدة */
  async function chooseLang(t: Tenant) {
    const sug = suggestLang(t.name);
    const pick = await askChoice({
      title: `لغة الرسائل لـ${t.name || "المستأجر"}`,
      body: "كل رسالة واتساب لهذا المستأجر (التذكير، الإشعارات، السند، رابطه) تخرج بهذه اللغة تلقائيًّا.",
      options: MSG_LANGS.map((o) => ({ value: o.v, label: `${o.label}${normLang(t.msg_lang) === o.v ? " ✓ (الحالية)" : sug === o.v ? " — مقترحة" : ""}`,
        hint: o.v === "both" ? "العربي ثم الإنجليزي في الرسالة نفسها — إن لم تعرف لغته" : undefined, tone: normLang(t.msg_lang) === o.v ? "primary" as const : "neutral" as const })),
    });
    if (!pick || pick === normLang(t.msg_lang)) return;
    if (demo) { setItems(items.map((p) => p.id === active?.id ? { ...p, tenants: p.tenants.map((x) => x.id === t.id ? { ...x, msg_lang: pick } : x) } : p)); return; }
    if (await patchTenant(t.id, { msg_lang: pick })) notify("ok", `رسائل ${t.name} صارت: ${langLabel(pick)}`);
  }

  async function patchTenant(id: string, patch: any, collectedDelta = 0) {
    if (!active) return;
    const { data: _upd, error } = await supabase.from("tenants").update(patch).eq("id", id).select("id");
    if (error) { console.error("Watheq save error:", error); notify("err", friendlyError(error.message)); return false; }
    /* تعديل رفضته السياسات يرجع بلا خطأ وبصفر صفوف — لا نُحدّث الشاشة كأنه نجح */
    if (!_upd || _upd.length === 0) { notify("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."); return false; }
    if (collectedDelta) await supabase.from("properties").update({ collected: (active.collected || 0) + collectedDelta }).eq("id", active.id);
    setItems(items.map((p) => p.id === active.id ? {
      ...p,
      collected: collectedDelta ? (p.collected || 0) + collectedDelta : p.collected,
      tenants: p.tenants.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    } : p));
      return true;
  }

  async function deleteTenant(id: string) {
    if (!active) return;
    /**
     * الحذف لا يمحو الدفعات — تبقى في السجل بلا وحدة (on delete set null)،
     * وتبقى في تقارير المالك وكشف التحصيل (تجمع كل دفعات العقار). لكنها كانت
     * تفقد اسم دافعها ووحدته (تأخذهما من الصفّ المحذوف) فتظهر «—». الآن يُختم
     * عليها الاسم والوحدة قبل الحذف — كما يفعل الأرشيف عند إعادة التأجير.
     */
    const t = active.tenants.find((x) => x.id === id);
    const { count } = await supabase.from("payments")
      .select("id", { count: "exact", head: true }).eq("tenant_id", id);
    const n = Number(count) || 0;
    /* (24 نوفمبر 2026) نافذة بأزرار مسمّاة: «رجوع» هو الافتراضي، والحذف زر أحمر يقول ما يحدث */
    const pick = await askChoice({
      title: `حذف ${unitTitle(ul, t?.unit, "plain")} — ${t?.name || "الوحدة"}؟`,
      body: n > 0
        ? `عليها ${n} دفعة مسجّلة. الدفعات لا تُحذف: تبقى في تقارير المالك وكشف التحصيل باسم «${t?.name || "—"}»، لكنها تختفي من كشف الوحدة.\n\nإن كان المستأجر خرج وسيحلّ غيره فاستعمل «إعادة التأجير» — تحفظ دينه وسجلّه.`
        : "لا دفعات مسجّلة عليها. يُحذف صفّ الوحدة وبياناتها.",
      options: [
        { value: "back", label: "رجوع — لا تحذف", tone: "primary" },
        { value: "delete", label: `احذف ${unitTitle(ul, t?.unit, "plain")}`.trim(), hint: n > 0 ? "للصفوف المكرّرة أو المُدخلة خطأً فقط." : undefined, tone: "danger" },
      ],
      backLabel: "إغلاق",
    });
    if (pick !== "delete") return;
    if (n > 0 && t) {
      /* اسم الدافع ووحدته على دفعاته قبل الحذف — وإلا تظهر «—» في التقارير */
      const { error: se } = await supabase.from("payments")
        .update({ payer_name: t.name || null, unit_label: t.unit || null })
        .eq("tenant_id", id).is("payer_name", null);
      if (se && !/payer_name|unit_label|column/i.test(se.message)) {
        return notify("err", `لم يُحذف شيء: تعذّر حفظ اسم المستأجر على دفعاته (${se.message}).`);
      }
    }
    const { data: _del, error } = await supabase.from("tenants").delete().eq("id", id).select("id");
    /* حذف رفضته السياسات يرجع بلا خطأ وبصفر صفوف — لا نوهم الموظف أنه نجح */
    if (!error && (!_del || _del.length === 0)) { notify("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."); return; }
    if (error) { console.error("Watheq save error:", error); return notify("err", friendlyError(error.message)); }
    setItems(items.map((p) => (p.id === active.id ? { ...p, tenants: p.tenants.filter((t) => t.id !== id) } : p)));
  }

  async function addNote(text: string, extra?: { due_date?: string | null; kind?: string; unit?: string | null }) {
    if (!active || !text.trim()) return;
    const { data, error } = await supabase.from("property_notes")
      .insert({ property_id: active.id, text: text.trim(), note_date: today(),
                due_date: extra?.due_date || null, kind: extra?.kind || "other", unit: extra?.unit || null })
      .select("*").single();
    if (error) { console.error("Watheq save error:", error); return notify("err", friendlyError(error.message)); }
    setItems(items.map((p) => (p.id === active.id ? { ...p, property_notes: [data as Note, ...p.property_notes] } : p)));
  }

  /** إغلاق المهمة أو إعادة فتحها — المتابعة تحتاج «تمّت» وإلا تتراكم وتُهمل */
  async function toggleNote(n: Note) {
    if (!active) return;
    const done_at = n.done_at ? null : new Date().toISOString();
    const { data, error } = await supabase.from("property_notes")
      .update({ done_at }).eq("id", n.id).select("*");
    if (error) return notify("err", friendlyError(error.message));
    if (!data?.length) return notify("err", "هذا الإجراء يحتاج صلاحية أعلى.");
    setItems(items.map((p) => (p.id === active.id
      ? { ...p, property_notes: p.property_notes.map((x) => (x.id === n.id ? (data[0] as Note) : x)) } : p)));
  }

  async function deleteNote(id: string) {
    if (!active) return;
    const { data: _delN } = await supabase.from("property_notes").delete().eq("id", id).select("id");
    if (!_delN || _delN.length === 0) { notify("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب."); return; }
    setItems(items.map((p) => (p.id === active.id ? { ...p, property_notes: p.property_notes.filter((n) => n.id !== id) } : p)));
  }

  async function doRenew(t: Tenant, opts: { periods: number; newAmount: number | null; newFrequency: Frequency; arrears?: "carry"; fromToday?: boolean }) {
    if (!active) return;
    /**
     * متأخرات المدة المنتهية: ثلاثة مصائر لا اثنان.
     *
     * كان «إلغاء = سُدّدت بالكامل ولا تُرحَّل» يمحوها بلا أثر: إن استُلمت نقدًا
     * لم تدخل الدفتر ولا تقرير المالك، وإن تُنوزل عنها ضاع أنها كانت دينًا —
     * العطل نفسه الذي أُصلح في إعادة التأجير. الآن تُرحَّل دائمًا أولًا (فلا
     * تضيع مهما حدث بعدها)، ثم: تبقى، أو «استلمتُها» (سداد نقدي في الدفتر)، أو
     * «تنازلتُ عنها» (شطب جزئي بسببه — schema-v48).
     */
    /* الرقم المعروض في السؤال هو ما سيُرحَّل فعلًا — من الدالة نفسها، لا
       حسابٌ موازٍ. كان يعرض متأخر اليوم (contractState) بينما يُرحَّل رصيد
       المدة كاملة، فيختلف الرقمان عند التجديد المبكر أو داخل مهلة السماح. */
    /**
     * التجديد من بيانات طازجة وبحارس (30 سبتمبر 2026).
     *
     * كان يحسب من نسخة الشاشة: دفعة سجّلها زميل قبل دقيقة لا تدخل الرصيد
     * المرحَّل (فيُرحَّل دين دُفع)، ونقرتان على «تأكيد التجديد» أو موظفان معًا
     * يجدّدان مرتين — سنتان بدل سنة ورصيد مرحَّل مضاعف. الآن نقرأ الصفّ من
     * القاعدة، ونكتب بشرط أن تكون نهاية المدة ما زالت كما قرأناها.
     */
    const { data: freshRows, error: fErr } = await supabase.from("tenants").select("*").eq("id", t.id).limit(1);
    if (fErr) return notify("err", `تعذّر قراءة العقد قبل التجديد — لم يُجدَّد (${fErr.message}).`);
    const fresh: Tenant | null = Array.isArray(freshRows) && freshRows[0] ? { ...t, ...freshRows[0] } : null;
    if (!fresh) return notify("err", "لم يعد هذا العقد موجودًا — حدّث الصفحة.");
    if (String(fresh.contract_end || "") !== String(t.contract_end || "") || String(fresh.contract_start || "") !== String(t.contract_start || "")) {
      setItems(items.map((pp) => pp.id === active.id ? { ...pp, tenants: pp.tenants.map((x) => (x.id === t.id ? fresh : x)) } : pp));
      setRenewing(null);
      return notify("err", `جُدّد عقد ${t.name} أو عُدّلت مدته للتو من جهاز آخر (ينتهي الآن ${fresh.contract_end || "—"}) — لم يُجدَّد مرة ثانية. راجع الوحدة ثم جدّد إن لزم.`);
    }
    /* خارج نافذة التجديد: غالبًا ضغطة على الوحدة الخطأ — نسأل ولا نمنع */
    if (!needsRenewal(fresh) && renewAcked.current !== t.id && !(await wqConfirm(`عقد ${t.name} لا ينتهي قبل ${contractState(fresh).endDate || "—"} — خارج نافذة التجديد.\n\nالتجديد الآن يبدأ المدة الجديدة من نهاية الحالية ويُرحّل ما لم يُدفع منها دينًا.\n\nالمتابعة على أي حال؟`))) return;
    /* vat: الرصيد المرحَّل بضريبة الوحدة (lib/contracts يقبله حين يدعمه؛ any ليبني في الحالين) */
    const renewOpts: any = { periods: opts.periods, newAmount: opts.newAmount, newFrequency: opts.newFrequency, arrears: "carry", vat: unitVat(fresh, active), fromToday: !!opts.fromToday };
    const fields = renewContract(fresh, renewOpts);
    t = fresh;
    const toSettle = Math.round(((Number((fields as any).carried_debt) || 0) - (Number(t.carried_debt) || 0)) * 100) / 100;
    let fate: "carry" | "paid" | "forgiven" = "carry";
    if (toSettle > 0 && opts.arrears !== "carry") {
      const pick = await askChoice({
        title: `على ${t.name} ${sar(toSettle)} ريال من المدة المنتهية`,
        body: "متأخرة أو لم تحلّ بعد. كيف نتعامل معها في التجديد؟",
        options: [
          { value: "carry", label: "تبقى دينًا مرحَّلًا على العقد الجديد", hint: "يبقى مطلوبًا حتى يُسدَّد.", tone: "primary" },
          { value: "paid", label: "استلمتُها", hint: "يُسجَّل سدادها في الدفتر ويظهر في تقرير المالك." },
          { value: "forgiven", label: "تنازلتُ عنها", hint: "تُشطب ويبقى أثرها في السجل.", tone: "danger" },
        ],
        backLabel: "رجوع — لا تجدّد الآن",
      });
      if (!pick) return;   // رجوع: لا تجديد
      fate = pick as "carry" | "paid" | "forgiven";
    }
    let rq: any = supabase.from("tenants").update(fields).eq("id", t.id);
    rq = t.contract_end ? rq.eq("contract_end", t.contract_end) : rq.is("contract_end", null);
    rq = t.contract_start ? rq.eq("contract_start", t.contract_start) : rq.is("contract_start", null);
    const { data: _u3, error } = await rq.select("id");
    if (error) { console.error("Watheq save error:", error); return notify("err", friendlyError(error.message)); }
    if (!_u3 || _u3.length === 0) {
      /* صفر صفوف: جدّده غيرنا بين القراءة والكتابة، أو لا صلاحية */
      const { data: again } = await supabase.from("tenants").select("contract_end").eq("id", t.id).limit(1);
      if (Array.isArray(again) && again[0] && String(again[0].contract_end || "") !== String(t.contract_end || "")) {
        setRenewing(null); router.refresh();
        return notify("err", `جُدّد عقد ${t.name} من جهاز آخر في اللحظة نفسها — لم يُجدَّد مرة ثانية.`);
      }
      return notify("err", "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب.");
    }
    /* (schema-v79) الوحدات «ضمن عقد» هذه الوحدة تأخذ مدة العقد الجديدة معها —
       تواريخها فقط؛ المال كله يبقى على الرئيسية (الحارس في القاعدة يُبقيه صفرًا) */
    const coveredUnits = active.tenants.filter((x: Tenant) => x.covered_by === t.id && !isVacant(x));
    const coveredSync = {
      contract_start: fields.contract_start, contract_end: fields.contract_end, payment_frequency: fields.payment_frequency,
      contract_periods: fields.contract_periods, first_due: (fields as any).first_due ?? null, term_started_at: (fields as any).term_started_at,
    };
    if (coveredUnits.length) {
      const { error: ce } = await supabase.from("tenants").update(coveredSync).in("id", coveredUnits.map((x: Tenant) => x.id));
      if (ce) notify("err", `جُدّد العقد، لكن تعذّر تحديث مدة الوحدات المشمولة (${coveredUnits.map((x: Tenant) => x.unit || "—").join("، ")}): ${ce.message}`);
    }
    /* ما رحّله التجديد فعلًا — هو ما يُسدَّد أو يُشطب، لا رقمٌ محسوب منفصلًا */
    const carriedNow = Number((fields as any).carried_debt) || 0;
    const moved = Math.round((carriedNow - (Number(t.carried_debt) || 0)) * 100) / 100;
    let carriedAfter = carriedNow;
    if (moved > 0 && fate !== "carry") {
      const { error: fe } = fate === "paid"
        ? await supabase.rpc("watheq_record_carried_payment", { p_tenant: t.id, p_amount: moved, p_paid_on: today() })
        : await supabase.rpc("watheq_write_off_carried", { p_tenant: t.id, p_amount: moved, p_note: "تنازل عن متأخرات المدة المنتهية عند التجديد" });
      if (fe) notify("err", `جُدّد العقد، لكن تعذّرت تسوية المتأخرات (${/p_amount|does not exist|function/i.test(fe.message)
        ? systemGap("PropertyView:1471") : friendlyError(fe.message)}). هي محفوظة دينًا مرحَّلًا — سوِّها من «المتأخرات السابقة».`);
      else {
        carriedAfter = Math.round((carriedNow - moved) * 100) / 100;
        notify("ok", fate === "paid" ? `جُدّد العقد — وسُجّل استلام المتأخرات (${sar(moved)} ريال) في الدفتر.`
          : `جُدّد العقد — وشُطبت المتأخرات (${sar(moved)} ريال) وحُفظ أثرها.`);
      }
    } else if (carriedNow > 0) notify("ok", `جُدّد العقد — ورُحّل دين ${sar(carriedNow)} ريال يظهر على الوحدة حتى يُسدَّد.`);
    else notify("ok", `جُدّد عقد ${t.name} حتى ${arDate(fields.contract_end)}.`);
    // توثيق التجديد في سجل العقار
    /* الملاحظة توثيق لا شرط: إن رفضتها الصلاحيات نُكمل ونُعلم بلا إفشال العملية */
    const noteRes = await supabase.from("property_notes").insert({
      property_id: active.id, note_date: today(),
      /* الفجوة غير المفوترة (fromToday) تُوثَّق في السجل — قرار المكتب يُقال صراحةً لا صمتًا */
      text: `تجديد عقد ${t.name} (${unitLabel(active.property_type)} ${t.unit || "—"}) — من ${arDate(fields.contract_start)} إلى ${arDate(fields.contract_end)} بقيمة ${sar(fields.rent_amount)} ريال / ${freqShort(fields.payment_frequency)}`
        + ((fields as any).gap && (fields as any).gap.days > 0 ? ` (بدأت من اليوم؛ ما بين ${(fields as any).gap.from} و${(fields as any).gap.to} غير مفوتَر)` : ""),
    });
    setItems(items.map((pp) => pp.id === active.id ? {
      ...pp,
      tenants: pp.tenants.map((x) => (x.id === t.id ? { ...x, ...fields, carried_debt: carriedAfter } as Tenant
        : x.covered_by === t.id && !isVacant(x) ? { ...x, ...coveredSync } as Tenant : x)),
    } : pp));
    setRenewing(null);
    if (noteRes.error) notify("err", "جُدّد العقد، لكن تعذّرت كتابة الملاحظة في سجل العقار.");
    router.refresh();
  }

  async function openStatement(t: Tenant, mode: "brief" | "full" = "full") {
    if (!active) return;
    // نجلب سجل المدفوعات الموثّق ليظهر في الكشف بتواريخه وطرقه
    /* دفعات المدة الحالية وحدها (schema-v44): بعد التجديد أو إعادة التأجير
       كان الكشف يجمع دفعات المدة السابقة — أو دفعات مستأجر سابق — مع قيمة
       عقد المدة الحالية، فيقول «المسدَّد 60,000 من 30,000». */
    let q = supabase.from("payments")
      .select("*")
      .eq("tenant_id", t.id);
    const since = (t as any).term_started_at;
    if (since && /^\d{4}-\d{2}-\d{2}T/.test(String(since))) q = q.gte("created_at", since);
    const { data, error } = await q.order("paid_on", { ascending: true }).limit(500);
    if (error) console.error("Watheq statement payments error:", error);
    const sh = statementHTML(t as any, active as any, issuer || {}, (data || []) as any, mode);
    openDoc(normLang(t.msg_lang) === "en" ? startInEnglish(sh) : sh);
  }

  const [stmtOpen, setStmtOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  /* (14 ديسمبر 2026) «نرفع بياناتك عنك» و«أرقام عقود إيجار» */
  const [setupOpen, setSetupOpen] = useState(false);
  const [ejarOpen, setEjarOpen] = useState(false);
  /* «لاحقًا» لسطر أرقام إيجار: لكل عقار 30 يومًا، في هذا المتصفح فقط */
  const [ejarLater, setEjarLater] = useState<Record<string, number>>({});
  useEffect(() => { try { setEjarLater(JSON.parse(localStorage.getItem("wq_ejar_later") || "{}") || {}); } catch { /* */ } }, []);
  function snoozeEjar(pid: string, on: boolean) {
    setEjarLater((m) => {
      const n = { ...m };
      if (on) n[pid] = Date.now() + 30 * 86400000; else delete n[pid];
      try { localStorage.setItem("wq_ejar_later", JSON.stringify(n)); } catch { /* */ }
      return n;
    });
  }
  const [debtOpen, setDebtOpen] = useState(false);
  /* سجلّ فواتير الوحدة: الجدول كان يُكتب فيه ولا يُقرأ — فالمكتب يُصدر
     ثلاث فواتير لوحدة ولا يستطيع رؤيتها ولا إعادة طباعة واحدة طلبها المستأجر. */
  const [invoicesFor, setInvoicesFor] = useState<Tenant | null>(null);
  /* (v106) مستندات وصور ملف المستأجر */
  const [filesFor, setFilesFor] = useState<Tenant | null>(null);
  /* (v134) 📁 مستندات العقار — لكل عقار: الصك والمخططات والرخص… وعددها في رأس العقار */
  const [docsOpen, setDocsOpen] = useState(false);
  const [docCounts, setDocCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const pid = activeId;
    if (!pid || docCounts[pid] !== undefined) return;
    let off = false;
    (async () => {
      try {
        const { count, data, error } = await supabase.from("property_docs").select("id", { count: "exact", head: true })
          .eq("property_id", pid).is("archived_at", null);
        if (error || off) return;   // قبل ترحيل v134 لا جدول — لا شارة، بلا خطأ
        setDocCounts((m) => ({ ...m, [pid]: typeof count === "number" ? count : (data || []).length }));
      } catch { /* الشارة ثانوية */ }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, supabase]);
  const docCount = activeId ? docCounts[activeId] || 0 : 0;
  const [collOpen, setCollOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  /* خطأ الحفظ يُعرض داخل النموذج لا إشعارًا عائمًا في أعلى الصفحة: على
     الجوال يكون المستخدم منزلًا داخل نموذج طويل، فيضغط «حفظ» ويظهر الإشعار
     خارج نظره — فيقول «ضغطت ولا صار شي». */
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fail = (m: string) => { setSaveErr(m); notify("err", m); setSaving(false); };
  const hasDemo = items.some((p) => (p as any).is_demo);
  /* إجمالي المتأخرات السابقة — رقم يتراكم بصمت ولا يظهر في أي شاشة */
  const carriedTotal = items.reduce((a, p) => a + (p.tenants || []).reduce((b, t) => b + Math.max(0, Number((t as any).carried_debt) || 0), 0), 0)
    + pastOwed();

  async function seedDemo() {
    setSeeding(true);
    try {
      const r = await fetch("/api/demo", { method: "POST" });
      const j = await r.json();
      if (!r.ok) { notify("err", j.error || "تعذّر التجهيز"); return; }
      notify("ok", `جاهز — ${j.properties} عقارات و${j.units} وحدة. تجوّل وجرّب كل شيء.`);
      router.refresh();
    } finally { setSeeding(false); }
  }
  /* الصفحة العامة ترسم الدليل وتبعث أفعاله — واللوحة تنفّذها */
  useEffect(() => {
    const h = (e: any) => onGuideEvent(String(e?.detail || ""));
    window.addEventListener("watheq:guide", h);
    return () => window.removeEventListener("watheq:guide", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** أفعال دليل التجربة: كل خطوة تفتح ما تشرحه بدل أن تصفه */
  function onGuideEvent(ev: string) {
    if (ev === "filter:late") { setFilter("late"); setSort("amount"); window.scrollTo({ top: 400, behavior: "smooth" }); }
    else if (ev === "open:statement") setStmtOpen(true);
    else if (ev === "open:owner") setReporting(true);
    else if (ev === "clear-demo") void clearDemo();
  }

  /** دعوة التسجيل في التجربة العامة — DemoClient يستمع لهذا الحدث */
  const demoJoin = () => window.dispatchEvent(new CustomEvent("watheq:demo-join"));

  async function clearDemo(silent = false) {
    /* التجربة العامة بلا حساب: لا شيء يُحذف من خادم — ندعوه للتسجيل */
    if (demo) { window.dispatchEvent(new CustomEvent("watheq:demo-join")); return; }
    if (!silent && !(await wqConfirm("حذف كل البيانات التجريبية؟\n\nتُحذف العقارات الخمسة ووحداتها ودفعاتها ومصروفاتها — ولا تمسّ أي بيانات حقيقية."))) return;
    const r = await fetch("/api/demo", { method: "DELETE" });
    const j = await r.json();
    if (!r.ok) return notify("err", j.error || "تعذّر الحذف");
    if (!silent) notify("ok", "حُذفت البيانات التجريبية — ابدأ ببياناتك.");
    router.refresh();
  }
  async function openPropertyStatement(mode: "brief" | "full", period: StatementPeriod) {
    if (!active) return;
    setStmtOpen(false);
    if (!period) { openDoc(propertyStatementHTML(active as any, issuer || {}, mode)); return; }
    /* الأرقام من السجل الفعلي للفترة — لا من الحالة اللحظية، فيطابق تقرير المالك */
    /* على دفعات — Supabase يقصّ عند 1000 صف بصمت */
    const [pay, exp] = await Promise.all([
      fetchAllRows(supabase as any, "payments", "*",
        (q) => q.eq("property_id", active.id).gte("paid_on", period.from).lte("paid_on", period.to))
        .then((data) => ({ data, error: null as any })).catch((e) => ({ data: null as any, error: { message: e.message } })),
      /* كل الحقول: «على من» (billable) و«من دفع» (paid_by) يحدّدان صافي المالك */
      fetchAllRows(supabase as any, "expenses", "*",
        (q) => q.eq("property_id", active.id).gte("spent_on", period.from).lte("spent_on", period.to))
        .then((data) => ({ data, error: null as any })).catch((e) => ({ data: null as any, error: { message: e.message } })),
    ]);
    if (pay.error) return notify("err", friendlyError(pay.error.message));
    const nameOf: Record<string, { name: string; unit: string | null }> = {};
    (active.tenants || []).forEach((t) => { nameOf[t.id] = { name: t.name, unit: t.unit }; });
    const rowsP = (pay.data || []).map((x: any) => ({
      /* الساكن الحالي باسمه الحيّ (يسري عليه أي تصحيح)؛ ودفعات من سبقه بالاسم المحفوظ فيها */
      ...x, tenant_name: (x.tenant_id && nameOf[x.tenant_id]?.name) || x.payer_name || "—", unit: (x.tenant_id && nameOf[x.tenant_id]?.unit) || x.unit_label || null,
    }));
    /* إعدادات الضريبة للمستأجرين السابقين — لضريبة دفعاتهم (بإعدادات من دفع) */
    const pastQ = await fetchAllRows(supabase as any, "past_tenancies", "id, snapshot", (q: any) => q.eq("property_id", active.id)).then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e }));
    openDoc(propertyStatementHTML(active as any, issuer || {}, mode, period, rowsP as any, (exp.data || []) as any,
      pastQ.error ? undefined : pastVatOf(pastQ.data as any)));
  }

  /** تصدير وحدات العقار CSV — يفتح مباشرة في Excel بترميز عربي سليم */
  function exportCSV() {
    if (!active) return;
    const ul = unitLabel(active.property_type);
    const g = { graceDays: Number(active.grace_days) || 0 };
    const head = ["الاسم", ul, "الجوال", "جوال إضافي", "الهوية/السجل", "الإيجار", "الدورة",
      "بداية العقد", "نهاية العقد", "الحالة", "المتأخر (ريال)", "الدفعة القادمة"];
    const lines = (active.tenants || []).map((t) => {
      const st = contractState(t, g);
      const key = rowKey(t, st);
      return [t.name, t.unit || "", t.phone || "", t.phone2 || "", t.national_id || "",
        Number(t.rent_amount) || 0, freqShort(t.payment_frequency),
        t.contract_start || "", st.endDate || "", unitStatusLabel(key as any, st),
        key === "late" || key === "partial" ? dueWithVat(st, t, active) : 0, st.nextDueDate || ""]
        .map(csvCell).join(",");   /* csvCell: يمنع حقن المعادلات في Excel (30 سبتمبر 2026) */
    });
    const csv = "\uFEFF" + [head.map(csvCell).join(","), ...lines].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const aEl = document.createElement("a");
    aEl.href = url; aEl.download = `${active.name}-${today()}.csv`;
    aEl.click(); URL.revokeObjectURL(url);
  }

  async function openInvoice(t: Tenant) {
    if (!active) return;
    const st = contractState(t, { graceDays: Number(active?.grace_days) || 0, ...windowsOf(active) });
    /* فارغ = سنة بدورة العقد (كان 12 لكل الدورات: «الدفعة 3 من 12» لعقد ربع سنوي) */
    const total = t.contract_periods || defaultTermPeriods((t.payment_frequency || "monthly") as Frequency);
    /* (20 أكتوبر 2026) عقد مسدَّد كله: كانت تصدر «الدفعة 12 من 12» مستحقة اليوم — فاتورة ضريبية
       بمطالبة لا وجود لها تحرق رقمًا من التسلسل. */
    if (st.fullyPaid) {
      notify("err", `دفعات عقد ${t.name} مسدَّدة كلها — لا فاتورة مستحقة. للعقد الجديد جدّده أولًا.`);
      return;
    }
    const n = Math.min((t.paid_periods || 0) + 1, total);
    const period = `الدفعة ${n} من ${total}`;
    const amount = Number(t.rent_amount) || 0;
    const dueDate = st.nextDueDate || today();

    /* فاتورة بمبلغ صفر: وُجدت واحدة فعلًا في بيانات الإنتاج (28 سبتمبر 2026).
       تحدث حين يكون إيجار الوحدة صفرًا أو فارغًا — وحدة أُنشئت ولم يُدخَل
       إيجارها بعد. والفاتورة الضريبية بصفر ريال مستند بلا معنى: تحرق رقمًا
       من التسلسل، وتظهر في تصدير الفواتير وفي أي مراجعة ضريبية بلا تفسير.
       نمنعها ونقول أين يُصحَّح، لا نمنع بصمت. */
    if (!(amount > 0)) {
      notify("err", `لا تُصدَر فاتورة بمبلغ صفر — أدخل إيجار ${unitLabel(active.property_type)} ${t.unit || t.name} أولًا من «تعديل البيانات».`);
      return;
    }

    /* (25 نوفمبر 2026) غير المسجَّل في الضريبة لا يحصّلها: الضريبة مفعّلة على العقار ورقم المورّد
       (المكتب، أو المالك إن كانت الفاتورة باسمه) غير صحيح ⇒ لا نُصدر مستندًا فيه سطر ضريبة. */
    if (unitVatApplies(t, active)) {
      const ownerSeller = (active as any).rent_seller === "owner";
      const sellerVat = ownerSeller ? (active as any).owner_vat_number : (issuer as any)?.vat_number;
      if (!isValidVatNo(sellerVat)) {
        notify("err", `الضريبة مفعّلة على «${active.name}» لكن ${ownerSeller ? "الرقم الضريبي للمالك" : "رقمك الضريبي"} ${sellerVat ? "غير صحيح" : "غير مسجَّل"} — ومن لم يسجّل في الضريبة لا يحصّلها. `
          + (ownerSeller ? "أضف رقم المالك الصحيح من إعدادات العقار" : "أضف رقمك الضريبي من الإعدادات ← بيانات الفوترة") + "، أو أطفئ الضريبة من إعدادات العقار إن لم تكن مسجَّلًا.");
        return;
      }
    }
    /* فاتورة ثانية لنفس الدفعة تُصدَر بصمت: المكتب يضغط «فاتورة» مرتين فتخرج
       فاتورتان ضريبيتان برقمين مختلفين لنفس المبلغ ونفس الفترة، ولا شيء ينبّه.
       نسأل قبل الإصدار — والقرار يبقى له، فقد يكون الإصدار الثاني مقصودًا. */
    const { data: dup } = await supabase.from("invoices")
      .select("invoice_no,issue_date")
      .eq("tenant_id", t.id).eq("period_label", period).neq("status", "void").limit(3);
    if (dup && dup.length) {
      const list = dup.map((x: any) => `${x.invoice_no}${x.issue_date ? ` (${arDate(x.issue_date)})` : ""}`).join("\n");
      const pick = await askChoice({
        title: `صدرت فاتورة لنفس الفترة من قبل`,
        body: `${period} — ${t.name}\n${list}`,
        options: [
          { value: "reprint", label: "أعد طباعة الفاتورة الموجودة", hint: "يفتح سجل فواتير الوحدة — بلا رقم جديد.", tone: "primary" },
          { value: "new", label: "أصدر فاتورة جديدة برقم جديد", hint: "مستند ثانٍ لنفس الفترة — فقط إن كان ذلك مقصودًا." },
        ],
      });
      if (!pick) return;
      if (pick === "reprint") { setInvoicesFor(t); return; }
    }

    // ترقيم متسلسل من قاعدة البيانات
    /* رقم الفاتورة الضريبية من القاعدة وحدها. كان الفشل يُسقط إلى «INV-السنة-0001»
       بصمت — فاتورة ضريبية برقم مكرَّر. الآن الفشل يوقف الإصدار ويقول لماذا. */
    /* المنتهي: الإدراج سيُرفض (v67) بعد حجز رقم — فجوة في تسلسل الفواتير الضريبية */
    if (limits?.readOnly) return notify("err", LIMIT_MSG.readOnly);
    const { data, error: invErr } = await supabase.rpc("next_invoice_no", { p_user: await officeId(supabase) });
    if (invErr || typeof data !== "string") {
      notify("err", /not authorized/i.test(invErr?.message || "")
        ? "لا تملك صلاحية إصدار الفواتير في هذا المكتب"
        : `تعذّر الحصول على رقم فاتورة — لم تُصدر. ${friendlyError(invErr?.message || "")}`);
      return;
    }
    const invoiceNo = data;

    /* سجلّ الفاتورة قبل طباعتها: فاتورة ضريبية صدرت بلا سجلّ لا تظهر في التصدير */
    const { data: saved, error: insErr } = await supabase.from("invoices").insert({
      user_id: await officeId(supabase),
      tenant_id: t.id, property_id: active.id,
      invoice_no: invoiceNo, due_date: dueDate, period_label: period, amount,
      issue_date: today(), status: "issued",
      /* إعدادات الضريبة يوم الإصدار — لتُطبع النسخة المعادة كما صدرت (schema-v56) */
      ...(() => { const v = unitVat(t, active); return { vat_enabled: !!v.enabled, vat_rate: Number(v.rate) || 15, vat_inclusive: v.inclusive !== false }; })(),
    }).select("*").single();
    if (insErr) return notify("err", `تعذّر حفظ الفاتورة ${invoiceNo} — لم تُصدر (${insErr.message})`);

    /* (v95) تُطبع من الصف المحفوظ: لقطة البائع والمشتري تحسبها القاعدة لحظة الإصدار */
    const row: any = saved || {};
    openDoc(invoiceHTML(t as any, active as any, {
      ...row, invoice_no: invoiceNo, amount, due_date: dueDate, period_label: period,
      created_at: row.created_at || null, vat_snapshot: typeof row.vat_enabled === "boolean" ? row.vat_enabled : null,
      issue_date: null,
    }, issuer || {}));
    /* الضريبة مفعّلة والفاتورة خرجت غير ضريبية: نقول ما الناقص بدل أن يكتشفه المستأجر */
    const gaps = taxInvoiceGaps(sellerOf(row, issuer as any, active as any), unitVatApplies(t, active));
    /* (v96) قياسية: ينقصها رقم/عنوان المستأجر أو وسيلة الدفع؟ (العنوان يُكمَل بعنوان الوحدة) */
    if (!gaps.length && row.invoice_kind === "standard" && !row.payment_means) gaps.push("وسيلة الدفع (الإعدادات ← بيانات الفوترة)");
    /* (25 نوفمبر 2026) للمسجَّل تصدر «مطالبة» لا فاتورة ضريبية — نقول ذلك مرة عند الإصدار */
    if (isValidVatNo(sellerOf(row, issuer as any, active as any).vat) && unitVatApplies(t, active))
      notify("ok", `صدرت المطالبة ${invoiceNo}. الفاتورة الضريبية تُصدر من نظام فوترتك المربوط بمنصة «فاتورة» — وثيق غير مربوط بها.`);
    else if (gaps.length) notify("err", `صدرت ${invoiceNo} — ينقص: ${gaps.join("، ")}.`);
  }

  /** تذكير ودّي — يوضّح تفاصيل المطالبة وتاريخ استحقاقها */
  function remindLink(t: Tenant, toPhone?: string | null) {
    if (!active) return "#";
    const st = contractState(t, { graceDays: Number(active?.grace_days) || 0, ...windowsOf(active) });
    /* الموقِّع: المكتب لا «مدير العقار» (مراجعة 29 سبتمبر 2026) — ذاك الحقل
       تكتب فيه مكاتب اسم المالك، فتصل مطالبة المكتب موقّعة باسم المالك.
       البوت أُصلح بهذا سابقًا (lib/reports.ts: signer) وبقيت هذه الرسالة. */
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    const ul = unitWordFor(t.unit_type, active.property_type);
    const unit = unitInMsg(ul, t.unit);
    const v = { enabled: !!active.vat_enabled, rate: Number(active.vat_rate) || 15, inclusive: active.vat_inclusive !== false };
    const vUnit = active && unitVatApplies(t, active) ? v : { ...v, enabled: false };
    /* (تدقيق R4) الدفعة القادمة بقيمتها الفعلية: القسط الأخير المختلف بقيمته، والمسدَّد منها مقدّمًا يُذكر */
    const one = splitVat(st.unpaid === 0 ? installmentAt(t as any, Number(t.paid_periods) || 0) : Number(t.rent_amount) || 0, vUnit);
    const oneLeft = splitVat(nextInstallmentDue(t as any), vUnit);
    /* المطلوب كما في كشف المستأجر: متأخر المدة شاملًا الضريبة المضافة + الدين
       المرحَّل. كانت الرسالة تذكر «دفعة الإيجار 11,500» ثم «المتبقّي 20,000»
       لدفعتين متأخرتين، والمطلوب 23,000 — ولا تذكر المتأخرات السابقة أبدًا. */
    const rentOwed = vUnit.enabled ? splitVat(st.amountDue, vUnit).total : st.amountDue;
    const carried = Math.max(0, Number((t as any).carried_debt) || 0);

    /* (24 نوفمبر 2026) النص في lib/tenant-messages بالعربي والإنجليزي — يُختار بلغة المستأجر (v105) */
    const ri: ReminderInput = {
      tenantName: t.name, unitText: unit, unitTextEn: unitInMsg(unitWordEn(t.unit_type, active.property_type), t.unit),
      propertyName: active.name, hijri: t.calendar === "hijri",
      unpaid: st.unpaid, nextDueDate: st.nextDueDate, daysToNextDue: st.daysToNextDue, upcomingDate: st.upcomingDate,
      instalment: one.total, instalmentVat: one.vat, instalmentLeft: st.unpaid === 0 ? oneLeft.total : undefined, partial: st.hasPartial ? st.partial : 0,
      owed: rentOwed, owedVat: vUnit.enabled, carried,
      endDate: st.endDate, daysToEnd: st.daysToEnd, expiringSoon: st.expiringSoon, signer: who,
    };
    return waLink(toPhone || t.phone, pickMsg(t.msg_lang, () => reminderText(ri), () => reminderTextEn(ri)));
  }

  /** هل يظهر «إشعار انتهاء العقد»؟ عقد منتهٍ أو داخل نافذة «ينتهي قريبًا» للمكتب */
  /** واتساب: تنبيه تنقيط المكيفات (طلب مكتب الأولى) — من صف الوحدة، بتوقيع المكتب */
  function acDripLink(t: Tenant) {
    if (!active) return "#";
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    const ai = { tenantName: t.name || "", unitText: unitInMsg(unitWordFor(t.unit_type, active.property_type), t.unit),
      unitTextEn: unitInMsg(unitWordEn(t.unit_type, active.property_type), t.unit), propertyName: active.name, days: 7, signer: who };
    return waLink(t.phone || "", pickMsg(t.msg_lang, () => acDripNoticeText(ai), () => acDripNoticeTextEn(ai)));
  }

  function endNoticeDue(t: Tenant, st: ReturnType<typeof contractState>) {
    return !isVacant(t) && !t.litigation && !!st.endDate && st.daysToEnd !== null
      && (st.daysToEnd < 0 || st.expiringSoon) && may("send_reminders");
  }

  /** واتساب: إشعار بانتهاء العقد (أو قربه) مع حالة المستحقات صريحة — lib/tenant-messages */
  function endNoticeLink(t: Tenant, lang: MsgLang | string | null | undefined = t.msg_lang) {
    if (!active) return "#";
    const st = contractState(t, { graceDays: Number(active?.grace_days) || 0, ...windowsOf(active) });
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    const v = { enabled: !!active.vat_enabled, rate: Number(active.vat_rate) || 15, inclusive: active.vat_inclusive !== false };
    const vUnit = unitVatApplies(t, active) ? v : { ...v, enabled: false };
    /* (تدقيق R4) القسط القادم بقيمته الفعلية (الأخير المختلف، ناقص المسدَّد مقدّمًا) */
    const one = splitVat(st.unpaid === 0 ? nextInstallmentDue(t as any) : installmentAt(t as any, (Number(t.paid_periods) || 0) + (Number(st.unpaid) || 0)), vUnit);
    const ni = {
      mode: "end",
      tenantName: t.name || "",
      unitText: unitInMsg(unitWordFor(t.unit_type, active.property_type), t.unit),
      unitTextEn: unitInMsg(unitWordEn(t.unit_type, active.property_type), t.unit),
      propertyName: active.name,
      endDate: st.endDate, daysToEnd: st.daysToEnd,
      hijri: t.calendar === "hijri",
      overdue: vUnit.enabled ? splitVat(st.amountDue, vUnit).total : st.amountDue,
      overdueVat: vUnit.enabled, unpaid: st.unpaid,
      carried: Math.max(0, Number((t as any).carried_debt) || 0),
      upcomingDate: st.unpaid === 0 ? st.nextDueDate : st.upcomingDate,
      upcomingAmount: one.total,
      signer: who,
      /* (14 نوفمبر 2026) بنود المكتب من الإعدادات: رسوم التجديد، الأجرة اليومية، شرط المتأخرات */
      terms: noticeTermsOf(issuer),
      annualRent: (Number(t.rent_amount) || 0) * defaultTermPeriods((t.payment_frequency || "monthly") as Frequency),
    };
    return waLink(t.phone, pickMsg(lang, () => endNoticeText(ni as any), () => endNoticeTextEn(ni as any)));
  }

  /** (v98) «إبلاغ المالك»: عقد منتهٍ أو متأخرات، والمستأجر لا يتجاوب — للمكتب صلاحية التذكير */
  function ownerAlertDue(t: Tenant, st: ReturnType<typeof contractState>) {
    return !!active && !isVacant(t) && !t.covered_by && may("send_reminders")
      && ((!!st.endDate && st.daysToEnd !== null && st.daysToEnd < 0) || st.unpaid > 0 || (Number((t as any).carried_debt) || 0) > 0);
  }
  /** واتساب للمالك: ينتهي/انتهى العقد، المتأخرات، وطلب التوجيه — lib/tenant-messages */
  function ownerAlert(t: Tenant) {
    if (!active) return;
    if (!String(active.owner_phone || "").trim()) {
      notify("err", "أضف جوال المالك أولًا: «✎ تعديل» بجانب اسم العقار ← «جوال المالك»");
      if (canEditProps) setModal({ kind: "editProp" });
      return;
    }
    const st = contractState(t, { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) });
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    const v = { enabled: !!active.vat_enabled, rate: Number(active.vat_rate) || 15, inclusive: active.vat_inclusive !== false };
    const vUnit = unitVatApplies(t, active) ? v : { ...v, enabled: false };
    openExternal(waLink(active.owner_phone, ownerAlertText({
      ownerName: active.owner_name, tenantName: t.name || "",
      unitText: unitInMsg(unitWordFor(t.unit_type, active.property_type), t.unit),
      propertyName: active.name, endDate: st.endDate, daysToEnd: st.daysToEnd, hijri: t.calendar === "hijri",
      overdue: vUnit.enabled ? splitVat(st.amountDue, vUnit).total : st.amountDue, unpaid: st.unpaid,
      carried: Math.max(0, Number((t as any).carried_debt) || 0), signer: who,
    })));
  }

  /** ⚡ إشعار تسجيل عداد الكهرباء باسم المستأجر (v74) — للوحدة المؤجّرة ولها رقم حساب وجوال */
  function meterNoticeDue(t: Tenant) {
    return !isVacant(t) && !t.litigation && !!String(t.elec_account || "").trim() && !!t.phone && may("send_reminders");
  }
  async function sendMeterNotice(t: Tenant) {
    if (!active) return;
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    /* يُفتح واتساب أولًا وبنقرة المستخدم نفسها — بعد انتظار الشبكة يحجبه المتصفح */
    const mi = {
      tenantName: t.name || "",
      unitText: unitInMsg(unitWordFor(t.unit_type, active.property_type), t.unit),
      unitTextEn: unitInMsg(unitWordEn(t.unit_type, active.property_type), t.unit),
      propertyName: active.name,
      account: String(t.elec_account || "").trim(),
      days: 7, signer: who,
    };
    openExternal(waLink(t.phone, pickMsg(t.msg_lang, () => meterNoticeText(mi), () => meterNoticeTextEn(mi))));
    /* ثم يُحفظ تاريخ الإرسال على الوحدة — هو الإثبات في اللوحة إن احتجّ المستأجر لاحقًا */
    const { data, error } = await supabase.rpc("watheq_log_meter_notice", { p_tenant: t.id });
    if (error) {
      const m = String(error.message || "");
      return notify("err", /watheq_log_meter_notice|function|schema cache/i.test(m)
        ? systemGap("PropertyView:1854")
        : `فُتحت الرسالة، ولم يُحفظ تاريخ الإرسال: ${friendlyError(m)}`);
    }
    const at = String(data || new Date().toISOString());
    setItems((list) => list.map((p) => p.id === active.id ? {
      ...p, tenants: p.tenants.map((x) => (x.id === t.id ? { ...x, elec_notice_at: at,
        elec_notice_count: meterNoticeValid(x) ? (Number(x.elec_notice_count) || 0) + 1 : 1,
        elec_notice_name: String(x.name || "").trim(), elec_notice_account: String(x.elec_account || "").trim() } : x)),
    } : p));
    notify("ok", `حُفظ تاريخ إشعار العداد لـ${t.name || "المستأجر"} — أرسل الرسالة من واتساب.`);
  }

  /** إشعار مكتوب — يوضّح المطالبة والمسار النظامي عبر «إيجار» و«ناجز» */
  function makeNotice(t: Tenant) {
    if (!active) return;
    const st = contractState(t, { graceDays: Number(active?.grace_days) || 0, ...windowsOf(active) });
    const who = (issuer as any)?.billing_name || orgName || active.manager || "إدارة الأملاك";
    const ul = unitWordFor(t.unit_type, active.property_type);
    const v = { enabled: !!active.vat_enabled, rate: Number(active.vat_rate) || 15, inclusive: active.vat_inclusive !== false };
    const one = splitVat(Number(t.rent_amount) || 0, active && unitVatApplies(t, active) ? v : { ...v, enabled: false });
    const totalDue = splitVat(st.amountDue, active && unitVatApplies(t, active) ? v : { ...v, enabled: false });
    /* (مراجعة 29 سبتمبر 2026) المبلغ في الإشعار = totalDue.total لا amountDue.
       في «مضافة فوق الإيجار» كان يطالب بـ20,000 ثم يقول «ويشمل المبلغ المذكور
       ضريبة 3,000» — جملة غير صحيحة في مطالبة رسمية، ومبلغ أقل من الحق. */
    const carriedN = Math.max(0, Number((t as any).carried_debt) || 0);

    // نطاق الفترة المتأخرة: من أول دفعة غير مسدَّدة إلى أحدث دفعة استحقّت
    const sch = buildSchedule(t);
    const lateRows = sch.filter((r) => r.status === "late" || r.status === "partial");
    const fromDate = lateRows[0]?.date || st.nextDueDate || "—";
    const toDate = lateRows[lateRows.length - 1]?.date || fromDate;

    const body = [
      "إشعار بسداد أجرة متأخرة",
      `التاريخ: ${arDate(today())}`,
      "",
      `من: ${who}`,
      `إلى: المكرَّم ${t.name}${t.national_id ? `، هوية/سجل رقم (${t.national_id})` : ""}، شاغل ${unitTitle(ul, t.unit)} بعقار ${active.name}${active.address ? ` — ${active.address}` : ""}${active.city ? `، ${active.city}` : ""}.`,
      "",
      "الموضوع: مطالبة بسداد الأجرة المتأخرة.",
      "",
      "السلام عليكم ورحمة الله وبركاته،",
      "",
      `بالإشارة إلى عقد الإيجار المبرم بيننا${t.contract_no ? ` رقم (${t.contract_no})` : ""} (بداية العقد: ${arDate(t.contract_start)}${t.contract_start ? ` — ${hijriText(t.contract_start)}` : ""}، نهايته: ${arDate(st.endDate)}، دورة السداد: ${freqLabel(t.payment_frequency)}${one.total ? `، ودفعة الإيجار ${sar(one.total)} ريال` : ""})؛`,
      "",
      `نفيدكم بأنه قد ترصَّد بذمّتكم مبلغ (${sar(totalDue.total)}) ريال، قيمة (${countAr(st.unpaid, "دفعة واحدة", "دفعتين", "دفعات", "دفعة")}) مستحقة عن الفترة من (${arDate(fromDate)}) إلى (${arDate(toDate)})${st.hasPartial ? `، بعد خصم مبلغ (${sar(st.partial)}) ريال مسدَّد جزئيًّا` : ""}، ولم يُسدَّد حتى تاريخ هذا الإشعار.`,
      ...(totalDue.vat > 0 ? ["", `ويشمل المبلغ المذكور ضريبة قيمة مضافة قدرها (${sar(totalDue.vat)}) ريال بنسبة (${v.rate}%).`] : []),
      ...(carriedN > 0 ? ["", `يُضاف إلى ذلك دينٌ مرحَّل من مدة سابقة قدره (${sar(carriedN)}) ريال، ليكون إجمالي المطلوب (${sar(Math.round((totalDue.total + carriedN) * 100) / 100)}) ريال.`] : []),
      "",
      "لذا نأمل المبادرة بسداد المبلغ خلال (5) أيام من تاريخ استلامكم هذا الإشعار، بالوسيلة المتفق عليها في العقد، وتزويدنا بما يفيد السداد.",
      "",
      "وفي حال عدم السداد خلال المدة المذكورة، فسيتّخذ المؤجّر ما يحفظ حقوقه من إجراءات نظامية، ومنها إرسال إنذار رسمي عبر منصة «إيجار»، ثم تقديم طلب تنفيذ عبر بوابة «ناجز» استنادًا إلى عقد الإيجار الموثّق بوصفه سندًا تنفيذيًّا.",
      "",
      "ونؤكّد رغبتنا في استمرار العلاقة التعاقدية وحلّ الأمر ودّيًا.",
      "",
      "وتقبّلوا تحياتنا،",
      who,
      "",
      "الاسم: ____________________     الصفة: ____________________",
      `التوقيع: ____________________     التاريخ: ${arDate(today())}`,
    ].join("\n");
    setDoc({ title: `إشعار سداد — ${t.name}`, body });
  }

  /* كل الخطافات قبل أي خروج مبكر — وإلا اختلف عددها بين الرسمات وانهار React */
  /* يمرّ على وحدات كل العقارات: بلا تذكير يُعاد الحساب مع كل ضغطة في
     البحث — عند 500 وحدة يظهر ذلك بطئًا محسوسًا في الكتابة. */
  const portfolio = useMemo(() => items.reduce((acc, prop) => {
    (Array.isArray(prop.tenants) ? prop.tenants : []).forEach((t) => {
      const st = contractState(t, { graceDays: Number(prop.grace_days) || 0, ...windowsOf(prop) });
      acc.units++;
      /* المُخلاة: لا تدخل في الدخل الشهري (لا ساكن يدفع) ولا في عدّاد المتأخرين؛
         ودينها القديم يُجمع على حدة. كانت تُعدّ كأنها مؤجّرة فيرتفع الدخل زورًا. */
      if (st.vacant) { acc.vacant++; acc.legacy += withVat(st.legacyArrears, t, prop); return; }
      /* التنفيذ القضائي خارج «المتأخر» (قاعدة arrearsOf) ويُعرض مستقلًّا —
         كان الشريط يجمعه فيخالف بطاقة العقار أسفله على الصفحة نفسها */
      if (t.litigation) { if (st.amountDue > 0) { acc.litigation++; acc.litigationOwed += dueWithVat(st, t, prop); } }
      else if (st.status === "late") { acc.late++; acc.overdue += dueWithVat(st, t, prop); }
      if (st.incomplete) acc.incomplete++;
      if (st.status === "soon") { if (st.soonTier === "near") acc.soon++; else acc.due++; }
      /* القاعدة نفسها لشريحة «تجديد» في صفحة العقار (unitStatus = expiring: يقترب أو انتهى
         ولا متأخر ولا تنفيذ) — كان الشريط يعدّ expiringSoon وحده فيختلف الرقمان (30 سبتمبر 2026) */
      if (renewalDue(t, st) && !t.litigation) acc.expiring++;
      acc.monthly += (Number(t.rent_amount) || 0) * PERIODS_PER_MONTH[(t.payment_frequency || "monthly") as Frequency];
    });
    return acc;
  }, { units: 0, late: 0, soon: 0, due: 0, overdue: 0, expiring: 0, monthly: 0, vacant: 0, legacy: 0, incomplete: 0, litigation: 0, litigationOwed: 0 }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [items, officeSoon, officeImminent, officeExpiring]);

  if (!hydrated) {
    return <div className="text-center text-muted py-16 text-sm">جارٍ تحميل لوحتك…</div>;
  }



  /* (v89) موظف مقيَّد بعقارات محددة ولم يُختر له شيء — لا شاشة «أضف أول عقار» */
  if (!items.length && !may("all_properties")) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-line rounded-2xl shadow-sm p-8 mt-8 text-center">
        <div className="text-4xl mb-3">🔒</div>
        <h2 className="font-display text-xl font-bold text-deep mb-2">لا عقارات محددة لك بعد</h2>
        <p className="text-muted text-sm leading-relaxed">صاحب المكتب يحدد العقارات التي تعمل عليها من «الإعدادات» ← «👥 الفريق». راجعه ليضيفك إليها، ثم حدّث الصفحة.</p>
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-line rounded-2xl shadow-sm p-8 mt-8 text-center">
        <div className="text-4xl mb-3">🏢</div>
        <h2 className="font-display text-xl font-bold text-deep mb-2">أضف أول عقار لك</h2>
        <p className="text-muted mb-5">عمارة، معرض تجاري، مكتب، مستودع، فيلا، أو أرض — كلها مدعومة.</p>

        {/* ثلاث خطوات: المستخدم الجديد يعرف أين هو وما التالي بدل لوحة فارغة */}
        <div className="grid sm:grid-cols-3 gap-2 text-right mb-5">
          {[["1", "أضف عقارك", "الاسم والمدينة — دقيقة"],
            ["2", "أدخل وحداته", "يدويًّا أو رفع Excel دفعة واحدة"],
            ["3", "سجّل أول دفعة", "وتبدأ اللوحة تعمل لك"]].map(([n, t, d]) => (
            <div key={n} className="border border-line rounded-xl p-3 bg-paper">
              <div className="text-xs font-bold text-goldInk mb-0.5">{n}</div>
              <div className="text-sm font-semibold text-deep">{t}</div>
              <div className="text-[11px] text-muted mt-0.5">{d}</div>
            </div>
          ))}
        </div>

        {/**
          * v78 (7 أكتوبر 2026): الزر الأساسي «إضافة عقار» لا «التجربة».
          *
          * كان الزر الذهبي العريض «جرّب ببيانات تجريبية» و«إضافة عقار» رماديًّا
          * صغيرًا تحته — فاثنان من أربعة توقّفوا بعد الترحيب شغّلوا المكتب
          * التجريبي وخرجوا بلا عقار حقيقي. التجربة باقية، لكنها خيار ثانوي.
          */}
        <button className="btn btn-gold w-full justify-center text-base py-3 mb-3" onClick={openNewProperty}>+ أضف عقارك الأول</button>
        <div className="flex gap-2 justify-center flex-wrap mb-1">
          <Link href="/dashboard/property/import" className="btn btn-ghost text-sm">رفع من ملف Excel</Link>
          <button className="btn btn-ghost text-sm" disabled={seeding} onClick={seedDemo}>
            {seeding ? "جارٍ التجهيز…" : "🎯 جرّب ببيانات تجريبية أولًا"}
          </button>
        </div>
        <p className="text-[11.5px] text-muted mb-1 leading-relaxed">
          التجريبية: 5 عقارات و80 وحدة بحالات حقيقية تتجوّل فيها، وتنحذف بضغطة أو تلقائيًّا حين تضيف عقارك.
        </p>

        {/* أقوى عرض عندنا — وكان غائبًا عن أهم شاشة في المنتج.
            (14 ديسمبر 2026) صار طلبًا داخل التطبيق بموعد 24 ساعة، وواتساب بقي بديلًا */}
        <div className="bg-paper border border-line rounded-xl p-3 mt-5 text-sm text-right">
          <b className="text-deep">ما عندك وقت للإدخال؟</b> أرسل ملفاتك كما هي (إكسل، صور العقود، صورة الدفتر) ونُدخلها في حسابك خلال 24 ساعة.
          <div className="flex flex-wrap gap-2 mt-2">
            <button type="button" className="btn btn-gold text-xs min-h-[44px]" onClick={() => (demo ? demoJoin() : setSetupOpen(true))}>📥 نرفع بياناتك عنك</button>
            <a href={waLink(WATHEQ_WA, "السلام عليكم، أبغى أجهّز حسابي في وثيق وعندي بيانات عقاراتي.")} target="_blank" rel="noreferrer"
               className="btn btn-wa text-xs min-h-[44px]" onClick={(e) => { e.preventDefault(); openExternal(waLink(WATHEQ_WA, "السلام عليكم، أبغى أجهّز حسابي في وثيق وعندي بيانات عقاراتي.")); }}>💬 أو على واتساب</a>
          </div>
        </div>
        {setupOpen && <SetupRequestModal db={db} demo={demo} defaultPhone={issuer?.billing_phone || null} onClose={() => setSetupOpen(false)} />}
        <PropertyModal selfMode={selfMode} open={modal?.kind === "newProp"} orgName={orgName} officeVat={issuer?.vat_number || null} onClose={() => setModal(null)} onSubmit={(d) => saveProperty(d)} />
      </div>
    );
  }


  /* حارس: لو اختفى العقار النشط (حُذف من جهاز آخر، أو تغيّرت البيانات
     بعد تحديث الخادم) فلا نُسقط الصفحة بـ active! — نعود لأول عقار. */
  if (!active) {
    const first = items[0]?.id || null;
    if (first && first !== activeId) { setTimeout(() => setActiveId(first), 0); }
    return (
      <div className="max-w-lg mx-auto bg-white border border-line rounded-2xl p-8 mt-8 text-center">
        <p className="text-muted mb-4">لم يعد هذا العقار متاحًا — ربما حُذف أو تغيّرت صلاحياتك.</p>
        <button className="btn btn-gold" onClick={() => router.refresh()}>تحديث الصفحة</button>
      </div>
    );
  }
  const p = active;
  const ul = unitLabel(p.property_type);

  // كل الصفوف مع حالتها (تُستخدم للإحصاءات)
  const grace = { graceDays: Number(p.grace_days) || 0 };
  const vat = { enabled: !!p.vat_enabled, rate: Number(p.vat_rate) || 15, inclusive: p.vat_inclusive !== false };
  const tenants = Array.isArray(p.tenants) ? p.tenants : [];
  const notes = Array.isArray(p.property_notes) ? p.property_notes : [];
  const allRows: Row[] = allRowsForFilter;

  /* العدّادات كانت تُحسب من كل الصفوف فتبقى «الكل 2 · مستحق 2» بينما
     البحث لا يُرجع شيئًا — فتبدو الشرائح كاذبة. تُحسب الآن مما يطابق
     البحث، ويبقى الفلتر نفسه خارج الحساب حتى لا تختفي بقية الشرائح. */
  /* الحقول والتوحيد نفسها التي تصفّي الصفوف — كانت الشرائح تعدّ بحقول أقل وبلا توحيد (30 سبتمبر 2026) */
  const searched = searchRows(allRows, q);
  const counts = searched.reduce((acc, r) => { if (r.key !== "expiring") acc[r.key] = (acc[r.key] || 0) + 1; return acc; },
    {} as Record<RowKey, number>);
  counts.expiring = searched.filter((r) => renewalDue(r.t, r.st) && !r.t.litigation).length;
  const lateRows = allRows.filter((r) => r.key === "late" || r.key === "partial");
  /* مصدر واحد لكل أرقام المتأخر على هذه الصفحة وفي المستندات */
  const arrears = arrearsOf(allRows.map((r) => ({ ...r, p })) as any[]);
  const lateCount = arrears.currentCount;
  // الدخل الشهري المتوقع من الوحدات المؤجّرة فقط — الشاغرة كانت تُحسب فيه كأن فيها ساكنًا
  const overdue = arrears.current;
  /**
   * متأخرات الوحدات الشاغرة.
   *
   * تُصنَّف «شاغرة» فلا تدخل عدّاد المتأخر — ومالٌ حقيقي على مستأجر سابق
   * كان يختفي من كل مؤشر: شريط المحفظة، وفلتر «متأخر»، وعمود «ريال متأخر».
   * لا نخلطه بالمتأخر الجاري (يُطالَب به بطريقة أخرى) بل نعرضه بجانبه.
   */
  const pastHere = past.filter((x) => x.property_id === activeId
    && (Number(x.debt_amount) || 0) - (Number(x.debt_paid) || 0) > 0.005);
  const vacantArrears = allRows
    .filter((r) => r.key === "vacant")
    .reduce((s, r) => s + (r.st.totalOwed || 0), 0) + pastOwed(activeId || undefined);
  const vacantArrearsCount = allRows.filter((r) => r.key === "vacant" && (r.st.totalOwed || 0) > 0).length + pastHere.length;
  /**
   * الدخل السنوي للعقار = مجموع إيجارات الوحدات المشغولة مُقيَّسًا على سنة
   * (شهري ×12، ربع سنوي ×4...). و«المحصَّل منه» يُقرأ من سجل الدفعات
   * للفترة التي يختارها المكتب — هذه السنة أو آخر 12 شهرًا أو هذا الشهر.
   */
  /* من جدول الدفعات الفعلي لا من «الإيجار × دفعات السنة»: عقد ثلاثة أشهر
     بتسعة آلاف كان يُعرض 36,000 — أربعة أضعاف. الآن يُجمع ما يستحق فعلًا
     خلال الاثني عشر شهرًا القادمة، فينتهي القصير عند نهايته. */
  const pct = allRows.length ? Math.round(((allRows.length - lateRows.length) / allRows.length) * 100) : 100;


  /* (محاكاة 10 ديسمبر) الأقرب انتهاءً مما يمكن التصرّف فيه أولًا (0 فأكثر)، وإلا الأحدث انتهاءً —
     كان يعرض «انتهى منذ 98 يومًا» ويخفي «ينتهي بعد 4 أيام» */
  const renewRows = allRows.filter((r) => renewalDue(r.t, r.st) && !r.t.litigation);
  /* (26 ديسمبر 2026) المنتهي سؤال مستقل: كان يختفي خلف أي عقد يقترب من نهايته، وإيجاره بعد النهاية لا يُحسب */
  const expiringSoon = renewRows.filter((r) => (r.st.daysToEnd ?? 0) >= 0).sort((a, b) => (a.st.daysToEnd || 0) - (b.st.daysToEnd || 0))[0];
  const endedRows = renewRows.filter((r) => contractEnded(r.t, r.st) && !(snooze[`end:${r.t.id}`] > today()))
    .sort((a, b) => (a.st.daysToEnd || 0) - (b.st.daysToEnd || 0));
  const editingBase = modal?.kind === "tenant" && modal.id ? tenants.find((t) => t.id === modal.id) : undefined;
  /* عند التأجير الجديد نمرّر الدين المرحَّل مُهيّأً في النموذج فلا يُنسى */
  const editing = editingBase && (modal as any)?.preset
    ? { ...editingBase, ...(modal as any).preset } as Tenant : editingBase;

  // ملخّص المحفظة كاملة (كل العقارات)

  const occupancyPct = portfolio.units
    ? Math.round(((portfolio.units - portfolio.vacant) / portfolio.units) * 100) : 100;

  const chips: { k: "all" | RowKey; label: string }[] = [
    { k: "all", label: `الكل ${allRows.length}` },
    { k: "late", label: `متأخر ${counts.late || 0}` },
    ...(counts.incomplete ? [{ k: "incomplete" as const, label: `بيانات ناقصة ${counts.incomplete}` }] : []),
    { k: "due", label: `مستحق ${counts.due || 0}` },
    { k: "soon", label: `قريب ${counts.soon || 0}` },
    { k: "expiring", label: `تجديد ${counts.expiring || 0}` },
    { k: "litigation", label: `تنفيذ ${counts.litigation || 0}` },
    { k: "vacant", label: `شاغرة ${counts.vacant || 0}` },
    /* «سداد جزئي» و«منتظم» كانتا شارتين في الجدول بلا فلتر — فمن أراد
       «أرني من سدّد جزئيًّا» لا يجد طريقًا. تظهران حين توجدان فقط. */
    ...(counts.partial ? [{ k: "partial" as const, label: `سداد جزئي ${counts.partial}` }] : []),
    ...(counts.ok ? [{ k: "ok" as const, label: `منتظم ${counts.ok}` }] : []),
  ];

  return (
    <div>
      {toast && (
        /* (التقييم الثاني) على الجوال كان الإشعار ينكسر لأربعة أسطر فوق رأس الصفحة —
            صار شريطًا بعرض الشاشة أسفلها، وأزراره (السند، تراجع) في متناول الإبهام */
        <div role="status" aria-live="polite" className={`fixed z-[70] rounded-xl px-4 py-3 text-sm font-semibold shadow-lg border flex flex-wrap items-center gap-y-1
          max-sm:inset-x-2 max-sm:bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:top-5 sm:left-1/2 sm:-translate-x-1/2 ${
          toast.k === "ok" ? "bg-[#E6F4EC] text-[#137a50] border-[#B7DFC7]" : "bg-[#FBE9E7] text-[#a5322c] border-[#F5C6C2]"}`}>
          <span>{toast.m}</span>
          {toast.extra && (
            <button type="button" onClick={() => { const r = toast.extra!.run; setToast(null); r(); }}
              className="ms-3 underline underline-offset-4 font-bold max-sm:min-h-[44px] px-1">{toast.extra.label}</button>
          )}
          {toast.extra2 && (
            <button type="button" onClick={() => { const r = toast.extra2!.run; setToast(null); r(); }}
              className="ms-3 underline underline-offset-4 font-bold max-sm:min-h-[44px] px-1">{toast.extra2.label}</button>
          )}
          {toast.undo && (
            <button type="button" onClick={() => { const u = toast.undo!; setToast(null); u(); }}
              className="ms-3 underline underline-offset-4 font-bold max-sm:min-h-[44px] px-1">تراجع</button>
          )}
        </div>
      )}

      {hasDemo && !demo && (
        <div className="bg-[#FBF1DF] border-2 border-dashed border-gold rounded-2xl px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <b className="text-deep">🎯 أنت في مكتب تجريبي</b>
            <span className="text-muted"> — عقارات ووحدات ودفعات وهمية بلا أرقام جوال أو هويات حقيقية. لا تدخل الملخّص اليومي ولا تقارير الإدارة.</span>
          </div>
          <button className="btn btn-gold text-xs" onClick={() => clearDemo()}>🗑 احذفها وابدأ ببياناتي</button>
        </div>
      )}

      {/* (14 ديسمبر 2026) خطوات البداية: من أول عقار حتى أول دفعة، ثم تختفي */}
      <FirstSteps props={items as any} supabase={supabase} demo={demo} unitWord={unitLabel(active?.property_type)}
        canTenant={may("edit_tenants")} canPay={may("record_payments")}
        onAddTenant={() => setModal({ kind: "tenant" })}
        onPay={() => {
          const t = (active?.tenants || []).find((x) => String(x.name || "").trim() && !isVacant(x) && !x.covered_by);
          if (t) setPaying(t); else document.getElementById("units-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        onSetupHelp={() => setSetupOpen(true)} notify={notify} />

      <TenantPortalInbox db={supabase} enabled={!demo} reloadKey={inboxKey} notify={notify}
        propertyName={(id) => items.find((x) => x.id === id)?.name || "—"}
        canDecide={may("record_payments")} canEditReq={may("edit_units") || may("record_payments")}
        onApprove={startClaimApprove} />

      {items.length > 1 && (

        <div className="bg-white border border-line rounded-2xl p-4 max-sm:p-3 mb-5 max-sm:mb-3 max-sm:mt-1 flex flex-wrap items-center gap-x-7 gap-y-3">
          <button type="button" onClick={() => setPfOpen((o) => !o)} aria-expanded={pfOpen}
            className="sm:pointer-events-none flex w-full sm:w-auto items-center justify-between gap-3 text-right min-h-[44px] sm:min-h-[28px]">
            <span className="flex items-center gap-3 min-w-0">
              <span aria-hidden className="wq-tile bg-deep"><TileIcon e="🗂" /></span>
              <span className="min-w-0">
                <span className="block font-semibold text-sm text-deep max-sm:text-xs max-sm:font-normal max-sm:text-muted">محفظتك · {plural(items.length, "عقار واحد", "عقاران", "عقارات", "عقارًا")}<span className="sm:hidden"> · {plural(portfolio.units, "وحدة", "وحدتان", "وحدات", "وحدة")}</span></span>
                <span className="sm:hidden block text-[15px] font-semibold text-ink truncate">{portfolio.overdue > 0
                  ? <><b className="text-late tabular-nums">{sar(portfolio.overdue)}</b> ريال متأخر على {plural(portfolio.late, "وحدة واحدة", "وحدتين", "وحدات", "وحدة")}</>
                  : "لا متأخرات"}</span>
              </span>
            </span>
            <span aria-hidden className={`sm:hidden text-muted text-xs transition-transform ${pfOpen ? "rotate-180" : ""}`}>▾</span>
          </button>
          <div className={`${pfOpen ? "flex" : "hidden"} sm:contents flex-wrap items-center gap-x-6 gap-y-3 w-full`}>
          <PortfolioStat v={String(portfolio.units)} l={portfolio.units === 1 ? "وحدة" : portfolio.units === 2 ? "وحدتان" : portfolio.units <= 10 ? "وحدات" : "وحدة"} />
          {/* ستة مؤشرات أربعة منها أصفار، ومؤشران يكرران المعنى نفسه
              («0 متأخرة» و«0 ريال متأخر»). نُبقي الحيّ بارزًا ونطوي الصفري
              في سطر ثانوي — فالعين تجد ما يحتاج إجراءً في نظرة. */}
          {portfolio.overdue > 0 && (
            <PortfolioStat v={sar(portfolio.overdue)}
              l={`ريال متأخر قيد المطالبة · ${plural(portfolio.late, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}`} tone="warn" />
          )}
          {portfolio.litigationOwed > 0 && (
            <PortfolioStat v={sar(portfolio.litigationOwed)}
              l={`تحت التنفيذ · ${plural(portfolio.litigation, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}`} tone="warn" />
          )}
          {(portfolio.due + portfolio.soon) > 0 && (
            <PortfolioStat v={String(portfolio.due + portfolio.soon)} l={`تستحق خلال ${plural(officeSoon, "يوم واحد", "يومين", "أيام", "يومًا")}`} />
          )}
          {portfolio.expiring > 0 && <PortfolioStat v={String(portfolio.expiring)} l={`عقود انتهت أو تنتهي خلال ${plural(officeExpiring, "يوم واحد", "يومين", "أيام", "يومًا")}`} />}
          {portfolio.overdue === 0 && (portfolio.due + portfolio.soon) === 0 && portfolio.expiring === 0 && (
            <div className="text-xs text-[#137a50]">لا متأخرات ولا استحقاقات قريبة ✓</div>
          )}
          <PortfolioStat v={`${occupancyPct}%`} l={`إشغال (${portfolio.vacant === 0 ? "لا شاغر" : plural(portfolio.vacant, "وحدة شاغرة", "وحدتان شاغرتان", "شاغرة", "شاغرة")})`} />
          </div>
            {/* «دخل شهري تقريبي» للمكتب كله أزيل من صفحة العمارة: نطاق آخر يُقرأ مناقضًا — مكانه «نظرة عامة» */}
        </div>
      )}

      {/* (28 نوفمبر — التقييم الرابع) الجوال: سطر واحد — قائمة العقار تحمل الاسم وعدد الوحدات،
          فالعنوان المكرَّر فوقها يُخفى، و«تعديل» و«نظرة عامة» أيقونتان بوسم واضح. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3 mb-5 max-sm:mb-4">
        {/* (26 ديسمبر 2026) الاسم عنوانٌ كبير، وهو نفسه قائمة العقارات: كان مكتوبًا مرتين — عنوانًا وقائمة بجواره */}
        <div className="flex-1 min-w-0 max-sm:basis-full max-sm:px-1">
          {/* (26 ديسمبر 2026) الاسم يفتح نافذة البحث: قائمة المتصفح لا يُبحث فيها، ومع أربعين عقارًا أغلبها «عمارة …» تُمرَّر كلها */}
          <h1 className="min-w-0 font-display font-bold text-ink text-[28px] sm:text-2xl leading-tight">
            <button type="button" onClick={() => setPickOpen(true)} aria-haspopup="dialog" aria-expanded={pickOpen} aria-label={`${p.name} — تغيير العقار`}
              className="max-w-full inline-flex items-center gap-2 text-start rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold">
              <span className="truncate">{p.name}</span>
              <span aria-hidden className="shrink-0 text-muted text-base font-normal">▾</span>
            </button>
          </h1>
          <div className="text-sm text-muted truncate mt-0.5">{typeLabel(p.property_type)}{p.city ? ` · ${p.city}` : ""} · {tenants.length} {ul}</div>
        </div>
        {items.length > PICK_MIN && (
          <button type="button" onClick={() => setPickOpen(true)} aria-haspopup="dialog"
            className="fld flex-1 min-w-[120px] sm:flex-none sm:w-[190px] !text-muted text-sm text-start flex items-center gap-2 max-sm:min-h-[44px]">🔎 <span className="truncate">ابحث عن عقار…</span></button>
        )}
        {pickOpen && <PropertyPicker list={items} value={p.id}
          detail={(x) => plural(x.tenants.length, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}
          onClose={() => setPickOpen(false)}
          onPick={(id) => { setPickOpen(false); if (id !== p.id) { setActiveId(id); setQ(""); setFilter("all"); } }}
          onAdd={canAddProps ? () => { setPickOpen(false); openNewProperty(); } : undefined} />}
        {/* كان max-w-[220px] يقصّ عدد الوحدات من آخر الخيار على 390px — يأخذ الآن ما بقي من السطر (30 سبتمبر 2026) */}
        <div className="wq-cap" role="group" aria-label="أدوات العقار">
{/* شريط العقار صار للتنقّل وحده. كل الأدوات انتقلت إلى شريط الوحدات
            مجمَّعةً في ثلاث قوائم — كان الشريطان يعرضان 15 زرًّا معًا،
            ومستندات المالك موزّعة بينهما بلا منطق. */}
        {/* (28 نوفمبر — التقييم) ظاهر على الجوال أيضًا، ويؤكّد بإشعار «تم التحديث» */}
        <button type="button" className="wq-cap-btn" onClick={refreshNow} disabled={refreshing}
          aria-label={`تحديث البيانات${syncedAt ? ` — آخر تحديث ${syncedAt}` : ""}`} title={`تحديث البيانات من السيرفر (بعد تسجيل دفعة من البوت أو من موظف آخر)${syncedAt ? ` · آخر تحديث ${syncedAt}` : ""}`}>{refreshing ? "…" : "↻"}<span aria-hidden className="sm:hidden text-[11px] leading-tight font-medium text-muted">تحديث</span>{syncedAt && <span className="max-sm:hidden ms-1.5 text-[11px] text-muted font-normal">{syncedAt}</span>}</button>
        {canEditProps && <button type="button" className="wq-cap-btn" onClick={() => setModal({ kind: "editProp" })} title="تعديل بيانات هذا العقار" aria-label="تعديل بيانات العقار">✎<span className="max-sm:hidden"> تعديل</span><span aria-hidden className="sm:hidden text-[11px] leading-tight font-medium text-muted">تعديل</span></button>}
        {/* (v134) مستندات العقار — أيقونة بشارة العدد على الجوال */}
        <button type="button" className="wq-cap-btn relative" onClick={() => setDocsOpen(true)}
          title="مستندات العقار: الصك، المخططات، الرخص، التأمين…" aria-label={`مستندات العقار${docCount ? ` (${docCount})` : ""}`}>📁<span className="max-sm:hidden"> مستندات العقار</span><span aria-hidden className="sm:hidden text-[11px] leading-tight font-medium text-muted">مستندات</span>
          {docCount > 0 && <span aria-hidden className="max-sm:absolute max-sm:top-1 max-sm:start-3 sm:ms-1 min-w-[1.25rem] h-5 px-1 rounded-full bg-deep text-goldSoft text-[11px] font-bold leading-5 text-center tabular-nums">{docCount}</span>}
        </button>
        {/* التجربة العامة بلا جلسة: الروابط إلى صفحات اللوحة تنتهي في /login —
            نفتح دعوة التسجيل بدلها كبقية الأفعال المحجوبة في التجربة (30 سبتمبر 2026) */}
        {items.length > 1 && <Link href="/dashboard/property/overview" className="wq-cap-btn" title="كل العقارات في صفحة واحدة" aria-label="نظرة عامة على كل العقارات"
          onClick={(e) => { if (demo) { e.preventDefault(); window.dispatchEvent(new CustomEvent("watheq:demo-overview")); } }}>🗂️<span className="max-sm:hidden"> نظرة عامة</span><span aria-hidden className="sm:hidden text-[11px] leading-tight font-medium text-muted">نظرة عامة</span></Link>}
        </div>
        {canAddProps && <button className="btn btn-ghost text-sm max-sm:!hidden" onClick={openNewProperty}>+ عقار</button>}
      </div>

      {/* (25 نوفمبر — التقييم الثالث) زرّا «الوحدات ↓» و«ابحث» على الجوال أُزيلا: كانا يعوّضان طول الصفحة،
          والآن «اليوم» ينطوي في سطر واحد على الجوال فتظهر الوحدات أقرب. */}
      {/* (22 نوفمبر 2026) «اليوم» — كل ما يحتاج إجراءً في هذا العقار في مكان واحد أعلى الصفحة:
          المتأخر (مع التذكير)، ما يستحق قريبًا، العقود المنتهية، ومهام السجل المستحقة.
          كانت موزّعة على شريط وشرائح وأسفل الصفحة — والمتأخر يُعرض ثلاث مرات. */}
      {(() => {
        const t0 = today();
        const dueTasks = notes.filter((n) => !n.done_at && n.due_date && n.due_date <= t0);
        const lateTasks = dueTasks.filter((n) => (n.due_date || "") < t0).length;
        const soonN = (counts.due || 0) + (counts.soon || 0);
        const expN = counts.expiring || 0;
        /* متأخر بلا أي دفعة مسجّلة منذ 3 أشهر، وفي وثيق منذ 3 أشهر على الأقل */
        const since90 = (() => { const d = new Date(t0 + "T12:00:00"); d.setDate(d.getDate() - 90); return d.toISOString().slice(0, 10); })();
        const stale = paidRecently ? allRows.filter(({ t, st }) => st.amountDue > 0 && st.unpaid >= 1 && !isVacant(t) && !t.covered_by && !t.litigation
          && String((t as any).created_at || "").slice(0, 10) !== "" && String((t as any).created_at).slice(0, 10) <= since90
          && !paidRecently.has(String(t.id)) && !(snooze[t.id] && snooze[t.id] > t0)) : [];
        const any = overdue > 0 || lateCount > 0 || arrears.litigation > 0 || arrears.carried > 0 || vacantArrears > 0 || soonN > 0 || expN > 0 || !!expiringSoon || endedRows.length > 0 || dueTasks.length > 0 || stale.length > 0;
        if (!tenants.length && !dueTasks.length) return null;
        const goList = (f: any) => { setFilter(f); setTimeout(() => document.getElementById("units-list")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); };
        const Row = ({ tone, icon, children, actions }: { tone: "red" | "amber" | "plain" | "slate"; icon: string; children: React.ReactNode; actions?: React.ReactNode }) => (
          <div className="wq-row flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-[15px] sm:text-sm text-ink">
            <span className={`wq-tile ${tone === "red" ? "bg-[#C9372C]" : tone === "amber" ? "bg-[#B8791F]" : "bg-[#7C8784]"}`} aria-hidden><TileIcon e={icon === "🔴" ? "🚨" : icon} /></span>
            <span className="flex-1 min-w-[8rem] sm:min-w-[11rem] leading-relaxed">{children}</span>
            {actions && <span className="flex flex-wrap gap-2 ms-auto">{actions}</span>}
          </div>
        );
        const act = "btn wq-tint text-xs min-h-[36px]";
        /* (محاكاة 10 ديسمبر 🔴) ضريبة مفعّلة بلا رقم ضريبي صحيح للمؤجّر: التقارير تطرحها والتذكير يذكرها */
        const vatNoSeller = !!(p as any).vat_blocked
          && (p.tenants || []).some((t) => unitVatApplies(t as any, { ...(p as any), vat_enabled: true }));
        return (
          <>
          {vatNoSeller && (
            <div className="mb-3 rounded-xl px-3 py-2.5 border text-sm bg-[#FBE9E7] border-[#F5C6C2] text-[#8f2b26] flex flex-wrap items-center gap-2">
              <span className="flex-1 min-w-[12rem] leading-relaxed">⚠️ الضريبة مفعّلة في إعداد هذا العقار ولا رقم ضريبي صحيح {(p as any).rent_seller === "owner" ? "للمالك" : "للمكتب"} — فلا تُحتسب في الكشوف والتقارير والتذكير (من لم يسجّل لا يحصّلها). إن كنت مسجّلًا أضف الرقم، وإلا أطفئ الضريبة.</span>
              {canEditProps && <span className="flex flex-wrap gap-2 ms-auto">
                {(p as any).rent_seller === "owner"
                  ? <button type="button" className="btn btn-ghost text-xs bg-white min-h-[36px]" onClick={() => setModal({ kind: "editProp" })}>أضف رقم المالك الضريبي</button>
                  : <Link href="/settings#billing" className="btn btn-ghost text-xs bg-white min-h-[36px]">{selfMode ? "أضف رقمك الضريبي" : "أضف رقم المكتب الضريبي"}</Link>}
                <button type="button" className="btn btn-ghost text-xs bg-white min-h-[36px]" onClick={() => setPropertyVat(p.id, false)}>أطفئ الضريبة</button>
              </span>}
            </div>
          )}
          <section className="bg-white border border-line rounded-2xl px-4 pt-3.5 pb-1.5 mb-4 max-sm:mb-3" aria-labelledby="today-h">
            {/* (25 نوفمبر — التقييم الثالث) على الجوال: سطر ملخّص ينفتح بلمسة — كان «اليوم» وحده
                يدفع أول مستأجر ~300px. على الكمبيوتر مفتوح دائمًا كما كان. */}
            <h2 id="today-h" className="font-display font-bold text-deep text-base">
              <button type="button" className="sm:pointer-events-none w-full flex items-center justify-between gap-2 text-start min-h-[44px] sm:min-h-0"
                aria-expanded={todayOpen} aria-controls="today-body" onClick={() => setTodayOpen((v) => !v)}>
                <span className="min-w-0">اليوم<span className="max-sm:hidden"> في {p.name}</span>
                  {!todayOpen && !any && <span className="sm:hidden block text-xs font-normal text-[#137a50]">لا شيء عاجل ✓</span>}
                  {!todayOpen && any && <span className="sm:hidden block text-xs font-normal text-[#8f2b26] truncate">
                    {[overdue > 0 ? `متأخر ${sar(overdue)} ريال` : "", expN ? `${plural(expN, "عقد", "عقدان", "عقود", "عقدًا")} للتجديد` : "", soonN ? `${soonN} تستحق قريبًا` : "", dueTasks.length ? `${plural(dueTasks.length, "مهمة", "مهمتان", "مهام", "مهمة")}` : ""].filter(Boolean).join(" · ")}
                  </span>}
                </span>
                <span className="sm:hidden text-muted text-xs shrink-0" aria-hidden>{todayOpen ? "▴" : "▾"}</span>
              </button>
            </h2>
            <div id="today-body" className={todayOpen ? "max-sm:mt-2" : "max-sm:hidden"}>
            {!any ? (
              <p className="text-sm text-[#137a50] font-semibold pb-3">لا متأخرات ولا استحقاقات قريبة ولا مهام اليوم ✓</p>
            ) : (
              <div className="wq-rows">
                {(lateCount > 0 || overdue > 0) && (
                  <Row tone="red" icon="🔴" actions={<>
                    <button type="button" className={`${act} max-sm:!hidden`} onClick={() => goList("late")}>عرضهم</button>
                    {lateCount > 0 && may("send_reminders") && <button type="button" className="btn btn-wa text-xs min-h-[36px]" onClick={() => setRemindAll(true)}>💬 ذكّرهم</button>}
                  </>}>
                    متأخر قيد المطالبة <b className="tabular-nums">{sar(overdue)}</b> ريال على {plural(lateCount, "وحدة واحدة", "وحدتين", "وحدات", "وحدة")}
                  </Row>
                )}
                {endedRows.length > 0 && (
                  <Row tone="red" icon="📅" actions={<button type="button" className="btn btn-gold text-xs min-h-[36px]" onClick={() => setEndedOpen(true)}>جاوب{endedRows.length > 1 ? ` (${endedRows.length})` : ""}</button>}>
                    {endedRows.length === 1
                      ? <>انتهى عقد {endedRows[0].t.name} ({unitTitle(ul, endedRows[0].t.unit, "plain")}) منذ <b>{plural(-(endedRows[0].st.daysToEnd ?? 0), "يوم واحد", "يومين", "أيام", "يومًا")}</b>، وش صار؟</>
                      : <>انتهت <b>{plural(endedRows.length, "عقد واحد", "عقدان", "عقود", "عقدًا")}</b> والمستأجرون ساكنون، وش صار فيها؟</>}
                    <span className="block text-xs text-muted">الإيجار بعد نهاية العقد لا يُحسب حتى تجاوب.</span>
                  </Row>
                )}
                {expiringSoon && (
                  <Row tone={(expiringSoon.st.daysToEnd || 0) <= 30 ? "red" : "amber"} icon="📅" actions={<>
                    {may("renew_contracts") && <button type="button" className={act} onClick={() => askRenew(expiringSoon.t)}>تجديد الآن</button>}
                    {expN > 1 && <button type="button" className={`${act} max-sm:!hidden`} onClick={() => goList("expiring")}>كل العقود ({expN})</button>}
                  </>}>
                    عقد {expiringSoon.t.name} ({unitTitle(ul, expiringSoon.t.unit, "plain")}) {<>ينتهي خلال <b>{plural(expiringSoon.st.daysToEnd ?? 0, "يوم واحد", "يومين", "أيام", "يومًا")}</b> (<span className="whitespace-nowrap">{arDate(expiringSoon.st.endDate)}</span>). جهّز التجديد أو الإخلاء.</>}
                  </Row>
                )}
                {stale.length > 0 && (
                  <Row tone="amber" icon="🔎" actions={<button type="button" className={act} onClick={() => setReviewOpen(true)}>راجعها</button>}>
                    {plural(stale.length, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")} عليها متأخر ولم تُسجَّل لها أي دفعة منذ 3 أشهر — فعلًا لم يدفع، أم استلمت ولم تسجّل؟
                  </Row>
                )}
                {reviewOpen && (
                  <Shell onClose={() => setReviewOpen(false)}>
                    <h3 className="font-display font-bold text-deep text-lg mb-1">🔎 متأخر بلا دفعات منذ 3 أشهر</h3>
                    <p className="text-sm text-muted mb-3 leading-relaxed">هذه الوحدات لم تُسجَّل لها أي دفعة منذ 90 يومًا. إن كان المستأجر يدفع ولم تُسجَّل، فالمتأخر والتقارير وكشف المالك كلها غلط.</p>
                    {stale.length === 0 ? <p className="text-sm text-[#137a50] font-semibold">راجعتها كلها ✓</p> : (
                      <ul className="space-y-2.5">
                        {stale.map(({ t, st }) => (
                          <li key={t.id} className="rounded-xl border border-line p-3">
                            <div className="flex justify-between gap-2 text-sm"><b className="text-deep">{t.name}</b><span className="text-muted">{unitTitle(ul, t.unit, "plain")}</span></div>
                            <div className="text-xs text-late mt-0.5">متأخر <b className="tabular-nums">{sar(st.amountDue)}</b> ريال · {plural(st.unpaid, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}</div>
                            <div className="flex flex-wrap gap-2 mt-2">
                              {canCollect && <button type="button" className="btn btn-gold text-xs min-h-[40px]" onClick={() => { setReviewOpen(false); setPaying(t); }}>💰 استلمت — سجّلها</button>}
                              <button type="button" className="btn btn-ghost text-xs min-h-[40px]" onClick={() => { setReviewOpen(false); setWhy(t); }}>ليش هذا المبلغ؟</button>
                              <button type="button" className="btn btn-ghost text-xs min-h-[40px]" onClick={() => {
                                const d = new Date(t0 + "T12:00:00"); d.setDate(d.getDate() + 30);
                                snoozeTenant(t.id, d.toISOString().slice(0, 10));
                                notify("ok", `تمام — ${t.name} لم يدفع فعلًا. نسألك عنه بعد شهر.`, () => snoozeTenant(t.id, null));
                              }}>✅ صحيح، لم يدفع</button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <button type="button" className="btn btn-ghost w-full justify-center mt-4" onClick={() => setReviewOpen(false)}>إغلاق</button>
                  </Shell>
                )}
                {soonN > 0 && (
                  <Row tone="plain" icon="🗓" actions={<button type="button" className={act} onClick={() => goList("soon")}>عرضها</button>}>
                    تستحق خلال {plural(windowsOf(active).soonDays, "يوم واحد", "يومين", "أيام", "يومًا")}: <b>{plural(soonN, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}</b>
                  </Row>
                )}
                {dueTasks.length > 0 && (
                  <Row tone={lateTasks ? "amber" : "plain"} icon="📝" actions={<button type="button" className={act}
                    onClick={() => document.getElementById("prop-log")?.scrollIntoView({ behavior: "smooth", block: "start" })}>افتح السجل</button>}>
                    مهام مستحقة اليوم: <b>{dueTasks.length}</b>{lateTasks ? <> · منها <b>{lateTasks}</b> متأخرة</> : null}
                    <span className="block text-xs opacity-95 truncate">{dueTasks.slice(0, 2).map((n) => n.text).join(" · ")}</span>
                  </Row>
                )}
                {/* (14 ديسمبر 2026) عقود قائمة بلا رقم عقد إيجار — سطر مهمة لا تحذير: «أكملها» أو «لاحقًا» (مع تراجع) */}
                {(() => {
                  if (demo || !may("edit_tenants") || (ejarLater[p.id] || 0) > Date.now()) return null;
                  const n = missingContractNos(tenants).length;
                  return n > 0 ? (
                    <Row tone="plain" icon="📄" actions={<>
                      <button type="button" className={act} onClick={() => setEjarOpen(true)}>أكملها</button>
                      <button type="button" className={act} onClick={() => { snoozeEjar(p.id, true); notify("ok", "أُخفي التذكير 30 يومًا لهذا العقار", () => snoozeEjar(p.id, false)); }}>لاحقًا</button>
                    </>}>
                      {plural(n, "عقد واحد", "عقدان", "عقود", "عقدًا")} بلا رقم عقد إيجار
                      <span className="block text-xs opacity-95">الرقم يُطبع في السندات والكشوف، وتبحث به عن المستأجر</span>
                    </Row>
                  ) : null;
                })()}
                {/* (24 نوفمبر — التقييم الثاني) طلب نقل العداد كان تحذيرًا برتقاليًّا في كل بطاقة (21 من 24) —
                    مهمة واحدة لا تحذير لكل صف: سطر هنا، ونقطة صغيرة في البطاقة */}
                {(() => {
                  const n = tenants.filter((t) => meterNoticeDue(t) && !meterNoticeValid(t)).length;
                  return n > 0 ? (
                    <Row tone="plain" icon="⚡">
                      {plural(n, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")} لم يُرسَل لمستأجرها طلب نقل عداد الكهرباء باسمه
                      <span className="block text-xs opacity-95">من ⋯ في الوحدة ← «✉️ مراسلة» ← «إشعار تسجيل عداد الكهرباء»</span>
                    </Row>
                  ) : null;
                })()}
                {(arrears.litigation > 0 || arrears.carried > 0 || vacantArrears > 0) && (
                  <div className="flex flex-wrap gap-2 py-3">
                    {arrears.litigation > 0 && (
                      <button type="button" onClick={() => goList("litigation")} title="عقود رُفعت لمحكمة التنفيذ — الإشعارات الودّية متوقفة عنها" className="text-xs px-3 py-2 min-h-[44px] sm:min-h-[34px] rounded-full bg-paper2 text-[#475569]">
                        تحت التنفيذ <b className="tabular-nums">{sar(arrears.litigation)}</b> · {plural(arrears.litigationCount, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}</button>
                    )}
                    {arrears.carried > 0 && (
                      <button type="button" onClick={() => setDebtOpen(true)} title="مبالغ باقية من عقد سابق أو مستأجر سابق — خارج دفعات العقد الحالي" className="text-xs px-3 py-2 min-h-[44px] sm:min-h-[34px] rounded-full bg-paper2 text-[#9A4B00]">
                        دين مُرحَّل <b className="tabular-nums">{sar(arrears.carried)}</b> · {plural(arrears.carriedCount, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}</button>
                    )}
                    {vacantArrears > 0 && (
                      <button type="button" onClick={() => goList("vacant")} className="text-xs px-3 py-2 min-h-[44px] sm:min-h-[34px] rounded-full bg-paper2 text-[#9A4B00]">
                        على مستأجرين سابقين <b className="tabular-nums">{sar(vacantArrears)}</b></button>
                    )}
                  </div>
                )}
              </div>
            )}
            </div>
          </section>
          </>
        );
      })()}
      {/**
        * ثلاث خلايا لثلاثة أسئلة لا يكرر أحدها الآخر (طلب مكتب).
        *
        * كانت الصفحة تعرض سبعة أرقام مالية، أربعة منها صيغٌ لرقم واحد (الإيجار
        * شهريًّا، وسنويًّا، وما بقي منه خلال 12 شهرًا، و«التعاقدي شهريًّا»
        * مكرّرًا) وواحد لنطاق آخر (دخل المكتب كله في شريط المحفظة) — فتبدو
        * متناقضة. ومن يدفع سنويًّا يدفع مرة واحدة، فيبدو المحصَّل أضعاف
        * «المتوقع» الشهري. الآن: كم استلمنا · كم تُدخل · كم صرفنا.
        */}
      {/* (22 نوفمبر 2026 — طلب مكاتب: الصفحة طويلة ومكررة) أرقام العقار والعدادات
          تُطوى تحت سطر واحد؛ ما يحتاج إجراءً صار في بطاقة «اليوم» فوقها. الاختيار يُحفظ للمتصفح. */}
      {(tenants.length > 0 || (active && (active.meters || []).length > 0)) && (
      <div className="relative">
      {/* (28 نوفمبر — التقييم) الجوال: «تقرير المالك» بلمسة واحدة بجانب سطر الأرقام وهو مطويّ */}
      <details className="mb-5 max-sm:mb-3 bg-white border border-line rounded-2xl shadow-sm group" open={detailsOpen}
        onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setDetailsOpen(o);
          /* يُحفظ ما فتحه أو طواه المستخدم بيده فقط — لا التغيير الافتراضي عند التحميل */
          if (detailsByUser.current) { detailsByUser.current = false; try { localStorage.setItem("wq_prop_details", o ? "1" : "0"); } catch { /* */ } } }}>
        <summary onClick={() => { detailsByUser.current = true; }} className="cursor-pointer select-none list-none px-4 py-3 flex items-center justify-between gap-2 text-sm font-semibold text-deep min-h-[44px]">
          <span className="flex-1 min-w-0">أرقام العقار{active && (active.meters || []).length > 0 ? " والعدادات" : ""}
            {detailsOpen || tenants.length === 0
              ? <span className="text-xs font-normal text-muted"> — المحصَّل هذا الشهر · الدخل السنوي · المصروفات{active && (active.meters || []).length > 0 ? " · أرقام العدادات" : ""}</span>
              : <span className="grid grid-cols-3 gap-2 mt-2 text-xs font-normal text-muted">
                  {[["المحصَّل هذا الشهر", collectedThisMonth === null ? "…" : sar(Math.round(collectedThisMonth)), "text-[#137a50]"],
                    ["الدخل السنوي", sar(Math.round(annualRentRoll(tenants as any[]).annual)), "text-ink"],
                    ["مصروفات الشهر", expThisMonth === null ? "…" : sar(Math.round(expThisMonth.owner)), "text-ink"]].map(([l, v, c], i) => (
                    <span key={l} className={i ? "border-s border-line ps-2.5 min-w-0" : "min-w-0"}>
                      <span className="block truncate">{l}</span>
                      <b className={`block text-lg tabular-nums leading-snug ${c}`}>{v}</b>
                    </span>))}
                </span>}</span>
          <span className="text-muted text-xs group-open:rotate-180 transition-transform">▾</span>
        </summary>
        <div className="px-4 pb-4">
      {tenants.length > 0 && (() => {
        const rr = annualRentRoll(tenants as any[]);
        const mLabel = arDate(`${today().slice(0, 7)}-01`).replace(/^\S+\s+/, "");
        const units = (n: number) => (n === 1 ? "وحدة" : n === 2 ? "وحدتين" : n <= 10 ? "وحدات" : "وحدة");
        const Cell = ({ t, v, sub, tone }: { t: string; v: string; sub: React.ReactNode; tone: string }) => (
          <div className="sm:border-s border-line sm:ps-4 first:border-0 first:ps-0 py-1">
            <div className="text-[12px] text-muted">{t}</div>
            <div className={`text-2xl font-bold tabular-nums mt-0.5 ${tone}`}>{v} <span className="text-xs font-normal text-muted">ريال</span></div>
            <div className="text-[11px] text-muted mt-1 leading-relaxed">{sub}</div>
          </div>
        );
        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <Cell t="المحصَّل فعليًّا هذا الشهر" tone="text-[#137a50]"
              v={collectedThisMonth === null ? "…" : sar(Math.round(collectedThisMonth))}
              sub={<>ما قُبض في {mLabel} حتى اليوم</>} />
            {/* «دخل العمارة» كان يُكتب لفيلا ومعرض ومستودع — الاسم من نوع العقار (30 سبتمبر 2026) */}
            <Cell t={`دخل ${({ residential: "العمارة", mixed: "العمارة", showroom: "المعرض", office: "المبنى", warehouse: "المستودع", villa: "الفيلا", land: "الأرض" } as Record<string, string>)[p.property_type || "residential"] || "العقار"} السنوي`} tone="text-deep" v={sar(Math.round(rr.annual))}
              sub={<>إيجار سنة لـ{rr.occupied} {units(rr.occupied)} بعقد سارٍ
                {rr.vacant ? <> · <span className="text-[#9A4B00]">شاغرة {rr.vacant}</span></> : null}
                {rr.expired ? <> · <span className="text-late">{rr.expired === 1 ? "عقد انتهى ولم يُجدَّد" : `${rr.expired} عقود انتهت ولم تُجدَّد`} ({sar(Math.round(rr.expiredAnnual))} خارج المجموع)</span></> : null}</>} />
            <Cell t="مصروفات هذا الشهر" tone="text-ink"
              v={expThisMonth === null ? "…" : sar(Math.round(expThisMonth.owner))}
              sub={<>على المالك في {mLabel}{expThisMonth && expThisMonth.office > 0 ? <> · و{sar(Math.round(expThisMonth.office))} على المكتب</> : null}</>} />
          </div>
        );
      })()}
      {/* (28 نوفمبر — التقييم الرابع) المستندات الأكثر طلبًا بجانب أرقامها — كان تقرير المالك
          مدفونًا في قائمة «أدوات» على الجوال. القوائم باقية لبقية المستندات. */}
      {tenants.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {may("view_financials") && <button type="button" className="btn btn-ghost text-xs bg-white min-h-[44px]" onClick={() => setReporting(true)}>📄 تقرير المالك</button>}
          <button type="button" className="btn btn-ghost text-xs bg-white min-h-[44px]" onClick={() => setStmtOpen(true)}>🧾 كشف حساب العقار</button>
          {may("view_financials") && <button type="button" className="btn btn-ghost text-xs bg-white min-h-[44px]" onClick={() => setCollOpen(true)}>💰 كشف التحصيل</button>}
        </div>
      )}

      {/* الوحدات تأخذ العرض كاملًا: مكتب بمئات الوحدات يحتاج كل بكسل للجدول،
          وسجل العقار (ملاحظات نصية) ينتقل أسفلها — يُقرأ حين يُطلب لا دائمًا. */}
      {/* التحصيل شهرًا بشهر والدخل المتوقع انتقلا إلى «نظرة عامة».
          صفحة العقار للعمل اليومي: من تأخّر ومن أُحصّل منه. وتلك أرقامٌ
          تُراجَع آخر الشهر — وجودها هنا كان يزاحم الجدول بلا داعٍ. */}

      {/* عدادات العقار الرئيسية فوق جدول الوحدات (طلب مكتب عمرو، 2 أكتوبر 2026):
          المحصّل أو الموظف يحتاج رقم حساب عداد المصعد أو الخزان وهو يتابع العمارة،
          لا أن يفتح الإعدادات كل مرة. لا يظهر شيء لعقار بلا عدادات. */}
      {active && (active.meters || []).length > 0 && (
        <div className="border border-line rounded-xl px-4 py-3 mt-1 bg-paper">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
            <div className="text-sm font-semibold text-deep">
              ⚡ عدادات العقار الرئيسية <span className="text-xs text-muted font-normal">— {metersCountLine(active.meters)}</span>
            </div>
            {canEditProps && <button type="button" className="text-xs text-muted hover:text-deep underline min-h-[44px] sm:min-h-0 inline-flex items-center" onClick={() => setModal({ kind: "editProp" })}>تعديل</button>}
          </div>
          <div className="flex flex-wrap gap-2">
            {(active.meters || []).map((m, i) => (
              <div key={i} className="text-xs border border-line rounded-lg px-2.5 py-1.5 bg-paper">
                <span className="text-muted">{METER_TYPE_AR[m.type === "water" ? "water" : "elec"]}{m.label ? ` — ${m.label}` : ""}:</span>{" "}
                <b dir="ltr" className="select-all tabular-nums">{m.account}</b>
              </div>
            ))}
          </div>
        </div>
      )}

        </div>
      </details>
      </div>
      )}

      <div className="grid grid-cols-1 gap-5 items-start">
        {/* الجوال: عنوان كبير، والترتيب بجانبه */}
        {tenants.length > 0 && (
          <div className="sm:hidden flex items-end justify-between gap-2 px-1 -mb-3 mt-1">
            <h2 className="font-display font-bold text-ink text-[22px] leading-tight flex items-center">الوحدات والمستأجرون
              {active && <StatusLegend soonDays={windowsOf(active).soonDays} imminentDays={windowsOf(active).imminentDays} expiringDays={windowsOf(active).expiringDays} graceDays={active.grace_days}
                scope={active.soon_days || active.imminent_days ? `هذا العقار (${active.name})` : "المكتب"} />}</h2>
          </div>
        )}
        <div id="units-list" className="bg-white border border-line rounded-2xl scroll-mt-20 max-sm:overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4 max-sm:hidden gap-2 flex-wrap">
            {/* كان مخفيًّا تحت 1024px: من حفظ «جدول» مرة يبقى حبيسه بلا مخرج،
                والجدول على 400px يحتاج تمريرًا أفقيًّا بثلاثة أضعاف العرض. */}
            {/* الجوال: بطاقات دائمًا (الجدول على 390px يُخفي الحالة والمبلغ والأزرار) — المفتاح يُخفى هناك */}
            <div className="wq-seg me-2 max-sm:!hidden">
              <button type="button" onClick={() => pickView("table")} aria-pressed={view === "table"} title="جدول: صف لكل وحدة">☰ جدول</button>
              <button type="button" onClick={() => pickView("cards")} aria-pressed={view === "cards"} title="بطاقات">▦ بطاقات</button>
            </div>
            {view === "table" && (
              <div className="wq-seg me-2 max-lg:!hidden">
                <button type="button" onClick={() => setDensity(false)} aria-pressed={!dense} title="صفوف مريحة">مريح</button>
                <button type="button" onClick={() => setDensity(true)} aria-pressed={dense} title="صفوف مضغوطة — وحدات أكثر في الشاشة">مضغوط</button>
              </div>
            )}
            <h2 className="font-semibold max-sm:text-sm max-sm:flex max-sm:items-center max-sm:shrink-0"><span className="max-sm:hidden">الوحدات والمستأجرون</span><span className="sm:hidden">الوحدات</span>
              {active && <StatusLegend soonDays={windowsOf(active).soonDays} imminentDays={windowsOf(active).imminentDays} expiringDays={windowsOf(active).expiringDays} graceDays={active.grace_days}
                scope={active.soon_days || active.imminent_days ? `هذا العقار (${active.name})` : "المكتب"} />}
              {role && <span className="ms-2 text-[11px] font-normal bg-paper2 border border-line rounded-full px-2 py-0.5 text-muted max-sm:hidden">
                دورك: {ROLE_LABEL[role] || role}
              </span>}
            </h2>
            <div className="flex gap-2 flex-wrap max-sm:flex-nowrap max-sm:ms-auto max-sm:gap-1.5">
              {/* ثلاث قوائم بدل تسعة أزرار: ما يُطبع · ما يخصّ المالك · ما يخصّ البيانات.
                  الأدوات نفسها — لكن العين تجد مكانها بدل أن تمسح صفًّا طويلًا. */}
              <div className="hidden sm:contents">
              <MenuBtn label={<><span aria-hidden className="me-1">📄</span>مستندات</>} items={[
                { label: `📁 مستندات العقار${docCount ? ` (${docCount})` : ""}`, run: () => setDocsOpen(true) },
                { label: "كشف حساب العقار", run: () => setStmtOpen(true) },
                { label: "كشف المستحقات (للمحصّل)", run: () => setDueOpen(true) },
                { label: "عرض سعر لمستأجر محتمل", run: () => setQuoteOpen(true) },
                /* «التزامات المكتب» انتقلت إلى «نظرة عامة» — للمكتب كله لا لعقار */
              ]} />

              {may("view_financials") && <MenuBtn label={<><span aria-hidden className="me-1">👤</span>{selfMode ? "دخلي" : "المالك"}</>} items={[
                { sep: selfMode ? "دخلي وكشوفي" : "تُرسل للمالك" },
                { label: selfMode ? "تقرير الدخل (العقار)" : "تقرير المالك", run: () => setReporting(true) },
                { label: selfMode ? "ملخص السنة لكل عقاراتي" : "كشف مالك مجمّع", run: () => setOwnerStmtOpen(true) },
                /* (v89) رابط المالك قد يشمل عقارات أخرى للمالك — لصاحب «كل العقارات» */
                ...(may("all_properties") ? [{ label: selfMode ? "رابط للعائلة (للاطلاع فقط)" : "رابط المالك", run: () => setOwnerLinkOpen(true) }] : []),
                { sep: "متابعة المال" },
                { label: "كشف التحصيل", run: () => setCollOpen(true) },
                { label: `📩 تحويلات إيجار${ejarWaiting.n ? ` (${ejarWaiting.n} بانتظار البنك)` : ""}`, run: () => setEjarTxOpen(true) },
                ...(may("manage_expenses") ? [{ label: "المصروفات", run: () => setExpensesOpen(true) }] : []),
                { label: "🛡️ الضمان وحصص العدادات المشتركة", run: () => setTrustFor({ tenantId: null }) },
                { label: `المتأخرات السابقة${carriedTotal > 0 ? ` (${sar(carriedTotal)} في كل العقارات)` : ""}`, run: () => setDebtOpen(true) },
              ]} />}

              <MenuBtn label={<><span aria-hidden className="me-1">🗃️</span>البيانات</>} items={[
                ...(!may("view_financials") && may("manage_expenses") ? [{ label: "المصروفات", run: () => setExpensesOpen(true) }] : []),
                ...(may("edit_tenants") ? [demo ? { label: "رفع من Excel", run: demoJoin } : { label: "رفع من Excel", href: "/dashboard/property/import" }] : []),
                ...(may("edit_tenants") ? [{ label: "📥 نرفع بياناتك عنك (24 ساعة)", run: () => (demo ? demoJoin() : setSetupOpen(true)) }] : []),
                { label: "تصدير Excel (CSV)", run: exportCSV },
                ...(may("view_activity") ? [{ label: "🕘 سجل العمليات — من فعل ماذا", run: () => { setLogFor(null); setLogOpen(true); } }] : []),
                ...(!may("view_financials") && canTrust ? [{ label: "🛡️ الضمان وحصص العدادات المشتركة", run: () => setTrustFor({ tenantId: null }) }] : []),
              ]} />

              </div>
              {ejarWaiting.n > 0 && may("view_financials") && (
                /* على الجوال صف الأزرار لا يلتف — العدد يظهر في «🧰 أدوات ← 📩 تحويلات إيجار» بدل زر يدفع «+» خارج الشاشة */
                <button className={`btn btn-ghost text-xs justify-center max-sm:hidden ${ejarWaiting.late ? "!border-late !text-late" : ""}`} onClick={() => setEjarTxOpen(true)}
                  aria-label={`${ejarWaiting.n} تحويلات إيجار بانتظار البنك${ejarWaiting.late ? `، ${ejarWaiting.late} تأخّرت` : ""}`}
                  title="تحويلات منصة إيجار التي لم تصل البنك بعد">📩 <span className="max-sm:hidden">بانتظار البنك</span> {ejarWaiting.n}</button>
              )}
              {lateCount > 0 && may("send_reminders") && (
                <button className="btn btn-wa text-xs justify-center max-sm:!px-2.5 max-sm:shrink-0" onClick={() => setRemindAll(true)} aria-label={`تذكير جماعي لـ${lateCount} متأخرين`}
                  title="إرسال تذكير واتساب لكل المتأخرين واحدًا تلو الآخر">💬 <span className="max-sm:hidden">تذكير جماعي</span><span className="sm:hidden">ذكّر</span> {lateCount}</button>
              )}
              {may("edit_tenants") && <button className="btn btn-gold text-xs justify-center max-sm:!flex-none max-sm:min-w-[44px] max-sm:!px-2" onClick={() => setModal({ kind: "tenant" })} aria-label={`إضافة ${ul}`} title={`إضافة ${ul}`}>+<span className="max-sm:hidden"> {ul}</span></button>}
            </div>
          </div>

          {/* شريط التحكّم: بحث · تصفية · فرز */}
          {tenants.length > 0 && (
            <div className="border-b border-line px-4 py-3 max-sm:p-3 flex flex-wrap gap-2 items-center">
              {/* النص الطويل كان يُقصّ على الجوال فلا يُعرف ما يُبحث به — قصير هنا، والكامل في title (30 سبتمبر 2026) */}
              {/* (5 ديسمبر 2026) autoComplete=off: «جوال، هوية» في النص يغري المتصفح بتعبئة رقم الجوال تلقائيًّا */}
              <div className="relative flex-1 min-w-[150px] max-sm:min-w-0 sm:basis-0 flex">
              <input id="units-q" className={`fld flex-1 w-full ${q ? "!border-gold !bg-[#FDF6E3] pe-11" : ""}`} value={q} onChange={(e) => setQ(e.target.value)} type="search"
                autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} name="units-search-nofill"
                aria-label={`بحث في الوحدات: الاسم أو رقم ${ul} أو الجوال أو الهوية أو رقم العقد أو حساب الكهرباء`}
                title={`ابحث بالاسم أو رقم ${ul} أو الجوال أو الهوية أو رقم العقد أو حساب الكهرباء`}
                placeholder={`ابحث: اسم، ${ul}، جوال، رقم سند…`} aria-keyshortcuts="/" />
              {q && <button type="button" onClick={() => setQ("")} aria-label="مسح البحث" title="مسح البحث"
                className="absolute inset-y-0 end-0 w-11 grid place-items-center text-muted hover:text-deep text-lg">✕</button>}
              </div>
              <select className="fld max-sm:w-[128px] max-sm:text-xs sm:w-[170px]" aria-label="ترتيب الوحدات" value={sort} onChange={(e) => setSort(e.target.value as any)}>
                <option value="urgent">الأهم أولًا</option>
                <option value="due">الأقرب استحقاقًا</option>
                <option value="amount">الأكبر متأخرًا</option>
                <option value="name">الاسم</option>
                <option value="unit">رقم الوحدة</option>
              </select>
              <div className="w-full max-sm:overflow-x-auto max-sm:rounded-xl"><div className="wq-seg wq-seg-lg max-sm:min-w-full">
                {(() => {
                  /* الأساسية دائمًا · الثانوية حين يكون فيها شيء · «المزيد» يكشفها (أو تُكشف إن كانت هي المختارة) */
                  const PRIMARY = ["all", "late", "incomplete", "expiring", "vacant"];
                  const cnt = (k: string) => k === "all" ? allRows.length : Number((counts as any)[k]) || 0;
                  const primary = chips.filter((c) => PRIMARY.includes(c.k));
                  const extra = chips.filter((c) => !PRIMARY.includes(c.k) && (cnt(c.k) > 0 || filter === c.k));
                  const showExtra = moreChips || extra.some((c) => c.k === filter);
                  const list = showExtra ? [...primary, ...extra] : primary;
                  return (<>
                {list.map((c) => (
                  <button key={c.k} type="button" aria-pressed={filter === c.k} onClick={() => setFilter(c.k)}>{c.label}</button>
                ))}
                {extra.length > 0 && !extra.some((c) => c.k === filter) && (
                  <button type="button" onClick={() => setMoreChips((v) => !v)} aria-expanded={showExtra}>
                    {showExtra ? "أقل ▴" : `المزيد (${extra.length}) ▾`}
                  </button>
                )}
                  </>);
                })()}
              </div></div>
            </div>
          )}

          {/* عمود واحد — جُرّب العمودان فكانا أسوأ: البطاقة تنضغط فتلتفّ
              أسطرها، والعين تقفز يمينًا ويسارًا بين صفَّين بدل مسح عمود
              واحد. الفراغ الأفقي عُولج داخل البطاقة نفسها بدل تقسيم الصف. */}
          <div className="p-4 max-sm:p-0 max-sm:px-3 max-sm:pb-3 flex flex-col gap-2 max-sm:gap-0">
            {/* (5 ديسمبر 2026 — شكوى مكتب مرتين: «عندي مستأجرون لا يظهرون» والسبب رقم في خانة البحث)
                البحث النشط يُقال صراحةً فوق القائمة، بعدد ما أخفاه وزرّ لعرض الكل */}
            {!!rcHits?.length && (
              <div className="rounded-xl border border-line bg-white px-3 py-2" data-testid="rc-hits">
                <div className="text-xs text-muted mb-1.5">🧾 سندات القبض المطابقة لـ«<b dir="auto">{q}</b>»</div>
                <div className="space-y-1.5">
                  {rcHits.map((h) => {
                    const ht = tenants.find((x) => x.id === h.tenant_id);
                    return (
                      <div key={h.id} className="flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <div className="font-semibold text-deep">
                            {h.no ? <span dir="ltr" className="font-mono">{h.no}</span> : "سند"}
                            <span className="text-muted font-normal text-xs"> · {sar(h.amount)} ريال · {arDate(h.date)}</span>
                            {h.reversed && <span className="text-[11px] text-late font-normal"> · معكوس</span>}
                          </div>
                          <div className="text-[11px] text-muted truncate">{[ht?.name || h.who, ht?.unit ? unitTitle(ul, ht.unit) : h.unit].filter(Boolean).join(" · ") || "مستأجر سابق"}</div>
                        </div>
                        {ht && <button type="button" className="btn btn-ghost text-xs shrink-0 min-h-[40px]" onClick={() => { void openReceipt(ht, h.id); }}>فتح السند</button>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {tenants.length > 0 && normalizeSearch(q) && rows.length > 0 && rows.length < allRows.length && (
              <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-[#F5CFA0] bg-[#FDECD2] px-3 py-2 text-sm text-[#7A4800]">
                <span>🔎 يُعرض <b>{rows.length}</b> من {allRows.length} {ul} — البحث «<b dir="auto">{q}</b>» يُخفي {allRows.length - rows.length}{filter !== "all" ? " (مع التصفية)" : ""}</span>
                <button type="button" className="btn btn-ghost text-xs shrink-0 min-h-[40px]" onClick={() => { setQ(""); setFilter("all"); }}>عرض الكل</button>
              </div>
            )}
            {!tenants.length ? (
              /* (29 أكتوبر 2026) حالة فارغة تدلّ على الطريق — ثلاث حسابات جديدة وقفت
                 عند «عقار · 0 وحدة» بعد إغلاق نافذة ما بعد العقار. «لا توجد وحدات بعد»
                 وحدها لا تقول ما الخطوة ولا أن هناك طريقًا أسرع من وحدة وحدة، ولا أن
                 المكتب يقدر يرسل ملفه ونجهّزه له (الطريق الذي جاء منه كل مشترك دافع). */
              <div className="text-center py-8 px-2">
                <div className="text-[11px] font-semibold text-gold mb-1">الخطوة 2 من 3</div>
                <div className="font-display font-bold text-deep text-base">أضف وحدات {active?.name ? `«${active.name}»` : "العقار"}</div>
                <p className="text-xs text-muted mt-1 leading-relaxed">بعدها تسجّل المستأجرين والمسدَّد، ويحسب لك المتأخر تلقائيًّا.</p>
                <div className="mt-4 flex flex-wrap gap-2 justify-center">
                  <button className="btn btn-gold text-xs" onClick={() => setModal({ kind: "tenant" })}>+ أضف {ul}</button>
                  {active && <button className="btn btn-ghost text-xs" onClick={() => setModal({ kind: "afterProp", id: active.id })}>عدة وحدات دفعة واحدة</button>}
                  <Link href="/dashboard/property/import" className="btn btn-ghost text-xs" onClick={(e) => { if (demo) { e.preventDefault(); demoJoin(); } }}>رفع ملف Excel</Link>
                </div>
                {!demo && (
                  <p className="text-[11px] text-muted mt-4">
                    ما عندك وقت؟{" "}
                    <a className="text-gold font-semibold underline" target="_blank" rel="noreferrer"
                      href={"https://wa.me/966550165210?text=" + encodeURIComponent("السلام عليكم، أبغى تجهزون لي حسابي في وثيق — عندي ملف/صورة ببيانات العقار")}>
                      أرسل لنا ملفك أو صورة الدفتر على واتساب ونجهّزه لك
                    </a>
                  </p>
                )}
              </div>
            ) : !rows.length ? (rcHits?.length && filter === "all" ? null :
              <div className="text-center text-muted py-8 text-sm">
                لا نتائج مطابقة{normalizeSearch(q) ? <> لـ«<b dir="auto">{q}</b>»</> : ""}.
                <button className="btn btn-ghost text-xs mt-3 mx-auto" onClick={() => { setQ(""); setFilter("all"); }}>مسح البحث والتصفية</button>
              </div>
            ) : view === "table" ? (() => {
              const sorted = [...rows].sort((a, b) => {
                if (tSort === "due") return String(a.st.nextDueDate || "9999").localeCompare(String(b.st.nextDueDate || "9999"));
                if (tSort === "amount") return b.st.amountDue - a.st.amountDue;
                if (tSort === "unit") return String(a.t.unit || "").localeCompare(String(b.t.unit || ""), "ar", { numeric: true });
                if (tSort === "name") return String(a.t.name || "").localeCompare(String(b.t.name || ""), "ar");
                const d = URGENCY[a.key] - URGENCY[b.key]; return d !== 0 ? d : b.st.amountDue - a.st.amountDue;
              });
              const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
              const page = Math.min(tPage, pages - 1);
              const slice = sorted.slice(page * PAGE, page * PAGE + PAGE);
              const totalDue = rows.reduce((a, r) => a + dueWithVat(r.st, r.t, active), 0);
              /* (30 سبتمبر 2026) رقم التذييل يجمع كل المستحق (والتنفيذ والسابقين) بينما شريحة
                 «متأخر» أعلى الصفحة تستبعدهما (arrearsOf) — رقمان مختلفان بالاسم نفسه. نسمّيه
                 «إجمالي المستحق» ونُظهر ما فيه زيادةً على شريحة المتأخر. */
              const dueLit = rows.filter((r) => r.key === "litigation").reduce((a, r) => a + dueWithVat(r.st, r.t, active), 0);
              const dueVac = rows.filter((r) => r.key === "vacant").reduce((a, r) => a + dueWithVat(r.st, r.t, active), 0);
              /* «أقرب استحقاق» كان أقدم تاريخ غير مسدَّد — فيُعرض تاريخ مضى
                 عليه سنتان أحيانًا. الآن: أقرب دفعة قادمة فعلًا. */
              const nearest = rows.map((r) => r.st.upcomingDate).filter(Boolean).sort()[0];
              const Th = ({ k, label, cls = "" }: { k: typeof tSort; label: string; cls?: string }) => (
                <th className={`px-3 py-2.5 text-right font-semibold text-xs text-muted select-none cursor-pointer whitespace-nowrap ${cls}`}
                  onClick={() => setTSort(k)} title="اضغط للفرز">
                  {label}{tSort === k ? " ▾" : ""}
                </th>
              );
              const badge = (key: RowKey, ended = false) => ended && key === "expiring" ? "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]" : ({
                late: "bg-[#FBE9E7] text-[#a5322c] border-[#F5C6C2]", partial: "bg-[#FDF6E3] text-[#7a5c12] border-[#EAD9A8]",
                incomplete: "bg-[#F1EBFC] text-[#5B21B6] border-[#D9CEF6]", due: "bg-[#FDECD2] text-[#9A4B00] border-[#F5CFA0]", soon: "bg-[#FDF6E3] text-[#7a5c12] border-[#EAD9A8]", expiring: "bg-[#FBF1DF] text-[#8a5a11] border-[#EBD9AA]",
                litigation: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]", vacant: "bg-[#EEF2F7] text-[#475569] border-[#CBD5E1]",
                ok: "bg-[#E6F4EC] text-[#137a50] border-[#B7DFC7]",
              })[key];
              /* من lib/contract-state لا خريطة محلية: النسخة المحلية كانت تتجاهل
                 حالة «انتهى العقد»، فالوحدة نفسها تُعرض «ينتهي قريبًا» في الجدول
                 و«انتهى العقد» في البطاقة — تناقض يراه المكتب بتبديل الترتيب. */
              const label = (key: RowKey, st: { daysToEnd?: number | null }) => unitStatusLabel(key as any, st);
              return (
                <div className="-mx-4 -my-4 overflow-hidden rounded-b-2xl">
                  {/* كان تمريرًا داخل تمرير الصفحة: مع 60–90 وحدة يصير
                      التنقل متعبًا خصوصًا على اللمس. الآن صفحات من 25 صفًّا،
                      ويبقى رأس الجدول لاصقًا داخل كل صفحة. */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      {/* الترويسة تثبت عند التمرير: مع 300 وحدة لا تعرف أي عمود تقرأ بدونها */}
                      <thead className="bg-white sticky top-0 z-10 shadow-[0_1px_0_var(--tw-shadow-color)] shadow-line">
                        <tr>
                          <Th k="unit" label={ul} cls="min-w-[72px]" />
                          <Th k="name" label="المستأجر" cls="w-[30%] min-w-[200px]" />
                          <th className="px-3 py-2.5 text-right font-semibold text-xs text-muted whitespace-nowrap w-[15%]">الإيجار</th>
                          <Th k="due" label="الاستحقاق القادم" cls="w-[16%]" />
                          <Th k="urgent" label="الحالة" cls="w-[11%]" />
                          <Th k="amount" label="المبلغ" cls="text-left w-[12%]" />
                          <th className="px-3 py-2.5 w-[150px]"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {slice.map(({ t, st, key }) => (
                          <tr key={t.id} className={`border-t border-line transition-colors hover:bg-paper/70`}>
                            <td className={`px-3 ${cellY}`}><span className={`wq-unit wq-unit-${key === "late" || (key === "expiring" && (st.daysToEnd ?? 0) < 0) ? "red" : key === "due" || key === "partial" || key === "expiring" || key === "soon" ? "amber" : key === "ok" ? "green" : "slate"}`}>{t.unit || "—"}</span></td>
                            <td className={`px-3 ${cellY}`}>
                              {key === "vacant" ? (
                                <>
                                  <div className="text-muted">— شاغرة —</div>
                                  {t.name && t.name.trim() !== "شاغرة" && <div className="text-[11px] text-muted">آخر مستأجر: {t.name}</div>}
                                </>
                              ) : null}
                              <div className={`font-medium ${key === "vacant" ? "hidden" : ""}`}>{t.name}{msgCount[t.id] > 0 && <span className="ms-1 text-[10px] bg-deep text-goldSoft rounded-full px-1.5 py-0.5" title="رسائل الفريق على هذه الوحدة">💬 {msgCount[t.id]}</span>}</div>
                              {t.contract_no && <div className="text-[11px] text-muted">عقد <span dir="ltr">{t.contract_no}</span></div>}
                              {key !== "vacant" && <MeterLine t={t} onSend={meterNoticeDue(t) ? () => { void sendMeterNotice(t); } : undefined} />}
                            </td>
                            <td className={`px-3 ${cellY} whitespace-nowrap tabular-nums ${key === "vacant" ? "text-muted italic" : "text-muted"}`}>{t.covered_by && key !== "vacant" ? <span title="المبلغ والدفعات مسجّلة على الوحدة الرئيسية">ضمن عقد {coverLead(t)?.unit || "—"}</span> : key === "vacant" && !(Number(t.rent_amount) > 0) ? <span title="أدخله من «تعديل البيانات» ليظهر في عرض السعر وحساب الشغور">— <div className="text-[10px]">الإيجار المطلوب لم يُحدَّد</div></span> : <>{sar(t.rent_amount)} / {freqShort(t.payment_frequency)}{key === "vacant" && <div className="text-[10px]">الإيجار المطلوب</div>}</>}</td>
                            {/* كان nowrap فيأخذ العمود 375px ويُعصر اسم المستأجر في 104px — الصف 200px على الكمبيوتر */}
                            <td className={`px-3 ${cellY} tabular-nums min-w-[170px]`}>
                              {key === "vacant" ? <span className="text-muted">—</span>
                              : st.fullyPaid && st.endDate ? (<>
                                {/* الأخضر و«ينتهي» لعقد انتهى فعلًا يقرأه المكتب
                                    على أنه سليم — والحقيقة أنه يحتاج قرارًا اليوم. */}
                                {(st.daysToEnd ?? 0) < 0 ? (<>
                                  <div className="text-late font-semibold">انتهى {arDate(st.endDate)}</div>
                                  <div className="text-[11px] text-muted">{hijriShort(st.endDate)} · جدّده أو سجّل الإخلاء</div>
                                </>) : (<>
                                  <div className={key === "expiring" ? "text-[#8a5a11] font-semibold" : "text-[#137a50]"}>ينتهي {arDate(st.endDate)}</div>
                                  <div className="text-[11px] text-muted">{hijriShort(st.endDate)} · القادم مع التجديد</div>
                                </>)}
                              </>)
                              /* المتأخر: أقدم غير مسدَّد في الماضي — نُسمّيه «متأخر منذ»
                                 ونُظهر القادم الحقيقي تحته. كان التاريخ الماضي يُعرض
                                 وحده تحت عنوان «الاستحقاق القادم» فيُربك المكتب. */
                              : st.nextDueDate && (st.daysToNextDue ?? 0) < 0 ? (<>
                                <div className="text-late text-xs font-semibold">{key === "partial" ? "باقي من دفعة" : "متأخر منذ"} {arDate(st.nextDueDate)}</div>
                                {st.upcomingDate
                                  ? <div className="text-[11px] text-muted"><UpcomingLine st={st} rent={rentWithVat(t, active)} due={dueWithVat(st, t, active)} imminentDays={windowsOf(active).imminentDays} /></div>
                                  : st.upcomingDate === null ? <div className="text-[11px] text-muted">{renewalNote(st)}</div> : null}
                              </>)
                              : st.nextDueDate ? (<>
                                <div>{arDate(st.nextDueDate)}</div>
                                <div className="text-[11px] text-muted">{hijriShort(st.nextDueDate)}</div>
                              </>) : <span className="text-muted">—</span>}
                            </td>
                            <td className={`px-3 ${cellY}`}><span className={`inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${badge(key, (st.daysToEnd ?? 0) < 0)}`}>{key === "ok" && st.fullyPaid ? `✓ مسدَّد ${st.paid}/${t.contract_periods || st.paid}` : label(key, st)}</span></td>
                            <td className={`px-3 ${cellY} text-left tabular-nums whitespace-nowrap ${st.totalOwed > 0 ? "font-bold text-late" : "text-muted"}`}>
                              {st.totalOwed > 0 ? (<>
                                {sar(dueWithVat(st, t, active))}
                                {st.amountDue > 0 && !t.covered_by && <button type="button" onClick={() => setWhy(t)} className="block text-[10px] font-normal text-muted underline decoration-dotted hover:text-deep">ليش هذا المبلغ؟</button>}
                                {(() => { const l = Math.abs(dueWithVat(st, t, active) - st.amountDue) < 0.01 ? owedLine(t, st, dNoYear) : null;
                                  return l && <div className="text-[11px] font-normal text-muted whitespace-normal max-w-[13rem]">{l}</div>; })()}
                                {st.carriedDebt > 0 && <div className="text-[10px] font-normal text-[#9A4B00]">+ {sar(st.carriedDebt)} متأخرات سابقة</div>}
                                {/* الوحدة فارغة والمبلغ على من سكنها قبل الإخلاء — تسميته «المستحق» توهم أن الشاغرة مدينة */}
                                {key === "vacant" && <div className="text-[10px] font-normal text-muted">على المستأجر السابق</div>}
                              </>)
                                /* الشارة تقول «مستحق خلال 4 أيام» والعمود فارغ — فيسأل المكتب:
                                   مستحق كم؟ نعرض دفعة الإيجار القادمة بلون خافت حتى لا تختلط
                                   بالمتأخرات الحمراء، ولا تُجمع معها في إجمالي المتأخر. */
                                : (!st.vacant && !st.incomplete && st.nextDueDate && Number(t.rent_amount) > 0) ? (
                                  <span className="font-normal text-muted">
                                    {sar(Number(t.rent_amount))}
                                    <div className="text-[10px]">قادمة</div>
                                  </span>
                                ) : "—"}
                            </td>
                            <td className={`px-2 ${dense ? "py-1" : "py-1.5"} text-left whitespace-nowrap`}>
                              <div className="inline-flex items-center gap-1">
                                {key === "vacant" ? (
                                  <button type="button" className="btn btn-primary text-xs whitespace-nowrap" onClick={() => reLet(t)}>🔑 تأجير</button>
                                ) : key === "litigation" ? (
                                  <button className="btn btn-ghost text-xs" onClick={() => setEnforcing(t)}>متابعة التنفيذ</button>
                                ) : (<>
                                  {/* (20 أكتوبر 2026) زرّ واحد للسداد بدل ✔ و½: ✔ كان يسجّل بتاريخ اليوم بلا نافذة،
                                      فتُسجَّل دفعات وصلت قبل أيام بتاريخ خاطئ. الآن كل دفعة تمرّ بالنافذة وحرّاسها. */}
                                  {canCollect && <QuickBtn title="تسجيل دفعة مستلمة" cls={!st.fullyPaid && !((st.daysToEnd ?? 0) < 0 && st.unpaid === 0) && st.unpaid > 0 ? "btn-primary" : "btn-ghost"} onClick={() => setPaying(t)}><span className="whitespace-nowrap">💰 تسجيل دفعة</span></QuickBtn>}
                                  {may("send_reminders") && !st.fullyPaid && !((st.daysToEnd ?? 0) < 0 && st.unpaid === 0) && <a href={remindLink(t)} target="_blank" rel="noreferrer" className="btn btn-wa text-xs px-2.5" title="إرسال تذكير واتساب" onClick={(e) => { e.preventDefault(); openExternal(remindLink(t)); }}><span className="whitespace-nowrap">تذكير</span></a>}
                                  {endNoticeDue(t, st) && <a href={endNoticeLink(t)} target="_blank" rel="noreferrer" className="btn btn-wa text-xs px-2.5" title="إشعار انتهاء العقد (واتساب)" onClick={(e) => { e.preventDefault(); openExternal(endNoticeLink(t)); }}><span className="whitespace-nowrap">إشعار الانتهاء</span></a>}
                                </>)}
                                <RowMenu items={[
                                  /* ثلاث مجموعات بترتيب الاستعمال لا بترتيب البناء:
                                     ما يُطبع · ما يُرسل · ما يغيّر العقد. */
                                  /* نفس أقسام قائمة الجوال حرفيًّا (التقييم الثاني) */
                                  /* (التقييم العاشر) أكثر بند يُطلب كان على عمق 3 (⋯ ← العقد ← تعديل) — صار أول القائمة */
                                  ...(may("edit_tenants") && !isVacant(t) ? [{ label: "✏️ تعديل البيانات", run: () => setModal({ kind: "tenant", id: t.id }) }] : []),
                      ...whoEdited(t),
                                  { sep: "💰 التحصيل والمدفوعات" } as any,
                                  { label: "🧾 سجل المدفوعات وتصحيحها", run: () => openHistory(t) },
                                  ...(!isVacant(t) && !t.covered_by && (Number(t.paid_periods) > 0 || Number(t.partial_amount) > 0) ? [{ label: "🧾 سند قبض آخر دفعة", run: () => { void openReceipt(t); } }] : []),
                                  { sep: "📄 كشوف ومطبوعات" } as any,
                                  { label: "كشف حساب شامل", run: () => openStatement(t, "full") },
                                  { label: "كشف حساب مختصر", run: () => openStatement(t, "brief") },
                                  ...(may("issue_invoices") && !t.covered_by ? [{ label: "فاتورة", run: () => openInvoice(t) }] : []),
                                  { label: "سجل الفواتير", run: () => setInvoicesFor(t) },
                      { label: "📎 مستندات وصور المستأجر", run: () => setFilesFor(t) },
                                  { label: "جدول الدفعات", run: () => setSchedule(t) },
                                  ...(canTrust && !t.covered_by ? [{ label: "🛡️ الضمان وحصص العدادات المشتركة", run: () => setTrustFor({ tenantId: t.id }) }] : []),
                                  ...(isVacant(t) ? [{ label: "مخالصة الإخلاء", run: () => openSettlement(t) }] : []),

                                  { sep: "✉️ مراسلة" } as any,
                                  ...(endNoticeDue(t, st) ? [{ label: "📅 إشعار انتهاء العقد (واتساب)", run: () => openExternal(endNoticeLink(t)) }] : []),
                                  ...(!isVacant(t) && may("send_reminders") && may("edit_tenants") ? [{ label: `🌐 لغة الرسائل: ${langLabel(t.msg_lang)}`, run: () => { void chooseLang(t); } }] : []),
                                  ...(ownerAlertDue(t, st) ? [{ label: "📞 إبلاغ المالك — المستأجر لا يتجاوب (واتساب)", run: () => ownerAlert(t) }] : []),
                                  ...(meterNoticeDue(t) ? [{ label: "⚡ إشعار تسجيل عداد الكهرباء (واتساب)", run: () => { void sendMeterNotice(t); } }] : []),
                                  ...(!isVacant(t) && t.phone && may("send_reminders") ? [{ label: "❄️ تنبيه تنقيط المكيفات (واتساب)", run: () => openExternal(acDripLink(t)) }] : []),
                                  ...(!isVacant(t) && !String(t.elec_account || "").trim() && may("edit_tenants") ? [{ label: "⚡ أضف رقم عداد الكهرباء", run: () => setModal({ kind: "tenant", id: t.id }) }] : []),
                                  ...(st.unpaid > 0 && may("send_reminders") ? [{ label: "خطاب إشعار رسمي", run: () => makeNotice(t) }] : []),
                                  ...(!isVacant(t) && !t.covered_by && may("record_payments") ? [{ label: "🔑 رابط المستأجر", run: () => setTenantLinkFor(t) }] : []),
                                  { label: "ناقش مع الفريق", run: () => window.dispatchEvent(new CustomEvent("watheq:chat", { detail: { propertyId: active?.id, propertyName: active?.name, tenantId: t.id, tenantName: t.name, unit: t.unit } })) },

                                  ...(may("edit_tenants") || may("renew_contracts") || may("move_out") || may("undo_actions") || isManager
                                    ? [{ sep: "🔧 العقد" } as any] : []),
                                  ...(may("edit_tenants") ? [{ label: "تعديل البيانات", run: () => setModal({ kind: "tenant", id: t.id }) }] : []),
                                  ...(needsRenewal(t) && !t.covered_by && may("renew_contracts") ? [{ label: "تجديد العقد", run: () => askRenew(t) }] : []),
                                  ...(may("move_out") && !isVacant(t) ? [{ label: "إنهاء العقد وإخلاء", run: () => setTurnover(t) }] : []),
                                  ...(isManager && !t.litigation && st.unpaid > 0 ? [{ label: "رفع للتنفيذ القضائي", run: () => setEnforcing(t) }] : []),
                                  ...(may("undo_actions") && (t.paid_periods || 0) > 0 ? [{ label: "↩︎ تراجع عن آخر دفعة", run: () => undoPayment(t), danger: true }] : []),
                                  /* (24 نوفمبر 2026) الحذف في مجموعة وحده — كان تحت «رفع للتنفيذ» مباشرة */
                                  ...(may("undo_actions") ? [{ sep: "⚠️ منطقة خطر" } as any, { label: "🗑 حذف الوحدة", run: () => deleteTenant(t.id), danger: true }] : []),
                                ]} />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-paper border-t border-line text-xs text-muted">
                        <tr>
                          <td className="px-3 py-2" colSpan={2}>عرض {slice.length} من {rows.length}{rows.length !== allRows.length ? ` (من ${allRows.length})` : ""}</td>
                          {/* رقمان مختلفان كانا يُعرضان كأنهما واحد: «المتوقع سنويًّا» هو المتبقي
     من جداول العقود خلال 12 شهرًا (فالعقد الذي أوشك ينتهي يساهم بما بقي
     منه)، و«شهريًّا» هو معدَّل الإيجار التعاقدي. جمعهما بفاصلة أوحى بأن
     الأول = الثاني × 12 — وهو ليس كذلك. نفصلهما بمسمّييهما. */}
                          <td className="px-3 py-2 whitespace-nowrap">
                            {/* «المتبقي خلال 12 شهرًا» و«التعاقدي شهريًّا» أزيلا: صيغتان أخريان لدخل العمارة تُقرآن مناقضتين له */}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap" colSpan={2}>{nearest ? <>أقرب استحقاق: <span className="whitespace-nowrap">{arDate(nearest)}</span></> : "—"}</td>
                          <td className={`px-3 py-2 text-left font-bold ${totalDue > 0 ? "text-late" : ""}`}>{totalDue > 0 ? <>{sar(totalDue)}<div className="text-[10px] font-normal text-muted">إجمالي المستحق</div>
                            {dueLit > 0 && <div className="text-[10px] font-normal text-muted whitespace-nowrap">منه تحت التنفيذ {sar(dueLit)}</div>}
                            {dueVac > 0 && <div className="text-[10px] font-normal text-muted whitespace-nowrap">منه على سابقين {sar(dueVac)}</div>}</> : "—"}</td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  {pages > 1 && (
                    <div className="flex items-center justify-center gap-2 py-2 border-t border-line text-xs">
                      <button className="btn btn-ghost text-xs" disabled={page === 0} onClick={() => setTPage(page - 1)}>‹ السابق</button>
                      <span className="text-muted">صفحة {page + 1} من {pages}</span>
                      <button className="btn btn-ghost text-xs" disabled={page >= pages - 1} onClick={() => setTPage(page + 1)}>التالي ›</button>
                    </div>
                  )}
                </div>
              );
            })() : rows.slice(0, cardsShown).map(({ t, st, key }) => {
                  const closed = st.fullyPaid || ((st.daysToEnd ?? 0) < 0 && st.unpaid === 0);
                  /* (v79) الوحدة «ضمن عقد» غيرها: لا دفعة ولا تذكير عليها — كلاهما على الرئيسية */
                  const canPay = canCollect && !closed && !t.covered_by;
                  const canRemind = may("send_reminders") && !closed && !t.covered_by;
                  const primaryPay = canPay && (key === "late" || key === "partial" || key === "due");
                  const primaryRenew = !primaryPay && key === "expiring" && needsRenewal(t) && !t.covered_by && may("renew_contracts");
                  const primaryEdit = key === "incomplete" && may("edit_tenants");
                  const wide = "max-sm:!hidden";   // ثانوي: ظاهر على الشاشة الأوسع، وفي ⋯ على الجوال (! لأن .btn يفرض inline-flex فيغلب hidden)
                  const tel = t.phone ? `tel:${String(t.phone).replace(/[^0-9+]/g, "")}` : null;
                  const menu = [
                      /* على الجوال: ما خرج من البطاقة يعيش هنا أولًا — لا يضيع إجراء */
                      /* (24 نوفمبر — التقييم الثاني) «سجل المدفوعات» وتصحيح الدفعة كان تحت «مستندات» فلا يُتوقَّع:
                         صار مع التحصيل، والقسم يظهر دائمًا لأن السجل يخصّ الشاغرة أيضًا */
                      ...(may("edit_tenants") && !isVacant(t) ? [{ label: "✏️ تعديل البيانات", run: () => setModal({ kind: "tenant", id: t.id }) }] : []),
                      ...whoEdited(t),
                      { sep: "💰 التحصيل والمدفوعات" } as any,
                      ...(key !== "vacant" && key !== "litigation" && canCollect ? [{ label: "💰 تسجيل دفعة", run: () => setPaying(t) }] : []),
                      ...(key !== "vacant" && key !== "litigation" && canRemind ? [{ label: "💬 تذكير واتساب", run: () => openExternal(remindLink(t)) }] : []),
                      ...(tel && key !== "vacant" ? [{ label: "📞 اتصال", run: () => { window.location.href = tel; } }] : []),
                      /* (v85) جوال إضافي: تذكير واتصال بالرقم الثاني — الأول يبقى الأساسي للتذكير الجماعي */
                      ...(t.phone2 && key !== "vacant" && key !== "litigation" && canRemind ? [{ label: `💬 تذكير للجوال الإضافي (${t.phone2})`, run: () => openExternal(remindLink(t, t.phone2)) }] : []),
                      ...(t.phone2 && key !== "vacant" ? [{ label: `📞 اتصال بالجوال الإضافي (${t.phone2})`, run: () => { window.location.href = `tel:${String(t.phone2).replace(/[^0-9+]/g, "")}`; } }] : []),
                      { label: "🧾 سجل المدفوعات وتصحيحها", run: () => openHistory(t) },
                      ...(!isVacant(t) && !t.covered_by && (Number(t.paid_periods) > 0 || Number(t.partial_amount) > 0) ? [{ label: "🧾 سند قبض آخر دفعة", run: () => { void openReceipt(t); } }] : []),
/* نفس ترتيب الجدول حرفيًّا: المستخدم لا يتعلّم قائمتين */
                      { sep: "📄 كشوف ومطبوعات" } as any,
                      { label: "كشف حساب شامل", run: () => openStatement(t, "full") },
                      { label: "كشف حساب مختصر", run: () => openStatement(t, "brief") },
                      ...(may("issue_invoices") && !t.covered_by ? [{ label: "فاتورة", run: () => openInvoice(t) }] : []),
                      { label: "سجل الفواتير", run: () => setInvoicesFor(t) },
                      { label: "📎 مستندات وصور المستأجر", run: () => setFilesFor(t) },
                      { label: "جدول الدفعات", run: () => setSchedule(t) },
                      ...(canTrust && !t.covered_by ? [{ label: "🛡️ الضمان وحصص العدادات المشتركة", run: () => setTrustFor({ tenantId: t.id }) }] : []),
                      ...(isVacant(t) ? [{ label: "مخالصة الإخلاء", run: () => openSettlement(t) }] : []),

                      { sep: "✉️ مراسلة" } as any,
                      ...(endNoticeDue(t, st) ? [{ label: "📅 إشعار انتهاء العقد (واتساب)", run: () => openExternal(endNoticeLink(t)) }] : []),
                      ...(!isVacant(t) && may("send_reminders") && may("edit_tenants") ? [{ label: `🌐 لغة الرسائل: ${langLabel(t.msg_lang)}`, run: () => { void chooseLang(t); } }] : []),
                      ...(ownerAlertDue(t, st) ? [{ label: "📞 إبلاغ المالك — المستأجر لا يتجاوب (واتساب)", run: () => ownerAlert(t) }] : []),
                      ...(meterNoticeDue(t) ? [{ label: "⚡ إشعار تسجيل عداد الكهرباء (واتساب)", run: () => { void sendMeterNotice(t); } }] : []),
                      ...(!isVacant(t) && t.phone && may("send_reminders") ? [{ label: "❄️ تنبيه تنقيط المكيفات (واتساب)", run: () => openExternal(acDripLink(t)) }] : []),
                      ...(!isVacant(t) && !String(t.elec_account || "").trim() && may("edit_tenants") ? [{ label: "⚡ أضف رقم عداد الكهرباء", run: () => setModal({ kind: "tenant", id: t.id }) }] : []),
                      ...(st.unpaid > 0 && may("send_reminders") ? [{ label: "خطاب إشعار رسمي", run: () => makeNotice(t) }] : []),
                      ...(!isVacant(t) && !t.covered_by && may("record_payments") ? [{ label: "🔑 رابط المستأجر", run: () => setTenantLinkFor(t) }] : []),
                      { label: "ناقش مع الفريق", run: () => window.dispatchEvent(new CustomEvent("watheq:chat", { detail: { propertyId: active?.id, propertyName: active?.name, tenantId: t.id, tenantName: t.name, unit: t.unit } })) },

                      ...(may("edit_tenants") || may("renew_contracts") || may("move_out") || may("undo_actions") || isManager
                        ? [{ sep: "🔧 العقد" } as any] : []),
                      ...(may("edit_tenants") ? [{ label: "تعديل البيانات", run: () => setModal({ kind: "tenant", id: t.id }) }] : []),
                      ...(needsRenewal(t) && !t.covered_by && may("renew_contracts") ? [{ label: "تجديد العقد", run: () => askRenew(t) }] : []),
                      ...(may("move_out") && !isVacant(t) ? [{ label: "إنهاء العقد وإخلاء", run: () => setTurnover(t) }] : []),
                      ...(may("move_out") && isVacant(t) ? [{ label: "تعديل بيانات الإخلاء", run: () => setTurnover(t) }] : []),
                      ...(isManager && t.litigation ? [{ label: "إلغاء الرفع للتنفيذ", run: async () => { if ((await wqConfirm("إلغاء رفع العقد للتنفيذ؟ ستعود الإشعارات الودية."))) patchTenant(t.id, { litigation: false }); } }] : []),
                      ...(isManager && !t.litigation && st.unpaid > 0 ? [{ label: "رفع للتنفيذ القضائي", run: () => setEnforcing(t) }] : []),
                      ...(may("undo_actions") && (t.paid_periods || 0) > 0 ? [{ label: "↩︎ تراجع عن آخر دفعة", run: () => undoPayment(t), danger: true }] : []),
                      ...(may("undo_actions") ? [{ sep: "⚠️ منطقة خطر" } as any, { label: "🗑 حذف الوحدة", run: () => deleteTenant(t.id), danger: true }] : []),
                    ];
                  const ended = (st.daysToEnd ?? 0) < 0;
                  /* السنة الحالية تُفهم بلا كتابة، والسطر على الجوال ضيّق */
                  const dShort = (d?: string | null) => arDate(d).replace(new RegExp(` ${today().slice(0, 4)}$`), "");
                  if (phone) return (
                    <UnitRow key={t.id} tone={key === "late" || (key === "expiring" && ended) ? "red" : key === "due" || key === "partial" || key === "expiring" || key === "soon" ? "amber" : key === "ok" ? "green" : "slate"}
                      unit={String(t.unit || "").trim()} name={key === "vacant" ? "شاغرة" : t.name}
                      sub={key === "vacant" ? (t.name && t.name.trim() !== "شاغرة" ? `آخر مستأجر: ${t.name}` : "")
                        : t.covered_by ? `ضمن عقد ${coverLead(t)?.unit || "—"}`
                        : `${t.unit_type && UNIT_TYPES[t.unit_type] && UNIT_TYPES[t.unit_type] !== ul ? `${UNIT_TYPES[t.unit_type]} · ` : ""}${sar(t.rent_amount)} / ${freqShort(t.payment_frequency)}`}
                      msgs={msgCount[t.id] || 0}
                      line={key === "vacant" ? (() => { const v = vacancyDays(t.move_out_date); return `الإيجار المطلوب ${Number(t.rent_amount) > 0 ? sar(t.rent_amount) : "لم يُحدَّد"}${v ? ` · منذ ${daysAr(v)}` : ""}`; })()
                        : key === "litigation" ? (t.enforcement_no ? `تحت التنفيذ · طلب ${t.enforcement_no}` : "تحت التنفيذ")
                        : st.inGrace ? `فترة سماح — ${daysAr(st.graceDaysLeft, true)}`
                        : key === "incomplete" ? "بيانات ناقصة"
                        : key === "late" ? `متأخر منذ ${dShort(st.nextDueDate)}`
                        : key === "partial" ? `باقي من دفعة ${dShort(st.nextDueDate)}`
                        : key === "due" ? `${st.statusLabel}${st.nextDueDate ? ` · ${dShort(st.nextDueDate)}` : ""}`
                        : key === "expiring" ? (ended ? `انتهى العقد ${dShort(st.endDate)}` : `ينتهي ${dShort(st.endDate)}`)
                        : st.fullyPaid ? `سدّد كامل العقد${st.endDate ? ` · ينتهي ${dShort(st.endDate)}` : ""}`
                        : st.nextDueDate ? `القادمة ${dShort(st.upcomingDate || st.nextDueDate)}` : ""}
                      more={<>
                        {(key === "late" || key === "partial") && st.upcomingDate && (st.daysToUpcoming ?? 99) <= windowsOf(active).imminentDays && <UpcomingLine st={st} rent={rentWithVat(t, active)} due={dueWithVat(st, t, active)} imminentDays={windowsOf(active).imminentDays} />}
                        {(() => { const l = key === "late" && Math.abs(dueWithVat(st, t, active) - st.amountDue) < 0.01 ? owedLine(t, st, dNoYear) : null;
                          return l && <span className="block">{l}</span>; })()}
                        {st.carriedDebt > 0 && <span className="block text-[#9A4B00]">+ {sar(st.carriedDebt)} متأخرات سابقة</span>}
                      </>}
                      amount={(key === "late" || key === "partial") && st.amountDue > 0 ? sar(dueWithVat(st, t, active))
                        : (key === "litigation" || key === "vacant") && st.totalOwed > 0 ? sar(dueWithVat(st, t, active)) : ""}
                      onWhy={st.amountDue > 0 && !t.covered_by ? () => setWhy(t) : undefined}
                      actions={<>
                        {canRemind && key === "late" && <a href={remindLink(t)} target="_blank" rel="noreferrer" aria-label={`تذكير واتساب لـ${t.name}`} className="wq-pill wq-pill-round" onClick={(e) => { e.preventDefault(); openExternal(remindLink(t)); }}>💬</a>}
                        {primaryPay ? <button type="button" className="wq-pill" aria-label={`تسجيل دفعة من ${t.name}`} onClick={() => setPaying(t)}>➕ دفعة</button>
                          : primaryRenew ? <button type="button" className="wq-pill" onClick={() => askRenew(t)}>تجديد</button>
                          : key === "vacant" && may("edit_tenants") ? <button type="button" className="wq-pill" onClick={() => reLet(t)}>🔑 تأجير</button>
                          : key === "litigation" ? <button type="button" className="wq-pill" onClick={() => setEnforcing(t)}>متابعة</button>
                          : primaryEdit ? <button type="button" className="wq-pill" onClick={() => setModal({ kind: "tenant", id: t.id })}>إكمال</button> : null}
                        <RowMenu items={menu} />
                      </>} />
                  );
                  return (
              <div key={t.id} className={`rounded-xl border p-3 ${key === "litigation" ? "border-[#CBD5E1] bg-[#F8FAFC]" : "border-line bg-paper"}`}>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
                  {/* الاسم كان يتمدّد إلى عرض البطاقة كاملًا فينفتح فراغ
                      يقارب 700px قبل الأزرار. حدّ أقصى للكتلة يُبقي المعلومة
                      وحالتها متجاورتين، ويُدفع الباقي إلى اليسار بـms-auto. */}
                  <div className="flex items-center gap-3 min-w-0 flex-1 sm:max-w-[540px]">
                    <span className="w-9 h-9 rounded-lg bg-paper2 grid place-items-center font-semibold text-deep shrink-0">{(t.name || "?").charAt(0)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate">{t.name}</div>
                      <div className="text-xs text-muted">
                        {/* الجوال يرى ما يميّز الوحدة؛ والتفاصيل الثانوية (الغرف
                            ورقم العقد) تظهر على الشاشة الأوسع. سطر واحد مكتظّ
                            بسبعة أرقام لا يُقرأ على الجوال — فلا يُقرأ منه شيء. */}
                        {withUnitWord(t.unit_type ? UNIT_TYPES[t.unit_type] || ul : ul, t.unit)} · {sar(t.rent_amount)} ريال / {freqShort(t.payment_frequency)}
                        {(t.rooms || t.baths || t.acs) ? <span className="text-[11px] hidden sm:inline"> · {[t.rooms ? `${t.rooms} غرف` : "", t.baths ? `${t.baths} دورات مياه` : "", t.acs ? `${t.acs} مكيف` : ""].filter(Boolean).join(" · ")}</span> : null}
                        {t.contract_no && <span className="hidden sm:inline"> · عقد <span dir="ltr">{t.contract_no}</span></span>}
                        {msgCount[t.id] > 0 && <span className="ms-1 text-[10px] bg-deep text-goldSoft rounded-full px-1.5 py-0.5" title="رسائل الفريق على هذه الوحدة">💬 {msgCount[t.id]}</span>}
                      </div>
                      {key !== "vacant" && <MeterLine t={t} onSend={meterNoticeDue(t) ? () => { void sendMeterNotice(t); } : undefined} />}
                      {active && unitVatApplies(t, active) && (() => { const v = splitVat(Number(t.rent_amount) || 0, vat); return (
                        <div className="text-[.7rem] text-muted mt-0.5 hidden sm:block">
                          أساسي {sar(v.base)} + ضريبة {sar(v.vat)} = <b className="text-deep">{sar(v.total)}</b>
                        </div>
                      ); })()}
                    </div>
                  </div>
                  {/* الحالة + الرقم المهم — تنتقل لسطر مستقل على الجوال */}
                  {/* الشارة والمبلغ في صفّ واحد على الجوال، وتحتهما التفصيل.
                      الرقم هو ما يبحث عنه المكتب أولًا — فيكون المرساة البصرية
                      بدل نصّ صغير بجانب الشارة. */}
                  <div className="text-right sm:text-left shrink-0 border-t sm:border-0 border-line/70 pt-2 sm:pt-0 sm:me-auto">
                    <div className="flex sm:block items-center justify-between gap-2">
                      <StatusPill k={key} ended={st.daysToEnd !== null && st.daysToEnd < 0} />
                      {(key === "late" || key === "partial") && st.amountDue > 0 && (
                        <span className={`sm:block sm:mt-1 tabular-nums font-bold leading-none ${key === "late" ? "text-late text-lg" : "text-[#9A5B00] text-base"}`}>
                          {sar(dueWithVat(st, t, active))}<span className="text-[10px] font-normal text-muted"> ريال</span>
                        </span>
                      )}
                    </div>
                    {(key === "late" || key === "partial") && st.amountDue > 0 && !t.covered_by && (
                      <button type="button" onClick={() => setWhy(t)}
                        className="text-[11px] text-muted underline decoration-dotted hover:text-deep min-h-[32px] sm:min-h-0">ليش هذا المبلغ؟</button>
                    )}
                    {/* المتأخرات السابقة كان يظهر في الجدول وحده — البطاقة تُخفيه فيُطالَب المستأجر بأقل مما عليه (30 سبتمبر 2026) */}
                    {st.carriedDebt > 0 && (
                      <div className="text-[11px] font-semibold text-[#9A4B00] mt-0.5 tabular-nums">+ {sar(st.carriedDebt)} متأخرات سابقة</div>
                    )}
                    <div className="text-xs mt-1 tabular-nums">
                      {key === "vacant" ? (() => { const v = vacancyDays(t.move_out_date); return (
                          <span className="text-[#475569] font-semibold">شاغرة{v !== null ? (v > 0 ? ` منذ ${daysAr(v)}` : " منذ اليوم") : ""}</span>
                        ); })()
                        : st.inGrace ? <span className="text-[#8a5a11] font-semibold">فترة سماح — {daysAr(st.graceDaysLeft, true)}</span>
                        /* حالة حسن خليل: متبقٍ من دفعة سابقة، والقادمة بعد أيام —
                           كانت البطاقة تذكر المتبقي ولا تذكر متى الدفعة التالية. */
                        : key === "partial" ? <span className="text-[#9A5B00] font-semibold">
                            متأخر {sar(dueWithVat(st, t, active))} ريال{st.nextDueDate ? <span className="font-normal"> منذ {arDate(st.nextDueDate)}</span> : null}
                            <span className="block font-normal text-muted">دُفع منها {sar(withVat(st.partial, t, active))}</span>
                            <UpcomingLine st={st} rent={rentWithVat(t, active)} due={dueWithVat(st, t, active)} imminentDays={windowsOf(active).imminentDays} />
                          </span>
                        : key === "late" ? <span className="text-late font-semibold">
                            {/* «11 دفعات» — العدّ العربي الصحيح (30 سبتمبر 2026) */}{st.unpaid === 1 ? "دفعة واحدة متأخرة" : st.unpaid === 2 ? "دفعتان متأخرتان" : `${countAr(st.unpaid, "", "", "دفعات", "دفعة")} متأخرة`}{st.nextDueDate ? <span className="font-normal"> منذ {arDate(st.nextDueDate)}</span> : null}
                            <UpcomingLine st={st} rent={rentWithVat(t, active)} due={dueWithVat(st, t, active)} imminentDays={windowsOf(active).imminentDays} />
                          </span>
                        : key === "due" ? <span className="text-[#9A4B00] font-semibold">
                            {st.statusLabel}
                            {/* «مستحق خلال 4 أيام» بلا مبلغ يجعل المكتب يسأل: كم؟ */}
                            {Number(t.rent_amount) > 0 && <span> · {sar(rentWithVat(t, active))} ريال</span>}
                            {st.nextDueDate ? <span className="font-normal text-muted"> · {arDate(st.nextDueDate)}</span> : null}
                          </span>
                        : key === "expiring" && st.daysToEnd !== null ? (
                            /* daysAr تأخذ القيمة المطلقة، فعقد انتهى قبل 723 يومًا
                               كان يُطبع «ينتهي بعد 723 يومًا» — الإشارة معكوسة. */
                            st.daysToEnd < 0
                              ? <span className="text-late font-semibold">انتهى منذ {daysAr(st.daysToEnd)} — يحتاج تجديدًا أو إخلاءً</span>
                              : <span className="text-[#5B21B6] font-semibold">ينتهي بعد {daysAr(st.daysToEnd)}</span>
                          )
                        : key === "litigation" ? <span className="text-[#475569]">{t.enforcement_no ? `طلب ${t.enforcement_no}` : "متابعة نظامية"}</span>
                        : st.fullyPaid ? <span className="text-[#137a50] font-semibold">✓ سدّد كامل العقد ({st.paid} من {t.contract_periods || st.paid}){st.endDate ? <span className="font-normal text-muted"> · ينتهي <span className="whitespace-nowrap">{arDate(st.endDate)}</span>{st.daysToEnd !== null && st.daysToEnd >= 0 ? ` (بعد ${daysAr(st.daysToEnd)})` : ""} — القسط القادم مع التجديد</span> : null}</span>
                        : st.nextDueDate ? <span className="text-muted">
                            {/* bdi: التاريخ اللاتيني وسط سطر عربي ينقلب ترتيبه عند الالتفاف (30 سبتمبر 2026) */}
                            القادمة <span className="whitespace-nowrap">{arDate(st.upcomingDate || st.nextDueDate)}</span>{` · ${hijriShort(st.upcomingDate || st.nextDueDate || "")}`}
                            {Number(t.rent_amount) > 0 && <span> · {sar(rentWithVat(t, active))} ريال</span>}
                          </span> : null}
                    </div>
                  </div>
                </div>

                {/**
                  * إجراء رئيسي واحد + قائمة المزيد (30 سبتمبر 2026).
                  *
                  * كانت بطاقة الجوال تحمل ستة أزرار (كامل · جزئي · تذكير · اتصال ·
                  * فاتورة · إشعار · تجديد) لكل وحدة — حتى المنتظمة ومن سدّد عقده كله —
                  * فتلتفّ في ثلاثة أسطر ويُضغط «كامل» لمن لا يدين بشيء. الآن: زرّ واحد
                  * بحسب الحالة (متأخر ← ✔ استلام · مستحق ← ✔ · منتظم ← لا شيء)، والبقية
                  * في ⋯ على الجوال وظاهرة على الشاشة الأوسع. وكل زرّ بصلاحية الجدول نفسها.
                  */}
                {(() => {
                  return (
                <div className="flex flex-wrap gap-1.5 justify-stretch sm:justify-end mt-2.5 items-center [&>*]:flex-1 sm:[&>*]:flex-none [&>*]:justify-center">
                  {key === "vacant" ? (
                    <>
                      {may("edit_tenants") && <button type="button" className="btn btn-primary text-xs" onClick={() => reLet(t)}>🔑 تأجير جديد</button>}
                      <button type="button" className={`btn btn-ghost text-xs ${wide}`} onClick={() => openSettlement(t)}>📄 مخالصة الإخلاء</button>
                      {may("move_out") && <button type="button" className={`btn btn-ghost text-xs ${wide}`} onClick={() => setTurnover(t)}>تعديل بيانات الإخلاء</button>}
                    </>
                  ) : key === "litigation" ? (
                    <>
                      <button className="btn btn-ghost text-xs" onClick={() => setEnforcing(t)}>متابعة التنفيذ</button>
                      {isManager && <button className={`btn btn-ghost text-xs ${wide}`} onClick={async () => { if ((await wqConfirm("إلغاء رفع العقد للتنفيذ؟ ستعود الإشعارات الودية."))) patchTenant(t.id, { litigation: false }); }}>إلغاء الرفع</button>}
                    </>
                  ) : (
                    <>
                      {primaryPay && (
                        <QuickBtn title="تسجيل دفعة مستلمة" cls="btn-primary" onClick={() => setPaying(t)}>
                          <span className="whitespace-nowrap">💰 تسجيل دفعة</span>
                        </QuickBtn>
                      )}
                      {primaryRenew && <button className="btn text-xs" style={{ background: "#0E3A37", color: "#F6F1E4" }} onClick={() => askRenew(t)}>تجديد</button>}
                      {/* إشعار انتهاء العقد: ظاهر على الجوال أيضًا حين لا زر سداد — هو الإجراء الطبيعي لعقد منتهٍ */}
                      {endNoticeDue(t, st) && <a href={endNoticeLink(t)} target="_blank" rel="noreferrer" className={`btn btn-wa text-xs px-2.5 ${primaryPay ? wide : ""}`} title="إشعار انتهاء العقد (واتساب)" onClick={(e) => { e.preventDefault(); openExternal(endNoticeLink(t)); }}><span className="whitespace-nowrap">&#128197; إشعار الانتهاء</span></a>}
                      {primaryEdit && <button className="btn btn-gold text-xs" onClick={() => setModal({ kind: "tenant", id: t.id })}>إكمال البيانات</button>}
                      {/* الثانوي — على الشاشة الأوسع فقط؛ على الجوال كله في ⋯ */}
                      {canCollect && !primaryPay && <span className={wide}><QuickBtn title="تسجيل دفعة مستلمة" cls="btn-ghost" onClick={() => setPaying(t)}><span className="whitespace-nowrap">💰 تسجيل دفعة</span></QuickBtn></span>}
                      {/* (التقييم العاشر F19) المتأخر على الجوال: 💬 بجانب «تسجيل دفعة» — كان مخفيًّا في ⋯ ← التحصيل */}
                      {canRemind && <a href={remindLink(t)} target="_blank" rel="noreferrer" aria-label="إرسال تذكير واتساب" className={`btn btn-wa text-xs px-2.5 ${key === "late" ? "max-sm:!flex-none max-sm:min-w-[48px]" : wide}`} title="إرسال تذكير واتساب" onClick={(e) => { e.preventDefault(); openExternal(remindLink(t)); }}><span className="whitespace-nowrap">&#128172; تذكير</span></a>}
                      {/* كان 📄 أبيضَ على خلفية بيضاء فيكاد يختفي — الأيقونة ترث لون النص. */}
                      {may("issue_invoices") && <span className={wide}><QuickBtn title="إصدار فاتورة" cls="btn-ghost" onClick={() => openInvoice(t)}>
                        <span className="whitespace-nowrap">🧾 فاتورة</span>
                      </QuickBtn></span>}
                      {st.unpaid > 0 && may("send_reminders") && <button className={`btn btn-gold text-xs ${wide}`} onClick={() => makeNotice(t)}>نموذج إشعار</button>}
                      {!primaryRenew && needsRenewal(t) && !t.covered_by && may("renew_contracts") && <button className={`btn text-xs ${wide}`} style={{ background: "#0E3A37", color: "#F6F1E4" }} onClick={() => askRenew(t)}>تجديد</button>}
                    </>
                  )}
                  <RowMenu items={menu} />
                </div>
                  );
                })()}
              </div>
                  );
            })}

            {view === "cards" && rows.length > cardsShown && (
              <button className="btn btn-ghost text-sm w-full justify-center" onClick={() => setCardsShown((n) => n + 60)}>
                عرض 60 {ul} إضافية — بقي {rows.length - cardsShown}
              </button>
            )}
            {view === "cards" && tenants.length > 0 && rows.length > 0 && (
              <div className="text-center text-xs text-muted pt-1">عرض {Math.min(cardsShown, rows.length)} من {rows.length}{rows.length !== allRows.length ? ` (من ${allRows.length})` : ""}</div>
            )}
          </div>
        </div>


        {/* (26 ديسمبر 2026) شريط الجوال السفلي: ما يُضغط كل يوم تحت الإبهام. الأزرار العائمة الأخرى داخل «أدوات» */}
        {phone && createPortal(
          <div className="wq-tabbar" dir="rtl">
            <nav aria-label="أدوات سريعة">
              {lateCount > 0 && may("send_reminders") && (
                <button type="button" className="wq-tab" onClick={() => setRemindAll(true)} aria-label={`تذكير جماعي لـ${lateCount} متأخرين`}>
                  <TileIcon e="💬" /><span>ذكّر المتأخرين</span><b className="wq-badge">{lateCount}</b></button>
              )}
              <MenuBtn tab label={<><TileIcon e="📄" /><span>المستندات</span></>} items={[
                ...(may("view_financials") ? [{ label: selfMode ? "تقرير الدخل (العقار)" : "تقرير المالك", run: () => setReporting(true) }] : []),
                { label: "كشف حساب العقار", run: () => setStmtOpen(true) },
                ...(may("view_financials") ? [{ label: "كشف التحصيل", run: () => setCollOpen(true) }] : []),
                { label: "كشف المستحقات (للمحصّل)", run: () => setDueOpen(true) },
                { label: `📁 مستندات العقار${docCount ? ` (${docCount})` : ""}`, run: () => setDocsOpen(true) },
              ]} />
              <MenuBtn tab label={<><TileIcon e="🗂" /><span>أدوات</span>{(ejarWaiting.late > 0 || teamUnread > 0) && <i className="wq-badge-dot" aria-label={ejarWaiting.late > 0 ? "تحويلات إيجار تأخّرت" : "رسائل من الفريق"} />}</>} items={[
                  /* (اختبار المستخدم 20 ديسمبر 2026) «متابعة المال» أولًا على الجوال: المصروفات وكشف التحصيل
                     عمل يومي وكانا في منتصف قائمة من 20 بندًا */
                    ...(may("view_financials") ? [
                  { sep: "متابعة المال" },
                  { label: "كشف التحصيل", run: () => setCollOpen(true) },
                  { label: `📩 تحويلات إيجار${ejarWaiting.n ? ` (${ejarWaiting.n} بانتظار البنك)` : ""}`, run: () => setEjarTxOpen(true) },
                  ...(may("manage_expenses") ? [{ label: "المصروفات", run: () => setExpensesOpen(true) }] : []),
                  { label: "🛡️ الضمان وحصص العدادات المشتركة", run: () => setTrustFor({ tenantId: null }) },
                  { label: `المتأخرات السابقة${carriedTotal > 0 ? ` (${sar(carriedTotal)} في كل العقارات)` : ""}`, run: () => setDebtOpen(true) }] : []),
                    { sep: "مستندات" },
                  { label: `📁 مستندات العقار${docCount ? ` (${docCount})` : ""}`, run: () => setDocsOpen(true) },
                  { label: "كشف حساب العقار", run: () => setStmtOpen(true) },
                  { label: "كشف المستحقات (للمحصّل)", run: () => setDueOpen(true) },
                  { label: "عرض سعر لمستأجر محتمل", run: () => setQuoteOpen(true) },
                  /* «التزامات المكتب» انتقلت إلى «نظرة عامة» — للمكتب كله لا لعقار */
                    ...(may("view_financials") ? [
                  { sep: selfMode ? "دخلي وكشوفي" : "تُرسل للمالك" },
                  { label: selfMode ? "تقرير الدخل (العقار)" : "تقرير المالك", run: () => setReporting(true) },
                  { label: selfMode ? "ملخص السنة لكل عقاراتي" : "كشف مالك مجمّع", run: () => setOwnerStmtOpen(true) },
                  /* (v89) رابط المالك قد يشمل عقارات أخرى للمالك — لصاحب «كل العقارات» */
                  ...(may("all_properties") ? [{ label: selfMode ? "رابط للعائلة (للاطلاع فقط)" : "رابط المالك", run: () => setOwnerLinkOpen(true) }] : []),
] : []),
                    { sep: "البيانات" },
                  ...(may("edit_tenants") ? [demo ? { label: "رفع من Excel", run: demoJoin } : { label: "رفع من Excel", href: "/dashboard/property/import" }] : []),
                  ...(may("edit_tenants") ? [{ label: "📥 نرفع بياناتك عنك (24 ساعة)", run: () => (demo ? demoJoin() : setSetupOpen(true)) }] : []),
                  { label: "تصدير Excel (CSV)", run: exportCSV },
                  ...(may("view_activity") ? [{ label: "🕘 سجل العمليات — من فعل ماذا", run: () => { setLogFor(null); setLogOpen(true); } }] : []),
                  ...(!may("view_financials") && canTrust ? [{ label: "🛡️ الضمان وحصص العدادات المشتركة", run: () => setTrustFor({ tenantId: null }) }] : []),
                  /* (محاكاة 10 ديسمبر) «تسجيل المصروفات» بلا «أرقام المالك» كان بلا طريق للمصروفات */
                  ...(!may("view_financials") && may("manage_expenses") ? [{ label: "المصروفات", run: () => setExpensesOpen(true) }] : []),
                                  ...(!demo ? [{ sep: "عام" },
                    { label: `💬 تواصل الفريق${teamUnread ? ` (${teamUnread})` : ""}`, run: () => window.dispatchEvent(new CustomEvent("watheq:chat", { detail: { propertyId: active?.id, propertyName: active?.name } })) }] : [{ sep: "عام" }]),
                  { label: "❓ مساعدة", run: () => window.dispatchEvent(new CustomEvent("watheq:help")) },
                  ...(!demo ? [{ label: "🧠 المستشار الذكي", href: "/dashboard/advisor" }] : []),
                  { label: "☀️ الوضع النهاري / الليلي", run: () => window.dispatchEvent(new CustomEvent("watheq:toggle-theme")) },
                  ]} />
            </nav>
            {may("edit_tenants") && <button type="button" className="wq-tab-add" onClick={() => setModal({ kind: "tenant" })} aria-label={`إضافة ${ul}`}><TileIcon e="➕" /></button>}
          </div>, document.body)}
        <div id="prop-log" className="bg-white border border-line rounded-2xl scroll-mt-4">
          <div className="border-b border-line px-5 py-4"><h2 className="font-semibold">📝 سجل العقار <span className="text-xs font-normal text-muted">— ملاحظات الصيانة والتجديد والإخلاء</span></h2></div>
          <div className="p-4">
            <AddNote onAdd={addNote} unitWord={ul} />
            {(() => {
              /* المهام المفتوحة أولًا مرتّبة بموعدها، ثم بقية السجل — القائمة
                 التي لا تُرتّب بالإلحاح تُقرأ مرة وتُهمل. */
              const open = notes.filter((n) => !n.done_at && n.due_date)
                .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
              const rest = notes.filter((n) => n.done_at || !n.due_date);
              const t0 = today();
              if (!notes.length) return <div className="text-center text-muted py-6 text-sm">لا ملاحظات بعد.</div>;
              const row = (n: Note) => {
                const late = !n.done_at && n.due_date && n.due_date < t0;
                const soon = !n.done_at && n.due_date === t0;
                return (
                  <div key={n.id} className={`flex items-start gap-2.5 py-2.5 border-b border-dashed border-line last:border-0 text-sm ${n.done_at ? "opacity-55" : ""}`}>
                    {/* مساحة لمس 44px حول المربع الصغير (30 سبتمبر 2026) */}
                    <button className="-m-3 p-3 min-w-[44px] min-h-[44px] shrink-0 grid place-items-center" aria-label={n.done_at ? "إعادة فتح المهمة" : "تعليم المهمة كمنجزة"}
                      title={n.done_at ? "إعادة فتح" : "تمّت"} onClick={() => toggleNote(n)}>
                      <span className={`mt-0.5 w-4 h-4 rounded border grid place-items-center text-[10px] ${n.done_at ? "bg-[#137a50] border-[#137a50] text-white" : "border-line hover:border-deep"}`}>{n.done_at ? "✓" : ""}</span>
                    </button>
                    <span className="text-xs font-semibold w-24 shrink-0 tabular-nums">
                      {/* التاريخ في bdi باتجاه يساري: «متأخرة · 2026-09-28» كان ينقلب ترتيبه عند الالتفاف */}
                      {n.due_date ? (
                        <span className={late ? "text-late" : soon ? "text-[#9A4B00]" : "text-[#8a5a11]"}>
                          {late ? "متأخرة · " : soon ? "اليوم · " : ""}<span className="whitespace-nowrap">{arDate(n.due_date)}</span>
                        </span>
                      ) : <span className="text-muted"><span className="whitespace-nowrap">{arDate(n.note_date)}</span></span>}
                    </span>
                    <span className={`flex-1 text-[#33413d] ${n.done_at ? "line-through" : ""}`}>
                      {n.kind && n.kind !== "other" && <span className="me-1">{NOTE_KINDS[n.kind]?.icon}</span>}
                      {n.text}
                    </span>
                    {/* كان «حذف» نصًّا صغيرًا يحذف بنقرة بلا سؤال — ملاصق للنص فيُلمس خطأً (30 سبتمبر 2026) */}
                    <button className="text-muted hover:text-late text-xs min-h-[44px] min-w-[44px] -my-2.5 px-2 shrink-0"
                      aria-label={`حذف الملاحظة: ${n.text.slice(0, 40)}`}
                      onClick={async () => { if ((await wqConfirm(`حذف هذه الملاحظة نهائيًّا؟\n\n«${n.text.slice(0, 120)}»`))) deleteNote(n.id); }}>حذف</button>
                  </div>
                );
              };
              return (
                <>
                  {open.length > 0 && (
                    <div className="mb-3">
                      <div className="text-xs font-bold text-deep mb-1">
                        مهام مفتوحة ({open.length})
                        {open.filter((n) => String(n.due_date) < t0).length > 0 &&
                          <span className="text-late font-normal"> · {open.filter((n) => String(n.due_date) < t0).length} متأخرة</span>}
                      </div>
                      {open.map(row)}
                    </div>
                  )}
                  {rest.length > 0 && (
                    <>
                      {open.length > 0 && <div className="text-xs font-bold text-muted mt-3 mb-1">السجل</div>}
                      {rest.map(row)}
                    </>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </div>

      {/* عرض شرطي مقصود: النموذج يُفكَّك عند الإغلاق فتُمحى حقوله.
          كان يبقى مركَّبًا ويكتفي بإخفاء نفسه، فتبقى بيانات آخر إدخال ظاهرة
          في المرة التالية — لأن useState لا يُعاد تشغيله إلا عند التركيب. */}
      {modal?.kind === "newProp" && (
        <PropertyModal selfMode={selfMode} open orgName={orgName} officeVat={issuer?.vat_number || null} ownerNames={ownerNames} officeSoon={officeSoon} officeImminent={officeImminent} officeExpiring={officeExpiring} onClose={() => setModal(null)} onSubmit={(d) => saveProperty(d)} />
      )}
      {modal?.kind === "editProp" && active && (
        <PropertyModal selfMode={selfMode} open initial={{ ...active, vat_enabled: (active as any).vat_enabled_setting ?? active.vat_enabled } as Property} orgName={orgName} officeVat={issuer?.vat_number || null} ownerNames={ownerNames} officeSoon={officeSoon} officeImminent={officeImminent} officeExpiring={officeExpiring}
          onClose={() => setModal(null)} onSubmit={(d) => saveProperty(d, active.id)} onDelete={deleteProperty} onArchive={demo ? undefined : archiveProperty} />
      )}
      {setupOpen && <SetupRequestModal db={db} demo={demo} defaultPhone={issuer?.billing_phone || null} onClose={() => setSetupOpen(false)} />}
      {ejarOpen && active && (
        <EjarNumbersModal propertyName={active.name} unitWord={ul} supabase={supabase}
          tenants={missingContractNos(active.tenants || []) as any}
          allTenants={items.flatMap((x) => x.tenants || []) as any}
          notify={notify}
          onSaved={(id, no) => setItems((prev) => prev.map((x) => ({ ...x, tenants: (x.tenants || []).map((t) => (t.id === id ? { ...t, contract_no: no } : t)) })))}
          onClose={() => setEjarOpen(false)} />
      )}
      {modal?.kind === "afterProp" && active && active.id === modal.id && (
        <AfterPropModal propertyName={active.name} unitWord={ul} demo={demo}
          onAddUnit={() => setModal({ kind: "tenant" })}
          onBulk={async (n, start, rent, prefix) => { const ok = await bulkVacant(n, start, rent, prefix); if (ok) setModal(null); }}
          onClose={() => setModal(null)} />
      )}
      {modal?.kind === "tenant" && (
        <TenantModal open initial={editing} unitWord={ul} error={saveErr} saving={saving} vatEnabled={!!active?.vat_enabled} property={active} payInfo={editPayInfo}
          onClose={() => setModal(null)} onSubmit={(d) => saveTenant(d, editing?.id)} />
      )}

      {quoteOpen && active && (
        <QuoteModal property={active} unitWord={ul} issuer={issuer || {}} onClose={() => setQuoteOpen(false)} />
      )}

      {ownerStmtOpen && <OwnerStatementModal properties={[...items, ...(archivedFull || [])]} issuer={issuer} db={db} onClose={() => setOwnerStmtOpen(false)} />}
      {logOpen && <ActivityLog properties={[...items, ...(archivedFull || [])]} db={db} tenant={logFor} financial={may("view_financials")} issuer={issuer} onClose={() => setLogOpen(false)} />}
      {choiceEl}
      {/* الصفحة العامة ترسم دليلها بنفسها — لا نكرّره هنا */}
      {dueOpen && <DueListModal properties={items as any} issuer={issuer} db={db} onClose={() => setDueOpen(false)} />}
      {collOpen && <CollectionStatementModal properties={[...items, ...(archivedFull || [])] as any /* كاملة: نسبة الأتعاب وإعدادات الضريبة تحدّد صافي المالك */} issuer={issuer} db={db} onClose={() => setCollOpen(false)} />}
      {debtOpen && <DebtFollowUp properties={items.map((p) => ({ id: p.id, name: p.name }))} orgName={orgName} db={db} officeVat={officeVatNo} onClose={() => setDebtOpen(false)} />}
      {invoicesFor && active && <UnitInvoicesModal tenant={invoicesFor} property={active} issuer={issuer} db={db}
        canIssue={may("issue_invoices")} onClose={() => setInvoicesFor(null)} />}
      {docsOpen && active && <PropertyDocsModal property={{ id: active.id, name: active.name }} canEdit={may("edit_tenants")} selfManaged={selfMode}
        demo={demo || !!(active as any)?.is_demo} db={supabase} onClose={() => setDocsOpen(false)}
        onCount={(n) => { const pid = active.id; setDocCounts((m) => (m[pid] === n ? m : { ...m, [pid]: n })); }} />}
      {filesFor && <TenantFilesModal tenant={filesFor} propertyName={active?.name} canEdit={may("edit_tenants")} demo={demo || !!(active as any)?.is_demo} onClose={() => setFilesFor(null)} />}
      {hasDemo && !demo && <DemoGuide onEvent={onGuideEvent} />}
      {stmtOpen && active && <PropertyStatementModal propertyName={active.name} onClose={() => setStmtOpen(false)} onIssue={openPropertyStatement} />}

      {reporting && active && (
        <OwnerReportModal property={active} unitWord={ul} issuer={issuer || {}} db={db} canFee={may("issue_invoices")} onClose={() => setReporting(false)} />
      )}
      {expensesOpen && active && (
        <ExpensesModal propertyId={active.id} propertyName={active.name} unitWord={ul} db={db}
          issuer={issuer} propertyType={active.property_type} ownerName={active.owner_name}
          payeeHints={[...(active.tenants || []).filter((x) => !isVacant(x) && x.name).map((x) => String(x.name)), ...(active.owner_name ? [String(active.owner_name)] : [])]}
          onClose={() => { setExpensesOpen(false); setExpKey((k) => k + 1); }} />
      )}
      {trustFor && active && (
        <TrustLedgerModal propertyId={active.id} propertyName={active.name} propertyType={active.property_type}
          tenants={(active.tenants || []).filter((x) => !x.covered_by).map((x) => ({ id: x.id, name: x.name, unit: x.unit, unit_type: (x as any).unit_type, deposit_amount: x.deposit_amount, vacant: isVacant(x), contract_start: x.contract_start }))}
          meters={active.meters} issuer={issuer} db={db} focusTenantId={trustFor.tenantId}
          canIn={may("record_payments")} canOut={may("manage_expenses")} canDelete={may("undo_actions")}
          onClose={() => setTrustFor(null)} />
      )}
      {ownerLinkOpen && active && (
        <OwnerLinkModal propertyId={active.id} propertyName={active.name} ownerName={active.owner_name} db={db} demo={demo}
          properties={items.map((p) => ({ id: p.id, name: p.name, owner_name: (p as any).owner_name }))}
          onClose={() => setOwnerLinkOpen(false)} />
      )}

      {schedule && <ScheduleModal tenant={schedule} unitWord={ul} onClose={() => setSchedule(null)} />}
      {why && active && (() => { const st = contractState(why, { graceDays: Number(active.grace_days) || 0, ...windowsOf(active) }); return (
        <WhyAmountModal tenant={why} st={st} unitWord={ul} db={supabase} graceDays={Number(active.grace_days) || 0}
          vatTotal={dueWithVat(st, why, active)} onClose={() => setWhy(null)}
          onPay={canCollect && !isVacant(why) ? () => { setWhy(null); setPaying(why); } : undefined}
          onHistory={() => { const x = why; setWhy(null); openHistory(x); }}
          onEdit={may("edit_tenants") ? () => { const x = why; setWhy(null); setModal({ kind: "tenant", id: x.id }); } : undefined}
          onRenew={needsRenewal(why) && may("renew_contracts") ? () => { const x = why; setWhy(null); askRenew(x); } : undefined}
          onSchedule={() => { const x = why; setWhy(null); setSchedule(x); }} />
      ); })()}
      {/* خارج «اليوم»: على الجوال قد يكون مطويًّا فتختفي النافذة معه */}
      {endedOpen && (
        <Shell onClose={() => setEndedOpen(false)}>
          <h3 className="font-display font-bold text-deep text-lg mb-1">انتهى العقد، وش صار؟</h3>
          <p className="text-sm text-muted mb-3 leading-relaxed">وثيق يوقف حساب الإيجار عند نهاية العقد. جاوب على كل واحد ليكمل الحساب صحيحًا.</p>
          <EndedContracts canRenew={may("renew_contracts")} canMoveOut={may("move_out")}
            rows={endedRows.map((r) => ({ t: r.t, st: r.st, title: unitTitle(ul, r.t.unit, "plain"), vat: unitVat(r.t, active), stateOpts: grace, dueOf: (st: any, t: any) => dueWithVat(st, t, active) }))}
            onSame={(t, o) => doRenew(t, o)}
            onOther={(t) => { setEndedOpen(false); setRenewing(t); }}
            onOut={(t) => { setEndedOpen(false); setTurnover(t); }}
            onLater={(t) => { const d = new Date(today() + "T12:00:00"); d.setDate(d.getDate() + 7); snoozeTenant(`end:${t.id}`, d.toISOString().slice(0, 10));
              notify("ok", `تمام، نسألك عن ${t.name} بعد أسبوع.`, () => snoozeTenant(`end:${t.id}`, null)); }} />
          <button type="button" className="btn btn-ghost w-full justify-center mt-4" onClick={() => setEndedOpen(false)}>إغلاق</button>
        </Shell>
      )}
      {renewing && <RenewModal key={renewing.id} tenant={renewing} unitWord={ul} onClose={() => setRenewing(null)} onRenew={(o) => doRenew(renewing, o)} />}
      {enforcing && <EnforcementModal tenant={enforcing} unitWord={ul}
        onClose={() => setEnforcing(null)}
        onSubmit={async (no, order) => {   /* تُغلق بعد نجاح الحفظ — كانت تُغلق فورًا فيضيع ما كُتب إن فشل */
          if (await patchTenant(enforcing.id, { litigation: true, enforcement_no: no || null, enforcement_order: order || null })) setEnforcing(null); }} />}
      {ejarTxOpen && (
        <EjarTransfers db={supabase} officeUserId={ejarOffice} unitWord={ul}
          properties={items.map((p) => ({ id: p.id, name: p.name, tenants: p.tenants.filter((x) => !x.covered_by).map((x) => ({ id: x.id, name: x.name, unit: x.unit, contract_no: x.contract_no, status: x.status })) }))}
          canAct={may("record_payments") && may("view_financials")}
          onClose={() => setEjarTxOpen(false)} onRecord={startEjarPayment} onChanged={() => void loadEjarWaiting()}
          notify={(k, m, undo) => notify(k, m, undo)} />
      )}
      {paying && <PaymentModal tenant={paying} unitWord={ul} onClose={() => { setPaying(null); setPayInit(null); setPayClaim(null); ejarRef.current = null; }}
        st={contractState(paying, { graceDays: Number(active?.grace_days) || 0, ...windowsOf(active) })}
        recent={payRecent} vat={active ? unitVat(paying, active) : null} init={payInit}
        allowCarried={!payClaim}
        onSubmit={(amt, method, note, paidOn, reference, guarded, carriedAmt, receivedBy) => {
          const t = paying;
          /* (v140) رسالة إيجار: تُربط بالدفعة بعد نجاح حفظها، وبتاريخ السداد المكتوب في النافذة */
          const ej = ejarRef.current ? { ...ejarRef.current, paidOn: paidOn || ejarRef.current.paidOn } : null; ejarRef.current = null;
          if (payClaim) approveClaimPayment(t, payClaim, amt, method, note, paidOn, reference, receivedBy);
          else if (carriedAmt && carriedAmt > 0) {
            /* الدين أولًا ثم الأقساط — وإن فشل الدين لا نسجّل الباقي فيُعاد المبلغ كاملًا مرتين */
            void (async () => {
              const ok = await recordCarried(t, carriedAmt, method, paidOn, reference, receivedBy);
              if (ok && amt > 0) { const id = await recordPayment(t, amt, method, note, paidOn, reference, guarded, receivedBy); if (id) await linkEjar(ej, id); }
              else if (ok) await linkEjar(ej, null);
            })();
          }
          else void recordPayment(t, amt, method, note, paidOn, reference, guarded, receivedBy).then((id) => { if (id) void linkEjar(ej, id); });
          setPaying(null); setPayInit(null); setPayClaim(null); }} />}
      {tenantLinkFor && active && (
        <TenantLinkModal tenant={tenantLinkFor} propertyName={active.name} unitWord={ul}
          orgName={(issuer as any)?.billing_name || orgName || null} db={supabase} demo={demo}
          onClose={() => setTenantLinkFor(null)} />
      )}
      {renewAsk && (() => {
        const end = contractState(renewAsk).endDate;
        return (
          <Shell onClose={() => setRenewAsk(null)}>
            <div role="alertdialog" aria-labelledby="renew-early-h">
              <h3 id="renew-early-h" className="font-display font-bold text-deep text-lg mb-2">التجديد قبل موعده</h3>
              <p className="text-sm leading-relaxed text-[#33413d]">
                العقد ينتهي <b>{end ? `${hijriText(end)} (${gregorianAr(end)})` : "—"}</b>. التجديد الآن يبدأ مدة جديدة ويصفّر عدّاد الدفعات. هل تقصد تعديل بيانات العقد؟
              </p>
              <p className="text-xs text-muted mt-2">{renewAsk.name} — {unitTitle(ul, renewAsk.unit, "plain")}</p>
              <div className="flex gap-2 mt-5">
                {may("edit_tenants") && <button type="button" className="btn btn-gold flex-1 justify-center" autoFocus
                  onClick={() => { const t = renewAsk; setRenewAsk(null); setModal({ kind: "tenant", id: t.id }); }}>تعديل البيانات</button>}
                <button type="button" className="btn btn-ghost flex-1 justify-center"
                  onClick={() => { const t = renewAsk; renewAcked.current = t.id; setRenewAsk(null); setRenewing(t); }}>متابعة التجديد</button>
              </div>
            </div>
          </Shell>
        );
      })()}
      {turnover && <TurnoverModal key={turnover.id} tenant={turnover} unitWord={ul} onClose={() => setTurnover(null)}
        vat={active ? { enabled: unitVatApplies(turnover, active), rate: Number(active.vat_rate) || 15, inclusive: active.vat_inclusive !== false } : undefined}
        onSubmit={(d) => saveTurnover(turnover, d)} />}
      {history && <HistoryModal data={history} unitWord={ul} db={db} canEdit={may("undo_actions")} onChanged={() => { setInboxKey((k) => k + 1); router.refresh(); }} onClose={() => setHistory(null)}
        onReceipt={(r) => { void openReceipt(history.tenant, r.id); }} onReceiptWa={may("send_reminders") && history.tenant.phone ? (r) => { void sendReceiptWa(history.tenant, r); } : undefined} />}
      {remindAll && <RemindAllModal rows={lateRows} unitWord={ul} linkOf={remindLink} demo={demo} dueOf={(r) => dueWithVat(r.st, r.t, active)}
        onClose={() => setRemindAll(false)} />}
      {doc && <DocModal doc={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}

/** بطاقة إحصاء — قابلة للنقر للتصفية */
/** بطاقة KPI — أيقونة ولون دلالي لقراءة بصرية خاطفة */
const KPI: Record<string, { ring: string; icon: string; val: string; bold?: boolean }> = {
  income:   { ring: "bg-[#E6F4EC] text-[#137a50]", icon: "text-[#137a50]", val: "text-paid" },
  overdue:  { ring: "bg-[#FBE9E7] text-[#a5322c]", icon: "text-[#a5322c]", val: "text-late", bold: true },
  soon:     { ring: "bg-[#FBF1DF] text-[#8a5a11]", icon: "text-[#8a5a11]", val: "text-[#8a5a11]" },
  expiring: { ring: "bg-[#F1EBFC] text-[#5B21B6]", icon: "text-[#5B21B6]", val: "text-[#5B21B6]" },
  plain:    { ring: "bg-paper2 text-deep",          icon: "text-deep",      val: "text-deep" },
};

function Stat({ v, l, kpi = "plain", icon, onClick, active }: {
  v: string; l: string; kpi?: keyof typeof KPI | string; icon?: string; onClick?: () => void; active?: boolean;
}) {
  const k = KPI[kpi] || KPI.plain;
  const base = `bg-white border rounded-xl p-4 shadow-sm text-right w-full transition ${active ? "border-gold ring-1 ring-goldSoft" : "border-line"}`;
  const inner = (
    <>
      <div className="flex items-center gap-2 mb-1.5 min-w-0">
        {icon && <span className={`w-7 h-7 rounded-lg grid place-items-center text-sm font-bold shrink-0 ${k.ring}`}>{icon}</span>}
        <div className={`font-display leading-none min-w-0 truncate ${k.val} ${k.bold ? "font-extrabold" : "font-bold"} ${String(v).length > 8 ? "text-lg" : String(v).length > 6 ? "text-xl" : "text-2xl"}`}
          title={String(v)}>{v}</div>
      </div>
      <div className="text-sm text-muted">{l}</div>
    </>
  );
  if (!onClick) return <div className={base}>{inner}</div>;
  return <button type="button" onClick={onClick} className={`${base} hover:border-goldSoft cursor-pointer`}>{inner}</button>;
}

/** زر إجراء سريع أيقوني */
/**
 * ⚡ سطر عداد الكهرباء في خانة الوحدة (طلب مكتب، 6 أكتوبر 2026): رقم الحساب
 * ظاهرًا، وزرّ إشعار المستأجر بتسجيله باسمه، وتاريخ آخر إشعار — الإثبات أنه بُلِّغ.
 */
/** الإشعار يخصّ المستأجر الحالي وعداده؟ (السجلات قبل v74b بلا اسم تُقبل) */
function meterNoticeValid(t: Tenant): boolean {
  if (!t.elec_notice_at) return false;
  const nm = t.elec_notice_name, ac = t.elec_notice_account;
  if (nm != null && nm !== String(t.name || "").trim()) return false;
  if (ac != null && ac !== String(t.elec_account || "").trim()) return false;
  return true;
}
function MeterLine({ t, onSend }: { t: Tenant; onSend?: () => void }) {
  const acc = String(t.elec_account || "").trim();
  if (!acc) return null;
  const sent = meterNoticeValid(t) ? String(t.elec_notice_at).slice(0, 10) : null;
  return (
    <div className="text-[11px] text-muted mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span>⚡ عداد <bdi dir="ltr" className="tabular-nums">{acc}</bdi></span>
      {sent
        ? <span className="text-[#137a50]">· أُشعر بالتسجيل {arDate(sent)}{Number(t.elec_notice_count) === 2 ? " (مرتان)" : Number(t.elec_notice_count) > 2 ? ` (${t.elec_notice_count} مرات)` : ""}</span>
        : <><span className="text-[#9A4B00] hidden sm:inline">لم يُرسَل طلب نقله</span>
            <span className="sm:hidden inline-block w-2 h-2 rounded-full bg-[#C2760C]" role="img" aria-label="لم يُرسَل طلب نقل العداد" title="لم يُرسَل طلب نقل العداد" /></>}
      {onSend && (
        <button type="button" className="underline text-deep font-semibold hover:text-gold max-sm:!hidden" onClick={onSend}
          title="رسالة واتساب للمستأجر برقم الحساب وطلب تسجيل العداد باسمه لدى شركة الكهرباء">
          {sent ? "أعد الإشعار" : "أرسل إشعار التسجيل"}
        </button>
      )}
    </div>
  );
}

function QuickBtn({ children, title, cls, onClick }: { children: React.ReactNode; title: string; cls: string; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      className={`btn wq-quick ${cls} text-xs px-2.5`}>{children}</button>
  );
}

/** نافذة تسجيل مبلغ مستلم — كامل أو جزئي */
/** (v107) من استلم المبلغ: المكتب أو المالك مباشرة */
type ReceivedBy = "office" | "owner";
const METHODS: { v: string; l: string }[] = [
  { v: "transfer", l: "تحويل بنكي" },
  /* منصة إيجار (طلب مكتب، 7 أكتوبر 2026): المستأجر يسدّد عبر «إيجار» والمبلغ يصل بعدها — تظهر باسمها في الكشوف والتقارير */
  { v: "ejar", l: "منصة إيجار" },
  { v: "cash", l: "نقدًا" },
  { v: "pos", l: "شبكة" }, { v: "cheque", l: "شيك" }, { v: "other", l: "أخرى" },
];
export const methodLabel = (v?: string | null) => METHODS.find((m) => m.v === v)?.l || (v === "card" ? "بطاقة" : "أخرى");

/** تذييل لاصق أسفل نافذة Shell (حشوتها p-6): يبقى زر الحفظ ظاهرًا في نموذج طويل */
const PAY_FOOT = "sticky -bottom-6 z-10 -mx-6 px-6 pt-3 pb-6 -mb-6 mt-5 bg-white border-t border-line";

function PaymentModal({ tenant, unitWord, onClose, onSubmit, st, recent = null, vat = null, init = null, allowCarried = true }: {
  tenant: Tenant; unitWord: string; onClose: () => void;
  /** حالة العقد — لتقول المعاينة على أي دفعة يقع المبلغ (30 سبتمبر 2026) */
  st?: ReturnType<typeof contractState>;
  /** (جولة 4) دفعات المستأجر الأخيرة — لحارس «دفعة مشابهة» */
  recent?: any[] | null;
  /** ضريبة الوحدة — لعرض المتبقي شاملًا الضريبة حين تكون مضافة */
  vat?: any;
  /** مبلغ مقترح وسبب حين حوّل زرّ ✔ إلى هنا */
  init?: { amount: number; why: string; paidOn?: string; reference?: string | null; method?: string; note?: string } | null;
  /** يُعرض خيار «يُحسب على الدين المرحَّل» — لا في اعتماد بلاغ حوالة المستأجر */
  allowCarried?: boolean;
  /** amount = ما يُسجَّل على الأقساط (قد يكون 0)، carried = ما يُسجَّل سدادًا للدين المرحَّل */
  onSubmit: (amount: number, method: string, note?: string, paidOn?: string, reference?: string, guarded?: boolean, carried?: number, receivedBy?: ReceivedBy) => void;
}) {
  const rent = Number(tenant.rent_amount) || 0;
  const already = Number(tenant.partial_amount) || 0;
  const remaining = Math.max(0, (rent > 0 ? installmentAt(tenant as any, Number(tenant.paid_periods) || 0) : 0) - already);   // (v101) القسط الأخير بقيمته
  /* (جولة 4) المتبقي من قيمة العقد كله بوحدة التسجيل — حادثة 8,299 بدل 1,700 على عقد 10,000 */
  const rem = contractRemaining(tenant, vat);
  /* عقد مسدَّد بالكامل: لا نقترح مبلغًا — كان الحقل يُملأ بدفعة كاملة لا وجود لها */
  const [amount, setAmount] = useState<string>(init?.amount ? String(init.amount) : rem.remaining <= 0 ? "" : String(Math.min(remaining || rent, rem.remaining)));
  /* المبلغ المقترح عند الفتح — «الدين المرحَّل» يستبدله بالدين ما لم يكتب المكتب مبلغه بنفسه */
  const [suggested] = useState<string>(amount);
  const [ask, setAsk] = useState<null | { kind: "excess" | "dup" | "early" | "future" | "odd"; text: string; sug?: number }>(null);
  const [acked, setAcked] = useState<{ excess?: string; dup?: string; early?: string; future?: string; odd?: string }>({});
  const [method, setMethod] = useState(init?.method || "transfer");
  /* (v107 — طلب مكتب الأولى 3 ديسمبر) المستأجر حوّل للمالك مباشرة: القسط مسدَّد، لكن المال لم يدخل المكتب */
  const [receivedBy, setReceivedBy] = useState<ReceivedBy>("office");
  const [note, setNote] = useState(init?.note || "");
  /* تاريخ وصول المال ومرجع الحوالة — أساس مطابقة كشف البنك */
  const [paidOn, setPaidOn] = useState(init?.paidOn || today());
  const [reference, setReference] = useState(init?.reference || "");
  const entered = Number(amount) || 0;
  /* (11 أكتوبر 2026) على المستأجر دين مرحَّل ⇒ يختار المكتب صراحةً على ماذا يُحسب المبلغ.
     لا تلقائي: بعضهم يدفع إيجار الشهر ويقسّط الدين القديم على حدة. */
  const carriedDebt = allowCarried ? Math.max(0, Math.round((Number((tenant as any).carried_debt) || 0) * 100) / 100) : 0;
  const [target, setTarget] = useState<"" | "rent" | "carried" | "both">("");
  const tgt = carriedDebt > 0 ? target : "rent";
  const toCarried = tgt === "carried" ? entered : tgt === "both" ? Math.min(entered, carriedDebt) : 0;
  const carriedOver = tgt === "carried" && entered > carriedDebt + 0.005;
  /** ما يذهب للأقساط — كل حسابات المعاينة والحرّاس عليه */
  const amt = tgt === "carried" ? 0 : Math.round((entered - toCarried) * 100) / 100;
  const pool = already + amt;
  /* (v101) المعاينة بنفس تقسيم القاعدة — القسط الأخير المختلف يُحترم */
  const _ap = applyPayment({ ...(tenant as any), rent_amount: rent, partial_amount: already }, amt);
  const completed = rent > 0 ? _ap.completed : 0;
  const leftover = rent > 0 ? _ap.partial_amount : 0;
  /* المبلغ يقع على أقدم دفعة غير مسدَّدة أولًا — كانت المعاينة تقول «ستكتمل دفعة»
     و«جزئي على الدفعة التالية» كأن المستأجر منتظم، وعليه ثلاث متأخرة. */
  const lateN = Math.max(0, Number(st?.unpaid) || 0);
  const lateDue = Math.max(0, Number(st?.amountDue) || 0);
  /** الحارسان بالترتيب: يزيد على المتبقي ← يشبه دفعة قريبة؛ كل تأكيد مرتبط بالمبلغ والتاريخ نفسيهما */
  /* (5 ديسمبر 2026 — التقييم التاسع) ما ترفضه القاعدة يُقال هنا قبل التسجيل — كان «سجّلها على أي حال»
     لتاريخ بعد شهرين، أو مبلغ 999,999,999، ينتهي برسالة خطأ بعد التأكيد. والصفر والسالب كانا بلا تفسير. */
  const tomorrowIso = (() => { const d = new Date(today() + "T12:00:00"); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();
  const hardErr = String(amount).trim() !== "" && entered === 0 ? "اكتب مبلغًا أكبر من صفر."
    : entered < 0 ? "المبلغ لا يكون سالبًا — لتصحيح دفعة مسجّلة استعمل «سجل المدفوعات وتصحيحها» من ⋯."
    : entered > 10_000_000 ? "المبلغ أكبر من المعقول (الحد 10,000,000 ريال) — راجع الرقم."
    : /^\d{4}-\d{2}-\d{2}$/.test(String(paidOn)) && String(paidOn) > tomorrowIso ? `تاريخ السداد (${arDate(String(paidOn))}) بعد الغد — اكتب يوم وصول المال فعلًا؛ لا تُسجَّل دفعة بتاريخ لم يأتِ.`
    : "";
  function submit(ok: { excess?: string; dup?: string; early?: string; future?: string; odd?: string }) {
    if (!entered || !tgt || carriedOver || hardErr) return;
    const key = `${amt}|${paidOn}`;
    /* (20 أكتوبر 2026) تاريخ بعد اليوم: غالبًا خطأ إدخال (سنة أو شهر) — الدفعة تدخل محصَّل
       شهر لم يأتِ وتغيب عن تقرير هذا الشهر وكشف البنك. */
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(paidOn)) && String(paidOn) > today() && ok.future !== key) {
      setAsk({ kind: "future", text: `تاريخ السداد (${arDate(String(paidOn))}) بعد اليوم. المبلغ سيُحسب في محصَّل ذلك الشهر لا هذا الشهر. متأكد من التاريخ؟` });
      return;
    }
    if (!amt) { onSubmit(0, method, note.trim() || undefined, paidOn, reference.trim() || undefined, true, toCarried, receivedBy); return; }
    /* (20 أكتوبر 2026) تاريخ سداد قبل بداية العقد في وثيق بأكثر من شهر: الدفعة تُحسب
       سدادًا للدفعة المستحقة التالية لا لمدة قديمة، فيظهر المستأجر مسدِّدًا مقدّمًا وهو
       ليس كذلك (حالة مكتب «بداية جديدة» أراد إدخال دفعات ما قبل وثيق). الشهر هامش
       لمن يدفع مبكرًا قبل أول استحقاق — وهذا طبيعي ولا يُسأل عنه. */
    const startIso = String(tenant.contract_start || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(startIso) && /^\d{4}-\d{2}-\d{2}$/.test(String(paidOn))
      && (Date.parse(startIso) - Date.parse(String(paidOn))) / 86400000 > 31 && ok.early !== key) {
      setAsk({ kind: "early", text: `تاريخ السداد (${arDate(String(paidOn))}) قبل بداية العقد في وثيق (${arDate(startIso)}). `
        + `المبلغ سيُحسب على أقدم دفعة غير مسدَّدة في العقد الحالي — لا على مدة قبل بدايته — فقد يظهر المستأجر مسدِّدًا وهو ليس كذلك. `
        + `إن كانت دفعة قديمة: عدّل «بداية العقد» أولًا من ⋯ ← تعديل البيانات، أو أبقها في دفترك.` });
      return;
    }
    const over = excessOverRemaining(amt, rem.remaining);
    if (over > 0 && ok.excess !== key) {
      /* (F3) «مضافة فوق الإيجار»: المبلغ = المتبقي شاملًا الضريبة (±1) ⇒ غالبًا أُدخل شاملًا والتسجيل بدونها */
      const slip = vatInclusiveSlip(amt, rem.remaining, vat);
      setAsk({ kind: "excess", text: slip !== null
        ? `يبدو أنك أدخلت المبلغ شاملًا الضريبة — المتبقي بدون الضريبة ${sar(slip)}`
        : amt >= 10 * Math.max(rem.remaining, rent, 1)
          /* (التقييم العاشر) 500,000 على عقد باقيه 36,000: غالبًا صفر زائد */
          ? `المبلغ ${sar(amt)} أكبر بكثير من المتبقي من العقد كله (${sar(Math.max(0, rem.remaining))}) — هل زِدت صفرًا؟ راجع الأصفار قبل التسجيل.`
          : `المبلغ يزيد على المتبقي من العقد (${sar(Math.max(0, rem.remaining))}) بـ${sar(over)} — متأكد؟` });
      return;
    }
    const near = nearDuplicatePayment(amt, paidOn, recent || []);
    if (near && ok.dup !== key) {
      setAsk({ kind: "dup", text: `يشبه دفعة ${sar(Number(near.amount))} بتاريخ ${arDate(String(near.paid_on).slice(0, 10))} — دفعة جديدة فعلًا؟` });
      return;
    }
    /* (13 ديسمبر 2026) مبلغ قريب من المتوقَّع وليس هو — «909» بدل «900» بقي شهرين فرقًا لا يفهمه المكتب */
    const sug = tgt === "rent" ? nearMissAmount(amt, { installment: installmentAt(tenant as any, Number(tenant.paid_periods) || 0) || rent, partialPaid: already, vat }) : null;
    if (sug !== null && ok.odd !== key) {
      setAsk({ kind: "odd", sug, text: `المبلغ ${sar(amt)} قريب من ${sar(sug)} وليس مثله — ${amt > sug ? "زيادة" : "نقص"} ${sar(Math.abs(amt - sug))} ريال. خطأ في الكتابة؟` });
      return;
    }
    /* (F2) covered = قائمة الدفعات القريبة مكتملة لتاريخ هذا السداد: قُرئت بلا خطأ، وإمّا أقل من سقف
       القراءة (60) أو التاريخ لا يسبق أقدم دفعة فيها. عندها فقط لا يعيد recordPayment سؤال «اليوم نفسه». */
    const covered = recentCovers(recent, paidOn, 60);
    onSubmit(amt, method, note.trim() || undefined, paidOn, reference.trim() || undefined, covered, toCarried || undefined, receivedBy);
  }

  /* (التقييم العاشر) Enter في حقل يسجّل الدفعة — بنفس الشروط والأسئلة (لا في القوائم ولا الملاحظة متعددة الأسطر) */
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || (e.nativeEvent as any).isComposing) return;
    const t = e.target as HTMLElement;
    if (t.tagName !== "INPUT" || ["checkbox", "radio", "button", "submit"].includes((t as HTMLInputElement).type)) return;
    e.preventDefault();
    if (ask || !entered || !tgt || carriedOver || hardErr) return;
    submit(acked);
  };
  return (
    <Shell onClose={onClose}>
      <div onKeyDown={onEnter}>
      <h3 id="pay-title" className="font-display font-bold text-deep text-xl mb-1">💰 تسجيل دفعة</h3>
      <p className="text-sm text-muted mb-4">{tenant.name} · {unitTitle(unitWord, tenant.unit, "plain")}</p>

      <div className="bg-paper2 border border-line rounded-xl p-3 mb-4 text-sm">
        <div className="flex justify-between"><span className="text-muted">دفعة الإيجار</span><b className="tabular-nums">{sar(rent)} ريال</b></div>
        {already > 0 && (
          <div className="flex justify-between mt-1"><span className="text-muted">مدفوع جزئيًّا سابقًا</span>
            <b className="tabular-nums text-[#9A5B00]">{sar(already)} ريال</b></div>
        )}
        {lateN > 0 && (
          <div className="flex justify-between mt-1"><span className="text-muted">متأخر الآن: {countAr(lateN, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}</span>
            <b className="tabular-nums text-late">{sar(lateDue)} ريال</b></div>
        )}
      </div>

      <div className={`flex justify-between text-sm rounded-xl px-3 py-2 mb-3 border ${rem.remaining < 0 ? "bg-[#FBE9E7] border-[#F5C6C2] text-[#8f2b26]" : "bg-white border-line"}`} data-testid="contract-remaining">
        <span className="text-muted">المتبقي من العقد</span>
        <b className="tabular-nums">{rem.remaining < 0 ? <>مدفوع زيادةً <bdi dir="ltr">{sar(-rem.remaining)}</bdi></> : <>{sar(rem.remaining)} ريال</>}
          {rem.remaining > 0 && rem.remainingWithVat !== rem.remaining ? <span className="text-xs text-muted font-normal"> (شاملًا الضريبة {sar(rem.remainingWithVat)})</span> : null}</b>
      </div>
      {init?.why && <div className="text-xs rounded-lg border border-[#EBD9AA] bg-[#FDF0DC] text-[#7A4800] p-2.5 mb-3">راجع قبل التسجيل: {init.why}.</div>}
      {/* (20 أكتوبر 2026) اعتماد بلاغ حوالة لا يعرض خيار الدين المرحَّل — فيذهب المبلغ كله للأقساط
          وقد يكون المستأجر حوّله سدادًا للدين القديم (حادثة 11 أكتوبر بطريق آخر). */}
      {!allowCarried && (Number((tenant as any).carried_debt) || 0) > 0 && (
        <div className="text-xs rounded-lg border border-[#F5C6C2] bg-[#FBE9E7] text-[#8f2b26] p-2.5 mb-3">
          على المستأجر متأخرات سابقة {sar(Number((tenant as any).carried_debt) || 0)} ريال، وهذا الاعتماد يحسب المبلغ كله على أقساط العقد الحالي.
          إن كانت الحوالة سدادًا للدين القديم: ألغِ هنا، وسجّلها من «💰 تسجيل دفعة» واختر «الدين المرحَّل».
        </div>
      )}

      {carriedDebt > 0 && (
        <div className="rounded-xl border border-[#F5CFA0] bg-[#FDECD2] p-3 mb-3 text-sm" data-testid="carried-choice">
          <div className="font-semibold text-[#9A4B00] mb-2">على المستأجر متأخرات سابقة {sar(carriedDebt)} ريال — المبلغ يُحسب على:</div>
          {([["rent", "أقساط العقد الحالي"], ["carried", "المتأخرات السابقة"], ["both", "الاثنين — الدين أولًا والباقي للأقساط"]] as const).map(([v, l]) => (
            <label key={v} className="flex items-center gap-2 py-0.5 cursor-pointer">
              <input type="radio" name="payTarget" className="w-4 h-4" checked={target === v}
                onChange={() => { setTarget(v); setAsk(null); if (v === "carried" && (amount === "" || amount === suggested)) setAmount(String(carriedDebt)); }} />
              <span>{l}</span>
            </label>
          ))}
        </div>
      )}

      <Field label="المبلغ المستلم (ريال)">
        <input className="fld" type="number" autoFocus value={amount} onChange={(e) => { setAmount(e.target.value); setAsk(null); }} />
      </Field>
      <div className="flex gap-2 mt-2 flex-wrap">
        {remaining > 0 && remaining !== rent && (
          <button className="btn btn-ghost text-xs" onClick={() => setAmount(String(remaining))}>إكمال الدفعة ({sar(remaining)})</button>
        )}
        <button className="btn btn-ghost text-xs" onClick={() => setAmount(String(rent))}>دفعة كاملة ({sar(rent)})</button>
        {lateN > 1 && lateDue > 0 && <button className="btn btn-ghost text-xs" onClick={() => setAmount(String(lateDue))}>كل المتأخر ({sar(lateDue)}{vat?.enabled && vat?.inclusive === false ? " قبل الضريبة المضافة" : ""})</button>}
        <button className="btn btn-ghost text-xs" onClick={() => setAmount(String(Math.round(rent / 2)))}>نصف الدفعة</button>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-3">
        <Field label="طريقة السداد">
          <select className="fld" value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
          </select>
        </Field>
        {/* تاريخ وصول المال لا تاريخ إدخاله: المستأجر يحوّل الخميس والمكتب
            يسجّل الأحد، فيبحث في كشف البنك عن حوالة الأحد ولا يجدها. */}
        <Field label="تاريخ السداد" hint="يوم وصول المال — لا يوم التسجيل">
          <DateField value={paidOn} onChange={(v) => { if (v) { setPaidOn(v); setAsk(null); } }} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-3">
        <Field label="مرجع الحوالة" hint="آخر أرقام العملية — لمطابقة كشف البنك">
          <input className="fld" dir="ltr" value={reference} maxLength={200} onChange={(e) => setReference(e.target.value)} placeholder="…4417" />
        </Field>
        <Field label="من استلم المبلغ؟" hint={receivedBy === "owner" ? "يُطرح مما تحوّله للمالك، والأتعاب عليه كالمعتاد" : "دخل حساب المكتب أو صندوقه"}>
          <select className="fld" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value as ReceivedBy)} aria-label="من استلم المبلغ">
            <option value="office">المكتب</option>
            <option value="owner">المالك مباشرة</option>
          </select>
        </Field>
      </div>
      {/* (24 نوفمبر 2026 — طلب مكتب الأولى) خانة واسعة: يُلصق فيها نص رسالة التحويل من البنك كاملًا،
          ويُطبع في سند القبض. البحث في «كل العقارات» يجد السند بأي جزء منها. */}
      <div className="mt-3">
        <Field label="ملاحظة / نص رسالة التحويل" hint={tgt === "carried" ? "سداد الدين يُحفظ بملاحظة «سداد دين مرحَّل»" : tgt === "both" ? "تُحفظ على جزء الأقساط" : "اختياري — الصق رسالة البنك كاملة، تظهر في سند القبض"}>
          <TransferNote value={note} max={1000} minRows={3} onChange={setNote} refValue={reference} onRef={setReference}
            placeholder="سداد شهر رجب — أو الصق رسالة التحويل: «حوالة واردة 1,500 ر.س من … مرجع …»" />
        </Field>
      </div>

      {tgt && tgt !== "rent" && entered > 0 && (
        <div className={`rounded-xl p-3 mt-4 text-xs leading-relaxed border ${carriedOver ? "bg-[#FBE9E7] border-[#F5C6C2] text-[#8f2b26]" : "bg-[#FDECD2] border-[#F5CFA0] text-[#7A4800]"}`} data-testid="carried-preview">
          {carriedOver
            ? <div>المبلغ أكبر من المتأخرات السابقة ({sar(carriedDebt)}) — اختر «الاثنين» ليذهب الباقي للأقساط، أو صحّح المبلغ.</div>
            : <>
              <div><b>{sar(toCarried)} ريال</b> سدادًا للدين المرحَّل{toCarried >= carriedDebt - 0.005 ? " — يُسدَّد كاملًا" : ` — يتبقّى منه ${sar(Math.round((carriedDebt - toCarried) * 100) / 100)} ريال`}. لا يمسّ أقساط العقد.</div>
              {tgt === "both" && amt <= 0 && <div>لا يبقى شيء للأقساط.</div>}
            </>}
        </div>
      )}

      {amt > 0 && (() => {
        /* الزيادة على المتبقي من العقد كله. إن وُجدت فلا «دفعة قادمة» ولا «جزئي منها»
           يُقال — كانت المعاينة توحي بأن الزيادة سداد طبيعي (حادثة 8,299 بدل 1,700) */
        const overAll = excessOverRemaining(amt, rem.remaining);
        const settled = rem.remaining <= 0;
        return (
        <div className={`rounded-xl p-3 mt-4 text-xs leading-relaxed border ${overAll > 0 ? "bg-[#FBE9E7] border-[#F5C6C2] text-[#8f2b26]" : "bg-[#E6F4EC] border-[#B7DFC7] text-[#137a50]"}`}>
          {settled ? (
            <div>العقد مسدَّد بالكامل — المبلغ كله (<b>{sar(amt)} ريال</b>) زيادة على قيمة العقد.</div>
          ) : (<>
          {lateN > 0 && <div>يُطبَّق على أقدم دفعة متأخرة أولًا{st?.nextDueDate ? <> (المستحقة <span className="whitespace-nowrap">{arDate(st.nextDueDate)}</span>)</> : null}.</div>}
          {/* (التقييم الثاني) كانت تقول «ستكتمل 33 دفعة» لعقد بقي منه 12 — العدد لا يتجاوز ما بقي من العقد */}
          {completed > 0 && <div>ستكتمل <b>{countAr(rent > 0 && overAll > 0 ? Math.min(completed, Math.ceil(rem.remaining / rent - 1e-9)) : completed, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}</b>{overAll > 0 ? " — كل ما بقي من العقد" : ""}{lateN > 0 ? (completed >= lateN ? " — وتُغطّى كل المتأخرات" : ` — ويبقى متأخرًا ${countAr(lateN - completed, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}`) : ""}.</div>}
          {overAll > 0
            ? <div>ويزيد <b>{sar(overAll)} ريال</b> على المتبقي من العقد كله ({sar(rem.remaining)}) — لا دفعة بعدها في هذا العقد.</div>
            : <>
              {completed > 0 && leftover > 0 && <div>ويتبقّى <b>{sar(leftover)} ريال</b> مسجّلة كسداد جزئي على {lateN > completed ? "الدفعة المتأخرة التالية" : "الدفعة القادمة"}.</div>}
              {/* لا دفعة تكتمل: المبلغ جزء من الدفعة نفسها — كانت المعاينة تقول «على الدفعة التالية» */}
              {completed === 0 && leftover > 0 && <div>لن تكتمل الدفعة — يُسجَّل سدادًا جزئيًّا منها، ويبقى عليها <b>{sar(+(rent - leftover).toFixed(2))} ريال</b>.</div>}
            </>}
          </>)}
        </div>);
      })()}

      {ask ? (
        /* (جولة 4) سؤال داخل النافذة — لا نافذة المتصفح. يسأل ولا يمنع. */
        <div className={PAY_FOOT}><div role="alertdialog" aria-labelledby="pay-ask" className="rounded-xl border border-[#F5C6C2] bg-[#FBE9E7] p-3 text-[#8f2b26]">
          <div id="pay-ask" className="text-sm font-semibold leading-relaxed">⚠️ {ask.text}</div>
          <div className="flex gap-2 mt-3">
            {ask.kind === "odd" && ask.sug != null
              ? <button type="button" className="btn btn-ghost flex-1 justify-center" autoFocus onClick={() => { setAmount(String(ask.sug)); setAsk(null); }}>صحّحه إلى {sar(ask.sug)}</button>
              : <button type="button" className="btn btn-ghost flex-1 justify-center" autoFocus onClick={() => setAsk(null)}>{ask.kind === "dup" || ask.kind === "early" || ask.kind === "future" ? "لا، سأراجع" : "مراجعة المبلغ"}</button>}
            <button type="button" className="btn flex-1 justify-center bg-late text-white"
              onClick={() => { const key = `${amt}|${paidOn}`; const next = { ...acked, [ask.kind]: key }; setAcked(next); setAsk(null); submit(next); }}>
              {ask.kind === "dup" ? "نعم، دفعة جديدة" : ask.kind === "early" || ask.kind === "future" ? "سجّلها على أي حال" : ask.kind === "odd" ? `لا، ${sar(amt)} صحيح` : "نعم، سجّله"}</button>
          </div>
        </div></div>
      ) : (
      <>
      {hardErr && <div role="alert" className="mt-4 rounded-xl border border-[#F5C6C2] bg-[#FBE9E7] p-3 text-sm text-[#8f2b26]">⚠️ {hardErr}</div>}
      {/* (التقييم العاشر) الأزرار لاصقة أسفل النافذة: كان «تسجيل» تحت الطيّة على الجوال (y≈1067 في شاشة 844) */}
      <div className={PAY_FOOT}>
        {String(amount).trim() === "" && <p className="text-xs text-muted text-center mb-2">اكتب المبلغ المستلم لتفعيل «تسجيل»</p>}
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
          <button type="button" data-pay-submit className="btn btn-gold flex-1 justify-center" disabled={!entered || !tgt || carriedOver || !!hardErr}
            title={!tgt ? "اختر على ماذا يُحسب المبلغ" : "تسجيل (Enter)"} onClick={() => submit(acked)}>تسجيل</button>
        </div>
      </div>
      </>
      )}
      </div>
    </Shell>
  );
}

/** إنهاء العقد والإخلاء — قائمة تحقّق وتسوية تأمين وقراءات عدادات */
function TurnoverModal({ tenant, unitWord, onClose, onSubmit, vat }: {
  /** ضريبة الوحدة — المتأخر يُخصم من التأمين كما يُطالَب به، شاملًا الضريبة المضافة */
  vat?: { enabled: boolean; rate: number; inclusive: boolean };
  tenant: Tenant; unitWord: string; onClose: () => void; onSubmit: (d: any) => void;
}) {
  const [d, setD] = useState<any>({
    notice_date: tenant.notice_date || "",
    move_out_date: tenant.move_out_date || today(),
    deposit_amount: tenant.deposit_amount ?? "",
    deposit_deductions: tenant.deposit_deductions ?? "",
    deposit_notes: tenant.deposit_notes || "",
    meter_elec_out: tenant.meter_elec_out || "",
    meter_water_out: tenant.meter_water_out || "",
  });
  const [list, setList] = useState(
    Array.isArray(tenant.turnover_checklist) && tenant.turnover_checklist.length
      ? tenant.turnover_checklist.map((x) => ({ label: x.label, done: !!x.done, note: x.note || "" }))
      : TURNOVER_CHECKLIST.map((x) => ({ ...x, note: "" }))
  );
  const set = (k: string, v: any) => setD({ ...d, [k]: v });
  /* (30 سبتمبر 2026) المتأخر حتى تاريخ الإخلاء المكتوب لا حتى اليوم: كان
     contractState(tenant, {}) — فإخلاء بأثر رجعي (خرج قبل شهرين ويُسجَّل اليوم)
     يخصم من التأمين أقساطًا بعد خروجه. نحسب الوحدة كأنها أُخليت في ذلك اليوم
     (الحساب نفسه يسقط مهلة السماح للمُخلي ولا يتجاوز اليوم). */
  const st = contractState({ ...tenant, status: "vacated", move_out_date: d.move_out_date || today() } as any, {});
  /* ما يُخصم من التأمين = كل ما على المستأجر (مراجعة 29 سبتمبر 2026): متأخر
     المدة شاملًا الضريبة المضافة + المتأخرات السابقة. كان يُخصم متأخر المدة وحده
     قبل الضريبة، فمستأجرٌ عليه متأخرات سابقة 5,000 وتأمينه 3,000 تخرج مخالصته
     «يُردّ له 3,000». */
  const rentOwed = vat?.enabled ? splitVat(st.amountDue, vat).total : st.amountDue;
  const carriedOwed = Math.max(0, Number((tenant as any).carried_debt) || 0);
  const s = settleDeposit(
    { deposit_amount: Number(d.deposit_amount) || 0, deposit_deductions: Number(d.deposit_deductions) || 0 },
    Math.round((rentOwed + carriedOwed) * 100) / 100
  );
  /* (v122) ما يُقيَّد عند الحفظ — من الأرقام نفسها المعروضة في المخالصة */
  const plan = depositPlan({ deposit: Number(d.deposit_amount) || 0, deductions: Number(d.deposit_deductions) || 0,
    rentOwedGross: rentOwed, rentOwedCounter: st.amountDue, carriedOwed, vat });
  const settledAt = (tenant as any).deposit_settled_at as string | null | undefined;
  const [refundNow, setRefundNow] = useState(false);
  /* وحدة أُخليت قبل v122 وتُفتح لتعديل بيانات الإخلاء (قراءة عداد مثلًا): لا تسوية مالية تلقائية — باختيار صريح فقط */
  const wasVacant = isVacant(tenant);
  const [settleNow, setSettleNow] = useState(!wasVacant);
  const [refundMethod, setRefundMethod] = useState("transfer");
  const doneCount = list.filter((x) => x.done).length;

  return (
    <Shell onClose={onClose} wide>
      <h3 className="font-display font-bold text-deep text-xl mb-1">إنهاء العقد وإخلاء {unitWord}</h3>
      <p className="text-sm text-muted mb-4">{tenant.name} · {unitTitle(unitWord, tenant.unit, "plain")}</p>

      <div className="grid grid-cols-2 gap-3">
        <Field label="تاريخ إبلاغ المستأجر بالإخلاء" hint="اختياري">
          <DateField value={d.notice_date} onChange={(v) => set("notice_date", v)} />
        </Field>
        <Field label="تاريخ الإخلاء الفعلي">
          <DateField value={d.move_out_date} onChange={(v) => set("move_out_date", v)} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-3">
        <Field label="قراءة عدّاد الكهرباء">
          <input className="fld" value={d.meter_elec_out} onChange={(e) => set("meter_elec_out", e.target.value)} placeholder="الرقم عند الإخلاء" />
        </Field>
        <Field label="قراءة عدّاد المياه">
          <input className="fld" value={d.meter_water_out} onChange={(e) => set("meter_water_out", e.target.value)} placeholder="الرقم عند الإخلاء" />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-3">
        <Field label="مبلغ الضمان المستلم (ريال)">
          <input className="fld" type="number" min={0} value={d.deposit_amount} onChange={(e) => set("deposit_amount", e.target.value)} />
        </Field>
        <Field label="خصم التلفيات (ريال)">
          <input className="fld" type="number" min={0} value={d.deposit_deductions} onChange={(e) => set("deposit_deductions", e.target.value)} />
        </Field>
      </div>
      <div className="mt-3">
        <Field label="تفصيل الخصومات" hint="اختياري">
          <input className="fld" value={d.deposit_notes} onChange={(e) => set("deposit_notes", e.target.value)} placeholder="مثال: إصلاح باب + دهان غرفة" />
        </Field>
      </div>

      {/* التسوية المحسوبة */}
      <div className={`rounded-xl p-3 mt-4 text-sm border ${s.refund > 0 ? "bg-[#E6F4EC] border-[#B7DFC7] text-[#137a50]" : "bg-[#FBE9E7] border-[#F5C6C2] text-[#a5322c]"}`}>
        <div className="font-semibold mb-1.5">تسوية مبلغ الضمان</div>
        <div className="text-xs leading-relaxed space-y-0.5">
          <div>مبلغ الضمان: <b className="tabular-nums">{sar(s.deposit)}</b> ريال</div>
          <div>يُخصم إيجار متأخر حتى <span className="whitespace-nowrap">{arDate(d.move_out_date || today())}</span>{vat?.enabled ? " (شامل الضريبة)" : ""}: <b className="tabular-nums">{sar(rentOwed)}</b> ريال</div>
          {carriedOwed > 0 && <div>وتُخصم متأخرات من مدة سابقة: <b className="tabular-nums">{sar(carriedOwed)}</b> ريال</div>}
          {/* (محاكاة 10 ديسمبر) إخلاء بعد انتهاء العقد بأشهر: السكن بعد النهاية ليس في المتأخر أعلاه — نقولها صراحة لئلا تُسلَّم مخالصة توحي بالتنازل */}
          {st.endDate && (d.move_out_date || today()) > String(st.endDate) && (
            <div className="text-[#9A4B00] font-semibold">⚠️ سكن بعد انتهاء العقد ({arDate(String(st.endDate))}) حتى الإخلاء — غير محسوب أعلاه. إن كان عليه أجرة عن هذه المدة فأضفها في التلفيات/الخصومات أو جدّد العقد أولًا.</div>
          )}
          <div>يُخصم تلفيات: <b className="tabular-nums">{sar(s.deductions)}</b> ريال</div>
          <div className="pt-1 font-semibold">
            {s.refund > 0
              ? <>يُردّ للمستأجر: <b className="tabular-nums">{sar(s.refund)}</b> ريال</>
              : <>يبقى على المستأجر: <b className="tabular-nums">{sar(s.dueFromTenant)}</b> ريال</>}
          </div>
        </div>
      </div>

      {/* (v122) ما يُقيَّد في الدفاتر */}
      {settledAt ? (
        <p className="text-xs text-muted mt-2">سُوّي مبلغ الضمان لهذا العقد في {arDate(String(settledAt).slice(0, 10))} — لا يُقيَّد مرة أخرى.</p>
      ) : (plan.applied > 0 || plan.damages > 0 || plan.refund > 0) && wasVacant && !settleNow ? (
        <label className="mt-2 flex items-start gap-2 text-xs cursor-pointer rounded-xl p-3 border border-line bg-paper">
          <input type="checkbox" className="w-4 h-4 mt-0.5 accent-[#1E9E6A]" checked={settleNow} onChange={(e) => setSettleNow(e.target.checked)} />
          <span>قيّد تسوية الضمان في الدفاتر الآن (الإيجار المتأخر من الضمان دفعةً، والتلفيات دينًا) — لم تُقيَّد عند الإخلاء.</span>
        </label>
      ) : (plan.applied > 0 || plan.damages > 0 || plan.refund > 0) && (
        <div className="rounded-xl p-3 mt-2 text-xs border border-line bg-paper leading-relaxed">
          <div className="font-semibold text-sm mb-1">عند الحفظ يُسجَّل في الدفاتر</div>
          {plan.rentGross > 0 && <div>• دفعة إيجار <b className="tabular-nums">{sar(plan.rentGross)}</b> «من مبلغ الضمان» — تدخل المحصَّل وتقرير المالك.</div>}
          {plan.carried > 0 && <div>• سداد متأخرات سابقة <b className="tabular-nums">{sar(plan.carried)}</b> من الضمان.</div>}
          {plan.damages > 0 && <div>• التلفيات <b className="tabular-nums">{sar(plan.damages)}</b> دينًا على المستأجر{plan.damagesPaid > 0 ? <>، ويُسدَّد منها <b className="tabular-nums">{sar(plan.damagesPaid)}</b> من الضمان (تعويض للمالك)</> : null}.</div>}
          {(plan.rentLeftGross + plan.carriedLeft + plan.damagesLeft) > 0 && <div className="text-late">• يبقى على المستأجر <b className="tabular-nums">{sar(plan.rentLeftGross + plan.carriedLeft + plan.damagesLeft)}</b> — يُسأل عن مصيره عند إعادة التأجير.</div>}
          {plan.refund > 0 && (
            <div className="mt-1.5 flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[#1E9E6A]" checked={refundNow} onChange={(e) => setRefundNow(e.target.checked)} />
                <span>رددتُ الباقي <b className="tabular-nums">{sar(plan.refund)}</b> للمستأجر الآن</span>
              </label>
              {refundNow && (
                <select className="fld !py-1 !text-xs w-auto" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
                  <option value="transfer">تحويل بنكي</option><option value="cash">نقدًا</option><option value="cheque">شيك</option><option value="other">أخرى</option>
                </select>
              )}
              {!refundNow && <span className="text-muted">(وإلا يبقى أمانة باسمه وتسجّل ردّه لاحقًا)</span>}
            </div>
          )}
        </div>
      )}

      {/* قائمة التحقّق */}
      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-semibold">قائمة تحقّق التسليم</span>
          <span className="text-xs text-muted">{doneCount} من {list.length}</span>
        </div>
        <div className="border border-line rounded-xl divide-y divide-line max-h-[34vh] overflow-y-auto">
          {list.map((x, i) => (
            <label key={i} className="flex items-center gap-2.5 p-2.5 cursor-pointer hover:bg-paper">
              <input type="checkbox" className="w-4 h-4 accent-[#1E9E6A] shrink-0" checked={x.done}
                onChange={(e) => setList(list.map((y, n) => (n === i ? { ...y, done: e.target.checked } : y)))} />
              <span className={`text-sm flex-1 ${x.done ? "text-muted line-through" : ""}`}>{x.label}</span>
            </label>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted mt-3 leading-relaxed">
        عند الحفظ تتحوّل الوحدة إلى <b>شاغرة</b>، وتتوقّف عن تراكم المتأخرات من تاريخ الإخلاء،
        ويُسجَّل ملخّص العملية في سجل العقار.
      </p>

      <div className="flex gap-2 mt-5">
        <button type="button" data-shell-cancel className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
        <button type="button" className="btn btn-gold flex-1 justify-center"
          onClick={() => onSubmit({ ...d, checklist: list, _plan: settledAt || !settleNow ? undefined : plan, _refundNow: refundNow, _refundMethod: refundMethod })}>تسجيل الإخلاء</button>
      </div>
    </Shell>
  );
}

/** سجل المدفوعات — التاريخ والمبلغ والطريقة، أساس الإثبات عند الخلاف */
/**
 * سجل المدفوعات — مع تصحيح تاريخ الحوالة ومرجعها.
 *
 * زر ✔ السريع يسجّل بتاريخ اليوم لأنه الغالب. لكن من يراجع كشف بنكه بعد
 * أسبوع يحتاج تصحيح تاريخ وصول المال أو إضافة مرجعه — بلا مساس بالمبلغ
 * (تغييره يفسد عدّاد الدفعات). القاعدة تسمح بهذين العمودين فقط.
 */
function HistoryModal({ data, unitWord, onClose, canEdit = true, onChanged, db, onReceipt, onReceiptWa }: {
  data: { tenant: Tenant; rows: any[] }; unitWord: string; onClose: () => void; canEdit?: boolean; db?: any;
  /** تُستدعى بعد عكس دفعة ليُعاد تحميل أرقام اللوحة */
  onChanged?: () => void;
  /** (v80) سند قبض الدفعة: طباعة، وإرساله للمستأجر واتساب (إن كان له جوال وصلاحية الإرسال) */
  onReceipt?: (r: any) => void; onReceiptWa?: (r: any) => void;
}) {
  const { tenant } = data;
  const supabase: any = useMemo(() => db || createClient(), [db]);
  const [rows, setRows] = useState<any[]>(data.rows);
  const [editing, setEditing] = useState<string | null>(null);
  const [eDate, setEDate] = useState("");
  const [eRef, setERef] = useState("");
  const [eNote, setENote] = useState("");
  /* (v88 — طلب مكتب «الأولى» 17 نوفمبر) المدير يعدّل المبلغ والطريقة أيضًا */
  const [eAmount, setEAmount] = useState("");
  const [eMethod, setEMethod] = useState("transfer");
  /* (v107) من استلم المبلغ — يُعدَّل مع بقية حقول الدفعة */
  const [eRecv, setERecv] = useState<ReceivedBy>("office");
  /* سجل التعديلات (payment_edits): «معدّلة» بجانب الدفعة مع القيم السابقة */
  const [edits, setEdits] = useState<Record<string, any[]>>({});
  useEffect(() => {
    const ids = rows.filter((r) => Number(r.amount) > 0).map((r) => r.id).filter((x) => /^[0-9a-f-]{36}$/i.test(String(x)));
    if (!ids.length) return;
    let off = false;
    (async () => {
      const { data, error } = await supabase.from("payment_edits").select("payment_id, edited_at, before, after").in("payment_id", ids).order("edited_at", { ascending: false });
      if (off || error || !data) return;     // قبل v88: لا جدول — لا شيء يُعرض
      const m: Record<string, any[]> = {};
      (data as any[]).forEach((e) => { (m[e.payment_id] ||= []).push(e); });
      setEdits(m);
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.map((r) => `${r.id}:${r.amount}:${r.method}:${r.paid_on}:${r.note || ""}`).join("|")]);
  /* (v87) نقل دفعة إلى الأمانات: معرّف الدفعة المفتوح عليها اختيار النوع */
  const [moving, setMoving] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  /**
   * عكس دفعة بعينها — لا آخر دفعة فقط.
   *
   * من اكتشف بعد شهرين أن دفعة قديمة سُجّلت بمبلغ أكبر مما استُلم، كان
   * عليه التراجع عن كل ما بعدها. الآن يعكس الخاطئة وحدها، ثم يسجّل المبلغ
   * الصحيح دفعةً عادية. الصفّان يبقيان في السجل للتدقيق.
   */
  async function reverseOne(r: any) {
    if (!(await wqConfirm(
      `عكس هذه الدفعة؟\n\n${sar(Number(r.amount))} ريال بتاريخ ${arDate(r.paid_on)}\n\n`
      + `سيُضاف صفّ سالب مطابق، ويُنقص عدّاد الدفعات المسدَّدة، ويعود المبلغ مستحقًّا.\n`
      + `الدفعة الأصلية تبقى في السجل للتدقيق.\n\n`
      + `إن كان المستأجر سدّد مبلغًا أقل، اعكسها ثم سجّل المبلغ الصحيح بزر «💰 تسجيل دفعة».`
    ))) return;
    setBusy(true); setErr(null);
    const { data, error } = await supabase.rpc("watheq_reverse_payment", { p_payment: r.id });
    setBusy(false);
    if (error) { setErr(/does not exist|function/i.test(error.message) ? systemGap("PropertyView:3554") : friendlyError(error.message)); return; }
    const res = data as any;
    setRows((cur) => [{ id: res?.payment_id || `rev_${r.id}`, tenant_id: r.tenant_id, paid_on: r.paid_on,
      amount: -Number(r.amount), method: "other", periods_covered: -1, reverses: r.id,
      note: `عكس دفعة ${arDate(r.paid_on)}`, created_at: new Date().toISOString() }, ...cur]);
    onChanged?.();
  }

  async function saveEdit(id: string) {
    setErr(null);
    /* (20 أكتوبر 2026) تعديل التاريخ كان تحديثًا مباشرًا بلا فحص: تاريخ فارغ يُسقط الدفعة من كل
       تقرير بالفترة، وخطأ سنة (2062) ينقلها لشهر لم يأتِ، ونقلها بين شهرين يغيّر محصَّل شهر
       ربما أُرسل تقريره للمالك. نفس حدود watheq_record_payment: من سنة قبل بداية العقد إلى الغد. */
    const orig = rows.find((x) => x.id === id);
    const nd = String(eDate || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nd)) { setErr("تاريخ السداد مطلوب."); return; }
    const tomorrow = new Date(Date.parse(today()) + 86400000).toISOString().slice(0, 10);
    if (nd > tomorrow) { setErr(`التاريخ ${arDate(nd)} بعد اليوم — تاريخ السداد يوم وصول المال فعلًا.`); return; }
    const cs = String(tenant.contract_start || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(cs)) {
      const floor = new Date(Date.parse(cs) - 365 * 86400000).toISOString().slice(0, 10);
      if (nd < floor) { setErr(`التاريخ ${arDate(nd)} قبل بداية العقد (${arDate(cs)}) بأكثر من سنة — تأكّد منه.`); return; }
    }
    const od = String(orig?.paid_on || "").slice(0, 10);
    if (od && od.slice(0, 7) !== nd.slice(0, 7) && !(await wqConfirm(
      `نقل الدفعة من ${arDate(od)} إلى ${arDate(nd)} ينقل مبلغها من محصَّل شهر إلى شهر آخر في التقارير وكشف المالك.\n\n`
      + `تقارير أُرسلت للمالك سابقًا لا تتغيّر — قد يختلف رقمها عن الكشف الجديد.\n\nمتابعة؟`))) return;
    const amt = Math.round(Number(String(eAmount).replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[^\d.]/g, "")) * 100) / 100;
    if (!(amt > 0)) { setErr("اكتب مبلغًا أكبر من صفر."); return; }
    const oldAmt = Number(orig?.amount) || 0;
    if (Math.abs(amt - oldAmt) >= 0.005 && !(await wqConfirm(
      `تعديل مبلغ الدفعة من ${sar(oldAmt)} إلى ${sar(amt)} ريال؟\n\n`
      + `• يبقى رقم السند ${orig?.receipt_no || ""} نفسه ويُطبع بالمبلغ الجديد.\n`
      + `• يُعاد حساب الأقساط المسدّدة والمتبقي على المستأجر والمحصَّل تلقائيًّا.\n`
      + `• يُسجَّل التعديل (القيمة السابقة، من عدّل، متى) ويظهر بجانب الدفعة.\n\n`
      + `سند أُرسل للمستأجر سابقًا يحمل المبلغ القديم — أرسل له السند من جديد.`))) return;
    setBusy(true);
    const { data: res, error } = await supabase.rpc("watheq_edit_payment", {
      p_payment: id, p_amount: amt, p_method: eMethod, p_paid_on: nd,
      p_reference: eRef.trim() || null, p_note: eNote.trim().slice(0, 1000) || null });
    setBusy(false);
    if (error) {
      const m = String(error.message || "");
      setErr(/watheq_edit_payment/.test(m) && /does not exist|schema cache|function/i.test(m)
        ? systemGap("PropertyView:3598")
        : /not authorized/i.test(m) ? "تعديل الدفعة يحتاج صلاحية «التراجع والحذف» (المالك أو المدير)." : friendlyError(m));
      return;
    }
    /* (v107) جهة الاستلام: دالتها المستقلة — لا تمسّ المبلغ ولا العدّاد */
    let recvChanged = false;
    if (eRecv !== ((orig?.received_by === "owner") ? "owner" : "office")) {
      const { error: e2 } = await supabase.rpc("watheq_set_received_by", { p_payment: id, p_by: eRecv });
      if (e2) { setErr(/does not exist|function|schema cache/i.test(String(e2.message || "")) ? systemGap("PropertyView:v107") : rpcErr(e2, "v107")); await reload(); return; }
      recvChanged = true;
    }
    await reload();
    setEditing(null);
    if ((res as any)?.changed || recvChanged) {
      setInfo(Math.abs(amt - oldAmt) >= 0.005
        ? `عُدّل المبلغ إلى ${sar(amt)} ريال وأُعيد حساب المتبقي — اطبع السند أو أرسله للمستأجر من جديد.`
        : recvChanged ? (eRecv === "owner" ? "حُفظ: استلمها المالك مباشرة — تُطرح مما تحوّله له في تقريره." : "حُفظ: استلمها المكتب.") : "حُفظ التعديل.");
      onChanged?.();
    }
  }

  /** إعادة قراءة السجل من القاعدة بعد عملية تُنشئ صفوفًا (نقل/تصحيح) */
  async function reload() {
    const data = await fetchAllRows(supabase as any, "payments", "*", (q: any) => q.eq("tenant_id", tenant.id).order("paid_on", { ascending: false })).catch(() => null);
    if (data) setRows(data);
  }
  function rpcErr(e: any, v: string) {
    const m = String(e?.message || e);
    return /does not exist|function|schema cache/i.test(m) && /watheq_(payment_to_trust|correct_payment)/.test(m)
      ? `هذه الميزة تحتاج تحديث قاعدة البيانات (${v}) — تواصل معنا على واتساب 0550165210.` : /not authorized/i.test(m) ? "هذا الإجراء يحتاج صلاحية «التراجع والحذف»." : m;
  }
  /** بدء تعديل صفّ: كل حقوله في وضع التحرير */
  function startEdit(r: any) {
    setEditing(r.id); setErr(null); setInfo(null);
    setEDate(String(r.paid_on || "").slice(0, 10)); setERef(r.reference || ""); setENote(r.note || "");
    setEAmount(String(r.amount ?? "")); setEMethod(r.method || "transfer");
    setERecv(r.received_by === "owner" ? "owner" : "office");
  }

  /**
   * (v87 — طلب مكتب «الأولى») دفعة سُجّلت إيجارًا وهي تأمين أو حصة فاتورة عداد مشترك:
   * تُعكس من الإيجار (يعود القسط مستحقًّا) ويُنشأ قيد أمانة بالمبلغ والتاريخ نفسيهما وسند TR جديد.
   */
  async function moveToTrust(r: any, kind: "deposit_in" | "utility_in") {
    const what = kind === "deposit_in" ? "مبلغ ضمان" : "حصة فاتورة عداد مشترك";
    if (!(await wqConfirm(`نقل ${sar(Number(r.amount))} ريال (${arDate(r.paid_on)}) من الإيجار إلى «الضمان والعدادات المشتركة» كـ«${what}»؟\n\n`
      + `• تُعكس الدفعة من الإيجار ويعود مبلغها مستحقًّا على المستأجر.\n• يُسجَّل قيد أمانة بالمبلغ والتاريخ نفسيهما ويصدر له سند قبض أمانة جديد.\n`
      + `• لا يدخل المبلغ بعدها المحصَّل ولا تقرير المالك ولا الأتعاب.`))) return;
    setBusy(true); setErr(null); setInfo(null);
    const { error } = await supabase.rpc("watheq_payment_to_trust", { p_payment: r.id, p_kind: kind });
    setBusy(false); setMoving(null);
    if (error) { setErr(rpcErr(error, systemGap("PropertyView:3641"))); return; }
    await reload();
    setInfo(`نُقلت إلى «الضمان والعدادات المشتركة» كـ«${what}» — تجدها في «🛡️ الضمان وحصص العدادات المشتركة» من قائمة الوحدة.`);
    onChanged?.();
  }


  /**
   * (v102 — فحص المحاسب) دفعة صُنّفت خطأً بين «قسط» و«سداد دين مرحَّل»: كانت تحتاج عكسًا ثم
   * إعادة تسجيل يدويًّا. خطوة واحدة ذرّية: عكس ظاهر في السجل + الدفعة نفسها بتاريخها ومرجعها
   * تحت التصنيف الصحيح بسند جديد. إن فشل الجزء الثاني (المبلغ أكبر من الدين) لا يحدث شيء.
   */
  async function reclassify(r: any, to: "rent" | "carried") {
    const toAr = to === "carried" ? "سداد المتأخرات السابقة" : "أقساط الإيجار";
    if (!(await wqConfirm(`نقل ${sar(Number(r.amount))} ريال (${arDate(r.paid_on)}) إلى «${toAr}»؟\n\n`
      + (to === "carried"
        ? `• يُعكس القسط ويعود مستحقًّا، ويُخصم المبلغ من المتأخرات السابقة (${sar(Number((tenant as any).carried_debt) || 0)} ريال).\n`
        : `• يعود المبلغ إلى المتأخرات السابقة، ويُحسب على الأقساط (أقدم قسط غير مسدَّد أولًا).\n`)
      + `• يبقى الأصل وصفّ عكسه في السجل، وتصدر للدفعة سند جديد بالتاريخ والمرجع نفسيهما.`))) return;
    setBusy(true); setErr(null); setInfo(null);
    const { error } = await supabase.rpc("watheq_reclassify_payment", { p_payment: r.id, p_to: to });
    setBusy(false); setMoving(null);
    if (error) { setErr(rpcErr(error, systemGap("PropertyView:reclassify"))); return; }
    await reload();
    setInfo(`نُقلت إلى «${toAr}» — الأصل وعكسه باقيان في السجل للتدقيق.`);
    onChanged?.();
  }

  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  /* (11 أكتوبر 2026 — مكتب التميز) الدفعة المعكوسة تبقى في السجل للتدقيق، وكان
     زرّ «اعكسها» يظهر عليها فيرد الخادم «سبق عكس هذه الدفعة» ويظنّ المكتب أنها
     لم تُلغَ. نعلّمها «معكوسة» ونخفي الزر. */
  const reversedIds = new Set(rows.filter((r) => Number(r.amount) < 0 && r.reverses).map((r) => String(r.reverses)));
  return (
    <Shell onClose={onClose} wide>
      <h3 className="font-display font-bold text-deep text-lg mb-1">سجل المدفوعات — {tenant.name}</h3>
      <p className="text-sm text-muted mb-4">{unitTitle(unitWord, tenant.unit, "plain")} · {rows.length} عملية · الإجمالي {sar(total)} ريال</p>
      {err && <div className="bg-[#FBE9E7] border border-[#F5C6C2] text-[#a5322c] rounded-xl p-2.5 text-xs mb-3">{err}</div>}
      {info && <div className="bg-[#E6F4EC] border border-[#B7DFC7] text-[#137a50] rounded-xl p-2.5 text-xs mb-3">{info}</div>}
      {canEdit && rows.some((r) => Number(r.amount) > 0) && (
        <p className="text-[11px] text-muted mb-2">«✎ تعديل»: المبلغ والطريقة والتاريخ والمرجع والملاحظة — رقم السند يبقى ويُعاد حساب المتبقي، وكل تعديل يُسجَّل. «⇄ نقل» لدفعة هي مبلغ ضمان أو حصة فاتورة لا إيجار. على الجوال اسحب جدول السجل يمينًا ويسارًا لترى زرَّي التعديل والأمانة.</p>
      )}

      {!rows.length ? (
        <div className="text-center text-muted py-10 text-sm">
          لا مدفوعات مسجّلة بعد.
          <div className="text-xs mt-2">الدفعات التي تُسجّلها من الآن ستُحفظ هنا بتاريخها وطريقتها.</div>
        </div>
      ) : (
        <div className="border border-line rounded-xl overflow-auto max-h-[55vh]">
          <table className="w-full text-sm min-w-[820px]">
            <thead className="bg-paper2 sticky top-0"><tr>
              <th className="p-2 text-right font-semibold">التاريخ</th>
              <th className="p-2 text-right font-semibold">المبلغ</th>
              <th className="p-2 text-right font-semibold">الطريقة</th>
              <th className="p-2 text-right font-semibold">المرجع</th>
              <th className="p-2 text-right font-semibold">اكتملت</th>
              <th className="p-2 text-right font-semibold">السند</th>
              <th className="p-2 text-right font-semibold">ملاحظة</th>
              {canEdit && <th className="p-2 sticky left-0 bg-paper2"></th>}
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="p-2 tabular-nums">
                    {editing === r.id
                      ? <input className="fld !py-0.5 !text-xs !w-32" type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} />
                      : r.paid_on}
                    {r.created_at && riyadhDate(r.created_at) !== String(r.paid_on) && (
                      <div className="text-[10px] text-muted">سُجّل {arDate(riyadhDate(r.created_at))}</div>
                    )}
                  </td>
                  <td className="p-2 tabular-nums font-semibold">
                    {editing === r.id
                      ? <input className="fld !py-0.5 !text-xs !w-24" inputMode="decimal" dir="ltr" value={eAmount} onChange={(e) => setEAmount(e.target.value)} aria-label="المبلغ" />
                      : reversedIds.has(String(r.id))
                      ? <><span className="line-through text-muted">{sar(r.amount)}</span><div className="text-[10px] font-normal text-late">معكوسة — لا تُحتسب</div></>
                      : sar(r.amount)}
                    {editing !== r.id && edits[r.id]?.length ? (
                      <div className="text-[10px] font-normal text-[#8a5a11]" title={edits[r.id].map((e) => e.before?.received_by !== undefined && e.before?.amount === undefined
                        ? `${arDate(String(e.edited_at).slice(0, 10))}: استلمها ${e.before.received_by === "owner" ? "المالك" : "المكتب"} ← ${e.after?.received_by === "owner" ? "المالك" : "المكتب"}`
                        : `${arDate(String(e.edited_at).slice(0, 10))}: ${sar(Number(e.before?.amount))} ${methodLabel(e.before?.method)} ← ${sar(Number(e.after?.amount))} ${methodLabel(e.after?.method)}`).join("\n")}>
                        معدّلة{edits[r.id][edits[r.id].length - 1].before?.amount !== undefined && Math.abs(Number(edits[r.id][edits[r.id].length - 1].before?.amount) - Number(r.amount)) >= 0.005 ? ` (كانت ${sar(Number(edits[r.id][edits[r.id].length - 1].before?.amount))})` : ""}
                      </div>
                    ) : null}
                  </td>
                  <td className="p-2">{editing === r.id
                    ? <span className="flex flex-col gap-1">
                        <select className="fld !py-0.5 !text-xs !w-28" value={eMethod} onChange={(e) => setEMethod(e.target.value)} aria-label="الطريقة">
                          {METHODS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
                        </select>
                        <select className="fld !py-0.5 !text-xs !w-28" value={eRecv} onChange={(e) => setERecv(e.target.value as ReceivedBy)} aria-label="من استلم المبلغ">
                          <option value="office">استلمها المكتب</option>
                          <option value="owner">استلمها المالك</option>
                        </select>
                      </span>
                    : <>{methodLabel(r.method)}{r.received_by === "owner" && Number(r.amount) > 0 && <div className="text-[10px] text-[#9A4B00]">استلمها المالك مباشرة</div>}</>}</td>
                  {/* المرجع ووقت التسجيل: مطابقة كشف البنك تحتاج الاثنين —
                      تاريخ وصول المال أعلاه، ولحظة إدخاله هنا للتدقيق. */}
                  <td className="p-2 tabular-nums text-xs" dir="ltr">
                    {editing === r.id
                      ? <input className="fld !py-0.5 !text-xs !w-24" dir="ltr" value={eRef} maxLength={200} onChange={(e) => setERef(e.target.value)} placeholder="المرجع" />
                      : (r.reference || "—")}
                  </td>
                  <td className="p-2 text-muted">{r.periods_covered || "—"}</td>
                  {/* (v80) سند القبض: رقمه من القاعدة؛ الطباعة وإرساله واتساب. المعكوسة تُطبع بختمها. */}
                  <td className="p-2 whitespace-nowrap">
                    {Number(r.amount) > 0 && r.receipt_no ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-mono text-xs" dir="ltr">{r.receipt_no}</span>
                        {onReceipt && <button className="btn btn-ghost text-[10px] px-1.5 py-0.5" title="طباعة سند القبض" onClick={() => onReceipt(r)}>🖨</button>}
                        {onReceiptWa && !reversedIds.has(String(r.id)) && <button className="btn btn-ghost text-[10px] px-1.5 py-0.5" title="إرسال السند للمستأجر واتساب" onClick={() => onReceiptWa(r)}>واتساب</button>}
                      </span>
                    ) : <span className="text-muted text-xs">—</span>}
                  </td>
                  {/* العكس يبقى ظاهرًا هنا (سجلّ تدقيق للمكتب) — بلا المعرّف الخام */}
                  <td className="p-2 text-muted text-xs">{editing === r.id
                    ? <textarea className="fld !py-0.5 !text-xs !w-48 leading-snug" rows={3} value={eNote} maxLength={1000} onChange={(e) => setENote(e.target.value)} placeholder="ملاحظة / نص الحوالة" />
                    : r.note ? String(r.note).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "").replace(/\s*—\s*$/, "") : "—"}</td>
                  {canEdit && (
                    /* عمود الأزرار مثبّت يسارًا: في نافذة ضيقة كان «حفظ» يقع خارج الشاشة (17 نوفمبر) */
                    <td className="p-2 whitespace-nowrap sticky left-0 bg-white border-r border-line">
                      {editing === r.id ? (
                        <span className="flex gap-1">
                          <button className="btn btn-primary text-[10px] px-2 py-0.5" disabled={busy} onClick={() => saveEdit(r.id)}>حفظ</button>
                          <button className="btn btn-ghost text-[10px] px-2 py-0.5" onClick={() => setEditing(null)}>إلغاء</button>
                        </span>
                      ) : Number(r.amount) < 0 ? (
                        /* صفّ العكس يتبع تاريخ أصله تلقائيًّا (schema-v44) — تعديله وحده
                           يفصله عن شهر الدفعة التي عكسها، والقاعدة ترفضه */
                        <span className="text-[10px] text-muted">يتبع الأصل</span>
                      ) : (
                        reversedIds.has(String(r.id)) ? <span className="text-[10px] text-muted">معكوسة</span> :
                        <button className="btn btn-ghost text-[10px] px-2 py-0.5" onClick={() => startEdit(r)}
                          title="تعديل المبلغ والطريقة والتاريخ والمرجع والملاحظة — رقم السند يبقى">✎ تعديل</button>
                      )}
                      {canEdit && editing !== r.id && Number(r.amount) > 0 && !reversedIds.has(String(r.id)) && (
                        <button className="btn btn-ghost text-[10px] px-2 py-0.5 ms-1 text-late" disabled={busy}
                          onClick={() => reverseOne(r)}
                          title="يُعيد مبلغ هذه الدفعة مستحقًّا — للدفعة المسجّلة بمبلغ خاطئ">↩︎ اعكسها</button>
                      )}
                      {canEdit && editing !== r.id && Number(r.amount) > 0 && !reversedIds.has(String(r.id)) && !r.past_tenancy_id && (!r.applies_to || r.applies_to === "rent") && (
                        <>
                          {moving === r.id ? (
                            <span className="inline-flex gap-1 ms-1 align-middle">
                              <button className="btn btn-gold text-[10px] px-2 py-0.5" disabled={busy} onClick={() => moveToTrust(r, "deposit_in")}>ضمان</button>
                              <button className="btn btn-gold text-[10px] px-2 py-0.5" disabled={busy} onClick={() => moveToTrust(r, "utility_in")}>حصة فاتورة</button>
                              {Number((tenant as any).carried_debt) > 0 && (
                                <button className="btn btn-gold text-[10px] px-2 py-0.5" disabled={busy} onClick={() => reclassify(r, "carried")}
                                  title="الدفعة سداد للمتأخرات السابقة لا قسط">متأخرات سابقة</button>)}
                              <button className="btn btn-ghost text-[10px] px-1.5 py-0.5" onClick={() => setMoving(null)}>✕</button>
                            </span>
                          ) : (
                            <button className="btn btn-ghost text-[10px] px-2 py-0.5 ms-1" disabled={busy} onClick={() => setMoving(r.id)}
                              title="الدفعة ليست قسطًا: مبلغ ضمان أو حصة فاتورة عداد مشترك أو سداد متأخرات سابقة — تُنقل لمكانها الصحيح">⇄ نقل</button>
                          )}
                        </>
                      )}
                      {canEdit && editing !== r.id && Number(r.amount) > 0 && !reversedIds.has(String(r.id)) && !r.past_tenancy_id && r.applies_to === "carried" && (
                        <button className="btn btn-ghost text-[10px] px-2 py-0.5 ms-1" disabled={busy} onClick={() => reclassify(r, "rent")}
                          title="الدفعة قسط إيجار سُجّلت سدادًا للدين المرحَّل — تُنقل إلى الأقساط">⇄ إلى الأقساط</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button type="button" className="btn btn-ghost w-full justify-center mt-4" onClick={onClose}>إغلاق</button>
    </Shell>
  );
}


/** شارة الحالة — تقرأ من ROW_META */
function StatusPill({ k, ended = false }: { k: RowKey; ended?: boolean }) {
  const m = ROW_META[k];
  const label = ended && k === "expiring" ? "انتهى العقد" : m.label;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-2.5 py-1 ${ended && k === "expiring" ? "bg-[#FEE2E2] text-[#991B1B]" : m.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${ended && k === "expiring" ? "bg-[#DC2626]" : m.dot}`} /> {label}
    </span>
  );
}

/** قائمة إجراءات منسدلة — تُخفي الأزرار الثانوية */
/**
 * زر بقائمة — لتجميع الأدوات بدل نشرها في شريط طويل.
 * مثبّت بإحداثيات الشاشة كقائمة الصف، فلا يقصّه أي إطار متمرّر.
 */
/** شكل خطّي داخل مربّع ملوّن أو زر — نفس مجموعة lib/icon-shapes */
function TileIcon({ e }: { e: string }) { return <span aria-hidden className="wq-ti">{e}</span>; }

/** (26 ديسمبر 2026) صفّ الوحدة على الجوال: رقمها، صاحبها، ما عليه، وإجراء واحد. الباقي في ⋯ */
function UnitRow({ tone, unit, name, sub, line, more, amount, onWhy, actions, msgs }: {
  tone: "red" | "amber" | "green" | "slate"; unit: string; name?: string; sub: string; line: string; more?: React.ReactNode;
  amount: string; onWhy?: () => void; actions: React.ReactNode; msgs: number;
}) {
  return (
    <div className="wq-row py-3">
      {/* (28 ديسمبر 2026) التفاصيل بعرض الصف كله: كانت محشورة بجانب الأزرار فتنكسر أسطرًا، والاسم يُقصّ */}
      <div className="flex items-start gap-3">
        <span className={`wq-unit wq-unit-${tone}`} dir="auto">{unit || "—"}</span>
        <div className="min-w-0 flex-1 text-[13px] leading-snug">
          <div className="text-base font-semibold text-ink break-words line-clamp-2">{name}{msgs > 0 && <span className="ms-1 text-[10px] bg-deep text-goldSoft rounded-full px-1.5 py-0.5" title="رسائل الفريق على هذه الوحدة">💬 {msgs}</span>}</div>
          {sub && <div className="text-muted mt-0.5">{sub}</div>}
        </div>
        {amount ? <span className={`shrink-0 text-lg leading-tight font-bold tabular-nums ${onWhy ? "text-late" : "text-muted"}`}>{amount}</span>
          /* بلا مبلغ: الأزرار مكانه، لا صفًّا فارغًا تحت كل مستأجر منتظم (29 ديسمبر 2026) */
          : <div className="shrink-0 flex items-center gap-1.5">{actions}</div>}
      </div>
      <div className={`${amount ? "mt-1.5" : "mt-1"} text-[13px] leading-snug`}>
        <div className={tone === "red" ? "text-late" : tone === "amber" ? "text-[#8a5a11]" : tone === "green" ? "text-[#137a50]" : "text-muted"}>{line}</div>
        <div className="text-xs">{more}</div>
      </div>
      {amount && <div className="mt-1.5 flex items-center justify-between gap-2">
        {onWhy
          ? <button type="button" onClick={onWhy} aria-label={`${amount} ريال — ليش هذا المبلغ؟`} className="min-h-[40px] text-xs font-semibold text-deep underline decoration-dotted decoration-1 underline-offset-4">ليش هذا المبلغ؟</button>
          : <span />}
        <div className="flex items-center gap-1.5">{actions}</div>
      </div>}
    </div>
  );
}

function MenuBtn({ label, items, badge = 0, tab = false }: {
  /** زر داخل الشريط السفلي */
  tab?: boolean;
  label: React.ReactNode;
  /* «sep» عنوان قسم لا بند: قائمة بعشرة بنود متساوية تجعل العين تقرأ
     الكل لتجد واحدًا. والعناوين تقسّمها إلى ثلاث وظائف تُمسح بنظرة. */
  items: { label?: string; run?: () => void; href?: string; sep?: string }[];
  badge?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement | null>(null);
  /* القياس الفعلي والانقلاب والتمرير الداخلي — كقائمة الصف (30 سبتمبر 2026) */
  const { menuRef, style } = useFloatingMenu(open, setOpen, ref, 210);
  if (!items.length) return null;
  return (
    <>
      <button ref={ref} type="button" aria-expanded={open} className={tab ? "wq-tab" : "btn wq-tint text-xs"} onClick={() => setOpen((v) => !v)}>
        {label}{!tab && <> <span className="opacity-60">▾</span></>}
        {badge > 0 && <span className="mr-1 inline-grid place-items-center min-w-[18px] h-4 px-1 rounded-full bg-[#FBE9E7] text-[#a5322c] text-[.62rem] font-bold">{badge}</span>}
      </button>
      {/* خارج الشريط: الزجاج (backdrop-filter) يجعل موضع القائمة منسوبًا إليه لا إلى الشاشة */}
      {open && createPortal(
        <div dir="rtl">
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div ref={menuRef} style={style} role="menu"
            className="fixed z-50 min-w-[210px] max-w-[calc(100vw-16px)] bg-white border border-line rounded-xl shadow-lg py-1">
            {items.map((it, i) => it.sep ? (
              <div key={i} className="px-3.5 pt-2.5 pb-1 text-[10px] font-bold text-muted tracking-wide border-t border-line/70 first:border-0 first:pt-1">{it.sep}</div>
            ) : it.href ? (
              <Link key={i} href={it.href} role="menuitem" className="block px-3.5 py-2 [@media(pointer:coarse)]:min-h-[44px] max-sm:min-h-[44px] [@media(pointer:coarse)]:py-3 text-xs font-semibold text-deep hover:bg-paper2">{it.label}</Link>
            ) : (
              <button key={i} type="button" role="menuitem" onClick={() => { setOpen(false); it.run?.(); }}
                className="block w-full text-right px-3.5 py-2 [@media(pointer:coarse)]:min-h-[44px] max-sm:min-h-[44px] text-xs font-semibold text-deep hover:bg-paper2">{it.label}</button>
            ))}
          </div>
        </div>, document.body,
      )}
    </>
  );
}

/**
 * موضع القائمة المنبثقة من ارتفاعها الفعلي لا من تقدير (30 سبتمبر 2026).
 *
 * كان الارتفاع يُقدَّر «عدد البنود × 30» بسقف 320 — وقائمة الوحدة فيها ثلاثة
 * عناوين وأحد عشر بندًا، فتخرج عن شاشة الجوال (844px) من أسفلها ولا يُوصل
 * لـ«حذف الوحدة» ولا «التراجع». الآن: تُرسم مخفية، يُقاس ارتفاعها، ثم تُفتح
 * تحت الزر أو فوقه حيث تتّسع، وإن لم تتّسع في أيٍّ منهما تأخذ الشاشة ناقص
 * الهوامش وتُمرَّر داخلها. التمرير داخل القائمة لا يغلقها — كان يغلقها.
 */
function useFloatingMenu(open: boolean, setOpen: (v: boolean) => void, anchor: React.RefObject<HTMLElement>, minW: number) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number } | null>(null);
  function place() {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const M = 8;
    const vh = window.visualViewport?.height || window.innerHeight;
    const vw = window.innerWidth;
    const m = menuRef.current;
    const natural = m ? m.scrollHeight : 320;
    const W = Math.max(minW, m?.offsetWidth || minW);
    const below = vh - r.bottom - M - 4, above = r.top - M - 4;
    let top: number, maxH: number;
    if (natural <= below) { top = r.bottom + 4; maxH = below; }
    else if (natural <= above) { top = r.top - 4 - natural; maxH = above; }
    else { maxH = vh - 2 * M; top = Math.max(M, vh - M - Math.min(natural, maxH)); }
    const left = Math.min(Math.max(M, r.right - W), vw - W - M);
    setPos({ top, left: Math.max(M, left), maxH });
  }
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      /* تمرير داخل القائمة نفسها ليس سببًا لإغلاقها */
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      /* (التقييم العاشر F9) كانت تُغلق مع أي تمرير — فبقية زخم التمرير بعد النقر تفتحها وتغلقها فورًا.
         الآن تتبع الزر ما دام ظاهرًا، وتُغلق فقط إن خرج الزر من الشاشة */
      const r = anchor.current?.getBoundingClientRect();
      if (r && r.bottom > 0 && r.top < window.innerHeight) { place(); return; }
      setOpen(false);
    };
    const onResize = () => place();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); anchor.current?.focus(); return; }
      /* (التقييم العاشر F5) الأسهم تتنقّل بين بنود القائمة وعناوين أقسامها */
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      const m = menuRef.current; if (!m) return;
      const list = Array.from(m.querySelectorAll<HTMLElement>("button")); if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLElement);
      const n = e.key === "Home" ? 0 : e.key === "End" ? list.length - 1
        : e.key === "ArrowDown" ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1);
      list[n].focus();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    /* التركيز على أول بند: لوحة المفاتيح وقارئ الشاشة يبدآن داخل القائمة لا على ⋯ */
    const raf = requestAnimationFrame(() => menuRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", onResize); window.removeEventListener("keydown", onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  /* قبل القياس: مرسومة خارج النظر لتُقاس — لا وميض في موضع خاطئ */
  const style: React.CSSProperties = pos
    ? { top: pos.top, left: pos.left, maxHeight: pos.maxH, overflowY: "auto", overscrollBehavior: "contain" }
    : { top: 0, left: 0, visibility: "hidden" };
  return { menuRef, style };
}

function RowMenu({ items }: { items: { label?: string; run?: () => void; danger?: boolean; sep?: string }[] }) {
  const [open, setOpen] = useState(false);
  /* (24 نوفمبر 2026 — التقييم الثاني) القائمة كانت 18 بندًا مفتوحة دفعة واحدة على الجوال.
     الآن كل قسم يُطوى تحت عنوانه، والقسم الأول وحده مفتوح؛ «منطقة خطر» مطويّة دائمًا حتى تُفتح عمدًا. */
  const [sec, setSec] = useState<number | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const { menuRef, style } = useFloatingMenu(open, setOpen, btnRef, 190);

  if (!items.length) return null;
  /* الأقسام: [عنوان، بنود] — والبنود قبل أول عنوان قسم بلا عنوان يبقى ظاهرًا */
  const groups: { title: string | null; at: number; list: typeof items }[] = [];
  items.forEach((it, i) => {
    if (it.sep) groups.push({ title: it.sep, at: i, list: [] });
    else { if (!groups.length) groups.push({ title: null, at: -1, list: [] }); groups[groups.length - 1].list.push(it); }
  });
  const shown = groups.filter((g) => g.list.length);
  const firstTitled = shown.find((g) => g.title && !/خطر/.test(g.title));
  const openAt = sec ?? (firstTitled ? firstTitled.at : null);
  const itemBtn = (it: typeof items[number], k: string | number) => (
    /* 44px على شاشات اللمس — كانت 28px فيلمس الإبهام البند المجاور (30 سبتمبر 2026) */
    <button key={k} type="button" role="menuitem"
      onClick={() => { setOpen(false); setSec(null); it.run?.(); }}
      className={`block w-full text-right px-3.5 py-1.5 [@media(pointer:coarse)]:min-h-[44px] max-sm:min-h-[44px] [@media(pointer:coarse)]:py-2.5 text-xs font-semibold hover:bg-paper2 transition ${it.danger ? "text-late" : "text-deep"}`}>
      {it.label}
    </button>
  );
  return (
    <div className="relative">
      <button ref={btnRef} type="button" onClick={() => { setOpen((v) => !v); setSec(null); }} aria-label="إجراءات أخرى" aria-haspopup="menu" aria-expanded={open}
        className="btn btn-ghost text-xs px-2.5" title="المزيد">⋯</button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => { setOpen(false); setSec(null); }} />
          <div ref={menuRef} role="menu" style={style}
            className="fixed z-50 min-w-[210px] max-w-[calc(100vw-16px)] bg-white border border-line rounded-xl shadow-lg py-1">
            {shown.map((g, gi) => !g.title ? (
              <div key={"g" + gi}>{g.list.map((it, k) => itemBtn(it, "u" + k))}</div>
            ) : (
              <div key={"g" + gi} className="border-t border-line first:border-0">
                <button type="button" aria-expanded={openAt === g.at}
                  onClick={() => setSec(openAt === g.at ? -2 : g.at)}
                  className={`flex w-full items-center justify-between gap-2 px-3.5 py-1.5 [@media(pointer:coarse)]:min-h-[44px] max-sm:min-h-[44px] text-[11px] font-bold hover:bg-paper2 ${/خطر/.test(g.title) ? "text-late" : "text-muted"}`}>
                  <span>{g.title} <span className="font-normal">({g.list.length})</span></span>
                  <span aria-hidden="true">{openAt === g.at ? "▾" : "◂"}</span>
                </button>
                {openAt === g.at && g.list.map((it, k) => itemBtn(it, g.at + "-" + k))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}


/**
 * إضافة ملاحظة أو مهمة.
 *
 * الملاحظة بلا موعد توثيق يُقرأ حين يُبحث عنه؛ ومع موعد تصير متابعة تأتي
 * إليك — تظهر على بطاقة العقار وفي ملخّص تليجرام الصباحي حتى تُغلق.
 */
function AddNote({ onAdd, unitWord }: {
  onAdd: (t: string, extra?: { due_date?: string | null; kind?: string }) => void;
  unitWord: string;
}) {
  const [t, setT] = useState("");
  const [kind, setKind] = useState("maintenance");
  const [due, setDue] = useState("");
  const submit = () => { if (t.trim()) { onAdd(t, { due_date: due || null, kind }); setT(""); setDue(""); } };
  return (
    <div className="border border-line rounded-xl p-3 mb-3 bg-paper">
      <div className="flex gap-2 mb-2">
        <input className="fld" value={t} onChange={(e) => setT(e.target.value)} aria-label="نص الملاحظة أو المهمة"
          placeholder={`ما الذي حدث أو يجب عمله؟ (تسريب في ${unitWord} 12 · تجديد رخصة · دهان السلالم)`}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
        <button className="btn btn-primary text-sm shrink-0" onClick={submit}>حفظ</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {Object.entries(NOTE_KINDS).map(([k, v]) => (
            /* (دراسة 29 أكتوبر 2026) كانت ~26px — 40px على الجوال كرقائق التصفية */
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={`text-[11px] min-h-[44px] px-3 sm:min-h-0 sm:px-2 sm:py-1 rounded-full border whitespace-nowrap ${kind === k ? "bg-deep text-goldSoft border-deep" : "border-line text-muted hover:text-deep"}`}>
              {v.icon} {v.label}
            </button>
          ))}
        </div>
        {/* كان حقل تاريخ خامًا يعرض dd/mm/yyyy بالإنجليزية وسط واجهة عربية
            تعرض التواريخ بالهجري. DateField يعطي التقويمين بمسمّياتهما. */}
        {/* كان <label> يلفّ الحقل كله فيرتبط بزرّ «ميلادي» (أول عنصر فيه) لا بخانة التاريخ —
            الآن يرتبط بالخانة نفسها بمعرّفها (30 سبتمبر 2026) */}
        <div className="flex items-center gap-1.5 text-[11px] text-muted ms-auto">
          <label htmlFor="note-due">ذكّرني في</label>
          <span className="w-full sm:w-52"><DateField id="note-due" value={due} onChange={(v) => setDue(v)} /></span>
        </div>
      </div>
      <p className="text-[10px] text-muted mt-1.5">
        بموعد: تصير مهمة تظهر على العقار وفي ملخّص تليجرام حتى تُغلق · بلا موعد: ملاحظة في السجل فقط.
      </p>
    </div>
  );
}

/**
 * (22 نوفمبر 2026 — طلب مكتب الأولى) دورة سداد مخصصة «كل N أشهر» (1–24) بجانب الدورات الثابتة.
 * تُحفظ بالصيغة m<N>؛ وما وافق دورة ثابتة (3 أشهر) يُطبَّع إليها (normalizeFreq).
 */
function CustomFreqButton({ value, onPick }: { value?: string | null; onPick: (f: Frequency) => void }) {
  const cur = customMonths(value);
  const [open, setOpen] = useState(!!cur);
  const [n, setN] = useState(String(cur || ""));
  const active = !!cur;
  return (
    <div className={`border-2 rounded-lg py-1.5 px-2 text-xs font-semibold transition flex items-center justify-center gap-1 ${active ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}
         onClick={() => { if (!open) setOpen(true); }} role="button" title="دورة بعدد أشهر تحدده بنفسك — مثل كل 5 أو 7 أشهر">
      {open ? (<>
        <span>كل</span>
        <input className="fld !py-0.5 !px-0 w-9 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" type="number" min={1} max={24} inputMode="numeric" value={n} autoFocus={!cur}
               onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, "").slice(0, 2); setN(v); const k = Number(v); if (k >= 1 && k <= 24) onPick(normalizeFreq(`m${k}`)); }} />
        <span>{Number(n) === 1 ? "شهر" : Number(n) === 2 ? "شهرين" : Number(n) >= 11 ? "شهرًا" : "أشهر"}</span>
      </>) : <span>أخرى…</span>}
    </div>
  );
}

/** تنبيه تحت الخانة — لا يمنع الحفظ */
function InputHint({ children }: { children: React.ReactNode }) {
  return <span role="status" className="block text-[11px] font-semibold text-[#8a5a11] mt-1 leading-relaxed">{children}</span>;
}

function Field({ label, hint, children }: { label: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    /* <label> يلفّ أزرارًا أحيانًا (دورة السداد، التقويم) — حارس النقرة في app/layout.tsx (LABEL_GUARD) */
    <label className="block">
      {/* كان العنوان والشرح في سطر واحد وبحجم واحد، فيصير النموذج جدارًا
          من النص. الشرح الآن سطر أصغر وأفتح تحت العنوان. */}
      <span className="block text-sm font-semibold mb-0.5">{label}</span>
      {hint && <span className="block text-[11px] text-muted font-normal mb-1 leading-relaxed">{hint}</span>}
      {children}
    </label>
  );
}

/**
 * إطار النوافذ (30 سبتمبر 2026).
 *
 * كانت لمسة على الخلفية تُغلق النافذة — ونموذج الوحدة خمسة عشر حقلًا على
 * الجوال، فلمسة بجانب الحقل تمحو كل ما كُتب بلا سؤال. الآن:
 *  • تتبّع «متّسخ» عامّ: أي كتابة أو اختيار داخل النافذة (input/change) يعلّمها.
 *  • الخلفية تُغلق النافذة النظيفة وحدها؛ والمتّسخة تسأل أولًا.
 *  • زرّ ✕ ظاهر في الزاوية، وEscape يُغلق — وكلاهما يسأل إن كان فيها إدخال.
 * أزرار «إلغاء» داخل النماذج قرار صريح فتبقى كما هي.
 */
function Shell({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  const dirty = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const tryClose = async () => {
    if (dirty.current && !(await wqConfirm("لديك إدخال لم يُحفظ في هذه النافذة.\n\nإغلاقها وتجاهل ما أدخلته؟"))) return;
    closeRef.current();
  };
  const tryCloseRef = useRef(tryClose);
  tryCloseRef.current = tryClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); tryCloseRef.current(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  /* (25 نوفمبر — التقييم الثالث) قارئ الشاشة يعلن عنوان النافذة: أول عنوان فيها يصير aria-labelledby */
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = boxRef.current; if (!box) return;
    const h = box.querySelector("h1,h2,h3") as HTMLElement | null; if (!h) return;
    if (!h.id) h.id = "dlg-" + Math.random().toString(36).slice(2, 9);
    box.setAttribute("aria-labelledby", h.id);
  }, []);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={(e) => { if (e.target === e.currentTarget) tryClose(); }}>
      <div role="dialog" aria-modal="true" ref={boxRef}
        className={`relative w-full ${wide ? "max-w-2xl" : "max-w-md"} bg-white rounded-2xl shadow-xl p-6 pt-11 max-h-[90vh] overflow-auto`}
        onInput={() => { dirty.current = true; }} onChange={() => { dirty.current = true; }}
        /* (28 نوفمبر — التقييم) «إلغاء» في النماذج يمرّ بنفس حارس ✕ وEsc: كان يُغلق ويُضيّع المُدخَل بلا سؤال */
        onClickCapture={(e) => { if ((e.target as HTMLElement).closest?.("[data-shell-cancel]")) { e.stopPropagation(); e.preventDefault(); tryClose(); } }}>
        {/* لاصق أعلى النافذة: في نموذج طويل يبقى ظاهرًا بعد التمرير */}
        <div className="sticky -top-9 h-0 -mt-9 mb-9 z-10">
          <button type="button" onClick={tryClose} aria-label="إغلاق" title="إغلاق (Esc)"
            className="absolute top-0 -left-4 w-11 h-11 grid place-items-center rounded-full bg-white/90 text-muted hover:text-deep hover:bg-paper2 text-lg leading-none">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** (26 ديسمبر 2026) عقار جديد: الاختياري مطويّ — النوع والاسم والمدينة تكفي للبدء. عند التعديل يظهر كل شيء */
function ExtraFields({ on, children }: { on: boolean; children: React.ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <details className="border border-line rounded-xl p-3 bg-paper">
      <summary className="cursor-pointer text-sm font-semibold text-deep min-h-[28px]">إعدادات إضافية <span className="text-xs text-muted font-normal">— اختيارية، تقدر تضيفها لاحقًا: الاستخدام، العدادات، التنبيه، فترة السماح</span></summary>
      <div className="space-y-3 mt-3">{children}</div>
    </details>
  );
}

/**
 * عدادات العقار الرئيسية (schema-v68): المصعد والخدمات والماء — غير عدادات الشقق.
 * مطويّة افتراضيًّا لعقار بلا عدادات: أغلب العقارات لا تحتاجها، والنموذج طويل.
 */
function MetersEditor({ value, onChange }: { value: PropertyMeter[] | null | undefined; onChange: (m: PropertyMeter[]) => void }) {
  const list: PropertyMeter[] = Array.isArray(value) ? value : [];
  const saved = cleanMeters(list);
  const set = (i: number, patch: Partial<PropertyMeter>) => onChange(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const add = (type: "elec" | "water") => list.length < MAX_METERS && onChange([...list, { type, label: "", account: "" }]);
  return (
    <details open={list.length > 0} className="border border-line rounded-xl p-3 bg-paper">
      <summary className="cursor-pointer text-sm font-semibold text-deep">
        عدادات العقار الرئيسية{" "}
        <span className="text-xs text-muted font-normal">— {saved ? metersCountLine(saved) : "المصعد، الخدمات، الماء… تظهر في تقرير المالك"}</span>
      </summary>
      <div className="space-y-2 mt-3">
        <p className="text-xs text-muted leading-relaxed">
          عدادات العمارة المشتركة فقط. عدادا كل شقة يُكتبان في بيانات الوحدة نفسها.
        </p>
        {list.map((m, i) => (
          <div key={i} className="grid grid-cols-[96px_1fr_36px] gap-2 items-center pb-2 border-b border-line last:border-b-0">
            <select className="fld text-sm" value={m.type} aria-label="نوع العداد"
              onChange={(e) => set(i, { type: e.target.value === "water" ? "water" : "elec" })}>
              <option value="elec">{METER_TYPE_AR.elec}</option>
              <option value="water">{METER_TYPE_AR.water}</option>
            </select>
            <input className="fld text-sm" value={m.label || ""} maxLength={40} aria-label="وصف العداد"
              onChange={(e) => set(i, { label: e.target.value })} placeholder={m.type === "water" ? "مثال: الخزان الرئيسي" : "مثال: المصعد"} />
            <input className="fld text-sm col-span-3 order-last" dir="ltr" inputMode="numeric" value={m.account || ""} maxLength={40} aria-label="رقم الحساب"
              onChange={(e) => set(i, { account: e.target.value })} placeholder="رقم الحساب" />
            <button type="button" className="w-9 h-9 grid place-items-center rounded-lg text-muted hover:text-late hover:bg-[#FBE9E7]"
              aria-label="حذف العداد" title="حذف العداد" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        {list.some((m) => !String(m.account || "").trim()) && (
          <p className="text-xs text-[#9A5B00]">العداد بلا رقم حساب لا يُحفظ.</p>
        )}
        <div className="flex gap-2 flex-wrap">
          <button type="button" className="btn btn-ghost text-xs" onClick={() => add("elec")} disabled={list.length >= MAX_METERS}>+ عداد كهرباء</button>
          <button type="button" className="btn btn-ghost text-xs" onClick={() => add("water")} disabled={list.length >= MAX_METERS}>+ عداد ماء</button>
        </div>
      </div>
    </details>
  );
}

function PropertyModal({ open, initial, orgName, officeVat = null, ownerNames = [], officeSoon = 10, officeImminent = 5, officeExpiring = 60, onClose, onSubmit, onDelete, onArchive, selfMode = false }: {
  open: boolean; initial?: Property; orgName: string; officeVat?: string | null; ownerNames?: string[]; officeSoon?: number; officeImminent?: number; officeExpiring?: number; onClose: () => void;
  onSubmit: (d: any) => void | Promise<void>; onDelete?: () => void; onArchive?: () => void;
  /** (v128) «أدير أملاكي بنفسي»: المالك هو صاحب الحساب افتراضيًّا، ولا أتعاب إدارة ما لم تكن مسجّلة */
  selfMode?: boolean;
}) {
  const [d, setD] = useState<any>(initial || { property_type: "residential", manager: orgName,
    ...(selfMode && orgName ? { owner_name: (ownerNames.length === 1 ? ownerNames[0] : orgName) } : {}) });
  /* الأتعاب تبقى ظاهرة لمن سجّلها سابقًا — الإخفاء لا يمحو إعدادًا قائمًا */
  const showFee = !selfMode || Number(initial?.mgmt_fee_pct) > 0 || Number((initial as any)?.mgmt_fee_amount) > 0;
  /* v78: ضغطتان سريعتان على «حفظ» كانتا تُنشئان عقارين — الزر يتعطّل حتى ينتهي الحفظ */
  const [busy, setBusy] = useState(false);
  /* الحالة تتأخر رسمةً واحدة — ضغطتان في اللحظة نفسها تريان busy=false كلتاهما. المرجع فوري. */
  const busyRef = useRef(false);
  if (!open) return null;
  return (
    <Shell onClose={onClose}>
      <h2 className="font-display font-bold text-deep text-xl mb-4">{initial ? "إعدادات العقار" : "عقار جديد"}</h2>
      <div className="space-y-3">
        <Field label="نوع العقار">
          <div className="grid grid-cols-3 gap-2">
            {PROPERTY_TYPES.map((pt) => (
              <button key={pt.value} type="button" onClick={() => setD({ ...d, property_type: pt.value })}
                className={`border-2 rounded-xl p-2.5 text-center text-xs font-semibold transition ${
                  d.property_type === pt.value ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
                <div className="text-lg mb-0.5">{pt.icon}</div>{pt.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="اسم العقار"><input className="fld" value={d.name || ""} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="برج الياسمين" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="المدينة"><input className="fld" value={d.city || ""} onChange={(e) => setD({ ...d, city: e.target.value })} placeholder="الرياض" /></Field>
          <Field label="الحي / العنوان"><input className="fld" value={d.address || ""} onChange={(e) => setD({ ...d, address: e.target.value })} placeholder="حي الياسمين" /></Field>
        </div>
        <Field label="المالك" hint={selfMode ? "اسمك أو اسم العائلة — يجمع عقاراتك في كشف سنوي واحد ورابط واحد تشاركه مع أهلك" : "يجمع عقاراته في كشف حساب واحد — اختر اسمًا موجودًا أو اكتب جديدًا"}>
          <input className="fld" list="watheq-owner-names" value={d.owner_name || ""} onChange={(e) => setD({ ...d, owner_name: e.target.value })} placeholder="مثال: عبدالله بن سعد" />
          <datalist id="watheq-owner-names">{ownerNames.map((n) => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="جوال المالك" hint="اختياري — يظهر زر «إبلاغ المالك» في صف الوحدة حين ينتهي عقدها أو تتأخر ولا يتجاوب المستأجر">
          <input className="fld" dir="ltr" inputMode="tel" maxLength={20} value={d.owner_phone || ""} onChange={(e) => setD({ ...d, owner_phone: e.target.value })} placeholder="05xxxxxxxx" />
        </Field>
        {/* «اسم المالك أو المكتب» أزيل: هو في الكود «مدير العقار» ولا يظهر في مستند إلا
            إن فرغ اسم المُصدِر في الإعدادات، وقيمته اسم المكتب أصلًا — لكن تسميته جعلت
            المكتب يكتب فيه اسم المالك مرتين (أو هنا لا في «المالك» فلا يُجمَّع كشفه).
            يبقى محفوظًا كما هو (اسم المكتب افتراضيًّا عند الحفظ). */}
        {/* الاستخدام (عوائل/عزّاب) للعمارة والفيلا فقط — لا معنى له لمعرض أو مستودع */}
        <ExtraFields on={!initial}>
        {(["residential", "mixed", "villa"].includes(d.property_type || "residential") || d.usage) && (
          <Field label="استخدام العقار" hint="يظهر في المستندات والإعلانات">
            <select className="fld" value={d.usage || ""} onChange={(e) => setD({ ...d, usage: e.target.value })}>
              <option value="">— غير محدد —</option>
              {Object.entries(PROPERTY_USAGE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        )}
        <MetersEditor value={d.meters} onChange={(m) => setD({ ...d, meters: m })} />
        {/* نوافذ التنبيه لهذا العقار: الافتراضي من إعدادات المكتب — تُغيَّر نادرًا */}
        <details open={d.expiring_days != null || d.soon_days != null || d.imminent_days != null} className="border border-line rounded-xl p-3 bg-paper">
          <summary className="cursor-pointer text-sm font-semibold text-deep">إعدادات التنبيه لهذا العقار <span className="text-xs text-muted font-normal">— اختيارية، الافتراضي من إعدادات المكتب</span></summary>
          <div className="space-y-3 mt-3">
            <Field label="تنبيه انتهاء العقد قبله بـ (يوم)" hint={`فارغ = افتراضي المكتب (${daysAr(officeExpiring)}) — يظهر باللون الأحمر ضمن «ينتهي قريبًا»`}>
              <input className="fld" type="number" min={1} max={180} value={d.expiring_days ?? ""} onChange={(e) => setD({ ...d, expiring_days: e.target.value === "" ? null : Number(e.target.value) })} placeholder={String(officeExpiring)} />
            </Field>
            <Field label="«قريب» — قبل الاستحقاق بـ (يوم)" hint={`فارغ = إعداد المكتب (${daysAr(officeSoon)})`}>
              <input className="fld" type="number" min={1} max={60} value={d.soon_days ?? ""} onChange={(e) => setD({ ...d, soon_days: e.target.value === "" ? null : Number(e.target.value) })} placeholder={`افتراضي المكتب: ${officeSoon}`} />
            </Field>
            <Field label="«مستحق» — قبل الاستحقاق بـ (يوم)" hint={`فارغ = إعداد المكتب (${daysAr(officeImminent)}) — أقل من «قريب»`}>
              <input className="fld" type="number" min={1} max={60} value={d.imminent_days ?? ""} onChange={(e) => setD({ ...d, imminent_days: e.target.value === "" ? null : Number(e.target.value) })} placeholder={`افتراضي المكتب: ${officeImminent}`} />
            </Field>
          </div>
        </details>

        <div className="block">
          <span className="block text-sm font-semibold mb-1">فترة السماح (أيام) <span className="text-muted font-normal text-xs">— لا تُحتسب الدفعة متأخرة خلالها</span></span>
          <div className="flex gap-2 flex-wrap">
            {[0, 3, 5, 7].map((g) => (
              <button key={g} type="button" onClick={() => setD({ ...d, grace_days: g })}
                className={`border-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  (Number(d.grace_days) || 0) === g ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
                {g === 0 ? "بدون" : `${g} أيام`}
              </button>
            ))}
            <input className="fld max-w-[90px]" type="number" min={0} max={30} placeholder="مخصّص"
              value={[0, 3, 5, 7].includes(Number(d.grace_days) || 0) ? "" : (d.grace_days ?? "")}
              onChange={(e) => setD({ ...d, grace_days: e.target.value })} />
          </div>
        </div>
        </ExtraFields>

        {showFee && (<>
        <Field label="أتعاب الإدارة" hint={d.mgmt_fee_mode === "fixed"
          ? ((d.mgmt_fee_period || "month") === "month" ? "مبلغ ثابت يُخصم كل شهر في تقرير المالك (كشف شهرَين = مرتان)"
            : d.mgmt_fee_period === "once" ? "يُخصم مرة واحدة فقط في التقرير الذي تقع فيه فترتُه على تاريخ الاستحقاق"
            : "يُخصم في كل تقرير يقع في فترته استحقاق: التاريخ المحدد ثم كل " + (d.mgmt_fee_period === "half" ? "6 أشهر" : "سنة") + " بعده")
          : "اختياري — نسبة من المحصَّل تُخصم ويظهر الصافي في تقرير المالك"}>
          <div className="flex gap-2 items-stretch flex-wrap">
            <div className="flex rounded-lg border border-line overflow-hidden shrink-0">
              <button type="button" onClick={() => setD({ ...d, mgmt_fee_mode: "pct" })} className={`px-3 py-2 text-xs font-semibold ${d.mgmt_fee_mode !== "fixed" ? "bg-deep text-white" : "bg-white text-deep"}`}>نسبة %</button>
              <button type="button" onClick={() => setD({ ...d, mgmt_fee_mode: "fixed", mgmt_fee_period: d.mgmt_fee_period || "month" })} className={`px-3 py-2 text-xs font-semibold ${d.mgmt_fee_mode === "fixed" ? "bg-deep text-white" : "bg-white text-deep"}`}>مبلغ ثابت</button>
            </div>
            {d.mgmt_fee_mode === "fixed" ? (
              <>
                <input className="fld flex-1 min-w-[8rem]" type="number" min={0} step={1} placeholder="المبلغ بالريال"
                  value={d.mgmt_fee_amount ?? ""} onChange={(e) => setD({ ...d, mgmt_fee_amount: e.target.value })} />
                <select className="fld shrink-0 w-auto" value={d.mgmt_fee_period || "month"}
                  onChange={(e) => setD({ ...d, mgmt_fee_period: e.target.value, mgmt_fee_on: e.target.value === "month" ? null : (d.mgmt_fee_on || new Date().toISOString().slice(0, 10)) })}>
                  {FEE_PERIODS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                </select>
                {(d.mgmt_fee_period || "month") !== "month" && (
                  <label className="flex items-center gap-2 text-xs text-ink shrink-0">
                    <span>تاريخ الاستحقاق</span>
                    <input className="fld w-auto" type="date" value={d.mgmt_fee_on || ""} onChange={(e) => setD({ ...d, mgmt_fee_on: e.target.value })} />
                  </label>
                )}
              </>
            ) : (
              <input className="fld flex-1" type="number" min={0} max={100} step={0.5} placeholder="مثال: 5"
                value={d.mgmt_fee_pct ?? ""} onChange={(e) => setD({ ...d, mgmt_fee_pct: e.target.value })} />
            )}
          </div>
          {(Number(d.mgmt_fee_pct) > 0 || (d.mgmt_fee_mode === "fixed" && Number(d.mgmt_fee_amount) > 0)) && (
            <label className="flex items-start gap-2 mt-2 cursor-pointer text-xs">
              <input type="checkbox" className="w-4 h-4 accent-[#B8791F] mt-0.5" checked={!!d.fee_vat_inclusive} onChange={(e) => setD({ ...d, fee_vat_inclusive: e.target.checked })} />
              <span><b>الأتعاب شاملة ضريبة القيمة المضافة</b> — افتراضيًّا الضريبة (15%) تُضاف فوق الأتعاب. فعّل هذا إن كان اتفاقك مع المالك «{d.mgmt_fee_mode === "fixed" ? "المبلغ" : "النسبة"} شامل الضريبة».
                الضريبة على أتعاب الإدارة واجبة حتى للعقار السكني — وتُفرض فقط إن كان لمكتبك رقم ضريبي صحيح في الإعدادات.</span>
            </label>
          )}
          {/* (v123) «كل فترة على نسبتها» */}
          {initial?.id && (String(initial.mgmt_fee_pct ?? "") !== String(d.mgmt_fee_pct ?? "") || (initial.mgmt_fee_mode || "pct") !== (d.mgmt_fee_mode || "pct") || String(initial.mgmt_fee_amount ?? "") !== String(d.mgmt_fee_amount ?? "")) && (
            <p className="text-[11px] text-[#8a5a11] mt-1.5">يسري التغيير على كشوف الشهر الجاري وما بعده — الأشهر المنتهية تبقى على الإعداد السابق.</p>
          )}
        </Field>
        </>)}

        <div className="border border-line rounded-xl p-3 bg-paper">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-[#B8791F]" checked={!!d.vat_enabled}
              onChange={(e) => setD({ ...d, vat_enabled: e.target.checked })} />
            <span className="text-sm font-semibold">تطبيق ضريبة القيمة المضافة (15%)</span>
          </label>
          <p className="text-xs text-muted mt-1.5 leading-relaxed">
            تُفصل قيمة الإيجار الأساسي عن الضريبة في كشوف الحساب والفواتير.
            {isCommercial(d.property_type) ? " الإيجار التجاري خاضع للضريبة إن كان المؤجّر مسجّلًا فيها؛ والسكني معفى." : ""}
          </p>
          {/* (محاكاة 10 ديسمبر 🔴) الضريبة تُحسب في التقارير والتذكير حتى بلا رقم ضريبي للمؤجّر — من لم يسجّل لا يحصّلها */}
          {d.vat_enabled && !isValidVatNo(d.rent_seller === "owner" ? d.owner_vat_number : officeVat) && (
            <p className="text-xs mt-2 rounded-lg px-3 py-2 bg-[#FBE9E7] border border-[#F5C6C2] text-[#a5322c] leading-relaxed">
              ⚠️ لا رقم ضريبي صحيح {d.rent_seller === "owner" ? "للمالك (أضفه في بيانات المالك)" : "للمكتب (أضفه من الإعدادات ← بيانات المكتب)"}.
              من لم يسجّل في ضريبة القيمة المضافة لا يحصّلها: بدونه لا تُحتسب الضريبة في الكشوف والتقارير والتذكير حتى تضيفه.
            </p>
          )}
          {d.vat_enabled && (
            <div className="mt-3 border-t border-line pt-3">
              <span className="block text-sm font-semibold mb-1">المطالبة/الفاتورة باسم من؟</span>
              <div className="flex gap-2 flex-wrap">
                {([["office", "المكتب — عقد الإيجار باسم المكتب"], ["owner", "المالك — المكتب وكيل عنه"]] as const).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setD({ ...d, rent_seller: k })}
                    className={`border-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      (d.rent_seller === "owner" ? "owner" : "office") === k ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>{l}</button>
                ))}
              </div>
              {d.rent_seller === "owner" ? (
                <div className="grid sm:grid-cols-2 gap-3 mt-3">
                  <Field label="الرقم الضريبي للمالك" hint={d.owner_vat_number && !isValidVatNo(d.owner_vat_number) ? "غير صحيح — 15 رقمًا يبدأ وينتهي بـ3" : "إن كان المالك مسجَّلًا في الضريبة: رقمه يُطبع في المطالبة. بدون رقم صحيح لا يُصدر مستند فيه ضريبة باسمه"}>
                    <input className="fld" dir="ltr" inputMode="numeric" maxLength={20} value={d.owner_vat_number || ""} placeholder="3xxxxxxxxxxxxx3"
                      onChange={(e) => setD({ ...d, owner_vat_number: e.target.value })} />
                  </Field>
                  <Field label="عنوان المالك" hint="فارغ = عنوان العقار">
                    <input className="fld" maxLength={200} value={d.owner_address || ""} onChange={(e) => setD({ ...d, owner_address: e.target.value })} />
                  </Field>
                  <p className="sm:col-span-2 text-[11px] text-muted leading-relaxed">
                    تصدر الفاتورة باسم المالك («{(d.owner_name || "").trim() || "اسم المالك أعلاه"}») ورقمه الضريبي، مكتوبًا عليها «صدرت نيابةً عن المورّد»، بلا بيانات المكتب.
                    إصدار المكتب فواتير نيابةً عن المالك يتطلب موافقة هيئة الزكاة والضريبة والجمارك وإشعارها باتفاقكما (دليل الوكلاء، البند 11.1.1) — أو يصدرها المالك بنفسه.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-muted mt-2 leading-relaxed">
                  تصدر باسم المكتب ورقمه الضريبي من الإعدادات. يصحّ هذا حين يوقّع المكتب عقد الإيجار باسمه مؤجّرًا؛
                  أما إن كان العقد باسم المالك فاختر «المالك».
                </p>
              )}
            </div>
          )}
          {d.vat_enabled && (
            <div className="grid grid-cols-2 gap-3 mt-3">
              <Field label="نسبة الضريبة %">
                <input className="fld" type="number" value={d.vat_rate ?? 15} onChange={(e) => setD({ ...d, vat_rate: e.target.value })} />
              </Field>
              {/* «غير شاملة» لا يُعرض للإعداد الجديد: يجعل المسجَّل غير المقبوض
                  (العدّاد بالأساس والمستأجر يدفع الضريبة فوقه) وهو أكثر وضع ظهرت فيه
                  أخطاء. العقار المضبوط عليه أصلًا يبقى كما هو ويعمل صحيحًا. */}
              {initial?.vat_inclusive === false ? (
                <Field label="الإيجار الذي تكتبه في الوحدات">
                  <select className="fld" value={d.vat_inclusive === false ? "ex" : "in"}
                    onChange={(e) => setD({ ...d, vat_inclusive: e.target.value === "in" })}>
                    <option value="in">شاملة الضريبة</option>
                    <option value="ex">غير شاملة (تُضاف فوقها)</option>
                  </select>
                </Field>
              ) : (
                <Field label="الإيجار الذي تكتبه في الوحدات">
                  <div className="fld bg-paper text-muted text-sm">شاملة الضريبة — أدخل الإيجار كما يدفعه المستأجر</div>
                </Field>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-2 mt-6">
        <button type="button" data-shell-cancel className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
        <button type="button" className="btn btn-gold flex-1 justify-center" disabled={!(d.name || "").trim() || busy}
          title={!(d.name || "").trim() ? "أدخل اسم العقار أولًا" : "حفظ"}
          style={!(d.name || "").trim() ? { opacity: .5, cursor: "not-allowed" } : undefined}
          onClick={async () => { if (busyRef.current) return; busyRef.current = true; setBusy(true); try { await onSubmit(d); } finally { busyRef.current = false; setBusy(false); } }}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button>
      </div>
      {!(d.name || "").trim() && <p className="text-xs text-late mt-3 text-center">اسم العقار مطلوب لتفعيل الحفظ.</p>}
      {/* كان رابطًا أحمر ملاصقًا لزرّي حفظ وإلغاء بلا فاصل — وحذف العقار
          يأخذ وحداته وعقوده ودفعاته. نفس معالجة «حذف الحساب» في الإعدادات:
          قسم مستقلّ بإطار وتحذير وتوجيه لتصدير نسخة أولًا. */}
      {onArchive && (
        <div className="mt-6 border border-line bg-white rounded-xl p-3.5">
          <div className="text-sm font-bold text-deep mb-1">🗄️ لم تعد تدير هذا العقار؟</div>
          <p className="text-xs text-muted leading-relaxed mb-3">
            أرشفه بدل حذفه: يختفي من اللوحة والتذكيرات ولا يُعدّ في وحدات اشتراكك، وتبقى دفعاته وتقاريره وسنداته كما هي. تسترجعه متى شئت.
          </p>
          <button type="button" className="btn btn-ghost text-xs" onClick={onArchive}>أرشفة العقار</button>
        </div>
      )}
      {onDelete && (
        <div className={`${onArchive ? "mt-3" : "mt-6"} border border-[#F5C6C2] bg-[#FFF5F4] rounded-xl p-3.5`}>
          <div className="text-sm font-bold text-[#a5322c] mb-1">⚠️ منطقة خطرة</div>
          <p className="text-xs text-[#7a3b36] leading-relaxed mb-3">
            حذف العقار يأخذ معه كل وحداته وعقودها ودفعاتها ومصروفاتها وملاحظاتها — بلا رجعة.
            إن أردت نسخة، صدّرها أولًا من الإعدادات.
          </p>
          <button type="button" className="btn text-xs" style={{ background: "#a5322c", color: "#fff" }} onClick={onDelete}>
            حذف العقار نهائيًّا
          </button>
        </div>
      )}
    </Shell>
  );
}

/**
 * الخطوة 2 من 3 بعد إضافة العقار (v78).
 *
 * ثلاثة طرق للوحدات بحسب حال المكتب: وحدة بمستأجرها الآن، أو ملف Excel
 * لمن عنده قائمة، أو «عمارة جديدة/فاضية» تُنشأ وحداتها مرقّمة دفعة واحدة.
 */
function AfterPropModal({ propertyName, unitWord, demo, onAddUnit, onBulk, onClose }: {
  propertyName: string; unitWord: string; demo?: boolean;
  onAddUnit: () => void; onBulk: (count: number, start: number, rent: number, prefix: string) => Promise<void>; onClose: () => void;
}) {
  const [bulkOpen, setBulkOpen] = useState(false);
  const [count, setCount] = useState("10");
  const [start, setStart] = useState("101");
  const [prefix, setPrefix] = useState("");
  const [rent, setRent] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const n = Math.floor(Number(count) || 0), first = Math.floor(Number(start) || 0);
  const valid = n >= 1 && n <= 200 && first >= 0;
  return (
    <Shell onClose={onClose}>
      <div className="text-center">
        <div className="text-3xl mb-1">✅</div>
        <h2 className="font-display font-bold text-deep text-xl">أُضيف «{propertyName}»</h2>
        <p className="text-muted text-sm mt-1">الخطوة 2 من 3: أدخل {unitWord === "شقة" ? "شققه" : "وحداته"} — ثم سجّل أول دفعة.</p>
      </div>
      <div className="flex flex-col gap-2 mt-5">
        <button type="button" className="btn btn-gold w-full justify-center py-3" onClick={onAddUnit}>+ أضف أول {unitWord} بمستأجرها</button>
        <Link href="/dashboard/property/import" className="btn btn-ghost w-full justify-center"
          onClick={(e) => { if (demo) { e.preventDefault(); onClose(); } }}>عندك قائمة؟ ارفعها من Excel دفعة واحدة</Link>
        <button type="button" className="btn btn-ghost w-full justify-center" onClick={() => setBulkOpen(!bulkOpen)} aria-expanded={bulkOpen}>
          {bulkOpen ? "▾" : "◂"} عمارة جديدة أو وحدات فاضية؟ أنشئها مرقّمة مرة وحدة
        </button>
      </div>
      {bulkOpen && (
        <div className="border border-line rounded-xl p-3 mt-3 bg-paper text-right">
          <div className="grid grid-cols-2 gap-3">
            <Field label="كم وحدة؟"><input className="fld" type="number" min={1} max={200} value={count} onChange={(e) => setCount(e.target.value)} /></Field>
            <Field label="أول رقم"><input className="fld" type="number" min={0} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="بادئة (اختياري)" hint="مثل: م للمحلات ← م1، م2"><input className="fld" maxLength={10} value={prefix} onChange={(e) => setPrefix(e.target.value)} /></Field>
            <Field label="الإيجار المعتاد (ريال)" hint="اختياري — يُعدَّل لكل وحدة"><input className="fld" type="number" min={0} value={rent} onChange={(e) => setRent(e.target.value)} placeholder="2500" /></Field>
          </div>
          {valid && (
            <p className="text-[12px] text-muted mt-2 leading-relaxed">
              تُنشأ {n} {n === 1 ? "وحدة" : "وحدات"} شاغرة: {prefix.trim()}{first}{n > 1 ? ` … ${prefix.trim()}${first + n - 1}` : ""}.
              بعدها اضغط «🔑 تأجير» على كل وحدة لتسجيل مستأجرها حين تصل لها.
            </p>
          )}
          <button type="button" className="btn btn-gold w-full justify-center mt-3" disabled={!valid || busy}
            onClick={async () => { if (busyRef.current) return; busyRef.current = true; setBusy(true); try { await onBulk(n, first, Number(rent) || 0, prefix); } finally { busyRef.current = false; setBusy(false); } }}>
            {busy ? "جارٍ الإنشاء…" : valid ? `أنشئ ${countAr(n, "وحدة واحدة", "وحدتين", "وحدات", "وحدة")}` : "أدخل عددًا من 1 إلى 200"}
          </button>
        </div>
      )}
      <button type="button" className="text-sm text-muted underline underline-offset-4 mt-4 w-full" onClick={onClose}>لاحقًا</button>
    </Shell>
  );
}

function TenantModal({ open, initial, unitWord, error, saving, onClose, onSubmit, vatEnabled = false, property = null, payInfo = null }: {
  open: boolean; initial?: Tenant; unitWord: string; onClose: () => void; onSubmit: (d: any) => void;
  /** (جولة 4 · F1b) دفعات الوحدة: الكل، وما في المدة الحالية — null = لم تُقرأ */
  payInfo?: { any: number; inTerm: number } | null;
  /** العقار — ليُعرض المتأخر المستنتَج شاملًا الضريبة في وضع «مضافة فوق الإيجار» */
  property?: any;
  /** حقل ضريبة الوحدة يظهر فقط لعقار مفعّلة ضريبته — كان يظهر لكل عمارة سكنية */
  vatEnabled?: boolean;
  /** سبب فشل الحفظ — يُعرض بجانب الزر لا في أعلى الصفحة */
  error?: string | null;
  saving?: boolean;
}) {
  const [d, setD] = useState<any>(initial || { payment_frequency: "monthly", contract_start: today() });
  /* لقطة العدّادات لحظة الفتح — يقارن بها الحفظ ويحرس بها التزامن (30 سبتمبر 2026) */
  const [init0] = useState(() => initial ? { paid_periods: initial.paid_periods ?? null, carried_debt: (initial as any).carried_debt ?? null, partial_amount: (initial as any).partial_amount ?? null } : null);
  /* ردود المكتب على التنبيهات (Advisory). «أول استحقاق» المحفوظ سابقًا مؤكَّد من قبل —
     لا يُسأل عنه في كل حفظ لبيانات راجعها المكتب (كما كان confirm يفعل). */
  const [adv, setAdv] = useState<Record<string, AdvAnswer>>(() => {
    const fd = initial && (initial as any).first_due ? String((initial as any).first_due).slice(0, 10) : "";
    const m: Record<string, AdvAnswer> = {};
    if (fd) m.due = { choice: "ack", sig: fd, note: `أول دفعة في ${arDate(fd)} — مؤكَّد سابقًا` };
    return m;
  });
  const answer = (k: string, a: AdvAnswer) => { setAdv((m) => ({ ...m, [k]: a })); setLocalErr(null); };
  const unanswer = (k: string) => setAdv((m) => { const n = { ...m }; delete n[k]; return n; });
  /**
   * «المستأجر ساكن الآن؟» — أول سؤال عند الإضافة، قبل التواريخ.
   *
   * مكتب عمرو باعبدالله أدخل «موعد الدفعة القادمة» في «بداية العقد» 33 مرة
   * رغم الشريط الأصفر وتأكيد الحفظ: كلاهما يأتي بعد أن اقتنع أن التاريخ صحيح،
   * و«موافق» هو الافتراضي. فالسؤال الآن قبل التاريخ، و«ساكن الآن» يرفض بداية
   * بعد اليوم بلا طريق للتجاوز — ويعرض له الدفعة القادمة محسوبة ليرى التاريخ
   * الذي كان سيكتبه في مكانه الصحيح. (15 من الـ33 كتبوا التاريخ نفسه في «البداية»
   * و«أول استحقاق» — فهموهما سؤالًا واحدًا.) التعديل لا يمرّ بهذا: حمايته v49.
   */
  /* «fresh»: ساكن من قبل، والقديم مسوّى خارج وثيق (عمارة ورثة بلا عقد إيجار مثلًا) —
     المتابعة من دفعته القادمة. كان المكتب مضطرًّا لاختيار «لم يسكن بعد» وهو ساكن. */
  const [occ, setOcc] = useState<"" | "current" | "new" | "fresh">("");
  const [localErr, setLocalErr] = useState<string | null>(null);
  /* (28 ديسمبر 2026) التنبيه بعد مغادرة الخانة لا أثناء الكتابة */
  const [left, setLeft] = useState<{ phone?: boolean; nid?: boolean }>({});
  /* (28 نوفمبر — التقييم) سبب الرفض يُمرَّر إليه تلقائيًّا ويقرؤه القارئ الآلي — على الجوال كان تحت الطيّة */
  const errBoxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const msg = localErr || error;
    if (!msg || !errBoxRef.current) return;
    try {
      /* (28 نوفمبر — التقييم) الخانة المقصودة نفسها تُميَّز بإطار أحمر ويُنقل إليها المؤشر؛
         وإن لم تُعرف الخانة يُمرَّر إلى رسالة السبب كما كان. */
      const root = (errBoxRef.current.closest("[role=dialog]") || document) as ParentNode;
      document.querySelectorAll(".wq-field-err").forEach((el) => el.classList.remove("wq-field-err"));
      const MAP: [RegExp, RegExp][] = [
        [/دفعة الإيجار/, /دفعة الإيجار/], [/تاريخ البداية|بداية العقد/, /بداية العقد|موعد/],
        [/الرقم الضريبي/, /الرقم الضريبي/], [/اسم المستأجر/, /اسم المستأجر/], [/دورة السداد/, /دورة السداد/],
      ];
      let target: HTMLElement | null = null;
      for (const [m, lbl] of MAP) {
        if (!m.test(msg)) continue;
        const label = Array.from(root.querySelectorAll("label")).find((l) => lbl.test(l.textContent || ""));
        target = (label?.querySelector("input, select, textarea") as HTMLElement | null) || null;
        if (target) break;
      }
      if (target) {
        target.classList.add("wq-field-err");
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.focus({ preventScroll: true });
        const clear = () => { target?.classList.remove("wq-field-err"); target?.removeEventListener("input", clear); };
        target.addEventListener("input", clear);
      } else {
        errBoxRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        errBoxRef.current.focus({ preventScroll: true });
      }
    } catch { /* */ }
  }, [localErr, error]);
  const [extraOpen] = useState(() => !!(initial && ((initial as any).first_due || (initial as any).national_id || (initial as any).phone2 || Number((initial as any).carried_debt) > 0
    || (initial as any).contract_no || (initial as any).elec_account || (initial as any).water_account || (initial as any).meter_elec_in
    || (initial as any).meter_water_in || ((initial as any).vat_mode && (initial as any).vat_mode !== "auto"))));
  if (!open) return null;
  /* (12 أكتوبر 2026) النهاية في المعاينة تُشتق كما سيحفظها الحفظ (derivedEndDate) — كانت المعاينة
     تقرأ contract_end المخزَّن القديم، فبعد تغيير الدورة أو المدة تعرض «ينتهي مارس 2028» والحفظ سيكتب غيرها */
  const preview = d.contract_start && d.rent_amount ? contractState({ ...d, contract_end: null, paid_periods: d.paid_periods || 0 }) : null;
  /**
   * بداية في المستقبل بلا دفعات: في بيانات المكاتب الحقيقية 25 عقدًا من 216
   * (11%) — مكتب يبدأ مع وثيق في منتصف سنة العقد فيُدخل «موعد الدفعة
   * القادمة» في «بداية العقد» بعدّاد صفر. الأقساط القادمة تصحّ، لكن نهاية
   * العقد تُحسب سنة من الدفعة القادمة (فيطالب بأقساط بعد انتهائه الحقيقي)،
   * والكشف يقول «المسدَّد 0» لمستأجر منتظم منذ أشهر.
   */
  const startISO = String(d.contract_start || "").slice(0, 10);
  /* v78: «تأجير» وحدة أُنشئت شاغرة ولم تُؤجَّر قط = إضافة مستأجر جديد فعليًّا */
  const isFill = !!(initial as any)?._fill;
  const isNew = !initial || isFill;
  const askOcc = isNew && String(d.status) !== "vacated";
  /* v78: الإيجار شرط للوحدة المؤجّرة الجديدة — كانت تُحفظ «0 / شهر» بصمت ثم يرفض ✔ */
  const rentMissing = isNew && String(d.status) !== "vacated" && !(Number(d.rent_amount) > 0);
  /* v78: «مسدَّد حتى» اختيار صريح للساكن الحالي — كان الافتراضي «لم يدفع» فيظهر
     مستأجر منتظم منذ مارس متأخرًا 20,000 ريال لمن لم ينتبه للخانة */
  /* (12 أكتوبر 2026 — حادثة «حافظ») تغيير الدورة لعقد عليه دفعات: القائمة تطلب اختيارًا صريحًا.
     كان الحارس لا يقبل إلا قيمةً تختلف عن القديمة — فإن كان الصحيح هو العدد نفسه (دفعتان
     نصف سنوية صارتا دفعتين ربع سنوية) استحال الحفظ، واختيار الخيار نفسه لا يطلق onChange. */
  const cycleChangedPaid = !!initial && !isFill && Number((initial as any).paid_periods) > 0
    && (d.payment_frequency || "monthly") !== ((initial as any).payment_frequency || "monthly");
  const paidUnpicked = ((askOcc && occ === "current") || cycleChangedPaid) && !d._paidPicked;
  const futureStartQ = !!startISO && startISO > today() && !(Number(d.paid_periods) > 0)
    && String(d.status) !== "vacated" && !askOcc;
  const startTooLate = askOcc && occ === "current" && !!startISO && startISO > today();
  const dueGap = String(d.status) !== "vacated" ? firstDueGap(startISO, d.first_due ? String(d.first_due).slice(0, 10) : null) : null;
  const fdISO = d.first_due ? String(d.first_due).slice(0, 10) : "";
  const freqNow = String(d.payment_frequency || "monthly");
  const rentOdd = String(d.status) !== "vacated" ? rentOddity(Number(d.rent_amount) || 0, freqNow) : null;
  const rentSig = `${Number(d.rent_amount) || 0}|${freqNow}`;
  const overPaid = Number(d.paid_periods) > 0 && Number(d.contract_periods) > 0 && Number(d.paid_periods) > Number(d.contract_periods);
  const overSig = `${Number(d.paid_periods)}/${Number(d.contract_periods)}`;
  const unvacating = !!initial && String(initial.status || "active") === "vacated" && String(d.status) !== "vacated" && !!payInfo && payInfo.any > 0;
  /* التنبيهات الظاهرة بلا رد — الحفظ ينتظرها. (startTooLate خطأ لا يُتجاوز: حارسه أدناه) */
  const isAnswered = (k: string, sig: string) => adv[k]?.sig === sig;
  const fixedNow = (k: string, sig: string) => adv[k]?.choice === "fix" && adv[k].sig === sig;
  /* (27 ديسمبر 2026 — التميز، الملحم 6) غيّر «مسدَّد حتى» وعنده سداد جزئي: الجزئي كان ينتقل بصمت
     لأول دفعة بعد المختارة، فاختفى إيجار شهر (902 صارت 2) رغم رسالة تأكيد فيها المبلغ. لذلك سؤال
     لا يُحفظ بلا جوابه: الشهر المختار ناقص، أم كامل، أم المبلغ للشهر الذي بعده؟ */
  const part0 = initial && !isFill ? Math.max(0, Number((initial as any).partial_amount) || 0) : 0;
  const was0 = Number(initial?.paid_periods) || 0, pickN = Number(d.paid_periods) || 0;
  const partQ = part0 > 0 && pickN > 0 && pickN !== was0 && String(d.status) !== "vacated" && String(initial?.status || "active") !== "vacated";
  const partSig = `${pickN}|${Number(d.partial_amount) || 0}`;
  const pendingAdv = [
    partQ && !isAnswered("part", partSig),
    rentOdd && !isAnswered("rent", rentSig),
    overPaid && !isAnswered("over", overSig),
    futureStartQ && !isAnswered("future", startISO),
    dueGap && !isAnswered("due", fdISO),
    unvacating && !isAnswered("unvac", "1"),
  ].filter(Boolean).length;
  /* تغيير الدورة بالمدة نفسها — كزرّ الدورة في النموذج (لا يُبقي «12 دفعة» لعقد صار سنويًّا) */
  const withFreq = (f: string) => {
    const mf = freqMonths(f), oldM = (Number(d.contract_periods) || 0) * (freqMonths(freqNow) || 0);
    return { ...d, payment_frequency: f, ...(oldM && mf && oldM % mf === 0 ? { contract_periods: oldM / mf } : {}) };
  };
  const FREQ_AR = new Proxy({} as Record<string, string>, { get: (_o, f: string) => freqLabel(f) });
  /* جدول الأقساط بالبيانات الحالية — لقائمة «مسدَّد حتى» والمعاينة */
  const sched: { n: number; date: string; status: string }[] = d.contract_start && Number(d.rent_amount) > 0
    ? buildSchedule({ ...d, paid_periods: Number(d.paid_periods) || 0 } as any) : [];
  /* فارغ = سنة بدورة العقد، كما يقول شرح الخانة (كان 12 لكل الدورات: عقد ربع سنوي
     فارغ يُعرض إجماليه ثلاث سنوات) */
  const defPeriods = defaultTermPeriods((d.payment_frequency || "monthly") as Frequency) || 12;
  const totalValue = (Number(d.rent_amount) || 0) * (Number(d.contract_periods) || defPeriods);
  return (
    <Shell onClose={onClose}>
      <h2 className="font-display font-bold text-deep text-xl mb-1">{isFill ? `تأجير ${unitTitle(unitWord, initial?.unit, "plain")}`.trim() : initial ? "تعديل الوحدة" : `${unitWord} جديدة`}</h2>
      {/**
        * وحدة شاغرة بلا مستأجر.
        *
        * كان النموذج يشترط اسم مستأجر، فمكتب يُدخل عمارة جديدة نصفها فارغ
        * لا يستطيع تسجيل الشواغر إلا باسم وهمي — فتختلط ببيانات حقيقية
        * ويُحسب لها إيجار. المفتاح يُسقط ما لا معنى له في الشاغرة ويُبقي
        * «الإيجار المطلوب» لأنه يفيد في عرض السعر وحساب الشغور.
        */}
      <label className="flex items-center gap-2.5 bg-paper border border-line rounded-xl p-3 mb-4 cursor-pointer">
        <input type="checkbox" className="w-4 h-4" checked={String(d.status) === "vacated"}
          onChange={(e) => setD({
            ...d,
            status: e.target.checked ? "vacated" : "active",
            /* (17 ديسمبر 2026) وحدة فُتحت شاغرة: إلغاء العلامة ثم إعادتها تُرجع عدّاد المستأجر السابق كما كان —
               كانت تصفّره فيُحسب عليه كل ما حلّ حتى إخلائه (التميز: 955 صارت 3,820) */
            ...(e.target.checked ? (initial && String(initial.status || "active") === "vacated"
                ? { paid_periods: initial.paid_periods ?? 0, partial_amount: initial.partial_amount ?? 0 }
                : { paid_periods: 0, partial_amount: 0 })
              /* (جولة 4 · F1b) إلغاء علامة وُضعت بالخطأ في هذا النموذج نفسه يُعيد العدّادات كما فُتح —
                 كانت تبقى صفرًا فيُحفظ المستأجر المنتظم «لم يدفع شيئًا» */
              : initial && String(initial.status || "active") !== "vacated" ? { paid_periods: initial.paid_periods ?? 0, partial_amount: initial.partial_amount ?? 0 } : {}),
          })} />
        <span className="text-sm">
          <b className="text-deep">الوحدة شاغرة</b>
          <span className="text-muted"> — بلا مستأجر حاليًّا. سجّلها الآن وأجّرها لاحقًا بزر «تأجير».</span>
        </span>
      </label>
      {initial && !isFill && String(initial.status || "active") !== "vacated" && String(d.status) === "vacated" && (
        <p data-testid="vacate-hint" className="-mt-2 mb-4 text-xs text-late leading-relaxed">
          لإخلاء مستأجر حالي: «إلغاء» ثم من قائمة الوحدة ⋯ «إنهاء العقد وإخلاء» — يسوّي الضمان ويوثّق التسليم ويُبقي دفعاته محسوبة له. هذا المربع لا يُخلي وحدة مؤجّرة.
        </p>
      )}
      {(unvacating || fixedNow("unvac", "fix")) && payInfo && (
        /* (جولة 4 · F1b) شاغرة ← مؤجّرة من المربّع: مدة إيجار جديدة — تنبيه داخل النافذة لا منع */
        <div data-testid="unvacate-notice" className="-mt-2 mb-4">
          <Advisory sig={unvacating ? "1" : "fix"} answer={adv.unvac}
            title="إلغاء «شاغرة» يبدأ مدة إيجار جديدة لهذه الوحدة"
            fixLabel="أبقِها شاغرة" onFix={() => { setD({ ...d, status: "vacated" }); answer("unvac", { choice: "fix", sig: "fix", note: "أُبقيت الوحدة شاغرة" }); }}
            ackLabel="أعي ذلك — ابدأ مدة جديدة" onAck={() => answer("unvac", { choice: "ack", sig: "1", note: "مدة إيجار جديدة — عدّاد الدفعات من الصفر" })}
            onUndo={() => { if (adv.unvac?.choice === "fix") setD({ ...d, status: "active" }); unanswer("unvac"); }}>
            عدّاد الدفعات يبدأ من الصفر، والدفعات المسجّلة سابقًا ({payInfo.any}) تبقى للمدة السابقة.
            {payInfo.inTerm > 0
              ? <> على المدة الحالية {payInfo.inTerm === 1 ? "دفعة مسجّلة" : `${payInfo.inTerm} دفعات مسجّلة`} — إن كان المقصود تصحيح بيانات العقد فأبقِ الوحدة كما هي وعدّل الحقول من «تعديل البيانات».</>
              : <> لمستأجر جديد: «إلغاء» ثم «🔑 تأجير جديد» على بطاقة الوحدة — يحفظ المستأجر السابق ودينه.</>}
          </Advisory>
        </div>
      )}
      <p className="text-sm text-muted mb-4">أدخل تاريخ البداية والدورة والقيمة — والنظام يستنتج بقية التواريخ والدفعات تلقائيًّا.</p>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={<>اسم المستأجر <span className="text-late" title="حقل مطلوب">*</span></>}>
            <input id="tenant-name" className={`fld ${String(d.status) !== "vacated" && !(d.name || "").trim() ? "border-late" : ""}`}
              value={d.name || ""} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </Field>
          <Field label={/\s/.test(unitWord) ? "رقم الوحدة" : `رقم ال${unitWord}`}><input className="fld" value={d.unit || ""} onChange={(e) => setD({ ...d, unit: e.target.value })} placeholder="101" />
            {(() => { const same = sameUnitNo((property?.tenants || []) as any[], d.unit, (initial as any)?.id);
              return same.length ? <InputHint>الرقم نفسه موجود في العقار: {String(same[0].name || "شاغرة")}</InputHint> : null; })()}</Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={isNew && String(d.status) !== "vacated" ? "دفعة الإيجار (ريال) *" : "دفعة الإيجار (ريال)"} hint={(() => {
            const st = freqMonths(d.payment_frequency || "monthly");
            const r = Number(d.rent_amount) || 0;
            return r > 0 && st ? `= ${sar(Math.round(r * 12 / st))} سنويًّا` : undefined;
          })()}><input className="fld" type="number" value={d.rent_amount || ""} onChange={(e) => setD({ ...d, rent_amount: e.target.value })} placeholder="2500" /></Field>
          <Field label="جوال المستأجر"><input className="fld" inputMode="tel" value={d.phone || ""} onBlur={() => setLeft((x) => ({ ...x, phone: true }))} onChange={(e) => setD({ ...d, phone: e.target.value })} placeholder="05xxxxxxxx" />
            {left.phone && phoneHint(d.phone) && <InputHint>{phoneHint(d.phone)}</InputHint>}</Field>
        </div>
        <Field label={<>دورة السداد<InfoTip term="دورة السداد" /></>}>
          <div className="grid grid-cols-3 gap-2">
            {FREQUENCIES.map((f) => (
              <button key={f.value} type="button" onClick={() => {
                const mf = freqMonths(f.value), oldM = (Number(d.contract_periods) || 0) * (freqMonths(d.payment_frequency || "monthly") || 0);
                setD({ ...d, payment_frequency: f.value,
                  ...(oldM && mf && oldM % mf === 0 ? { contract_periods: oldM / mf } : {}) });
              }}
                className={`border-2 rounded-lg py-2 text-xs font-semibold transition ${
                  d.payment_frequency === f.value ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
                {f.label}
              </button>
            ))}
            <CustomFreqButton value={d.payment_frequency} onPick={(v) => {
              const mf = freqMonths(v), oldM = (Number(d.contract_periods) || 0) * (freqMonths(d.payment_frequency || "monthly") || 0);
              setD({ ...d, payment_frequency: v, ...(oldM && mf && oldM % mf === 0 ? { contract_periods: oldM / mf } : {}) });
            }} />
          </div>
          {(rentOdd || fixedNow("rent", rentSig)) && (() => {
            const r = Number(d.rent_amount) || 0;
            const to = rentOdd?.kind === "low" ? "monthly" : "annual";
            return (
              <Advisory sig={rentSig} answer={adv.rent}
                title={rentOdd?.kind === "low"
                  ? `${sar(r)} ريال ${FREQ_AR[freqNow]} = ${sar(Math.round(rentOdd.perYear))} فقط في السنة — هل هي دفعة شهر؟`
                  : `${sar(r)} ريال ${FREQ_AR[freqNow]} = ${sar(Math.round(rentOdd?.perYear || 0))} في السنة — هل هي إيجار السنة كاملة؟`}
                fixLabel={rentOdd?.kind === "low" ? "نعم، دفعة شهرية — اجعل الدورة شهري" : "نعم، إيجار سنوي — اجعل الدورة سنوي"}
                onFix={() => {
                  const prev = { payment_frequency: d.payment_frequency, contract_periods: d.contract_periods };
                  setD(withFreq(to));
                  answer("rent", { choice: "fix", sig: `${r}|${to}`, note: `حُوّلت الدورة إلى ${FREQ_AR[to]}: ${sar(r)} ريال ${FREQ_AR[to]}`, undo: () => setD((x: any) => ({ ...x, ...prev })) });
                }}
                ackLabel={`أعي ذلك — ${sar(r)} ${FREQ_AR[freqNow]} صحيح`}
                onAck={() => answer("rent", { choice: "ack", sig: rentSig, note: `أكّدتَ: ${sar(r)} ريال ${FREQ_AR[freqNow]}` })}
                onUndo={() => { adv.rent?.undo?.(); unanswer("rent"); }}>
                {rentOdd?.kind === "low"
                  ? "إيجار سنوي بهذا المبلغ نادر — والأشيع أن تُكتب دفعة الشهر مع دورة سنوية، فتظهر كل الأرقام أقل من حقيقتها."
                  : "دفعة بهذا الحجم نادرة لهذه الدورة — والأشيع أن يُكتب إيجار السنة في خانة الدفعة الشهرية، فتتضاعف المتأخرات والكشوف."}
              </Advisory>
            );
          })()}
        </Field>
        {askOcc && (
          <div className={`rounded-xl border p-3 ${occ ? "border-line bg-paper" : "border-[#F2D49B] bg-[#FFF6E5]"}`}>
            <div className="text-sm font-semibold text-deep mb-2">المستأجر ساكن في الوحدة الآن؟</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([["current", "نعم — أنقل وضعه", "ساكن، وأسجّل ما دفعه من عقده"],
                 ["fresh", "نعم — بداية جديدة", "ساكن، والقديم مسوّى عندي — أبدأ من دفعته القادمة"],
                 ["new", "لا — عقد جديد", "لم يسكن بعد، يبدأ لاحقًا"]] as const).map(([v, t, sub]) => (
                <button key={v} type="button" onClick={() => { setOcc(v); setLocalErr(null); if (v === "new" || v === "fresh") setD({ ...d, paid_periods: 0, partial_amount: 0 }); }}
                  className={`text-start rounded-lg border px-3 py-2 min-h-[44px] ${occ === v ? "border-gold bg-[#FBF1DF]" : "border-line bg-white hover:border-goldSoft"}`}>
                  <div className="text-sm font-semibold text-deep">{t}</div>
                  <div className="text-[11px] text-muted">{sub}</div>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={askOcc && occ === "current" ? "بداية العقد في إيجار — قبل اليوم" : askOcc && occ === "fresh" ? "موعد دفعته القادمة" : "بداية العقد"}
            hint={askOcc && occ === "current" ? "من عقد إيجار نفسه — ليس موعد الدفعة القادمة"
              : askOcc && occ === "fresh" ? "من هنا يبدأ وثيق متابعته، وتنتهي المدة بعد «مدة العقد» منه" : undefined}>
          <div id="tenant-start-wrap">
          <DateField value={d.contract_start || ""} onChange={(v, mode) => setD({ ...d, contract_start: v,
            /* أدخل التاريخ بالهجري؟ إذن عقده هجري وأقساطه تُحسب بالأشهر الهجرية —
               كان يجب عليه تغيير خانة ثانية بنفسه، فينسى وتخرج الاستحقاقات منحرفة أيامًا */
            ...(mode ? { calendar: mode === "h" ? "hijri" : "gregorian", _calAuto: true } : {}) })} />
          </div>
</Field>
        <Field label="تُحسب الأقساط بالتقويم" hint={d._calAuto ? `ضُبط تلقائيًّا لأنك أدخلت البداية بالتقويم ${d.calendar === "hijri" ? "الهجري" : "الميلادي"} — غيّره إن كان العقد مكتوبًا بالتقويم الآخر` : "عقد مكتوب بالهجري (كل 6 أشهر هجرية) اختر هجري — وإلا يزحف الاستحقاق أيامًا كل قسط"}>
          <select className="fld" value={d.calendar || "gregorian"} onChange={(e) => setD({ ...d, calendar: e.target.value, _calAuto: false })}>
            <option value="gregorian">ميلادي — الأشهر الميلادية</option>
            <option value="hijri">هجري — الأشهر الهجرية (أم القرى)</option>
          </select>
        </Field>
          {/* «مدة العقد» لا «عدد الدفعات»: المكتب يعرف المدة من العقد، والعدد يُحسب منها —
              عقد سنة بدفع نصف سنوي = دفعتان حتمًا. «أخرى» للمدد غير المعتادة. */}
          {(() => {
            const f = (d.payment_frequency || "monthly") as Frequency; const st = freqMonths(f) || 0;
            const n = Number(d.contract_periods) || 0;
            if (!st) return (   /* يومي/أسبوعي: المدة بالأشهر لا تنطبق — العدد مباشرة */
              <Field label="عدد الدفعات"><input className="fld" type="number" min={1} value={d.contract_periods || ""}
                onChange={(e) => setD({ ...d, contract_periods: e.target.value })} placeholder={String(defPeriods)} /></Field>);
            const months = (n || defPeriods) * st;
            const PRESETS = [6, 12, 24, 36].filter((m) => m % st === 0);
            const custom = d._durCustom || !PRESETS.includes(months);
            const dur = (m: number) => m % 12 === 0 ? plural(m / 12, "سنة", "سنتان", "سنوات", "سنة")
              : m < 12 ? plural(m, "شهر واحد", "شهران", "أشهر", "شهرًا")
              : `${plural(Math.floor(m / 12), "سنة", "سنتان", "سنوات", "سنة")} و${plural(m % 12, "شهر", "شهران", "أشهر", "شهرًا")}`;
            const cnt = n || defPeriods;
            const FW = new Proxy({} as Record<string, string>, { get: (_o, k: string) => ({ monthly: "شهرية", bimonthly: "كل شهرين", quarterly: "ربع سنوية", trimester: "كل 4 أشهر", semiannual: "نصف سنوية", annual: "سنوية" } as Record<string, string>)[k] || freqLabel(k) });
            const end = d.contract_start ? derivedEndDate(d.contract_start, f, cnt, null, d.calendar === "hijri" ? "hijri" : "gregorian") : null;
            return (
              <Field label="مدة العقد" hint={`= ${plural(cnt, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")} ${FW[f]}${end ? ` · ينتهي ${arDate(end)} (${end < startISO ? "⚠️ " : ""}${dateDistanceAr(startISO, end)})` : ""}`}>
                <select className="fld" value={custom ? "custom" : String(months)}
                  onChange={(e) => e.target.value === "custom" ? setD({ ...d, _durCustom: true })
                    : setD({ ...d, _durCustom: false, contract_periods: Number(e.target.value) / st })}>
                  {PRESETS.map((m) => <option key={m} value={m}>{dur(m)}</option>)}
                  <option value="custom">مدة أخرى…</option>
                </select>
                {custom && (
                  <div className="flex items-center gap-2 mt-1.5">
                    <input className="fld" type="number" min={st} step={st} value={months}
                      onChange={(e) => { const m = Number(e.target.value) || 0; if (m > 0 && m % st === 0) setD({ ...d, _durCustom: true, contract_periods: m / st }); }} />
                    <span className="text-xs text-muted whitespace-nowrap">شهرًا{st > 1 ? ` (مضاعفات ${st})` : ""}</span>
                  </div>
                )}
              </Field>
            );
          })()}
        </div>
        {/* (v101) دفعة الإيجار الأخيرة المختلف — عقود «إيجار» المقرَّبة: 1,667 × 11 + 1,663 */}
        {(() => {
          const n = Number(d.contract_periods) || 0; const r = Number(d.rent_amount) || 0; const l = Number(d.last_installment) || 0;
          if (n < 2 || r <= 0) return null;
          return (
            <Field label={<>دفعة الإيجار الأخيرة — إن اختلفت عن البقية (اختياري)<InfoTip term="دفعة الإيجار الأخيرة" /></>}
              hint={l > 0 && Math.abs(l - r) >= 0.005
                ? `${n - 1} × ${sar(r)} + ${sar(l)} = ${sar(Math.round(((n - 1) * r + l) * 100) / 100)} ريال إجمالي المدة`
                : "اتركه فارغًا إن كانت الأقساط متساوية. مثال إيجار: 20,000 سنويًّا شهريًّا = 1,667 × 11 والأخير 1,663"}>
              <input className="fld" type="number" min={0} step="0.01" value={d.last_installment ?? ""}
                onChange={(e) => setD({ ...d, last_installment: e.target.value })} placeholder={String(r)} />
            </Field>
          );
        })()}
        {(startTooLate || fixedNow("late", startISO)) && (
          /* خطأ لا يُتجاوز (حادثة عمرو: 33 مرة) — لا «أعي ذلك»، بل أحد تصحيحين */
          <Advisory tone="late" sig={startISO} answer={adv.late}
            title="هذا بعد اليوم — والمستأجر ساكن الآن، فعقده بدأ قبل اليوم."
            fixLabel="هذا موعد دفعته القادمة — ابدأ المتابعة منه"
            onFix={() => { setOcc("fresh"); setD({ ...d, paid_periods: 0, partial_amount: 0 });
              answer("late", { choice: "fix", sig: startISO, note: `المتابعة تبدأ من دفعته القادمة ${arDate(startISO)} (بداية جديدة)` }); }}
            ackLabel="سأكتب بداية العقد من إيجار"
            onAck={() => document.getElementById("tenant-start-wrap")?.scrollIntoView({ behavior: "smooth", block: "center" })}
            onUndo={() => { setOcc("current"); unanswer("late"); }}>
            إن كان هذا <b>موعد الدفعة القادمة</b> فلا يُكتب في «بداية العقد»: إمّا تبدأ المتابعة منه (والقديم مسوّى عندك)،
            أو تكتب بداية العقد من إيجار ثم تختار من «مسدَّد حتى» آخر دفعة دفعها.
          </Advisory>
        )}
        <Field label="نوع الوحدة" hint="يظهر في المستندات ومخالصة الإخلاء">
          <select className="fld" value={d.unit_type || ""} onChange={(e) => setD({ ...d, unit_type: e.target.value })}>
            <option value="">— بحسب العقار —</option>
            {Object.entries(UNIT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="الغرف"><input className="fld" type="number" min={0} value={d.rooms ?? ""} onChange={(e) => setD({ ...d, rooms: e.target.value })} /></Field>
          <Field label="دورات المياه"><input className="fld" type="number" min={0} value={d.baths ?? ""} onChange={(e) => setD({ ...d, baths: e.target.value })} /></Field>
          <Field label="المكيفات"><input className="fld" type="number" min={0} value={d.acs ?? ""} onChange={(e) => setD({ ...d, acs: e.target.value })} /></Field>
        </div>
        {/* كان يظهر عند الإضافة فقط، فمن أخطأ في الرقم — أو استورده خطأً من
            إكسل — لا يستطيع تصحيحه من اللوحة إطلاقًا، وتبقى الوحدة تشير إلى
            دفعة خاطئة أبدًا. الآن يظهر في الحالتين بنصّ يناسب كلًّا منهما. */}
        {/* «مسدَّد حتى» بكلمات الموظف. كان العنوان «دفعات سُدّدت حتى اليوم» يسأل عن
            عدد والقائمة تحته تواريخ، والخيارات «الدفعة 3 — 2026-07-01» (مكتب: «قريتها
            وما فهمت»). وعقد جديد لم يُدفع فيه شيء لا يُسأل أصلًا. */}
        {askOcc && (occ === "new" || occ === "fresh") ? (
          <div className="text-[12px] text-muted rounded-lg bg-paper border border-line px-3 py-2">
            {occ === "fresh" ? "بداية جديدة — لا دفعات سابقة في وثيق؛ القديم يبقى في دفاترك." : "عقد جديد — لا دفعات سابقة."} إن استلمت دفعة عند التوقيع أو اليوم فسجّلها بعد الحفظ بزر «💰 تسجيل دفعة».
          </div>
        ) : (
        <Field label={<>مسدَّد حتى: آخر دفعة دفعها المستأجر<InfoTip term="مسدَّد حتى" /></>}
          hint={initial && !isFill
            ? "لتصحيح خطأ فقط. الدفعة الجديدة تُسجَّل بزر «💰 تسجيل دفعة» وتظهر هنا تلقائيًّا"
            : "اختر تاريخ آخر دفعة دفعها، ولو كانت قبل أن تبدأ مع وثيق — ووثيق يحسب منها القادمة والمتأخرة"}>
          {sched.length > 0 ? (
            <select aria-label="مسدَّد حتى: آخر دفعة دفعها المستأجر" className={`fld ${paidUnpicked ? "border-late" : ""}`} value={paidUnpicked ? "" : String(Number(d.paid_periods) || 0)}
              onChange={(e) => { unanswer("part"); setD({ ...d, paid_periods: Number(e.target.value), _paidPicked: true, ...(part0 > 0 ? { partial_amount: part0, _partAnswered: false } : {}) }); }}>
              {paidUnpicked && <option value="" disabled>— اختر آخر دفعة دفعها —</option>}
              <option value="0">لم يدفع أي دفعة من هذا العقد</option>
              {sched.map((x) => {
                const ORD = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة", "الحادية عشرة", "الثانية عشرة"];
                const ord = ORD[x.n - 1] ? `${ORD[x.n - 1]} من ${sched.length}` : `${x.n} من ${sched.length}`;
                return (
                  <option key={x.n} value={x.n}>
                    {`دفعة ${arDate(x.date)}${d.calendar === "hijri" ? ` (${hijriShort(x.date)})` : ""} — ${ord}${x.date > today() ? " · مقدَّمًا" : ""}`}
                  </option>
                );
              })}
              {Number(d.paid_periods) > sched.length && (
                <option value={String(Number(d.paid_periods))}>{`${d.paid_periods} دفعات — أكثر من مدة العقد`}</option>
              )}
            </select>
          ) : initial ? (
            <input className="fld" type="number" min={0} value={d.paid_periods ?? ""}
              onChange={(e) => setD({ ...d, paid_periods: e.target.value })} placeholder="0" />
          ) : (
            <div className="text-[12px] text-muted rounded-lg bg-paper border border-line px-3 py-2">
              تظهر هنا تواريخ الدفعات بعد إدخال «بداية العقد» و«دفعة الإيجار» — اختر منها آخر دفعة دفعها.
            </div>
          )}
          {part0 > 0 && sched.length > 0 && String(d.status) !== "vacated" && (() => {
            const opts = { graceDays: Number((property as any)?.grace_days) || 0 };
            const owe = (paid: number, part: number) => {
              const t = { ...d, contract_end: null, paid_periods: paid, partial_amount: part };
              const st = contractState(t, opts);
              return { sum: st.amountDue > 0 ? `${sar(withVat(st.amountDue, d, property))} ريال` : "لا متأخر", line: Math.abs(withVat(st.amountDue, d, property) - st.amountDue) < 0.01 ? owedLine(t, st as any, dNoYear) : null };
            };
            const mon = (n: number) => dNoYear(sched[n - 1]?.date);
            const settle = (paid: number, part: number, note: string) => {
              const o = owe(paid, part);
              setD({ ...d, paid_periods: paid, partial_amount: part, _paidPicked: true, _partAnswered: true });
              answer("part", { choice: "ack", sig: `${paid}|${part}`, note: `${note} — يصير عليه ${o.sum}` });
            };
            const back = () => { setD({ ...d, paid_periods: was0, partial_amount: part0, _partAnswered: false }); unanswer("part"); };
            if (!partQ) {
              const to = partialLandsOn(d, pickN), o = owe(pickN, part0);
              return to && (
                <div role="status" className="text-[13px] mt-1.5 rounded-lg border px-3 py-2 leading-relaxed bg-paper border-line text-muted">
                  مسجّل له أيضًا <b className="text-ink">{sar(part0)} ريال</b> من دفعة {dNoYear(to)}، ولم تكتمل.
                  <div className="mt-1">عليه الآن: <b className="text-ink">{o.sum}</b>{o.line ? ` (${o.line})` : ""}</div>
                </div>);
            }
            if (isAnswered("part", partSig)) return <Advisory sig={partSig} answer={adv.part} title="" onUndo={back} />;
            const left = Math.max(0, Math.round((installmentAt({ ...d, contract_periods: sched.length } as any, pickN - 1) - part0) * 100) / 100);
            const Opt = ({ paid, part, label, note, hint }: { paid: number; part: number; label: string; note: string; hint?: string }) => {
              const o = owe(paid, part);
              return (
                <button type="button" onClick={() => settle(paid, part, note)} className="w-full text-start rounded-xl border border-line bg-white px-3 py-2.5 min-h-[56px] hover:border-gold">
                  <span className="block text-[14px] font-semibold text-deep">{label}</span>
                  {hint && <span className="block text-[12px] text-muted">{hint}</span>}
                  <span className="block text-[12px] text-muted">يصير عليه: <b className="text-ink">{o.sum}</b>{o.line ? ` (${o.line})` : ""}</span>
                </button>);
            };
            return (
              <div role="alert" data-adv-pending="1" className="mt-2 rounded-xl border p-3 text-[13px] leading-relaxed border-[#F2D49B] bg-[#FFF6E5] text-[#7A4800]"
                onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) e.preventDefault(); }}>
                <b>له {sar(part0)} ريال مسجّلة كجزء من دفعة. وش وضع دفعة {mon(pickN)}؟</b>
                <div className="grid gap-2 mt-2">
                  {left > 0 && <Opt paid={pickN - 1} part={part0} label={`ناقصة — دفع منها ${sar(part0)} وباقي ${sar(left)}`} note={`دفعة ${mon(pickN)} ناقصة`} />}
                  <Opt paid={pickN} part={0} label={`مدفوعة كاملة — والـ${sar(part0)} داخلة فيها`} note={`دفعة ${mon(pickN)} مدفوعة كاملة`} />
                  {pickN < sched.length && <Opt paid={pickN} part={part0} label={`مدفوعة كاملة — والـ${sar(part0)} من دفعة ${mon(pickN + 1)}`} note={`دفعة ${mon(pickN)} كاملة و${sar(part0)} من دفعة ${mon(pickN + 1)}`} />}
                </div>
                <button type="button" className="underline underline-offset-4 text-[12px] min-h-[40px] mt-1" onClick={back}>إلغاء التغيير — أرجعها كما كانت</button>
              </div>);
          })()}
          {askOcc && occ === "current" && !startTooLate && preview && preview.nextDueDate && (
            <div className="text-[12px] mt-1.5 rounded-lg bg-paper border border-line px-3 py-2">
              الدفعة القادمة بحسب ما أدخلت: <b className="text-deep">{arDate(preview.nextDueDate)}</b>
              {(preview.daysToNextDue ?? 0) < 0 ? <span className="text-late"> (متأخرة)</span> : null}
              <span className="text-muted"> — إن لم يكن الموعد الذي تعرفه، راجع البداية أو «مسدَّد حتى».</span>
            </div>
          )}
          {futureStartQ && (
            <Advisory sig={startISO} answer={adv.future}
              title={`بداية العقد بعد اليوم (${arDate(startISO)}) — عقد جديد يبدأ في هذا التاريخ، أم عقد ساري من قبل؟`}
              fixLabel="عقد ساري — سأصحّح البداية"
              onFix={() => document.getElementById("tenant-start-wrap")?.scrollIntoView({ behavior: "smooth", block: "center" })}
              ackLabel="أعي ذلك — عقد جديد يبدأ في هذا التاريخ"
              onAck={() => answer("future", { choice: "ack", sig: startISO, note: `عقد جديد يبدأ ${arDate(startISO)}` })}
              onUndo={() => unanswer("future")}>
              <b>عقد ساري:</b> اكتب في «بداية العقد» تاريخ بدايته الفعلي من العقد نفسه — <b>لا موعد الدفعة القادمة</b> —
              ثم اختر هنا آخر دفعة سدّدها. الدفعة القادمة ونهاية العقد تُحسبان تلقائيًّا.
            </Advisory>
          )}
          {Number(d.paid_periods) > 0 && Number(d.contract_periods) > 0 && !overPaid && (
            <span className="block text-[11px] text-muted mt-1">
              {`المتبقي ${Number(d.contract_periods) - Number(d.paid_periods)} دفعة من ${d.contract_periods}`}
            </span>
          )}
          {(overPaid || fixedNow("over", overSig)) && (
            <Advisory sig={overSig} answer={adv.over}
              title={`المسدَّد (${Number(d.paid_periods)} دفعة) أكبر من مدة العقد (${Number(d.contract_periods)} دفعة)`}
              fixLabel={`اجعلها كامل المدة (${Number(d.contract_periods)} من ${Number(d.contract_periods)})`}
              onFix={() => { const prev = d.paid_periods; const cp = Number(d.contract_periods);
                setD({ ...d, paid_periods: cp, _paidPicked: true });
                answer("over", { choice: "fix", sig: `${cp}/${cp}`, note: `المسدَّد = كامل المدة (${cp} من ${cp})`, undo: () => setD((x: any) => ({ ...x, paid_periods: prev })) }); }}
              ackLabel="أعي ذلك — سداد مقدَّم لمدة قادمة"
              onAck={() => answer("over", { choice: "ack", sig: overSig, note: `سداد مقدَّم: ${Number(d.paid_periods) - Number(d.contract_periods)} دفعة زيادة على المدة` })}
              onUndo={() => { adv.over?.undo?.(); unanswer("over"); }}>
              الزيادة تُحسب رصيدًا دائنًا ينتقل للمدة الجديدة عند التجديد.
            </Advisory>
          )}
        </Field>
        )}
        {/* «تفاصيل إضافية» مطويّة: ما لا يُملأ عادةً عند الإدخال الأول — كان النموذج
            عشرين حقلًا دفعة واحدة. تنفتح وحدها إن كان فيها بيانات، فلا يُخفى شيء. */}
        <details open={extraOpen} className="mt-3 border border-line rounded-xl p-3 bg-paper">
          <summary className="cursor-pointer text-sm font-semibold text-deep">تفاصيل إضافية
            <span className="text-xs text-muted font-normal"> — اختيارية: رقم عقد إيجار، الهوية، جوال إضافي، دين سابق{vatEnabled ? "، الضريبة" : ""}، الكهرباء والماء</span></summary>
          <div className="space-y-3 mt-3">
          {/* (14 ديسمبر 2026) «رقم عقد إيجار» صراحةً، مع تنبيه — بلا منع — إن تكرر في وحدة قائمة أخرى */}
          {(() => {
            const dup = sameContractNo((property?.tenants || []) as any[], d.contract_no, (initial as any)?.id);
            return (
              <Field label="رقم عقد إيجار" hint={dup.length
                ? `الرقم نفسه على ${dup.slice(0, 2).map((x: any) => x.unit || x.name).join("، ")} — صحيح إن كان عقدًا واحدًا لأكثر من وحدة`
                : "من منصة إيجار (أو رقم عقدكم الورقي) — يُطبع في السندات والكشوف والخطابات، وتبحث به"}>
                <input className="fld" dir="ltr" maxLength={60} value={d.contract_no || ""} onChange={(e) => setD({ ...d, contract_no: e.target.value })} />
              </Field>
            );
          })()}
          <Field label="رقم الهوية / السجل" hint="اختياري — أدخله فقط إن احتجته في الخطابات"><input className="fld" value={d.national_id || ""} onBlur={() => setLeft((x) => ({ ...x, nid: true }))} onChange={(e) => setD({ ...d, national_id: e.target.value })} />
            {left.nid && idHint(d.national_id) && <InputHint>{idHint(d.national_id)}</InputHint>}</Field>
          {(vatEnabled || d.vat_number) && (
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="الرقم الضريبي للمستأجر" hint={d.vat_number && !isValidVatNo(d.vat_number) ? "غير صحيح — 15 رقمًا يبدأ وينتهي بـ3" : "للمستأجر المسجَّل في الضريبة (شركة/مؤسسة) — يُطبع رقمه وعنوانه في المطالبة"}>
                <input className="fld" dir="ltr" inputMode="numeric" maxLength={20} value={d.vat_number || ""} placeholder="3xxxxxxxxxxxxx3"
                  onChange={(e) => setD({ ...d, vat_number: e.target.value })} />
              </Field>
              <Field label="عنوان المستأجر" hint="يُطبع في الفاتورة القياسية — فارغ = عنوان الوحدة">
                <input className="fld" maxLength={200} value={d.billing_address || ""} onChange={(e) => setD({ ...d, billing_address: e.target.value })} />
              </Field>
            </div>
          )}
          <Field label="جوال إضافي" hint="اختياري — رقم ثانٍ للمستأجر (الأول يبقى الأساسي للتذكير)"><input className="fld" value={d.phone2 || ""} onChange={(e) => setD({ ...d, phone2: e.target.value })} placeholder="05xxxxxxxx" /></Field>
          {/* (v105) لغة المراسلة — مع اقتراح English لاسم مكتوب بحروف لاتينية */}
          <Field label="لغة الرسائل للمستأجر" hint={suggestLang(d.name) === "en" && normLang(d.msg_lang) === "ar" ? "الاسم مكتوب بالإنجليزي — هل تفضّل English أو «عربي + English»؟" : "التذكير والإشعارات والسند تخرج بهذه اللغة تلقائيًّا"}>
            <div className="inline-flex flex-wrap gap-1.5" role="radiogroup" aria-label="لغة الرسائل للمستأجر">
              {MSG_LANGS.map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={normLang(d.msg_lang) === o.v}
                  onClick={() => setD({ ...d, msg_lang: o.v })}
                  className={`text-xs font-semibold rounded-lg px-3 py-2 min-h-[44px] border transition ${normLang(d.msg_lang) === o.v ? "bg-deep text-[#F6F1E4] border-deep" : "bg-white text-deep border-line hover:border-goldSoft"}`}>
                  {o.label}</button>
              ))}
            </div>
          </Field>
          <Field label={<>متأخرات سابقة (ريال)<InfoTip term="متأخرات سابقة" /></>} hint="متأخرات من عقد سابق أو مستأجر سابق — تظهر في الكشوف ولا تدخل في دفعات العقد الجاري">
            <input className="fld" type="number" min={0} value={d.carried_debt ?? ""} onChange={(e) => setD({ ...d, carried_debt: e.target.value })} placeholder="0" />
          </Field>
            <Field label={<>أول تاريخ استحقاق<InfoTip term="أول تاريخ استحقاق" /></>} hint="اتركه فارغًا إن كان المستأجر يدفع يوم بداية العقد — وهذا أغلب العقود. املأه فقط إن كانت أول دفعة في يوم آخر (يبدأ 1/1 والدفعة الأولى 5/1)">
              <DateField value={d.first_due || ""} onChange={(v) => setD({ ...d, first_due: v })}
                relative={{ from: startISO, warn: firstDueOutOfRange(startISO, d.first_due, d.payment_frequency, d.calendar) }} />
              {(dueGap || fixedNow("due", "")) && (
                /* (30 سبتمبر 2026) مكتبان كتبا هنا تاريخًا لمستأجر يدفع يوم بداية العقد،
                   فانزاح يوم الدفع الشهري كله. نقول الأثر بالأرقام قبل الحفظ. */
                <Advisory sig={fdISO} answer={adv.due}
                  title={dueGap ? <>أول دفعة {dueGap.days > 0 ? `بعد ${daysAr(dueGap.days)}` : `قبل ${daysAr(-dueGap.days)}`} من بداية العقد
                    {dueGap.months >= 2 ? <> (قرابة {plural(dueGap.months, "شهر واحد", "شهرين", "أشهر", "شهرًا")})</> : null}
                    {dueGap.dueDay !== dueGap.startDay ? <>، ويوم الدفع الشهري سيصير {dueGap.dueDay} بدل {dueGap.startDay}</> : null}.</> : ""}
                  fixLabel="يدفع يوم بداية العقد — امسح هذا التاريخ"
                  onFix={() => { const prev = d.first_due; setD({ ...d, first_due: "" });
                    answer("due", { choice: "fix", sig: "", note: "مُسح «أول استحقاق» — يدفع يوم بداية العقد", undo: () => setD((x: any) => ({ ...x, first_due: prev })) }); }}
                  ackLabel="أعي ذلك — أول دفعة فعلًا في هذا التاريخ"
                  onAck={() => answer("due", { choice: "ack", sig: fdISO, note: `أول دفعة في ${arDate(fdISO)}` })}
                  onUndo={() => { adv.due?.undo?.(); unanswer("due"); }} />
              )}
            </Field>
            {vatEnabled && (
          <Field label="ضريبة القيمة المضافة لهذه الوحدة" hint="العمارة المختلطة: السكني معفى والتجاري خاضع — «تلقائي» يقرّر بحسب نوع الوحدة">
            <select className="fld" value={d.vat_mode || "auto"} onChange={(e) => setD({ ...d, vat_mode: e.target.value })}>
              <option value="auto">تلقائي — بحسب نوع الوحدة</option>
              <option value="on">تُطبَّق دائمًا</option>
              <option value="off">معفاة</option>
            </select>
          </Field>
            )}
          </div>
          <div className="text-[11px] font-semibold text-muted mt-3">⚡ المرافق</div>
          <div className="grid sm:grid-cols-2 gap-3 mt-1.5">
            <Field label="رقم حساب الكهرباء" hint="ثابت للوحدة — يُستخدم في الاستعلام ونقل الخدمة">
              <input className="fld" dir="ltr" value={d.elec_account || ""} onChange={(e) => setD({ ...d, elec_account: e.target.value })} placeholder="رقم الحساب في شركة الكهرباء" />
            </Field>
            <Field label="رقم حساب الماء" hint="ثابت للوحدة">
              <input className="fld" dir="ltr" value={d.water_account || ""} onChange={(e) => setD({ ...d, water_account: e.target.value })} placeholder="رقم الحساب في المياه الوطنية" />
            </Field>
            <Field label="قراءة عدّاد الكهرباء عند التسليم" hint="تظهر في مخالصة الإخلاء مقابل قراءة الخروج">
              <input className="fld" dir="ltr" value={d.meter_elec_in || ""} onChange={(e) => setD({ ...d, meter_elec_in: e.target.value })} />
            </Field>
            <Field label="قراءة عدّاد الماء عند التسليم">
              <input className="fld" dir="ltr" value={d.meter_water_in || ""} onChange={(e) => setD({ ...d, meter_water_in: e.target.value })} />
            </Field>
          </div>
        </details>
        {preview && (
          <div className="bg-paper border border-line rounded-xl p-3 text-sm">
            <div className="font-semibold text-deep mb-1.5">استنتاج تلقائي</div>
            <div className="text-muted space-y-1 text-xs leading-relaxed">
              {(preview.daysToNextDue ?? 0) < 0 && preview.amountDue > 0 && (
                <div>متأخر منذ: <b className="text-late">{arDate(preview.nextDueDate)}</b> · {sar(withVat(preview.amountDue, d, property))} ريال</div>
              )}
              <div>الدفعة القادمة: <b className="text-ink">{preview.upcomingDate
                ?? (preview.upcomingDate === null ? "لا دفعات قادمة" : preview.nextDueDate)}</b></div>
              <div>نهاية العقد: <b className="text-ink">{arDate(preview.endDate)}</b></div>
              <div>إجمالي قيمة العقد: <b className="text-ink">{sar(totalValue)} ريال</b></div>
            </div>
            {sched.length > 0 && (() => {
              /* جدول الأقساط كما سيحسبه وثيق — صاحب المكتب يحكم عليه بالنظر قبل الحفظ */
              const paidN = Math.min(Number(d.paid_periods) || 0, sched.length);
              const lateN = sched.filter((x) => x.status === "late").length;
              const ICON: Record<string, [string, string]> = {
                paid: ["✓", "bg-[#E6F4EC] border-[#BFE3CD] text-[#137a50]"], partial: ["◐", "bg-[#FFF6E5] border-[#F2D49B] text-[#8a5a11]"],
                late: ["⚠", "bg-[#FBE9E7] border-[#F5C6C2] text-[#a5322c]"], upcoming: ["○", "bg-white border-line text-muted"] };
              return (
                <div className="mt-2.5 border-t border-line pt-2">
                  <div className="text-xs text-ink leading-relaxed">
                    <b>بهذه البيانات:</b>{" "}
                    {paidN > 0 ? `مسدَّد حتى دفعة ${sched[paidN - 1].date}` : "لم يُسدَّد شيء من هذا العقد"}
                    {lateN > 0 ? ` · حلّ ولم يُسدَّد ${lateN} ${lateN === 1 ? "دفعة" : lateN === 2 ? "دفعتان" : "دفعات"}` : " · لا متأخرات"}
                    {preview.upcomingDate ? ` · القادمة ${arDate(preview.upcomingDate)}` : ""}
                    {` · ينتهي العقد ${arDate(preview.endDate)}`}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {sched.slice(0, 24).map((x) => (
                      <span key={x.n} className={`text-[10.5px] px-1.5 py-0.5 rounded border tabular-nums ${ICON[x.status]?.[1] || ""}`}
                        title={`الدفعة ${x.n} — ${x.date}`}>{ICON[x.status]?.[0]} {x.date.slice(2)}</span>
                    ))}
                    {sched.length > 24 && <span className="text-[10.5px] text-muted">… {sched.length - 24} أخرى</span>}
                  </div>
                  <div className="text-[10.5px] text-muted mt-1">✓ مسدَّد · ◐ جزئي · ⚠ حلّ ولم يُسدَّد · ○ قادم</div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
      {/* سبب الفشل بجانب الزر: الإشعار العائم في أعلى الصفحة لا يراه من كان
          منزلًا داخل النموذج على الجوال، فيظن أن الزر لا يعمل. */}
      {(localErr || error) && (
        <div ref={errBoxRef} role="alert" tabIndex={-1} className="bg-[#FBE9E7] border border-[#F5C6C2] text-[#a5322c] rounded-xl p-3 text-sm mt-4 leading-relaxed outline-none">
          <b>لم يُحفظ:</b> {localErr || error}
        </div>
      )}
      <div className="flex gap-2 mt-6">
        <button type="button" data-shell-cancel className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
        <button type="button" className="btn btn-gold flex-1 justify-center" disabled={(String(d.status) !== "vacated" && !(d.name || "").trim()) || !!saving}
          title={String(d.status) !== "vacated" && !(d.name || "").trim() ? "أدخل اسم المستأجر أولًا" : "حفظ"}
          /* كان يتجاهل الشاغرة: الزرّ يعمل (disabled صحيح) لكنه يبدو
             معطّلًا بشفافية 50% ومؤشر «ممنوع» — فلا يضغطه أحد. المظهر
             يتبع الشرط نفسه الذي يتبعه التعطيل. */
          style={String(d.status) !== "vacated" && !(d.name || "").trim()
            ? { opacity: .5, cursor: "not-allowed" } : undefined}
          onClick={() => {
            if (askOcc && !occ) { setLocalErr("اختر أولًا: المستأجر ساكن في الوحدة الآن، أم عقد جديد لم يبدأ؟"); return; }
            const bad = tenantInputError(d, today());
            if (bad) { setLocalErr(bad); return; }
            if (rentMissing) { setLocalErr("أدخل «دفعة الإيجار» — بدونها لا تُحسب الاستحقاقات ولا تُسجَّل دفعة."); return; }
            if (paidUnpicked && sched.length > 0) { setLocalErr("اختر من «مسدَّد حتى» آخر دفعة دفعها المستأجر — أو «لم يدفع أي دفعة» إن كان فعلًا لم يدفع."); return; }
            if (startTooLate) { setLocalErr(`بداية العقد ${arDate(startISO)} بعد اليوم، والمستأجر ساكن الآن. اكتب تاريخ بداية العقد من إيجار — لا موعد الدفعة القادمة.`); return; }
            /* تنبيه ظاهر بلا رد: لا حفظ. ننقله إليه (ونفتح «تفاصيل إضافية» إن كان فيها) —
               كانت نوافذ confirm هنا يُضغط «موافق» فيها دون قراءة، وما لا نافذة له يمرّ صامتًا */
            if (pendingAdv > 0) {
              setLocalErr(pendingAdv === 1 ? "أجب على التنبيه المظلَّل أولًا: صحّح، أو «أعي ذلك»." : `أجب على التنبيهات المظلَّلة (${pendingAdv}) أولًا: صحّح، أو «أعي ذلك».`);
              const el = document.querySelector("[data-adv-pending]") as HTMLElement | null;
              el?.closest("details")?.setAttribute("open", "");
              el?.scrollIntoView({ behavior: "smooth", block: "center" });
              return;
            }
            setLocalErr(null);
            onSubmit(init0 ? { ...d, _init: init0 } : d);
          }}>حفظ</button>
      </div>
      {String(d.status) !== "vacated" && !(d.name || "").trim() && (
        /* الزر في أسفل نموذج من خمسة عشر حقلًا والحقل في أعلاه — فمن يصل
           للأسفل ويجده رماديًّا لا يعرف السبب. الآن ينقله السطر إليه. */
        <p className="text-xs text-late mt-3 text-center">
          <button type="button" className="underline underline-offset-4 font-semibold"
            onClick={() => { const el = document.getElementById("tenant-name"); el?.scrollIntoView({ behavior: "smooth", block: "center" }); (el as HTMLInputElement)?.focus(); }}>
            اسم المستأجر مطلوب — اضغط للانتقال إليه
          </button>
        </p>
      )}
    </Shell>
  );
}

/** عرض سعر تأجير — مستند مبدئي غير مُلزم يُرسل لمستأجر محتمل قبل التعاقد */
/**
 * 📊 تقرير المالك الدوري — يختار المكتب الشهر، فنجلب دفعاته الموثّقة
 * من جدول payments ونصدر تقرير الفترة: إشغال + محصَّل فعلي + متأخرات.
 * هذا هو المستند الذي يبيع المكتب به نفسه لملّاكه كل شهر.
 */
const AR_MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];

function OwnerReportModal({ property, unitWord, issuer, onClose, db, canFee = true }: {
  property: Property; unitWord: string; issuer: any; onClose: () => void; db?: any; canFee?: boolean;
}) {
  const supabase: any = db || createClient();
  /* كان الشهر الواحد هو الخيار الوحيد. المالك يطلب الربع والسنة و«منذ
     البداية»، والمكتب يحتاج فترة مخصّصة عند التسليم أو النزاع. */
  const [preset, setPreset] = useState<"month" | "lastMonth" | "quarter" | "half" | "year" | "all" | "custom">("month");
  const [from, setFrom] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; });
  const [to, setTo] = useState(today());
  const [mode, setMode] = useState<"full" | "brief">("full");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function applyPreset(k: typeof preset) {
    setPreset(k);
    const n = new Date(); const p2 = (x: number) => String(x).padStart(2, "0");
    const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    if (k === "month") { setFrom(`${n.getFullYear()}-${p2(n.getMonth() + 1)}-01`); setTo(ymd(n)); }
    /* (محاكاة 10 ديسمبر) التقرير يُصدر غالبًا أول الشهر عن الشهر الماضي — كان «هذا الشهر» وحده فيخرج تقرير يومين */
    else if (k === "lastMonth") { setFrom(ymd(new Date(n.getFullYear(), n.getMonth() - 1, 1))); setTo(ymd(new Date(n.getFullYear(), n.getMonth(), 0))); }
    else if (k === "quarter") { setFrom(ymd(new Date(n.getFullYear(), n.getMonth() - 2, 1))); setTo(ymd(n)); }
    else if (k === "half") { setFrom(ymd(new Date(n.getFullYear(), n.getMonth() - 5, 1))); setTo(ymd(n)); }
    else if (k === "year") { setFrom(`${n.getFullYear()}-01-01`); setTo(ymd(n)); }
    else if (k === "all") {
      /* (محاكاة 15 سنة — 24 ديسمبر 2026) كانت تبدأ من 2000: الأتعاب الثابتة تُعدّ لكل شهر في الفترة،
         فعقار من 2021 حُسبت عليه أتعاب 324 شهرًا بدل 66 — ونقص صافي المالك 296,700. البداية الآن
         أقدم الاثنين: تاريخ إضافة العقار، وأقدم دفعة مسجّلة عليه (للتاريخ المرفوع من قبل وثيق). */
      const created = String((property as any).created_at || "").slice(0, 10);
      setFrom(created || ymd(n)); setTo(ymd(n));
      void supabase.from("payments").select("paid_on").eq("property_id", property.id).order("paid_on", { ascending: true }).limit(1)
        .then(({ data }: any) => { const first = data?.[0]?.paid_on ? String(data[0].paid_on).slice(0, 10) : null;
          if (first && (!created || first < created)) setFrom(first); });
    }
  }
  const valid = !!from && !!to && from <= to;
  const label = preset === "all" ? "منذ البداية حتى اليوم"
    : preset === "month" || preset === "lastMonth" ? `${AR_MONTHS[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`
    : preset === "year" ? `سنة ${from.slice(0, 4)}`
    : `${arDate(from)} — ${arDate(to)}`;

  /* (v99) فاتورة أتعاب الإدارة لهذه الفترة — بأرقام التقرير نفسها (ownerReportFinance) */
  const [fee, setFee] = useState<null | { calc: ReturnType<typeof feeInvoiceCalc>; gaps: string[]; explain: string[]; basis: number; label: string; feeSpec: any }>(null);
  const [feeBusy, setFeeBusy] = useState(false);
  const [feeList, setFeeList] = useState<any[] | null>(null);
  const [voidFor, setVoidFor] = useState<{ id: string; no: string } | null>(null);
  const [voidWhy, setVoidWhy] = useState("");

  const hasFee = (property as any).mgmt_fee_mode === "fixed" ? Number((property as any).mgmt_fee_amount) > 0 : Number((property as any).mgmt_fee_pct) > 0;

  async function loadFeeList() {
    const { data } = await supabase.from("invoices").select("*").eq("property_id", property.id).eq("subject", "mgmt_fee").order("created_at", { ascending: false }).limit(60);
    setFeeList(data || []);
  }
  useEffect(() => { void loadFeeList(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [property.id]);

  async function fetchPeriod() {
    const [data, expenses] = await Promise.all([
      fetchAllRows(supabase as any, "payments", "*",
        (q) => q.eq("property_id", property.id).gte("paid_on", from).lte("paid_on", to).order("paid_on", { ascending: true })),
      fetchAllRows<ExpenseRow>(supabase as any, "expenses", "*",
        (q) => q.eq("property_id", property.id).gte("spent_on", from).lte("spent_on", to).order("spent_on", { ascending: true })),
    ]);
    const pastQ = await fetchAllRows(supabase as any, "past_tenancies", "id, snapshot", (q: any) => q.eq("property_id", property.id))
      .then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e }));
    const pastVat = pastQ.error ? undefined : pastVatOf(pastQ.data as any);
    return { data, expenses, pastVat };
  }

  async function previewFee() {
    if (!valid) return;
    setFeeBusy(true); setErr(null);
    try {
      const { data, expenses, pastVat } = await fetchPeriod();
      /* (v123) فاتورة الأتعاب بنسبة الفترة لا بالنسبة الحالية */
      const pf: any = feeAt(property as any, await loadFeeHistory(supabase, [property.id]), to);
      const RF = ownerReportFinance(pf, { from, to }, data as any, issuer || {}, { expenses, fee_pct: pf.mgmt_fee_pct, pastVat });
      const calc = feeInvoiceCalc({ basis: RF.basis, pct: RF.feeSpec.pct, fixed: RF.feeSpec.fixed, times: RF.feeSpec.times,
                                    officeVatValid: RF.feeVatRate > 0, vatRate: RF.feeVatRate || (Number(property.vat_rate) || 15), inclusive: !!pf.fee_vat_inclusive });
      const gaps = feeInvoiceGaps(calc, property as any, issuer || {});
      /* (تدقيق الجزء 2 #3) التداخل لا التطابق الحرفي: فاتورة 1–9 ديسمبر ثم 1–31 ديسمبر كانت تُقبلان فتتكرر الأتعاب */
      const dup = (feeList || []).find((x) => x.doc_type === "invoice" && x.status !== "void" && x.period_from && x.period_to && x.period_from <= to && x.period_to >= from);
      if (dup) gaps.unshift(`صدرت فاتورة أتعاب تغطي جزءًا من هذه الفترة (${dup.invoice_no}: ${dup.period_from} → ${dup.period_to}) — اختر فترة لا تتداخل معها، أو ألغِها بإشعار دائن أولًا`);
      setFee({ calc, gaps, explain: feeInvoiceExplain(calc), basis: RF.basis, label: feePeriodLabel(from, to), feeSpec: RF.feeSpec });
    } catch (e: any) { setErr(friendlyError(e?.message || "تعذّر حساب الأتعاب")); }
    setFeeBusy(false);
  }

  async function issueFee() {
    if (!fee || fee.gaps.length) return;
    setFeeBusy(true); setErr(null);
    try {
      const oid = await officeId(supabase);
      const { data: no, error: noErr } = await supabase.rpc("next_invoice_no", { p_user: oid });
      if (noErr || !no) throw new Error(noErr?.message || "تعذّر حجز رقم الفاتورة");
      const { data: saved, error } = await supabase.from("invoices").insert({
        user_id: oid, tenant_id: null, property_id: property.id, subject: "mgmt_fee",
        invoice_no: no, issue_date: today(), due_date: null, period_label: fee.label, period_from: from, period_to: to,
        amount: fee.calc.amount, fee_basis: fee.basis, fee_pct: fee.calc.pct, fee_fixed: fee.calc.fixed, fee_times: fee.calc.mode === "fixed" ? fee.calc.times : null,
        /* القاعدة تعيد ضبط vat_enabled من رقم المكتب الضريبي؛ نمرّره للتجربة فقط */
        status: "issued", vat_enabled: fee.calc.vatEnabled, vat_inclusive: fee.calc.inclusive, vat_rate: fee.calc.rate || (Number(property.vat_rate) || 15),
      }).select("*").single();
      if (error) throw error;
      const row: any = saved;
      openDoc(feeInvoiceHTML(property as any, { ...row, vat_snapshot: typeof row.vat_enabled === "boolean" ? row.vat_enabled : null }, issuer || {}));
      setFee(null);
      await loadFeeList();
    } catch (e: any) { setErr(friendlyError(e?.message || "تعذّر إصدار الفاتورة")); }
    setFeeBusy(false);
  }

  function reprintFee(row: any) {
    const cn = row.doc_type === "credit_note" ? null : (feeList || []).find((x) => x.doc_type === "credit_note" && x.ref_invoice_id === row.id);
    const ref = row.doc_type === "credit_note" ? (feeList || []).find((x) => x.id === row.ref_invoice_id) : null;
    openDoc(feeInvoiceHTML(property as any, { ...row, vat_snapshot: typeof row.vat_enabled === "boolean" ? row.vat_enabled : null,
      credit_note_no: cn?.invoice_no || null, ref_invoice_no: ref?.invoice_no || null, ref_issue_date: ref?.issue_date || null }, issuer || {}));
  }

  async function confirmVoidFee() {
    if (!voidFor) return;
    const why = voidWhy.trim();
    if (why.length < 3) { setErr("اكتب سبب الإلغاء (3 أحرف على الأقل)."); return; }
    setFeeBusy(true); setErr(null);
    const { error } = await supabase.rpc("watheq_void_invoice", { p_invoice: voidFor.id, p_reason: why });
    if (error) setErr(friendlyError(error.message)); else { setVoidFor(null); setVoidWhy(""); await loadFeeList(); }
    setFeeBusy(false);
  }

  async function issue() {
    if (!valid) return;
    setLoading(true); setErr(null);

    // دفعات العقار الموثّقة خلال الشهر — نفس السجل الذي يغذّي كشف حساب المستأجر
    /* على دفعات: Supabase يقصّ عند 1000 صف بصمت (limit(5000) لا يتجاوزه) — فعقار
       بسنتين من الدفعات كان تقريره «كامل الفترة» ناقصًا. ورابط المالك العام كان
       مصحَّحًا من قبل، فيرى المالك رقمًا والمكتب رقمًا آخر للتقرير نفسه. */
    let data: any[] = [], expenses: ExpenseRow[] = [], allPaysRows: any[] = [];
    try {
      [data, expenses, allPaysRows] = await Promise.all([
        fetchAllRows(supabase as any, "payments", "*",
          (q) => q.eq("property_id", property.id).gte("paid_on", from).lte("paid_on", to).order("paid_on", { ascending: true })),
        /* المصروفات تفشل بصوت: كان فشلها يُصدر التقرير بلا خصومات — صافٍ أعلى من الحقيقة للمالك */
        fetchAllRows<ExpenseRow>(supabase as any, "expenses", "*",
          (q) => q.eq("property_id", property.id).gte("spent_on", from).lte("spent_on", to).order("spent_on", { ascending: true })),
        fetchAllRows(supabase as any, "payments", "*", (q) => q.eq("property_id", property.id).not("tenant_id", "is", null)),
      ]);
    } catch (e: any) { setLoading(false); setErr(friendlyError(e?.message || "تعذّر تحميل بيانات التقرير")); return; }
    setLoading(false);

    const byId: Record<string, Tenant> = {};
    (property.tenants || []).forEach((t) => { byId[t.id] = t; });
    /* (محاكاة 24 ديسمبر) نفس تحويل الكشف المجمّع ورابط المالك: كان النسخ اليدوي يُسقط applies_to
       وfee_exempt وreverses، فتُضاف ضريبة على دفعة متأخرات شاملة أصلًا وتُحسب أتعاب على المعفى —
       فيختلف تقرير العقار عن الكشف المجمّع وفاتورة الأتعاب لنفس الفترة. */
    const payments: OwnerReportPayment[] = data.map((x: any) => toOwnerReportPayment(x, byId));


    /* أقساط كل ساكن في مدته (كل الأوقات) — لملاحظة الرصيد الافتتاحي؛ وإعدادات
       ضريبة المستأجرين السابقين — لضريبة دفعاتهم. بخطأ جلبٍ يُصدَر التقرير
       بلا الملاحظة وبالإعدادات الحالية (لا برقم خاطئ في الملاحظة). */
    const pastQ = await fetchAllRows(supabase as any, "past_tenancies", "id, snapshot", (q: any) => q.eq("property_id", property.id)).then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e }));
    const termRentPaid = termRentPaidOf(property.tenants as any, allPaysRows as any);
    const pastVat = pastQ.error ? undefined : pastVatOf(pastQ.data as any);
    /* (v123) نسبة الأتعاب السارية في آخر يوم من الفترة */
    const pf: any = feeAt(property as any, await loadFeeHistory(supabase, [property.id]), to);
    openDoc(ownerReportHTML(pf, { label, from, to }, payments, issuer || {},
      { expenses, fee_pct: pf.mgmt_fee_pct, termRentPaid, pastVat }, mode));
    onClose();
  }

  return (
    <Shell onClose={onClose}>
      <h2 className="font-display font-bold text-deep text-xl mb-1">📊 تقرير المالك — {property.name}</h2>
      <p className="text-sm text-muted mb-4">
        تقرير فترة يجمع الإشغال والمحصَّل فعليًّا والمصروفات وأتعاب الإدارة و<b>صافي المالك</b> —
        من السجلات الموثّقة في وثيق، أرسله للمالك كل شهر بدل تجميعه يدويًّا.
      </p>
      <div className="space-y-3">
        <div>
          <label className="block text-sm font-semibold mb-1.5">الفترة</label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {([["lastMonth", "الشهر الماضي"], ["month", "هذا الشهر"], ["quarter", "آخر 3 أشهر"], ["half", "آخر 6 أشهر"],
               ["year", "هذه السنة"], ["all", "منذ البداية"], ["custom", "من — إلى"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => (k === "custom" ? setPreset("custom") : applyPreset(k))}
                className={`text-xs px-3 py-1.5 rounded-full border ${preset === k ? "bg-deep text-goldSoft border-deep" : "border-line text-muted hover:text-deep"}`}>{l}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="block text-xs text-muted mb-1">من تاريخ</span>
              <DateField value={from} onChange={(v) => { if (v) { setFrom(v); setPreset("custom"); } }} />
            </div>
            <div>
              <span className="block text-xs text-muted mb-1">إلى تاريخ</span>
              <DateField value={to} onChange={(v) => { if (v) { setTo(v); setPreset("custom"); } }} />
            </div>
          </div>
          {!valid && <p className="text-xs text-late mt-1">تاريخ البداية بعد تاريخ النهاية.</p>}
          {valid && <p className="text-[11px] text-muted mt-1">سيصدر عن: <b className="text-deep">{label}</b></p>}
        </div>

        <div>
          <label className="block text-sm font-semibold mb-1.5">مستوى التفصيل</label>
          <div className="inline-flex border border-line rounded-lg p-0.5 text-xs">
            <button type="button" onClick={() => setMode("full")} className={`px-3 py-1.5 max-sm:min-h-[40px] rounded-md ${mode === "full" ? "bg-deep text-goldSoft" : "text-muted"}`}>شامل</button>
            <button type="button" onClick={() => setMode("brief")} className={`px-3 py-1.5 max-sm:min-h-[40px] rounded-md ${mode === "brief" ? "bg-deep text-goldSoft" : "text-muted"}`}>مختصر</button>
          </div>
          <p className="text-[11px] text-muted mt-1">
            {mode === "full" ? "الشامل: جدول كل وحدة بمواصفاتها وعقدها وحالتها، وتفصيل كل دفعة ومصروف في الفترة."
              : "المختصر: الأرقام والصافي وجدول الوحدات — بلا تفصيل الدفعات."}
          </p>
        </div>
        <div className="bg-paper border border-line rounded-xl p-3 text-xs text-muted leading-relaxed">
          يشمل التقرير: نسبة الإشغال وعدد الشواغر · جدول {unitWord === "وحدة" ? "الوحدات" : `كل ${unitWord}`} وحالتها ·
          الدفعات المستلمة خلال <b className="text-deep">{label}</b> بإجماليها · والمتأخرات القائمة وقت الإصدار.
          الأرقام تعكس ما وثّقه المكتب في النظام.
        </div>
        {/* يظهر فقط لعقار عليه أتعاب إدارة (أو سبقت له فاتورة أتعاب) — المالك الذي يدير عقاره بنفسه لا يراه */}
        {canFee && (hasFee || (feeList?.length ?? 0) > 0) && (
          <div className="border border-line rounded-xl p-3 bg-white">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="text-sm font-semibold">🧾 فاتورة أتعاب الإدارة على المالك — عن <span className="text-deep">{valid ? feePeriodLabel(from, to) : "—"}</span></div>
                <div className="text-[11px] text-muted mt-0.5">بأرقام هذا التقرير نفسها. الأتعاب خاضعة للضريبة 15% حتى للعقار السكني — وتُفرض فقط إن كان لمكتبك رقم ضريبي صحيح.</div>
              </div>
              <button type="button" className="btn btn-ghost text-xs" onClick={previewFee} disabled={!valid || feeBusy}>{feeBusy ? "…" : "معاينة الفاتورة"}</button>
            </div>
            {fee && (
              <div className="mt-3 text-sm space-y-1.5">
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs bg-paper rounded-lg p-2.5">
                  <span className="text-muted">صافي المحصَّل في الفترة</span><b className="text-ink tabular-nums">{sar(fee.basis)} ريال</b>
                  <span className="text-muted">الأتعاب{fee.calc.vatEnabled && !fee.calc.inclusive ? " قبل الضريبة" : fee.calc.inclusive ? " (شاملة الضريبة)" : ""}</span><b className="tabular-nums">{sar(fee.calc.amount)} ريال</b>
                  {fee.calc.vatEnabled && <><span className="text-muted">ضريبة القيمة المضافة {fee.calc.rate}%</span><b className="tabular-nums">{sar(fee.calc.vat)} ريال</b></>}
                  <span className="text-muted font-semibold">إجمالي الفاتورة</span><b className="text-deep tabular-nums">{sar(fee.calc.total)} ريال</b>
                  <span className="text-muted">المحصَّل بعد خصم الأتعاب <span className="text-[11px]">(قبل المصروفات وما استلمه المالك مباشرة — المستحق تحويله في تقرير المالك)</span></span><b className="tabular-nums">{sar(fee.calc.ownerAfter)} ريال</b>
                </div>
                <details className="text-xs text-muted"><summary className="cursor-pointer">كيف حُسبت؟</summary>
                  <ul className="list-disc pr-4 mt-1 space-y-0.5">{fee.explain.map((l, i) => <li key={i}>{l}</li>)}</ul>
                </details>
                {fee.gaps.length > 0 ? (
                  <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2.5">
                    لا يمكن الإصدار قبل: <ul className="list-disc pr-4 mt-1 font-normal">{fee.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
                  </div>
                ) : (
                  <div className="flex gap-2 justify-end">
                    <button type="button" className="btn btn-gold text-sm" onClick={issueFee} disabled={feeBusy}>{feeBusy ? "…" : "إصدار فاتورة الأتعاب"}</button>
                  </div>
                )}
                <p className="text-[11px] text-muted">المشتري: {(property as any).owner_name || "— (أضف اسم المالك في إعدادات العقار)"}{!fee.calc.vatEnabled ? " · فاتورة أتعاب بلا ضريبة (مكتبك غير مسجَّل في الضريبة)" :  " · تصدر «مطالبة» بالأتعاب شاملة الضريبة — الفاتورة الضريبية من نظام فوترتك المربوط بمنصة «فاتورة»"}. بعد الإصدار لا تُعدَّل؛ الإلغاء بإشعار دائن.</p>
              </div>
            )}
            {feeList && feeList.length > 0 && (
              <div className="mt-3 border-t border-line pt-2">
                <div className="text-xs font-semibold mb-1">فواتير الأتعاب السابقة لهذا العقار</div>
                <div className="space-y-1 max-h-40 overflow-auto">
                  {feeList.map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate"><b className={r.status === "void" ? "line-through text-muted" : ""}>{r.invoice_no}</b> · {r.period_label} · {sar(Number(r.amount) * (r.vat_enabled && !r.vat_inclusive ? 1 + (Number(r.vat_rate) || 15) / 100 : 1))} ريال{r.doc_type === "credit_note" ? " · إشعار دائن" : r.status === "void" ? " · ملغاة" : ""}</span>
                      <span className="flex gap-1 shrink-0">
                        <button type="button" className="btn btn-ghost !py-0.5 !px-2 text-[11px]" onClick={() => reprintFee(r)}>🖨️</button>
                        {r.doc_type === "invoice" && r.status !== "void" && <button type="button" className="btn btn-ghost !py-0.5 !px-2 text-[11px]" onClick={() => { setVoidFor({ id: r.id, no: r.invoice_no }); setVoidWhy(""); }}>إلغاء</button>}
                      </span>
                    </div>
                  ))}
                </div>
                {voidFor && (
                  <div className="mt-2 bg-paper rounded-lg p-2.5 text-xs space-y-1.5">
                    <div>إلغاء <b>{voidFor.no}</b> بإشعار دائن — اكتب السبب:</div>
                    <input className="fld" value={voidWhy} onChange={(e) => setVoidWhy(e.target.value)} placeholder="مثال: خطأ في نسبة الأتعاب" maxLength={300} />
                    <div className="flex gap-2 justify-end">
                      <button type="button" className="btn btn-ghost text-xs" onClick={() => setVoidFor(null)}>تراجع</button>
                      <button type="button" className="btn btn-gold text-xs" onClick={confirmVoidFee} disabled={feeBusy}>تأكيد الإلغاء</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2.5">{err}</div>}
        <div className="flex gap-2 justify-end">
          <button className="btn btn-ghost text-sm" onClick={onClose} disabled={loading}>إلغاء</button>
          <button className="btn btn-gold text-sm" onClick={issue} disabled={!valid || loading}>
            {loading ? "…" : "🖨️ إصدار التقرير"}
          </button>
        </div>
      </div>
    </Shell>
  );
}

function QuoteModal({ property, unitWord, issuer, onClose }: {
  property: Property; unitWord: string; issuer: any; onClose: () => void;
}) {
  const plusDays = (n: number) => {
    const d = new Date(); d.setDate(d.getDate() + n);
    const p = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  const stamp = () => {
    const d = new Date(), z = (n: number) => String(n).padStart(2, "0");
    return `Q-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
  };
  const [d, setD] = useState<any>({
    quote_no: stamp(), tenant_name: "", unit: "", rent_amount: "",
    payment_frequency: "annual", contract_periods: 1,
    start_date: today(), deposit: "", valid_until: plusDays(7), notes: "",
  });
  const [charges, setCharges] = useState<ChargeRow[]>(DEFAULT_CHARGES.map((c) => ({ ...c })));

  const periods = Math.max(1, Number(d.contract_periods) || 1);
  const perPeriod = Number(d.rent_amount) || 0;
  const gross = perPeriod * periods;
  const v = { enabled: !!property.vat_enabled, rate: Number(property.vat_rate) || 15, inclusive: property.vat_inclusive !== false };
  const x = splitVat(gross, v);
  const xp = splitVat(perPeriod, property && unitVatApplies({ unit_type: d.unit_type, vat_mode: d.vat_mode }, property) ? v : { ...v, enabled: false });
  const upfront = xp.total + (Number(d.deposit) || 0);
  const ready = !!(d.tenant_name || "").trim() && perPeriod > 0 && !!d.start_date;

  function issue() {
    openDoc(quotationHTML(property as any, {
      quote_no: d.quote_no || stamp(),
      tenant_name: String(d.tenant_name || "").trim(),
      unit: String(d.unit || "").trim(),
      unit_type: d.unit_type || null, vat_mode: d.vat_mode || null,
      rent_amount: perPeriod,
      payment_frequency: d.payment_frequency,
      contract_periods: periods,
      start_date: d.start_date,
      deposit: Number(d.deposit) || 0,
      valid_until: d.valid_until,
      charges,
      notes: String(d.notes || "").trim() || null,
    }, issuer));
    onClose();
  }

  return (
    <Shell onClose={onClose} wide>
      <h2 className="font-display font-bold text-deep text-xl mb-1">عرض سعر تأجير</h2>
      <p className="text-sm text-muted mb-4">
        مستند مبدئي غير مُلزم تُرسله لمستأجر محتمل. التعاقد النهائي يُوثَّق عبر منصة إيجار.
      </p>

      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="اسم المستأجر المحتمل">
            <input className="fld" value={d.tenant_name} onChange={(e) => setD({ ...d, tenant_name: e.target.value })} />
          </Field>
          <Field label={/\s/.test(unitWord) ? "رقم الوحدة" : `رقم ال${unitWord}`}>
            <input className="fld" value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })} placeholder="101" />
          </Field>
          <Field label="نوع الوحدة" hint="يحدد الضريبة في العمارة المختلطة (سكني معفى · تجاري خاضع)">
            <select className="fld" value={d.unit_type || ""} onChange={(e) => setD({ ...d, unit_type: e.target.value })}>
              <option value="">— بحسب العقار —</option>
              {Object.entries(UNIT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label={`دفعة الإيجار (ريال)${property && unitVatApplies({ unit_type: d.unit_type, vat_mode: d.vat_mode }, property) ? (v.inclusive ? " — شاملة الضريبة" : " — قبل الضريبة") : ""}`}>
            <input className="fld" type="number" value={d.rent_amount}
              onChange={(e) => setD({ ...d, rent_amount: e.target.value })} placeholder="25000" />
          </Field>
          <Field label="مدة العقد" hint="عقود المكاتب ليست كلها سنة — اختر المدة ويُحسب عدد الدفعات">
            {(() => {
              /* المكتب يفكّر بالمدة («سنتان»)، لا بعدد الدفعات («4»). تحويلها
                 بيده مصدر خطأ: عقد سنتين نصف سنوي = 4 دفعات لا 2. نأخذ المدة
                 ونحسب العدد، ونعرض النتيجة ليراها قبل الحفظ. */
              const perYear = periodsPerYear(d.payment_frequency || "monthly");
              const months = Math.round((Number(d.contract_periods) || 0) * (12 / perYear));
              const setMonths = (m: number) => {
                const per = Math.max(1, Math.round(m * perYear / 12));
                setD({ ...d, contract_periods: per, _months: m });
              };
              const PRESETS = [[3, "3 أشهر"], [6, "6 أشهر"], [12, "سنة"], [18, "سنة ونصف"], [24, "سنتان"], [36, "3 سنوات"]] as const;
              const matched = PRESETS.find(([m]) => m === months);
              return (
                <>
                  <select className="fld" value={matched ? String(months) : "custom"}
                    onChange={(e) => { if (e.target.value !== "custom") setMonths(Number(e.target.value)); else setD({ ...d, _custom: true }); }}>
                    {PRESETS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
                    <option value="custom">مدة أخرى…</option>
                  </select>
                  {(!matched || d._custom) && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <input className="fld" type="number" min={1} value={months || ""} placeholder="عدد الأشهر"
                        onChange={(e) => setMonths(Math.max(1, Number(e.target.value) || 1))} />
                      <input className="fld" type="number" min={1} value={d.contract_periods || ""} placeholder="عدد الدفعات"
                        onChange={(e) => setD({ ...d, contract_periods: e.target.value })} />
                    </div>
                  )}
                  <span className="block text-[11px] text-muted mt-1">
                    {Number(d.contract_periods) > 0
                      ? `${d.contract_periods} دفعة ${freqLabel(d.payment_frequency)}${d.contract_start ? ` · ينتهي ${derivedEndDate(d.contract_start, (d.payment_frequency || "monthly") as Frequency, Number(d.contract_periods), null, d.calendar === "hijri" ? "hijri" : "gregorian")}` : ""}`
                      : "حدّد المدة"}
                  </span>
                </>
              );
            })()}
          </Field>
        </div>

        {/* «الدفعات المسدَّدة» أزيلت من عرض السعر: مستأجر محتمل لم يوقّع لم يدفع شيئًا، والمستند لا يستعملها — كانت منسوخة من نموذج الوحدة. */}

        <Field label={<>دورة السداد<InfoTip term="دورة السداد" /></>}>
          <div className="grid grid-cols-3 gap-2">
            {FREQUENCIES.map((f) => (
              <button key={f.value} type="button" onClick={() => {
                /* المدة محفوظة كعدد دفعات، فتغيير الدورة وحده كان يغيّر المدة بصمت:
                   «سنة» ثم «كل 6 أشهر» = دفعة واحدة = عرض بنصف القيمة. نثبّت المدة
                   بالأشهر ونعيد حساب العدد — كنموذج الوحدة. */
                const oldPY = periodsPerYear(d.payment_frequency || "monthly"), newPY = periodsPerYear(f.value);
                const months = (Number(d.contract_periods) || 1) * 12 / oldPY;
                setD({ ...d, payment_frequency: f.value, contract_periods: Math.max(1, Math.round(months * newPY / 12)) });
              }}
                className={`border-2 rounded-lg py-2 text-xs font-semibold transition ${
                  d.payment_frequency === f.value ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
                {f.label}
              </button>
            ))}
            <CustomFreqButton value={d.payment_frequency} onPick={(v) => {
              const oldPY = periodsPerYear(d.payment_frequency || "monthly"), newPY = periodsPerYear(v);
              const months = (Number(d.contract_periods) || 1) * 12 / oldPY;
              setD({ ...d, payment_frequency: v, contract_periods: Math.max(1, Math.round(months * newPY / 12)) });
            }} />
          </div>
        </Field>

        <div className="grid grid-cols-3 gap-3">
          <Field label="بداية العقد">
            <DateField value={d.start_date} onChange={(v) => setD({ ...d, start_date: v })} />
          </Field>
          <Field label="مبلغ الضمان (ريال)" hint="مسترد">
            <input className="fld" type="number" value={d.deposit} onChange={(e) => setD({ ...d, deposit: e.target.value })} placeholder="5000" />
          </Field>
          <Field label="العرض صالح حتى">
            <DateField value={d.valid_until} onChange={(v) => setD({ ...d, valid_until: v })} />
          </Field>
        </div>

        <Field label="من يتحمّل ماذا" hint="اضغط لتبديل الطرف">
          <div className="border border-line rounded-xl overflow-hidden">
            {charges.map((c, i) => (
              <div key={c.label} className="flex items-center justify-between gap-2 px-3 py-2 border-b border-line last:border-b-0 text-sm">
                <span className="text-ink">{c.label}</span>
                <button type="button"
                  onClick={() => setCharges(charges.map((r, j) => j === i ? { ...r, who: r.who === "tenant" ? "owner" : "tenant" } : r))}
                  className={`text-xs font-semibold rounded-lg px-2.5 py-1 border transition ${
                    c.who === "tenant" ? "bg-deep text-[#F6F1E4] border-deep" : "bg-[#FBF1DF] text-[#8a5a11] border-[#EBD9AA]"}`}>
                  {c.who === "tenant" ? "المستأجر" : "المؤجّر"}
                </button>
              </div>
            ))}
          </div>
        </Field>

        <Field label="ملاحظات إضافية" hint="اختياري">
          <input className="fld" value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })}
            placeholder="يشمل موقف سيارة واحد…" />
        </Field>

        <Field label="رقم العرض">
          <input className="fld" value={d.quote_no} onChange={(e) => setD({ ...d, quote_no: e.target.value })} />
        </Field>

        {perPeriod > 0 && (
          <div className="bg-paper border border-line rounded-xl p-3 text-sm">
            <div className="font-semibold text-deep mb-1.5">ملخّص العرض</div>
            <div className="text-muted space-y-1 text-xs leading-relaxed">
              <div>إجمالي قيمة العقد{v.enabled ? " (شامل الضريبة)" : ""}: <b className="text-ink">{sar(x.total)} ريال</b></div>
              {xp.vat > 0 && <div>منها ضريبة قيمة مضافة ({v.rate}%): <b className="text-ink">{sar(xp.vat)} ريال</b></div>}
              <div>المطلوب عند التعاقد (الدفعة الأولى + مبلغ الضمان): <b className="text-ink">{sar(upfront)} ريال</b></div>
              <div>عدد الدفعات: <b className="text-ink">{periods}</b> · {freqLabel(d.payment_frequency)}</div>
            </div>
          </div>
        )}
      </div>

      <div className="flex gap-2 mt-6">
        <button type="button" className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
        <button type="button" className="btn btn-gold flex-1 justify-center" disabled={!ready}
          style={!ready ? { opacity: .5, cursor: "not-allowed" } : undefined}
          onClick={issue}>إصدار عرض السعر</button>
      </div>
      {!ready && <p className="text-xs text-late mt-3 text-center">اسم المستأجر ودفعة الإيجار وتاريخ البداية مطلوبة.</p>}
    </Shell>
  );
}

/**
 * «ليش هذا المبلغ؟» (12 ديسمبر 2026) — مكتبان سألا الدعم في يوم واحد عن رقم
 * المتأخر، والجواب كله في العدّاد. هنا يُشرح الرقم، وتُعرض آخر الدفعات المسجّلة
 * (الخطأ الشائع: مبلغ كُتب غلطًا مثل 909 بدل 700)، ثم الإصلاح الصحيح لكل حالة.
 */
/** التاريخ بلا سنة إن كانت السنة الحالية */
const dNoYear = (d?: string | null) => arDate(d).replace(new RegExp(` ${today().slice(0, 4)}$`), "");

function WhyAmountModal({ tenant, st, unitWord, db, graceDays, vatTotal, onClose, onPay, onHistory, onEdit, onRenew, onSchedule }: {
  tenant: Tenant; st: ReturnType<typeof contractState>; unitWord: string; db: any; graceDays: number; vatTotal: number;
  onClose: () => void; onPay?: () => void; onHistory: () => void; onEdit?: () => void; onRenew?: () => void; onSchedule: () => void;
}) {
  const w = whyAmount(tenant as any, st as any, { fmtDate: (d) => arDate(d), graceDays, vatTotal });
  const [pays, setPays] = useState<any[] | null | "err">(null);
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const { data, error } = await db.from("payments").select("id, paid_on, amount, applies_to, reverses, past_tenancy_id, created_at")
          .eq("tenant_id", tenant.id).order("paid_on", { ascending: false }).order("created_at", { ascending: false }).limit(40);
        if (off) return;
        if (error) { setPays("err"); return; }
        const rows = (data || []) as any[];
        const undone = new Set(rows.filter((r) => r.reverses).map((r) => r.reverses));
        setPays(rows.filter((r) => !r.reverses && !undone.has(r.id) && !r.past_tenancy_id && (!r.applies_to || r.applies_to === "rent")).slice(0, 5));
      } catch { if (!off) setPays("err"); }
    })();
    return () => { off = true; };
  }, [db, tenant.id]);
  const total = vatTotal > 0 ? vatTotal : st.amountDue;
  return (
    <Shell onClose={onClose}>
      <h3 className="font-display font-bold text-deep text-lg mb-0.5">ليش عليه {sar(total)} ريال؟</h3>
      <p className="text-sm text-muted mb-3">{tenant.name} · {unitTitle(unitWord, tenant.unit, "plain")}</p>
      <ol className="list-decimal pr-5 space-y-1.5 text-sm leading-relaxed">
        {w.lines.map((l, i) => <li key={i}>{l}</li>)}
      </ol>
      <div className="mt-3 rounded-lg bg-paper border border-line px-3 py-2 text-sm font-semibold text-deep tabular-nums">{w.math}</div>
      <div className="mt-3">
        <div className="text-xs font-semibold text-muted mb-1">آخر الدفعات المسجّلة</div>
        {pays === null ? <div className="text-xs text-muted">…</div>
          : pays === "err" ? <div className="text-xs text-muted">تعذّر تحميل السجل الآن — افتحه من «سجل المدفوعات» أدناه.</div>
          : pays.length === 0 ? <div className="text-xs text-muted">{st.paid > 0 || st.partial > 0 ? "لا دفعات مسجّلة لهذا العقد في السجل — المسدَّد أعلاه أُدخل رصيدًا افتتاحيًّا عند إضافة الوحدة." : "لا دفعات مسجّلة لهذا العقد."}</div>
          : <ul className="text-xs space-y-0.5 tabular-nums">{pays.map((p) => (
              <li key={p.id} className="flex justify-between gap-2 border-b border-line/60 py-1"><span>{arDate(String(p.paid_on).slice(0, 10))}</span><b>{sar(p.amount)} ريال</b></li>
            ))}</ul>}
      </div>
      <div className="mt-4 border-t border-line pt-3">
        <div className="text-sm font-semibold text-deep mb-2">الرقم لا يطابق ما تعرفه؟</div>
        <div className="space-y-2 text-sm">
          {onPay && (
            <button type="button" onClick={onPay} className="w-full text-right rounded-lg border border-line bg-white hover:border-goldSoft px-3 py-2 min-h-[44px]">
              <b>💰 استلمت مبلغًا ولم تسجّله</b>{w.hasPartial ? <span className="block text-xs text-muted">مثل باقي الدفعة الجزئية — سجّله بمبلغه فقط</span> : null}
            </button>
          )}
          <button type="button" onClick={onHistory} className="w-full text-right rounded-lg border border-line bg-white hover:border-goldSoft px-3 py-2 min-h-[44px]">
            <b>🧾 سجّلت مبلغًا خطأ</b><span className="block text-xs text-muted">افتح سجل المدفوعات ← «اعكسها» على الخاطئة ← سجّل المبلغ الصحيح</span>
          </button>
          {onRenew && w.ended && (
            <button type="button" onClick={onRenew} className="w-full text-right rounded-lg border border-line bg-white hover:border-goldSoft px-3 py-2 min-h-[44px]">
              <b>🔁 العقد انتهى وما زال ساكنًا</b><span className="block text-xs text-muted">جدّد العقد لتبدأ مدة جديدة</span>
            </button>
          )}
          {onEdit && (
            <button type="button" onClick={onEdit} className="w-full text-right rounded-lg border border-line bg-white hover:border-goldSoft px-3 py-2 min-h-[44px]">
              <b>✏️ تاريخ بداية العقد أو مبلغ الإيجار خطأ</b><span className="block text-xs text-muted">صحّحه من «تعديل البيانات»</span>
            </button>
          )}
          <button type="button" onClick={() => { onClose(); window.dispatchEvent(new CustomEvent("watheq:help", { detail: { support: true, q: `رقم المتأخر على ${unitTitle(unitWord, tenant.unit, "plain")} (${tenant.name}) ${sar(total)} ريال ولا يطابق ما أعرفه` } })); }}
            className="w-full text-right rounded-lg border border-line bg-white hover:border-goldSoft px-3 py-2 min-h-[44px]">
            <b>❓ ما زال غير واضح</b><span className="block text-xs text-muted">اسأل الدعم الفني</span>
          </button>
        </div>
      </div>
      <div className="flex gap-2 mt-4">
        <button type="button" className="btn btn-ghost flex-1 justify-center" onClick={onSchedule}>جدول الدفعات</button>
        <button type="button" className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إغلاق</button>
      </div>
    </Shell>
  );
}

function ScheduleModal({ tenant, unitWord, onClose }: { tenant: Tenant; unitWord: string; onClose: () => void }) {
  const rows = buildSchedule(tenant);
  const st = contractState(tenant);
  return (
    <Shell onClose={onClose} wide>
      <h3 className="font-display font-bold text-deep text-lg mb-1">جدول الدفعات — {tenant.name}</h3>
      <p className="text-sm text-muted mb-4">{unitTitle(unitWord, tenant.unit, "plain")} · {freqLabel(tenant.payment_frequency)} · {sar(tenant.rent_amount)} ريال/دفعة</p>
      <div className="grid grid-cols-3 gap-2 mb-4 text-center">
        <div className="bg-[#E6F4EC] rounded-lg p-2"><div className="font-bold text-[#137a50]">{st.paid}</div><div className="text-xs text-muted">مسدّدة</div></div>
        <div className="bg-[#FBE9E7] rounded-lg p-2"><div className="font-bold text-[#a5322c]">{st.unpaid}</div><div className="text-xs text-muted">متأخرة</div></div>
        <div className="bg-paper2 rounded-lg p-2"><div className="font-bold text-deep">{Math.max(0, rows.length - st.due)}</div><div className="text-xs text-muted">قادمة</div></div>
      </div>
      <div className="border border-line rounded-xl overflow-hidden max-h-[45vh] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="bg-paper2 sticky top-0"><tr>
            <th className="p-2 text-right font-semibold">#</th>
            <th className="p-2 text-right font-semibold">التاريخ</th>
            <th className="p-2 text-right font-semibold">المبلغ</th>
            <th className="p-2 text-right font-semibold">الحالة</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.n} className="border-t border-line">
                <td className="p-2 text-muted">{r.n}</td>
                <td className="p-2 whitespace-nowrap">{dayAr(r.date)}</td>
                <td className="p-2">{sar(r.amount)}</td>
                <td className="p-2">
                  {r.status === "paid" ? <span className="text-[#137a50] font-semibold">مسدّدة</span>
                   : r.status === "late" ? <span className="text-[#a5322c] font-semibold">متأخرة</span>
                   : <span className="text-muted">قادمة</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn btn-ghost w-full justify-center mt-4" onClick={onClose}>إغلاق</button>
    </Shell>
  );
}

function DocModal({ doc, onClose }: { doc: { title: string; body: string }; onClose: () => void }) {
  return (
    <Shell onClose={onClose} wide>
      <h3 className="font-display font-bold text-deep text-lg mb-1">{doc.title}</h3>
      <p className="text-xs text-[#8a5a11] mb-4 bg-[#FBF1DF] border border-[#EBD9AA] rounded-lg p-2.5 leading-relaxed">
        هذا <b>خطاب تذكير إداري</b> تستخدمه بنفسك، وليس إنذارًا نظاميًّا ذا حجية.
        الإنذار الرسمي يُرسل عبر منصة «إيجار» فيُسلَّم إلكترونيًّا، ثم يكون طلب التنفيذ عبر «ناجز» استنادًا إلى العقد الموثّق.
        وثيق لا يقدّم خدمات قانونية، ولا يرفع دعاوى، ولا يستلم أو يحوّل أي مبالغ — راجع النص مع مختص مرخّص قبل أي استخدام رسمي.
      </p>
      <pre className="whitespace-pre-wrap bg-paper border border-line rounded-xl p-4 text-sm leading-8 text-ink" style={{ fontFamily: "inherit" }}>{doc.body}</pre>
      <div className="flex gap-2 mt-4">
        <button onClick={() => navigator.clipboard?.writeText(doc.body)} className="btn btn-primary flex-1 justify-center">نسخ النص</button>
        <button onClick={() => openDoc('<!doctype html><html dir="rtl"><meta charset="utf-8"><body><pre style="font-family:sans-serif;white-space:pre-wrap;padding:24px;line-height:1.9">' + doc.body.replace(/</g, "&lt;") + "</pre></body></html>")} className="btn btn-ghost flex-1 justify-center">طباعة</button>
        <button type="button" onClick={onClose} className="btn text-muted">إغلاق</button>
      </div>
    </Shell>
  );
}


/**
 * تنبيه يطلب ردًّا (29 أكتوبر 2026 — طلب عبيد: «رسائل التنبيهات لازم يكون لها رد»).
 *
 * كانت التنبيهات أنواعًا: نصّ أصفر بلا زر، أو زرّ تصحيح بلا «أعي ذلك»، أو نافذة
 * confirm من المتصفح عند الحفظ يضغط المكتب «موافق» فيها دون قراءة. الآن كل تنبيه:
 *   1) زرّ تصحيح بما يقترحه (إن وُجد)   2) «أعي ذلك» يُبقي ما أدخله
 * وبعد الرد يتحوّل إلى سطر أخضر يقول ما اختاره المكتب، ومعه «تراجع».
 * الحفظ لا يتمّ وتنبيه بلا رد — فلا يمرّ خطأ لأن أحدًا لم ينتبه له.
 *
 * sig: بصمة القيمة التي نُبّه عليها — «أعي ذلك» على 36,000 لا يسري على 360,000،
 *      والتصحيح يُبصم بالقيمة بعده: تعديلٌ لاحق غريب يُسأل عنه من جديد.
 */
type AdvAnswer = { choice: "ack" | "fix"; sig: string; note: string; undo?: () => void };
function Advisory({ answer, sig, title, children, fixLabel, onFix, ackLabel = "أعي ذلك — أبقِه كما هو", onAck, onUndo, tone = "warn" }: {
  answer?: AdvAnswer; sig: string; title: React.ReactNode; children?: React.ReactNode;
  fixLabel?: string; onFix?: () => void;
  /** null = لا تجاوز (خطأ لا يُحفظ — التصحيح وحده) */
  ackLabel?: string | null; onAck?: () => void;
  onUndo: () => void; tone?: "warn" | "late";
}) {
  const done = !!answer && answer.sig === sig;
  if (done) {
    return (
      <div role="status" className="mt-2 flex items-center gap-2 rounded-lg border border-[#B7DFC7] bg-[#E6F4EC] px-3 py-1.5 text-[12px] text-[#137a50]"
        onClick={(e) => { if (!(e.target as HTMLElement).closest("button,a,input,select,textarea")) e.preventDefault(); }}>
        <span className="flex-1 leading-relaxed">✓ {answer!.note}</span>
        <button type="button" className="underline underline-offset-4 font-semibold shrink-0 min-h-[36px] sm:min-h-0" onClick={onUndo}>تراجع</button>
      </div>
    );
  }
  const box = tone === "late" ? "border-[#F5C6C2] bg-[#FBE9E7] text-[#8f2b26]" : "border-[#F2D49B] bg-[#FFF6E5] text-[#7A4800]";
  return (
    /* النقرة على نصّ التنبيه لا تُفعّل عنصر الحقل المحيط (<label>) — ولا خانة إدخال فيه */
    <div role="alert" data-adv-pending="1" className={`mt-2 rounded-xl border p-3 text-[12.5px] leading-relaxed ${box}`}
      onClick={(e) => { if (!(e.target as HTMLElement).closest("button,a,input,select,textarea")) e.preventDefault(); }}>
      <div><b>{title}</b></div>
      {children && <div className="mt-1">{children}</div>}
      <div className="flex flex-wrap gap-2 mt-2.5">
        {fixLabel && onFix && (
          <button type="button" className="btn btn-gold text-xs min-h-[44px] sm:min-h-0" onClick={onFix}>{fixLabel}</button>
        )}
        {ackLabel && onAck && (
          <button type="button" className="btn btn-ghost text-xs min-h-[44px] sm:min-h-0 bg-white" onClick={onAck}>{ackLabel}</button>
        )}
      </div>
    </div>
  );
}

/** قيمة دفعة لا تتسق مع دورتها: أشيع خطأ صامت في الإدخال الأول (إيجار السنة في خانة الشهر أو العكس) */
function rentOddity(rent: number, freq: string): null | { kind: "high" | "low"; perMonth: number; perYear: number } {
  const st = freqMonths(freq);
  if (!st || !(rent > 0)) return null;           // يومي/أسبوعي: لا معيار شهري موثوق
  const perMonth = rent / st, perYear = perMonth * 12;
  if (freq !== "annual" && perMonth >= 20000) return { kind: "high", perMonth, perYear };
  if ((freq === "annual" || freq === "semiannual") && perYear < 6000) return { kind: "low", perMonth, perYear };
  return null;
}

function PortfolioStat({ v, l, tone }: { v: string; l: string; tone?: "warn" }) {
  return (
    <div>
      <div className={`font-display font-bold text-lg leading-none ${tone === "warn" ? "text-late" : "text-ink"}`}>{v}</div>
      <div className="text-xs text-muted mt-1">{l}</div>
    </div>
  );
}

function RenewModal({ tenant, unitWord, onClose, onRenew }: {
  tenant: Tenant; unitWord: string; onClose: () => void;
  onRenew: (o: { periods: number; newAmount: number | null; newFrequency: Frequency; fromToday?: boolean }) => void | Promise<unknown>;
}) {
  const cur = contractState(tenant);
  const curFreq = (tenant.payment_frequency || "monthly") as Frequency;
  const [freq, setFreq] = useState<Frequency>(curFreq);
  const [periods, setPeriods] = useState<string>(String(tenant.contract_periods || defaultTermPeriods(curFreq)));
  const [durCustom, setDurCustom] = useState(false);   // «مدة أخرى…» اختيار يُحفظ، لا يُستنتج من المدة
  /* تغيير الدورة يحفظ المدة لا العدد: شهري ×12 ← سنوي كان يبقى 12 = اثنتا عشرة سنة */
  function changeFreq(f: Frequency) {
    const mf = freqMonths(f), oldM = (Number(periods) || defaultTermPeriods(freq)) * (freqMonths(freq) || 0);
    if (oldM && mf) setPeriods(String(Math.max(1, Math.round(oldM / mf))));
    setFreq(f);
  }
  const [amount, setAmount] = useState<string>(String(tenant.rent_amount || ""));
  /* (دراسة 29 أكتوبر 2026) عقد منتهٍ منذ سنوات جُدِّد سنةً في التجربة فخرجت المدة
     «الجديدة» منتهية هي الأخرى — حسابيًّا صحيح (تبدأ من نهاية السابقة)، لكن لا
     أحد ينبّه المكتب. الآن: تحذير حين تنتهي المدة الجديدة في الماضي، وخيار
     «تبدأ من اليوم» (fromToday الذي تدعمه renewContract أصلًا) لعقد انتهى من زمن. */
  const [fromToday, setFromToday] = useState(false);
  /* ردّ المكتب على «تنتهي في الماضي» — لا تأكيد للتجديد قبله (Advisory) */
  const [pastAns, setPastAns] = useState<AdvAnswer | undefined>();
  const [busy, setBusy] = useState(false);
  const todayISO = today();
  const expired = !!cur.endDate && cur.endDate < todayISO;

  const preview = renewContract(tenant, {
    periods: Number(periods) || null,
    newAmount: Number(amount) || null,
    newFrequency: freq,
    fromToday: expired && fromToday,
  });
  const endsInPast = preview.contract_end !== null && preview.contract_end < todayISO;
  const pastPending = endsInPast && pastAns?.sig !== preview.contract_end;
  const changed = Number(amount) !== Number(tenant.rent_amount);
  const diff = Number(amount) - Number(tenant.rent_amount || 0);

  return (
    <Shell onClose={onClose}>
      <h3 className="font-display font-bold text-deep text-xl mb-1">تجديد العقد</h3>
      <p className="text-sm text-muted mb-4">{tenant.name} · {unitTitle(unitWord, tenant.unit, "plain")}</p>

      <div className="bg-paper2 border border-line rounded-xl p-3 mb-4 text-sm">
        <div className="font-semibold text-deep mb-1">المدة الحالية</div>
        <div className="text-muted text-xs leading-relaxed">
          من {tenant.contract_start || "—"} إلى <b className="text-ink">{cur.endDate}</b> ·
          {" "}{sar(tenant.rent_amount)} ريال / {freqShort(curFreq)} ·
          {" "}{cur.daysToEnd !== null && cur.daysToEnd >= 0 ? `متبقٍ ${plural(cur.daysToEnd, "يوم واحد", "يومان", "أيام", "يومًا")}` : "منتهية"}
        </div>
      </div>

      <div className="space-y-3">
        <Field label="دورة السداد للمدة الجديدة">
          <div className="grid grid-cols-3 gap-2">
            {FREQUENCIES.map((f) => (
              <button key={f.value} type="button" onClick={() => changeFreq(f.value)}
                className={`border-2 rounded-lg py-2 text-xs font-semibold transition ${
                  freq === f.value ? "border-gold bg-[#FBF1DF]" : "border-line hover:border-goldSoft"}`}>
                {f.label}
              </button>
            ))}
            <CustomFreqButton value={freq} onPick={(v) => changeFreq(v)} />
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          {/* «مدة العقد الجديد» لا «عدد الدفعات» — كنموذج الوحدة: المكتب يعرف المدة،
              والعدد يُحسب منها. «مدة أخرى» للمدد غير المعتادة. */}
          {(() => {
            const st = freqMonths(freq) || 0;
            const n = Number(periods) || defaultTermPeriods(freq);
            if (!st) return <Field label="عدد الدفعات"><input className="fld" type="number" value={periods} onChange={(e) => setPeriods(e.target.value)} /></Field>;
            const months = n * st;
            const PRESETS = [6, 12, 24, 36].filter((m) => m % st === 0);
            const custom = durCustom || !PRESETS.includes(months);
            const dur = (m: number) => m % 12 === 0 ? plural(m / 12, "سنة", "سنتان", "سنوات", "سنة") : plural(m, "شهر واحد", "شهران", "أشهر", "شهرًا");
            return (
              <Field label="مدة العقد الجديد" hint={`= ${plural(n, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")}`}>
                <select className="fld" value={custom ? "custom" : String(months)}
                  onChange={(e) => { if (e.target.value === "custom") { setDurCustom(true); return; } setDurCustom(false); setPeriods(String(Number(e.target.value) / st)); }}>
                  {PRESETS.map((m) => <option key={m} value={m}>{dur(m)}</option>)}
                  <option value="custom">{custom ? `مدة أخرى: ${dur(months)}` : "مدة أخرى…"}</option>
                </select>
                {custom && (
                  <input className="fld mt-1.5" type="number" min={st} step={st} value={months}
                    onChange={(e) => { const m = Number(e.target.value) || 0; if (m > 0 && m % st === 0) setPeriods(String(m / st)); }} />
                )}
              </Field>
            );
          })()}
          <Field label="دفعة الإيجار (ريال)"><input className="fld" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        </div>
      </div>

      {expired && (
        <label className="flex items-start gap-2 text-sm mt-4 cursor-pointer">
          <input type="checkbox" className="mt-1" checked={fromToday} onChange={(e) => setFromToday(e.target.checked)} />
          <span>تبدأ المدة الجديدة من اليوم<br />
            <span className="text-[11px] text-muted">بدل نهاية المدة السابقة ({cur.endDate}) — وما بينهما لا يُفوتَر</span></span>
        </label>
      )}

      {(endsInPast || (pastAns?.choice === "fix" && fromToday)) && (
        <Advisory sig={endsInPast ? preview.contract_end : "today"} answer={pastAns}
          title={`المدة الجديدة تنتهي في ${arDate(preview.contract_end)} — تاريخ مضى، فالعقد يبقى «منتهيًا» بعد التجديد.`}
          fixLabel={expired ? "ابدأ المدة الجديدة من اليوم" : undefined}
          onFix={() => { setFromToday(true); setPastAns({ choice: "fix", sig: "today", note: "المدة الجديدة تبدأ من اليوم" }); }}
          ackLabel="أعي ذلك — أبقِ التواريخ كما هي"
          onAck={() => setPastAns({ choice: "ack", sig: preview.contract_end, note: `أكّدتَ: مدة من ${arDate(preview.contract_start)} إلى ${arDate(preview.contract_end)} (مضت) — لتسوية مدة سابقة` })}
          onUndo={() => { if (pastAns?.choice === "fix") setFromToday(false); setPastAns(undefined); }}>
          زد المدة{expired ? "، أو ابدأها من اليوم" : ""} — أو أكّد إن كنت تسجّل مدة سابقة لتسويتها.
        </Advisory>
      )}

      <div className="bg-[#E6F4EC] border border-[#B7DFC7] rounded-xl p-3 mt-4 text-sm">
        <div className="font-semibold text-[#137a50] mb-1.5">المدة الجديدة بعد التجديد</div>
        <div className="text-[#137a50] space-y-1 text-xs leading-relaxed">
          <div>تبدأ: <b>{arDate(preview.contract_start)}</b> · تنتهي: <b>{arDate(preview.contract_end)}</b></div>
          {preview.gap && preview.gap.days > 0 && (
            <div>ما بين {arDate(preview.gap.from)} واليوم ({plural(preview.gap.days, "يوم واحد", "يومان", "أيام", "يومًا")}) لن يُفوتَر.</div>
          )}
          <div>إجمالي قيمة المدة: <b>{sar(preview.rent_amount * preview.contract_periods)} ريال</b></div>
          {changed && (
            <div>تغيّر الإيجار: <b>{diff > 0 ? "+" : ""}{sar(diff)} ريال</b> لكل دفعة
              {Number(tenant.rent_amount) > 0 && ` (${diff > 0 ? "+" : ""}${Math.round((diff / Number(tenant.rent_amount)) * 100)}%)`}
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-muted mt-3 leading-relaxed">
        سيبدأ عدّاد الدفعات من الصفر للمدة الجديدة، وسيُسجَّل التجديد تلقائيًّا في سجل العقار.
      </p>

      <div className="flex gap-2 mt-5">
        <button type="button" data-shell-cancel className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
        <button className="btn btn-gold flex-1 justify-center" disabled={busy || !Number(periods) || pastPending}
          title={pastPending ? "أجب على التنبيه أولًا" : undefined}
          /* يعود الزرّ إن توقّف التجديد (إلغاء سؤال أو خطأ) — كان يبقى «...» معطّلًا */
          onClick={() => { setBusy(true); Promise.resolve(onRenew({ periods: Number(periods), newAmount: Number(amount) || null, newFrequency: freq, fromToday: expired && fromToday })).finally(() => setBusy(false)); }}>
          {busy ? "..." : "تأكيد التجديد"}
        </button>
      </div>
    </Shell>
  );
}

function EnforcementModal({ tenant, unitWord, onClose, onSubmit }: {
  tenant: Tenant; unitWord: string; onClose: () => void; onSubmit: (no: string, order: string) => void;
}) {
  const [no, setNo] = useState(tenant.enforcement_no || "");
  const [order, setOrder] = useState(tenant.enforcement_order || "");
  const already = !!tenant.litigation;
  return (
    <Shell onClose={onClose}>
      <h3 className="font-display font-bold text-deep text-xl mb-1">{already ? "متابعة التنفيذ" : "رفع العقد للتنفيذ"}</h3>
      <p className="text-sm text-muted mb-4">{tenant.name} · {unitTitle(unitWord, tenant.unit, "plain")}</p>
      <div className="bg-[#F1F5F9] border border-[#CBD5E1] rounded-xl p-3 mb-4 text-xs text-[#475569] leading-relaxed">
        عند الرفع للتنفيذ تُجمّد الإشعارات الودّية (التذكير والخطابات) لهذا العقد، وتتحوّل حالته إلى «في التنفيذ». هذه متابعة إدارية فقط — وثيق لا يقدّم خدمات قانونية ولا يرفع دعاوى.
      </div>
      <div className="space-y-3">
        <Field label="رقم طلب التنفيذ" hint="من ناجز"><input className="fld" value={no} onChange={(e) => setNo(e.target.value)} placeholder="مثال: 4512345678" /></Field>
        <Field label="سند الأمر" hint="اختياري"><input className="fld" value={order} onChange={(e) => setOrder(e.target.value)} placeholder="رقم/وصف سند الأمر" /></Field>
      </div>
      <div className="flex gap-2 mt-6">
        <button type="button" data-shell-cancel className="btn btn-ghost flex-1 justify-center" onClick={onClose}>إلغاء</button>
        <button className="btn flex-1 justify-center" style={{ background: "#475569", color: "#fff" }} onClick={() => onSubmit(no.trim(), order.trim())}>
          {already ? "حفظ" : "رفع للتنفيذ"}
        </button>
      </div>
    </Shell>
  );
}

/** تذكير جماعي — يفتح واتساب لكل متأخر واحدًا تلو الآخر مع تتبّع من أُرسل له */
function RemindAllModal({ rows, unitWord, linkOf, onClose, demo = false, dueOf = (r) => r.st.amountDue }: {
  rows: Row[]; unitWord: string; linkOf: (t: Tenant) => string; onClose: () => void;
  /** المتأخر كما في الرسالة نفسها (شاملًا الضريبة) — كانت القائمة تقول 30,000 والرسالة 34,500 */
  dueOf?: (r: Row) => number;
  /** التجربة: مستأجروها بلا أرقام (عمدًا — لا رقم حقيقي يُراسَل بالخطأ)، فنعرض الرسالة الجاهزة نفسها */
  demo?: boolean;
}) {
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [shown, setShown] = useState<string | null>(null);
  /* (5 ديسمبر 2026 — جولة الدورين) Escape يُغلق كبقية النوافذ — كانت هذه وحدها تبقى مفتوحة */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); if (shown) setShown(null); else onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onClose]);
  const textOf = (t: Tenant) => { try { return new URL(linkOf(t)).searchParams.get("text") || ""; } catch { return ""; } };
  if (demo) return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl p-6 max-h-[92vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-display font-bold text-deep text-xl mb-1">💬 تذكير جماعي بالسداد</h3>
        <p className="text-sm text-muted mb-4">
          لكل متأخر رسالة جاهزة بمبلغه ودفعاته وتواريخها. في حسابك يفتح كل زر محادثة واتساب مع المستأجر
          والرسالة مكتوبة — ترسلها بضغطة وتنتقل للتالي. في التجربة المستأجرون بلا أرقام، فاعرض الرسالة كما ستصله:
        </p>
        <div className="flex flex-col gap-2">
          {rows.map(({ t, st }) => (
            <div key={t.id} className="rounded-xl border border-line bg-paper p-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate text-sm">{t.name}</div>
                  <div className="text-xs text-muted">{unitTitle(unitWord, t.unit, "plain")} · {countAr(st.unpaid, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")} · {sar(dueOf({ t, st } as Row))} ريال</div>
                </div>
                <button type="button" className="btn btn-wa text-xs" onClick={() => setShown(shown === t.id ? null : t.id)}>
                  {shown === t.id ? "إخفاء" : "عرض الرسالة"}
                </button>
              </div>
              {shown === t.id && (
                <div className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed rounded-lg bg-[#E7F7EE] border border-[#B7DFC7] p-3">{textOf(t)}</div>
              )}
            </div>
          ))}
          {!rows.length && <div className="text-center text-muted text-sm py-6">لا متأخرين في هذا العقار الآن.</div>}
        </div>
        <button type="button" className="btn btn-ghost w-full justify-center mt-4" onClick={onClose}>إغلاق</button>
      </div>
    </div>
  );
  const withPhone = rows.filter((r) => r.t.phone);
  const noPhone = rows.length - withPhone.length;
  const sentCount = Object.values(sent).filter(Boolean).length;
  /* (24 نوفمبر 2026 — تقييم رحلة العميل) كان على المكتب أن يبحث في القائمة عن التالي بعد كل رجوع من واتساب.
     الآن زرّ واحد كبير «أرسل للتالي» يفتح أول من لم يُرسل له — ضغطة لكل مستأجر، بلا تمرير ولا بحث. */
  const next = withPhone.find((r) => !sent[r.t.id]) || null;
  const openFor = (t: Tenant) => { openExternal(linkOf(t)); setSent((s) => ({ ...s, [t.id]: true })); };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl p-6 max-h-[92vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-display font-bold text-deep text-xl mb-1">💬 تذكير جماعي بالسداد</h3>
        <p className="text-sm text-muted mb-4">
          واتساب لا يسمح بالإرسال الجماعي الآلي — لكن كل زر هنا يفتح محادثة برسالة جاهزة بتفاصيل ذلك المستأجر.
          أرسلها بضغطة، وارجع للتالي. أُرسل {sentCount} من {withPhone.length}.
        </p>
        {withPhone.length > 0 && (next ? (
          <button type="button" data-testid="remind-next" className="btn btn-wa w-full justify-center min-h-[52px] text-base mb-3" onClick={() => openFor(next.t)}>
            💬 أرسل للتالي: {next.t.name || `${unitTitle(unitWord, next.t.unit, "plain")}`} <span className="text-xs opacity-90 tabular-nums">({sentCount + 1}/{withPhone.length})</span>
          </button>
        ) : (
          <div className="rounded-xl border border-[#B7DFC7] bg-[#F2FAF5] text-paid font-bold text-sm text-center p-3 mb-3">✓ فُتحت رسائل الجميع ({withPhone.length})</div>
        ))}

        <div className="flex flex-col gap-2">
          {withPhone.map(({ t, st }) => (
            <div key={t.id} className={`flex items-center gap-3 rounded-xl border p-3 ${sent[t.id] ? "border-[#B7DFC7] bg-[#F2FAF5]" : "border-line bg-paper"}`}>
              <div className="min-w-0 flex-1">
                <div className="font-semibold truncate text-sm">{t.name}</div>
                <div className="text-xs text-muted">{unitTitle(unitWord, t.unit, "plain")} · {countAr(st.unpaid, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")} · {sar(dueOf({ t, st } as Row))} ريال</div>
              </div>
              {sent[t.id] && <span className="text-xs font-bold text-paid">✓ أُرسل</span>}
              <a href={linkOf(t)} target="_blank" rel="noreferrer" className="btn btn-wa text-xs"
                /* openExternal كأزرار الصفوف — رابط عادي داخل تطبيق تليجرام يُفسد العربية بترميز مزدوج */
                onClick={(e) => { e.preventDefault(); openFor(t); }}>{sent[t.id] ? "مرة أخرى" : "فتح واتساب"}</a>
            </div>
          ))}
          {!withPhone.length && <div className="text-center text-muted text-sm py-6">لا يوجد متأخرون لديهم أرقام جوال مسجّلة.</div>}
        </div>

        {noPhone > 0 && (
          <p className="text-xs text-[#8a5a11] mt-3 bg-[#FBF1DF] border border-[#EBD9AA] rounded-lg p-2.5">
            {noPhone} متأخر بلا رقم جوال — أضف أرقامهم من تعديل الوحدة ليظهروا هنا.
          </p>
        )}

        <button type="button" className="btn btn-ghost w-full justify-center mt-4" onClick={onClose}>إغلاق</button>
      </div>
    </div>
  );
}
