/**
 * خط وثيق من موقعنا لا من قوقل (26 ديسمبر 2026): لا انتظار لموقع آخر على الشبكة الضعيفة.
 * الملفات في public/fonts/plex-1 (IBM Plex Sans Arabic — رخصة SIL OFL). تغيّرت الملفات؟ مجلد جديد plex-2: المتصفح يحفظها سنة.
 */
const RANGES: Record<string, string> = {
  "arabic": "U+600-6FF, U+750-77F, U+8A0-8FF, U+FB50-FDFF, U+FE70-FEFC",
  "latin": "U+20-7E, U+A0-FF, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2039-203A, U+20AC, U+2122, U+2212",
  "extra": "U+2190-2199, U+2260, U+2264-2265, U+2713"
};
export const FONT_ORIGIN = "https://app.watheqapp.com";
/** قواعد الخط للمستندات — بعنوان كامل: المستند يُفتح في نافذة فارغة أو ملف محفوظ */
export const fontFaces = (origin = FONT_ORIGIN) => Object.entries(RANGES).flatMap(([s, r]) => [400, 500, 600, 700].map((w) =>
  `@font-face{font-family:"IBM Plex Sans Arabic";font-weight:${w};font-display:swap;src:url(${origin}/fonts/plex-1/${s}-${w}.woff2) format("woff2");unicode-range:${r}}`)).join("");
