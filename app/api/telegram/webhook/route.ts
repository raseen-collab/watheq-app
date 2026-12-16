import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { handleOwnerReply, handleOwnerCallback } from "@/lib/support/owner";
import { SUPPORT_WORDS, inSupportSession, startSupport, supportInbound, supportCallback, handleBusinessConnection, handleBusinessMessage, type TgAsker } from "@/lib/support/telegram-channel";
import * as Sentry from "@sentry/nextjs";
import { allExpired } from "@/lib/entitlements";
import { createClient } from "@supabase/supabase-js";
import { tgSend, tgEdit, tgAnswer, navButtons, TgKeyboard, tgEnsureWebhookUpdates } from "@/lib/telegram";
import {
  buildReport, getUnpaid, markPaid, buildReminder, sar,
  statusReport, contractsInState, contractCard, payTenantOldest, renewContract, renewalPreview, earlyRenewalMsg, buildNotice, stateLabel, searchTenants } from "@/lib/reports";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { arDate } from "@/lib/documents";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/** تهريب HTML — اسم مستأجر فيه < أو & كان يُسقط رسالة تليجرام كاملة */
const esc = (v: any) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const maxDuration = 300;   // (v109) قرار عبيد على تصعيد دعم يُصاغ ويُراجع في الخلفية (waitUntil)

/** عميل Supabase بصلاحية الخدمة — لأن المُنادي هنا تليجرام وليس مستخدمًا مسجّلًا */
function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false }, global: { fetch: noStoreFetch } }
  );
}
type DB = ReturnType<typeof admin>;

async function findProfileByChat(db: DB, chatId: number | string) {
  const { data } = await db.from("profiles").select("*").eq("telegram_chat_id", String(chatId)).maybeSingle();
  /* الموظف قد يكون ربط البوت قبل قصر الإعدادات على صاحب المكتب: نكشفه هنا
     فلا تخرج أرقام المكتب لمن لم يقرّر صاحبه مشاركتها معه. */
  if (data?.id) {
    const { data: tm } = await db.from("team_members").select("owner_id").eq("member_id", data.id).maybeSingle();
    if (tm?.owner_id) return { ...(data as any), _isStaff: true };
  }
  return data;
}

/** أزرار التقرير: أفعال (لليوم/المتأخرات) + تنقّل */
function reportButtons(scope: string): TgKeyboard {
  const nav: TgKeyboard = [
    [{ text: "📅 اليوم", callback_data: "cmd:today" }, { text: "⚠️ المتأخرات", callback_data: "cmd:late" }],
    [{ text: "📊 ملخّص شامل", callback_data: "cmd:summary" }, { text: "📋 حالة العقود", callback_data: "back:status" }],
  ];
  if (scope === "today" || scope === "late") {
    return [
      [{ text: "✅ سجّل دفعة", callback_data: `paylist:${scope}` }, { text: "🔔 ذكّر مستأجر", callback_data: `remindlist:${scope}` }],
      ...nav,
    ];
  }
  return nav;
}

const backBtn = (scope: string): TgKeyboard[number] => [{ text: "⬅️ رجوع", callback_data: `back:${scope}` }];

/** آخر نقرة لكل (محادثة + زر) — لمنع تكرار الفعل عند النقر المزدوج */
const RECENT_TAPS = new Map<string, number>();

/** الحساب المزدوج (عقارات + جمعيات): اختيار المسار في البوت. في الذاكرة — وإلا فآخر لوحة فُتحت (last_dashboard) */
const TRACK_PREF = new Map<string, "associations" | "properties">();
const withTrack = (p: any) => (p && TRACK_PREF.has(String(p.id)) ? { ...p, _track: TRACK_PREF.get(String(p.id)) } : p);
const trackButtons = (p: any): TgKeyboard => String(p?.account_type || "") === "both"
  ? [[{ text: "🏢 تقارير العقارات", callback_data: "track:p" }, { text: "🏗️ تقارير الجمعيات", callback_data: "track:a" }]] : [];

/** ربط حساب بالرمز */
async function linkAccount(db: DB, chatId: number, codeIn: string, username: string | null) {
  const code = codeIn.toUpperCase();   // الرموز بأحرف كبيرة — من يكتبها بيده قد يصغّرها
  const { data: p } = await db.from("profiles").select("id, telegram_chat_id").eq("telegram_link_code", code).maybeSingle();
  if (!p) return tgSend(chatId, "رمز الربط غير صحيح أو منتهٍ. افتح «الإعدادات» في المنصة واطلب رمزًا جديدًا.");

  /* محادثة واحدة لحساب واحد.
     بدون هذا السطر يبقى ارتباط سابق قائمًا فيصير صفّان بنفس المحادثة،
     والبحث بها يستعمل maybeSingle فيفشل مع صفّين — فيتعطّل البوت
     للحسابين معًا ويقول «حسابك غير مربوط» لمن ربط للتوّ. */
  await db.from("profiles")
    .update({ telegram_chat_id: null, telegram_username: null, telegram_linked_at: null })
    .eq("telegram_chat_id", String(chatId)).neq("id", p.id);

  await db.from("profiles").update({
    telegram_chat_id: String(chatId),
    telegram_username: username,
    telegram_linked_at: new Date().toISOString(),
    telegram_link_code: null,
  }).eq("id", p.id);
  return tgSend(chatId, "✅ <b>تم ربط حسابك بوثيق بنجاح.</b>\n\nيصلك هنا تنبيه قبل كل استحقاق، وتقدر تستعلم وتتحكّم من هنا:", navButtons());
}

