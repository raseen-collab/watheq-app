"use client";
import MonthField from "@/components/MonthField";
import { fetchAllRows } from "@/lib/fetch-all";
import { today, riyadhToday, riyadhDate } from "@/lib/utils";
// ============================================================
// وثيق — كشف المالك المجمّع: اختر المالك والفترة (من شهر إلى شهر)
//
// المالك يُعرَّف باسمه على العقار (owner_name — schema-v10). القائمة
// هنا تعرض الأسماء الموجودة فقط، فلا يُكتب اسم لا عقارات له.
// الفترة بالأشهر لا بالأيام: هكذا يطلبها المكتب فعلًا («من يناير
// إلى مارس»)، والتحويل إلى أول يوم/آخر يوم يتم هنا.
// ============================================================

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { officeId } from "@/lib/office";
import { pastVatOf, openDoc, ownerConsolidatedStatementHTML, ownerSectionsDelta, toOwnerReportPayment, type OwnerReportPayment, type OwnerStatementSection } from "@/lib/documents";
import { loadOwnerAccount } from "@/lib/owner-account";
import { feeAt, loadFeeHistory } from "@/lib/expenses";
import OwnerAccountPanel, { type AccountState } from "./OwnerAccountPanel";
import type { ExpenseRow } from "@/lib/expenses";
import { friendlyError, systemGap } from "@/lib/friendlyError";

const AR_MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
const ymLabel = (ym: string) => `${AR_MONTHS[Number(ym.slice(5, 7)) - 1] || ym} ${ym.slice(0, 4)}`;
const thisMonth = () => today().slice(0, 7);      // شهر الرياض — ليلة 1 أكتوبر كان يفتح على سبتمبر

