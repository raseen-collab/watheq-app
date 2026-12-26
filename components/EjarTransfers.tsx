"use client";
/**
 * ============================================================
 * وثيق — «📩 تحويلات إيجار» (v140 — 16 ديسمبر 2026، طلب مكتب الأولى)
 *
 * ١) «رسالة إيجار»: يلصق المكتب رسالة منصة إيجار ← نقرأ المبلغ ورقم العقد والتاريخ ← نجد الوحدة
 *    برقم العقد ← «تسجيل الدفعة» يفتح نافذة التسجيل المعتادة (طريقة «منصة إيجار» وتاريخ السداد
 *    في إيجار) ← بعد الحفظ تُحفظ متابعة «بانتظار وصولها للبنك».
 *    وإن كانت الدفعة مسجّلة من قبل (نفس المبلغ ±5 أيام) يُعرض ربطها بدل تسجيل ثانٍ.
 * ٢) «رسالة البنك»: يلصق الحوالة الواردة ← نقترح ما ينتظر بنفس المبلغ (أو مجموع دفعات) ← «وصلت».
 * ٣) القائمة: ما ينتظر البنك، وما تأخّر أكثر من 20 يومًا (بالأحمر)، وما وصل مؤخرًا — وكل إجراء له «تراجع».
 *
 * متابعة فقط: لا تغيّر دفعة ولا رقمًا ماليًّا. الدفعة نفسها تُسجَّل بالدالة المعتادة.
 * ============================================================
 */
import { unitTitle } from "@/lib/domain";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sar, today, daysAr } from "@/lib/utils";
import { arDate } from "@/lib/documents";
import DateField from "@/components/DateField";
import { friendlyError, systemGap } from "@/lib/friendlyError";
import { normContractNo } from "@/lib/ejar";
import { parseEjarSms, parseBankSms, matchBank, isOverdue, daysBetween, EJAR_LATE_DAYS, type PendingTransfer } from "@/lib/ejar-sms";

export type EjarTenant = { id: string; name: string; unit: string | null; contract_no?: string | null; status?: string | null };
export type EjarProperty = { id: string; name: string; tenants: EjarTenant[] };
export type EjarDraft = { userId: string; propertyId: string; tenantId: string; contractNo: string | null; smsName: string | null; amount: number; paidOn: string; sms: string };
export type EjarRow = {
  id: string; property_id: string; tenant_id: string | null; payment_id: string | null; contract_no: string | null; sms_name: string | null;
  amount: number; ejar_paid_on: string; status: "pending" | "received" | "cancelled"; bank_received_on: string | null; created_at: string; status_at: string | null;
  /** نص رسالة البنك المحفوظ عند «وصلت» — يُعاد كما كان عند «تراجع» */
  bank_sms?: string | null;
};

/** يحفظ متابعة «بانتظار البنك» بعد تسجيل الدفعة — تستدعيه نافذة العقار بعد نجاح الحفظ */
export async function saveEjarTransfer(db: any, d: EjarDraft, paymentId: string | null): Promise<string | null> {
  const { error } = await db.from("ejar_transfers").insert({
    user_id: d.userId, property_id: d.propertyId, tenant_id: d.tenantId, payment_id: paymentId,
    contract_no: d.contractNo, sms_name: d.smsName ? d.smsName.slice(0, 120) : null, amount: d.amount, ejar_paid_on: d.paidOn,
    ejar_sms: d.sms ? d.sms.slice(0, 2000) : null, status: "pending",
  });
  if (!error) return null;
  const m = String(error.message || "");
  return /does not exist|schema cache|Could not find/i.test(m) ? systemGap("EjarTransfers:save", m)
    : /ejar_transfers_payment_once|duplicate key/i.test(m) ? "هذه الدفعة مربوطة برسالة إيجار من قبل."
    : friendlyError(m);
}

type Props = {
  db: any;
  officeUserId: string | null;
  unitWord: string;
  properties: EjarProperty[];
  canAct: boolean;
  onClose: () => void;
  /** يفتح نافذة التسجيل المعتادة بالمبلغ والتاريخ وطريقة «منصة إيجار» */
  onRecord: (propertyId: string, tenantId: string, draft: EjarDraft) => void;
  notify: (k: "ok" | "err", m: string, undo?: () => void) => void;
  /** يُستدعى بعد أي تغيير ليتحدّث العدّاد في رأس الصفحة */
  onChanged?: () => void;
};

