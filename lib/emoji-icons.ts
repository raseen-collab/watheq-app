// ============================================================
// وثيق — الرموز الملوّنة تصير أيقونات خطّية على الشاشة (26 ديسمبر 2026)
//
// النصوص تبقى كما هي في الكود والرسائل (واتساب وتيليجرام يستلمان الرمز الأصلي).
// التحويل عند الرسم فقط: في التطبيق عبر lib/jsx، وفي صفحات الروابط العامة عبر
// iconizeHtml. رمز بلا شكل مقابل (👋 🌷 …) يبقى كما هو.
// ============================================================
import { EMOJI_ICON, ICON_D } from "./icon-shapes";

/** دوائر الحالة: لونها هو المعنى، فتبقى ملوّنة */
export const DOTS: Record<string, [string, string]> = {
  "🔴": ["#C4392F", "عاجل"], "🟠": ["#C66A12", "مهم"], "🟡": ["#C9971C", "انتبه"], "🟢": ["#1F8A57", "سليم"],
  "🔵": ["#2F6FB3", "معلومة"], "🟣": ["#7A55A8", "أخرى"], "⚪": ["#A3ABA8", "محايد"],
};
const KEYS = [...Object.keys(EMOJI_ICON), ...Object.keys(DOTS)];
const SRC = `(${KEYS.join("|")})\\uFE0F?`;
const HAS = new RegExp(SRC, "u");
const SPLIT = new RegExp(SRC, "gu");

export type Piece = string | { d: string | null; fill: string | null; label: string };

/** null = لا رمز فيه (الغالب) فلا يُمسّ */
export function splitIcons(s: string): Piece[] | null {
  if (!HAS.test(s)) return null;
  const out: Piece[] = [];
  let at = 0;
  for (const m of s.matchAll(SPLIT)) {
    const i = m.index as number;
    if (i > at) out.push(s.slice(at, i));
    const dot = DOTS[m[1]];
    out.push(dot ? { d: null, fill: dot[0], label: dot[1] } : { d: ICON_D[EMOJI_ICON[m[1]][0]], fill: null, label: EMOJI_ICON[m[1]][1] });
    at = i + m[0].length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}

const SVG_STYLE = "display:inline-block;width:1.2em;height:1.2em;vertical-align:-.24em;flex:none";
const svg = (p: Exclude<Piece, string>) =>
  p.fill
    ? `<svg viewBox="0 0 24 24" aria-hidden="true" style="${SVG_STYLE}"><circle cx="12" cy="12" r="6" fill="${p.fill}"/></svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="${SVG_STYLE}"><path d="${p.d}"/></svg>`;

/** صفحات الروابط (المستأجر، المالك، الفني، المعروض): HTML نصّي كامل */
export function iconizeHtml(html: string): string {
  let skip = "";
  return html.split(/(<!--[\s\S]*?-->|<[^>]*>)/).map((part) => {
    if (part[0] === "<") {
      const t = /^<(\/?)(script|style|textarea|option|title|pre)\b/i.exec(part);
      if (t) { if (t[1]) { if (skip === t[2].toLowerCase()) skip = ""; } else if (!skip) skip = t[2].toLowerCase(); }
      return part;
    }
    if (skip) return part;
    const ps = splitIcons(part);
    return ps ? ps.map((p) => (typeof p === "string" ? p : svg(p))).join("") : part;
  }).join("");
}
