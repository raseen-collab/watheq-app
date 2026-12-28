"use client";
// ============================================================
// وثيق — «سجل العمليات»: من فعل ماذا، ومتى، وما كان قبله
//
// (28 ديسمبر 2026) خطّ زمني واحد بدل تبويبين. المصادر والتحويل في lib/activity-feed.ts:
//   • الدفعات والمصروفات والتصحيحات من جداولها (فيها created_by وcreated_at)
//   • كل تعديل وحذف، وما بقي من الجداول، من audit_log
// الصلاحية من القاعدة: audit_log يقرؤه صاحب المكتب والمدير، والمدير المحدود بعقارات يرى عقاراته.
// ============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { textHas } from "@/lib/tenant-search";
import { fetchLatest } from "@/lib/fetch-all";
import { friendlyError } from "@/lib/friendlyError";
import { getOffice } from "@/lib/office";
import { activityLogHTML, openDoc } from "@/lib/documents";
import { countAr } from "@/lib/utils";
import {
  CORE_TABLES, FINANCIAL_TABLES, NO_ACTOR, OTHER_TABLES, SUPPORT, actorKey, applyFilter, buildFeed, collapseAdds, dayTitle, feedTotals, groupByDay, timeAr,
  type Activity, type Filter, type Sources,
} from "@/lib/activity-feed";

const sar = (n: number) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const PAGE = 150;
const CATS = [["all", "الكل"], ["money", "المال"], ["edit", "التعديلات"], ["undo", "الحذف والتراجع"]] as const;
const PERIODS = [["", "كل المدة"], ["1", "اليوم"], ["7", "آخر 7 أيام"], ["30", "آخر 30 يومًا"], ["90", "آخر 90 يومًا"]] as const;

