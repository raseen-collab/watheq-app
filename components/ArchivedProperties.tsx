"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase-client";
import { friendlyError } from "@/lib/friendlyError";
import { arDate } from "@/lib/documents";
import { unitsAr } from "@/lib/digest";
import { riyadhDate } from "@/lib/utils";

export type ArchivedProperty = { id: string; name: string; archived_at: string; units: number };

/**
 * العقارات المؤرشفة (v117) — تحت لوحة الأملاك، مطويّة.
 * المؤرشف خارج القوائم والتذكيرات والتقرير اليومي، ودفعاته وتقاريره باقية؛
 * «استرجاع» يعيده للوحة كما كان.
 */
export default function ArchivedProperties({ items }: { items: ArchivedProperty[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!items.length) return null;

  async function restore(p: ArchivedProperty) {
    if (busy) return;
    setBusy(p.id); setErr(null);
    try {
      const { data, error } = await createClient().from("properties").update({ archived_at: null }).eq("id", p.id).select("id");
      if (error) { setErr(friendlyError(error.message)); return; }
      if (!data?.length) { setErr("الاسترجاع يحتاج صلاحية تعديل العقار — اطلبه من صاحب المكتب."); return; }
      router.refresh();
    } finally { setBusy(null); }
  }

  return (
    <section className="max-w-6xl mx-auto px-4 pb-10 print:hidden">
      <details className="bg-white border border-line rounded-2xl">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-deep">
          🗄️ العقارات المؤرشفة ({items.length})
        </summary>
        <div className="px-4 pb-4">
          <p className="text-xs text-muted leading-relaxed mb-3">
            خارج اللوحة والتذكيرات والتقرير اليومي، ودفعاتها ومصروفاتها وسنداتها باقية في دفتر المكتب وتقارير الأشهر السابقة.
          </p>
          {err && <p className="text-xs text-[#8f2b26] mb-2">{err}</p>}
          <ul className="divide-y divide-line">
            {items.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="font-semibold text-deep truncate">{p.name}</div>
                  <div className="text-[11px] text-muted">{p.units ? unitsAr(p.units) : "بلا وحدات"} · أُرشف {arDate(riyadhDate(p.archived_at))}</div>
                </div>
                <button type="button" onClick={() => restore(p)} disabled={!!busy}
                  className="btn btn-ghost text-xs shrink-0 disabled:opacity-50">
                  {busy === p.id ? "…" : "استرجاع"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </section>
  );
}
