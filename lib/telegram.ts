/** ============================================================
 *  وثيق — طبقة تليجرام (نسخة تفاعلية)
 *  متوافقة مع الكود القديم: sendTelegram لا تزال موجودة.
 *  ============================================================ */

import * as Sentry from "@sentry/nextjs";

const BOT_TOKEN = () => process.env.TELEGRAM_BOT_TOKEN || "";
const api = (method: string) => `https://api.telegram.org/bot${BOT_TOKEN()}/${method}`;

export type TgButton = { text: string; callback_data?: string; url?: string };
export type TgKeyboard = TgButton[][];

/** استدعاء عام لأي دالة في واجهة تليجرام */
async function call(method: string, payload: Record<string, any>) {
  const token = BOT_TOKEN();
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN غير مضبوط" };
  try {
    const res = await fetch(api(method), {
      method: "POST",
      cache: "no-store",   /* رسالتان متطابقتان في يومين كانت الثانية تُرجع ردّ الأولى المحفوظ ولا تُرسل */
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data?.ok) return { ok: true, result: data.result };
    return reportFail(method, data?.description || "فشل الطلب");
  } catch (e: any) {
    return reportFail(method, String(e?.message || e));
  }
}

/**
 * 30 سبتمبر 2026: كل فشل إرسال كان يُبتلع بصمت — رسالة مرفوضة لوسم HTML مكسور
 * أو محادثة حظرت البوت لا يعرف بها أحد. نرسله لـSentry (بلا نص الرسالة: فيه
 * أسماء ومبالغ). «message is not modified» ليس عطلًا: نقرة على زرّ بنفس المحتوى.
 */
function reportFail(method: string, error: string) {
  if (!/message is not modified/i.test(error)) {
    console.error(`telegram ${method} failed:`, error);
    try {
      Sentry.captureMessage(`telegram ${method} failed: ${error.slice(0, 200)}`, { level: "warning", tags: { telegram_method: method } });
    } catch { /* المراقبة لا تُسقط الإرسال */ }
  }
  return { ok: false, error };
}

/** إرسال رسالة جديدة (مع أزرار اختيارية) */
/**
 * تليجرام يرفض أي رسالة فوق 4096 حرفًا — ويُرجع خطأً فتسقط الرسالة كلها.
 * مكتب بـ160 وحدة يتجاوز الحد في يوم مزدحم بسهولة. نقسّم على حدود
 * الأسطر (لا في منتصف وسم HTML) ونرسل القطع بالترتيب، والأزرار على
 * الأخيرة فقط. الرسائل القصيرة تمرّ كما كانت تمامًا.
 */
const TG_MAX = 3900;
/**
 * إصلاح HTML بعد أي قصّ: يحذف وسمًا مشطورًا في الذيل ويغلق ما بقي مفتوحًا.
 * تليجرام يرفض الرسالة كلها إن اختلّ الترميز — فلا يصل شيء للمكتب.
 */
function balanceHtml(s: string): string {
  let out = s.replace(/<\/?[a-zA-Z]*$/, "");
  const open: string[] = [];
  for (const m of out.matchAll(/<(\/?)([a-zA-Z]+)[^>]*>/g)) {
    const [, slash, tag] = m;
    const k = tag.toLowerCase();
    if (slash) { const i = open.lastIndexOf(k); if (i >= 0) open.splice(i, 1); }
    else if (["b", "i", "u", "s", "code", "pre", "a"].includes(k)) open.push(k);
  }
  return out + open.reverse().map((k) => `</${k}>`).join("");
}

function splitTelegram(text: string): string[] {
  if (text.length <= TG_MAX) return [text];
  const out: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    /* سطر واحد أطول من الحد: القصّ قد يشطر وسمًا — نوازنه */
    const piece = line.length > TG_MAX ? balanceHtml(line.slice(0, TG_MAX)) : line;
    if ((cur + "\n" + piece).length > TG_MAX && cur) { out.push(cur); cur = piece; }
    else cur = cur ? cur + "\n" + piece : piece;
  }
  if (cur) out.push(cur);
  return out.map(balanceHtml);
}