export default function EjarTransfers({ db, officeUserId, unitWord, properties, canAct, onClose, onRecord, notify, onChanged }: Props) {
  const [tab, setTab] = useState<"ejar" | "bank" | "list">("ejar");
  const [rows, setRows] = useState<EjarRow[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  /* الدفعات المربوطة التي عُكست بعد ربطها — تُعلَّم ليلغي المكتب متابعتها */
  const [reversed, setReversed] = useState<Set<string>>(new Set());
  const day = today();

  const units = useMemo(() => properties.flatMap((p) => p.tenants.map((t) => ({ p, t }))), [properties]);
  const unitOf = useCallback((tenantId: string | null) => units.find((u) => u.t.id === tenantId) || null, [units]);
  const label = (r: { tenant_id: string | null; sms_name?: string | null }) => {
    const u = unitOf(r.tenant_id);
    /* (17 ديسمبر 2026) الاسم المحفوظ لحظة التسجيل أولًا: إن أُعيد تأجير الوحدة بعدها فصفّها
       يحمل اسم الجديد — وتحويل السابق المنتظر لا يُنسب له */
    return u ? `${r.sms_name || u.t.name} — ${unitTitle(unitWord, u.t.unit, "plain")} — ${u.p.name}` : (r.sms_name || "—");
  };

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data, error } = await db.from("ejar_transfers")
      .select("id, property_id, tenant_id, payment_id, contract_no, sms_name, amount, ejar_paid_on, status, bank_received_on, bank_sms, created_at, status_at")
      .neq("status", "cancelled").order("ejar_paid_on", { ascending: true }).limit(500);
    if (error) { setLoadErr(/does not exist|schema cache|Could not find/i.test(String(error.message)) ? systemGap("EjarTransfers:load", error.message) : friendlyError(error.message)); setRows([]); return; }
    setLoadErr(null);
    const payIds = ((data || []) as EjarRow[]).filter((r) => r.status === "pending" && r.payment_id).map((r) => r.payment_id as string);
    if (payIds.length) {
      const { data: rv } = await db.from("payments").select("reverses").in("reverses", payIds).limit(500);
      setReversed(new Set((rv || []).map((x: any) => x.reverses).filter(Boolean)));
    } else setReversed(new Set());
    setRows(((data || []) as EjarRow[]).filter((r) => r.status === "pending" || String(r.status_at || r.created_at) >= since)
      .map((r) => ({ ...r, amount: Number(r.amount) })));
  }, [db]);
  useEffect(() => { void load(); }, [load]);

  const pending = useMemo(() => (rows || []).filter((r) => r.status === "pending"), [rows]);
  const received = useMemo(() => (rows || []).filter((r) => r.status === "received").sort((a, b) => String(b.status_at).localeCompare(String(a.status_at))).slice(0, 15), [rows]);
  const overdue = pending.filter((r) => isOverdue(r, day));

  async function setStatus(ids: string[], status: EjarRow["status"], bank?: { on: string; sms?: string | null }, quiet = false): Promise<boolean> {
    const patch: any = { status, bank_received_on: status === "received" ? bank?.on || day : null, bank_sms: status === "received" ? (bank?.sms || null) : null };
    const { error } = await db.from("ejar_transfers").update(patch).in("id", ids);
    if (error) { notify("err", /not authorized|permission|policy/i.test(String(error.message)) ? "هذا الإجراء يحتاج صلاحية «تسجيل الدفعات» — اطلبه من صاحب المكتب." : friendlyError(error.message)); return false; }
    await load(); onChanged?.();
    if (!quiet) {
      const prev = (rows || []).filter((r) => ids.includes(r.id));
      const undo = () => { void (async () => {
        for (const r of prev) await db.from("ejar_transfers").update({ status: r.status, bank_received_on: r.bank_received_on, bank_sms: r.bank_sms ?? null }).eq("id", r.id);
        await load(); onChanged?.();
      })(); };
      notify("ok", status === "received" ? `✓ وصلت ${ids.length > 1 ? `${ids.length} تحويلات` : "الحوالة"} — ${sar(prev.reduce((s, r) => s + r.amount, 0))} ريال`
        : status === "cancelled" ? "أُلغيت متابعة التحويل — الدفعة نفسها كما هي" : "رجعت «بانتظار البنك»", undo);
    }
    return true;
  }

  return (
    <div data-wq-modal className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl p-5 sm:p-6 max-h-[92vh] overflow-auto" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="تحويلات منصة إيجار">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-deep text-xl">📩 تحويلات منصة إيجار</h2>
            <p className="text-sm text-muted mt-1">الصق رسالة إيجار لتسجيل الدفعة، ثم رسالة البنك لما توصل الحوالة — ونطابقها لك.</p>
          </div>
          <button className="btn btn-ghost text-xs shrink-0" onClick={onClose}>إغلاق</button>
        </div>

        <div className="flex gap-1.5 mt-4 mb-4 flex-wrap" role="tablist">
          {([["ejar", "١. رسالة إيجار"], ["bank", "٢. رسالة البنك"], ["list", `بانتظار البنك${pending.length ? ` (${pending.length})` : ""}`]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k}
              className={`px-3 py-1.5 rounded-full text-sm border ${tab === k ? "bg-deep text-white border-deep" : "bg-white border-line text-ink"} ${k === "list" && overdue.length ? "!border-late" : ""}`}
              onClick={() => setTab(k)}>{l}{k === "list" && overdue.length ? <span className="text-late font-bold"> · {overdue.length} تأخّرت</span> : null}</button>
          ))}
        </div>

        {loadErr && <div className="mb-3 text-sm bg-[#FBE9E7] border border-[#F5C6C2] text-[#8F2B26] rounded-xl px-3 py-2">{loadErr}</div>}
        {!canAct && <div className="mb-3 text-sm bg-paper border border-line rounded-xl px-3 py-2">للاطلاع فقط — تسجيل الدفعات ومطابقتها يحتاج صلاحية «تسجيل الدفعات».</div>}

        {tab === "ejar" && <EjarStep db={db} officeUserId={officeUserId} units={units} unitWord={unitWord} rows={rows || []} canAct={canAct}
          onRecord={(pid, tid, d) => { onRecord(pid, tid, d); }}
          onLinked={async (msg) => { await load(); onChanged?.(); notify("ok", msg); setTab("list"); }}
          notify={notify} />}
        {tab === "bank" && <BankStep pending={pending} label={label} canAct={canAct} day={day}
          onConfirm={async (ids, on, sms) => { if (await setStatus(ids, "received", { on, sms })) setTab("list"); }} />}
        {tab === "list" && (
          <div>
            {rows === null ? <p className="text-sm text-muted">...</p> : !pending.length && !received.length ? (
              <p className="text-sm text-muted">لا شيء ينتظر البنك. الصق رسالة إيجار من «١. رسالة إيجار» عند وصولها.</p>
            ) : null}
            {pending.length > 0 && <>
              <h3 className="font-semibold text-deep mb-2">بانتظار وصولها للبنك ({pending.length}) — {sar(pending.reduce((s, r) => s + r.amount, 0))} ريال</h3>
              <ul className="space-y-2 mb-5">
                {pending.map((r) => {
                  const late = isOverdue(r, day), wait = Math.max(0, daysBetween(r.ejar_paid_on, day));
                  return (
                    <li key={r.id} className={`border rounded-xl px-3 py-2.5 ${late ? "border-late bg-[#FFF5F4]" : "border-line"}`}>
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-ink break-words">{label(r)}</div>
                          <div className="text-xs text-muted mt-0.5">سُدّدت في إيجار {arDate(r.ejar_paid_on)} · {wait === 0 ? "اليوم" : `منذ ${daysAr(wait)}`}{r.contract_no ? ` · عقد ${r.contract_no}` : ""}</div>
                          {late && <div className="text-xs text-late font-semibold mt-1">تأخّر وصولها أكثر من {EJAR_LATE_DAYS} يومًا — راجع منصة إيجار أو البنك.</div>}
                          {!r.payment_id && <div className="text-xs text-[#9A5B00] mt-1">بلا دفعة مربوطة — تأكد أنها مسجّلة في الوحدة.</div>}
                          {r.payment_id && reversed.has(r.payment_id) && <div className="text-xs text-late font-semibold mt-1">الدفعة المربوطة عُكست — إن كانت الرسالة خطأ فألغِ المتابعة.</div>}
                        </div>
                        <div className="text-sm font-bold tabular-nums shrink-0">{sar(r.amount)}</div>
                      </div>
                      {canAct && <div className="flex gap-2 mt-2 flex-wrap">
                        <button className="btn btn-ghost text-xs" onClick={() => void setStatus([r.id], "received", { on: day })}>✓ وصلت اليوم</button>
                        <button className="btn btn-ghost text-xs" onClick={() => setTab("bank")}>مطابقة برسالة البنك</button>
                        <button className="btn btn-ghost text-xs text-late" onClick={() => void setStatus([r.id], "cancelled")}>إلغاء المتابعة</button>
                      </div>}
                    </li>
                  );
                })}
              </ul>
            </>}
            {received.length > 0 && <>
              <h3 className="font-semibold text-deep mb-2">وصلت مؤخرًا</h3>
              <ul className="space-y-1.5">
                {received.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 text-sm border-b border-line/60 pb-1.5 flex-wrap">
                    <span className="min-w-0 break-words">✅ {label(r)} <span className="text-muted text-xs">· إيجار {arDate(r.ejar_paid_on)} ← البنك {r.bank_received_on ? arDate(r.bank_received_on) : "—"}</span></span>
                    <span className="flex items-center gap-2 shrink-0"><b className="tabular-nums">{sar(r.amount)}</b>
                      {canAct && <button className="text-xs text-muted underline" onClick={() => void setStatus([r.id], "pending")}>تراجع</button>}</span>
                  </li>
                ))}
              </ul>
            </>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── ١. رسالة إيجار ── */
function EjarStep({ db, officeUserId, units, unitWord, rows, canAct, onRecord, onLinked, notify }: {
  db: any; officeUserId: string | null; units: { p: EjarProperty; t: EjarTenant }[]; unitWord: string; rows: EjarRow[]; canAct: boolean;
  onRecord: (propertyId: string, tenantId: string, d: EjarDraft) => void; onLinked: (msg: string) => Promise<void>;
  notify: (k: "ok" | "err", m: string) => void;
}) {
  const [sms, setSms] = useState("");
  const parsed = useMemo(() => (sms.trim() ? parseEjarSms(sms) : null), [sms]);
  const [amount, setAmount] = useState(""); const [paidOn, setPaidOn] = useState(""); const [contract, setContract] = useState("");
  const [pick, setPick] = useState<string>("");          // وحدة يختارها المكتب إن لم يُعرف رقم العقد
  const [existing, setExisting] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {   // تعبئة الحقول من الرسالة — قابلة للتصحيح
    if (!parsed) return;
    setAmount(parsed.amount ? String(parsed.amount) : ""); setPaidOn(parsed.paidOn || ""); setContract(parsed.contractNo || ""); setPick("");
  }, [parsed]);

  const cno = normContractNo(contract);
  const matches = useMemo(() => (cno ? units.filter((u) => normContractNo(u.t.contract_no) === cno) : []), [units, cno]);
  const chosen = matches.length === 1 ? matches[0] : units.find((u) => u.t.id === pick) || null;
  const amt = Number(String(amount).replace(/[^\d.]/g, "")) || 0;
  const futureDate = !!paidOn && paidOn > today();
  const dupRow = chosen && amt && paidOn ? rows.find((r) => r.tenant_id === chosen.t.id && Math.abs(r.amount - amt) < 0.01 && r.ejar_paid_on === paidOn) : null;

  /* دفعة مسجّلة من قبل لنفس الوحدة: نفس المبلغ، ±5 أيام، غير معكوسة ولا مربوطة */
  useEffect(() => {
    setExisting(null);
    if (!chosen || !amt || !paidOn) return;
    let live = true;
    void (async () => {
      const d = new Date(paidOn + "T12:00:00Z"), from = new Date(d), to = new Date(d);
      from.setUTCDate(from.getUTCDate() - 5); to.setUTCDate(to.getUTCDate() + 5);
      const { data } = await db.from("payments").select("id, amount, paid_on, method, receipt_no, reverses")
        .eq("tenant_id", chosen.t.id).gte("paid_on", from.toISOString().slice(0, 10)).lte("paid_on", to.toISOString().slice(0, 10)).limit(30);
      const { data: rev } = await db.from("payments").select("reverses").eq("tenant_id", chosen.t.id).not("reverses", "is", null).limit(200);
      const reversed = new Set((rev || []).map((x: any) => x.reverses));
      const linked = new Set(rows.map((r) => r.payment_id).filter(Boolean));
      if (live) setExisting((data || []).filter((x: any) => Number(x.amount) > 0 && !x.reverses && !reversed.has(x.id) && !linked.has(x.id) && Math.abs(Number(x.amount) - amt) < 0.01));
    })();
    return () => { live = false; };
  }, [db, chosen, amt, paidOn, rows]);

  const draft = (): EjarDraft | null => chosen && officeUserId && amt > 0 && paidOn ? {
    userId: officeUserId, propertyId: chosen.p.id, tenantId: chosen.t.id, contractNo: cno, smsName: parsed?.tenantName || chosen.t.name || null,
    amount: amt, paidOn, sms: sms.trim(),
  } : null;

  async function link(paymentId: string) {
    const d = draft(); if (!d) return;
    setBusy(true);
    const err = await saveEjarTransfer(db, d, paymentId);
    setBusy(false);
    if (err) return notify("err", err);
    setSms("");
    await onLinked("رُبطت الدفعة المسجّلة برسالة إيجار — صارت «بانتظار البنك».");
  }

  return (
    <div>
      <label className="block text-sm font-semibold mb-1" htmlFor="ejar-sms">الصق رسالة منصة إيجار</label>
      <textarea id="ejar-sms" className="fld min-h-[110px] text-sm leading-relaxed" dir="rtl" value={sms} onChange={(e) => setSms(e.target.value)}
        placeholder="نفيدك بسداد المستأجر … مبلغ بقيمة 3,333.00 ريال للعقد رقم … في 13/12/26" />

      {parsed && (
        <div className="mt-4 space-y-3">
          {!parsed.isEjar && <div className="text-sm bg-[#FFF6E5] border border-[#F2D49B] rounded-xl px-3 py-2">ما تبدو رسالة منصة إيجار — تأكد أنك لصقت الرسالة الصحيحة. (رسالة البنك مكانها «٢. رسالة البنك».)</div>}
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block text-sm"><span className="block font-semibold mb-1">المبلغ (ريال)</span>
              <input className="fld tabular-nums" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="block text-sm"><span className="block font-semibold mb-1">تاريخ السداد في إيجار</span>
              <DateField value={paidOn} onChange={(v) => setPaidOn(v)} /></label>
            <label className="block text-sm"><span className="block font-semibold mb-1">رقم العقد</span>
              <input className="fld tabular-nums" dir="ltr" value={contract} onChange={(e) => setContract(e.target.value)} /></label>
          </div>
          {parsed.tenantName && <p className="text-xs text-muted">الاسم في الرسالة: {parsed.tenantName}</p>}
          {futureDate && <p className="text-sm text-late">التاريخ بعد اليوم — راجعه (الرسالة تكتبه يوم/شهر/سنة).</p>}

          {matches.length === 1 && chosen ? (
            <div className="text-sm bg-[#E7F3EC] border border-[#BFE0CB] rounded-xl px-3 py-2">✓ الوحدة: <b>{chosen.t.name}</b> — {unitTitle(unitWord, chosen.t.unit, "plain")} — {chosen.p.name}</div>
          ) : (
            <div className="text-sm bg-paper border border-line rounded-xl px-3 py-2 space-y-2">
              <div>{matches.length > 1 ? `رقم العقد هذا مكتوب في ${matches.length} وحدات — اختر الوحدة:` : cno ? "ما لقيت وحدة برقم العقد هذا. اختر الوحدة، واكتب رقم العقد في بياناتها (⋯ ← «تعديل البيانات») حتى تُعرف تلقائيًّا المرة الجاية:" : "اختر الوحدة:"}</div>
              <select className="fld" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">— اختر —</option>
                {(matches.length > 1 ? matches : units).filter((u) => String(u.t.name || "").trim()).map((u) => (
                  <option key={u.t.id} value={u.t.id}>{u.t.name} — {unitTitle(unitWord, u.t.unit, "plain")} — {u.p.name}</option>
                ))}
              </select>
            </div>
          )}

          {dupRow && <div className="text-sm bg-[#FFF6E5] border border-[#F2D49B] rounded-xl px-3 py-2">هذه الرسالة مسجّلة من قبل ({dupRow.status === "received" ? "وصلت للبنك" : "بانتظار البنك"}) — لا حاجة لتسجيلها مرة ثانية.</div>}

          {canAct && chosen && amt > 0 && paidOn && !dupRow && (
            <div className="space-y-2">
              {existing && existing.length > 0 && (
                <div className="text-sm bg-[#FFF6E5] border border-[#F2D49B] rounded-xl px-3 py-2 space-y-2">
                  <div>لقيت دفعة مسجّلة بنفس المبلغ قريبة من هذا التاريخ — غالبًا هي نفسها:</div>
                  {existing.map((x: any) => (
                    <div key={x.id} className="flex items-center justify-between gap-2 flex-wrap">
                      <span>{sar(Number(x.amount))} ريال · {arDate(x.paid_on)}{x.receipt_no ? ` · ${x.receipt_no}` : ""}</span>
                      <button className="btn btn-gold text-xs" disabled={busy} onClick={() => void link(x.id)}>اربطها بالرسالة</button>
                    </div>
                  ))}
                </div>
              )}
              <button className={`btn ${existing && existing.length ? "btn-ghost" : "btn-gold"} w-full justify-center`} disabled={busy || futureDate}
                onClick={() => { const d = draft(); if (d) onRecord(d.propertyId, d.tenantId, d); }}>
                💰 تسجيل الدفعة ({sar(amt)} ريال — منصة إيجار){existing && existing.length ? " كدفعة جديدة" : ""}
              </button>
              <p className="text-xs text-muted">تنفتح نافذة التسجيل المعتادة بالمبلغ والتاريخ. بعد الحفظ تظهر في «بانتظار البنك» حتى تلصق رسالة البنك.</p>
            </div>
          )}
          {!officeUserId && <p className="text-sm text-late">تعذّر تحديد المكتب — حدّث الصفحة.</p>}
        </div>
      )}
    </div>
  );
}

