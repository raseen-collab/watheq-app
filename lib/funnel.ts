/**
 * قمع الزوار — التعريف المشترك بين المتصفح والخادم ولوحة الإدارة (7 أكتوبر 2026).
 *
 * أربع محطات، كل واحدة تُسجَّل مرة واحدة لكل جلسة (sid). الجلسة رقم عشوائي
 * في sessionStorage — لا كوكيز ولا بصمة ولا IP. وينتقل من الموقع التسويقي إلى
 * التطبيق في معامل الرابط `wv` لأن النطاقين منفصلان، فتُربط زيارة حراج
 * بفتح التجربة ثم بالتسجيل كمسار واحد.
 */
import { isSignupSource } from "./signup-sources";

export const FUNNEL_EVENTS = ["visit", "demo_open", "signup_view", "signup_submit"] as const;

/**
 * (14 ديسمبر 2026) محطات تشخيص التسجيل — خارج جدول الإعلانات عمدًا (أعمدته
 * القمع الأربعة)، وتُقرأ في نبض المنصة اليومي:
 *  - signup_google: ضغط «المتابعة بقوقل» (كان يُعدّ «ضغط إنشاء» فقط، فلا يُعرف
 *    هل خرج إلى قوقل ولم يرجع، أم كتب بريده وفشل).
 *  - signup_error: رفض إنشاء الحساب برسالة خطأ (بلا نص الخطأ — لا نص حر).
 *  - onboard_view / onboard_done: وصل شاشة نوع الحساب / حفظه فعلًا. الفرق بينهما
 *    هو من سجّل ثم وقف قبل أن يرى لوحته.
 */
export const SIGNUP_DIAG_EVENTS = ["signup_google", "signup_error", "onboard_view", "onboard_done"] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number] | (typeof SIGNUP_DIAG_EVENTS)[number];
const ALL_EVENTS: readonly string[] = [...FUNNEL_EVENTS, ...SIGNUP_DIAG_EVENTS];

export const FUNNEL_LABELS: Record<(typeof FUNNEL_EVENTS)[number], string> = {
  visit: "زار الموقع",
  demo_open: "فتح التجربة",
  signup_view: "وصل صفحة التسجيل",
  signup_submit: "ضغط إنشاء الحساب",
};

const SID_RE = /^[A-Za-z0-9]{10,40}$/;
export const isSid = (v: unknown): v is string => typeof v === "string" && SID_RE.test(v);

/**
 * زواحف تشغّل JavaScript (Googlebot وأدوات الفحص) — زيارتها ليست زائرًا.
 * معاينات روابط واتساب وتليجرام لا تشغّل JS أصلًا فلا تصل هنا، ولا تُذكر
 * أسماؤها عمدًا: متصفح تليجرام الداخلي يحمل «Telegram» في وكيله وهو زائر حقيقي.
 */
const BOT_RE = /bot\/|bot;|\+https?:|crawl|spider|slurp|headless|lighthouse|pingdom|curl|wget|python|axios|node-fetch/i;
export const isBotAgent = (ua?: string | null): boolean => !ua || BOT_RE.test(ua);

export type FunnelRow = { event: FunnelEvent; src: string | null; path: string | null; sid: string };

/**
 * يتحقق من جسم الطلب ويعيد الصف الجاهز للإدراج، أو null إن كان أي حقل غير
 * مقبول. الطلب عام بلا جلسة، فلا يُقبل نص حر في أي عمود.
 */
export function parseFunnelBody(raw: string): FunnelRow | null {
  if (!raw || raw.length > 1000) return null;
  let b: any;
  try { b = JSON.parse(raw); } catch { return null; }
  if (!b || typeof b !== "object") return null;
  const event = b.e;
  if (!ALL_EVENTS.includes(event)) return null;
  if (!isSid(b.v)) return null;
  /* skip ليس قناة: هو «أفضّل عدم الذكر» في نموذج التسجيل */
  const src = isSignupSource(b.s) && b.s !== "skip" ? String(b.s) : null;
  let path: string | null = null;
  if (typeof b.p === "string" && b.p.startsWith("/") && !b.p.startsWith("//")) {
    path = b.p.split(/[?#]/)[0].replace(/[^\w\-./]/g, "").slice(0, 80) || "/";
  }
  return { event, src, path, sid: b.v };
}

/** عدّ القمع لفترة: لكل مصدر عدد الجلسات في كل محطة */
export function summarizeFunnel(rows: { event: string; src: string | null; at: string }[], sinceMs: number) {
  type Step = (typeof FUNNEL_EVENTS)[number];
  const by: Record<string, Record<Step, number>> = {};
  const total: Record<Step, number> = { visit: 0, demo_open: 0, signup_view: 0, signup_submit: 0 };
  for (const r of rows) {
    if (Date.parse(r.at) < sinceMs) continue;
    if (!(FUNNEL_EVENTS as readonly string[]).includes(r.event)) continue;
    const k = r.src || "";
    by[k] ||= { visit: 0, demo_open: 0, signup_view: 0, signup_submit: 0 };
    by[k][r.event as Step]++;
    total[r.event as Step]++;
  }
  return { by, total };
}

/**
 * (14 ديسمبر 2026) صحة التسجيل — سطور نبض المنصة اليومي.
 *
 * السبب: توقف إنشاء الحسابات من 4 ديسمبر ولم يكن في أي مكان ما يفرّق بين
 * «لا أحد يحاول» و«يحاولون ويفشلون». الأرقام جلسات مميّزة (sid) لا ضغطات.
 *  - events: محطات الفترة (أي نوع).
 *  - created: الحسابات التي أُنشئت في الفترة نفسها (بلا الموظفين).
 *  - stuck: حسابات أُنشئت ولم تحفظ نوع الحساب بعد (اسم للعرض فقط).
 */
export function signupHealthLines(
  events: { event: string; sid: string }[],
  created: number,
  stuck: { name: string | null }[],
  days: number,
): string[] {
  const sids = (e: string) => new Set(events.filter((r) => r.event === e).map((r) => r.sid));
  const view = sids("signup_view"), submit = sids("signup_submit"), google = sids("signup_google"),
    err = sids("signup_error"), obView = sids("onboard_view"), obDone = sids("onboard_done");
  const email = [...submit].filter((s) => !google.has(s)).length;
  const L: string[] = [];
  L.push(`🧭 <b>التسجيل آخر ${days} أيام</b>: وصل صفحة التسجيل ${view.size} · أنشأ بالبريد ${email} · بقوقل ${google.size}`
    + (err.size ? ` · رُفض ${err.size}` : "") + ` · حسابات أُنشئت <b>${created}</b>`
    + (obView.size || obDone.size ? ` · وصل شاشة نوع الحساب ${obView.size} وأكملها ${obDone.size}` : ""));
  const tries = email + google.size;
  if (tries >= 2 && created === 0) {
    L.push(`⚠️ <b>${tries} محاولات إنشاء حساب بلا أي حساب جديد</b> — افحص التسجيل الآن.`);
  } else if (err.size >= 2) {
    L.push(`⚠️ رُفض إنشاء الحساب ${err.size} مرات — راجع رسائل الخطأ في Sentry.`);
  }
  if (stuck.length) {
    const names = stuck.slice(0, 5).map((s) => (s.name || "بلا اسم").replace(/[<>&]/g, "")).join("، ");
    L.push(`⏸ سجّلوا ولم يختاروا نوع الحساب: <b>${stuck.length}</b> (${names}${stuck.length > 5 ? "…" : ""}) — بريدهم في لوحة الإدارة.`);
  }
  return L;
}
