"use client";
import { useState } from "react";
import { sameRenewal } from "@/lib/contract-ended";
import { arDate } from "@/lib/documents";
import { freqShort, type Frequency } from "@/lib/contracts";
import { countAr, sar, today } from "@/lib/utils";

export type EndedRow = { t: any; st: any; title: string; vat: any; stateOpts?: any; dueOf: (st: any, t: any) => number };

/** «انتهى العقد — وش صار؟»: جواب واحد لكل مستأجر، وما ينتج عنه مكتوب قبل التأكيد */
export default function EndedContracts({ rows, canRenew, canMoveOut, onSame, onOther, onOut, onLater }: {
  rows: EndedRow[]; canRenew: boolean; canMoveOut: boolean;
  onSame: (t: any, o: { periods: number; newAmount: number | null; newFrequency: Frequency }) => Promise<unknown>;
  onOther: (t: any) => void; onOut: (t: any) => void; onLater: (t: any) => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!rows.length) return <p className="text-sm text-[#137a50] font-semibold">جاوبت على كل العقود المنتهية ✓</p>;
  const btn = "btn btn-ghost text-sm justify-center min-h-[44px]";
  return (
    <ul className="space-y-3">
      {rows.map(({ t, st, title, vat, stateOpts, dueOf }) => {
        const pv = sameRenewal(t, vat, today(), stateOpts);
        const due = dueOf(pv.st, pv.after);
        const old = Math.round(((Number(pv.fields.carried_debt) || 0) - (Number(t.carried_debt) || 0)) * 100) / 100;
        const open = confirm === t.id;
        const days = -(Number(st.daysToEnd) || 0);
        return (
          <li key={t.id} className="rounded-2xl border border-line p-3.5" data-testid="ended-row">
            <div className="flex justify-between gap-2 text-[15px]"><b className="text-deep min-w-0 truncate">{t.name || "بلا اسم"}</b><span className="text-muted shrink-0">{title}</span></div>
            <div className="text-xs text-muted mt-0.5">انتهى {arDate(st.endDate)} (منذ {countAr(days, "يوم واحد", "يومين", "أيام", "يومًا")}) · {sar(t.rent_amount)} ريال / {freqShort((t.payment_frequency || "monthly") as Frequency)}</div>
            {open ? (
              <div className="mt-3 rounded-xl bg-paper2 p-3 text-sm leading-relaxed">
                <div>المدة الجديدة: من <b>{arDate(pv.fields.contract_start)}</b> إلى <b>{arDate(pv.fields.contract_end)}</b></div>
                <div>الإيجار: <b className="tabular-nums">{sar(pv.fields.rent_amount)}</b> ريال / {freqShort(pv.fields.payment_frequency)}، بدون تغيير</div>
                <div>{due > 0 ? <>يصير عليه الآن: <b className="text-late tabular-nums">{sar(due)}</b> ريال ({countAr(pv.st.unpaid, "دفعة واحدة", "دفعتان", "دفعات", "دفعة")} من بعد نهاية العقد)</> : "ما حلّت عليه دفعة جديدة للحين."}</div>
                {old > 0 && <div>وعليه من المدة السابقة <b className="text-late tabular-nums">{sar(old)}</b> ريال: نسألك عنها بعد التأكيد.</div>}
                <div className="flex gap-2 mt-3">
                  <button type="button" className={`${btn} flex-1`} disabled={busy} onClick={() => setConfirm(null)}>رجوع</button>
                  <button type="button" className="btn btn-gold text-sm justify-center min-h-[44px] flex-1" disabled={busy}
                    onClick={() => { setBusy(true); Promise.resolve(onSame(t, pv.opts)).finally(() => { setBusy(false); setConfirm(null); }); }}>{busy ? "…" : "تأكيد التجديد"}</button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 mt-3">
                {canRenew && !pv.needsForm && <button type="button" className={btn} onClick={() => setConfirm(t.id)}>تجدّد بنفس الإيجار</button>}
                {canRenew && <button type="button" className={btn} onClick={() => onOther(t)}>{pv.needsForm ? "تجدّد، حدّد المدة" : "تجدّد بتغيير"}</button>}
                {canMoveOut && <button type="button" className={btn} onClick={() => onOut(t)}>طلع المستأجر</button>}
                <button type="button" className={`${btn} text-muted`} onClick={() => onLater(t)}>اسألني بعد أسبوع</button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
