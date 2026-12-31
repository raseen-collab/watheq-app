"use client";
// ============================================================
// وثيق — حقل تاريخ يقبل الهجري والميلادي
//
// المكتب السعودي يكتب عقوده بالهجري ويتعامل مع البنوك بالميلادي. بدل
// إجباره على تقويم واحد، الحقل يعرض مبدّلًا: يدخل بما يناسبه، ونخزّن
// ميلاديًّا دائمًا (كل حسابات العقود عليه) ونعرض المقابل تحته ليتأكد.
//
// الاختيار يُحفظ في المتصفح، فمن يعمل بالهجري يجده مفتوحًا في كل حقل
// وفي كل مرة — لا يبدّل عشرين مرة في اليوم.
// ============================================================

import { useEffect, useState } from "react";
import { fromHijri, toHijri, hijriText, latinDigits } from "@/lib/hijri";
import { gregorianAr, dateDistanceAr } from "@/lib/contract-state";

const PREF = "watheq.cal";
const MONTHS = [
  "محرم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة",
  "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة",
];

export default function DateField({ value, onChange, id, relative }: {
  value: string;                       // ميلادي ISO أو ""
  /** يمرّ التقويم الذي أُدخل به التاريخ: "h" هجري أو "g" ميلادي — ليتبعه العقد تلقائيًّا */
  onChange: (iso: string, mode?: "g" | "h") => void;
  id?: string;
  /**
   * (جولة 4) المسافة من تاريخ مرجعي تُكتب بجانب المقابل: «بعد 11 شهرًا من بداية العقد».
   * warn = يُلوَّن تحذيرًا (أول استحقاق بعد أكثر من فترة، أو قبل البداية).
   */
  relative?: { from?: string | null; what?: string; warn?: boolean };
}) {
  const [cal, setCal] = useState<"g" | "h">("g");
  const [hy, setHy] = useState("");
  const [hm, setHm] = useState("");
  const [hd, setHd] = useState("");

  // التفضيل المحفوظ — يُقرأ بعد التركيب حتى لا يختلف الخادم عن المتصفح
  useEffect(() => {
    try { const p = localStorage.getItem(PREF); if (p === "h" || p === "g") setCal(p); } catch { /* */ }
  }, []);

  // عند فتح الوضع الهجري: املأ الخانات من القيمة الميلادية الحالية
  useEffect(() => {
    if (cal !== "h") return;
    const h = value ? toHijri(value) : null;
    setHy(h ? String(h.y) : ""); setHm(h ? String(h.m) : ""); setHd(h ? String(h.d) : "");
  }, [cal, value]);

  function pick(next: "g" | "h") {
    setCal(next);
    try { localStorage.setItem(PREF, next); } catch { /* */ }
  }

  /**
   * يوم لا يوجد في الشهر الهجري (مثل 30 في شهر مدته 29) كان يمسح التاريخ
   * بصمت — والقوائم تبقى تعرض اختيار المستخدم، فيضغط «حفظ» ويُقال له «أدخل
   * تاريخ بداية العقد» وهو يراه أمامه. الآن يُقال له ما الخطأ في مكانه.
   */
  const [hErr, setHErr] = useState<string | null>(null);
  function pushHijri(y: string, m: string, d: string) {
    setHy(y); setHm(m); setHd(d);
    if (!y || !m || !d) { setHErr(null); return; }      // لم يكمل الاختيار بعد
    const iso = fromHijri(Number(y), Number(m), Number(d));
    if (iso) { setHErr(null); onChange(iso, "h"); return; }
    /* نبحث عن آخر يوم موجود فعلًا في هذا الشهر لنقترحه بدل رسالة عامة */
    let last = 0;
    for (let k = Number(d) - 1; k >= 27; k--) { if (fromHijri(Number(y), Number(m), k)) { last = k; break; } }
    setHErr(last
      ? `اليوم ${d} لا يوجد في ${MONTHS[Number(m) - 1]} ${y}هـ — آخر يوم فيه ${last}.`
      : `التاريخ ${y}/${m}/${d}هـ غير موجود في التقويم.`);
    onChange("", "h");
  }

  return (
    <div>
      {/* (دراسة 29 أكتوبر 2026) كان الزران ~22px — أصغر هدف لمس في النموذج كله،
          والمكتب يبدّل للهجري من الجوال. 40px على الشاشات الصغيرة كرقائق التصفية. */}
      <div className="flex items-center gap-1 mb-1.5">
        <button type="button" onClick={() => pick("g")}
          className={`text-[11px] min-h-[44px] px-3 sm:min-h-0 sm:px-2 sm:py-0.5 rounded-full border ${cal === "g" ? "bg-deep text-goldSoft border-deep" : "bg-white border-line text-muted"}`}>
          ميلادي
        </button>
        <button type="button" onClick={() => pick("h")}
          className={`text-[11px] min-h-[44px] px-3 sm:min-h-0 sm:px-2 sm:py-0.5 rounded-full border ${cal === "h" ? "bg-deep text-goldSoft border-deep" : "bg-white border-line text-muted"}`}>
          هجري
        </button>
      </div>

      {cal === "g" ? (
        <input id={id} aria-label="التاريخ" className="fld" type="date" value={value || ""} onChange={(e) => onChange(e.target.value, "g")} />
      ) : (
        /* (31 ديسمبر 2026 — ملاحظة عبيد بالصورة) في نصف شاشة الجوال كانت الخانات أعرض من مكانها:
           السنة تخرج من النافذة، والنافذة كلها تنزلق يمينًا ويسارًا. الترتيب الآن يتبع عرض
           المكان نفسه (globals.css: wq-hdate): ضيق ⇒ اليوم والسنة ثم الشهر تحتهما. */
        <div className="wq-hdate"><div>
          <input className="fld !px-2 text-center" inputMode="numeric" placeholder="اليوم" aria-label="اليوم الهجري" value={hd}
            onChange={(e) => pushHijri(hy, hm, latinDigits(e.target.value).replace(/\D/g, "").slice(0, 2))} />
          <select className="fld !px-2" aria-label="الشهر الهجري" value={hm} onChange={(e) => pushHijri(hy, e.target.value, hd)}>
            <option value="">الشهر</option>
            {/* الرقم مع الاسم: المكتب يكتب في عقده «1448/2/18» ويعرف أن 2 هو
                الشهر الثاني، لكنه قد لا يعرف أن اسمه «صفر» فيختار «محرم» —
                خطأ شهر كامل في بداية العقد. الرقم يزيل اللبس. */}
            {MONTHS.map((n, i) => <option key={n} value={i + 1}>{i + 1} — {n}</option>)}
          </select>
          <input className="fld !px-2 text-center" inputMode="numeric" placeholder="السنة" aria-label="السنة الهجرية" value={hy}
            onChange={(e) => pushHijri(latinDigits(e.target.value).replace(/\D/g, "").slice(0, 4), hm, hd)} />
        </div></div>
      )}

      {/* المقابل في التقويم الآخر — يرى المستخدم ما سيُحفظ قبل أن يحفظ.
          وإن كان اليوم غير موجود في الشهر الهجري يُقال له هنا بدل أن يُمسح
          التاريخ بصمت ويفاجأ برسالة «أدخل تاريخ البداية» عند الحفظ. */}
      {hErr ? (
        <p className="text-[11px] text-late mt-1 leading-relaxed font-semibold">⚠️ {hErr}</p>
      ) : (
        /* الهجري يعرض دائمًا الميلادي المقابل بأسماء الأشهر (كان «2027-06-25 ميلادي» يُقرأ
           خطأً)، ومعه المسافة من بداية العقد — شهر أو سنة خطأ في القائمة يظهر فورًا. */
        <p className={`text-[11px] mt-1 leading-relaxed ${value && relative?.warn ? "text-late font-semibold" : "text-muted"}`}
          role={value && relative?.warn ? "status" : undefined}>
          {value
            ? <>{value && relative?.warn ? "⚠️ " : ""}{cal === "g" ? `${gregorianAr(value)} · الموافق ${hijriText(value)}` : `= ${gregorianAr(value)}`}
                {relative?.from && dateDistanceAr(relative.from, value, relative.what) ? ` · ${dateDistanceAr(relative.from, value, relative.what)}` : ""}</>
            : (cal === "h" && (hd || hm || hy) ? "أكمل اليوم والشهر والسنة" : "")}
        </p>
      )}
    </div>
  );
}
