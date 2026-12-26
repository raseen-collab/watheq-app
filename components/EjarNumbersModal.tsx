"use client";
/**
 * «أكمل أرقام عقود إيجار» — 14 ديسمبر 2026 (البند 4 من المخطط).
 * العقود القائمة في العقار بلا رقم عقد، كل واحد بخانة، وحفظ كل سطر وحده مع تراجع.
 */
import { unitTitle } from "@/lib/domain";
import { useMemo, useState } from "react";
import { normContractNo, sameContractNo } from "@/lib/ejar";

type T = { id: string; name: string; unit: string | null; status?: string | null; covered_by?: string | null; contract_no?: string | null };

export default function EjarNumbersModal({ propertyName, tenants, allTenants, unitWord, supabase, onSaved, notify, onClose }: {
  propertyName: string; tenants: T[]; allTenants: T[]; unitWord: string; supabase: any;
  onSaved: (id: string, contractNo: string | null) => void;
  notify: (k: "ok" | "err", m: string, undo?: () => void) => void;
  onClose: () => void;
}) {
  /* القائمة تُثبَّت عند الفتح: السطر المحفوظ يبقى ظاهرًا بعلامة ✓ بدل أن يقفز من تحت الإصبع */
  const [rows] = useState<T[]>(() => tenants);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const known = useMemo(() => allTenants.map((t) => ({ ...t, contract_no: saved[t.id] ?? t.contract_no })), [allTenants, saved]);

  async function write(id: string, value: string | null) {
    const { data, error } = await supabase.from("tenants").update({ contract_no: value }).eq("id", id).select("id,contract_no").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("لم يُحفظ — قد لا تملك صلاحية تعديل هذا المستأجر");
    return (data as any).contract_no as string | null;
  }

  async function save(t: T) {
    const v = normContractNo(vals[t.id]);
    if (!v) return;
    setBusy(t.id); setErr(null);
    try {
      const got = await write(t.id, v);
      setSaved((s) => ({ ...s, [t.id]: got || v }));
      onSaved(t.id, got);
      notify("ok", `حُفظ رقم العقد لـ ${t.unit || t.name}`, async () => {
        try { await write(t.id, null); onSaved(t.id, null); setSaved((s) => { const n = { ...s }; delete n[t.id]; return n; }); }
        catch (e: any) { notify("err", String(e?.message || e)); }
      });
    } catch (e: any) { setErr(String(e?.message || e)); }
    setBusy(null);
  }

  const left = rows.filter((t) => !saved[t.id]).length;

  return (
    <div data-wq-modal className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="أرقام عقود إيجار">
        <div className="sticky top-0 bg-white border-b border-line px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="min-w-0">
            <h3 className="font-bold text-deep">📄 أرقام عقود إيجار — {propertyName}</h3>
            <p className="text-xs text-muted mt-0.5">{left ? `باقي ${left} من ${rows.length}` : "اكتملت ✓"} · الرقم يُطبع في السندات والكشوف ويُبحث به</p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink text-xl leading-none px-2 min-h-[44px]" aria-label="إغلاق">×</button>
        </div>
        <div className="p-5">
          {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2 mb-3">{err}</div>}
          <ul className="space-y-3">
            {rows.map((t) => {
              const done = saved[t.id];
              const dup = !done ? sameContractNo(known, vals[t.id], t.id) : [];
              return (
                <li key={t.id} className={`border rounded-xl p-3 ${done ? "border-[#B7DFC7] bg-[#E6F4EC]" : "border-line"}`}>
                  <div className="text-sm font-semibold text-deep">{t.unit ? `${unitTitle(unitWord, t.unit, "plain")} · ` : ""}{t.name}</div>
                  {done ? (
                    <div className="text-sm text-[#137a50] mt-1">✓ <span dir="ltr">{done}</span></div>
                  ) : (<>
                    <div className="flex gap-2 mt-2">
                      <input className="fld flex-1" dir="ltr" inputMode="text" maxLength={60} placeholder="رقم العقد في إيجار"
                        aria-label={`رقم عقد ${t.unit || t.name}`} value={vals[t.id] || ""}
                        onChange={(e) => setVals({ ...vals, [t.id]: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") void save(t); }} />
                      <button type="button" className="btn btn-primary text-sm min-h-[44px]" disabled={busy === t.id || !normContractNo(vals[t.id])} onClick={() => save(t)}>
                        {busy === t.id ? "…" : "حفظ"}</button>
                    </div>
                    {dup.length > 0 && (
                      <p className="text-xs text-[#8a5a11] mt-1">الرقم نفسه على: {dup.slice(0, 3).map((d) => d.unit || d.name).join("، ")} — صحيح إن كان عقدًا واحدًا لأكثر من وحدة.</p>
                    )}
                  </>)}
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn btn-ghost w-full justify-center mt-4 min-h-[44px]" onClick={onClose}>{left ? "أكمل لاحقًا" : "تم"}</button>
        </div>
      </div>
    </div>
  );
}