export default function OwnerStatementModal({ properties: allProperties, issuer, onClose, db }: {
  properties: any[]; issuer?: any; onClose: () => void;
  /** قاعدة التجربة في الذاكرة — صفحة /demo تمرّرها فلا يُستعلم الخادم بمعرّفات وهمية */
  db?: any;
}) {
  const supabase: any = db || createClient();
  const [from, setFrom] = useState(thisMonth());
  /* (تدقيق 5 #8) المؤرشف يدخل فقط فترة تبدأ قبل يوم أرشفته — ما حُصّل فيه قبلها يبقى في كشف المالك */
  const properties = useMemo(() => allProperties.filter((p) => !p.archived_at || riyadhDate(p.archived_at) >= `${from}-01`), [allProperties, from]);
  const owners = useMemo(() => {
    const m = new Map<string, number>();
    properties.forEach((p) => { const n = (p.owner_name || "").trim(); if (n) m.set(n, (m.get(n) || 0) + 1); });
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0], "ar"));
  }, [properties]);

  const [owner, setOwner] = useState(owners[0]?.[0] || "");
  const [to, setTo] = useState(thisMonth());
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  /* اختيار العقارات: فارغ = كل عقارات المالك. ومستوى التفصيل: شامل يضم
     جدول الوحدات وحالتها وبيانات كل وحدة، والمختصر يبقى كما كان. */
  const [picked, setPicked] = useState<string[]>([]);
  const [detail, setDetail] = useState<"full" | "brief" | "arrears">("full");
  const ownerProps = useMemo(() => properties.filter((p) => (p.owner_name || "").trim() === owner), [properties, owner]);
  useEffect(() => { setPicked([]); }, [owner]);
  /* مالك عقاراته كلها مؤرشفة قبل الفترة المختارة يخرج من القائمة — لا يبقى مختارًا بلا عقارات */
  useEffect(() => { if (owners.length && !owners.some(([n]) => n === owner)) setOwner(owners[0][0]); }, [owners, owner]);
  /* (v121) الحساب الجاري: على مستوى المالك كله، فلا يظهر عند اختيار بعض العقارات */
  const [acctOpen, setAcctOpen] = useState(false);
  const [acct, setAcct] = useState<AccountState | null>(null);
  const [acctLoading, setAcctLoading] = useState(false);
  useEffect(() => { setAcct(null); setAcctOpen(false); }, [owner, from, to, picked.length]);
  const acctAllowed = picked.length === 0;
  const toggleProp = (id: string) => setPicked((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  function preset(kind: "lastMonth" | "thisMonth" | "quarter" | "half" | "year" | "last12") {
    /* يوم الرياض (30 سبتمبر 2026) — كان يوم الجهاز فيخالف thisMonth() أعلاه */
    const now = riyadhToday(); const p2 = (n: number) => String(n).padStart(2, "0");
    const ym = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
    if (kind === "thisMonth") { setFrom(ym(now)); setTo(ym(now)); return; }
    if (kind === "lastMonth") { const lm = ym(new Date(now.getFullYear(), now.getMonth() - 1, 1)); setFrom(lm); setTo(lm); return; }
    if (kind === "year") { setFrom(`${now.getFullYear()}-01`); setTo(ym(now)); return; }
    const back = kind === "quarter" ? 2 : kind === "half" ? 5 : 11;
    setFrom(ym(new Date(now.getFullYear(), now.getMonth() - back, 1))); setTo(ym(now));
  }

  /**
   * رابط مالك مجمّع (schema-v13): رابط واحد يفتح فيه المالك كل عقاراته حيًّا
   * لأي فترة يختارها من الرابط نفسه (?from=YYYY-MM&to=YYYY-MM). مالك بعشرة
   * عقارات كان يستلم عشرة روابط — الآن واحد.
   */
  async function makeLink() {
    if (!owner) return;
    setLinkBusy(true); setErr(null);
    const uid = await officeId(supabase);
    const bytes = new Uint8Array(24); crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const { error } = await supabase.from("owner_links")
      .insert({ user_id: uid, property_id: null, owner_name: owner, token, label: `مجمّع — ${owner}` });
    setLinkBusy(false);
    if (error) { setErr(/owner_name|scope|null value/.test(error.message) ? systemGap("OwnerStatementModal:73") : friendlyError(error.message)); return; }
    setLink(`${window.location.origin}/r/${token}?from=${from}&to=${to}`);
  }

  const valid = /^\d{4}-\d{2}$/.test(from) && /^\d{4}-\d{2}$/.test(to) && from <= to && !!owner;
  const label = from === to ? ymLabel(from) : `${ymLabel(from)} — ${ymLabel(to)}`;

  const range = () => {
    const [ty, tm] = [Number(to.slice(0, 4)), Number(to.slice(5, 7))];
    return { fromD: `${from}-01`, toD: `${to}-${String(new Date(ty, tm, 0).getDate()).padStart(2, "0")}` };
  };

  /** أقسام الكشف (الدفعات والمصروفات لكل عقار) — يشترك فيها الإصدار وحساب الرصيد */
  async function buildSections(kind: "full" | "brief" | "arrears"): Promise<{ sections?: OwnerStatementSection[]; props: any[]; pastVat?: any; error?: string; feeHist?: any[] }> {
    const { fromD, toD } = range();
    const picks = picked.length ? ownerProps.filter((p) => picked.includes(p.id)) : ownerProps;
    const ids = picks.map((p) => p.id);
    /* (v123) كل فترة على نسبة الأتعاب السارية في آخر يوم منها — تغيير اليوم لا يمسّ كشف شهر مضى */
    const feeHist = await loadFeeHistory(supabase, ids);
    const props = picks.map((p) => feeAt(p, feeHist, toD));

    /**
     * Supabase يقصّ أي استجابة عند 1000 صف بصمت مهما كان limit —
     * ومالك بـ400 وحدة على فترة سنة يتجاوزها، فيخرج كشفٌ ناقصٌ بلا
     * أي تحذير. نجلب على دفعات حتى تنتهي فعلًا.
     */
    async function fetchAll(table: string, select: string, dateCol: string): Promise<{ rows: any[]; error: string | null }> {
      const out: any[] = []; const PAGE = 1000;
      for (let from0 = 0; ; from0 += PAGE) {
        const { data, error } = await supabase.from(table).select(select)
          .in("property_id", ids).gte(dateCol, fromD).lte(dateCol, toD)
          .order(dateCol, { ascending: true }).order("id", { ascending: true })
          .range(from0, from0 + PAGE - 1);
        if (error) return { rows: out, error: friendlyError(error.message) };
        out.push(...(data || []));
        if (!data || data.length < PAGE) break;
        /* (محاكاة 24 ديسمبر) كان يتوقف بصمت فيخرج كشف ناقص يبدو كاملًا — الآن خطأ صريح */
        if (out.length > 150000) return { rows: out, error: "الفترة أكبر من حدّ الكشف (150,000 صف) — اختر فترة أقصر" };
      }
      return { rows: out, error: null };
    }
    /* كشف المتأخرات لا يعرض دفعات ولا مصروفات — فلا تُجلب أصلًا.
       مالك بـ400 وحدة على سنة يوفّر آلاف الصفوف وانتظارًا بلا مقابل. */
    const [pay, ex] = kind === "arrears"
      ? [{ rows: [] as any[], error: null }, { rows: [] as any[], error: null }]
      : await Promise.all([
          fetchAll("payments", "*", "paid_on"),
          fetchAll("expenses", "*", "spent_on"),
        ]);
    if (pay.error) return { props, error: pay.error };
    /* (تدقيق الجزء 2 #5) كشف بلا مصروفات بسبب فشل الجلب يرفع صافي المالك بصمت — يتوقّف كالدفعات */
    if (ex.error) return { props, error: ex.error };

    /* إعدادات الضريبة للمستأجرين السابقين — لضريبة دفعاتهم */
    const pastQ = await fetchAllRows(supabase as any, "past_tenancies", "id, snapshot", (q: any) => q.in("property_id", props.map((p) => p.id))).then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e }));
    const pastVat = pastQ.error ? undefined : pastVatOf(pastQ.data as any);
    const sections: OwnerStatementSection[] = props.map((p) => {
      const byId: Record<string, any> = {};
      (p.tenants || []).forEach((t: any) => { byId[t.id] = t; });
      const payments: OwnerReportPayment[] = pay.rows.filter((x: any) => x.property_id === p.id).map((x: any) => toOwnerReportPayment(x, byId));
      const expenses = ex.rows.filter((x: any) => x.property_id === p.id) as ExpenseRow[];
      return { property: p, payments, expenses, fee_pct: p.mgmt_fee_pct, pastVat };
    });
    return { sections, props, pastVat, feeHist };
  }

  /** الحساب الجاري للفترة المختارة — يرجع null إن لم يُفعَّل أو لم يُستعمل لهذا المالك */
  async function computeAccount(built?: { sections?: OwnerStatementSection[]; props: any[]; pastVat?: any; error?: string; feeHist?: any[] }): Promise<AccountState> {
    const b = built || await buildSections("brief");
    if (b.error || !b.sections) return { error: b.error || "تعذّر حساب الرصيد" };
    const { fromD, toD } = range();
    const delta = ownerSectionsDelta(b.sections, { from: fromD, to: toD }, issuer || {}).value;
    /* المكتب صراحةً: مستخدم في أكثر من مكتب لا تختلط عليه تحويلات مكتب آخر يملك فيه القراءة */
    return loadOwnerAccount(supabase, { officeId: await officeId(supabase), ownerKey: owner, props: b.props, from: fromD, to: toD, issuer: issuer || {}, pastVat: b.pastVat, delta, feeHistory: b.feeHist });
  }

  async function refreshAccount() {
    if (!valid || !acctAllowed) return;
    setAcctLoading(true);
    const r = await computeAccount().catch((e: any) => ({ error: friendlyError(e?.message || e) }) as AccountState);
    setAcct(r); setAcctLoading(false);
  }

  async function issue() {
    if (!valid) return;
    setLoading(true); setErr(null);
    const { fromD, toD } = range();
    const built = await buildSections(detail);
    if (built.error || !built.sections) { setLoading(false); setErr(built.error || "تعذّر تجهيز الكشف"); return; }
    /* قسم «حسابك معنا» يدخل الكشف فقط لمالك بدأ له حساب (رصيد افتتاحي أو تحويلات)؛
       فشل حسابه لا يمنع الكشف — يصدر بدونه كما كان قبل v121 */
    let account = null;
    if (acctAllowed && detail !== "arrears") {
      const a = await computeAccount(built).catch(() => null);
      if (a?.block && (a.opening || (a.transfers || []).length)) account = a.block;
    }
    setLoading(false);
    openDoc(ownerConsolidatedStatementHTML(owner, built.sections, { label, from: fromD, to: toD }, issuer || {}, detail, account));
    onClose();
  }

  return (
    <div data-wq-modal className="fixed inset-0 z-50 bg-black/40 flex overflow-y-auto p-4" onClick={onClose}>
      {/* m-auto داخل حاوية تمرير: النافذة الأطول من الشاشة (الجوال) تُمرَّر بدل أن يُقصّ أعلاها وأسفلها */}
      <div className="m-auto w-full max-w-md bg-white rounded-2xl border border-line shadow-xl p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display font-bold text-deep text-xl mb-1">📑 كشف حساب مالك — مجمّع</h2>
        <p className="text-sm text-muted mb-4">كل عقارات المالك في كشف واحد: صافي كل عقار والإجمالي، لفترة تحددها.</p>

        {owners.length === 0 ? (
          <div className="text-sm bg-[#FDF6E3] border border-[#EAD9A8] text-[#7a5c12] rounded-xl p-3.5 leading-relaxed">
            لم يُحدَّد مالك لأي عقار بعد. افتح <b>الإعدادات</b> لكل عقار واكتب اسم مالكه في خانة «المالك» — العقارات التي تحمل الاسم نفسه تُجمع هنا تلقائيًّا.
          </div>
        ) : (
          <>
            <label className="block text-sm font-semibold mb-1">المالك</label>
            <select aria-label="المالك" className="fld mb-3" value={owner} onChange={(e) => setOwner(e.target.value)}>
              {owners.map(([n, c]) => <option key={n} value={n}>{n} — {c} {c === 1 ? "عقار" : "عقارات"}</option>)}
            </select>
            {ownerProps.length > 1 && (
              <div className="mb-3">
                <label className="block text-sm font-semibold mb-1">العقارات المشمولة</label>
                <div className="border border-line rounded-xl p-2 max-h-40 overflow-auto bg-paper">
                  <label className="flex items-center gap-2 text-sm py-1">
                    <input type="checkbox" className="w-4 h-4" checked={picked.length === 0} onChange={() => setPicked([])} />
                    <b>كل عقارات المالك ({ownerProps.length})</b>
                  </label>
                  {ownerProps.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm py-1 ps-4">
                      <input type="checkbox" className="w-4 h-4" checked={picked.includes(p.id)} onChange={() => toggleProp(p.id)} />
                      <span>{p.name}<span className="text-muted text-xs"> · {(p.tenants || []).length} وحدة{p.archived_at ? ` · مؤرشف ${riyadhDate(p.archived_at)}` : ""}</span></span>
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-muted mt-1">اختر عقارًا أو أكثر، أو اترك «كل العقارات».</p>
              </div>
            )}

            <label className="block text-sm font-semibold mb-1">الفترة</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {([["lastMonth", "الشهر الماضي"], ["thisMonth", "هذا الشهر"], ["quarter", "آخر 3 أشهر"], ["half", "آخر 6 أشهر"], ["year", "هذه السنة"], ["last12", "آخر 12 شهرًا"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => preset(k)} className="text-[11px] px-2.5 py-1 rounded-full border border-line text-muted hover:text-deep hover:border-deep">{l}</button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold mb-1">من شهر</label>
                <MonthField className="w-full" label="من شهر" value={from} onChange={(v) => setFrom(v)} />
              </div>
              <div>
                <label className="block text-sm font-semibold mb-1">إلى شهر</label>
                <MonthField className="w-full" label="إلى شهر" value={to} onChange={(v) => setTo(v)} />
              </div>
            </div>
            {from > to && <p className="text-xs text-late mt-1">شهر البداية بعد شهر النهاية.</p>}
            {detail === "arrears" && <p className="text-[11px] text-muted mt-1">الفترة لا تؤثّر على كشف المتأخرات — يُحسب على وضع الوحدات اليوم.</p>}
            <div className="mt-3">
              <label className="block text-sm font-semibold mb-1">مستوى التفصيل</label>
              <div className="inline-flex border border-line rounded-lg p-0.5 text-xs">
                <button type="button" onClick={() => setDetail("full")} className={`px-3 py-1.5 max-sm:min-h-[40px] rounded-md ${detail === "full" ? "bg-deep text-goldSoft" : "text-muted"}`}>شامل</button>
                <button type="button" onClick={() => setDetail("brief")} className={`px-3 py-1.5 max-sm:min-h-[40px] rounded-md ${detail === "brief" ? "bg-deep text-goldSoft" : "text-muted"}`}>مختصر</button>
                {/* ورقة سؤالها واحد: مَن عليه مبلغ وكم؟ الكشف الشامل يُغرقها
                    في دفعات ومصروفات ووحدات منتظمة لا تحتاج قرارًا. */}
                <button type="button" onClick={() => setDetail("arrears")} className={`px-3 py-1.5 max-sm:min-h-[40px] rounded-md ${detail === "arrears" ? "bg-deep text-goldSoft" : "text-muted"}`}>المتأخرات فقط</button>
              </div>
              <p className="text-[11px] text-muted mt-1">
                {detail === "full"
                  ? "الشامل: ملخص العقارات + جدول وحدات كل عقار (المستأجر، الإيجار، الحالة، المتأخر، نهاية العقد) + الدفعات والمصروفات."
                  : detail === "brief"
                  ? "المختصر: ملخص العقارات وصافي كل عقار والدفعات والمصروفات — بلا جدول الوحدات."
                  : "المتأخرات فقط: الوحدات التي عليها متأخر أو استحقاق قائم — باسم المستأجر وجواله والمبلغ وتاريخه ومدة التأخر. بلا محصَّل ولا مصروفات ولا صافي، والوحدات المنتظمة والشاغرة لا تظهر."}
              </p>
            </div>
            {acctAllowed && valid && (
              <div className="mt-3">
                <button type="button" className="text-sm font-semibold text-deep underline" onClick={() => { const o = !acctOpen; setAcctOpen(o); if (o && !acct) refreshAccount(); }}>
                  💼 التسوية مع المالك — {acctOpen ? "إخفاء" : "الرصيد والتحويلات"}
                </button>
                {acctOpen && <OwnerAccountPanel supabase={supabase} owner={owner} issuer={issuer} state={acct} loading={acctLoading} onRefresh={refreshAccount} />}
              </div>
            )}
            {picked.length > 0 && <p className="text-[11px] text-muted mt-2">التسوية مع المالك (الرصيد والتحويلات) تظهر عند اختيار «كل العقارات».</p>}
            {err && <p className="text-sm text-late mt-2">{err}</p>}
            <div className="flex gap-2 mt-5">
              <button className="btn btn-gold flex-1 justify-center" onClick={issue} disabled={!valid || loading}>
                {loading ? "جارٍ التجهيز…" : `إصدار الكشف — ${label}`}
              </button>
              <button className="btn btn-ghost" onClick={onClose}>إلغاء</button>
            </div>
            <div className="mt-4 pt-4 border-t border-line">
              <div className="text-xs font-bold text-muted mb-2">أو رابط حيّ يفتحه المالك بنفسه — كل عقاراته في صفحة واحدة</div>
              {link ? (
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-[11px] bg-paper2 border border-line rounded-lg px-2 py-1.5 break-all flex-1" dir="ltr">{link}</code>
                  <button className="btn btn-ghost text-xs" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch {} }}>
                    {copied ? "✓ نُسخ" : "نسخ"}
                  </button>
                  <a className="btn btn-ghost text-xs" href={`https://wa.me/?text=${encodeURIComponent(`كشف حساب عقاراتك — يتحدّث تلقائيًّا:\n${link}`)}`} target="_blank" rel="noreferrer">واتساب</a>
                </div>
              ) : (
                <button className="btn btn-ghost text-sm" onClick={makeLink} disabled={!owner || linkBusy}>
                  {linkBusy ? "…" : "🔗 إنشاء رابط مجمّع للمالك"}
                </button>
              )}
              <p className="text-[11px] text-muted mt-2">الرابط يُبطَل من نافذة «رابط المالك» في أي عقار للمالك (يظهر باسم «مجمّع»). الفترة في الرابط تُعدَّل من عنوانه.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
