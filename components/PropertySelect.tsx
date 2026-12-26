"use client";
// ============================================================
// وثيق — اختيار العقار بالبحث (26 ديسمبر 2026)
//
// ملاحظة مكتب بأربعين عقارًا: «عند البحث عن عقار ما يقدر، لازم يبحث بنفسه».
// خانة البحث كانت تصفّي قائمة مقفلة: يكتب الاسم فلا يتغيّر شيء أمامه حتى يفتح
// القائمة. ونفس القائمة الطويلة بلا بحث كانت في النوافذ والصفحات الأخرى.
// الآن نافذة واحدة: تكتب فتظهر النتائج تحتها فورًا، وضغطة تختار.
// ============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { searchProperties, type SearchableProperty } from "@/lib/property-search";
import { typeIcon } from "@/lib/domain";
import { countAr } from "@/lib/utils";

type P = SearchableProperty & { property_type?: string | null };

/** حتى هذا العدد تكفي القائمة العادية؛ وفوقه يلزم البحث */
export const PICK_MIN = 8;

export function PropertyPicker<T extends P>({ list, value, emptyLabel, detail, onPick, onClose, onAdd }: {
  list: T[]; value?: string | null;
  /** خيار «كل العقارات» أو «بلا عقار» — يُختار بقيمة فارغة */
  emptyLabel?: string;
  detail?: (p: T) => string;
  onPick: (id: string) => void; onClose: () => void; onAdd?: () => void;
}) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(-1);
  const [vh, setVh] = useState<number | null>(null);
  const box = useRef<HTMLUListElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const found = useMemo(() => searchProperties(list, q), [list, q]);
  const showEmpty = !!emptyLabel && !q.trim();
  const opts = useMemo(() => [...(showEmpty ? [""] : []), ...found.map((p) => p.id)], [showEmpty, found]);

  /* مع نص مكتوب أول نتيجة جاهزة لـEnter؛ وبلا نص لا شيء محدَّد حتى لا يُختار عقار بالخطأ */
  useEffect(() => { setAt(q.trim() && found.length ? 0 : -1); if (q.trim()) box.current?.scrollTo?.({ top: 0 }); }, [q, found]);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    input.current?.focus();
    box.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "center" });
    return () => back?.focus?.({ preventScroll: true });
  }, []);

  /* لوحة مفاتيح الجوال لا تصغّر الصفحة على آيفون: نأخذ الارتفاع الظاهر فعلًا */
  useEffect(() => {
    const v = window.visualViewport;
    const f = () => setVh(v ? v.height : window.innerHeight);
    f();
    v?.addEventListener("resize", f);
    return () => v?.removeEventListener("resize", f);
  }, []);

  /* Escape لهذه النافذة وحدها — لا يُغلق النموذج الذي تحتها ويضيع ما كُتب فيه */
  const live = useRef({ onClose, opts, at, onPick });
  live.current = { onClose, opts, at, onPick };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const s = live.current;
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); s.onClose(); return; }
      if (e.key === "Tab") {
        const f = Array.from(root.current?.querySelectorAll<HTMLElement>("input,button:not([tabindex='-1'])") || []);
        e.preventDefault(); e.stopImmediatePropagation();
        const i = f.indexOf(document.activeElement as HTMLElement);
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
        return;
      }
      if (document.activeElement !== input.current) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!s.opts.length) return;
        const n = s.at < 0 ? (e.key === "ArrowDown" ? 0 : s.opts.length - 1) : (s.at + (e.key === "ArrowDown" ? 1 : -1) + s.opts.length) % s.opts.length;
        setAt(n);
        box.current?.querySelector<HTMLElement>(`[data-i="${n}"]`)?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (s.at >= 0 && s.opts[s.at] !== undefined) s.onPick(s.opts[s.at]);
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const row = (id: string, i: number, body: React.ReactNode) => (
    <li key={id || "__none"} id={`wq-pick-${i}`} role="option" aria-selected={(value || "") === id} data-i={i}
      onClick={() => onPick(id)}
      className={`flex items-center gap-3 px-3 py-2 min-h-[52px] rounded-xl cursor-pointer ${i === at ? "bg-paper2" : "hover:bg-paper2"}`}>
      {body}
      {(value || "") === id && <span aria-hidden className="ms-auto shrink-0 text-goldInk font-bold">✓</span>}
    </li>
  );

  return createPortal(
    <div dir="rtl" ref={root} role="dialog" aria-modal="true" aria-label="اختيار العقار" className="fixed inset-0 z-[300]"
      onClick={stop} onMouseDown={stop} onKeyDown={stop}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute inset-x-0 mx-auto top-2 sm:top-[9vh] w-[calc(100%-16px)] max-w-[480px] bg-white border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        style={{ maxHeight: vh ? Math.min(vh - 16, 620) : "80vh" }}>
        <div className="flex items-center gap-2 p-3 border-b border-line">
          <input ref={input} className="fld flex-1 min-w-0 text-base" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            role="combobox" aria-expanded="true" aria-controls="wq-pick-list" aria-activedescendant={at >= 0 ? `wq-pick-${at}` : undefined}
            aria-label="ابحث عن عقار بالاسم أو المالك أو المدينة" placeholder="اسم العقار أو المالك…"
            autoComplete="off" autoCorrect="off" spellCheck={false} name="property-pick-nofill" />
          <button type="button" className="btn btn-ghost text-sm shrink-0 min-h-[44px]" onClick={onClose}>إغلاق</button>
        </div>
        <div className="px-4 pt-2 text-xs text-muted" aria-live="polite">
          {q.trim() ? (found.length ? countAr(found.length, "نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة") : "") : countAr(list.length, "عقار واحد", "عقاران", "عقارات", "عقارًا")}
        </div>
        <ul id="wq-pick-list" ref={box} role="listbox" aria-label="العقارات" className="overflow-y-auto overscroll-contain p-2 flex-1 min-h-0">
          {showEmpty && row("", 0, <span className="font-semibold text-sm text-deep">{emptyLabel}</span>)}
          {found.map((p, i) => row(p.id, i + (showEmpty ? 1 : 0), <>
            <span aria-hidden className="shrink-0">{typeIcon(p.property_type)}</span>
            <span className="min-w-0">
              <span className="block font-semibold text-sm text-deep break-words">{p.name}</span>
              <span className="block text-xs text-muted truncate">{[p.owner_name?.trim(), p.city?.trim(), detail?.(p)].filter(Boolean).join(" · ")}</span>
            </span>
          </>))}
          {!found.length && (
            <li role="presentation" className="px-3 py-8 text-center text-sm text-muted">لا يوجد عقار باسم «<b dir="auto">{q.trim()}</b>».<br />جرّب كلمة واحدة من الاسم، أو اسم المالك.</li>
          )}
        </ul>
        {onAdd && <button type="button" className="border-t border-line px-4 min-h-[48px] text-sm font-semibold text-deep hover:bg-paper2 text-start" onClick={onAdd}>＋ إضافة عقار جديد</button>}
      </div>
    </div>, document.body,
  );
}

