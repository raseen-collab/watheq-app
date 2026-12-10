"use client";
import { wqConfirm } from "@/lib/confirm";

import { riyadhDate } from "@/lib/utils";
import { Fragment, useMemo, useState } from "react";
import { openDoc, subscriptionInvoiceHTML } from "@/lib/documents";
import { recordSubPayment, setSubInvoiceBillTo, grantTrialDays, setAccountType } from "@/app/admin/subs/actions";

export type SubRow = {
  id: string;
  full_name: string | null;
  org_name: string | null;
  account_type: string | null;
  billing_phone: string | null;
  plan: string | null;
  /** باقة الجمعيات في الحساب المزدوج (v67) */
  hoa_plan?: string | null;
  trial_ends_at: string | null;
  subscribed_until: string | null;
  created_at: string | null;
};

export type PayRow = {
  id: string;
  user_id: string;
  invoice_no: string | null;
  months: number;
  amount: number;
  plan: string | null;
  method: string | null;
  note: string | null;
  paid_at: string;
  extended_to: string | null;
  /** «إلى» على الفاتورة (v72) — فارغ = اسم الحساب ومنشأته */
  bill_to_name?: string | null;
  bill_to_org?: string | null;
};

/** أسماء الباقات كما تُعرض للعميل — تختلف بحسب نوع الحساب */
const PLAN_AR: Record<string, { landlord: string; hoa: string }> = {
  basic: { landlord: "باقة المالك", hoa: "الأساسية" },
  pro: { landlord: "الاحترافية", hoa: "الاحترافية" },
  full: { landlord: "باقة المكتب", hoa: "الشاملة" },
  /* marketer (2 نوفمبر 2026): باقة المسوّق العقاري السنوية */
  marketer: { landlord: "باقة المسوّق", hoa: "باقة المسوّق" },
};
const TYPE_AR: Record<string, string> = { landlord: "أملاك", hoa_manager: "جمعيات", both: "مزدوج", marketer: "مسوّق" };
const planLabel = (plan?: string | null, acct?: string | null) => {
  if (!plan) return "بلا باقة";
  const p = PLAN_AR[plan];
  if (!p) return plan;
  return acct === "hoa_manager" ? p.hoa : p.landlord;
};

const METHODS: { v: string; l: string }[] = [
  { v: "transfer", l: "تحويل بنكي" },
  { v: "cash", l: "نقدًا" },
  { v: "pos", l: "شبكة" },
  { v: "other", l: "أخرى" },
];

/** مدد التجديد كما تُقرأ لا كأرقام مجرّدة */
const DURATIONS: { m: number; l: string; verb: string }[] = [
  { m: 1, l: "شهر", verb: "شهرًا" },
  { m: 3, l: "3 أشهر", verb: "3 أشهر" },
  { m: 6, l: "6 أشهر", verb: "6 أشهر" },
  { m: 12, l: "سنة", verb: "سنة" },
  { m: 24, l: "سنتان", verb: "سنتين" },
];
const durVerb = (m: number) => DURATIONS.find((d) => d.m === m)?.verb || `${m} شهرًا`;
const durLabel = (m: number) => DURATIONS.find((d) => d.m === m)?.l || `${m} شهرًا`;

