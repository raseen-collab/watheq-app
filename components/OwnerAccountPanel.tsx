"use client";
// ============================================================
// وثيق — «التسوية مع المالك» (v121): الرصيد المرحَّل + حركة الفترة − التحويلات = الرصيد الختامي.
// التحويل قيد لا يُعدَّل ولا يُحذف: الخطأ يُصحَّح بـ«عكس» يصدر له سند مستقل.
// ============================================================
import { useState } from "react";
import { officeId } from "@/lib/office";
import { openDoc, ownerTransferVoucherHTML, type OwnerAccountBlock } from "@/lib/documents";
import { ownerKeyOf, type OwnerOpening, type OwnerTransfer } from "@/lib/owner-account";
import { friendlyError } from "@/lib/friendlyError";
import { TransferNote, LEDGER_NOTE_MAX } from "@/components/TransferNote";
import { today } from "@/lib/utils";
import { wqConfirm } from "@/lib/confirm";

const sar = (n: number) => (Math.round(Math.abs(n) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHOD: Record<string, string> = { transfer: "حوالة", cash: "نقدًا", cheque: "شيك", other: "أخرى" };

export function ownerAccountError(e: unknown): string {
  const m = String((e as any)?.message ?? e ?? "");
  if (/owner_transfers_one_reversal/.test(m)) return "عُكس هذا التحويل من قبل.";
  if (/row-level security|permission denied/i.test(m)) return "لا تملك صلاحية هذا الإجراء — اطلبها من مدير المكتب.";
  if (/owner_transfers_sign|numeric field overflow/.test(m)) return "المبلغ غير صحيح.";
  return friendlyError(m);
}

export type AccountState = { block?: OwnerAccountBlock; notice?: string; opening?: OwnerOpening | null; transfers?: OwnerTransfer[]; error?: string };

export default function OwnerAccountPanel({ supabase, owner, issuer, state, loading, onRefresh }: {
  supabase: any; owner: string; issuer?: any; state: AccountState | null; loading: boolean; onRefresh: () => void;
}) {
  const [form, setForm] = useState<null | "to_owner" | "from_owner" | "opening">(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState("transfer");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [side, setSide] = useState<"owner" | "office">("owner");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const key = ownerKeyOf(owner);
  const all = state?.transfers || [];
  const reversed = new Set(all.filter((x) => x.reverses).map((x) => x.reverses as string));

  function openForm(f: "to_owner" | "from_owner" | "opening") {
    setErr(null); setForm(f); setNote(""); setReference("");
    if (f === "opening") {
      const o = state?.opening;
      setDate(o?.as_of || today()); setAmount(o ? String(Math.abs(Number(o.amount))) : "0");
      setSide(o && Number(o.amount) < 0 ? "office" : "owner"); setNote(o?.note || "");
    } else { setDate(today()); setAmount(""); setMethod("transfer"); }
  }

  const amt = Number(amount);
  const amtOk = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && amt < 1e10 && (form === "opening" ? amt >= 0 : amt > 0);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today();

  async function save() {
    if (!form || !amtOk || !dateOk || busy) return;
    setBusy(true); setErr(null);
    const uid = await officeId(supabase);
    if (!uid) { setBusy(false); setErr("تعذّر تحديد المكتب — أعد تحميل الصفحة."); return; }
    let error: any = null; let row: any = null;
    if (form === "opening") {
      const payload = { as_of: date, amount: side === "owner" ? amt : -amt, note: note.trim() || null };
      const r = state?.opening
        ? await supabase.from("owner_opening_balances").update(payload).eq("id", state.opening.id).select().maybeSingle()
        : await supabase.from("owner_opening_balances").insert({ ...payload, user_id: uid, owner_key: key }).select().maybeSingle();
      error = r.error;
      if (!error && !r.data) error = { message: "permission denied" };
    } else {
      const r = await supabase.from("owner_transfers").insert({
        user_id: uid, owner_key: key, direction: form, amount: amt, transferred_on: date,
        method, reference: reference.trim().slice(0, 80) || null, note: note.trim().slice(0, 300) || null,
      }).select().single();
      error = r.error; row = r.data;
    }
    setBusy(false);
    if (error) { setErr(ownerAccountError(error)); return; }
    setForm(null);
    if (row) openDoc(ownerTransferVoucherHTML(row, owner, issuer || {}));
    onRefresh();
  }

  async function reverse(t: OwnerTransfer) {
    if (busy) return;
    if (!(await wqConfirm(`التراجع عن ${t.voucher_no || "القيد"} (${sar(t.amount)} ريال)؟\n\nيصدر سند عكس بتاريخ اليوم، ويبقى الأصل في السجل.`))) return;
    setBusy(true); setErr(null);
    /* الحارس في القاعدة ينسخ المالك والاتجاه والمبلغ (سالبًا) من الأصل */
    const r = await supabase.from("owner_transfers").insert({
      user_id: t.user_id, owner_key: t.owner_key, direction: t.direction, amount: -Math.abs(Number(t.amount)),
      transferred_on: today(), reverses: t.id, note: `عكس ${t.voucher_no || ""}`.trim(),
    }).select().single();
    setBusy(false);
    if (r.error) { setErr(ownerAccountError(r.error)); return; }
    openDoc(ownerTransferVoucherHTML(r.data, owner, issuer || {}));
    onRefresh();
  }

  const b = state?.block;
  const line = (label: string, v: number, strong = false) => (
    <div className={`flex justify-between gap-2 py-1 ${strong ? "font-bold text-deep border-t border-line mt-1 pt-2" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums whitespace-nowrap">{sar(v)} <span className="text-[11px] text-muted">{v >= 0 ? "للمالك" : "على المالك"}</span></span>
    </div>
  );

  return (
    <div className="mt-3 border border-line rounded-xl p-3 bg-paper text-sm">
      {loading && <p className="text-muted text-xs">جارٍ حساب الرصيد…</p>}
      {!loading && state?.error && <p className="text-late text-xs">{state.error}</p>}
      {!loading && state?.notice && <p className="text-[#7a5c12] text-xs leading-relaxed">{state.notice}</p>}
      {!loading && b && (
        <div>
          {b.asOf ? line(`المرحَّل (الحساب منذ ${b.asOf})`, b.carryIn) : (
            <div className="flex justify-between py-1"><span>المرحَّل</span><span className="text-[11px] text-muted">لم يُحدَّد رصيد افتتاحي</span></div>
          )}
          {line("المستحق عن الفترة", b.delta)}
          {all.filter((x) => b.transfers.some((y) => y.voucher_no === x.voucher_no)).map((x) => {
            const eff = x.direction === "to_owner" ? -Number(x.amount) : Number(x.amount);
            const isRev = Number(x.amount) < 0;
            return (
              <div key={x.id} className="flex items-center justify-between gap-2 py-1 text-xs border-t border-dashed border-line">
                <span className="min-w-0">
                  <span dir="ltr" className="font-mono text-muted">{x.voucher_no}</span>{" "}
                  {isRev ? "عكس" : x.direction === "to_owner" ? "تحويل للمالك" : "استلام من المالك"}
                  {x.method && !isRev ? ` · ${METHOD[x.method] || ""}` : ""} · {x.transferred_on}
                  {reversed.has(x.id) && <span className="text-late"> · معكوس</span>}
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="tabular-nums" dir="ltr">{eff >= 0 ? "+" : "−"}{sar(eff)}</span>
                  <button type="button" className="underline text-deep" onClick={() => openDoc(ownerTransferVoucherHTML(x, owner, issuer || {}))}>سند</button>
                  {!isRev && !reversed.has(x.id) && <button type="button" className="underline text-late" onClick={() => reverse(x)} disabled={busy}>عكس</button>}
                </span>
              </div>
            );
          })}
          {line(b.closing >= 0 ? "الرصيد آخر الفترة — للمالك عند المكتب" : "الرصيد آخر الفترة — للمكتب على المالك", b.closing, true)}
        </div>
      )}

      {err && <p className="text-late text-xs mt-2">{err}</p>}

      {form ? (
        <div className="mt-3 pt-3 border-t border-line space-y-2">
          <div className="font-semibold text-deep">
            {form === "to_owner" ? "تحويل للمالك" : form === "from_owner" ? "مبلغ استلمناه من المالك" : "الرصيد الافتتاحي"}
          </div>
          {form === "opening" && (
            <p className="text-[11px] text-muted leading-relaxed">رصيد المالك عندكم في تاريخ بدء الحساب (من دفاتركم قبل وثيق). ما قبل هذا التاريخ لا يدخل الرصيد. تعديله يغيّر الرصيد في كل الكشوف اللاحقة.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-xs">{form === "opening" ? "الرصيد" : "المبلغ"} (ريال)</span>
              <input className="fld" inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,،\s]/g, ""))} />
            </label>
            <label className="block"><span className="text-xs">{form === "opening" ? "بداية الحساب" : "التاريخ"}</span>
              <input type="date" className="fld" dir="ltr" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          </div>
          {form === "opening" ? (
            <select className="fld" value={side} onChange={(e) => setSide(e.target.value as any)}>
              <option value="owner">للمالك عندنا (أمانة لم تُحوَّل)</option>
              <option value="office">لنا على المالك (صرفنا أكثر مما حصّلنا)</option>
            </select>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <select className="fld" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="transfer">حوالة بنكية</option><option value="cash">نقدًا</option>
                <option value="cheque">شيك</option><option value="other">أخرى</option>
              </select>
              <input className="fld" placeholder="رقم الحوالة/المرجع" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          )}
          <TransferNote value={note} max={LEDGER_NOTE_MAX} onChange={setNote} refValue={reference} onRef={setReference}
            placeholder="ملاحظة (اختياري) — أو الصق رسالة التحويل للمالك كاملة" ariaLabel="ملاحظة" />
          {amount && !amtOk && <p className="text-late text-xs">اكتب مبلغًا صحيحًا (حتى منزلتين عشريتين).</p>}
          {!dateOk && <p className="text-late text-xs">التاريخ لا يكون في المستقبل.</p>}
          <div className="flex gap-2">
            <button type="button" className="btn btn-gold flex-1 justify-center" onClick={save} disabled={!amtOk || !dateOk || busy}>{busy ? "…" : form === "opening" ? "حفظ" : "تسجيل وإصدار السند"}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>إلغاء</button>
          </div>
          {form !== "opening" && <p className="text-[11px] text-muted">القيد لا يُعدَّل ولا يُحذف — الخطأ يُصحَّح بزر «عكس».</p>}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5 mt-3">
          <button type="button" className="btn btn-ghost text-xs" onClick={() => openForm("to_owner")}>💸 سجّل تحويلًا للمالك</button>
          <button type="button" className="btn btn-ghost text-xs" onClick={() => openForm("from_owner")}>📥 مبلغ استلمناه منه</button>
          <button type="button" className="btn btn-ghost text-xs" onClick={() => openForm("opening")}>{state?.opening ? "تعديل الرصيد الافتتاحي" : "الرصيد الافتتاحي"}</button>
        </div>
      )}
    </div>
  );
}
