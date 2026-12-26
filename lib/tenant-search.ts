// ============================================================
// وثيق — البحث عن مستأجر أو مالك أو وحدة (26 ديسمبر 2026)
//
// قاعدة واحدة لكل خانات البحث (صفحة العقار، نظرة عامة، بوت تليجرام، الجمعية).
// كان الشرط «ما كُتب كما هو داخل الخانة»، فيفشل في الاستعمال اليومي:
//   «محمد الدوسري»  والاسم «محمد سعد الدوسري»         لا نتائج
//   «‎+966 50 123 4567» والجوال «0501234567»           لا نتائج
//   «شقة 5»         والوحدة «5»                        لا نتائج
//   «5»             يُظهر كل المستأجرين: كل جوال سعودي فيه 5
// الآن كل كلمة وحدها، والجوال بأي صيغة، والرقم القصير رقم وحدة لا جزء جوال.
// ============================================================
import { normalizeSearch } from "@/lib/utils";
import { words, bare, oneOff } from "@/lib/property-search";

export type Searchable = {
  name?: unknown;
  unit?: unknown;
  /** جوالات وهويات وأرقام عقود وعدادات */
  codes?: unknown[];
  /** نص يساعد مع غيره ولا يكفي وحده (اسم العقار): «محمد النعيم» */
  extra?: unknown;
};

/** كلمات تسبق رقم الوحدة: «شقة 5» = «5» */
const UNIT_WORDS = new Set(["شقه", "الشقه", "وحده", "الوحده", "محل", "المحل", "غرفه", "الغرفه", "مكتب", "المكتب", "معرض", "دور", "رقم", "فيلا", "مستودع"]);
const isNum = (w: string) => /^\d+$/.test(w);
const digits = (v: unknown) => normalizeSearch(v).replace(/\D/g, "");
/** 0501234567 · 966501234567 · 00966… · 501234567 ← 501234567 */
const phoneCore = (d: string) => d.replace(/^00/, "").replace(/^966(?=5)/, "").replace(/^0(?=5)/, "");

type Prep = { name: string[]; glued: string; unit: string[]; unitRaw: string; codesRaw: string[]; codesNum: string[]; extra: string[] };
function prep(x: Searchable): Prep {
  const name = words(x.name), codes = (x.codes || []).filter((v) => v !== null && v !== undefined && v !== "");
  return { name, glued: name.join(""), unit: words(x.unit), unitRaw: normalizeSearch(x.unit), extra: words(x.extra),
    codesRaw: codes.map(normalizeSearch), codesNum: codes.map(digits).filter(Boolean).flatMap((d) => [d, phoneCore(d)]) };
}

const inWords = (w: string, hay: string[], loose: boolean) => {
  const b = bare(w);
  return hay.some((h) => h.includes(w) || bare(h).includes(b) || (loose && b.length >= 4 && oneOff(b, bare(h))));
};

/** يعيد المطابق بترتيبه الأصلي. نص فارغ = الكل. */
export function searchTenants<T>(list: T[], query: string, of: (x: T) => Searchable): T[] {
  const raw = normalizeSearch(query);
  if (!raw) return list;
  const rows = list.map((x) => ({ x, p: prep(of(x)) }));

  /* رقم كامل (جوال أو هوية أو عقد) بأي فواصل */
  const compact = raw.replace(/[\s()+\-.\/]/g, "");
  if (/^\d{4,}$/.test(compact)) {
    const core = phoneCore(compact);
    return rows.filter(({ p }) => p.codesNum.some((d) => d.includes(compact) || (core.length >= 4 && d.includes(core))) || p.unit.includes(compact)
      || p.unitRaw.includes(compact)).map((r) => r.x);
  }

  let ws = words(query);
  if (!ws.length) return [];
  const hasNum = ws.some(isNum);
  if (hasNum) { const rest = ws.filter((w) => !UNIT_WORDS.has(w)); if (rest.length) ws = rest; }

  const run = (loose: boolean, exactUnit: boolean) => rows.filter(({ p }) => {
    let own = false;
    for (const w of ws) {
      let a: boolean;
      if (isNum(w)) {
        /* حتى 3 خانات: رقم وحدة. «05…» بداية جوال. 4 فأكثر: أي رقم محفوظ */
        a = (exactUnit ? p.unit.includes(w) : p.unit.some((u) => u.startsWith(w)))
          || (w.length >= 4 && p.codesNum.some((d) => d.includes(w)))
          || (/^05/.test(w) && p.codesNum.some((d) => d.startsWith(w) || (d.length === 9 && d.startsWith(w.slice(1)))));
      } else a = inWords(w, p.name, loose) || (w.length >= 4 && p.glued.includes(bare(w))) || p.unit.some((u) => u.startsWith(w));
      if (a) { own = true; continue; }
      if (p.extra.some((h) => (isNum(w) ? h === w : h.startsWith(w) || bare(h).startsWith(bare(w))))) continue;
      return false;
    }
    return own;
  }).map((r) => r.x);

  /* النص كما هو داخل رقم فيه حروف (عقد «EJ-12» أو وحدة «A-5») */
  const literal = /\d/.test(raw) && !isNum(raw) ? rows.filter(({ p }) => p.unitRaw.includes(raw) || p.codesRaw.some((c) => c.includes(raw))).map((r) => r.x) : [];
  const merge = (a: T[]) => (literal.length ? list.filter((x) => a.includes(x) || literal.includes(x)) : a);

  if (hasNum) { const e = merge(run(false, true)); if (e.length) return e; }
  const s = merge(run(false, false));
  if (s.length) return s;
  /* رقم قصير لا وحدة به: يُبحث عنه في بقية الأرقام بدل «لا نتائج» */
  if (isNum(raw) && raw.length === 3) return rows.filter(({ p }) => p.codesNum.some((d) => d.includes(raw))).map((r) => r.x);
  return run(true, false);
}

/** كل كلمات البحث داخل النص بأي ترتيب (سجل العمليات، المعروضات، الصيانة) */
export function textHas(query: string, parts: unknown[]): boolean {
  const need = words(query);
  if (!need.length) return true;
  const hay = parts.flatMap((v) => words(v)), glued = parts.map((v) => words(v).join("")).join("|");
  return need.every((w) => {
    if (isNum(w) && w.length <= 3) return hay.some((h) => h === w || (!isNum(h) && h.includes(w)));
    const b = bare(w);
    return hay.some((h) => h.includes(b)) || (w.length >= 3 && glued.includes(b));
  });
}
