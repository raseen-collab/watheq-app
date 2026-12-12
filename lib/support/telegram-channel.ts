// ============================================================
// وثيق — الدعم الفني على بوت تليجرام (v130، 13 ديسمبر 2026)
//
// نفس موظف الدعم الآلي ومراجعه (v109) بقناة «telegram» — مجاني وبلا رقم جوال.
// جهة الاتصال = رقم محادثة تليجرام. الحساب الذي يقرأ منه الوكيل = صاحب المكتب
// المربوط بهذه المحادثة فقط؛ غير المربوط والموظف يُجابون من دليل الاستخدام.
//
// البوت أصلًا يبحث عن المستأجرين بأي نص يُكتب له، فلا نخطف كل رسالة:
// «🛟 الدعم الفني» (أو /support أو «دعم») يفتح جلسة 30 دقيقة تذهب فيها
// الرسائل للدعم، وتنتهي بزر «انحلّت» أو بانقضاء المدة. الجلسة تتجدد مع كل رسالة.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { debouncedProcess, logEvent } from "./pipeline";
import { tgSend, tgAnswer, navButtons } from "@/lib/telegram";

export const SESSION_MIN = 30;
const RATE = new Map<string, { n: number; t: number }>();
const WINDOW = 10 * 60_000, MAX = 12;

export const SUPPORT_WORDS = /^\/?(support|دعم|الدعم|الدعم الفني|مشكلة|مساعدة فنية)$/i;

/** من يكلّمنا: صاحب مكتب مربوط (يُربط حسابه) أو غيره (دليل الاستخدام فقط) */
export type TgAsker = { chatId: string; name: string | null; officeId: string | null };

async function threadOf(db: SupabaseClient, a: TgAsker) {
  const { data } = await db.from("support_threads").select("*").eq("channel", "telegram").eq("contact", a.chatId).maybeSingle();
  if (data) {
    if ((data as any).user_id !== a.officeId || (a.name && (data as any).contact_name !== a.name))
      await db.from("support_threads").update({ user_id: a.officeId, contact_name: a.name || (data as any).contact_name }).eq("id", (data as any).id);
    return { ...(data as any), user_id: a.officeId };
  }
  const ins = await db.from("support_threads").insert({ channel: "telegram", contact: a.chatId, contact_name: a.name, user_id: a.officeId }).select("*").single();
  if (ins.data) return ins.data as any;
  /* سباق رسالتين: القيد الفريد يمنع محادثتين */
  const again = await db.from("support_threads").select("*").eq("channel", "telegram").eq("contact", a.chatId).maybeSingle();
  return (again.data as any) || null;
}

/** هل المحادثة في جلسة دعم مفتوحة؟ (نص حر يذهب للدعم لا للبحث) */
export async function inSupportSession(db: SupabaseClient, chatId: string | number): Promise<boolean> {
  const { data } = await db.from("support_threads").select("session_until").eq("channel", "telegram").eq("contact", String(chatId)).maybeSingle();
  const u = (data as any)?.session_until;
  return !!u && new Date(u).getTime() > Date.now();
}

/** «🛟 الدعم الفني»: يفتح الجلسة ويطلب كتابة المشكلة */
export async function startSupport(db: SupabaseClient, a: TgAsker) {
  const th = await threadOf(db, a);
  if (!th) return tgSend(a.chatId, "تعذّر فتح الدعم الآن — جرّب بعد دقيقة.");
  await db.from("support_threads").update({ session_until: new Date(Date.now() + SESSION_MIN * 60_000).toISOString(), status: th.status === "closed" ? "open" : th.status }).eq("id", th.id);
  await logEvent(db, th.id, "system", "session_start", { channel: "telegram" });
  return tgSend(a.chatId,
    "🛟 <b>الدعم الفني</b>\n\nاكتب مشكلتك كما هي في رسالة — مثل: «المتأخر على وحدة 4 في عمارة النعيم 1,250 وهو عليه 850»."
    + (a.officeId ? "\n\nنشوف أرقام حسابك ونرد عليك هنا بالخطوات." : "\n\nحسابك في وثيق غير مربوط بهذا البوت، فنرد بالخطوات العامة. لنرى أرقامك: «الإعدادات ← ربط تليجرام» في وثيق.")
    + "\n\nما يحتاج قرارًا (الأسعار، الاسترجاع، تعديل مالي) يُرفع لصاحب وثيق مباشرة.",
    [[{ text: "↩️ إلغاء", callback_data: "cs:end" }]]);
}

