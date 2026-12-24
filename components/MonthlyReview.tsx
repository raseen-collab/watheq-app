"use client";
// ============================================================
// وثيق — «🗓️ مراجعة الشهر» (v136)
//
// ما يحتاج نظرة في شهر واحد: أخطاء البيانات، دفعات ومصروفات تبدو غير صحيحة،
// ومتأخر بلا دفعات — ومعها ملخّص حسابات الشهر. لكل بند زر إصلاح، و«صحيح، لا خطأ»
// يُخفيه للمكتب كله (review_dismissals) مع «تراجع». الحساب كله في lib/monthly-review.
// «مراجعة» لا «إقفال محاسبي»: لا يكتب في الدفعات ولا المصروفات شيئًا.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase-client";
import { fetchAllRows, fetchRowsByIds } from "@/lib/fetch-all";
import { getOffice, can, allProperties, type Office } from "@/lib/office";
import { effectiveVatProperty } from "@/lib/contracts";
import { loadFeeHistory } from "@/lib/expenses";
import { pastVatOf } from "@/lib/documents";
import { periodBounds } from "@/lib/office-ledger";
import { today as riyadhToday, countAr } from "@/lib/utils";
import { friendlyError } from "@/lib/friendlyError";
import { buildMonthlyReview, previousMonth, snoozeMap, SNOOZE_PREFIX, type ReviewItem, type MonthlyReview as Review } from "@/lib/monthly-review";

type OfficeDefaults = { vat_number?: string | null; due_soon_days?: number | null; due_imminent_days?: number | null; expiring_days?: number | null };

const sar = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US");
const missingTable = (m: string) => /review_dismissals/.test(m) && /(does not exist|schema cache|relation)/i.test(m);

