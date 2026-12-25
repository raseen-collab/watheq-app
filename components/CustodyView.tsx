"use client";
/**
 * 🧰 دفتر العهد (schema-v131) — مبلغ يُسلَّم للمكتب على جنب ويُصرف منه، ولكل عهدة تقريرها.
 * منفصل تمامًا: لا يكتب في الدفعات ولا المصروفات، ولا يظهر في تقرير المالك ولا حسابات المكتب.
 * القيد ثابت: الخطأ يُصحَّح بـ«عكس» يصدر له سند ويبقى الأصل في السجل.
 */
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { getOffice, can, type Office } from "@/lib/office";
import { fetchAllRows } from "@/lib/fetch-all";
import { today } from "@/lib/utils";
import { arDate, openDoc, custodyReportHTML, custodyVoucherHTML } from "@/lib/documents";
import { EXPENSE_CATS, catIcon, type ExpenseCategory } from "@/lib/expenses";
import { summarize, spendLabel, validateEntry, normAmount, KIND_LABEL, METHOD_LABEL, type CustodyFund, type CustodyEntry, type CustodyKind } from "@/lib/custody";
import { friendlyError, systemGap } from "@/lib/friendlyError";
import { TransferNote, LEDGER_NOTE_MAX } from "@/components/TransferNote";
import { wqConfirm } from "@/lib/confirm";
import DateField from "@/components/DateField";