/** رسالة داخل الجلسة ← تُحفظ ← المعالجة في الخلفية (الوكيل ← المراجع ← الرد هنا) */
export async function supportInbound(db: SupabaseClient, a: TgAsker, text: string, providerId: string | null, bg: (p: Promise<unknown>) => void) {
  const now = Date.now();
  const cur = RATE.get(a.chatId);
  if (cur && now - cur.t < WINDOW) {
    if (cur.n >= MAX) return tgSend(a.chatId, "أرسلت رسائل كثيرة للتو — انتظر الرد أو جرّب بعد دقائق.");
    cur.n++;
  } else RATE.set(a.chatId, { n: 1, t: now });
  if (RATE.size > 5000) RATE.clear();

  const body = String(text || "").replace(/\u0000/g, "").trim().slice(0, 2000);
  if (body.length < 2) return tgSend(a.chatId, "اكتب مشكلتك في رسالة نصية.");
  const th = await threadOf(db, a);
  if (!th) return tgSend(a.chatId, "تعذّر الإرسال الآن — جرّب بعد قليل.");
  const nowISO = new Date().toISOString();
  await db.from("support_threads").update({
    last_inbound_at: nowISO, session_until: new Date(now + SESSION_MIN * 60_000).toISOString(),
    status: th.status === "closed" ? "open" : th.status,
  }).eq("id", th.id);
  const { data: msg, error } = await db.from("support_messages")
    .insert({ thread_id: th.id, direction: "in", kind: "text", body, author: "customer", provider_msg_id: providerId })
    .select("id").single();
  if (error || !msg) {
    /* تكرار نفس تحديث تليجرام (أعاد إرساله) — القيد الفريد يمنعه: لا شيء نفعله */
    if (String(error?.message || "").includes("duplicate")) return;
    return tgSend(a.chatId, "تعذّر الإرسال الآن — جرّب بعد قليل.");
  }
  await logEvent(db, th.id, "system", "received", { channel: "telegram", chars: body.length });

  if (String(process.env.SUPPORT_MODE || "auto") === "off") {
    const chat = process.env.ADMIN_TELEGRAM_CHAT_ID;
    const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (chat) await tgSend(chat, `🛟 <b>سؤال دعم من تليجرام</b> (الوكيل موقوف)\n${esc(a.name || a.chatId)}\n\n${esc(body.slice(0, 1500))}`);
    return tgSend(a.chatId, "وصلت رسالتك ✅ نرد عليك هنا قريبًا.");
  }
  bg(debouncedProcess(db, th.id, (msg as any).id, 3000));
}

/** أزرار الجلسة: cs:end (انحلّت/إلغاء) · cs:more (سؤال آخر) · cs:start (فتح) */
export async function supportCallback(db: SupabaseClient, cq: any, a: TgAsker) {
  const data = String(cq?.data || "");
  await tgAnswer(cq.id);
  if (data === "cs:start" || data === "cs:more") return startSupport(db, a);
  if (data === "cs:end") {
    const { data: th } = await db.from("support_threads").select("id").eq("channel", "telegram").eq("contact", a.chatId).maybeSingle();
    if (th) {
      await db.from("support_threads").update({ session_until: null }).eq("id", (th as any).id);
      await logEvent(db, (th as any).id, "system", "session_end", { channel: "telegram" });
    }
    return a.officeId
      ? tgSend(a.chatId, "تمام ✅ رجعنا للقائمة — اكتب اسم مستأجر للبحث، أو اختر:", navButtons())
      : tgSend(a.chatId, "تمام ✅ إذا احتجت شيئًا اضغط «🛟 الدعم الفني».", [[{ text: "🛟 الدعم الفني", callback_data: "cs:start" }]]);
  }
}
