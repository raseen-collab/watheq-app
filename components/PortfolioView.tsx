"use client";
import { searchTenants } from "@/lib/tenant-search";
import { searchProperties } from "@/lib/property-search";
import { withUnitWord, unitWordFor, unitInMsg } from "@/lib/domain";
import { friendlyError } from "@/lib/friendlyError";
// ============================================================
// وثيق — نظرة عامة على المحفظة: كل العقارات في صفحة واحدة
//
// لمكتب بعشرين أو ثلاثين عقارًا: فتح كل عقار على حدة لمعرفة من تأخّر
// ليس عملًا بل عقابًا. هنا: أرقام المحفظة كلها، ثم كل ما يحتاج إجراءً
// من كل العقارات في قوائم واحدة، ثم جدول العقارات بأرقامها، وبحث واحد
// يجد أي مستأجر بالاسم أو الجوال أو الهوية أو رقم العقد أو العداد.
// ============================================================

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { fetchAllRows } from "@/lib/fetch-all";
import { createClient } from "@/lib/supabase-client";
import { contractState, isVacant, splitVat, unitVatApplies, dueWithVat, defaultTermPeriods, freqMonths, installmentAt, nextInstallmentDue, type Frequency } from "@/lib/contracts";
import { annualRentRoll } from "@/lib/income";
import { isPartialOnly, renewalDue } from "@/lib/contract-state";
import { contractEnded } from "@/lib/contract-ended";
import { snoozeMap, staleUnits, SNOOZE_PREFIX } from "@/lib/monthly-review";
import { missingContractNos } from "@/lib/ejar";
import { sar, waLink, today, daysAr, normalizeSearch, countAr } from "@/lib/utils";
import { arDate } from "@/lib/documents";
import { endNoticeText, endNoticeTextEn, noticeTermsOf, reminderText, reminderTextEn, type ReminderInput } from "@/lib/tenant-messages";
import { pickMsg } from "@/lib/msg-lang";
import { unitWordEn } from "@/lib/docEn";
import { getOffice } from "@/lib/office";
import { alertCount, complianceState, KIND_META, type ComplianceItem } from "@/lib/compliance";
import ComplianceModal from "@/components/ComplianceModal";
import { hijriShort } from "@/lib/hijri";
import ExpensesOverview from "@/components/ExpensesOverview";
import { parseDocQuery, paymentsFilter, expensesFilter, snippet } from "@/lib/doc-search";

type Tenant = any; type Property = any;
/** نافذة تُفتح في صفحة العقار مباشرة: عقد انتهى · متأخر بلا دفعات · أرقام عقود إيجار */
type OpenWhat = "ended" | "review" | "ejar";
const PER_MONTH = new Proxy({} as Record<string, number>, { get: (_o, f: string) => f === "daily" ? 30 : f === "weekly" ? 4.33 : 1 / (freqMonths(f) || 1) });