/* ── ٢. رسالة البنك ── */
function BankStep({ pending, label, canAct, day, onConfirm }: {
  pending: EjarRow[]; label: (r: EjarRow) => string; canAct: boolean; day: string;
  onConfirm: (ids: string[], on: string, sms: string) => Promise<void>;
}) {
  const [sms, setSms] = useState("");
  const parsed = useMemo(() => (sms.trim() ? parseBankSms(sms) : null), [sms]);
  const [amount, setAmount] = useState(""); const [on, setOn] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => { if (!parsed) return; setAmount(parsed.amount ? String(parsed.amount) : ""); setOn(parsed.receivedOn || day); }, [parsed, day]);
  const amt = Number(String(amount).replace(/[^\d.]/g, "")) || 0;
  const pool: PendingTransfer[] = useMemo(() => pending.map((r) => ({ id: r.id, amount: r.amount, ejar_paid_on: r.ejar_paid_on })), [pending]);
  const m = useMemo(() => (amt > 0 ? matchBank({ amount: amt, receivedOn: on || null }, pool) : { exact: [], combos: [] }), [amt, on, pool]);
  /* الاقتراح الافتراضي: أقدم دفعة بالمبلغ نفسه، وإلا أول مجموعة */
  useEffect(() => { setSel(m.exact.length ? [m.exact[0].id] : m.combos.length ? m.combos[0].map((x) => x.id) : []); }, [m]);
  const byId = new Map(pending.map((r) => [r.id, r]));
  const selSum = sel.reduce((s, id) => s + (byId.get(id)?.amount || 0), 0);
  const balanced = amt > 0 && Math.abs(selSum - amt) < 0.01;
  const toggle = (id: string) => setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const badDate = !!on && (on > day || sel.some((id) => (byId.get(id)?.ejar_paid_on || "") > on));

  return (
    <div>
      <label className="block text-sm font-semibold mb-1" htmlFor="bank-sms">الصق رسالة البنك (الحوالة الواردة)</label>
      <textarea id="bank-sms" className="fld min-h-[110px] text-sm leading-relaxed" dir="rtl" value={sms} onChange={(e) => setSms(e.target.value)}
        placeholder="حوالة واردة محلية / مبلغ SAR 3333 / مرسل من منصة ايجار / في 16/12/26" />
      {parsed && (
        <div className="mt-4 space-y-3">
          {!parsed.fromEjar && <div className="text-sm bg-[#FFF6E5] border border-[#F2D49B] rounded-xl px-3 py-2">الرسالة ما تذكر «منصة إيجار» — إن كانت حوالة مباشرة من المستأجر فسجّلها دفعة عادية بـ«💰 تسجيل دفعة» على الوحدة.</div>}
          {parsed.amount !== null && !parsed.incoming && <div className="text-sm bg-[#FFF6E5] border border-[#F2D49B] rounded-xl px-3 py-2">ما تبدو حوالة واردة — تأكد من الرسالة.</div>}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm"><span className="block font-semibold mb-1">المبلغ الواصل (ريال)</span>
              <input className="fld tabular-nums" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="block text-sm"><span className="block font-semibold mb-1">تاريخ الوصول</span>
              <DateField value={on} onChange={(v) => setOn(v)} /></label>
          </div>
          {!pending.length ? <p className="text-sm text-muted">لا تحويلات بانتظار البنك. الصق رسالة إيجار أولًا من «١. رسالة إيجار».</p> : (
            <>
              <div className="text-sm font-semibold">{m.exact.length ? (m.exact.length > 1 ? `${m.exact.length} تحويلات بنفس المبلغ — اخترنا الأقدم، غيّر إن لزم:` : "المطابقة:")
                : m.combos.length ? "ما فيه تحويل بنفس المبلغ، لكن هذه مجموعها يساوي الحوالة:" : "ما لقيت تحويلًا بهذا المبلغ — اختر يدويًّا إن كانت تخص أكثر من دفعة:"}</div>
              <ul className="space-y-1.5">
                {pending.slice().sort((a, b) => Number(sel.includes(b.id)) - Number(sel.includes(a.id)) || a.ejar_paid_on.localeCompare(b.ejar_paid_on)).map((r) => (
                  <li key={r.id}>
                    <label className={`flex items-start gap-2 border rounded-xl px-3 py-2 cursor-pointer ${sel.includes(r.id) ? "border-deep bg-[#F2FAF5]" : "border-line"}`}>
                      <input type="checkbox" className="mt-1 w-4 h-4" checked={sel.includes(r.id)} onChange={() => toggle(r.id)} />
                      <span className="min-w-0 flex-1 text-sm"><span className="break-words">{label(r)}</span>
                        <span className="block text-xs text-muted">إيجار {arDate(r.ejar_paid_on)}{isOverdue(r, day) ? " · تأخّرت" : ""}</span></span>
                      <b className="tabular-nums text-sm shrink-0">{sar(r.amount)}</b>
                    </label>
                  </li>
                ))}
              </ul>
              <div className={`text-sm ${balanced ? "text-[#1B6B3A]" : "text-[#9A5B00]"}`}>المختار: {sar(selSum)} ريال {amt > 0 ? (balanced ? "— يساوي الحوالة ✓" : `— الحوالة ${sar(amt)} (الفرق ${sar(Math.abs(amt - selSum))})`) : ""}</div>
              {badDate && <p className="text-sm text-late">تاريخ الوصول بعد اليوم أو قبل سداد إحدى الدفعات في إيجار — راجعه.</p>}
              {canAct && <button className="btn btn-gold w-full justify-center" disabled={!sel.length || !on || badDate}
                onClick={() => void onConfirm(sel, on, sms.trim())}>
                ✓ وصلت للبنك ({sel.length === 1 ? "تحويل واحد" : `${sel.length} تحويلات`}){!balanced && amt > 0 ? " — رغم الفرق" : ""}
              </button>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