/** بديل قائمة العقارات في النوافذ والفلاتر: قائمة عادية للعدد القليل، وبحث لما فوقه */
export default function PropertySelect<T extends P>({ list, value, onChange, emptyLabel, className = "fld", label = "العقار", icons = false }: {
  list: T[]; value: string; onChange: (id: string) => void; emptyLabel?: string; className?: string; label?: string; icons?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (list.length <= PICK_MIN) return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {list.map((p) => <option key={p.id} value={p.id}>{icons ? `${typeIcon(p.property_type)} ` : ""}{p.name}</option>)}
    </select>
  );
  const cur = list.find((p) => p.id === value);
  return (
    <>
      <button type="button" className={`${className} flex items-center justify-between gap-2 text-start`} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${label}: ${cur?.name || emptyLabel || "اختر"}`} onClick={() => setOpen(true)}>
        <span className="truncate">{cur ? <>{icons && `${typeIcon(cur.property_type)} `}{cur.name}</> : emptyLabel || "اختر العقار"}</span>
        <span aria-hidden className="shrink-0 text-muted">▾</span>
      </button>
      {open && <PropertyPicker list={list} value={value} emptyLabel={emptyLabel} onClose={() => setOpen(false)} onPick={(id) => { setOpen(false); if (id !== value) onChange(id); }} />}
    </>
  );
}
