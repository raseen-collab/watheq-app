/** ============================================================
 *  وثيق — مكتب الدعم: دوال خالصة (بلا شبكة ولا قاعدة) — 6 ديسمبر 2026
 *  تُختبر في tests/support-core.js
 *  ============================================================ */
import OWNER_ONLY from "./owner-only.json";

/** رقم سعودي بصيغة واتساب: 9665XXXXXXXX — يقبل 05… و5… و+966… و00966… */
export function normalizePhone(raw?: string | null): string {
  let d = String(raw || "").replace(/[^\d٠-٩]/g, "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("9660")) d = "966" + d.slice(4);
  if (d.startsWith("05") && d.length === 10) d = "966" + d.slice(1);
  else if (d.startsWith("5") && d.length === 9) d = "966" + d;
  return d;
}

/** ثقة تحويل الفويس (0..1) من احتمالات الكلمات التي يعيدها Scribe */
export function sttConfidence(words: { type?: string; logprob?: number | null }[] | null | undefined, languageProbability?: number | null): number {
  const ws = (words || []).filter((w) => (w.type || "word") === "word" && typeof w.logprob === "number" && Number.isFinite(w.logprob));
  const lp = typeof languageProbability === "number" && Number.isFinite(languageProbability) ? Math.max(0, Math.min(1, languageProbability)) : 1;
  if (!ws.length) return (words || []).length === 0 ? 0 : Math.round(lp * 500) / 1000; // لا احتمالات: نصف ثقة اللغة
  const avg = ws.reduce((s, w) => s + Math.exp(Math.min(0, w.logprob as number)), 0) / ws.length;
  return Math.round(Math.min(avg, lp) * 1000) / 1000;
}

/** الفويس غير واضح: نطلب من العميل كتابة مشكلته بدل أن نخمّن */
export function voiceUnclear(text: string | null | undefined, confidence: number, threshold = 0.55): boolean {
  const t = String(text || "").replace(/\([^)]*\)/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (t.length < 4) return true;
  return confidence < threshold;
}

export const ASK_TO_WRITE =
  "حيّاك الله 🌷 ما وضح لي الصوت كويس. ممكن تكتب لي المشكلة باختصار، وإن أمكن صورة من الشاشة؟ وأخدمك على طول.";

export const HOLDING_REPLY =
  "استلمنا رسالتك، وجاري مراجعتها مع المختص. نرجع لك بالرد في أقرب وقت إن شاء الله 🌷";

/**
 * تنسيق الرد حسب القناة: النموذج قد يكتب Markdown (**عريض**، # عنوان).
 * - تليجرام (HTML): يُهرَّب النص ثم **x** ← <b>x</b>
 * - واتساب: **x** ← *x* (عريض واتساب)
 * - الموقع وحساب عبيد الشخصي: نص عادي بلا علامات
 * يعيد { text } للحفظ في السجل (نص عادي دائمًا) و{ wire } لما يُرسل فعلًا.
 */
export function formatForChannel(raw: string, channel: string): { text: string; wire: string } {
  const base = String(raw || "")
    .replace(/\r\n/g, "\n")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")          // عناوين Markdown
    .replace(/^\s*[-*]\s+/gm, "• ")               // نقاط
    .replace(/__([^_\n]+)__/g, "**$1**")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const plain = base.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/\*\*/g, "");
  if (channel === "telegram") {
    const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const wire = esc(base).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\*\*/g, "");
    return { text: plain, wire };
  }
  if (channel === "whatsapp") return { text: plain, wire: base.replace(/\*\*([^*\n]+)\*\*/g, "*$1*").replace(/\*\*/g, "") };
  return { text: plain, wire: plain };
}

/** حكم المراجع: JSON صارم — أي شيء غير مفهوم يُعامَل «تصعيد» لا «موافقة» */
export type ReviewVerdict = { verdict: "approve" | "revise" | "escalate"; problems: string[]; notes: string };
export function parseReview(text: string | null | undefined): ReviewVerdict {
  const raw = String(text || "");
  const m = raw.match(/\{[\s\S]*\}/);
  try {
    const j = JSON.parse(m ? m[0] : raw);
    const v = j?.verdict;
    if (v !== "approve" && v !== "revise" && v !== "escalate") throw new Error("verdict");
    return {
      verdict: v,
      problems: Array.isArray(j.problems) ? j.problems.map((x: any) => String(x)).slice(0, 10) : [],
      notes: String(j.notes || "").slice(0, 2000),
    };
  } catch {
    /* ردّ مقطوع (طال النص): الحكم أول حقل في JSON — نأخذه إن ظهر كاملًا. «موافقة» لا تُستنتج من نص مقطوع */
    const v = raw.match(/"verdict"\s*:\s*"(revise|escalate)"/)?.[1] as "revise" | "escalate" | undefined;
    if (v) {
      const probs = [...raw.matchAll(/"((?:[^"\\]|\\.){4,300})"/g)].map((m) => m[1]).filter((x) => !/^(verdict|problems|notes|revise|escalate|approve)$/.test(x)).slice(0, 6);
      return { verdict: v, problems: probs, notes: probs.join(" · ").slice(0, 1500) };
    }
    return { verdict: "escalate", problems: ["ردّ المراجع غير مفهوم"], notes: raw.slice(0, 500) };
  }
}

/** يحذف من نص البلاغ العام (المستودع عام) الأرقام والبريد — أسماء العملاء يمنعها المراجع */
export function scrubPublic(s: string): string {
  return String(s || "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[بريد]")
    .replace(/(?:\+|00)?9665\d{8}|\b05\d{8}\b|\b5\d{8}\b/g, "[جوال]")
    .replace(/\b\d{10}\b/g, "[رقم]")
    .slice(0, 6000);
}

/**
 * ملفات لا يُدمج تعديلها تلقائيًّا أبدًا (قرار عبيد 6 ديسمبر 2026): المال والحسابات
 * والصلاحيات والاشتراكات وقاعدة البيانات والمستندات المالية = إذن منه.
 * المصدر الوحيد: owner-only.json — يقرؤه أيضًا scripts/support-risk.mjs في GitHub Actions.
 */
export const OWNER_ONLY_PATTERNS: RegExp[] = OWNER_ONLY.patterns.map((p) => new RegExp(p));
export function ownerOnlyFiles(files: string[]): string[] {
  return files.filter((f) => OWNER_ONLY_PATTERNS.some((re) => re.test(f)));
}

/** تحويل تاريخ المحادثة إلى أدوار متناوبة لواجهة Claude */
export type Hist = { direction: "in" | "out"; author?: string | null; body?: string | null; kind?: string | null; stt_confidence?: number | null };
export function toTurns(hist: Hist[]): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const h of hist) {
    const body = String(h.body || "").trim();
    if (!body) continue;
    const role = h.direction === "in" ? "user" : "assistant";
    const text = h.direction === "in"
      ? (h.kind === "voice" ? `(فويس محوَّل لنص) ${body}` : body)
      : (h.author === "owner" ? `[ردّ عبيد صاحب وثيق بنفسه] ${body}` : body);
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += "\n" + text;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}