const helpText = () => [
  "🤖 <b>أوامر وثيق</b>", "",
  "/today — استحقاقات اليوم والقريبة",
  "/late — المتأخرات",
  "/status — حالة العقود (منتظم/متأخر/تجديد…)",
  "/summary — ملخّص شامل",
  "/menu — القائمة الرئيسية",
  "/support — 🛟 الدعم الفني: اكتب مشكلتك ونرد عليك هنا",
  "/team — رسائل الفريق والمهام المفتوحة",
  "",
  "أو اكتب اسم مستأجر أو رقم جواله مباشرة للبحث.", "",
  "من «حالة العقود» تتحكّم بكل عقد حسب حالته: تذكير، مطالبة، تجديد، أو تسجيل دفعة.",
].join("\n");

// ======================= الرسائل النصّية =======================

/** (v130) من يكلّم البوت — للدعم الفني: صاحب مكتب مربوط يُربط حسابه، وغيره دليل الاستخدام فقط */
function askerOf(chatId: number | string, p: any, from: any): TgAsker {
  const owner = p && !p._isStaff ? p : null;
  const fromName = [from?.first_name, from?.last_name].filter(Boolean).join(" ") || (from?.username ? `@${from.username}` : null);
  return { chatId: String(chatId), officeId: owner?.id ? String(owner.id) : null, name: owner?.org_name || owner?.full_name || fromName };
}
const SUPPORT_BTN: TgKeyboard = [[{ text: "🛟 الدعم الفني", callback_data: "cs:start" }]];
/** يشبه سؤالًا لا اسم مستأجر: 3 كلمات فأكثر أو علامة استفهام */
const looksLikeQuestion = (t: string) => /[؟?]/.test(t) || t.trim().split(/\s+/).filter(Boolean).length >= 3;
const bgSupport = (pr: Promise<unknown>) => waitUntil(pr.catch((e) => Sentry.captureException(e, { tags: { job: "support-telegram" } })));

