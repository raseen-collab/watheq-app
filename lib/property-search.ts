// ============================================================
// وثيق — البحث عن عقار بالاسم أو المالك أو المدينة (26 ديسمبر 2026، ملاحظة مكتب بأربعين عقارًا)
//
// كان الشرط «النص كله كما هو داخل الاسم»، فيفشل مع أسماء المكاتب الفعلية:
//   «النعيم 2»  والاسم «عمارة النعيم ( 2 )»   (أقواس ومسافات)
//   «ملحم»/«الملحم» و«عبدالكريم»/«عبد الكريم»   (ال التعريف والفصل)
//   «2 نعيم»                                    (ترتيب الكلمات)
// الآن كل كلمة وحدها، بأي ترتيب. وإن لم يطابق شيء نقبل حرفًا زائدًا أو ناقصًا.
// ============================================================
import { normalizeSearch } from "@/lib/utils";

export type SearchableProperty = { id: string; name: string; city?: string | null; owner_name?: string | null };

export const words = (v: unknown) => normalizeSearch(v).replace(/(\p{L})(?=\p{N})|(\p{N})(?=\p{L})/gu, "$1$2 ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
export const bare = (w: string) => (w.length >= 5 && w.startsWith("ال") ? w.slice(2) : w);
const isNum = (w: string) => /^\d+$/.test(w);
/** كلمات عامة في أول أغلب الأسماء: لا تُسقط النتيجة إن لم توجد («عمارة منصور» والاسم «بيت منصور») */
const GENERIC = new Set(["عماره", "العماره", "بيت", "بيوت", "مبني", "المبني", "برج", "مجمع", "عقار", "فيلا", "شقق"]);

export function oneOff(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** 0 = لا يطابق. الأعلى أدقّ. */
function wordScore(w: string, hay: string[], glued: string, loose: boolean): number {
  if (hay.includes(w)) return 4;
  /* الرقم والحرف الواحد: من أول الكلمة فقط — «2» لا يعني «12» */
  if (isNum(w) || w.length === 1) return hay.some((h) => h.startsWith(w)) ? 2 : 0;
  const b = bare(w);
  if (hay.some((h) => h.startsWith(w) || bare(h).startsWith(b))) return 3;
  if (hay.some((h) => h.includes(b)) || (b.length >= 4 && glued.includes(b))) return 2;
  return loose && b.length >= 4 && hay.some((h) => oneOff(b, bare(h))) ? 1 : 0;
}

/** يعيد العقارات المطابقة، الأدقّ أولًا ثم بالاسم. نص فارغ = الكل مرتَّبًا بالاسم. */
export function searchProperties<T extends SearchableProperty>(list: T[], query: string): T[] {
  const byName = (a: T, b: T) => a.name.trim().localeCompare(b.name.trim(), "ar", { numeric: true });
  const need = words(query);
  if (!need.length) return [...list].sort(byName);
  const rows = list.map((p) => {
    const name = words(p.name), rest = words(`${p.owner_name || ""} ${p.city || ""}`);
    return { p, name, rest, gn: name.join(""), gr: rest.join("") };
  });
  const run = (ws: string[], loose: boolean) => rows
    .map((r) => {
      let s = 0;
      for (const w of ws) {
        const a = wordScore(w, r.name, r.gn, loose), b = wordScore(w, r.rest, r.gr, loose);
        if (!a && !b) return { p: r.p, s: 0 };
        s += Math.max(a * 10, b);          // الاسم قبل المالك والمدينة
      }
      return { p: r.p, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || byName(a.p, b.p))
    .map((x) => x.p);
  const core = need.filter((w) => !GENERIC.has(w));
  let out = run(need, false);
  if (!out.length && core.length && core.length < need.length) out = run(core, false);
  if (!out.length) out = run(core.length ? core : need, true);
  return out;
}