/**
 * حارس أخير على طول الرسالة.
 *
 * تليجرام يرفض أي رسالة فوق 4096 حرفًا بالكامل — فلا يصل شيء. مكتب بمئات
 * المتأخرين كان ينتج 18 ألف حرف، أي أن التقرير يفشل عند من يحتاجه أكثر.
 * التقارير مقصوصة عند مصدرها، وهذا يحمي أي رسالة جديدة تُنسى.
 */
/**
 * قصّ آمن لـHTML.
 *
 * القصّ عند حرف خام قد يشطر وسمًا («…<b» بلا إغلاق) أو يترك وسمًا مفتوحًا،
 * فيرفض تليجرام الرسالة كلها بخطأ «Can't parse entities» — ويبقى الزرّ بلا
 * استجابة أمام المكتب. نقصّ ثم نُصلح: نحذف أي وسم مشطور، ونغلق ما بقي
 * مفتوحًا بترتيب عكسي.
 */
function clipTg(t: string): string {
  const MAX = 4000;
  if (!t || t.length <= MAX) return t;
  let cut = t.slice(0, MAX);
  const nl = cut.lastIndexOf("\n");
  if (nl > MAX * 0.6) cut = cut.slice(0, nl);

  return balanceHtml(cut) + "\n\n<i>… بقية القائمة في اللوحة.</i>";
}

/** للفحص فقط — يُصدَّران ليُختبر القصّ والتقسيم مباشرةً */
export const __clipTgForTest = clipTg;
export const __splitForTest = splitTelegram;

export async function tgSend(chatId: string | number, text: string, buttons?: TgKeyboard) {
  const parts = splitTelegram(text);
  let last: any = null;
  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    last = await call("sendMessage", {
      chat_id: chatId,
      text: parts.length > 1 ? `${parts[i]}${isLast ? "" : "\n…"}` : parts[i],
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(buttons && isLast ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
    if (!last?.ok) return last;
  }
  return last;
}

/** تعديل رسالة قائمة (بعد ضغط زر) بدل إرسال رسالة جديدة */
export async function tgEdit(
  chatId: string | number,
  messageId: number,
  text: string,
  buttons?: TgKeyboard
) {
  /* editMessageText لا يقبل التقسيم كما يفعل الإرسال: النص فوق الحد يفشل
     التعديل كليًّا فيبقى الزر بلا استجابة. نقصّه بدل أن يُرفض. */
  return call("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: clipTg(text),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
  });
}

/** إنهاء مؤشّر التحميل الدائري على الزر (وإظهار تنبيه اختياري) */
export async function tgAnswer(callbackQueryId: string, text?: string, alert = false) {
  return call("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text, show_alert: alert } : {}),
  });
}

/** قائمة الأوامر التي تظهر في زر (/) داخل تليجرام */
export async function tgSetCommands() {
  return call("setMyCommands", {
    commands: [
      { command: "today", description: "استحقاقات اليوم والقريبة" },
      { command: "late", description: "المتأخرات" },
      { command: "status", description: "حالة العقود" },
      { command: "summary", description: "ملخّص شامل" },
      { command: "menu", description: "القائمة الرئيسية" },
      { command: "help", description: "المساعدة" },
      { command: "support", description: "🛟 الدعم الفني" },
    ],
  });
}

/** (v130) أنواع التحديثات: رسائل البوت + «تليجرام للأعمال» (رسائل الحساب الشخصي المربوط بالبوت) */
export const TG_UPDATES = ["message", "callback_query", "business_connection", "business_message"];

