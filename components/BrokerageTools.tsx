"use client";
// ============================================================
// وثيق — أدوات مكاتب الوساطة (v129، 11 ديسمبر 2026)
//  • DealModal       عند «متعاقد»: السعر النهائي والطرف والتاريخ وسعي المكتب ونصيب المسوّق
//  • DealsReport     الصفقات والعمولات لكل مسوّق في فترة — مع تصدير CSV
//  • PasteImport     لصق المعروضات من إكسل دفعة واحدة، بمعاينة قبل الحفظ
// سجل داخلي للمكتب: لا يكتب في دفتر المكتب ولا يغيّر رصيدًا — القيد هناك يبقى قرارًا يدويًّا.
// ============================================================

import { useMemo, useState } from "react";
import { sar, today, csvCell, dayAr } from "@/lib/utils";
import DateField from "@/components/DateField";
import {
  dealCommission, dealsByMarketer, expectedCommission, parseListingsPaste, PASTE_COLUMNS, KIND_META, OFFER_LABEL,
  type Listing, type PastedListing,
} from "@/lib/listings";

const Box = ({ children, onClose, label }: { children: React.ReactNode; onClose: () => void; label: string }) => (
  <div data-wq-modal className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={label} className="w-full max-w-lg bg-white rounded-2xl border border-line shadow-xl p-5 max-h-[90vh] overflow-y-auto"
      onClick={(e) => e.stopPropagation()}>{children}</div>
  </div>
);

const numOrNull = (v: unknown) => (v === "" || v == null ? null : Math.round(Number(v) * 100) / 100);

