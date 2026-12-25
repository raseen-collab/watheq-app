"use client";
// ============================================================
// وثيق — حقل الشهر (20 ديسمبر 2026 — اختبار المستخدم)
// بديل <input type="month">: كان يظهر بلغة الجهاز («December 2026») لا بلغة التطبيق،
// وبعض متصفحات الحاسب لا تعرضه كقائمة أصلًا. قائمتان عربيتان: الشهر والسنة.
// القيمة كما كانت: "YYYY-MM".
// (21 ديسمبر 2026 — الجودة) في خانة ضيقة على الجوال كان اسم الشهر يُقصّ («ينا»، «ديـ»):
// للشهر عرض أدنى يسع أطول اسم، وتنزل السنة لسطر ثانٍ إن لم يتّسع السطر.
// ============================================================
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

export default function MonthField({ value, onChange, max, label = "الشهر", className = "" }: {
  value: string; onChange: (v: string) => void;
  /** أقصى شهر مسموح "YYYY-MM" */
  max?: string; label?: string; className?: string;
}) {
  const now = new Date();
  const ok = /^\d{4}-\d{2}$/.test(value);
  const y = ok ? Number(value.slice(0, 4)) : now.getFullYear();
  const m = ok ? Number(value.slice(5, 7)) : now.getMonth() + 1;
  const maxY = max && /^\d{4}-\d{2}$/.test(max) ? Number(max.slice(0, 4)) : null;
  const maxM = max && maxY ? Number(max.slice(5, 7)) : null;
  const lastY = Math.max(maxY ?? now.getFullYear() + 1, y);
  const firstY = Math.min(now.getFullYear() - 8, y);
  const years: number[] = [];
  for (let k = lastY; k >= firstY; k--) years.push(k);
  const emit = (yy: number, mm: number) => {
    if (maxY && maxM && (yy > maxY || (yy === maxY && mm > maxM))) { yy = maxY; mm = maxM; }
    onChange(`${yy}-${String(mm).padStart(2, "0")}`);
  };
  return (
    <span className={`inline-flex flex-wrap gap-1.5 ${className}`}>
      <select className="fld !w-auto min-w-[6.5rem] flex-1" aria-label={label} value={m} onChange={(e) => emit(y, Number(e.target.value))}>
        {MONTHS.map((n, i) => <option key={n} value={i + 1} disabled={!!(maxY && maxM && y === maxY && i + 1 > maxM)}>{n}</option>)}
      </select>
      <select className="fld !w-auto min-w-[4.75rem] flex-1" aria-label={`${label} — السنة`} value={y} onChange={(e) => emit(Number(e.target.value), m)}>
        {years.map((k) => <option key={k} value={k}>{k}</option>)}
      </select>
    </span>
  );
}
