/** وثيق — ردود عبيد من تليجرام على تصعيدات الدعم (المحادثة الإدارية فقط) */
import type { SupabaseClient } from "@supabase/supabase-js";
import { tgSend, tgAnswer } from "@/lib/telegram";
import { processThread, deliver, logEvent } from "./pipeline";

const isAdmin = (chatId: any) => !!process.env.ADMIN_TELEGRAM_CHAT_ID && String(chatId) === String(process.env.ADMIN_TELEGRAM_CHAT_ID);

/** ردّ عبيد على رسالة تصعيد. يعيد true إن كانت الرسالة تخص الدعم (فلا يعالجها البوت كأمر) */
export async function handleOwnerReply(db: SupabaseClient, msg: any): Promise<boolean> {
  if (!isAdmin(msg?.chat?.id)) return false;
  const replyTo = msg?.reply_to_message?.message_id;
  if (!replyTo) return false;
  const { data: ev } = await db.from("support_events").select("thread_id").eq("tg_message_id", replyTo).order("id", { ascending: false }).limit(1).maybeSingle();
  if (!ev?.thread_id) return false;
  const text = String(msg.text || msg.caption || "").trim();
  if (!text) { await tgSend(msg.chat.id, "اكتب قرارك نصًّا (الصوت والصور لا تُرسل للعميل من هنا)."); return true; }
  const { data: thread } = await db.from("support_threads").select("*").eq("id", ev.thread_id).maybeSingle();
  if (!thread) return true;
  await db.from("support_threads").update({ status: "open" }).eq("id", thread.id);
  await logEvent(db, thread.id, "owner", "decision", { text: text.slice(0, 2000) });
  if (text.startsWith("!")) {
    const ok = await deliver(db, thread, text.slice(1).trim(), "owner");
    await tgSend(msg.chat.id, ok ? "✅ أُرسل للعميل كما كتبته." : "⚠️ تعذّر الإرسال — شوف التنبيه السابق.");
    return true;
  }
  await tgSend(msg.chat.id, "👍 وصل قرارك — أصيغه للعميل وأرسله بعد مراجعة المراجع.");
  await processThread(db, thread.id, { ownerInstruction: text });
  return true;
}

/** زر «✅ أرسل» في وضع المسودة */
export async function handleOwnerCallback(db: SupabaseClient, cq: any): Promise<boolean> {
  const data = String(cq?.data || "");
  if (!data.startsWith("sup:")) return false;
  if (!isAdmin(cq?.message?.chat?.id)) { await tgAnswer(cq.id, "غير مصرّح"); return true; }
  const [, action, id] = data.split(":");
  if (action !== "send" || !id) { await tgAnswer(cq.id); return true; }
  const { data: ev } = await db.from("support_events").select("thread_id, detail, type").eq("id", Number(id)).maybeSingle();
  const draft = (ev as any)?.detail?.draft;
  if (!ev || ev.type !== "draft" || !draft) { await tgAnswer(cq.id, "المسودة غير موجودة"); return true; }
  const { data: sentAfter } = await db.from("support_events").select("id").eq("thread_id", ev.thread_id).eq("type", "sent").gt("id", Number(id)).limit(1);
  if (sentAfter?.length) { await tgAnswer(cq.id, "أُرسل رد بعدها — لن أكرر"); return true; }
  const { data: thread } = await db.from("support_threads").select("*").eq("id", ev.thread_id).maybeSingle();
  const ok = thread ? await deliver(db, thread, draft, "agent") : false;
  await tgAnswer(cq.id, ok ? "أُرسل ✅" : "تعذّر الإرسال", !ok);
  return true;
}