const MONTHS_AR = ["يناير","فبراير","مارس","أبريل","مايو","يونيو",
                   "يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];

/** 31 أغسطس 2026 — ميلادي بأسماء عربية، بلا اعتماد على لغة الجهاز */
function arDate(v?: string | null): string {
  if (!v) return "—";
  const t = Date.parse(v);
  if (isNaN(t)) return "—";
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
}

/** صياغة العدد كما تُنطق: يوم · يومان · أيام · يومًا */
function daysWord(n: number): string {
  const a = Math.abs(n);
  if (a === 1) return "يوم واحد";
  if (a === 2) return "يومان";
  if (a >= 3 && a <= 10) return `${a} أيام`;
  return `${a} يومًا`;
}

const day = (v?: string | null) => (v ? String(v).slice(0, 10) : "—");
const sar = (n: number) => (Number(n) || 0).toLocaleString("en-US");
const daysTo = (v?: string | null) => {
  if (!v) return null;
  const t = Date.parse(v);
  if (isNaN(t)) return null;
  return Math.round((t - Date.now()) / 86400000);
};

type State = "paid" | "soon" | "ended" | "trial" | "trial_ended";

function stateOf(r: SubRow): { s: State; label: string; tone: string } {
  const sub = daysTo(r.subscribed_until);
  /* تاريخ اشتراك سارٍ بلا باقة مدفوعة: صاحبه يرى «تجربة» — لا نعرضه مشتركًا هنا
     (الحساب المزدوج: يكفي أن تكون إحدى باقتيه مدفوعة) */
  const paidPl = (v?: string | null) => ["basic", "pro", "full", "marketer"].includes(String(v || "").toLowerCase());
  if (sub !== null && sub >= 0 && !paidPl(r.plan) && !(r.account_type === "both" && paidPl(r.hoa_plan))) {
    return { s: "soon", label: `⚠ بلا باقة — يظهر له «تجربة» (بقي ${daysWord(sub)})`, tone: "text-late font-semibold" };
  }
  if (sub !== null && sub >= 0) {
    return sub <= 14
      ? { s: "soon", label: `بقي ${daysWord(sub)}`, tone: "text-gold font-semibold" }
      : { s: "paid", label: `بقي ${daysWord(sub)}`, tone: "text-paid font-semibold" };
  }
  if (sub !== null && sub < 0) {
    return { s: "ended", label: `انتهى قبل ${daysWord(sub)}`, tone: "text-late font-semibold" };
  }
  const tr = daysTo(r.trial_ends_at);
  if (tr !== null && tr >= 0) return { s: "trial", label: `تجربة · بقي ${daysWord(tr)}`, tone: "text-muted" };
  return { s: "trial_ended", label: "انتهت التجربة بلا اشتراك", tone: "text-late" };
}

export default function SubsAdmin({ rows, pays, paysFailed, signature }: { rows: SubRow[]; pays: PayRow[]; paysFailed?: boolean; signature?: string | null }) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState("");
  const [plan, setPlan] = useState("");
  const [hoaPlan, setHoaPlan] = useState("");
  const [method, setMethod] = useState("transfer");
  const [note, setNote] = useState("");

  /* المسوّق العقاري (2 نوفمبر 2026): تجربة 3 أشهر لأول 5 مسوّقين — يدويًّا من هنا،
     وتحويل نوع الحساب. الأثر يُعرض محليًّا فورًا ثم تُحدَّث الصفحة من الخادم. */
  const [trialOverride, setTrialOverride] = useState<Record<string, string>>({});
  const [typeOverride, setTypeOverride] = useState<Record<string, string>>({});
  const [typeFor, setTypeFor] = useState<string | null>(null);
  async function grant(r: SubRow, days: number) {
    if (!(await wqConfirm(`منح «${r.org_name || r.full_name || "الحساب"}» تجربة ${days === 90 ? "3 أشهر" : `${days} يومًا`} إضافية من اليوم أو من نهاية تجربته الحالية؟`))) return;
    setBusy(true); setMsg(null);
    const res = await grantTrialDays(r.id, days);
    setBusy(false);
    if (!res.ok) return setMsg({ kind: "err", text: res.error });
    setTrialOverride((o) => ({ ...o, [r.id]: res.trialEndsAt }));
    setMsg({ kind: "ok", text: `✓ تجربة «${r.org_name || r.full_name || "الحساب"}» حتى ${res.trialEndsAt}` });
  }
  async function changeType(r: SubRow, t: "landlord" | "hoa_manager" | "both" | "marketer") {
    if (t === r.account_type) return setTypeFor(null);
    const warn = t === "marketer"
      ? "سيُحوَّل إلى «مسوّق عقاري»: يرى المعروضات والطلبات فقط، وتُمسح باقة الأملاك إن وُجدت (بياناته لا تُمسّ). متأكد؟"
      : `تحويل نوع الحساب إلى «${TYPE_AR[t]}»؟ باقته الحالية قد تُمسح إن لم تناسب النوع الجديد.`;
    if (!(await wqConfirm(warn))) return;
    setBusy(true); setMsg(null);
    const res = await setAccountType(r.id, t);
    setBusy(false);
    if (!res.ok) return setMsg({ kind: "err", text: res.error });
    setTypeOverride((o) => ({ ...o, [r.id]: t }));
    setTypeFor(null);
    setMsg({ kind: "ok", text: `✓ صار «${r.org_name || r.full_name || "الحساب"}» حساب ${TYPE_AR[t]}` });
  }

  /* تعديل «إلى» لفاتورة دفعة بعينها (v72). التعديلات المحفوظة تُحفظ محليًّا أيضًا
     فتظهر فورًا دون انتظار إعادة تحميل الصفحة. */
  const [billTo, setBillTo] = useState<Record<string, { name: string | null; org: string | null }>>({});
  const [editPay, setEditPay] = useState<string | null>(null);
  const [bName, setBName] = useState("");
  const [bOrg, setBOrg] = useState("");
  const [bBusy, setBBusy] = useState(false);
  const [bErr, setBErr] = useState<string | null>(null);
  const billOf = (p: PayRow) => billTo[p.id] ?? { name: p.bill_to_name ?? null, org: p.bill_to_org ?? null };

  function openBillEdit(p: PayRow, r?: SubRow) {
    const b = billOf(p);
    setEditPay(editPay === p.id ? null : p.id); setBErr(null);
    setBName(b.name ?? r?.full_name ?? ""); setBOrg(b.org ?? r?.org_name ?? "");
  }
  async function saveBill(p: PayRow, r: SubRow | undefined, thenPrint: boolean) {
    setBBusy(true); setBErr(null);
    /* مطابق لاسم الحساب = لا تخصيص (يُحفظ فارغًا) فيتبع الحساب إن تغيّر اسمه لاحقًا */
    const n = bName.trim() === (r?.full_name || "").trim() ? "" : bName;
    const o = bOrg.trim() === (r?.org_name || "").trim() ? "" : bOrg;
    const res = await setSubInvoiceBillTo(p.id, n, o);
    setBBusy(false);
    if (!res.ok) { setBErr(res.error); return; }
    setBillTo((m) => ({ ...m, [p.id]: { name: res.name, org: res.org } }));
    setEditPay(null);
    if (thenPrint && r) invoice(r, p, { name: res.name, org: res.org });
  }

  const paysByUser = useMemo(() => {
    const m: Record<string, PayRow[]> = {};
    pays.forEach((p) => { (m[p.user_id] = m[p.user_id] || []).push(p); });
    return m;
  }, [pays]);

  const enriched = rows
    .map((r0) => ({ ...r0, trial_ends_at: trialOverride[r0.id] ?? r0.trial_ends_at, account_type: typeOverride[r0.id] ?? r0.account_type }))
    .map((r) => ({ r, st: stateOf(r), last: (paysByUser[r.id] || [])[0] || null }));

  const nPaid = enriched.filter((e) => e.st.s === "paid" || e.st.s === "soon").length;
  const nSoon = enriched.filter((e) => e.st.s === "soon").length;
  const nEnded = enriched.filter((e) => e.st.s === "ended").length;
  const revenue = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);

  function reset() {
    setMonths(1); setAmount(""); setPlan(""); setHoaPlan(""); setMethod("transfer"); setNote("");
  }

  async function submit(r: SubRow) {
    setBusy(true); setMsg(null);
    const res = await recordSubPayment({
      userId: r.id,
      months,
      amount: Number(amount) || 0,
      plan: plan || null,
      hoaPlan: hoaPlan || null,
      method,
      note,
    });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: "err", text: res.error }); return; }
    setMsg({ kind: "ok", text: `سُجّلت الدفعة · الاشتراك حتى ${arDate(res.extendedTo)} · فاتورة ${res.invoiceNo}` });
    setOpenFor(null);
    reset();
  }

  /** إصدار فاتورة من دفعة مسجَّلة */
  function invoice(r: SubRow, p: PayRow, over?: { name: string | null; org: string | null }) {
    const b = over ?? billOf(p);
    const from = new Date(p.extended_to || p.paid_at);
    from.setMonth(from.getMonth() - (p.months || 1));
    openDoc(
      subscriptionInvoiceHTML({
        invoice_no: p.invoice_no || `WTQ-${day(p.paid_at)}`,
        /* «إلى» المخصّص لهذه الفاتورة (v72) إن وُجد، وإلا اسم الحساب ومنشأته */
        to_name: b.name || r.full_name || "—",
        to_org: b.name || b.org ? b.org : r.org_name,
        to_phone: r.billing_phone,
        /* الحساب المزدوج: باقة الأملاك + باقة الجمعيات (v67) — لا باقة الأملاك وحدها */
        plan_label: r.account_type === "both"
          /* ما سُجّل في هذه الدفعة نفسها — لا الباقة الحالية للحساب */
          ? [p.plan ? planLabel(p.plan, "landlord") : "",
             (() => { const m = /باقة الجمعيات: (basic|pro|full)/.exec(p.note || ""); return m ? `جمعيات: ${planLabel(m[1], "hoa_manager")}` : ""; })()]
              .filter(Boolean).join(" + ") || planLabel(r.plan, "landlord")
          : planLabel(p.plan || r.plan, r.account_type),
        months: p.months,
        amount: Number(p.amount) || 0,
        from_date: riyadhDate(from),
        to_date: day(p.extended_to),
        method: p.method,
        paid_at: day(p.paid_at),
        // اترك vat_number فارغًا ما دمتَ غير مسجَّل في ضريبة القيمة المضافة
        vat_number: null,
        /* توقيعك المحفوظ (v72) — يُطبع بدل خط التوقيع الفارغ */
        signature: signature || null,
      })
    );
  }

  const K = ({ v, l, tone }: { v: string; l: string; tone?: string }) => (
    <div className="bg-white border border-line rounded-xl p-4 shadow-sm">
      <div className={`font-display font-bold text-2xl leading-none ${tone || "text-deep"}`}>{v}</div>
      <div className="mt-1.5 text-sm text-muted">{l}</div>
    </div>
  );

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <K v={String(nPaid)} l="مشتركون حاليًّا" tone={nPaid ? "text-paid" : undefined} />
        <K v={String(nSoon)} l="ينتهي خلال 14 يومًا" tone={nSoon ? "text-gold" : undefined} />
        <K v={String(nEnded)} l="انتهى ولم يجدّد" tone={nEnded ? "text-late" : undefined} />
        {/* حين يسقط جدول الدفعات، المجموع الحقيقي مجهول لا صفر. وعرض «0»
            هنا يقول لصاحب المنصة إن أحدًا لم يدفع — وهو أسوأ من لا شيء. */}
        <K v={paysFailed ? "—" : sar(revenue)} l="إجمالي المحصَّل (ريال)" />
      </div>

      {msg && (
        <div className={`rounded-xl p-3 mb-4 text-sm border ${
          msg.kind === "ok"
            ? "bg-[#EAF6EE] border-[#BFE0CB] text-[#1b6b3a]"
            : "bg-[#FBE9E7] border-[#F5C6C2] text-[#a5322c]"}`}>
          {msg.text}
        </div>
      )}

      <div className="bg-white border border-line rounded-2xl shadow-sm overflow-hidden mb-6">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-paper2"><tr>
              <th className="p-2.5 text-right font-semibold">الحساب</th>
              <th className="p-2.5 text-right font-semibold">الباقة</th>
              <th className="p-2.5 text-right font-semibold">الحالة</th>
              <th className="p-2.5 text-right font-semibold">ينتهي في</th>
              <th className="p-2.5 text-right font-semibold">آخر دفعة</th>
              <th className="p-2.5 text-right font-semibold">إجراء</th>
            </tr></thead>
            <tbody>
              {enriched.map(({ r, st, last }) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="p-2.5">
                    <div className="font-semibold">{r.full_name || "—"}</div>
                    <div className="text-xs text-muted">{r.org_name || ""}</div>
                    <div className="mt-1 flex items-center gap-1 flex-wrap">
                      <button type="button" onClick={() => setTypeFor(typeFor === r.id ? null : r.id)} disabled={busy}
                        title="تغيير نوع الحساب"
                        className={`text-[.68rem] font-bold rounded-lg px-2 py-0.5 border ${r.account_type === "marketer" ? "bg-[#FBF1DF] border-[#EBD9AA] text-[#8a5a11]" : "bg-paper2 border-line text-muted"}`}>
                        {TYPE_AR[r.account_type || ""] || "بلا نوع"} ▾
                      </button>
                      {r.account_type === "marketer" && (
                        <button type="button" onClick={() => grant(r, 90)} disabled={busy}
                          title="تجربة 3 أشهر — عرض أول 5 مسوّقين"
                          className="text-[.68rem] font-bold rounded-lg px-2 py-0.5 border border-line bg-white text-deep hover:border-goldSoft">
                          🎁 منح 3 شهور
                        </button>
                      )}
                    </div>
                    {typeFor === r.id && (
                      <div className="mt-1.5 flex gap-1 flex-wrap">
                        {(["landlord", "hoa_manager", "both", "marketer"] as const).map((t) => (
                          <button key={t} type="button" disabled={busy} onClick={() => changeType(r, t)}
                            className={`text-[.68rem] rounded-full px-2.5 py-1 border ${r.account_type === t ? "bg-gold text-white border-gold font-semibold" : "bg-white border-line text-deep"}`}>
                            {TYPE_AR[t]}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="p-2.5 text-xs whitespace-nowrap">{planLabel(r.plan, r.account_type)}</td>
                  <td className={`p-2.5 text-xs whitespace-nowrap ${st.tone}`}>{st.label}</td>
                  <td className="p-2.5 text-xs whitespace-nowrap">{arDate(r.subscribed_until)}</td>
                  <td className="p-2.5 text-xs whitespace-nowrap">
                    {last
                      ? <>{arDate(last.paid_at)} · {sar(Number(last.amount))} ريال</>
                      : <span className="text-muted">—</span>}
                  </td>
                  <td className="p-2.5">
                    <div className="flex gap-1.5 flex-wrap">
                      <button
                        onClick={() => { setOpenFor(openFor === r.id ? null : r.id); setMsg(null); reset(); }}
                        className="btn btn-primary text-xs px-2.5">
                        {openFor === r.id ? "إلغاء" : "سجّل دفعة"}
                      </button>
                      {last && (
                        <button onClick={() => invoice(r, last)} className="btn btn-ghost text-xs px-2.5">
                          🧾 فاتورة
                        </button>
                      )}
                    </div>

                    {openFor === r.id && (
                      <div className="mt-3 bg-paper2 border border-line rounded-xl p-3 min-w-[280px]">
                        <div className="text-xs text-muted mb-2">المدة المجدَّدة</div>
                        <div className="flex gap-1.5 mb-3 flex-wrap">
                          {DURATIONS.map((d) => (
                            <button key={d.m} onClick={() => setMonths(d.m)}
                              className={`text-xs rounded-full px-3 py-1.5 border ${
                                months === d.m ? "bg-gold text-white border-gold font-semibold"
                                              : "bg-white text-deep border-line"}`}>
                              {d.l}
                            </button>
                          ))}
                        </div>

                        {/* باقات صفحة الأسعار: الأملاك باقتان (المالك/المكتب)، والجمعيات ثلاث.
                            الحساب المزدوج: باقة لكل جهة (v67) */}
                        <div className="text-xs text-muted mb-2">{r.account_type === "both" ? "باقة الأملاك" : "الباقة"}
                          {r.plan ? <span> · الحالية: {planLabel(r.plan, r.account_type === "hoa_manager" ? "hoa_manager" : "landlord")}</span> : <span className="text-late"> · بلا باقة — اخترها</span>}</div>
                        <div className="flex gap-1.5 mb-3 flex-wrap">
                          {(r.account_type === "hoa_manager"
                            ? [{ v: "", l: "بلا تغيير" }, { v: "basic", l: "الأساسية (59)" }, { v: "pro", l: "الاحترافية (99)" }, { v: "full", l: "الشاملة (149)" }]
                            : r.account_type === "marketer"
                            ? [{ v: "", l: "بلا تغيير" }, { v: "marketer", l: "باقة المسوّق (399 سنوي)" }]
                            : [{ v: "", l: "بلا تغيير" }, { v: "full", l: "باقة المكتب (سنوي حسب الوحدات)" }, { v: "basic", l: "باقة المالك (قديمة)" }]).map((o) => (
                            <button key={o.v} onClick={() => setPlan(o.v)}
                              className={`text-xs rounded-full px-3 py-1.5 border ${
                                plan === o.v ? "bg-gold text-white border-gold font-semibold"
                                             : "bg-white text-deep border-line"}`}>
                              {o.l}
                            </button>
                          ))}
                        </div>
                        {r.account_type === "both" && (<>
                          <div className="text-xs text-muted mb-2">باقة الجمعيات
                            {r.hoa_plan ? <span> · الحالية: {planLabel(r.hoa_plan, "hoa_manager")}</span> : <span> · بلا باقة</span>}</div>
                          <div className="flex gap-1.5 mb-3 flex-wrap">
                            {[{ v: "", l: "بلا تغيير" }, { v: "basic", l: "الأساسية (59)" }, { v: "pro", l: "الاحترافية (99)" }, { v: "full", l: "الشاملة (149)" }].map((o) => (
                              <button key={o.v} onClick={() => setHoaPlan(o.v)}
                                className={`text-xs rounded-full px-3 py-1.5 border ${
                                  hoaPlan === o.v ? "bg-gold text-white border-gold font-semibold"
                                                  : "bg-white text-deep border-line"}`}>
                                {o.l}
                              </button>
                            ))}
                          </div>
                        </>)}

                        <div className="flex gap-2 mb-3">
                          <input value={amount} onChange={(e) => setAmount(e.target.value)}
                            inputMode="numeric" placeholder="المبلغ (ريال)"
                            className="flex-1 border border-line rounded-lg px-2.5 py-1.5 text-sm bg-white" />
                          <select value={method} onChange={(e) => setMethod(e.target.value)}
                            className="border border-line rounded-lg px-2 py-1.5 text-sm bg-white">
                            {METHODS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
                          </select>
                        </div>

                        <input value={note} onChange={(e) => setNote(e.target.value)}
                          placeholder="ملاحظة (اختياري)"
                          className="w-full border border-line rounded-lg px-2.5 py-1.5 text-sm bg-white mb-3" />

                        <button disabled={busy} onClick={() => submit(r)}
                          className="btn btn-primary w-full justify-center text-sm disabled:opacity-60">
                          {busy ? "…" : `أكّد الدفع وجدّد ${durVerb(months)}`}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!enriched.length && (
                <tr><td colSpan={6} className="p-8 text-center text-muted">لا حسابات.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pays.length > 0 && (
        <>
          <h2 className="font-semibold text-deep mb-2">سجلّ الدفعات</h2>
          <div className="bg-white border border-line rounded-2xl shadow-sm overflow-hidden mb-6">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-paper2"><tr>
                  <th className="p-2.5 text-right font-semibold">التاريخ</th>
                  <th className="p-2.5 text-right font-semibold">الفاتورة</th>
                  <th className="p-2.5 text-right font-semibold">الحساب</th>
                  <th className="p-2.5 text-right font-semibold">المدة</th>
                  <th className="p-2.5 text-right font-semibold">المبلغ</th>
                  <th className="p-2.5 text-right font-semibold">يمتد إلى</th>
                  <th className="p-2.5 text-right font-semibold">الفاتورة باسم</th>
                </tr></thead>
                <tbody>
                  {pays.map((p) => {
                    const r = rows.find((x) => x.id === p.user_id);
                    const b = billOf(p);
                    const custom = !!(b.name || b.org);
                    return (
                      <Fragment key={p.id}>
                      <tr className="border-t border-line align-top">
                        <td className="p-2.5 text-xs whitespace-nowrap">{arDate(p.paid_at)}</td>
                        <td className="p-2.5 text-xs whitespace-nowrap">{p.invoice_no || "—"}</td>
                        <td className="p-2.5 text-xs">{r?.full_name || "—"}</td>
                        <td className="p-2.5 text-xs whitespace-nowrap">{durLabel(p.months)}</td>
                        <td className="p-2.5 text-xs whitespace-nowrap">{sar(Number(p.amount))} ريال</td>
                        <td className="p-2.5 text-xs whitespace-nowrap">{arDate(p.extended_to)}</td>
                        <td className="p-2.5 text-xs">
                          <div className={custom ? "font-semibold text-deep" : "text-muted"}>
                            {b.name || r?.full_name || "—"}
                            {(custom ? b.org : r?.org_name) ? <div className="font-normal text-muted">{custom ? b.org : r?.org_name}</div> : null}
                          </div>
                          <div className="flex gap-1.5 mt-1.5">
                            {r && <button onClick={() => invoice(r, p)} className="btn btn-ghost text-xs px-2">🧾 فاتورة</button>}
                            <button onClick={() => openBillEdit(p, r)} className="btn btn-ghost text-xs px-2">
                              {editPay === p.id ? "إلغاء" : "✏️ غيّر الاسم"}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {editPay === p.id && (
                        <tr className="bg-paper2">
                          <td colSpan={7} className="p-3">
                            <div className="text-xs text-muted mb-2">
                              الاسم والمنشأة في خانة «إلى» على فاتورة <b dir="ltr">{p.invoice_no || "—"}</b> فقط — الحساب نفسه لا يتغيّر.
                              اتركهما كما هما لاسم الحساب.
                            </div>
                            <div className="grid sm:grid-cols-2 gap-2 mb-2">
                              <label className="text-xs">الاسم
                                <input value={bName} onChange={(e) => setBName(e.target.value)} maxLength={120}
                                  placeholder="مثال: أملاك ورثة سعيد محمد باعبدالله"
                                  className="w-full mt-1 border border-line rounded-lg px-2.5 py-1.5 text-sm bg-white" />
                              </label>
                              <label className="text-xs">المنشأة (اختياري)
                                <input value={bOrg} onChange={(e) => setBOrg(e.target.value)} maxLength={120}
                                  placeholder="مثال: بإدارة عمرو باعبدالله"
                                  className="w-full mt-1 border border-line rounded-lg px-2.5 py-1.5 text-sm bg-white" />
                              </label>
                            </div>
                            {bErr && <div className="text-xs text-late mb-2">{bErr}</div>}
                            <div className="flex gap-2 flex-wrap">
                              <button disabled={bBusy} onClick={() => saveBill(p, r, true)} className="btn btn-primary text-xs disabled:opacity-60">
                                {bBusy ? "…" : "احفظ واطبع الفاتورة"}
                              </button>
                              <button disabled={bBusy} onClick={() => saveBill(p, r, false)} className="btn btn-ghost text-xs disabled:opacity-60">احفظ فقط</button>
                              <button disabled={bBusy} onClick={() => { setBName(r?.full_name || ""); setBOrg(r?.org_name || ""); }}
                                className="btn btn-ghost text-xs disabled:opacity-60">إرجاع اسم الحساب</button>
                            </div>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <p className="text-xs text-muted leading-relaxed">
        التمديد يبدأ من تاريخ الانتهاء إن كان الاشتراك ساريًا، ومن اليوم إن كان منتهيًا —
        فلا يخسر من جدّد مبكرًا أيامه، ولا يُمدَّد اشتراك إلى الماضي.
      </p>
    </>
  );
}