/** نافذة الصفقة: تُفتح عند اختيار «متعاقد» أو «تعديل الصفقة» */
export function DealModal({ listing, roster, onClose, onSave }: {
  listing: Listing; roster: { id: string; name: string }[];
  onClose: () => void;
  onSave: (patch: Partial<Listing>) => Promise<void>;
}) {
  const [d, setD] = useState<any>(() => ({
    closed_on: listing.closed_on || today(),
    final_price: listing.final_price ?? listing.price ?? "",
    deal_party: listing.deal_party || "",
    deal_commission: listing.deal_commission ?? "",
    marketer_share: listing.marketer_share ?? "",
    assigned_to: listing.assigned_to || "",
  }));
  const [busy, setBusy] = useState(false);
  const auto = expectedCommission({ ...listing, price: Number(d.final_price) || 0 } as Listing);
  const com = d.deal_commission === "" ? auto : Number(d.deal_commission);
  const share = d.marketer_share === "" ? null : Number(d.marketer_share);
  const bad = (Number(d.final_price) < 0) || (com != null && com < 0) || (share != null && (share < 0 || (com != null && share > com)))
    || !d.closed_on || d.closed_on > today();
  const rent = listing.offer_type === "rent";
  return (
    <Box onClose={() => !busy && onClose()} label="تسجيل الصفقة">
      <h3 className="font-display font-bold text-deep text-lg">🤝 الصفقة — {listing.code}</h3>
      <p className="text-xs text-muted mb-3">سجل للمكتب: من أغلق، وبكم، وسعي المكتب. لا يُكتب شيء في دفتر المكتب تلقائيًّا.</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">تاريخ الإغلاق</span>
          <DateField value={d.closed_on} onChange={(v) => setD({ ...d, closed_on: v })} /></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">{rent ? "الإيجار السنوي النهائي" : "السعر النهائي"}</span>
          <input className="fld" type="number" inputMode="decimal" min={0} value={d.final_price} onChange={(e) => setD({ ...d, final_price: e.target.value })} /></label>
      </div>
      <label className="block mt-3"><span className="block text-sm font-semibold mb-1">{rent ? "المستأجر" : "المشتري"} <span className="text-muted text-xs font-normal">— اختياري</span></span>
        <input className="fld" maxLength={120} value={d.deal_party} onChange={(e) => setD({ ...d, deal_party: e.target.value })} /></label>
      {roster.length > 1 && (
        <label className="block mt-3"><span className="block text-sm font-semibold mb-1">المسوّق الذي أغلقها</span>
          <select className="fld" value={d.assigned_to} onChange={(e) => setD({ ...d, assigned_to: e.target.value })}>
            <option value="">— لم يُحدَّد —</option>
            {roster.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
      )}
      <div className="grid grid-cols-2 gap-3 mt-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">سعي المكتب (ريال)</span>
          <input className="fld" type="number" inputMode="decimal" min={0} value={d.deal_commission} placeholder={auto != null ? String(auto) : ""}
            onChange={(e) => setD({ ...d, deal_commission: e.target.value })} />
          <span className="block text-[11px] text-muted mt-1">{auto != null ? `فارغ = ${sar(auto)} من نسبة السعي ونصيبك` : "اكتب ما يستحقه المكتب"}</span></label>
        <label className="block"><span className="block text-sm font-semibold mb-1">نصيب المسوّق (ريال)</span>
          <input className="fld" type="number" inputMode="decimal" min={0} value={d.marketer_share} onChange={(e) => setD({ ...d, marketer_share: e.target.value })} />
          <span className="block text-[11px] text-muted mt-1">من سعي المكتب — اختياري</span></label>
      </div>
      {share != null && com != null && share > com && <p className="text-xs text-late mt-2">نصيب المسوّق أكبر من سعي المكتب.</p>}
      {d.closed_on > today() && <p className="text-xs text-late mt-2">تاريخ الإغلاق لا يكون في المستقبل.</p>}
      <div className="flex gap-2 mt-5">
        <button type="button" className="btn btn-ghost flex-1 justify-center" disabled={busy} onClick={onClose}>إلغاء</button>
        <button type="button" className="btn btn-gold flex-1 justify-center" disabled={busy || bad} onClick={async () => {
          setBusy(true);
          try {
            await onSave({
              status: "contracted", closed_on: d.closed_on, final_price: numOrNull(d.final_price),
              deal_party: String(d.deal_party || "").trim() || null,
              deal_commission: d.deal_commission === "" ? (auto ?? null) : numOrNull(d.deal_commission),
              marketer_share: numOrNull(d.marketer_share),
              ...(roster.length > 1 ? { assigned_to: d.assigned_to || null } : {}),
            });
          } finally { setBusy(false); }
        }}>{busy ? "…" : "حفظ الصفقة"}</button>
      </div>
    </Box>
  );
}

type Period = "month" | "last" | "year" | "custom";
function periodRange(p: Period, from: string, to: string): [string, string] {
  const t = today(); const [y, m] = t.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const end = (yy: number, mm: number) => `${yy}-${pad(mm)}-${pad(new Date(yy, mm, 0).getDate())}`;
  if (p === "month") return [`${y}-${pad(m)}-01`, end(y, m)];
  if (p === "last") { const yy = m === 1 ? y - 1 : y, mm = m === 1 ? 12 : m - 1; return [`${yy}-${pad(mm)}-01`, end(yy, mm)]; }
  if (p === "year") return [`${y}-01-01`, `${y}-12-31`];
  return [from || `${y}-01-01`, to || t];
}

/** الصفقات والعمولات لكل مسوّق — بتاريخ الإغلاق */
export function DealsReport({ items, roster, onClose }: { items: Listing[]; roster: { id: string; name: string }[]; onClose: () => void }) {
  const [p, setP] = useState<Period>("month");
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [a, b] = periodRange(p, from, to);
  const res = useMemo(() => dealsByMarketer(items, a, b), [items, a, b]);
  const nameOf = (id: string | null) => (id ? roster.find((r) => r.id === id)?.name || "عضو سابق" : "لم يُحدَّد");
  const undated = items.filter((l) => l.status === "contracted" && !l.closed_on).length;
  function csv() {
    const head = ["الكود", "النوع", "العرض", "تاريخ الإغلاق", "السعر النهائي", "الطرف", "المسوّق", "سعي المكتب", "نصيب المسوّق"];
    const lines = res.rows.flatMap((r) => r.items.map((l) => [l.code, (KIND_META[l.kind] || KIND_META.other).label, OFFER_LABEL[l.offer_type],
      l.closed_on, Number(l.final_price) > 0 ? l.final_price : l.price, l.deal_party || "", nameOf(l.assigned_to || null),
      dealCommission(l) ?? "", l.marketer_share ?? ""].map(csvCell).join(",")));
    const blob = new Blob(["﻿" + [head.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const u = URL.createObjectURL(blob); const el = document.createElement("a"); el.href = u; el.download = `الصفقات-${a}-${b}.csv`; el.click(); URL.revokeObjectURL(u);
  }
  return (
    <Box onClose={onClose} label="الصفقات والعمولات">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display font-bold text-deep text-lg">📊 الصفقات والعمولات</h3>
        <button type="button" className="btn btn-ghost text-xs" onClick={onClose}>إغلاق</button>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {([["month", "هذا الشهر"], ["last", "الشهر الماضي"], ["year", "هذه السنة"], ["custom", "فترة محددة"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setP(k)} className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold border ${p === k ? "bg-deep text-goldSoft border-deep" : "bg-white text-muted border-line"}`}>{l}</button>
        ))}
      </div>
      {p === "custom" && (
        <div className="grid grid-cols-2 gap-2 mt-2">
          <label className="block text-xs"><span className="block mb-1 font-semibold">من</span><DateField value={from} onChange={setFrom} /></label>
          <label className="block text-xs"><span className="block mb-1 font-semibold">إلى</span><DateField value={to} onChange={setTo} /></label>
        </div>
      )}
      <div className="text-[11px] text-muted mt-2">من {dayAr(a)} إلى {dayAr(b)} · بتاريخ الإغلاق</div>
      {res.rows.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-[11px] text-muted text-right [&>th]:px-1.5"><th className="py-1.5">المسوّق</th><th>صفقات</th><th>القيمة</th><th>سعي المكتب</th><th>نصيب المسوّق</th></tr></thead>
            <tbody>
              {res.rows.map((r) => (
                <tr key={r.assigned_to || "none"} className="border-t border-line [&>td]:px-1.5">
                  <td className="py-2 font-semibold text-deep">{nameOf(r.assigned_to)}</td>
                  <td className="tabular-nums">{r.deals}</td><td className="tabular-nums">{sar(r.value)}</td>
                  <td className="tabular-nums">{sar(r.commission)}</td><td className="tabular-nums">{r.marketer ? sar(r.marketer) : "—"}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-deep font-bold bg-paper [&>td]:px-1.5">
                <td className="py-2">المجموع</td><td className="tabular-nums">{res.total.deals}</td><td className="tabular-nums">{sar(res.total.value)}</td>
                <td className="tabular-nums">{sar(res.total.commission)}</td><td className="tabular-nums">{res.total.marketer ? sar(res.total.marketer) : "—"}</td>
              </tr>
            </tbody>
          </table>
          <button type="button" className="btn btn-ghost text-xs mt-3" onClick={csv}>⬇️ تنزيل CSV</button>
        </div>
      ) : <p className="text-sm text-muted mt-4">لا صفقات مغلقة في هذه الفترة. الصفقة تُسجَّل حين تختار «متعاقد» على المعروض.</p>}
      {undated > 0 && <p className="text-[11px] text-[#8a5a11] mt-3">{undated === 1 ? "معروض متعاقد واحد" : `${undated} معروضات متعاقدة`} بلا تاريخ إغلاق — لا تدخل التقرير. افتحها من «متعاقد» ← «تسجيل الصفقة».</p>}
      <p className="text-[11px] text-muted mt-2">سعي المكتب المسجّل في الصفقة، وإلا محسوبًا من نسبة السعي ونصيب المكتب على السعر النهائي. ليس قيدًا في دفتر المكتب.</p>
    </Box>
  );
}

/** لصق المعروضات من إكسل: معاينة لكل سطر، ثم إدخال الصالح دفعة واحدة */
export function PasteImport({ existing, onClose, onImport }: {
  existing: Listing[]; onClose: () => void;
  onImport: (rows: Partial<Listing>[]) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed: PastedListing[] = useMemo(() => parseListingsPaste(text, existing, today()), [text, existing]);
  const ok = parsed.filter((r) => r.data);
  const bad = parsed.filter((r) => r.error);
  return (
    <Box onClose={() => !busy && onClose()} label="لصق المعروضات من إكسل">
      <h3 className="font-display font-bold text-deep text-lg">📋 لصق المعروضات من إكسل</h3>
      <p className="text-xs text-muted mt-1 leading-relaxed">رتّب الأعمدة في إكسل هكذا، حدّد الصفوف وانسخها (Ctrl+C) ثم الصقها هنا. سطر العناوين يُتخطّى، ولكل معروض كود جديد تلقائيًّا.</p>
      <div className="flex flex-wrap gap-1 mt-2">
        {PASTE_COLUMNS.map((c, i) => <span key={c} className="text-[11px] bg-paper border border-line rounded-full px-2 py-0.5">{i + 1}. {c}</span>)}
      </div>
      <textarea className="fld mt-3 font-mono text-xs" rows={7} dir="auto" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={"شقة\tللإيجار\tالرياض\tالنرجس\t45000\t150\t3\tأبو فهد\t0500000000\tمدخلين"} aria-label="الصفوف الملصوقة" />
      {parsed.length > 0 && (
        <div className="mt-3 text-sm">
          <div className="font-semibold text-deep">{ok.length} جاهز{bad.length ? ` · ${bad.length} فيه خطأ لن يُدخل` : ""}</div>
          <div className="mt-2 max-h-48 overflow-y-auto flex flex-col gap-1">
            {parsed.slice(0, 200).map((r) => r.data ? (
              <div key={r.row} className="text-xs bg-paper border border-line rounded-lg px-2 py-1.5">
                <b className="font-mono">{r.data.code}</b> · {(KIND_META[r.data.kind!] || KIND_META.other).label} {OFFER_LABEL[r.data.offer_type!]}
                {r.data.district ? ` · ${r.data.district}` : ""}{r.data.price ? ` · ${sar(Number(r.data.price))}` : ""}{r.data.owner_name ? ` · ${r.data.owner_name}` : ""}
              </div>
            ) : (
              <div key={r.row} className="text-xs bg-[#FBE9E7] border border-[#F5C6C2] text-late rounded-lg px-2 py-1.5">السطر {r.row}: {r.error}</div>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-2 mt-5">
        <button type="button" className="btn btn-ghost flex-1 justify-center" disabled={busy} onClick={onClose}>إلغاء</button>
        <button type="button" className="btn btn-gold flex-1 justify-center" disabled={busy || !ok.length || ok.length > 500}
          onClick={async () => { setBusy(true); try { if (await onImport(ok.map((r) => r.data!))) onClose(); } finally { setBusy(false); } }}>
          {busy ? "جارٍ الإدخال…" : ok.length > 500 ? "500 سطر حدًّا في المرة" : `إدخال ${ok.length}`}</button>
      </div>
    </Box>
  );
}