type Prop = { id: string; name: string; owner_name?: string | null };
/* المبالغ: الصحيح بلا كسور، والكسر بمنزلتين دائمًا (14,699.50 لا 14,699.5) — كالمستندات */
const sar = (n: number) => {
  const v = Math.abs(Number(n) || 0);
  return Number.isInteger(Math.round(v * 100) / 100) ? Math.round(v).toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const signed = (v: number) => (v < 0 ? `−${sar(Math.abs(v))}` : v > 0 ? `+${sar(v)}` : "0");

function errText(e: any): string {
  const m = String(e?.message ?? e ?? "");
  if (/custody_(funds|entries)/.test(m) && /(does not exist|schema cache|relation)/i.test(m)) return systemGap("CustodyView:missing", e);
  if (/custody_entries_one_reversal/.test(m)) return "عُكس هذا القيد من قبل.";
  if (/row-level security|permission denied/i.test(m)) return "لا تملك صلاحية هذا الإجراء — اطلبها من مدير المكتب.";
  if (/custody_entries_sign|numeric field overflow/.test(m)) return "المبلغ غير صحيح.";
  return friendlyError(m);
}

export default function CustodyView({ issuer, db }: { issuer?: Record<string, any>; /** عميل بديل (التجربة/الاختبار) */ db?: any }) {
  const supabase: any = db || createClient();
  const [office, setOffice] = useState<Office | null>(null);
  const [funds, setFunds] = useState<CustodyFund[] | null>(null);
  const [entries, setEntries] = useState<CustodyEntry[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [msg, setMsg] = useState<null | { k: "ok" | "err"; m: string; undo?: CustodyEntry }>(null);
  const [busy, setBusy] = useState(false);

  const canView = can(office, "view_financials");
  const canReceive = canView && can(office, "record_payments");
  const canSpend = canView && can(office, "manage_expenses");
  const canUndo = canView && can(office, "undo_actions");
  const propNames = useMemo(() => Object.fromEntries(props.map((p) => [p.id, p.name])), [props]);
  const givers = useMemo(() => [...new Set(props.map((p) => String(p.owner_name || "").trim()).filter(Boolean))], [props]);

  function flash(k: "ok" | "err", m: string, undo?: CustodyEntry) {
    setMsg({ k, m, undo });
    setTimeout(() => setMsg((x) => (x && x.m === m ? null : x)), undo ? 12000 : 4500);
  }

  async function load() {
    setErr(null);
    const o = office || await getOffice(supabase);
    if (!office) setOffice(o);
    if (!o) { setErr("انتهت الجلسة — سجّل الدخول مجددًا."); setFunds([]); return; }
    const fq = await supabase.from("custody_funds").select("*").eq("user_id", o.officeId).order("created_at", { ascending: false }).limit(2000);
    if (fq.error) { setErr(errText(fq.error)); setFunds([]); return; }
    try {
      const es = await fetchAllRows(supabase, "custody_entries", "*", (q: any) => q.eq("user_id", o.officeId).order("entry_on", { ascending: true }).order("created_at", { ascending: true }));
      setEntries(es as CustodyEntry[]);
    } catch (e) { setErr(errText(e)); }
    setFunds((fq.data || []) as CustodyFund[]);
    const pq = await supabase.from("properties").select("id, name, owner_name").eq("user_id", o.officeId).order("name").limit(5000);
    if (!pq.error) setProps((pq.data || []) as Prop[]);
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const byFund = useMemo(() => {
    const m: Record<string, CustodyEntry[]> = {};
    for (const e of entries) (m[e.fund_id] ||= []).push(e);
    return m;
  }, [entries]);

  async function insertEntry(fund: CustodyFund, row: Partial<CustodyEntry>, openVoucher: boolean) {
    const r = await supabase.from("custody_entries").insert({ ...row, user_id: fund.user_id, fund_id: fund.id }).select().single();
    if (r.error) throw r.error;
    const e = r.data as CustodyEntry;
    const next = [...entries, e];
    setEntries(next);
    if (openVoucher) {
      const s = summarize(next.filter((x) => x.fund_id === fund.id));
      openDoc(custodyVoucherHTML(e, fund, issuer || {}, { propertyName: e.property_id ? propNames[e.property_id] : null, balanceAfter: s.closing }));
    }
    return e;
  }

  async function reverse(fund: CustodyFund, e: CustodyEntry) {
    if (busy) return;
    if (!(await wqConfirm(`عكس ${e.voucher_no || "القيد"} (${KIND_LABEL[e.kind] || ""} ${sar(Math.abs(Number(e.amount)))} ريال)؟\n\nيصدر قيد عكس بتاريخ اليوم يلغي أثره على باقي العهدة، ويبقى الأصل في السجل.`))) return;
    setBusy(true);
    try {
      /* الحارس في القاعدة ينسخ العهدة والنوع والمبلغ (سالبًا) وتفاصيل الخدمة من الأصل */
      await insertEntry(fund, { kind: e.kind, amount: -Math.abs(Number(e.amount)), entry_on: today(), reverses: e.id, note: `عكس ${e.voucher_no || ""}`.trim() }, false);
      flash("ok", `عُكس ${e.voucher_no || "القيد"} ✓`);
    } catch (x) { flash("err", errText(x)); } finally { setBusy(false); }
  }

  async function setClosed(fund: CustodyFund, close: boolean) {
    const s = summarize(byFund[fund.id] || []);
    if (close && !(await wqConfirm(Math.abs(s.closing) >= 0.005
      ? `باقي العهدة ${signed(s.closing)} ريال وليس صفرًا.\n\nإقفالها يمنع قيودًا جديدة عليها (تقدر تعيد فتحها). الأفضل تسجيل «إرجاع» للباقي أولًا.\n\nإقفال على أي حال؟`
      : `إقفال «${fund.name}»؟ لا تُسجَّل عليها قيود جديدة، وتبقى بتقريرها. تقدر تعيد فتحها.`))) return;
    setBusy(true);
    const r = await supabase.from("custody_funds").update({ closed_on: close ? today() : null }).eq("id", fund.id).select().maybeSingle();
    setBusy(false);
    if (r.error || !r.data) return flash("err", r.error ? errText(r.error) : "لا تملك صلاحية هذا الإجراء.");
    setFunds((funds || []).map((f) => (f.id === fund.id ? (r.data as CustodyFund) : f)));
    flash("ok", close ? "أُقفلت العهدة ✓" : "أُعيد فتح العهدة ✓");
  }

  if (office && !canView) {
    return <div className="card p-5 text-sm text-muted">دفتر العهد يحتاج صلاحية «الأرقام المالية» — اطلبها من مدير المكتب.</div>;
  }

  const open = (funds || []).filter((f) => !f.closed_on);
  const closed = (funds || []).filter((f) => f.closed_on);

  return (
    <div className="space-y-4">
      {msg && (
        <div className={`fixed bottom-4 inset-x-4 sm:inset-x-auto sm:end-4 z-50 rounded-xl px-4 py-3 text-sm shadow-lg flex items-center gap-3 ${msg.k === "ok" ? "bg-deep text-white" : "bg-late text-white"}`}>
          <span className="flex-1">{msg.m}</span>
          {msg.undo && canUndo && (() => {
            const f = (funds || []).find((x) => x.id === msg.undo!.fund_id);
            return f ? <button type="button" className="underline font-semibold" onClick={() => { const u = msg.undo!; setMsg(null); void reverse(f, u); }}>تراجع</button> : null;
          })()}
        </div>
      )}

      {err && <div className="card p-4 text-sm text-late">{err}</div>}

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm text-muted max-w-2xl">مبلغ يُسلَّم لك على جنب (مثل عهدة صيانة) تصرف منه وتقدّم به تقريرًا مستقلًا. <b className="text-deep">لا يُخصم من إيجارات العقارات ولا يدخل تقرير المالك.</b></p>
        {canReceive && !creating && <button type="button" className="btn btn-gold text-sm" onClick={() => setCreating(true)}>+ عهدة جديدة</button>}
      </div>

      {creating && <NewFundForm props={props} givers={givers} busy={busy} onCancel={() => setCreating(false)}
        onSave={async (f, first) => {
          setBusy(true);
          try {
            const o = office || await getOffice(supabase);
            if (!o) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
            const r = await supabase.from("custody_funds").insert({ ...f, user_id: o.officeId }).select().single();
            if (r.error) throw r.error;
            const fund = r.data as CustodyFund;
            setFunds([fund, ...(funds || [])]);
            setCreating(false); setOpenId(fund.id);
            try {
              const e = await insertEntry(fund, { kind: "in", ...first }, true);
              flash("ok", `أُنشئت العهدة وسُجّل استلام ${sar(Number(e.amount))} ريال · سند ${e.voucher_no}`, e);
            } catch (x) { flash("err", `أُنشئت العهدة، لكن تعذّر تسجيل المبلغ: ${errText(x)} — سجّله بزر «📥 استلام».`); }
          } catch (x) { flash("err", errText(x)); } finally { setBusy(false); }
        }} />}

      {funds === null ? <div className="card p-5 text-sm text-muted">جارٍ التحميل…</div>
        : funds.length === 0 && !creating ? (
          <div className="card p-6 text-sm text-muted leading-relaxed">
            لا عهد بعد. اضغط «+ عهدة جديدة» واكتب اسمها ومن سلّمها والمبلغ — ثم سجّل كل صرف منها، ويطلع لك تقريرها في أي وقت.
          </div>
        ) : null}

      {open.map((f) => <FundCard key={f.id} fund={f} entries={byFund[f.id] || []} props={props} propNames={propNames} issuer={issuer}
        expanded={openId === f.id} onToggle={() => setOpenId(openId === f.id ? null : f.id)} busy={busy}
        canReceive={canReceive} canSpend={canSpend} canUndo={canUndo}
        onEntry={async (row, voucher) => {
          setBusy(true);
          try {
            const e = await insertEntry(f, row, voucher);
            flash("ok", `سُجّل ${KIND_LABEL[e.kind]} ${sar(Number(e.amount))} ريال · سند ${e.voucher_no}`, e);
            return true;
          } catch (x) { flash("err", errText(x)); return false; } finally { setBusy(false); }
        }}
        onReverse={(e) => reverse(f, e)} onClose={(c) => setClosed(f, c)} />)}

      {closed.length > 0 && (
        <div>
          <button type="button" className="text-sm underline text-deep" onClick={() => setShowClosed(!showClosed)}>
            {showClosed ? "إخفاء العهد المقفلة" : `العهد المقفلة (${closed.length})`}
          </button>
          {showClosed && <div className="space-y-3 mt-3">
            {closed.map((f) => <FundCard key={f.id} fund={f} entries={byFund[f.id] || []} props={props} propNames={propNames} issuer={issuer}
              expanded={openId === f.id} onToggle={() => setOpenId(openId === f.id ? null : f.id)} busy={busy}
              canReceive={canReceive} canSpend={false} canUndo={canUndo}
              onEntry={async () => false} onReverse={(e) => reverse(f, e)} onClose={(c) => setClosed(f, c)} />)}
          </div>}
        </div>
      )}
    </div>
  );
}

/* ── بطاقة عهدة ─────────────────────────────────────────────── */
function FundCard({ fund, entries, props, propNames, issuer, expanded, onToggle, busy, canReceive, canSpend, canUndo, onEntry, onReverse, onClose }: {
  fund: CustodyFund; entries: CustodyEntry[]; props: Prop[]; propNames: Record<string, string>; issuer?: Record<string, any>;
  expanded: boolean; onToggle: () => void; busy: boolean; canReceive: boolean; canSpend: boolean; canUndo: boolean;
  onEntry: (row: Partial<CustodyEntry>, voucher: boolean) => Promise<boolean>; onReverse: (e: CustodyEntry) => void; onClose: (close: boolean) => void;
}) {
  const s = useMemo(() => summarize(entries), [entries]);
  const [form, setForm] = useState<CustodyKind | null>(null);
  const [rep, setRep] = useState<{ from: string; to: string } | null>(null);
  const over = s.closing < 0;
  const isClosed = !!fund.closed_on;

  function report(from?: string, to?: string) {
    openDoc(custodyReportHTML(fund, entries, issuer || {}, { from: from || null, to: to || null, propNames }));
  }

  return (
    <div className={`card p-4 ${isClosed ? "opacity-80" : ""}`}>
      <button type="button" className="w-full text-start flex items-start justify-between gap-3" onClick={onToggle} aria-expanded={expanded}>
        <div className="min-w-0">
          <div className="font-semibold text-deep">🧰 {fund.name}{isClosed && <span className="ms-2 text-[11px] font-normal text-muted border border-line rounded-full px-2 py-0.5">مقفلة</span>}</div>
          <div className="text-xs text-muted mt-0.5">
            {fund.giver ? `سلّمها: ${fund.giver}` : "—"}{fund.property_id && propNames[fund.property_id] ? ` · ${propNames[fund.property_id]}` : ""}
            {` · المستلم ${sar(s.received)} · المصروف ${sar(s.spent)}`}{s.returned ? ` · المُرجَع ${sar(s.returned)}` : ""}
          </div>
        </div>
        <div className="text-end shrink-0">
          <div dir="ltr" className={`font-display font-bold text-lg tabular-nums ${over ? "text-late" : "text-deep"}`}>{over ? "−" : ""}{sar(Math.abs(s.closing))}</div>
          <div className="text-[11px] text-muted">{over ? "تجاوز العهدة" : "الباقي (ريال)"}</div>
        </div>
      </button>

      {over && expanded && (
        <p className="mt-2 text-[12px] rounded-lg border border-[#EAD9A8] bg-[#FDF6E3] text-[#7a5c12] p-2.5 leading-relaxed">
          صُرف أكثر من المستلم بـ{sar(Math.abs(s.closing))} ريال — يعني المكتب دفع الفرق.
          {canReceive && !isClosed ? <> سجّل <button type="button" className="underline font-semibold" onClick={() => setForm("in")}>استلامًا إضافيًا</button> إن سلّمك المبلغ، أو اعكس آخر صرف إن كان خطأ.</> : null}
        </p>
      )}

      {expanded && (
        <div className="mt-3 pt-3 border-t border-line space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {!isClosed && canSpend && <button type="button" className="btn btn-gold text-xs" onClick={() => setForm("spend")}>💸 صرف من العهدة</button>}
            {!isClosed && canReceive && <button type="button" className="btn btn-ghost text-xs" onClick={() => setForm("in")}>📥 استلام إضافي</button>}
            {!isClosed && canReceive && s.closing > 0 && <button type="button" className="btn btn-ghost text-xs" onClick={() => setForm("return")}>↩️ إرجاع الباقي</button>}
            <button type="button" className="btn btn-ghost text-xs" onClick={() => report()}>📄 تقرير العهدة</button>
            <button type="button" className="btn btn-ghost text-xs" onClick={() => setRep(rep ? null : { from: today().slice(0, 8) + "01", to: today() })}>📅 تقرير لفترة</button>
            {canReceive && <button type="button" className="btn btn-ghost text-xs" disabled={busy} onClick={() => onClose(!isClosed)}>{isClosed ? "🔓 إعادة فتح" : "🔒 إقفال"}</button>}
          </div>

          {rep && (
            <div className="rounded-xl border border-line bg-paper p-3 grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end text-sm">
              <label className="block"><span className="text-xs">من</span><DateField value={rep.from} onChange={(v) => setRep({ ...rep, from: v })} /></label>
              <label className="block"><span className="text-xs">إلى</span><DateField value={rep.to} onChange={(v) => setRep({ ...rep, to: v })} /></label>
              <button type="button" className="btn btn-gold text-xs" disabled={!rep.from || !rep.to || rep.from > rep.to} onClick={() => report(rep.from, rep.to)}>فتح التقرير</button>
            </div>
          )}

          {form && <EntryForm kind={form} fund={fund} props={props} remaining={s.closing} busy={busy} onCancel={() => setForm(null)}
            onSave={async (row) => { if (await onEntry(row, row.kind !== "spend")) setForm(null); }} />}

          {s.lines.length === 0 ? <p className="text-xs text-muted">لا حركات بعد.</p> : (
            <div className="space-y-1">
              {[...s.lines].reverse().map((l) => {
                const rev = Number(l.amount) < 0;
                return (
                  <div key={l.id} className={`flex items-start justify-between gap-2 text-xs border-t border-dashed border-line pt-1.5 ${rev || l.reversed ? "text-muted" : ""}`}>
                    <div className="min-w-0">
                      <span dir="ltr" className="font-mono text-muted">{l.voucher_no}</span>{" "}
                      {rev ? "عكس " : ""}{l.kind === "spend" ? <>{catIcon(l.category)} {spendLabel(l)}{l.property_id && propNames[l.property_id] ? ` — ${propNames[l.property_id]}` : ""}</> : KIND_LABEL[l.kind]}
                      {l.vendor ? ` · ${l.vendor}` : ""}{l.invoice_no ? ` · فاتورة ${l.invoice_no}` : ""}{l.kind !== "spend" && l.method ? ` · ${METHOD_LABEL[l.method] || ""}` : ""}
                      {" · "}{arDate(l.entry_on)}{l.reversed && <span className="text-late"> · معكوس</span>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="tabular-nums" dir="ltr">{signed(l.effect)}</span>
                      <span className="tabular-nums text-muted hidden sm:inline" dir="ltr" title="الباقي بعد القيد">= {l.balance < 0 ? "−" : ""}{sar(l.balance)}</span>
                      <button type="button" className="underline text-deep" onClick={() => openDoc(custodyVoucherHTML(l, fund, issuer || {}, { propertyName: l.property_id ? propNames[l.property_id] : null, balanceAfter: l.balance }))}>سند</button>
                      {canUndo && !rev && !l.reversed && <button type="button" className="underline text-late" disabled={busy} onClick={() => onReverse(l)}>عكس</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {fund.note && <p className="text-[11px] text-muted">ملاحظة: {fund.note}</p>}
        </div>
      )}
    </div>
  );
}

/* ── عهدة جديدة: اسمها ومن سلّمها والمبلغ الأول ─────────────── */
function NewFundForm({ props, givers, busy, onCancel, onSave }: {
  props: Prop[]; givers: string[]; busy: boolean; onCancel: () => void;
  onSave: (fund: Partial<CustodyFund>, first: Partial<CustodyEntry>) => void;
}) {
  const [d, setD] = useState({ name: "", giver: "", property_id: "", amount: "", entry_on: today(), method: "transfer", reference: "", note: "" });
  const amt = normAmount(d.amount);
  const bad = !d.name.trim() ? "اكتب اسم العهدة." : validateEntry({ kind: "in", amount: amt, entry_on: d.entry_on }, today());
  return (
    <div className="card p-4 space-y-3">
      <div className="font-semibold text-deep">عهدة جديدة</div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">اسم العهدة</span>
          <input className="fld" maxLength={120} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="عهدة صيانة — عمارة النعيم" /></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">من سلّمها <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <input className="fld" list="wq-custody-givers" maxLength={120} value={d.giver} onChange={(e) => setD({ ...d, giver: e.target.value })} placeholder="المالك أو الجهة" />
          <datalist id="wq-custody-givers">{givers.map((g) => <option key={g} value={g} />)}</datalist></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">العقار <span className="text-muted text-xs font-normal">— اختياري</span></span>
          <select className="fld" value={d.property_id} onChange={(e) => setD({ ...d, property_id: e.target.value })}>
            <option value="">لأكثر من عقار / غير محدد</option>
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="block text-sm font-semibold mb-1">المبلغ المستلم</span>
            <input className="fld tabular-nums" inputMode="decimal" dir="ltr" value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} placeholder="20000" /></label>
          <label className="block"><span className="block text-sm font-semibold mb-1">التاريخ</span>
            <DateField value={d.entry_on} onChange={(v) => setD({ ...d, entry_on: v })} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className="fld" value={d.method} onChange={(e) => setD({ ...d, method: e.target.value })}>
            {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="fld" maxLength={80} value={d.reference} onChange={(e) => setD({ ...d, reference: e.target.value })} placeholder="رقم الحوالة/المرجع" />
        </div>
        <TransferNote value={d.note || ""} max={LEDGER_NOTE_MAX} onChange={(v) => setD((x: any) => ({ ...x, note: v }))}
          refValue={d.reference} onRef={(r) => setD((x: any) => ({ ...x, reference: r }))} placeholder="ملاحظة (اختياري) — الغرض من العهدة، أو الصق رسالة التحويل" ariaLabel="ملاحظة" />
      </div>
      {d.amount && bad && <p className="text-late text-xs">{bad}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" className="btn btn-ghost text-sm" onClick={onCancel} disabled={busy}>إلغاء</button>
        <button type="button" className="btn btn-gold text-sm" disabled={!!bad || busy}
          onClick={() => onSave(
            { name: d.name.trim(), giver: d.giver.trim() || null, property_id: d.property_id || null, note: d.note.trim() || null },
            { amount: Number(amt), entry_on: d.entry_on, method: d.method, reference: d.reference.trim() || null })}>
          {busy ? "…" : "إنشاء العهدة وإصدار سند الاستلام"}
        </button>
      </div>
    </div>
  );
}

/* ── قيد على عهدة: صرف خدمة · استلام إضافي · إرجاع ─────────── */
function EntryForm({ kind, fund, props, remaining, busy, onCancel, onSave }: {
  kind: CustodyKind; fund: CustodyFund; props: Prop[]; remaining: number; busy: boolean; onCancel: () => void;
  onSave: (row: Partial<CustodyEntry>) => void;
}) {
  const [d, setD] = useState({
    amount: kind === "return" && remaining > 0 ? String(remaining) : "", entry_on: today(),
    property_id: fund.property_id || "", unit: "", category: "maintenance", vendor: "", invoice_no: "",
    method: "transfer", reference: "", note: "",
  });
  const amt = normAmount(d.amount);
  const n = Number(amt) || 0;
  const bad = validateEntry({ kind, amount: amt, entry_on: d.entry_on, category: d.category }, today());
  const left = Math.max(remaining, 0);
  const exceeds = (kind === "spend" || kind === "return") && n > 0 && n > left + 0.004;
  const title = kind === "spend" ? "صرف من العهدة" : kind === "in" ? "استلام إضافي للعهدة" : "إرجاع من العهدة";
  return (
    <div className="rounded-xl border border-line bg-paper p-3 space-y-2.5 text-sm">
      <div className="font-semibold text-deep">{title}</div>
      {kind === "spend" && (
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
          {(Object.keys(EXPENSE_CATS) as ExpenseCategory[]).map((k) => (
            <button key={k} type="button" onClick={() => setD({ ...d, category: k })} aria-pressed={d.category === k}
              className={`border-2 rounded-lg py-1.5 text-[.66rem] font-semibold ${d.category === k ? "border-gold bg-[#FBF1DF]" : "border-line bg-white"}`}>
              {EXPENSE_CATS[k].icon}<br />{EXPENSE_CATS[k].label}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="text-xs">المبلغ (ريال)</span>
          <input className="fld tabular-nums" inputMode="decimal" dir="ltr" value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} /></label>
        <label className="block"><span className="text-xs">التاريخ</span><DateField value={d.entry_on} onChange={(v) => setD({ ...d, entry_on: v })} /></label>
      </div>
      {kind === "spend" ? (
        <>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <select className="fld" value={d.property_id} onChange={(e) => setD({ ...d, property_id: e.target.value })}>
              <option value="">العقار — غير محدد</option>
              {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className="fld" maxLength={40} value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })} placeholder="الوحدة" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input className="fld" maxLength={120} value={d.vendor} onChange={(e) => setD({ ...d, vendor: e.target.value })} placeholder="الفني / المورّد" />
            <input className="fld" dir="ltr" maxLength={60} value={d.invoice_no} onChange={(e) => setD({ ...d, invoice_no: e.target.value })} placeholder="رقم الفاتورة" />
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <select className="fld" value={d.method} onChange={(e) => setD({ ...d, method: e.target.value })}>
            {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className="fld" maxLength={80} value={d.reference} onChange={(e) => setD({ ...d, reference: e.target.value })} placeholder="رقم الحوالة/المرجع" />
        </div>
      )}
      <TransferNote value={d.note || ""} max={LEDGER_NOTE_MAX} onChange={(v) => setD((x: any) => ({ ...x, note: v }))}
        refValue={d.reference} onRef={(r) => setD((x: any) => ({ ...x, reference: r }))}
        placeholder={kind === "spend" ? "البيان: تغيير خلاط مطبخ، تنظيف خزان… — أو الصق رسالة التحويل" : "ملاحظة (اختياري) — أو الصق رسالة التحويل"} ariaLabel="البيان" />

      {kind !== "in" && (
        <p className={`text-[11.5px] leading-relaxed rounded-lg border p-2 ${exceeds ? "border-[#EAD9A8] bg-[#FDF6E3] text-[#7a5c12]" : "border-line bg-white text-muted"}`}>
          الباقي في العهدة: <b className="tabular-nums" dir="ltr">{remaining < 0 ? "−" : ""}{sar(Math.abs(remaining))}</b> ريال
          {n > 0 && !exceeds ? ` — يبقى بعد هذا القيد ${sar(remaining - n)} ريال.` : "."}
          {exceeds && <>
            <br />المبلغ أكبر من الباقي بـ{sar(n - left)} ريال.{kind === "spend" ? " إن سجّلته كما هو يصير الباقي بالسالب (المكتب دفع الفرق)." : ""}
            {left > 0 && <button type="button" className="underline font-semibold ms-1" onClick={() => setD({ ...d, amount: String(left) })}>اجعله {sar(left)}</button>}
          </>}
        </p>
      )}

      {d.amount && bad && <p className="text-late text-xs">{bad}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-gold flex-1 justify-center" disabled={!!bad || busy || (kind === "return" && exceeds)}
          onClick={() => onSave({
            kind, amount: Number(amt), entry_on: d.entry_on, note: d.note.trim() || null,
            ...(kind === "spend"
              ? { property_id: d.property_id || null, unit: d.unit.trim() || null, category: d.category, vendor: d.vendor.trim() || null, invoice_no: d.invoice_no.trim() || null }
              : { method: d.method, reference: d.reference.trim() || null }),
          })}>
          {busy ? "…" : kind === "spend" ? "تسجيل الصرف" : "تسجيل وإصدار السند"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>إلغاء</button>
      </div>
      {kind === "spend" && <p className="text-[11px] text-muted">لا يدخل مصروفات العقار ولا تقرير المالك. السند متاح بعد التسجيل بزر «سند».</p>}
    </div>
  );
}