async function handleMessage(db: DB, msg: any) {
  const chatId = msg.chat?.id;
  const text = String(msg.text || "").trim();
  const username = msg.chat?.username || msg.from?.username || null;
  if (!chatId) return;

  if (text.startsWith("/start")) {
    const code = text.split(/\s+/)[1];
    if (code) return linkAccount(db, chatId, code, username);
    const p = await findProfileByChat(db, chatId);
    /* المنتهي يرى رسالة التجديد لا قائمةً أزرارها معطّلة */
    if (p && allExpired(p as any)) {
      return tgSend(chatId,
        "⏳ <b>اشتراكك في وثيق منتهٍ.</b>\n\nبياناتك محفوظة كما هي، وأوامر البوت متوقّفة حتى التجديد.",
        [[{ text: "💳 جدّد الاشتراك", url: "https://app.watheqapp.com/subscribe" }]]);
    }
    if (p) return tgSend(chatId, "أهلًا بك من جديد 👋 اختر من القائمة:", navButtons());
    return tgSend(chatId, "أهلًا بك في <b>وثيق</b> 👋\n\nلربط حسابك: في منصة وثيق افتح <b>الإعدادات</b> ← «🔔 التنبيهات» ← «📨 بوت تليجرام»، وانسخ الأمر الظاهر وأرسله هنا.\n\nعندك مشكلة أو سؤال؟ اضغط «🛟 الدعم الفني».", SUPPORT_BTN);
  }

  /**
   * استخراج رمز الربط من أي صيغة يرسلها المستخدم.
   *
   * العطل الذي عطّل الربط: صفحة الإعدادات تعطيه «/link ABC123» وزرّ النسخ
   * ينسخها كاملة، بينما البوت كان يقبل الرمز مجرّدًا فقط. وأي نصّ يبدأ
   * بشرطة مائلة يُعامَل أمرًا، و«link» ليس أمرًا معروفًا — فتسقط الرسالة
   * بصمت ويظن المكتب أن الرمز خاطئ.
   *
   * نقبل الآن: «ABC123» · «/link ABC123» · «link ABC123» · وبمسافات زائدة.
   */
  const codeOf = (t: string): string | null => {
    let clean = t.trim()
      .replace(/@\w+/g, " ")                       // لصق مع اسم البوت
      .replace(/^\/?link\b[\s:]*/i, "")            // /link أو link
      .replace(/^(رمز|الرمز|كود|الكود)[\s:]*/i, "")  // «رمز ABC123»
      .trim();
    /* رمز وحيد وسط كلام: نأخذه إن كان هو الشيء الوحيد الذي يشبه رمزًا */
    if (!/^[A-Za-z0-9]{6,12}$/.test(clean)) {
      const cands = clean.split(/\s+/).filter((w) => /^[A-Za-z0-9]{6,12}$/.test(w));
      if (cands.length === 1) clean = cands[0];
    }
    return /^[A-Za-z0-9]{6,12}$/.test(clean) ? clean : null;
  };

  const p = withTrack(await findProfileByChat(db, chatId));

  /* (v130) الدعم الفني — قبل حدّ الاشتراك وحدّ الموظف: المنتهي والموظف وغير المربوط
     يحتاجون الدعم أكثر من غيرهم. داخل الجلسة النص يذهب للدعم لا لبحث المستأجرين. */
  const asker = askerOf(chatId, p, msg.from);
  if (SUPPORT_WORDS.test(text.replace(/@\w+/g, "").trim())) return startSupport(db, asker);
  if (text && !text.startsWith("/") && !(!p && codeOf(text)) && await inSupportSession(db, chatId)) {
    return supportInbound(db, asker, text, msg.message_id ? `tgin.${chatId}.${msg.message_id}` : null, bgSupport);
  }
  if (!text && await inSupportSession(db, chatId)) return tgSend(chatId, "الدعم يستقبل الرسائل النصية — اكتب مشكلتك في رسالة.");

  if (!p) {
    const code = codeOf(text);
    if (code) return linkAccount(db, chatId, code, username);
    /* غير مربوط وكتب سؤالًا: يذهب للدعم مباشرة بلا زر — «أي أحد يرسل عن وثيق يرد عليه الموظف» */
    if (text && !text.startsWith("/") && looksLikeQuestion(text)) {
      await tgSend(chatId, "🛟 وصل سؤالك للدعم الفني — نرد عليك هنا خلال لحظات.");
      return supportInbound(db, asker, text, msg.message_id ? `tgin.${chatId}.${msg.message_id}` : null, bgSupport);
    }
    return tgSend(chatId, "حسابك غير مربوط بعد. في منصة وثيق افتح «الإعدادات» ← «🔔 التنبيهات» ← «📨 بوت تليجرام»، وانسخ الأمر الظاهر وأرسله هنا.\n\nعندك مشكلة أو سؤال؟ اضغط «🛟 الدعم الفني».", SUPPORT_BTN);
  }
  /**
   * الاشتراك المنتهي: البوت يتوقّف.
   *
   * كان يعمل كاملًا لمن انتهى اشتراكه — يقرأ الأرقام ويسجّل الدفعات —
   * بينما اللوحة تقيّده. القطع هنا يجعل الحدّ واحدًا في الواجهتين.
   *
   * والتجربة المجانية ليست «منتهية»: subState تُرجع لها paid=false مع
   * kind=trial، فالقطع على «expired» وحدها — وإلا قُطع عن كل مجرِّب.
   * وكذلك فترة السماح تبقى عاملة كاملةً.
   */
  /* الحساب المزدوج: يتوقّف البوت حين ينتهي المنتجان كلاهما (v67) */
  if (allExpired(p as any)) {
    return tgSend(chatId,
      "⏳ <b>اشتراكك في وثيق منتهٍ.</b>\n\n"
      + "بياناتك محفوظة كما هي ولم يُحذف منها شيء، لكن تنبيهات البوت وأوامره متوقّفة حتى التجديد.\n\n"
      + "للتجديد اضغط الزر أدناه، أو راسلنا على واتساب: +966550165210",
      [[{ text: "💳 جدّد الاشتراك", url: "https://app.watheqapp.com/subscribe" }], ...SUPPORT_BTN]);
  }

  /* تنبيهات البوت لصاحب المكتب وحده: المتأخرات والتحصيل أرقام مكتب يقرّر
     صاحبه مع من يشاركها — لا تُرسَل لمن ربط البوت. والموظف يعمل من اللوحة
     بصلاحياته الخمس عشرة كما هي. */
  if ((p as any)._isStaff) {
    return tgSend(chatId,
      "تنبيهات وثيق على تليجرام لصاحب المكتب وحده.\n\n"
      + "أنت مسجَّل كموظف — استعمل لوحة وثيق من المتصفح، وصلاحياتك فيها كما هي.\n"
      + "وإن احتجت تنبيهات على جوالك فاطلبها من صاحب المكتب.\n\nعندك مشكلة أو سؤال؟ اضغط «🛟 الدعم الفني».", SUPPORT_BTN);
  }

  const cmd = text.replace(/^\//, "").split(/[\s@]/)[0].toLowerCase();
  switch (cmd) {
    /* حسابه مربوط أصلًا وأرسل رمزًا مرة أخرى — نقولها بدل أن تسقط الرسالة */
    case "link":
      return tgSend(chatId, "حسابك مربوط بوثيق أصلًا ✅\n\nلو تبغى تربطه بحساب آخر، افتح «الإعدادات» في المنصة واضغط «فكّ الربط» أولًا.", navButtons());
    case "today": case "late": case "summary": {
      const r = await buildReport(db, p, cmd);
      return tgSend(chatId, r, reportButtons(cmd));
    }
    case "status": {
      const r = await statusReport(db, p);
      return tgSend(chatId, r, statusButtons());
    }
    case "help": return tgSend(chatId, helpText(), navButtons());
    case "menu": return tgSend(chatId, "اختر من القائمة:", [...reportButtons("late"), ...trackButtons(p)]);
    case "team": case "فريق": return teamInbox(db, chatId, p);
    default: {
      /* أي نص غير أمر = بحث عن مستأجر. أكثر سؤال خارج المكتب: «فلان دفع؟» —
         كان يتطلب فتح اللوحة، والآن يكفي اسمه أو آخر أرقام جواله. */
      if (text.startsWith("/")) return tgSend(chatId, helpText(), navButtons());
      /* لا مستأجر بهذا الاسم وكتب جملة: غالبًا سؤال — يذهب للدعم بدل «لا نتائج» */
      return searchAndShow(db, chatId, p, text, looksLikeQuestion(text) ? async () => {
        await tgSend(chatId, "🛟 ما لقيت مستأجرًا بهذا الاسم، فحوّلت رسالتك للدعم الفني — نرد عليك هنا خلال لحظات.");
        return supportInbound(db, asker, text, msg.message_id ? `tgin.${chatId}.${msg.message_id}` : null, bgSupport);
      } : undefined);
    }
  }
}

// ======================= الأزرار (Callbacks) =======================

/** قائمة اختيار دفعة لتسجيلها مدفوعة */
async function showPayList(db: DB, chatId: number, messageId: number, p: any, scope: string) {
  const rows = await getUnpaid(db, p, scope);
  if (!rows.length) return tgEdit(chatId, messageId, "لا توجد دفعات غير مسدّدة في هذا القسم ✅", reportButtons(scope));
  const buttons: TgKeyboard = rows.slice(0, 15).map((r) => [
    { text: [r.unit, `${sar(r.amount)} ريال`, r.due].filter(Boolean).join(" — "), callback_data: `pay:${scope}:${r.id}` },
  ]);
  buttons.push(backBtn(scope));
  return tgEdit(chatId, messageId, "اختر الدفعة لتسجيلها <b>كمدفوعة</b>:", buttons);
}

/** شاشة تأكيد قبل التسجيل */
async function confirmPay(db: DB, chatId: number, messageId: number, p: any, scope: string, id: string) {
  const row = (await getUnpaid(db, p, scope)).find((r) => r.id === id);
  if (!row) return tgEdit(chatId, messageId, "لم تُعثر على الدفعة (ربما سُجّلت).", reportButtons(scope));
  /* 30 سبتمبر 2026: مالك الجمعية لا بطاقة عقد له (contractCard ⇒ null)، فكان الزرّان
     يعرضان كامل المتأخر بينما التسجيل شهر واحد. للجمعيات زرّ واحد بالاشتراك الفعلي. */
  if (row.kind === "owner") {
    const fee = Number(row.fee) || 0;
    const pw = row.period === "سنة" ? "سنة" : "شهر";
    if (fee <= 0) return tgEdit(chatId, messageId, "قيمة الاشتراك غير محدّدة لهذه الجمعية — اضبطها من اللوحة.", [backBtn(scope)]);
    return tgEdit(chatId, messageId,
      `تأكيد تسجيل اشتراك:\n\n<b>${esc(row.unit)}</b> — ${esc(row.tenant)}\nالمتأخر: <b>${sar(row.amount)}</b> ريال\n\nيُسجَّل اشتراك ${pw} واحد${pw === "سنة" ? "ة" : ""} (${sar(fee)} ريال) ويُضاف لرصيد الصندوق.`,
      [[{ text: `✅ اشتراك ${pw} (${sar(fee)})`, callback_data: `payok:${scope}:${id}:one` }], backBtn(scope)]);
  }
  /* كان يُعرض «المبلغ: كامل المتأخر» (7,500) ثم يُسجَّل قسط واحد (2,500) — فيظن صاحب
     المكتب أنه سوّى المتأخرات. الآن خياران صريحان بمبلغيهما. */
  const card = await contractCard(db, p, id);
  const rent = Number(card?.rent) || 0;
  const all = scope === "late" ? Number(row.amount) || 0 : 0;
  const buttons: TgKeyboard = [
    [{ text: `✅ قسط واحد (${sar(card?.oneAmt ?? (rent || row.amount))})`, callback_data: `payok:${scope}:${id}:one` }],
    ...(all > (card?.oneAmt ?? rent) + 0.5 ? [[{ text: `✅ كامل المتأخر (${sar(all)})`, callback_data: `payok:${scope}:${id}:all` }]] : []),
    backBtn(scope),
  ];
  /* 30 سبتمبر 2026: الوحدة واسم المستأجر نصّ حرّ — بلا تهريب يرفض تليجرام التعديل كله */
  return tgEdit(chatId, messageId, `تأكيد تسجيل دفعة:\n\n<b>${esc(row.unit)}</b> — ${esc(row.tenant)}\n${scope === "late" ? `المتأخر: <b>${sar(row.amount)}</b> ريال` : `المبلغ: <b>${sar(row.amount)}</b> ريال`}${row.due ? ` · الاستحقاق: ${esc(row.due)}` : ""}\n\nكم استلمت؟`, buttons);
}

/** تنفيذ التسجيل ثم تحديث التقرير */
async function doPay(db: DB, chatId: number, messageId: number, p: any, scope: string, id: string, mode: string, cqId?: string) {
  const res = await markPaid(db, p, id, mode === "all" ? "all" : "one", cqId || null);
  const rep = await buildReport(db, p, scope);
  const banner = res.ok ? `✅ ${esc(res.msg)}` : `⚠️ ${esc(res.msg)}`;
  return tgEdit(chatId, messageId, `${banner}\n\n${rep}`, reportButtons(scope));
}

/** قائمة اختيار مستأجر لتذكيره */
async function showRemindList(db: DB, chatId: number, messageId: number, p: any, scope: string) {
  const rows = await getUnpaid(db, p, scope);
  if (!rows.length) return tgEdit(chatId, messageId, "لا يوجد مستأجرون عليهم مستحقات في هذا القسم ✅", reportButtons(scope));
  const seen = new Set<string>();
  const buttons: TgKeyboard = [];
  for (const r of rows) {
    if (seen.has(r.contractId)) continue;
    seen.add(r.contractId);
    buttons.push([{ text: `${r.unit} — ${r.tenant}`, callback_data: `remind:${scope}:${r.contractId}` }]);
    if (buttons.length >= 15) break;
  }
  buttons.push(backBtn(scope));
  return tgEdit(chatId, messageId, "اختر المستأجر لإرسال تذكير له:", buttons);
}

/** تجهيز رابط واتساب التذكير */
async function doRemind(db: DB, chatId: number, messageId: number, p: any, scope: string, contractId: string) {
  const r = await buildReminder(db, p, contractId);
  if (!r.ok) return tgEdit(chatId, messageId, r.text, [backBtn(scope)]);
  const buttons: TgKeyboard = [[{ text: "📲 افتح واتساب المستأجر", url: r.url! }], backBtn(scope)];
  return tgEdit(chatId, messageId, r.text, buttons);
}

async function handleCallback(db: DB, cq: any) {
  const chatId = cq.message?.chat?.id;
  const messageId = cq.message?.message_id;
  const data = String(cq.data || "");
  await tgAnswer(cq.id);
  if (!chatId) return;

  const p = withTrack(await findProfileByChat(db, chatId));
  if (!p) return tgEdit(chatId, messageId, "حسابك غير مربوط. افتح «الإعدادات» في المنصة.");
  if ((p as any)._isStaff) return tgEdit(chatId, messageId, "تنبيهات وثيق لصاحب المكتب وحده — استعمل اللوحة من المتصفح.");
  if (allExpired(p as any))
    return tgEdit(chatId, messageId, "⏳ اشتراكك منتهٍ — أوامر البوت متوقّفة حتى التجديد. بياناتك محفوظة.\n\nللتجديد: +966550165210");

  /**
   * حارس النقر المزدوج.
   *
   * تليجرام يُبقي الزرّ دائرًا حتى يُجاب الاستدعاء، فيعيد المكتب النقر —
   * وكل نقرة تسجّل دفعة. اللوحة لها حارسها، والبوت كان بلا حارس.
   * نتذكّر آخر نداء لكل محادثة لثوانٍ ونتجاهل تكراره.
   */
  const dedupeKey = `${chatId}:${data}`;
  const nowMs = Date.now();
  const prev = RECENT_TAPS.get(dedupeKey);
  if (prev !== undefined && nowMs - prev < 6000) return;   // 0 قيمة صالحة، فلا نعتمد على الصدق
  RECENT_TAPS.set(dedupeKey, nowMs);
  if (RECENT_TAPS.size > 3000) RECENT_TAPS.clear();

  const [action, a1, a2, a3] = data.split(":");
  switch (action) {
    /* (9 ديسمبر 2026) أزرار الملخّص اليومي: التقرير في رسالة جديدة — لو عدّلنا رسالة
       الملخّص نفسها لضاع الملخّص بعد أول ضغطة */
    case "new": {
      if (a1 === "status") return tgSend(chatId, await statusReport(db, p), statusButtons());
      if (a1 === "today" || a1 === "late" || a1 === "summary") return tgSend(chatId, await buildReport(db, p, a1), reportButtons(a1));
      return;
    }
    case "cmd": {
      /* 30 سبتمبر 2026: زرّ «⬅︎ القائمة» (cmd:menu) كان يسقط إلى buildReport فيفتح تقرير اليوم */
      if (a1 === "menu") return tgEdit(chatId, messageId, "اختر من القائمة:", [...reportButtons("late"), ...trackButtons(p)]);
      const rep = await buildReport(db, p, a1);
      return tgEdit(chatId, messageId, rep, reportButtons(a1));
    }
    case "back": {
      if (a1 === "status") return tgEdit(chatId, messageId, await statusReport(db, p), statusButtons());
      const rep = await buildReport(db, p, a1);
      return tgEdit(chatId, messageId, rep, reportButtons(a1));
    }
    case "paylist": return showPayList(db, chatId, messageId, p, a1);
    case "pay": return confirmPay(db, chatId, messageId, p, a1, a2);
    case "payok": return doPay(db, chatId, messageId, p, a1, a2, a3, String(cq.id || ""));
    /* الحساب المزدوج: التبديل بين تقارير العقارات والجمعيات */
    case "track": {
      if (a1 === "a" || a1 === "p") TRACK_PREF.set(String(p.id), a1 === "a" ? "associations" : "properties");
      const rep = await buildReport(db, withTrack(p), "today");
      return tgEdit(chatId, messageId, rep, [...reportButtons("today"), ...trackButtons(p)]);
    }
    case "remindlist": return showRemindList(db, chatId, messageId, p, a1);
    case "remind": return doRemind(db, chatId, messageId, p, a1, a2);
    // آلة حالات العقد
    case "st": return showState(db, chatId, messageId, p, a1);
    case "card": return showCard(db, chatId, messageId, p, a2);
    case "payt": return confirmPayTenant(db, chatId, messageId, p, a1);
    case "paytok": return doPayTenant(db, chatId, messageId, p, a1, a2);
    case "renew": return confirmRenew(db, chatId, messageId, p, a1);
    case "renewok": return doRenew(db, chatId, messageId, p, a1);
    case "claim": return doNotice(db, chatId, messageId, p, a1, "claim");
    case "nonrenew": return doNotice(db, chatId, messageId, p, a1, "nonrenewal");
    case "endnote": return doNotice(db, chatId, messageId, p, a1, "expiry");
    default: return;
  }
}

export async function POST(req: Request) {
  const secret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!process.env.TELEGRAM_WEBHOOK_SECRET || secret !== process.env.TELEGRAM_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = await req.json().catch(() => null);
  if (!update) return NextResponse.json({ ok: true });

  const db = admin();
  /* (v130) أنواع التحديثات الجديدة (تليجرام للأعمال) تُضاف للربط تلقائيًّا أول مرة */
  waitUntil(tgEnsureWebhookUpdates(process.env.TELEGRAM_WEBHOOK_SECRET!).catch((e) => Sentry.captureException(e, { tags: { job: "telegram-webhook-setup" } })));
  try {
    /* (v130) حساب عبيد الشخصي المربوط بالبوت عبر «تليجرام للأعمال» */
    if (update.business_connection) { await handleBusinessConnection(db, update.business_connection); return NextResponse.json({ ok: true }); }
    if (update.business_message) { await handleBusinessMessage(db, update.business_message, (pr) => waitUntil(pr.catch((e) => Sentry.captureException(e, { tags: { job: "support-telegram-biz" } })))); return NextResponse.json({ ok: true }); }
    if (update.edited_business_message || update.deleted_business_messages) return NextResponse.json({ ok: true });
    /* (v109) ردود عبيد على تصعيدات مكتب الدعم وزر «أرسل» — في الخلفية حتى لا ينتظر تليجرام صياغة الرد */
    if (update.message?.reply_to_message && String(update.message.chat?.id) === String(process.env.ADMIN_TELEGRAM_CHAT_ID || "")) {
      waitUntil(handleOwnerReply(db, update.message).then((used) => { if (!used) return handleMessage(db, update.message); }).catch((e) => Sentry.captureException(e, { tags: { job: "support-owner" } })));
      return NextResponse.json({ ok: true });
    }
    /* (v130) أزرار جلسة الدعم الفني — لكل من يكلّم البوت، مربوطًا أو لا */
    if (String(update.callback_query?.data || "").startsWith("cs:")) {
      const cq = update.callback_query;
      const chatId = cq.message?.chat?.id;
      if (chatId) await supportCallback(db, cq, askerOf(chatId, await findProfileByChat(db, chatId), cq.from));
      return NextResponse.json({ ok: true });
    }
    if (String(update.callback_query?.data || "").startsWith("sup:")) {
      waitUntil(handleOwnerCallback(db, update.callback_query).then(() => undefined).catch((e) => Sentry.captureException(e, { tags: { job: "support-owner" } })));
      return NextResponse.json({ ok: true });
    }
    if (update.message) await handleMessage(db, update.message);
    else if (update.callback_query) await handleCallback(db, update.callback_query);
  } catch (e) {
    console.error("telegram webhook error:", e);
    // 30 سبتمبر 2026: كان يُبتلع — المكتب يرى زرًّا لا يستجيب ولا نعرف لماذا
    Sentry.captureException(e, { tags: { job: "telegram-webhook" } });
  }
  return NextResponse.json({ ok: true });
}

// ======================= آلة حالات العقد (أزرار) =======================

const escHtml = (s: any) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** أزرار شاشة الحالة الرئيسية */
function statusButtons(): TgKeyboard {
  return [
    [{ text: "🔴 متأخر", callback_data: "st:arrears" }, { text: "🟡 يستحق قريبًا", callback_data: "st:due_soon" }],
    [{ text: "🟣 التجديد", callback_data: "st:expiring" }, { text: "⚖️ في التنفيذ", callback_data: "st:litigation" }],
    [{ text: "📅 اليوم", callback_data: "cmd:today" }, { text: "⚠️ المتأخرات", callback_data: "cmd:late" }],
  ];
}

/** نصّ بطاقة العقد */
function cardText(c: any): string {
  const s = c.state;
  const L = [`${s.dot} <b>${escHtml(c.label)}</b>`, `المستأجر: ${escHtml(c.tenant)}`, `الحالة: <b>${escHtml(s.label)}</b>`];
  if (s.key === "arrears") L.push(`المتأخر المتراكم: <b>${sar(s.owed)}</b> ريال`);
  if (s.key === "due_soon") L.push(s.nextDue ? `الدفعة القادمة: ${escHtml(s.nextDue)}` : "");
  if (s.key === "expiring" && s.daysToEnd != null) L.push(`ينتهي خلال ${s.daysToEnd} يوم (${escHtml(s.endDate)})`);
  if (s.key === "active") L.push(s.nextDue ? `الدفعة القادمة: ${escHtml(s.nextDue)}` : "الدفعات منتظمة ✅");
  if (s.key === "litigation") L.push("⚠️ الإشعارات الودية مجمّدة — تابع طلب التنفيذ في «ناجز».");
  return L.filter(Boolean).join("\n");
}

/** أزرار بطاقة العقد حسب الحالة */
function cardButtons(c: any): TgKeyboard {
  const id = c.tenantId, k = c.state.key;
  const rows: TgKeyboard = [];
  if (k === "arrears") {
    rows.push([{ text: "✅ سجّل دفعة", callback_data: `payt:${id}` }, { text: "🔴 مطالبة رسمية", callback_data: `claim:${id}` }]);
  } else if (k === "due_soon") {
    rows.push([{ text: "🔔 ذكّر ودّيًا", callback_data: `remind:status:${id}` }, { text: "✅ سجّل دفعة", callback_data: `payt:${id}` }]);
  } else if (k === "expiring") {
    rows.push([{ text: "🔄 جدّد سنة", callback_data: `renew:${id}` }, { text: "📅 إشعار انتهاء العقد", callback_data: `endnote:${id}` }]);
    rows.push([{ text: "📄 إشعار عدم تجديد", callback_data: `nonrenew:${id}` }]);
  }
  // active / litigation: بلا أزرار فعل (منتظم = هدوء، التنفيذ = تجميد)
  rows.push([{ text: "⬅️ رجوع", callback_data: "back:status" }]);
  return rows;
}

/** قائمة عقود ضمن حالة */
async function showState(db: DB, chatId: number, messageId: number, p: any, key: string) {
  const cards = await contractsInState(db, p, key);
  if (!cards.length) {
    return tgEdit(chatId, messageId, `لا توجد عقود في حالة «${esc(stateLabel(key as any))}» ✅`, [[{ text: "⬅️ رجوع", callback_data: "back:status" }]]);
  }
  const buttons: TgKeyboard = cards.slice(0, 15).map((c) => [
    { text: `${c.state.dot} ${c.label} — ${c.tenant}`, callback_data: `card:${key}:${c.tenantId}` },
  ]);
  buttons.push([{ text: "⬅️ رجوع", callback_data: "back:status" }]);
  return tgEdit(chatId, messageId, `عقود «${esc(stateLabel(key as any))}»:`, buttons);
}

/** بطاقة عقد واحد */
/** نتائج البحث: بطاقة واحدة مباشرة، أو قائمة أزرار إن تعدّدت */
async function searchAndShow(db: DB, chatId: number, p: any, q: string, onNoResult?: () => Promise<unknown>) {
  if (q.length < 2) return tgSend(chatId, "اكتب حرفين على الأقل للبحث — أو /menu للقائمة.", navButtons());
  const { cards, total } = await searchTenants(db, p, q);
  if (!total && onNoResult) return onNoResult();
  if (!total) {
    return tgSend(chatId, `لا نتائج لـ «${esc(q)}».\n\nابحث بالاسم أو الجوال أو رقم الوحدة أو رقم العقد.`, navButtons());
  }
  if (cards.length === 1) return tgSend(chatId, cardText(cards[0]), cardButtons(cards[0]));
  const rows: TgKeyboard = cards.map((c: any) => [{
    text: `${c.state.dot} ${c.tenant} — ${c.label}`.slice(0, 60),
    callback_data: `card:search:${c.tenantId}`,
  }]);
  rows.push([{ text: "⬅︎ القائمة", callback_data: "cmd:menu" }]);
  const more = total > cards.length ? `\n\n<i>و${total - cards.length} نتيجة أخرى — ضيّق البحث.</i>` : "";
  return tgSend(chatId, `🔎 <b>${total} نتيجة</b> لـ «${esc(q)}»:${more}`, rows);
}

/** رسائل الفريق: آخر ما كُتب في المنصة + المهام المفتوحة على صاحب الحساب */
async function teamInbox(db: DB, chatId: number, p: any) {
  const { data, error } = await db.from("office_messages")
    .select("body, author_id, assigned_to, done_at, created_at")
    .eq("user_id", p.id).order("created_at", { ascending: false }).limit(10);
  if (error) {
    return tgSend(chatId, /does not exist|relation/.test(error.message)
      ? "ميزة رسائل الفريق غير مفعّلة بعد في قاعدة البيانات."
      : "تعذّر جلب رسائل الفريق.", navButtons());
  }
  const rows = (data || []) as any[];
  if (!rows.length) return tgSend(chatId, "💬 <b>رسائل الفريق</b>\n\nلا رسائل بعد.", navButtons());
  const names = await actorNames(db, p.id);
  const open = rows.filter((r) => r.assigned_to && !r.done_at);
  const lines = rows.slice(0, 6).map((r) => {
    const who = names[r.author_id] || "زميل";
    const when = String(r.created_at || "").slice(0, 10);
    const task = r.assigned_to ? (r.done_at ? " ✓" : " ⏳") : "";
    return `• <b>${esc(who)}</b>${task} — ${esc(String(r.body || "").slice(0, 90))}\n  <i>${when}</i>`;
  }).join("\n");
  const head = `💬 <b>رسائل الفريق</b>${open.length ? ` — <b>${open.length}</b> مهمة مفتوحة` : ""}\n\n`;
  return tgSend(chatId, head + lines + "\n\n<i>الردّ والتكليف من المنصة.</i>", navButtons());
}

/** أسماء أعضاء المكتب لعرضها بدل المعرّفات */
async function actorNames(db: DB, office: string): Promise<Record<string, string>> {
  try {
    const { data } = await db.rpc("watheq_actor_names", { office });
    const m: Record<string, string> = {};
    (data || []).forEach((a: any) => { m[a.actor_id] = a.actor_name; });
    return m;
  } catch { return {}; }
}

async function showCard(db: DB, chatId: number, messageId: number, p: any, tenantId: string) {
  const c = await contractCard(db, p, tenantId);
  if (!c) return tgEdit(chatId, messageId, "لم تُعثر على العقد.", statusButtons());
  return tgEdit(chatId, messageId, cardText(c), cardButtons(c));
}

/** تسجيل دفعة (أقدم فاتورة متأخرة للمستأجر) ثم تحديث البطاقة */
async function confirmPayTenant(db: DB, chatId: number, messageId: number, p: any, tenantId: string) {
  const c = await contractCard(db, p, tenantId);
  if (!c) return tgEdit(chatId, messageId, "لم تُعثر على العقد.", statusButtons());
  const rent = Number(c.rent) || 0, due = Number(c.state.owed) || 0;
  const buttons: TgKeyboard = [
    [{ text: `✅ قسط واحد (${sar(rent)})`, callback_data: `paytok:${tenantId}:one` }],
    ...(due > rent + 0.5 ? [[{ text: `✅ كامل المتأخر (${sar(due)})`, callback_data: `paytok:${tenantId}:all` }]] : []),
    [{ text: "⬅️ رجوع", callback_data: `card:x:${tenantId}` }],
  ];
  return tgEdit(chatId, messageId, `تأكيد تسجيل دفعة:\n\n<b>${escHtml(c.label)}</b> — ${escHtml(c.tenant)}${due > 0 ? `\nالمتأخر: <b>${sar(due)}</b> ريال` : ""}\n\nكم استلمت؟`, buttons);
}

async function doPayTenant(db: DB, chatId: number, messageId: number, p: any, tenantId: string, mode: string) {
  const res = await payTenantOldest(db, p, tenantId, mode === "all" ? "all" : "one");
  const c = await contractCard(db, p, tenantId);
  const banner = res.ok ? `✅ ${esc(res.msg)}` : `⚠️ ${esc(res.msg)}`;
  if (!c) return tgEdit(chatId, messageId, banner, statusButtons());
  return tgEdit(chatId, messageId, `${banner}\n\n${cardText(c)}`, cardButtons(c));
}

/** تأكيد تجديد العقد */
async function confirmRenew(db: DB, chatId: number, messageId: number, p: any, tenantId: string) {
  const c = await contractCard(db, p, tenantId);
  if (!c) return tgEdit(chatId, messageId, "لم تُعثر على العقد.", statusButtons());
  /* (جولة 4) التأكيد يذكر النهاية الحالية والجديدة؛ والمبكر (> 30 يومًا) يُرفض هنا قبل الزر */
  const pv = await renewalPreview(db, p, tenantId);
  const back: TgKeyboard = [[{ text: "⬅️ رجوع", callback_data: "back:status" }]];
  if (!pv.ok) return tgEdit(chatId, messageId, `⚠️ ${escHtml(pv.msg || "تعذّر تجهيز التجديد")}`, back);
  if (pv.early && pv.currentEnd) return tgEdit(chatId, messageId, `⚠️ ${escHtml(earlyRenewalMsg(pv.currentEnd))}\n\n<b>${escHtml(c.label)}</b> — ${escHtml(c.tenant)}`, back);
  const buttons: TgKeyboard = [
    [{ text: "✅ نعم، جدّد سنة", callback_data: `renewok:${tenantId}` }],
    ...back,
  ];
  return tgEdit(chatId, messageId, `تأكيد تجديد عقد:\n\n<b>${escHtml(c.label)}</b> — ${escHtml(c.tenant)}\n`
    + `ينتهي الآن: ${escHtml(pv.currentEnd ? arDate(pv.currentEnd) : "—")}\nبعد التجديد ينتهي: ${escHtml(pv.newEnd ? arDate(pv.newEnd) : "—")}\nسيُمدّد لسنة إضافية.`, buttons);
}

/** تنفيذ التجديد ثم تحديث البطاقة */
async function doRenew(db: DB, chatId: number, messageId: number, p: any, tenantId: string) {
  const res = await renewContract(db, p, tenantId);
  const c = await contractCard(db, p, tenantId);
  const banner = res.ok ? `✅ ${esc(res.msg)}` : `⚠️ ${esc(res.msg)}`;
  if (!c) return tgEdit(chatId, messageId, banner, statusButtons());
  return tgEdit(chatId, messageId, `${banner}\n\n${cardText(c)}`, cardButtons(c));
}

/** إشعار رسمي (مطالبة / عدم تجديد) عبر واتساب */
async function doNotice(db: DB, chatId: number, messageId: number, p: any, tenantId: string, kind: "claim" | "nonrenewal" | "expiry") {
  const r = await buildNotice(db, p, tenantId, kind);
  if (!r.ok) return tgEdit(chatId, messageId, r.text, [[{ text: "⬅️ رجوع", callback_data: "back:status" }]]);
  const buttons: TgKeyboard = [
    [{ text: "📲 افتح واتساب", url: r.url! }],
    [{ text: "⬅️ رجوع", callback_data: "back:status" }],
  ];
  return tgEdit(chatId, messageId, r.text, buttons);
}