export default function ActivityLog({ properties, onClose, db, tenant = null, financial = true, issuer }: { properties: any[]; onClose: () => void; db?: any;
  /** «مين عدّل هنا؟» من قائمة الوحدة: السجل لهذه الوحدة وحدها */
  tenant?: { id: string; name: string; unit: string } | null;
  /** صلاحية «الأرقام المالية»: بلاها لا تُعرض حسابات المكتب وتحويلات الملّاك والأمانات والعهد */
  financial?: boolean; issuer?: any }) {
  const supabase: any = useMemo(() => db || createClient(), [db]);
  const [only, setOnly] = useState(tenant);
  const [src, setSrc] = useState<Sources | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [me, setMe] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editsErr, setEditsErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Filter["cat"]>("all");
  const [actor, setActor] = useState("");
  const [days, setDays] = useState("");
  /* أول فتح: الأحدث فقط. البحث أو التصفية أو «حمّل الأقدم» يوسّع، والحدّ يُقال صراحةً */
  const [deep, setDeep] = useState(!!tenant);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const box = useRef<HTMLDivElement>(null);

  /* قفل تمرير الصفحة خلف النافذة — يُزال حتمًا عند الإغلاق */
  useEffect(() => {
    document.body.classList.add("wq-modal-open");
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => { document.body.classList.remove("wq-modal-open"); window.removeEventListener("keydown", esc); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (deep) return; if (q.trim().length < 2 && !actor && !days && cat === "all") return;
    const tm = setTimeout(() => setDeep(true), 400); return () => clearTimeout(tm); }, [q, actor, days, cat, deep]);
  useEffect(() => { setLimit(PAGE); box.current?.scrollTo({ top: 0 }); }, [q, actor, days, cat, only]);

  useEffect(() => {
    let live = true;
    (async () => {
      setBusy(true);
      const [{ data: { user } }, office] = await Promise.all([supabase.auth.getUser(), getOffice(supabase)]);
      if (!live) return;
      setMe(user?.id || null);
      /* (24 ديسمبر 2026) التصفية بالمكتب تستعمل الفهرس؛ بلاها 22 ثانية على 650 ألف دفعة */
      const mine = (qb: any) => (!db && office?.officeId ? qb.eq("user_id", office.officeId) : qb);
      const byTime = (qb: any) => mine(qb).order("created_at", { ascending: false });
      /* تسجيل الدفعة والمصروف نفسه مصدره جدولاهما: لا يُجلب مرتين فيأكل حدّ الصفوف */
      const tables = [...CORE_TABLES, ...OTHER_TABLES.filter((t) => financial || !FINANCIAL_TABLES.includes(t))];
      const added = tables.filter((t) => t !== "payments" && t !== "expenses");
      const audit = (qb: any) => (db ? qb : mine(qb).or(`op.neq.INSERT,table_name.in.(${added.join(",")})`)).in("table_name", tables).order("at", { ascending: false });
      const [pay, exp, adj, aud] = await Promise.all([
        /* دفعات الجمعيات لها سجلها في لوحة الجمعيات */
        fetchLatest(supabase, "payments", "*", (qb: any) => byTime(qb.is("association_id", null)), deep ? 5000 : 200),
        fetchLatest(supabase, "expenses", "*", byTime, deep ? 5000 : 100),
        fetchLatest(supabase, "ledger_adjustments", "*", byTime, deep ? 5000 : 200),
        fetchLatest(supabase, "audit_log", "*", audit, deep ? 5000 : 400),
      ]);
      if (!live) return;
      if (pay.error) { setErr(friendlyError(pay.error.message)); setBusy(false); return; }
      setErr(null);
      setEditsErr(aud.error || exp.error || adj.error ? friendlyError((aud.error || exp.error || adj.error).message) : null);
      setMore(pay.more || exp.more || adj.more || aud.more);
      setSrc({ payments: pay.data, expenses: exp.data, adjustments: adj.data, audit: aud.data as any[] });
      if (office?.officeId) {
        const { data: actors } = await supabase.rpc("watheq_actor_names", { office: office.officeId });
        if (!live) return;
        setNames(Object.fromEntries((actors || []).map((a: any) => [a.actor_id, a.actor_name])));
      }
      setBusy(false);
    })().catch((e) => { if (live) { setErr(friendlyError(e?.message || "")); setBusy(false); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deep]);

  const feed = useMemo(() => {
    if (!src) return [];
    const pName = new Map<string, string>(), tById = new Map<string, any>();
    for (const p of properties) { pName.set(p.id, p.name); for (const t of p.tenants || []) tById.set(t.id, { ...t, property_id: t.property_id || p.id }); }
    return buildFeed(src, { tenant: (id) => tById.get(id), property: (id) => pName.get(id) }, { financial });
  }, [src, properties, financial]);

  const nameOf = (a: Activity) => (a.support ? `دعم وثيق — بطلب: ${a.support}` : a.fromLink ? a.fromLink
    : !a.actor ? (db ? "أنت (تجربة)" : "غير مسجّل") : a.actor === me ? `${names[a.actor] || "أنا"} (أنا)` : names[a.actor] || "موظف");
  const now = new Date();
  const scoped = applyFilter(feed, { cat: "all", actor: actor || null, days: Number(days) || null, tenantId: only?.id }, now)
    .filter((a) => textHas(q, [a.title, a.who, a.unit, a.propertyName, nameOf(a), ...a.extra, a.amount ? String(Math.abs(a.amount)) : "", ...a.changes.map((c) => `${c.label} ${c.from} ${c.to}`)]));
  const shown = cat === "all" ? scoped : scoped.filter((a) => a.cat === cat);
  const n = (c: Filter["cat"]) => (c === "all" ? scoped.length : scoped.filter((a) => a.cat === c).length);
  const sum = feedTotals(shown);
  const view = only || q.trim() ? shown : collapseAdds(shown);
  const people = useMemo(() => { const m = new Map<string, number>(); for (const a of feed) m.set(actorKey(a), (m.get(actorKey(a)) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [feed]);
  const personName = (k: string) => (k === SUPPORT ? "دعم وثيق" : k === NO_ACTOR ? (db ? "أنت (تجربة)" : "غير مسجّل") : k === me ? `${names[k] || "أنا"} (أنا)` : names[k] || "موظف");
  const filtered = !!(q.trim() || actor || days || cat !== "all");
  const reset = () => { setQ(""); setActor(""); setDays(""); setCat("all"); };

  function print() {
    const bits = [only ? `${only.name}${only.unit ? ` · الوحدة ${only.unit}` : ""}` : "", cat !== "all" ? CATS.find((c) => c[0] === cat)![1] : "",
      actor ? personName(actor) : "", PERIODS.find((x) => x[0] === days)![1], q.trim() ? `بحث: ${q.trim()}` : ""].filter(Boolean);
    openDoc(activityLogHTML(view.map((a) => ({ day: dayTitle(a.at, new Date(0)), time: timeAr(a.at), title: a.title, who: a.who, place: [a.unit ? `الوحدة ${a.unit}` : "", a.propertyName && a.propertyName !== a.who ? a.propertyName : ""].filter(Boolean).join(" · "),
      by: nameOf(a), amount: a.amount, extra: a.extra, changes: a.changes, undo: a.cat === "undo" })), bits.join(" · "), issuer || {}, { totals: sum, partial: more }));
  }

  return (
    <div data-wq-modal className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-2 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="سجل العمليات" className="w-full max-w-3xl min-w-0 bg-white rounded-2xl border border-line shadow-xl p-3 sm:p-5 h-[92vh] sm:h-[88vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
          <h2 className="font-display font-bold text-deep text-lg sm:text-xl">🕘 سجل العمليات</h2>
          <div className="flex gap-1.5">
            <button className="btn btn-ghost text-sm min-h-[40px]" onClick={print} disabled={!shown.length || busy} title="مستند A4 بما هو معروض الآن — طباعة أو PDF">🖨️ طباعة</button>
            <button className="btn btn-ghost text-sm min-h-[40px] !px-3" onClick={onClose} aria-label="إغلاق">✕</button>
          </div>
        </div>
        {only && (
          <div className="flex items-center justify-between gap-2 mb-2 rounded-xl bg-paper border border-line px-3 shrink-0 text-sm">
            <span className="min-w-0 truncate">سجل <b>{only.name}</b>{only.unit ? ` · الوحدة ${only.unit}` : ""}</span>
            <button type="button" className="text-xs underline underline-offset-4 min-h-[40px] shrink-0" onClick={() => setOnly(null)}>كل المكتب</button>
          </div>)}
        <input className="fld mb-2 shrink-0" type="search" aria-label="بحث في السجل" placeholder="ابحث: مستأجر، وحدة، عقار، موظف، مبلغ، رقم سند…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grid grid-cols-2 gap-2 mb-2 shrink-0">
          <select className="fld !py-1.5 text-sm" aria-label="من فعلها" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">كل الموظفين</option>
            {people.map(([k]) => <option key={k} value={k}>{personName(k)}</option>)}
          </select>
          <select className="fld !py-1.5 text-sm" aria-label="المدة" value={days} onChange={(e) => setDays(e.target.value)}>
            {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="shrink-0 mb-2 overflow-x-auto rounded-xl"><div className="wq-seg wq-seg-lg min-w-full" role="group" aria-label="نوع العملية">
          {CATS.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={cat === k} onClick={() => setCat(k)} className="!min-h-[40px]">{l}{src ? <span className="ms-1 tabular-nums">{n(k)}</span> : null}</button>
          ))}
        </div></div>

        {src && !err && shown.length > 0 && (
          <p className="text-xs text-muted mb-2 shrink-0 tabular-nums">
            {countAr(sum.count, "عملية واحدة", "عمليتان", "عمليات", "عملية")}
            {sum.received !== 0 && <> · المحصَّل <b className="text-ink">{sar(sum.received)}</b></>}
            {sum.spent > 0 && <> · المصروفات <b className="text-ink">{sar(sum.spent)}</b></>}
            {filtered && <button type="button" onClick={reset} className="ms-2 underline underline-offset-4 min-h-[32px]">مسح التصفية</button>}
          </p>)}
        {editsErr && <p role="alert" className="text-xs text-late mb-2 shrink-0">تعذّر تحميل جزء من السجل: {editsErr}</p>}

        <div ref={box} className="overflow-auto flex-1 min-w-0 border border-line rounded-xl">
          {err ? <div className="p-6 text-sm text-late">{err}</div>
          : !src ? <div role="status" className="p-6 text-center text-muted text-sm">جارٍ التحميل…</div>
          : shown.length === 0 ? (
            <div className="p-6 text-center text-muted text-sm">
              {busy ? "جارٍ البحث في الأقدم…" : filtered ? <>لا عمليات مطابقة. <button type="button" onClick={reset} className="underline underline-offset-4 min-h-[40px]">مسح التصفية</button>{(cat === "edit" || cat === "undo") && <span className="block mt-1 text-xs">التعديلات والحذف تظهر لصاحب المكتب والمدير.</span>}</> : only ? "لا عمليات على هذه الوحدة بعد." : "لا عمليات بعد."}
            </div>)
          : <>
            {groupByDay(view.slice(0, limit)).map((g, gi) => (
              <section key={`${g.day}-${gi}`}>
                <h3 className="sticky top-0 z-[1] bg-paper border-b border-line px-3 py-2 text-xs font-semibold text-muted">{dayTitle(g.at, now)}</h3>
                <ul className="divide-y divide-line">
                  {g.rows.map((a) => <Row key={a.id} a={a} by={nameOf(a)} hideWho={!!only && a.who === only.name} />)}
                </ul>
              </section>))}
            <div className="p-3 text-center text-xs text-muted border-t border-line">
              {view.length > limit ? <button type="button" className="btn btn-ghost text-sm min-h-[44px]" onClick={() => setLimit(limit + PAGE)}>اعرض المزيد ({view.length - limit})</button>
              : busy ? <span role="status">جارٍ تحميل الأقدم…</span>
              : more && !deep ? <button type="button" className="btn btn-ghost text-sm min-h-[44px]" onClick={() => setDeep(true)}>حمّل الأقدم</button>
              : more ? "هذا أحدث ما في السجل. الأقدم في كشف حساب المستأجر." : "هذا كل السجل."}
            </div>
          </>}
        </div>
        <p className="text-[11px] text-muted mt-2 shrink-0">الوقت بتوقيت السعودية. الحذف والتراجع يبقيان في السجل ولا يُمحيان.</p>
      </div>
    </div>
  );
}

function Row({ a, by, hideWho }: { a: Activity; by: string; hideWho: boolean }) {
  const undo = a.cat === "undo";
  const place = [a.unit ? `الوحدة ${a.unit}` : "", a.propertyName && a.propertyName !== a.who ? a.propertyName : ""].filter(Boolean).join(" · ");
  return (
    <li className={`px-3 py-2.5 text-sm ${undo ? "bg-[#FBE9E7]" : ""}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={`font-semibold ${undo ? "text-late" : "text-ink"}`}>{a.title}</span>
        {a.amount !== null && a.amount !== 0 && <span dir="ltr" className={`shrink-0 font-bold tabular-nums ${a.amount < 0 ? "text-late" : "text-[#137a50]"}`}>{a.amount < 0 ? "−" : "+"}{sar(Math.abs(a.amount))}</span>}
      </div>
      {(!hideWho || place) && <div className="text-[13px] break-words">{!hideWho && <span>{a.who}</span>}{!hideWho && place ? <span className="text-muted"> · </span> : null}<span className="text-muted">{hideWho ? "" : place}</span></div>}
      {a.changes.length > 0 && <ul className="mt-1 space-y-0.5 text-[13px]">{a.changes.map((c, i) => (
        <li key={i} className="break-words"><span className="text-muted">{c.label}:</span> <bdi className="line-through text-muted">{c.from}</bdi> <span aria-label="صار">←</span> <bdi className="font-semibold">{c.to}</bdi></li>))}</ul>}
      {a.extra.length > 0 && <div className="mt-0.5 text-xs text-muted break-words line-clamp-3">{a.extra.map((x, i) => <span key={i}>{i ? " · " : ""}<bdi>{x}</bdi></span>)}</div>}
      <div className="mt-1 text-xs text-muted"><span className={a.support ? "font-semibold text-[#9A4B00]" : "font-semibold"}>{by}</span>{timeAr(a.at) ? ` · ${timeAr(a.at)}` : ""}</div>
    </li>
  );
}
