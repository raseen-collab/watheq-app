import { Fragment, jsx as rjsx, jsxs as rjsxs } from "react/jsx-runtime";
import Link from "next/link";
import { splitIcons } from "../emoji-icons";

/* عناصر نصّها ليس للعرض أو لا تقبل عناصر داخلها */
const SKIP = new Set(["textarea", "title", "script", "style", "pre", "text", "input"]);

function icons(s: string, alone: boolean) {
  const ps = splitIcons(s);
  if (!ps) return s;
  /* غلاف واحد: داخل زر مرن (flex) يبقى الرمز ونصّه كتلة واحدة كما كانا */
  return rjsxs("span", {
    className: "wq-t",
    children: ps.map((p, i) => typeof p === "string" ? p : rjsx("svg", {
      viewBox: "0 0 24 24", className: p.fill ? "wq-i wq-dot" : "wq-i", focusable: "false",
      ...(alone ? { role: "img", "aria-label": p.label } : { "aria-hidden": true }),
      children: p.fill ? rjsx("circle", { cx: 12, cy: 12, r: 6, fill: p.fill }) : rjsx("path", { d: p.d as string }),
    }, i)),
  });
}

/** نصّ عنصر مضيف (div/button…): يُستبدل الرمز بأيقونة. المكوّنات تمرّ كما هي. */
export function wrap(type: unknown, props: any) {
  /* رابط Next مكوّن جاهز لا يمرّ من هنا، فنعامله كعنصر */
  if ((typeof type !== "string" && type !== (Link as unknown)) || !props || SKIP.has(type as string)) return props;
  const c = props.children;
  if (type === "option") {
    /* القائمة المنسدلة نصّ فقط: يُحذف الرمز بدل أن يبقى ملوّنًا وحده */
    if (props.value === undefined || c == null) return props;
    const bare = (x: unknown) => { const ps = typeof x === "string" ? splitIcons(x) : null; return ps ? ps.filter((p) => typeof p === "string").join("").replace(/^\s+/, "") : x; };
    return { ...props, children: Array.isArray(c) ? c.map(bare) : bare(c) };
  }
  if (typeof c === "string") {
    /* رسالة كتبها إنسان أو تُرسل كما هي: تُعرض برموزها الأصلية */
    if (typeof props.className === "string" && props.className.includes("whitespace-pre-wrap")) return props;
    const r = icons(c, !props["aria-label"] && !/[\p{L}\p{N}]/u.test(c));
    return r === c ? props : { ...props, children: r };
  }
  if (Array.isArray(c)) {
    let hit = false;
    /* «🛠 طلبات (» + 3 + «)» ثلاث قطع: كان الرمز يغلّف أولاها فتُباعد الأزرار المرنة بينها «( 3)».
       نجمع النص والأرقام المتجاورة قبل التغليف، ونترك مكانها فارغًا حتى لا تتزحزح مواضع البقية. */
    const n: any[] = [...c];
    for (let i = 0; i < n.length; i++) {
      if (typeof n[i] !== "string" && typeof n[i] !== "number") continue;
      let j = i, run = "";
      while (j < n.length && (typeof n[j] === "string" || typeof n[j] === "number")) run += n[j++];
      const r = icons(run, false);
      if (r !== run) { hit = true; n[i] = r; for (let k = i + 1; k < j; k++) n[k] = null; }
      i = j - 1;
    }
    return hit ? { ...props, children: n } : props;
  }
  return props;
}
export { Fragment };
