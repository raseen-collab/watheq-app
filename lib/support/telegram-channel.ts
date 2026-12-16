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
import { tgSend, tgAnswer, navButtons, tgGetBusinessConnection } from "@/lib/telegram";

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
    + (a.officeId ? "\n\nنشوف أرقام حسابك ونرد عليك هنا بالخطوات." : "\n\nحسابك في وثيق غير مربوط بهذا البوت، فنرد بالخطوات العامة. لنرى أرقامك: «الإعدادات ← 🔔 التنبيهات ← 📨 بوت تليجرام» في وثيق.")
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


/* ======================= (v130) حساب عبيد الشخصي — «تليجرام للأعمال» =======================
   عبيد يربط البوت بحسابه الشخصي من «الإعدادات ← تليجرام للأعمال ← روبوتات المحادثة»، فتصل
   رسائل عملائه هناك للبوت. الموظف يرد على ما يخص وثيق فقط، ويسكت عن غيره (أداة not_watheq).

   الأمان: أي مشترك في تليجرام يستطيع ربط بوتنا بحسابه هو — فنقبل الاتصال فقط إن كان صاحبه
   عبيد: معرّفه = ADMIN_TELEGRAM_CHAT_ID، أو هو المربوط بحساب إدارة (ADMIN_USER_IDS) في وثيق.
   وإن رد عبيد بنفسه في محادثة: يسكت الموظف فيها 12 ساعة. */

const CONN = new Map<string, { ok: boolean; ownerId: string; t: number }>();
const CONN_TTL = 10 * 60_000;
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function bizOwnerAllowed(db: SupabaseClient, ownerId: string): Promise<boolean> {
  if (!ownerId) return false;
  const adminChat = String(process.env.ADMIN_TELEGRAM_CHAT_ID || "");
  if (adminChat && adminChat === ownerId) return true;
  const admins = String(process.env.ADMIN_USER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!admins.length) return false;
  const { data } = await db.from("profiles").select("id").eq("telegram_chat_id", ownerId).in("id", admins).limit(1);
  return !!(data && data.length);
}

async function connInfo(db: SupabaseClient, connId: string) {
  const c = CONN.get(connId);
  if (c && Date.now() - c.t < CONN_TTL) return c;
  const r: any = await tgGetBusinessConnection(connId);
  const bc = r?.ok ? r.result : null;
  const ownerId = bc?.user?.id != null ? String(bc.user.id) : "";
  const enabled = bc ? bc.is_enabled !== false : false;
  const canReply = bc ? (bc.rights ? bc.rights.can_reply !== false : bc.can_reply !== false) : false;
  const ok = !!bc && enabled && canReply && await bizOwnerAllowed(db, ownerId);
  const v = { ok, ownerId, t: Date.now() };
  CONN.set(connId, v);
  if (CONN.size > 200) CONN.clear();
  return v;
}

/** ربط/فصل/تعديل الاتصال: نخبر عبيد بالحالة، ونرفض غيره */
export async function handleBusinessConnection(db: SupabaseClient, bc: any) {
  if (!bc?.id) return;
  CONN.delete(String(bc.id));
  const ownerId = bc?.user?.id != null ? String(bc.user.id) : "";
  const who = [bc?.user?.first_name, bc?.user?.last_name].filter(Boolean).join(" ") || (bc?.user?.username ? `@${bc.user.username}` : ownerId);
  const admin = process.env.ADMIN_TELEGRAM_CHAT_ID;
  const allowed = await bizOwnerAllowed(db, ownerId);
  if (!admin) return;
  if (!allowed) {
    if (bc.is_enabled !== false) await tgSend(admin, `⚠️ حساب آخر (${esc(who)}) ربط بوت وثيق بحسابه في «تليجرام للأعمال» — تجاهلناه، ولن يرد الموظف على رسائله.`);
    return;
  }
  const canReply = bc.rights ? bc.rights.can_reply !== false : bc.can_reply !== false;
  if (bc.is_enabled === false) return tgSend(admin, "⏸ فُصل بوت وثيق عن حسابك الشخصي — موظف الدعم لن يرد هناك.");
  if (!canReply) return tgSend(admin, "⚠️ ربطت بوت وثيق بحسابك، لكن بدون صلاحية «الرد على الرسائل». فعّلها من: الإعدادات ← تليجرام للأعمال ← روبوتات المحادثة ← وثيق.");
  return tgSend(admin, "✅ <b>ربطت بوت وثيق بحسابك الشخصي.</b>\n\nموظف الدعم يرد الآن على رسائل وثيق التي تصل حسابك، ويسكت عن غيرها. إذا رددت أنت بنفسك في محادثة، يسكت فيها 12 ساعة.");
}