export default function MonthlyReview({ db, demo = false, office: officeDefaults = null }: {
  /** قاعدة التجربة (lib/sandbox-db) — بدونها القاعدة الحقيقية */
  db?: any; demo?: boolean; office?: OfficeDefaults | null;
}) {
  const supabase: any = useMemo(() => db || createClient(), [db]);
  const t0 = riyadhToday();
  const [month, setMonth] = useState(() => previousMonth(t0));
  const months = useMemo(() => {
    const out: string[] = []; let m = t0.slice(0, 7);
    for (let i = 0; i < 13; i++) { out.push(m); m = previousMonth(`${m}-15`); }
    return out;
  }, [t0]);

  const [office, setOffice] = useState<Office | null>(null);
  const [data, setData] = useState<null | { props: any[]; rawProps: any[]; pays: any[]; exps: any[]; past: any[]; fees: any[]; pastVat: any }>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [serverSnooze, setServerSnooze] = useState<Record<string, string>>({});
  const [dbReady, setDbReady] = useState(true);       // جدول الإخفاء موجود (بعد v136)
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [toast, setToast] = useState<null | { m: string; undo?: () => void; err?: boolean }>(null);
  const [showHidden, setShowHidden] = useState(false);

  const say = useCallback((m: string, undo?: () => void, isErr = false) => {
    setToast({ m, undo, err: isErr });
    setTimeout(() => setToast((cur) => (cur && cur.m === m ? null : cur)), undo ? 9000 : 4000);
  }, []);

  const load = useCallback(async () => {
    setBusy(true); setErr(null);
    try {
      const o: Office | null = demo ? null : await getOffice(supabase);
      setOffice(o);
      const officeId = demo ? "demo-user" : o?.officeId;
      if (!officeId) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      const money = demo || can(o, "view_financials");
      /* كل الصفوف على دفعات — مراجعة على جزء منها تطمئن كذبًا. الموظف المقيَّد بعقارات
         تحجب القاعدة (zz_scope) ما سوى عقاراته، فلا يرى إلا بنودها. */
      /* (محاكاة 15 سنة — 24 ديسمبر 2026) كل استعلام مصفّى بالمكتب: بلا تصفية تمرّ القاعدة على صفوف
         كل المكاتب (تعذّر التحميل على 650 ألف دفعة). التجربة بلا تصفية (لا user_id في بياناتها). */
      const mine = (q: any) => (demo ? q : q.eq("user_id", officeId));
      const pr = await mine(supabase.from("properties").select("*")).limit(2000);
      const propIds = ((pr.data || []) as any[]).map((p) => p.id);
      const [tenants, pays, exps, pt, dis] = await Promise.all([
        demo ? fetchAllRows(supabase, "tenants", "*") : fetchRowsByIds(supabase, "tenants", "*", "property_id", propIds),
        fetchAllRows(supabase, "payments", "*", mine),
        money ? fetchAllRows(supabase, "expenses", "*", mine) : Promise.resolve([]),
        fetchAllRows(supabase, "past_tenancies", "id, unit_row_id, archived_at, property_id, snapshot", mine)
          .then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e })),
        supabase.from("review_dismissals").select("item_key,until").eq("user_id", officeId).limit(5000),
      ]);
      if (pr.error) throw pr.error;
      const pastMissing = !!pt.error && /does not exist|relation|schema cache/i.test(String(pt.error.message || ""));
      if (pt.error && !pastMissing) throw pt.error;
      if (dis.error && !missingTable(String(dis.error.message || ""))) throw dis.error;
      setDbReady(!dis.error);
      setDismissed(new Set(((dis.data || []) as any[]).map((x) => String(x.item_key)).filter((k) => !k.startsWith(SNOOZE_PREFIX))));
      setServerSnooze(snoozeMap((dis.data || []) as any[], riyadhToday()));
      const byProp: Record<string, any[]> = {};
      (tenants as any[]).forEach((t) => { (byProp[t.property_id] ||= []).push(t); });
      /* التجربة العامة كلها عقارات تجريبية — تُعامل كحقيقية هنا؛ وفي المكتب الحقيقي يُستبعد التجريبي كاللوحة */
      const raw = ((pr.data || []) as any[]).filter((p) => demo || !p.is_demo).map((p) => ({ ...p, is_demo: false, tenants: byProp[p.id] || [] }));
      /* بذرة التجربة داخل المكتب الحقيقي (وما سُجّل يدويًّا عليها) لا تدخل المراجعة */
      const demoIds = new Set(((pr.data || []) as any[]).filter((p) => !demo && p.is_demo).map((p) => String(p.id)));
      const vatNo = officeDefaults?.vat_number || null;
      const ids = raw.map((p) => p.id);
      const fees = money && !demo ? await loadFeeHistory(supabase, ids) : [];
      setData({
        props: raw.map((p) => effectiveVatProperty(p, vatNo)), rawProps: raw,
        pays: (pays as any[]).filter((x) => demo || (!x.is_demo && !demoIds.has(String(x.property_id)))),
        exps: (exps as any[]).filter((x) => !demoIds.has(String(x.property_id))),
        past: pastMissing ? [] : (pt.data || []), fees, pastVat: pastMissing ? undefined : pastVatOf(pt.data as any),
      });
    } catch (e: any) {
      setErr(`تعذّر تحميل المراجعة — ${friendlyError(e?.message || String(e))}. لم يُعرض شيء حتى لا تطمئن لنتيجة ناقصة.`);
      setData(null);
    } finally { setBusy(false); }
  }, [supabase, demo, officeDefaults?.vat_number]);
  useEffect(() => { void load(); }, [load]);

  const money = demo || can(office, "view_financials");
  const canDismiss = demo || can(office, "add_notes");
  const officeId = demo ? "demo-user" : office?.officeId || null;

  const review: Review | null = useMemo(() => {
    if (!data) return null;
    let snooze: Record<string, string> = {};
    try { snooze = JSON.parse(localStorage.getItem("wq-review-snooze") || "{}") || {}; } catch { /* المتصفح يمنع التخزين */ }
    /* الخادم هو المرجع (16 ديسمبر)؛ نسخة المتصفح القديمة تُضمّ إليه حتى لا يعود ما أخفاه قبل التحديث */
    for (const [k, v] of Object.entries(serverSnooze)) if (!snooze[k] || v > snooze[k]) snooze[k] = v;
    return buildMonthlyReview({
      properties: data.props, payments: data.pays, expenses: data.exps, past: data.past, today: t0,
      dismissed, snooze, office: officeDefaults, withSummary: money,
      summaryProperties: data.rawProps, feeHistory: data.fees, pastVat: data.pastVat,
    }, month);
  }, [data, dismissed, serverSnooze, month, money, officeDefaults, t0]);

  async function dismiss(it: ReviewItem) {
    if (!officeId) return;
    if (!dbReady) { say("الإخفاء يحتاج تحديث قاعدة البيانات (v136) — تواصل مع وثيق.", undefined, true); return; }
    setDismissed((s) => new Set(s).add(it.key));
    const { error } = await supabase.from("review_dismissals").insert({ user_id: officeId, item_key: it.key, month: `${month}-01` });
    if (error && !/duplicate|review_dismissals_once/i.test(String(error.message))) {
      setDismissed((s) => { const n = new Set(s); n.delete(it.key); return n; });
      say(friendlyError(error.message), undefined, true);
      return;
    }
    say("تمام — أُخفي البند للمكتب كله. يعود وحده إن تغيّرت بياناته.", () => void restore(it, true));
  }
  async function restore(it: ReviewItem, quiet = false) {
    if (!officeId) return;
    setDismissed((s) => { const n = new Set(s); n.delete(it.key); return n; });
    const { error } = await supabase.from("review_dismissals").delete().eq("user_id", officeId).eq("item_key", it.key);
    if (error) { setDismissed((s) => new Set(s).add(it.key)); say(friendlyError(error.message), undefined, true); return; }
    if (!quiet) say("أُعيد البند إلى المراجعة.");
  }

  const label = periodBounds(month)?.label || month;

  return (
    <div className="max-w-4xl mx-auto py-2">
      <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="font-display font-bold text-deep text-xl">🗓️ مراجعة الشهر</h1>
          <p className="text-xs text-muted leading-relaxed mt-0.5">
            ما يستحق نظرة قبل أن يظهر في تقرير مالك: أخطاء إدخال محتملة، وملخّص حسابات الشهر. مراجعة لا إقفال محاسبي — لا يتغيّر شيء إلا بيدك.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm shrink-0">
          <span className="text-muted">الشهر</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="شهر المراجعة"
            className="border border-line rounded-xl bg-white px-3 min-h-[44px] text-sm">
            {months.map((m) => <option key={m} value={m}>{periodBounds(m)?.label || m}{m === t0.slice(0, 7) ? " (حتى اليوم)" : ""}</option>)}
          </select>
        </label>
      </div>

      {err && (
        <div role="alert" className="bg-[#FBE9E7] border border-[#F5C6C2] text-[#a5322c] rounded-2xl p-4 mb-4 text-sm leading-relaxed">
          <b>⚠️ لم تكتمل المراجعة.</b> {err}
          <button type="button" className="btn btn-ghost text-sm min-h-[44px] ms-2 bg-white" onClick={() => void load()}>↻ أعد المحاولة</button>
        </div>
      )}

      {busy && !review && <div className="bg-white border border-line rounded-2xl p-10 text-center text-sm text-muted">جارٍ تجهيز مراجعة {label}…</div>}

      {review && (
        <>
          {review.summary && (
            <section aria-labelledby="sum-h" className="bg-white border border-line rounded-2xl p-4 mb-4">
              <h2 id="sum-h" className="font-display font-bold text-deep text-base mb-3">حسابات {label} باختصار</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Tile k="المحصَّل" v={`${sar(review.summary.collected)} ريال`} sub={`${countAr(review.summary.payments, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")} بعد العكوس`} />
                <Tile k="المصروفات" v={`${sar(review.summary.expenses)} ريال`} sub={`على الملّاك ${sar(review.summary.ownerExpenses)}`} />
                {review.summary.fees !== null && (
                  <Tile k="أتعاب الإدارة" v={`${sar(review.summary.fees)} ريال`} sub={review.summary.feeVat ? `+ ضريبتها ${sar(review.summary.feeVat)}` : "محتسبة من المحصَّل"} />
                )}
                <Tile k="سندات القبض" v={String(review.summary.receipts)} sub="صدرت في الشهر" />
              </div>
              <p className="text-[11px] text-muted mt-2 leading-relaxed">
                الأرقام نفسها في كشف التحصيل و«حسابات المكتب» لنفس الشهر.{!demo && allProperties(office) && <> <Link href="/dashboard/property/ledger" className="text-gold font-semibold underline underline-offset-2">افتح حسابات المكتب</Link></>}
              </p>
            </section>
          )}

          {review.total === 0 ? (
            <div className="bg-white border border-line rounded-2xl p-10 text-center">
              <div className="text-4xl mb-2" aria-hidden>✅</div>
              <h2 className="font-display font-bold text-deep text-lg">لا شيء يحتاج مراجعة هذا الشهر ✓</h2>
              <p className="text-sm text-muted mt-1">لا مبلغ مشبوه ولا تكرار ولا تاريخ في المستقبل ولا متأخر منسي في {label}.</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-deep font-semibold mb-3">
                {countAr(review.total, "شيء واحد يحتاج", "شيئان يحتاجان", "أشياء تحتاج", "شيئًا يحتاج")} نظرة في {label}
              </p>
              <div className="space-y-4">
                {review.sections.filter((s) => s.items.length).map((s) => (
                  <section key={s.key} aria-label={s.title} className="bg-white border border-line rounded-2xl p-4 max-sm:p-3">
                    <h2 className="font-display font-bold text-deep text-base">{s.title} <span className="text-muted text-sm font-normal">({s.items.length})</span></h2>
                    <p className="text-xs text-muted mb-3">{s.note}</p>
                    <ul className="space-y-2.5">
                      {s.items.map((it) => (
                        <li key={it.key} className={`rounded-xl border p-3 ${it.severity === "critical" ? "border-[#F5C6C2] bg-[#FBE9E7]" : "border-line"}`}>
                          <div className="font-semibold text-deep text-sm break-words">{it.severity === "critical" ? "🔴" : "🟡"} {it.title}</div>
                          <p className="text-sm text-ink leading-relaxed mt-1 break-words">{it.detail}</p>
                          <div className="flex flex-wrap gap-2 mt-2.5">
                            <Link href={it.fix.href} className="btn btn-gold text-sm min-h-[44px]">{it.fix.label}</Link>
                            {canDismiss && (
                              <button type="button" className="btn btn-ghost text-sm min-h-[44px]" onClick={() => void dismiss(it)}>✅ صحيح، لا خطأ</button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}

          {review.dismissed.length > 0 && (
            <div className="mt-4">
              <button type="button" className="text-sm text-muted underline underline-offset-4 min-h-[44px]" onClick={() => setShowHidden((v) => !v)}>
                {showHidden ? "إخفاء" : "عرض"} ما أُشير إليه «صحيح، لا خطأ» ({review.dismissed.length})
              </button>
              {showHidden && (
                <ul className="space-y-2 mt-2">
                  {review.dismissed.map((it) => (
                    <li key={it.key} className="rounded-xl border border-line bg-paper p-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-muted min-w-0 break-words flex-1">{it.title}</span>
                      {canDismiss && <button type="button" className="btn btn-ghost text-sm min-h-[44px] bg-white" onClick={() => void restore(it)}>أعده للمراجعة</button>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {!canDismiss && review.total > 0 && (
            <p className="text-xs text-muted mt-3">الإخفاء بـ«صحيح، لا خطأ» لمن له صلاحية الملاحظات في المكتب.</p>
          )}
        </>
      )}

      {toast && (
        <div role="status" aria-live="polite" className={`fixed z-[70] rounded-xl px-4 py-3 text-sm font-semibold shadow-lg border flex flex-wrap items-center gap-y-1
          max-sm:inset-x-2 max-sm:bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:top-5 sm:left-1/2 sm:-translate-x-1/2 ${
          toast.err ? "bg-[#FBE9E7] text-[#a5322c] border-[#F5C6C2]" : "bg-[#E6F4EC] text-[#137a50] border-[#B7DFC7]"}`}>
          <span>{toast.m}</span>
          {toast.undo && (
            <button type="button" onClick={() => { const u = toast.undo!; setToast(null); u(); }}
              className="ms-3 underline underline-offset-4 font-bold min-h-[44px] px-1">تراجع</button>
          )}
        </div>
      )}
    </div>
  );
}

function Tile({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper px-3 py-2.5 min-w-0">
      <div className="text-[11px] text-muted">{k}</div>
      <div className="font-bold text-deep tabular-nums text-base truncate">{v}</div>
      {sub && <div className="text-[11px] text-muted truncate">{sub}</div>}
    </div>
  );
}