export default function PortfolioView({ properties, windows, compliance, orgName = "", issuer = {}, db, demo = false, onOpen }: {
  properties: Property[];
  windows: { soon: number; imminent: number; expiring: number };
  /** التزامات المكتب — انتقلت من قائمة «مستندات» في صفحة العقار: للمكتب كله لا لعقار */
  compliance?: ComplianceItem[]; orgName?: string; issuer?: any;
  /** (24 نوفمبر 2026) التجربة العامة: قاعدة المتصفح بدل الخادم، و«فتح» يعود للوحة بدل رابط */
  db?: any; demo?: boolean; onOpen?: (propertyId: string, q?: string, open?: OpenWhat) => void;
}) {
  const supabase = useMemo(() => db || createClient(), [db]);
  const router = useRouter();
  /** «فتح» عقار: رابط في الحساب الحقيقي، وزرّ يعود للوحة في التجربة */
  const OpenBtn = ({ pid, q: qq, label = "فتح", className = "btn btn-ghost text-xs", open }: { pid: string; q?: string; label?: React.ReactNode; className?: string; open?: OpenWhat }) =>
    demo && onOpen
      ? <button type="button" className={className} onClick={() => onOpen(pid, qq, open)}>{label}</button>
      : <Link className={className} href={`/dashboard/property?p=${pid}${qq ? `&q=${encodeURIComponent(qq)}` : ""}${open ? `&${open}=1` : ""}`}>{label}</Link>;
  const demoJoin = () => window.dispatchEvent(new CustomEvent("watheq:demo-join"));
  const [comp, setComp] = useState<ComplianceItem[]>(compliance || []);
  const [compOpen, setCompOpen] = useState(false);
  /* صلاحية إدارة الالتزامات — كما في صفحة العقار (الحماية الحقيقية في القاعدة) */
  const [canComp, setCanComp] = useState(true);
  useEffect(() => { if (demo) return; getOffice(supabase).then((o) => setCanComp(o?.isOwner !== false || (o?.perms || {}).manage_compliance !== false)); }, [supabase, demo]);
  /* مصروفات الشهر لكل العقارات: على المالك، وعلى المكتب */
  const [expMonth, setExpMonth] = useState<{ owner: number; office: number } | null>(null);
  const [q, setQ] = useState("");
  /**
   * «يحتاج إجراء» كان يقصّ عند 12 ويقول «افتح كل عقار لرؤيتهم» — وهذا
   * يُبطل الغرض من الشاشة: صاحب المكتب جاء ليرى كل شيء في مكان واحد لا
   * ليفتح عشرين عقارًا. والأسوأ أن «مستحق» و«تنتهي قريبًا» كانتا تُقصّان
   * بلا أي تنبيه، فلا يعلم أن هناك المزيد.
   *
   * الآن: يُعرض اثنا عشر أولًا (حتى تبقى الشاشة قابلة للمسح بالعين)،
   * وزرّ واحد يفتح البقية في مكانها.
   */
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const CAP = 8;
  const More = ({ k, n }: { k: string; n: number }) =>
    n <= CAP ? null : (
      <button type="button" onClick={() => setShowAll((s) => ({ ...s, [k]: !s[k] }))}
        className="w-full min-h-[44px] text-sm font-semibold text-goldInk border-t border-line">
        {showAll[k] ? "عرض أقل" : `عرض الباقي (${n - CAP})`}
      </button>
    );
  const cut = <T,>(k: string, arr: T[]) => (showAll[k] ? arr : arr.slice(0, CAP));
  const [monthCollected, setMonthCollected] = useState<Record<string, number> | null>(null);
  /* تحصيل اليوم وأمس (10 أكتوبر 2026 — طلب مكتب التميز: «صاحب المكتب يبغى يشوف تحصيل
     اليوم أو أمس»). من الاستعلام نفسه، بتاريخ الدفع (paid_on) كما في «المحصَّل هذا الشهر»،
     والتراجعات (مبالغ سالبة) تُطرح فيساوي الرقمُ ما بقي فعلًا. */
  const [dayPays, setDayPays] = useState<{ today: any[]; yesterday: any[] } | null>(null);
  const [dayOpen, setDayOpen] = useState<null | "today" | "yesterday" | "custom">(null);
  /* أي يوم يختاره المكتب — استعلام مستقل لذلك اليوم وحده */
  const [pickDate, setPickDate] = useState("");
  const [pickPays, setPickPays] = useState<any[] | null>(null);
  const [pickErr, setPickErr] = useState("");
  useEffect(() => {
    if (!pickDate) { setPickPays(null); return; }
    const ids = properties.map((p) => p.id);
    if (!ids.length) { setPickPays([]); return; }
    let live = true;
    setPickPays(null); setPickErr("");
    fetchAllRows(supabase as any, "payments", "id, property_id, tenant_id, amount, paid_on, method, created_at, applies_to, reverses, payer_name, unit_label", (q) => q.in("property_id", ids).eq("paid_on", pickDate))
      .then((data) => { if (live) setPickPays([...data].sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")))); })
      .catch((e) => { if (live) setPickErr(friendlyError(e?.message || "تعذّر التحميل")); });
    return () => { live = false; };
  }, [pickDate, properties, supabase]);
  const [expOpen, setExpOpen] = useState(false);
  /* جدول العقارات بلا ترقيم: مكتب بمئة عقار يرسم 100 صف دفعة واحدة ويطيل
     الصفحة بلا فائدة — الأهم أعلاها (مرتّبة بالأكثر متأخرات). */
  const [propsShown, setPropsShown] = useState(25);
  const [propSort, setPropSort] = useState<"overdue" | "vacant" | "name">("overdue");
  const [tab, setTab] = useState<string | null>(null);
  const [moneyOpen, setMoneyOpen] = useState(false);
  /* فتح لوحة المفاتيح من نفسها على الجوال يغطّي نصف الصفحة قبل أن تُقرأ */
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches) searchRef.current?.focus({ preventScroll: true }); }, []);

  // المحصَّل هذا الشهر لكل عقار — استعلام واحد لكل المحفظة
  useEffect(() => {
    /* حدود الشهر بتوقيت الرياض، حتى اليوم — كصفحة العقار، فيساوي المجموعُ مجموعَ خلاياها */
    const to = today(), from = `${to.slice(0, 7)}-01`;
    /* أمس بتوقيت الرياض: حساب على التاريخ نفسه (UTC) فلا ينزاح يومًا مع فرق التوقيت */
    const yd = new Date(`${to}T00:00:00Z`); yd.setUTCDate(yd.getUTCDate() - 1);
    const yesterday = yd.toISOString().slice(0, 10);
    const qFrom = yesterday < from ? yesterday : from;
    const ids = properties.map((p) => p.id);
    if (!ids.length) { setMonthCollected({}); setExpMonth({ owner: 0, office: 0 }); setDayPays({ today: [], yesterday: [] }); return; }
    fetchAllRows(supabase as any, "expenses", "id, amount, billable", (q) => q.in("property_id", ids).gte("spent_on", from).lte("spent_on", to))
      .then((data) => { let owner = 0, office = 0;
        data.forEach((e: any) => { if (e.billable === false) office += Number(e.amount) || 0; else owner += Number(e.amount) || 0; });
        setExpMonth({ owner, office }); })
      .catch((e) => console.error("month expenses", e?.message));
    /* على دفعات، والفشل يُبقي «…» — كان يعرض «0 محصَّل» رقمًا خاطئًا */
    fetchAllRows(supabase as any, "payments", "id, property_id, tenant_id, amount, paid_on, method, created_at, applies_to, reverses, payer_name, unit_label", (q) => q.in("property_id", ids).gte("paid_on", qFrom).lte("paid_on", to))
      .then((data) => {
        const m: Record<string, number> = {};
        const td: any[] = [], yy: any[] = [];
        data.forEach((x: any) => {
          const d = String(x.paid_on || "").slice(0, 10);
          if (d >= from) m[x.property_id] = (m[x.property_id] || 0) + (Number(x.amount) || 0);
          if (d === to) td.push(x); else if (d === yesterday) yy.push(x);
        });
        const byTime = (a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || ""));
        setMonthCollected(m);
        setDayPays({ today: td.sort(byTime), yesterday: yy.sort(byTime) });
      })
      .catch((e) => console.error("month collected", e?.message));
  }, [properties, supabase]);

  const rows = useMemo(() => {
    const out: { p: Property; t: Tenant; st: ReturnType<typeof contractState> }[] = [];
    properties.forEach((p) => (p.tenants || []).forEach((t: Tenant) => {
      const st = contractState(t, {
        graceDays: Number(p.grace_days) || 0,
        soonDays: Number(p.soon_days) || windows.soon,
        imminentDays: Number(p.imminent_days) || windows.imminent,
        expiringDays: Number(p.expiring_days) || windows.expiring,
      });
      out.push({ p, t, st });
    }));
    return out;
  }, [properties, windows]);

  const totals = useMemo(() => {
    const T = { units: 0, vacant: 0, late: 0, overdue: 0, due: 0, soon: 0, expiring: 0, partial: 0, monthly: 0, litigation: 0, carried: 0 };
    rows.forEach(({ p, t, st }) => {
      T.units++;
      /* (تدقيق R2) المتأخرات السابقة: محمولة على الوحدة — تُجمع قبل استثناء الشاغرة كما في arrearsOf */
      T.carried += Number((st as any).carriedDebt) || 0;
      if (isVacant(t)) { T.vacant++; return; }
      if (t.litigation) T.litigation++;
      else if (st.status === "late") { isPartialOnly(st) ? T.partial++ : T.late++; T.overdue += dueWithVat(st, t, p); }
      else if (st.status === "soon") { st.soonTier === "near" ? T.soon++ : T.due++; }
      if (renewalDue(t, st) && !t.litigation) T.expiring++;   // (25 نوفمبر) نفس تعريف صفحة العقار
      T.monthly += (Number(t.rent_amount) || 0) * (PER_MONTH[t.payment_frequency || "monthly"] || 1);
    });
    return T;
  }, [rows]);
  const collectedTotal = monthCollected ? Object.values(monthCollected).reduce((a, b) => a + b, 0) : null;

  // ---------- البحث الشامل ----------
  /* توحيد الطرفين (30 سبتمبر 2026): كانت الأرقام العربية تُحوَّل في النص المبحوث وحده،
     و«مني/منى» و«فاطمه/فاطمة» و«احمد/أحمد» لا تتطابق — نفس توحيد صفحة العقار */
  const needle = normalizeSearch(q);
  /* البحث برقم السند أو نص الحوالة (24 نوفمبر 2026 — طلب مكتب الأولى): استعلام للقاعدة
     بعد توقّف الكتابة، لأن الدفعات والمصروفات لا تُحمَّل في هذه الصفحة. RLS تحصره في المكتب. */
  /* مقتطف فقط حين يكون النص فيه فعلًا — البحث برقم السند وحده لا يعرض ملاحظة لا علاقة لها */
  const hitSnip = (parts: any[], text: string) => {
    const full = parts.filter(Boolean).join(" · ");
    return text && full.toLowerCase().includes(text.toLowerCase()) ? snippet(full, text) : "";
  };
  type DocHit = { key: string; kind: "rc" | "pv"; no: string | null; amount: number; date: string; pid: string; who: string; unit: string; snip: string; reversed: boolean };
  const [docHits, setDocHits] = useState<DocHit[] | null>(null);
  useEffect(() => {
    const dq = parseDocQuery(q);
    const pf = paymentsFilter(dq), ef = expensesFilter(dq);
    const ids = properties.map((p) => p.id);
    if ((!pf && !ef) || !ids.length) { setDocHits(null); return; }
    let live = true;
    const tm = setTimeout(async () => {
      const out: DocHit[] = [];
      const idChunk = ids.slice(0, 300);
      if (pf) {
        const { data } = await supabase.from("payments")
          .select("id, property_id, amount, paid_on, receipt_no, reference, note, payer_name, unit_label, reverses")
          .in("property_id", idChunk).or(pf).order("paid_on", { ascending: false }).limit(15);
        (data || []).forEach((x: any) => out.push({ key: "p" + x.id, kind: "rc", no: x.receipt_no, amount: Number(x.amount) || 0, date: x.paid_on,
          pid: x.property_id, who: x.payer_name || "", unit: x.unit_label || "",
          snip: hitSnip([x.reference, x.note], dq.text), reversed: !!x.reverses }));
      }
      if (ef) {
        const { data } = await supabase.from("expenses")
          .select("id, property_id, amount, spent_on, voucher_no, note, payee_name, payee_ref, invoice_no, unit")
          .in("property_id", idChunk).or(ef).order("spent_on", { ascending: false }).limit(15);
        (data || []).forEach((x: any) => out.push({ key: "e" + x.id, kind: "pv", no: x.voucher_no, amount: Number(x.amount) || 0, date: x.spent_on,
          pid: x.property_id, who: x.payee_name || "", unit: x.unit || "",
          snip: hitSnip([x.note, x.payee_ref, x.invoice_no], dq.text), reversed: false }));
      }
      if (live) setDocHits(out);
    }, 350);
    return () => { live = false; clearTimeout(tm); };
  }, [q, properties, supabase]);
  /* رقم من خانة واحدة رقم وحدة؛ والحرف الواحد لا يُبحث به */
  const canSearch = needle.length >= 2 || /^\d$/.test(needle);
  const hits = canSearch ? searchTenants(rows, q, ({ p, t }) => ({ name: t.name, unit: t.unit, extra: p.name,
    codes: [t.phone, t.phone2, t.national_id, t.contract_no, t.elec_account, t.water_account] })) : [];

  /* (26 ديسمبر 2026) العقار نفسه أولًا: كان اسم العقار يعرض مستأجريه واحدًا واحدًا بلا طريق إليه */
  const propHits = needle.length >= 2 ? searchProperties(properties, q).slice(0, 8) : [];

  const late = rows.filter(({ t, st }) => !isVacant(t) && !t.litigation && st.status === "late").sort((a, b) => dueWithVat(b.st, b.t, b.p) - dueWithVat(a.st, a.t, a.p));
  /* (تدقيق R7) بلا وحدات التنفيذ القضائي — لا تُذكَّر بالدفع، وإجمالي «تستحق» يستثنيها أصلًا */
  const due = rows.filter(({ t, st }) => !isVacant(t) && !t.litigation && st.status === "soon").sort((a, b) => (a.st.daysToNextDue ?? 0) - (b.st.daysToNextDue ?? 0));
  /* المنتهي (أيام سالبة) أولًا ثم الأقرب انتهاءً */
  const expiring = rows.filter(({ t, st }) => renewalDue(t, st) && !t.litigation).sort((a, b) => (a.st.daysToEnd ?? 0) - (b.st.daysToEnd ?? 0));
  /* (26 ديسمبر 2026) ما أجّله المكتب «اسألني بعد أسبوع» في صفحة العقار لا يُعاد هنا */
  const [snooze, setSnooze] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    try { setSnooze(JSON.parse(localStorage.getItem("wq-review-snooze") || "{}") || {}); } catch { /* */ }
    if (!demo) (async () => {
      const o = await getOffice(supabase); if (!o?.officeId) return;
      const { data } = await supabase.from("review_dismissals").select("item_key,until").eq("user_id", o.officeId).ilike("item_key", `${SNOOZE_PREFIX}%`).limit(5000);
      if (live && data) setSnooze((m) => ({ ...m, ...snoozeMap(data, today()) }));
    })().catch(() => {});
    return () => { live = false; };
  }, [supabase, demo]);
  const ended = expiring.filter(({ t, st }) => contractEnded(t, st) && !(snooze[`end:${t.id}`] > today()));
  const ending = expiring.filter(({ st }) => (st.daysToEnd ?? 0) >= 0);
  /* الشاغرة: الأقدم فراغًا أولًا — هي التي تخسّر المالك أكثر */
  const vacant = rows.filter(({ t }) => isVacant(t)).sort((a, b) => String(a.t.move_out_date || "9999").localeCompare(String(b.t.move_out_date || "9999")));
  /* (محاكاة 10 ديسمبر) المهام المستحقة من كل العقارات — كانت لا تظهر هنا فيفتح المكتب كل عمارة ليعرفها */
  const tasksDue = useMemo(() => {
    const to = today();
    const out: { id: string; p: Property; text: string; due: string; unit?: string | null }[] = [];
    (properties || []).forEach((p: any) => (Array.isArray(p.property_notes) ? p.property_notes : []).forEach((n: any) => {
      if (n?.due_date && !n.done_at && String(n.due_date).slice(0, 10) <= to) out.push({ id: n.id, p, text: String(n.text || ""), due: String(n.due_date).slice(0, 10), unit: n.unit });
    }));
    return out.sort((a, b) => a.due.localeCompare(b.due));
  }, [properties]);

  /* (31 ديسمبر 2026) كانا في بطاقة «اليوم» داخل كل عقار — انتقلا معها إلى هنا لكل العقارات */
  const [paid90, setPaid90] = useState<any[] | null>(null);
  useEffect(() => {
    let live = true;
    const ids = (properties || []).map((p: any) => p.id); if (!ids.length) return;
    const d = new Date(today() + "T12:00:00"); d.setDate(d.getDate() - 90);
    fetchAllRows(supabase, "payments", "id,tenant_id,paid_on,amount", (qq) => qq.in("property_id", ids).gte("paid_on", d.toISOString().slice(0, 10)).gt("amount", 0))
      .then((x) => { if (live) setPaid90(x); }, () => { if (live) setPaid90(null); });
    return () => { live = false; };
  }, [properties, supabase]);
  const stale = paid90 ? staleUnits(properties, paid90, today(), snooze) : [];
  const [canTen, setCanTen] = useState(false);
  useEffect(() => { if (demo) return; getOffice(supabase).then((o) => setCanTen(o?.isOwner !== false || (o?.perms || {}).edit_tenants !== false)).catch(() => {}); }, [supabase, demo]);
  /* «لاحقًا»: لكل عقار 30 يومًا، في هذا المتصفح فقط */
  const [ejarLater, setEjarLater] = useState<Record<string, number>>({});
  useEffect(() => { try { setEjarLater(JSON.parse(localStorage.getItem("wq_ejar_later") || "{}") || {}); } catch { /* */ } }, []);
  const snoozeEjar = (pid: string) => setEjarLater((m) => {
    const n = { ...m, [pid]: Date.now() + 30 * 86400000 };
    try { localStorage.setItem("wq_ejar_later", JSON.stringify(n)); } catch { /* */ }
    return n;
  });
  const noEjar = !canTen ? [] : properties.filter((p: any) => !((ejarLater[p.id] || 0) > Date.now()))
    .map((p) => ({ p, c: missingContractNos(p.tenants || []).length })).filter((x) => x.c > 0).sort((a, b) => b.c - a.c);

  const perProperty = properties.map((p) => {
    const mine = rows.filter((r) => r.p.id === p.id);
    const occ = mine.filter((r) => !isVacant(r.t));
    return {
      p, units: mine.length, occupied: occ.length,
      late: occ.filter((r) => r.st.status === "late" && !r.t.litigation).length,
      /* نفس قاعدة arrearsOf التي تحسب بها إجماليات الأعلى — كان العمود
         يضمّ وحدات التنفيذ فيخالف الإجمالي فوقه في الصفحة نفسها */
      overdue: occ.reduce((a, r) => a + (!r.t.litigation && r.st.status === "late" ? dueWithVat(r.st, r.t, r.p) : 0), 0),
      due: occ.filter((r) => r.st.status === "soon" && !r.t.litigation).length,
      expiring: occ.filter((r) => renewalDue(r.t, r.st) && !r.t.litigation).length,
      monthly: occ.reduce((a, r) => a + (Number(r.t.rent_amount) || 0) * (PER_MONTH[r.t.payment_frequency || "monthly"] || 1), 0),
      /* عقار بلا دفعات هذا الشهر غائب عن الخريطة: صفر لا «…» (كان يبقى «…» للأبد) */
      collected: monthCollected ? (monthCollected[p.id] ?? 0) : null,
    };
  }).sort((a, b) => (propSort === "name" ? 0 : propSort === "vacant" ? (b.units - b.occupied) - (a.units - a.occupied) : b.overdue - a.overdue || b.late - a.late)
    || String(a.p.name || "").trim().localeCompare(String(b.p.name || "").trim(), "ar", { numeric: true }));

  /* (24 نوفمبر 2026) التذكير نفسه في لوحة العقار (lib/tenant-messages) — بلغة المستأجر (v105) */
  const remind = (p: Property, t: Tenant, st: any) => {
    const v = { enabled: unitVatApplies(t, p), rate: Number((p as any).vat_rate) || 15, inclusive: (p as any).vat_inclusive !== false };
    /* (تدقيق R4) الدفعة القادمة بقيمتها الفعلية والمسدَّد منها مقدّمًا */
    const one = splitVat(st.unpaid === 0 ? installmentAt(t as any, Number(t.paid_periods) || 0) : Number(t.rent_amount) || 0, v);
    const oneLeft = splitVat(nextInstallmentDue(t as any), v);
    const ri: ReminderInput = {
      tenantName: t.name || "", unitText: unitInMsg(unitWordFor(t.unit_type, p.property_type), t.unit),
      unitTextEn: unitInMsg(unitWordEn(t.unit_type, p.property_type), t.unit), propertyName: p.name,
      hijri: t.calendar === "hijri", unpaid: Number(st.unpaid) || 0, nextDueDate: st.nextDueDate || null,
      daysToNextDue: st.daysToNextDue ?? null, upcomingDate: st.upcomingDate || null,
      instalment: one.total, instalmentVat: one.vat, instalmentLeft: st.unpaid === 0 ? oneLeft.total : undefined, partial: st.hasPartial ? Number(st.partial) || 0 : 0,
      owed: v.enabled ? splitVat(Number(st.amountDue) || 0, v).total : (Number(st.amountDue) || 0), owedVat: v.enabled,
      carried: Math.max(0, Number(t.carried_debt) || 0),
      endDate: st.endDate || null, daysToEnd: st.daysToEnd ?? null, expiringSoon: !!st.expiringSoon,
      signer: issuer?.billing_name || orgName || (p as any).manager || "إدارة الأملاك",
    };
    return waLink(t.phone, pickMsg(t.msg_lang, () => reminderText(ri), () => reminderTextEn(ri)));
  };

  const endNotice = (p: Property, t: Tenant, st: any) => {
    const v = { enabled: unitVatApplies(t, p), rate: Number((p as any).vat_rate) || 15, inclusive: (p as any).vat_inclusive !== false };
    /* (تدقيق R4) القسط القادم بقيمته الفعلية */
    const one = splitVat(st.unpaid === 0 ? nextInstallmentDue(t as any) : installmentAt(t as any, (Number(t.paid_periods) || 0) + (Number(st.unpaid) || 0)), v);
    const ni: any = {
      mode: "end", tenantName: t.name || "", unitTextEn: unitInMsg(unitWordEn(t.unit_type, p.property_type), t.unit),
      unitText: unitInMsg(unitWordFor(t.unit_type, p.property_type), t.unit), propertyName: p.name,
      endDate: st.endDate, daysToEnd: st.daysToEnd, hijri: (t as any).calendar === "hijri",
      overdue: v.enabled ? splitVat(Number(st.amountDue) || 0, v).total : (Number(st.amountDue) || 0), overdueVat: v.enabled,
      unpaid: Number(st.unpaid) || 0, carried: Math.max(0, Number((t as any).carried_debt) || 0),
      upcomingDate: st.unpaid === 0 ? st.nextDueDate : st.upcomingDate, upcomingAmount: one.total,
      signer: issuer?.billing_name || orgName || (p as any).manager || "إدارة الأملاك",
      terms: noticeTermsOf(issuer),
      annualRent: (Number(t.rent_amount) || 0) * defaultTermPeriods((t.payment_frequency || "monthly") as Frequency),
    };
    return waLink(t.phone, pickMsg(t.msg_lang, () => endNoticeText(ni), () => endNoticeTextEn(ni)));
  };

  const Item = ({ p, t, st, note, tone }: { p: Property; t: Tenant; st: any; note: string; tone?: "late" | "due" | "exp" }) => (
    <div className="flex items-center justify-between gap-3 bg-white text-deep border border-line rounded-lg px-3 py-2 text-sm min-w-0">
      <div className="min-w-0 flex-1">
        <div className="font-semibold truncate text-deep">{t.name || <span className="text-muted font-normal">(بلا اسم مستأجر)</span>} <span className="text-muted font-normal text-xs">· {withUnitWord(unitWordFor(t.unit_type, p.property_type), t.unit)} · {p.name}</span></div>
        <div className={`text-[11px] truncate ${tone === "late" ? "text-late font-semibold" : tone === "due" ? "text-[#9A4B00]" : tone === "exp" ? "text-[#991B1B]" : "text-muted"}`}>{note}</div>
      </div>
      <div className="flex gap-1.5 shrink-0">
        {tone !== "exp" && t.phone && <a className="btn btn-wa text-xs px-2.5" href={remind(p, t, st)} target="_blank" rel="noreferrer" title="تذكير واتساب">💬</a>}
        {/* عقود تنتهي: إشعار بانتهاء العقد مع حالة المستحقات (lib/tenant-messages) */}
        {tone === "exp" && t.phone && <a className="btn btn-wa text-xs px-2.5" href={endNotice(p, t, st)} target="_blank" rel="noreferrer" title="إشعار انتهاء العقد (واتساب)">📅</a>}
        <OpenBtn pid={p.id} q={t.unit || t.name} />
      </div>
    </div>
  );

  const monthName = arDate(`${today().slice(0, 7)}-01`).replace(/^\S+\s+/, "").replace(/\s*\d{4}.*$/, "");
  const rent = annualRentRoll(rows.map((r: any) => r.t));
  const sumOf = (a: any[]) => a.reduce((x, y) => x + (Number(y.amount) || 0), 0);
  const whereOf = (p: Property, t: Tenant) => `${withUnitWord(unitWordFor(t.unit_type, p.property_type), t.unit)} · ${p.name}`;
  /* «ابدأ بالأكبر»: خمسة من ستين متأخرًا عليهم غالبًا جزء كبير من المبلغ */
  const top5 = late.slice(0, 5).reduce((a, r) => a + dueWithVat(r.st, r.t, r.p), 0);
  const tabs = [
    { k: "late", label: "متأخرون", hot: true, n: late.length, hint: late.length > 5 && totals.overdue > 0
      ? <>ابدأ من فوق: أول خمسة عليهم <b className="text-ink tabular-nums">{sar(Math.round(top5))}</b> ريال، يعني {Math.round((top5 / totals.overdue) * 100)}% من المتأخر.</>
      : "مرتّبون من الأكبر. «ذكّر» يفتح رسالة الواتساب جاهزة." },
    { k: "ended", label: "عقود انتهت", hot: true, n: ended.length, hint: "المستأجر ساكن والعقد انتهى، وإيجاره بعدها لا يُحسب. جاوب: تجدّد أو طلع؟" },
    { k: "due", label: "تستحق قريبًا", hot: false, n: due.length, hint: `دفعات تحلّ خلال ${daysAr(windows.soon)}. ذكّرهم قبل الموعد.` },
    { k: "ending", label: "عقود تنتهي قريبًا", hot: false, n: ending.length, hint: `تنتهي خلال ${daysAr(windows.expiring)}. اسأل المستأجر من الآن: يجدّد أو يطلع؟` },
    { k: "tasks", label: "مهام", hot: false, n: tasksDue.length, hint: "مهام كتبتها في سجل العقار وحلّ موعدها." },
    { k: "stale", label: "متأخر بلا دفعات", hot: false, n: stale.length, hint: "عليهم متأخر ولم تُسجَّل لهم أي دفعة منذ 3 أشهر. فعلًا لم يدفعوا، أم استلمت ولم تسجّل؟" },
    { k: "vacant", label: "شاغرة", hot: false, n: vacant.length, hint: "الأقدم فراغًا أولًا." },
    { k: "ejar", label: "بلا رقم عقد إيجار", hot: false, n: noEjar.reduce((a, x) => a + x.c, 0), hint: "الرقم يُطبع في السندات والكشوف، وتبحث به عن المستأجر." },
  ].filter((x) => x.n > 0);
  const cur = tabs.some((x) => x.k === tab) ? tab : tabs[0]?.k ?? null;
  const TodoRow = ({ pid, q: qq, title, where, amount, note, tone, action }: { pid: string; q?: string; title: string; where: string; amount?: string; note: string; tone?: "late" | "due"; action?: React.ReactNode }) => (
    <div className="flex items-center gap-2 pe-4 min-w-0">
      <OpenBtn pid={pid} q={qq} className="flex-1 min-w-0 flex items-center gap-3 ps-4 py-3 text-start min-h-[64px] hover:bg-paper active:bg-paper2" label={<>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-[15px] text-deep truncate">{title || "بلا اسم"}</span>
          <span className="block text-xs text-muted truncate">{where}</span>
          <span className={`block text-xs truncate ${tone === "late" ? "text-late" : tone === "due" ? "text-[#9A4B00]" : "text-muted"}`}>{note}</span>
        </span>
        {amount && <span className="shrink-0 font-bold tabular-nums text-late text-[15px]">{amount}</span>}</>} />
      {action ? <span className="shrink-0">{action}</span> : <span aria-hidden className="shrink-0 text-muted">‹</span>}
    </div>
  );

  /* التزامات المكتب — عقود الوساطة وتراخيص الإعلانات ورخصة فال. ما فيها تنبيه يطلع تحت «يحتاج منك»، وإلا فآخر الصفحة */
  const compUrgent = canComp && alertCount(comp) > 0;
  const compSection = canComp && (() => {
        const withState = comp.map((it) => ({ it, st: complianceState(it) }))
          .filter(({ it, st }) => it.status !== "closed" && st.phase !== "closed")
          .sort((a, b) => Number(b.st.alert) - Number(a.st.alert) || (a.st.daysToEnd ?? 1e9) - (b.st.daysToEnd ?? 1e9));
        const alerts = alertCount(comp);
        const TONE: Record<string, string> = { bad: "text-late", warn: "text-[#9A4B00]", ok: "text-[#137a50]", muted: "text-muted" };
        return (
          <div className="bg-white border border-line rounded-2xl p-4 mb-4">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
              <div className="font-semibold text-deep text-sm">التزامات المكتب
                {alerts > 0 && <span className="ms-2 text-[11px] px-2 py-0.5 rounded-full bg-[#FBE9E7] text-late">{alerts} تحتاج انتباهًا</span>}</div>
              <button type="button" className="btn btn-ghost text-xs" onClick={() => (demo ? demoJoin() : setCompOpen(true))}>إدارة الالتزامات</button>
            </div>
            {withState.length === 0 ? (
              <p className="text-xs text-muted">لا التزامات مسجّلة — عقود الوساطة وتراخيص الإعلانات ورخصة فال تُتابَع هنا بمواعيد انتهائها.</p>
            ) : (
              <div className="space-y-1.5">
                {withState.slice(0, 5).map(({ it, st }) => (
                  <div key={it.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-x-2 text-sm border-t border-line pt-1.5">
                    <span className="min-w-0 break-words">{KIND_META[it.kind]?.icon} {it.title}
                      <span className="text-[11px] text-muted"> · {KIND_META[it.kind]?.one}</span></span>
                    <span className={`text-xs whitespace-nowrap ${TONE[st.tone] || "text-muted"}`}>{st.label}</span>
                  </div>
                ))}
                {withState.length > 5 && <button type="button" className="text-[11px] text-goldInk underline underline-offset-4" onClick={() => setCompOpen(true)}>و{withState.length - 5} أخرى</button>}
              </div>
            )}
          </div>
        );
      })();

  return (
    <div>
      {/* ═══ البحث الشامل ═══ */}
      <div className="bg-white border border-line rounded-2xl p-4 mb-4">
        <input className="fld text-base" value={q} onChange={(e) => setQ(e.target.value)} ref={searchRef} autoComplete="off" type="search" name="portfolio-search-nofill"
          aria-label="ابحث في كل العقارات"
          title="ابحث في كل العقارات: اسم العقار · المستأجر · الجوال · رقم الهوية · رقم العقد · رقم الوحدة · رقم السند · مرجع الحوالة"
          placeholder="ابحث: مستأجر، عقار، جوال، رقم سند…" />
        {canSearch && (
          <div className="mt-3">
            {propHits.length > 0 && (
              <div className="mb-3" data-testid="prop-hits">
                <div className="text-xs text-muted mb-1.5">العقارات</div>
                <div className="space-y-1.5">
                  {propHits.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 border border-line rounded-lg px-3 py-2 text-sm min-w-0">
                      <div className="min-w-0">
                        <div className="font-semibold text-deep truncate">{p.name}</div>
                        <div className="text-[11px] text-muted truncate">{[(p as any).owner_name, p.city].filter(Boolean).join(" · ")}</div>
                      </div>
                      <OpenBtn pid={p.id} className="btn btn-ghost text-xs shrink-0" />
                    </div>
                  ))}
                </div>
              </div>
            )}
            {hits.length === 0 ? (!docHits?.length && !propHits.length && <p className="text-sm text-muted">لا نتائج لـ«{q}». جرّب جزءًا من الاسم، أو آخر 4 أرقام من الجوال، أو رقم السند (مثل 34).</p>) : (
              <div className="space-y-1.5">
                {cut("hits", hits).map(({ p, t, st }) => (
                  <Item key={t.id} p={p} t={t} st={st}
                    note={`${st.statusLabel}${t.phone ? ` · ${t.phone}` : ""}${t.national_id ? ` · هوية ${t.national_id}` : ""}${t.contract_no ? ` · عقد ${t.contract_no}` : ""}`}
                    tone={st.status === "late" ? "late" : undefined} />
                ))}
                <More k="hits" n={hits.length} />
              </div>
            )}
          </div>
        )}
        {!!docHits?.length && (
          <div className="mt-3" data-testid="doc-hits">
            <div className="text-xs text-muted mb-1.5">السندات ({docHits.length}{docHits.length >= 15 ? "+" : ""})</div>
            <div className="space-y-1.5">
              {docHits.map((h) => {
                const p = properties.find((x) => x.id === h.pid);
                return (
                  <div key={h.key} className="flex items-center justify-between gap-3 border border-line rounded-lg px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-deep truncate">
                        {h.kind === "rc" ? "🧾 سند قبض" : "📤 سند صرف"} {h.no ? <span dir="ltr" className="font-mono">{h.no}</span> : <span className="text-muted font-normal">(بلا رقم)</span>}
                        <span className="text-muted font-normal text-xs"> · {sar(h.amount)} ريال · {arDate(h.date)}</span>
                        {h.reversed && <span className="text-[11px] text-late font-normal"> · عكس</span>}
                      </div>
                      <div className="text-[11px] text-muted truncate">{[h.who, h.unit, p?.name].filter(Boolean).join(" · ")}</div>
                      {h.snip && <div className="text-[11px] text-muted truncate">«{h.snip}»</div>}
                    </div>
                    {p && <OpenBtn pid={p.id} q={h.unit || undefined} className="btn btn-ghost text-xs shrink-0" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {/* ═══ الخلاصة: ثلاثة أسئلة لصاحب المكتب — كم لي عند الناس؟ كم دخل؟ كم فاضي؟ ═══ */}
      <section aria-label="الخلاصة" className="bg-white border border-line rounded-2xl mb-4 grid grid-cols-2 sm:grid-cols-3 overflow-hidden">
        <div className="p-4 max-sm:col-span-2 max-sm:border-b sm:border-e border-line">
          <div className="text-sm text-muted">متأخر على المستأجرين</div>
          <div className={`text-3xl font-bold tabular-nums mt-1 ${totals.overdue > 0 ? "text-late" : "text-[#137a50]"}`}>{sar(totals.overdue)} <span className="text-sm font-normal text-muted">ريال</span></div>
          <div className="text-xs text-muted mt-1 leading-relaxed">{late.length ? `على ${countAr(late.length, "مستأجر واحد", "مستأجرين اثنين", "مستأجرين", "مستأجرًا")}` : "لا أحد متأخر ✓"}
            {totals.carried > 0 && <> · وغيره متأخرات سابقة {sar(Math.round(totals.carried * 100) / 100)}</>}</div>
        </div>
        <div className="p-4 border-e border-line min-w-0">
          <div className="text-sm text-muted">تحصّل في {monthName}</div>
          <div className="text-2xl sm:text-3xl font-bold tabular-nums mt-1 text-[#137a50]">{collectedTotal === null ? "…" : sar(Math.round(collectedTotal))} <span className="text-sm font-normal text-muted max-sm:hidden">ريال</span></div>
          <div className="text-xs text-muted mt-1 leading-relaxed">{dayPays === null ? "…" : <>اليوم <b className="text-ink tabular-nums">{sar(Math.round(sumOf(dayPays.today)))}</b> · أمس <b className="text-ink tabular-nums">{sar(Math.round(sumOf(dayPays.yesterday)))}</b></>}</div>
        </div>
        <div className="p-4">
          <div className="text-sm text-muted">الوحدات المؤجرة</div>
          <div className="text-2xl sm:text-3xl font-bold tabular-nums mt-1 text-deep">{totals.units - totals.vacant} <span className="text-sm font-normal text-muted">من {totals.units}</span></div>
          <div className="text-xs text-muted mt-1 leading-relaxed">{totals.vacant ? `الشاغر: ${countAr(totals.vacant, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")}` : "لا شاغر ✓"} · {countAr(properties.length, "عقار واحد", "عقاران", "عقارات", "عقارًا")}</div>
        </div>
      </section>

      {/* ═══ يحتاج منك: قسم واحد مفتوح في كل مرة، وكل قسم يقول وش تسوي ═══
          كانت خمس قوائم مفتوحة فوق بعض تحت 13 بطاقة أرقام */}
      <section aria-labelledby="todo-h" className="bg-white border border-line rounded-2xl mb-4 overflow-hidden">
        <h2 id="todo-h" className="font-display font-bold text-deep text-lg px-4 pt-4">يحتاج منك</h2>
        {!tabs.length ? <p className="text-sm text-[#137a50] font-semibold px-4 pb-4 pt-1">لا شيء عاجل في كل العقارات ✓</p> : (<>
          <div className="px-4 pt-3 flex flex-wrap gap-2" role="group" aria-label="ما يحتاج منك">
            {tabs.map((x) => (
              <button key={x.k} type="button" aria-pressed={cur === x.k} onClick={() => setTab(x.k)}
                className={`inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-full text-sm font-semibold border transition ${cur === x.k ? "bg-deep text-white border-deep" : "bg-paper text-deep border-line hover:border-deep/40"}`}>
                {x.label}<b className={`tabular-nums ${cur === x.k ? "text-goldSoft" : x.hot ? "text-late" : "text-muted"}`}>{x.n}</b></button>))}
          </div>
          <p className="text-sm text-muted px-4 pt-3 pb-3 leading-relaxed">{tabs.find((x) => x.k === cur)?.hint}</p>
          <div className="border-t border-line divide-y divide-line">
            {cur === "late" && cut("late", late).map(({ p, t, st }) => (
              <TodoRow key={t.id} pid={p.id} q={t.unit || t.name} title={t.name} where={whereOf(p, t)} amount={sar(dueWithVat(st, t, p))} note={st.statusLabel.split(" — ")[0]} tone="late"
                action={t.phone && <a className="btn btn-wa text-xs min-h-[40px]" href={remind(p, t, st)} target="_blank" rel="noreferrer" aria-label={`تذكير ${t.name} بالواتساب`}>💬 ذكّر</a>} />))}
            {cur === "ended" && cut("ended", ended).map(({ p, t, st }) => (
              <TodoRow key={t.id} pid={p.id} q={t.unit || t.name} title={t.name} where={whereOf(p, t)} note={`انتهى ${st.endDate ? arDate(st.endDate) : "—"} (منذ ${daysAr(-(st.daysToEnd ?? 0))})`} tone="late"
                action={<OpenBtn pid={p.id} open="ended" label="جاوب" className="btn btn-gold text-xs min-h-[40px]" />} />))}
            {cur === "ending" && cut("ending", ending).map(({ p, t, st }) => (
              <TodoRow key={t.id} pid={p.id} q={t.unit || t.name} title={t.name} where={whereOf(p, t)} note={`ينتهي ${st.endDate ? arDate(st.endDate) : "—"} (بعد ${daysAr(st.daysToEnd)})`} tone="due"
                action={t.phone && <a className="btn btn-wa text-xs min-h-[40px]" href={endNotice(p, t, st)} target="_blank" rel="noreferrer" aria-label={`إشعار ${t.name} بقرب نهاية العقد`}>💬 أشعره</a>} />))}
            {cur === "due" && cut("due", due).map(({ p, t, st }) => (
              <TodoRow key={t.id} pid={p.id} q={t.unit || t.name} title={t.name} where={whereOf(p, t)} note={`${st.statusLabel}${st.nextDueDate ? ` · ${arDate(st.nextDueDate)} (${hijriShort(st.nextDueDate)})` : ""}`} tone="due"
                action={t.phone && <a className="btn btn-wa text-xs min-h-[40px]" href={remind(p, t, st)} target="_blank" rel="noreferrer" aria-label={`تذكير ${t.name} بالواتساب`}>💬 ذكّر</a>} />))}
            {cur === "tasks" && cut("tasks", tasksDue).map((n) => (
              <TodoRow key={n.id} pid={n.p.id} title={n.text.slice(0, 120)} where={`${n.p.name}${n.unit ? ` · ${n.unit}` : ""}`} note={n.due < today() ? `متأخرة منذ ${arDate(n.due)}` : "اليوم"} tone={n.due < today() ? "late" : "due"} />))}
            {cur === "vacant" && cut("vacant", vacant).map(({ p, t }) => (
              <TodoRow key={t.id} pid={p.id} q={t.unit || undefined} title={withUnitWord(unitWordFor(t.unit_type, p.property_type), t.unit) || "وحدة"} where={p.name} note={t.move_out_date ? `شاغرة منذ ${arDate(t.move_out_date)}` : "شاغرة"} />))}
            {cur === "stale" && cut("stale", stale).map(({ p, t, st }) => (
              <TodoRow key={t.id} pid={p.id} q={t.unit || t.name} title={t.name} where={whereOf(p, t)} amount={sar(dueWithVat(st as any, t, p))} note={`${st.statusLabel.split(" — ")[0]} · لا دفعة منذ 3 أشهر`} tone="late"
                action={<OpenBtn pid={p.id} open="review" label="راجعها" className="btn wq-tint text-xs min-h-[40px]" />} />))}
            {cur === "ejar" && noEjar.map(({ p, c }) => (
              <TodoRow key={p.id} pid={p.id} title={p.name} where={`${countAr(c, "عقد واحد", "عقدان", "عقود", "عقدًا")} بلا رقم`} note="اكتبها دفعة واحدة"
                action={<span className="flex gap-1.5"><OpenBtn pid={p.id} open="ejar" label="أكملها" className="btn btn-gold text-xs min-h-[40px]" />
                  <button type="button" className="btn wq-tint text-xs min-h-[40px]" onClick={() => snoozeEjar(p.id)} title="يختفي 30 يومًا لهذا العقار">لاحقًا</button></span>} />))}
          </div>
          <More k={String(cur)} n={tabs.find((x) => x.k === cur)?.n || 0} />
        </>)}
      </section>

      {compUrgent && compSection}

      {/* ═══ العقارات — صفّ في ثلاثة أسطر على الجوال، وجدول على الشاشات الأكبر (كان الجدول مقصوصًا على الجوال) ═══ */}
      <section className="bg-white border border-line rounded-2xl overflow-hidden mb-4">
        <div className="px-4 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-bold text-deep text-lg">العقارات <span className="text-sm font-normal text-muted tabular-nums">{properties.length}</span></h2>
          <select className="fld !w-auto text-sm" aria-label="ترتيب العقارات" value={propSort} onChange={(e) => setPropSort(e.target.value as any)}>
            <option value="overdue">الأعلى متأخرات</option>
            <option value="vacant">الأكثر شاغرًا</option>
            <option value="name">بالاسم</option>
          </select>
        </div>
        <div className="md:hidden border-t border-line divide-y divide-line">
          {perProperty.slice(0, propsShown).map((r) => (
            <OpenBtn key={r.p.id} pid={r.p.id} className="w-full flex items-center gap-3 px-4 py-3 text-start min-h-[64px] active:bg-paper2" label={<>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-[15px] text-deep truncate">{r.p.name}</span>
                <span className="block text-xs text-muted truncate">{r.occupied} من {r.units} مؤجرة{r.p.owner_name ? ` · ${r.p.owner_name}` : ""}</span>
                <span className="block text-xs text-muted">تحصّل {r.collected === null ? "…" : sar(Math.round(r.collected))}{r.expiring ? <span className="text-[#9A4B00]"> · {countAr(r.expiring, "عقد للتجديد", "عقدان للتجديد", "عقود للتجديد", "عقدًا للتجديد")}</span> : null}</span>
              </span>
              <span className="shrink-0 text-end">
                <span className={`block font-bold tabular-nums ${r.overdue ? "text-late" : "text-[#137a50]"}`}>{r.overdue ? sar(r.overdue) : "✓"}</span>
                <span className="block text-[11px] text-muted">{r.overdue ? "متأخر" : "لا متأخر"}</span>
              </span>
              <span aria-hidden className="text-muted">‹</span></>} />
          ))}
        </div>
        <div className="max-md:hidden overflow-x-auto border-t border-line">
          <table className="w-full text-sm">
            <thead className="bg-paper text-xs text-muted">
              <tr><th className="text-right px-4 py-2.5">العقار</th><th className="px-3 py-2.5">المؤجر</th><th className="px-3 py-2.5">المتأخر (ريال)</th><th className="px-3 py-2.5">تستحق قريبًا</th><th className="px-3 py-2.5">للتجديد</th><th className="px-3 py-2.5">تحصّل في {monthName}</th><th className="px-3 py-2.5">المتوقع في الشهر</th><th><span className="sr-only">فتح</span></th></tr>
            </thead>
            <tbody>
              {perProperty.slice(0, propsShown).map((r) => (
                <tr key={r.p.id} className="border-t border-line hover:bg-paper">
                  <td className="px-4 py-2.5 font-semibold">{r.p.name}<div className="text-[11px] text-muted font-normal">{[r.p.city, r.p.owner_name].filter(Boolean).join(" · ")}</div></td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{r.occupied} من {r.units}</td>
                  <td className={`px-3 py-2.5 text-center tabular-nums ${r.overdue ? "text-late font-bold" : "text-muted"}`}>{r.overdue ? <>{sar(r.overdue)}<div className="text-[11px] font-normal">{countAr(r.late, "مستأجر واحد", "مستأجران", "مستأجرين", "مستأجرًا")}</div></> : "—"}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{r.due || "—"}</td>
                  <td className={`px-3 py-2.5 text-center tabular-nums ${r.expiring ? "text-[#9A4B00] font-semibold" : "text-muted"}`}>{r.expiring || "—"}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums text-[#137a50] font-semibold">{r.collected === null ? "…" : sar(Math.round(r.collected))}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums text-muted">{sar(Math.round(r.monthly))}</td>
                  <td className="px-3 py-2.5"><OpenBtn pid={r.p.id} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-paper text-xs">
              <tr><td className="px-4 py-2.5 font-semibold">الإجمالي</td><td className="px-3 py-2.5 text-center tabular-nums">{totals.units - totals.vacant} من {totals.units}</td><td className="px-3 py-2.5 text-center tabular-nums text-late font-bold">{totals.overdue ? sar(totals.overdue) : "—"}</td><td className="px-3 py-2.5 text-center tabular-nums">{totals.due + totals.soon || "—"}</td><td className="px-3 py-2.5 text-center tabular-nums">{totals.expiring || "—"}</td><td className="px-3 py-2.5 text-center tabular-nums text-[#137a50] font-bold">{collectedTotal === null ? "…" : sar(Math.round(collectedTotal))}</td><td className="px-3 py-2.5 text-center tabular-nums">{sar(Math.round(totals.monthly))}</td><td></td></tr>
            </tfoot>
          </table>
        </div>
        {perProperty.length > propsShown && (
          <button type="button" className="w-full min-h-[48px] text-sm font-semibold text-goldInk border-t border-line" onClick={() => setPropsShown((n) => n + 25)}>عرض المزيد (بقي {perProperty.length - propsShown})</button>
        )}
      </section>

      {/* ═══ المال بالتفصيل — مطوي: يُفتح لمن يريد يومًا بعينه أو المصروفات ═══ */}
      <section className="bg-white border border-line rounded-2xl mb-4 overflow-hidden">
        <button type="button" aria-expanded={moneyOpen} onClick={() => setMoneyOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-3 min-h-[56px] text-start">
          <span><b className="font-display text-deep text-lg">المال بالتفصيل</b><span className="block text-xs text-muted">تحصيل يوم معيّن · المصروفات · الإيجار المتوقع</span></span>
          <span aria-hidden className={`text-muted transition-transform ${moneyOpen ? "rotate-180" : ""}`}>▾</span>
        </button>
        {moneyOpen && <div className="px-4 pb-4 border-t border-line pt-4">
      {/* ═══ تحصيل اليوم وأمس — بالأسماء عند الضغط ═══ */}
      {(() => {
        const sum = (a: any[]) => a.reduce((s, x) => s + (Number(x.amount) || 0), 0);
        /* العدد = دفعات قائمة: المعكوسة في اليوم نفسه لا تُعدّ (المجموع صحيح أصلًا بالسالب) */
        const cnt = (a: any[]) => { const rev = new Set(a.filter((x) => x.reverses).map((x) => String(x.reverses)));
          return a.filter((x) => (Number(x.amount) || 0) > 0 && !rev.has(String(x.id))).length; };
        const who: Record<string, { t: Tenant; p: Property }> = {};
        rows.forEach(({ p, t }) => { who[t.id] = { t, p }; });
        const METHOD: Record<string, string> = { cash: "نقدًا", transfer: "تحويل بنكي", ejar: "منصة إيجار", card: "بطاقة", pos: "شبكة", cheque: "شيك" };
        const listOf = (k: "today" | "yesterday" | "custom") => k === "custom" ? pickPays : dayPays ? dayPays[k] : null;
        const Btn = ({ k, label }: { k: "today" | "yesterday"; label: string }) => {
          const list = dayPays?.[k] || [];
          const on = dayOpen === k;
          return (
            <button type="button" onClick={() => setDayOpen(on ? null : k)} aria-expanded={on}
              className={`flex-1 min-w-[150px] text-start bg-white border rounded-xl px-4 py-3 transition ${on ? "border-[#137a50]" : "border-line hover:border-[#137a50]/50"}`}>
              <div className="text-[12px] text-muted">{label}</div>
              <div className="text-xl font-bold tabular-nums mt-0.5 text-[#137a50]">
                {dayPays === null ? "…" : sar(Math.round(sum(list)))} <span className="text-xs font-normal text-muted">ريال</span></div>
              <div className="text-[11px] text-muted mt-0.5">{dayPays === null ? "" : cnt(list) ? `${cnt(list)} ${cnt(list) === 1 ? "دفعة" : "دفعات"} · ${on ? "إخفاء" : "اضغط للتفاصيل"}` : "لا دفعات مسجّلة"}</div>
            </button>
          );
        };
        const open = (dayOpen && listOf(dayOpen)) || [];
        const openRev = new Set(open.filter((x: any) => x.reverses).map((x: any) => String(x.reverses)));
        const loading = dayOpen ? listOf(dayOpen) === null : false;
        const pickOn = dayOpen === "custom";
        const dayWord = dayOpen === "today" ? "اليوم" : dayOpen === "yesterday" ? "أمس" : pickDate ? `يوم ${arDate(pickDate)}` : "";
        return (
          <div className="mb-3">
            <div className="flex flex-wrap gap-3">
              <Btn k="today" label="تحصيل اليوم" />
              <Btn k="yesterday" label="تحصيل أمس" />
              <div className={`flex-1 min-w-[150px] bg-white border rounded-xl px-4 py-3 ${pickOn ? "border-[#137a50]" : "border-line"}`}>
                <label htmlFor="pickDay" className="text-[12px] text-muted block">تحصيل يوم معيّن</label>
                <input id="pickDay" type="date" className="fld !py-1 mt-1 text-sm" max={today()} value={pickDate}
                  onChange={(e) => { setPickDate(e.target.value); setDayOpen(e.target.value ? "custom" : null); }} />
                {pickDate && <div className="text-[11px] text-muted mt-1">{pickPays === null ? (pickErr ? <span className="text-late">{pickErr}</span> : "…")
                  : <button type="button" className="underline underline-offset-2" onClick={() => setDayOpen(pickOn ? null : "custom")}>
                      <b className="text-[#137a50] tabular-nums">{sar(Math.round(sum(pickPays)))} ريال</b> · {cnt(pickPays) ? `${cnt(pickPays)} ${cnt(pickPays) === 1 ? "دفعة" : "دفعات"}` : "لا دفعات"} · {arDate(pickDate)} ({hijriShort(pickDate)})</button>}</div>}
              </div>
            </div>
            {dayOpen && !loading && (
              <div className="bg-white border border-line rounded-xl mt-2 overflow-hidden">
                {open.length === 0 ? <p className="text-sm text-muted p-3">لا دفعات مسجّلة {dayWord}.</p> : (
                  <div className="divide-y divide-line">
                    {open.map((x: any) => {
                      const w = who[x.tenant_id];
                      const amt = Number(x.amount) || 0;
                      return (
                        <div key={x.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                          <div className="min-w-0">
                            <div className="font-medium truncate">{w ? w.t.name : (x.payer_name ? `${x.payer_name} (سابق)` : "مستأجر سابق")}</div>
                            <div className="text-[11px] text-muted truncate">{w ? `${w.p.name} · ${withUnitWord(unitWordFor(w.t.unit_type, w.p.property_type), w.t.unit)}` : (x.unit_label ? `وحدة ${x.unit_label}` : "")}{x.method && METHOD[x.method] ? ` · ${METHOD[x.method]}` : ""}{x.applies_to === "carried" ? " · سداد متأخرات سابقة" : x.applies_to === "past_debt" ? " · سداد دين سابق" : ""}{openRev.has(String(x.id)) ? " · معكوسة" : ""}</div>
                          </div>
                          <div className={`tabular-nums font-semibold whitespace-nowrap ${amt < 0 ? "text-late" : "text-[#137a50]"}`}>
                            {amt < 0 ? `تراجع ${sar(Math.round(-amt))}` : sar(Math.round(amt))}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="text-[11px] text-muted px-3 py-2 border-t border-line">بتاريخ الدفع المسجَّل. من سجّل كل دفعة ومتى: «سجل العمليات».</p>
              </div>
            )}
          </div>
        );
      })()}
          <dl className="divide-y divide-line text-sm">
            {[
              { l: `مصروفات ${monthName}`, v: expMonth === null ? "…" : sar(Math.round(expMonth.owner)), s: expMonth && expMonth.office > 0 ? `على الملّاك، و${sar(Math.round(expMonth.office))} على المكتب` : "على الملّاك",
                a: <button type="button" className="btn btn-ghost text-xs min-h-[40px]" onClick={() => (demo ? demoJoin() : setExpOpen(true))}>كل المصروفات</button> },
              { l: "الإيجار المتوقع في الشهر", v: sar(Math.round(totals.monthly)), s: "متوسط كل العقود، والسنوي والربعي مقسّم على أشهره", a: null },
              { l: "الإيجار في سنة", v: sar(Math.round(rent.annual)), s: `${countAr(rent.occupied, "وحدة واحدة", "وحدتان", "وحدات", "وحدة")} بعقد سارٍ${rent.expired ? `. خارج المجموع ${countAr(rent.expired, "عقد منتهٍ", "عقدان منتهيان", "عقود منتهية", "عقدًا منتهيًا")} بقيمة ${sar(Math.round(rent.expiredAnnual))}` : ""}`, a: null },
            ].map((x) => (
              <div key={x.l} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                <dt className="flex-1 min-w-[10rem]"><span className="text-ink font-semibold">{x.l}</span><span className="block text-xs text-muted leading-relaxed">{x.s}</span></dt>
                <dd className="text-lg font-bold tabular-nums text-deep">{x.v} <span className="text-xs font-normal text-muted">ريال</span></dd>
                {x.a && <dd>{x.a}</dd>}
              </div>))}
          </dl>
        </div>}
      </section>

      {/* «التحصيل شهرًا بشهر» أُزيل: عند مكتب انتقل حديثًا تبدو أشهره السابقة فارغة
          فيُقرأ الرسم ارتفاعًا لا حقيقة له، ومن يدفع سنويًّا يظهر شهره عمودًا ضخمًا
          وبقية أشهره أصفارًا. وكان أثقل استعلام هنا (دفعات المكتب كله لسنة).
          أي فترة بتفصيلها: كشف التحصيل وتقرير المالك. */}

      {!compUrgent && compSection}

      {compOpen && (
        <ComplianceModal initial={comp} orgName={orgName} issuer={issuer || {}}
          properties={properties.map((x: any) => ({ id: x.id, name: x.name }))}
          onChanged={setComp} onClose={() => { setCompOpen(false); router.refresh(); }} />
      )}

      {expOpen && <ExpensesOverview properties={properties as any} onClose={() => setExpOpen(false)} />}

    </div>
  );
}