/** رسالة في محادثة يديرها البوت من حساب عبيد */
export async function handleBusinessMessage(db: SupabaseClient, msg: any, bg: (p: Promise<unknown>) => void) {
  const connId = msg?.business_connection_id ? String(msg.business_connection_id) : "";
  if (!connId || msg?.chat?.type !== "private" || msg?.chat?.id == null) return;
  const info = await connInfo(db, connId);
  if (!info.ok) return;
  const customer = String(msg.chat.id);
  const { data: th0 } = await db.from("support_threads").select("*").eq("channel", "telegram_biz").eq("contact", customer).maybeSingle();

  /* عبيد كتب بنفسه في المحادثة: يُسجَّل ويسكت الموظف 12 ساعة */
  if (msg?.from?.id != null && String(msg.from.id) === info.ownerId) {
    if (th0) {
      await db.from("support_threads").update({ owner_active_until: new Date(Date.now() + 12 * 3600_000).toISOString(), last_outbound_at: new Date().toISOString() }).eq("id", (th0 as any).id);
      const body = String(msg.text || msg.caption || "").trim();
      if (body) await db.from("support_messages").insert({ thread_id: (th0 as any).id, direction: "out", kind: "text", body: body.slice(0, 4000), author: "owner", provider_msg_id: `tgbo.${customer}.${msg.message_id}`, processed_at: new Date().toISOString() });
    }
    return;
  }

  const text = String(msg.text || msg.caption || "").replace(/\u0000/g, "").trim().slice(0, 2000);
  if (text.length < 2) return;   // فويس/صورة/ملصق: عبيد يتولاها بنفسه
  const now = Date.now();
  const cur = RATE.get(`b${customer}`);
  if (cur && now - cur.t < WINDOW) { if (cur.n >= MAX) return; cur.n++; } else RATE.set(`b${customer}`, { n: 1, t: now });

  /* المرسل صاحب مكتب ربط بوت وثيق؟ (رقم محادثته مع البوت = معرّفه) — الموظف لا يُربط */
  let officeId: string | null = null;
  const { data: prof } = await db.from("profiles").select("id, org_name, full_name").eq("telegram_chat_id", customer).maybeSingle();
  if ((prof as any)?.id) {
    const { data: tm } = await db.from("team_members").select("owner_id").eq("member_id", (prof as any).id).maybeSingle();
    if (!(tm as any)?.owner_id) officeId = String((prof as any).id);
  }
  const name = (prof as any)?.org_name || (prof as any)?.full_name
    || [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || (msg.from?.username ? `@${msg.from.username}` : null);

  let th: any = th0;
  if (!th) {
    const ins = await db.from("support_threads").insert({ channel: "telegram_biz", contact: customer, contact_name: name, user_id: officeId, business_connection_id: connId }).select("*").single();
    th = ins.data || (await db.from("support_threads").select("*").eq("channel", "telegram_biz").eq("contact", customer).maybeSingle()).data;
    if (!th) return;
  }
  await db.from("support_threads").update({
    user_id: officeId, contact_name: name || th.contact_name, business_connection_id: connId,
    last_inbound_at: new Date().toISOString(), status: th.status === "closed" ? "open" : th.status,
  }).eq("id", th.id);
  const { data: m, error } = await db.from("support_messages")
    .insert({ thread_id: th.id, direction: "in", kind: "text", body: text, author: "customer", provider_msg_id: `tgbin.${customer}.${msg.message_id}` })
    .select("id").single();
  if (error || !m) return;   // تكرار نفس التحديث
  await logEvent(db, th.id, "system", "received", { channel: "telegram_biz", chars: text.length });
  if (String(process.env.SUPPORT_MODE || "auto") === "off" || String(process.env.SUPPORT_BIZ_MODE || "") === "off") return;   // عبيد يراها في حسابه أصلًا
  bg(debouncedProcess(db, th.id, (m as any).id, 7000));
}
