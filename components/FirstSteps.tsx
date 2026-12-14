"use client";
/**
 * «خطوات البداية» — 14 ديسمبر 2026 (البند 1 من المخطط).
 *
 * شاشة «أضف أول عقار» تقود لأول عقار، ثم كانت اللوحة تُترك للمشترك الجديد بلا
 * دليل: عقار بلا مستأجر، أو مستأجر بلا أول دفعة، فلا يرى وثيق يعمل له أبدًا.
 * البطاقة تظهر بعد أول عقار حقيقي حتى أول دفعة مسجّلة، ثم تختفي وحدها.
 * «أخفها» تُحفظ في هذا المتصفح فقط، مع تراجع.
 */
import { useEffect, useMemo, useState } from "react";
import { isVacant } from "@/lib/contracts";

type T = { id: string; name?: string | null; status?: string | null; covered_by?: string | null; move_out_date?: string | null };
type P = { id: string; is_demo?: boolean | null; tenants: T[] };

export function firstStepsState(props: P[], payments: number | null) {
  const real = props.filter((p) => !p.is_demo);
  const occupied = real.flatMap((p) => p.tenants || []).filter((t) => String(t.name || "").trim() && !isVacant(t as any));
  return {
    show: real.length > 0 && payments === 0,
    hasProp: real.length > 0,
    hasTenant: occupied.length > 0,
    hasPayment: (payments || 0) > 0,
    realIds: real.map((p) => p.id),
  };
}

const KEY = "wq_first_steps_hidden";

export default function FirstSteps({ props, supabase, demo, canTenant, canPay, unitWord, onAddTenant, onPay, onSetupHelp, notify }: {
  props: P[]; supabase: any; demo?: boolean; canTenant: boolean; canPay: boolean; unitWord: string;
  onAddTenant: () => void; onPay: () => void; onSetupHelp: () => void;
  notify: (k: "ok" | "err", m: string, undo?: () => void) => void;
}) {
  const [payments, setPayments] = useState<number | null>(null);
  const [hidden, setHidden] = useState(true);
  const s = useMemo(() => firstStepsState(props, payments), [props, payments]);
  /* بصمة تتغيّر حين تُسجَّل دفعة (عدّاد المسدَّد) فيُعاد العدّ ويختفي الكرت */
  const sig = props.map((p) => `${p.id}:${(p.tenants || []).length}:${(p.tenants || []).reduce((a, t: any) => a + (Number(t.paid_periods) || 0), 0)}`).join("|");

  useEffect(() => { try { setHidden(localStorage.getItem(KEY) === "1"); } catch { setHidden(false); } }, []);
  useEffect(() => {
    if (demo || !s.realIds.length) { setPayments(null); return; }
    let live = true;
    (async () => {
      const { count, error } = await supabase.from("payments").select("id", { count: "exact", head: true }).in("property_id", s.realIds);
      if (live) setPayments(error ? null : (count || 0));   // خطأ = لا نعرض شيئًا (لا دليل خاطئ)
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, sig]);

  if (demo || hidden || !s.show) return null;

  function hide() {
    try { localStorage.setItem(KEY, "1"); } catch { /* */ }
    setHidden(true);
    notify("ok", "أُخفيت خطوات البداية", () => { try { localStorage.removeItem(KEY); } catch { /* */ } setHidden(false); });
  }

  const steps = [
    { done: s.hasProp, t: "أضف عقارك", d: "تم ✓" },
    { done: s.hasTenant, t: `أضف أول ${unitWord} بمستأجرها`, d: "الاسم والإيجار وبداية العقد" },
    { done: s.hasPayment, t: "سجّل أول دفعة", d: "ويصدر سند القبض برقمه" },
  ];
  const next = !s.hasTenant ? (canTenant ? { label: `+ أضف ${unitWord}`, run: onAddTenant } : null)
    : canPay ? { label: "💰 سجّل أول دفعة", run: onPay } : null;

  return (
    <section className="bg-white border-2 border-goldSoft rounded-2xl p-4 mb-4" aria-labelledby="fs-h">
      <div className="flex items-start justify-between gap-3">
        <h2 id="fs-h" className="font-display font-bold text-deep">🚀 خطوات البداية</h2>
        <button type="button" className="text-xs text-muted underline underline-offset-4 min-h-[44px] px-1" onClick={hide}>أخفها</button>
      </div>
      <ol className="grid sm:grid-cols-3 gap-2 mt-2">
        {steps.map((x, i) => (
          <li key={i} className={`rounded-xl border p-3 ${x.done ? "bg-[#E6F4EC] border-[#B7DFC7]" : "bg-paper border-line"}`}>
            <div className="text-xs font-bold text-goldInk">{x.done ? "✓" : i + 1}</div>
            <div className="text-sm font-semibold text-deep">{x.t}</div>
            <div className="text-[11.5px] text-muted mt-0.5">{x.done ? "تم ✓" : x.d}</div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {next && <button type="button" className="btn btn-gold text-sm min-h-[44px]" onClick={next.run}>{next.label}</button>}
        <button type="button" className="btn btn-ghost text-sm min-h-[44px]" onClick={onSetupHelp}>📥 عندك بيانات كثيرة؟ نرفعها عنك خلال 24 ساعة</button>
      </div>
    </section>
  );
}