/** ربط الـ webhook بالسيرفر (يُستدعى مرة واحدة من /api/telegram/setup) */
export async function tgSetWebhook(url: string, secret: string, dropPending = true) {
  return call("setWebhook", {
    url,
    secret_token: secret,
    allowed_updates: TG_UPDATES,
    drop_pending_updates: dropPending,
  });
}

/**
 * (23 نوفمبر) إرسال ملف — للنسخة الاحتياطية الأسبوعية خارج Supabase.
 * حد تليجرام للبوت 50MB؛ مسار النسخة يرفض ما فوق 45MB قبل الوصول هنا.
 */
export async function tgSendDocument(chatId: string | number, file: Buffer, filename: string, caption?: string) {
  if (!BOT_TOKEN()) return { ok: false, error: "TELEGRAM_BOT_TOKEN غير مضبوط" };
  try {
    const fd = new FormData();
    fd.append("chat_id", String(chatId));
    if (caption) { fd.append("caption", caption.slice(0, 1000)); fd.append("parse_mode", "HTML"); }
    fd.append("document", new Blob([new Uint8Array(file)], { type: "application/octet-stream" }), filename);
    const res = await fetch(api("sendDocument"), { method: "POST", cache: "no-store", body: fd });
    const data = await res.json();
    if (data?.ok) return { ok: true };
    return reportFail("sendDocument", data?.description || "فشل الطلب");
  } catch (e: any) {
    return reportFail("sendDocument", String(e?.message || e));
  }
}

/** ===== توافق مع الكود القديم ===== */
export async function sendTelegram(chatId: string, text: string) {
  return tgSend(chatId, text);
}

export const WATHEQ_TELEGRAM = "+966550165210";
export const WATHEQ_EMAIL = "watheqdocs@gmail.com";

/** أزرار التنقّل المشتركة (تظهر أسفل كل تقرير) */
export const navButtons = (): TgKeyboard => [
  [
    { text: "📅 اليوم", callback_data: "cmd:today" },
    { text: "⚠️ المتأخرات", callback_data: "cmd:late" },
  ],
  [{ text: "📊 ملخّص شامل", callback_data: "cmd:summary" }],
  [{ text: "🛟 الدعم الفني", callback_data: "cs:start" }],
];


/* ======================= (v130) تليجرام للأعمال =======================
   عبيد يربط بوت وثيق بحسابه الشخصي (الإعدادات ← تليجرام للأعمال ← روبوتات المحادثة)،
   فتصل رسائل عملائه للبوت ويرد عنه موظف الدعم الآلي. */

/** رد من الحساب الشخصي عبر اتصال الأعمال — نص عادي بلا HTML */
export async function tgSendBusiness(connectionId: string, chatId: string | number, text: string) {
  const parts = splitTelegram(text);
  let last: any = null;
  for (const part of parts) {
    last = await call("sendMessage", { business_connection_id: connectionId, chat_id: chatId, text: part, disable_web_page_preview: true });
    if (!last?.ok) return last;
  }
  return last;
}

/** صاحب اتصال الأعمال وصلاحياته */
export async function tgGetBusinessConnection(connectionId: string) {
  return call("getBusinessConnection", { business_connection_id: connectionId });
}

/**
 * ربط تلقائي لأنواع التحديثات الجديدة: الـ webhook كان مضبوطًا على الرسائل والأزرار فقط،
 * فرسائل «تليجرام للأعمال» لا تصل. أول تحديث بعد النشر يفحص ويصلح — بلا إسقاط المعلّق.
 */
let webhookChecked = false;
export async function tgEnsureWebhookUpdates(secret: string) {
  if (webhookChecked) return;
  webhookChecked = true;
  const info: any = await call("getWebhookInfo", {});
  const url = info?.result?.url;
  const have: string[] = info?.result?.allowed_updates || [];
  if (!info?.ok || !url) return;
  if (TG_UPDATES.every((u) => have.includes(u))) return;
  await tgSetWebhook(url, secret, false);
  await tgSetCommands();
}
