/** ============================================================
 *  وثيق — مكتب الدعم: معالجة محادثة (وكيل ← مراجع ← إرسال أو تصعيد)
 *
 *  SUPPORT_MODE: auto (افتراضي، قرار عبيد 6 ديسمبر) · draft (المسودة لتليجرام بزر «أرسل») · off
 *  لا يخرج للعميل نص صاغه النموذج إلا بموافقة المراجع (Opus). القوالب الثابتة
 *  (اطلب الكتابة / استلمنا رسالتك) فقط تُرسل بلا مراجعة.
 *  ============================================================ */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as Sentry from "@sentry/nextjs";
import { claude, textOf, AGENT_MODEL, REVIEW_MODEL, type Msg, type Block } from "./claude";
import { AGENT_SYSTEM, REVIEW_SYSTEM, BUG_REVIEW_SYSTEM } from "./prompts";
import { TOOLS, runTool, type Ctx } from "./tools";
import { toTurns, parseReview, voiceUnclear, formatForChannel, ASK_TO_WRITE, HOLDING_REPLY } from "./core";
import { sendText } from "./whatsapp";
import { tgSend, tgSendBusiness } from "@/lib/telegram";
import { sendPush } from "@/lib/push";

const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const mode = () => (["draft", "off"].includes(String(process.env.SUPPORT_MODE)) ? String(process.env.SUPPORT_MODE) : "auto") as "auto" | "draft" | "off";
/** (v130) حساب عبيد الشخصي على تليجرام له مفتاح مستقل: SUPPORT_BIZ_MODE=draft|off يوقفه وحده */
const modeFor = (thread: any) => {
  if (thread?.channel === "telegram_biz") {
    const b = String(process.env.SUPPORT_BIZ_MODE || "");
    if (b === "off" || b === "draft" || b === "auto") return mode() === "off" ? "off" : (b as "auto" | "draft" | "off");
  }
  return mode();
};
const adminChat = () => process.env.ADMIN_TELEGRAM_CHAT_ID || "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function logEvent(db: SupabaseClient, threadId: string | null, actor: string, type: string, detail?: any, tgMessageId?: number | null) {
  await db.from("support_events").insert({ thread_id: threadId, actor, type, detail: detail ?? null, tg_message_id: tgMessageId ?? null });
}

/** قفل ذري: معالج واحد للمحادثة. يعيد false إن كان غيره يعمل عليها */
async function claim(db: SupabaseClient, threadId: string): Promise<boolean> {
  const now = new Date();
  const until = new Date(now.getTime() + 110_000).toISOString();
  const { data } = await db.from("support_threads").update({ processing_until: until }).eq("id", threadId)
    .or(`processing_until.is.null,processing_until.lt.${now.toISOString()}`).select("id");
  return !!data?.length;
}
async function release(db: SupabaseClient, threadId: string) {
  await db.from("support_threads").update({ processing_until: null }).eq("id", threadId);
}

export type Sim = { out: { type: string; [k: string]: any }[] };

/** (v130) قناة الموقع: الرد يُحفظ ويظهر في نافذة الدعم، ويُنبَّه السائل بإشعار على جهازه */
async function notifyWeb(db: SupabaseClient, thread: any) {
  try {
    const { data } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", thread.contact).limit(10);
    if (data?.length) await sendPush(db, data as any, { title: "🛟 رد الدعم الفني", body: "وصلك رد على سؤالك في وثيق — اضغط لقراءته.", url: "/dashboard?support=1", tag: "support" });
  } catch (e: any) { console.error("support push failed", e?.message || e); }
}

/** (v130) قناة تليجرام: نفس البوت — الرد نص عادي (يُهرَّب) وتحته زر إنهاء الجلسة */
async function sendTelegram(chatId: string, html: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const r: any = await tgSend(chatId, html, [[{ text: "✅ انحلّت — رجوع للقائمة", callback_data: "cs:end" }, { text: "✍️ عندي سؤال ثاني", callback_data: "cs:more" }]]);
  return r?.ok ? { ok: true, id: r?.result?.message_id ? `tg.${chatId}.${r.result.message_id}` : undefined } : { ok: false, error: String(r?.error || r?.description || "تعذّر الإرسال عبر تليجرام") };
}

/** (v130) رد من حساب عبيد الشخصي عبر «تليجرام للأعمال» */
async function sendBusiness(thread: any, text: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!thread.business_connection_id) return { ok: false, error: "لا اتصال أعمال لهذه المحادثة" };
  const r: any = await tgSendBusiness(thread.business_connection_id, thread.contact, text);
  return r?.ok ? { ok: true, id: r?.result?.message_id ? `tgb.${thread.contact}.${r.result.message_id}` : undefined } : { ok: false, error: String(r?.error || r?.description || "تعذّر الإرسال عبر تليجرام للأعمال") };
}

export async function deliver(db: SupabaseClient, thread: any, rawText: string, author: "agent" | "owner" | "system", sim?: Sim) {
  const web = thread.channel === "web";
  const { text, wire } = formatForChannel(rawText, String(thread.channel || ""));
  const r = sim ? (sim.out.push({ type: "sent", author, text, wire }), { ok: true, id: undefined as string | undefined, error: undefined as string | undefined })
    : web ? { ok: true, id: undefined as string | undefined, error: undefined as string | undefined }
    : thread.channel === "telegram" ? await sendTelegram(thread.contact, wire)
    : thread.channel === "telegram_biz" ? await sendBusiness(thread, wire)
    : await sendText(thread.contact, wire);
  if (!r.ok) {
    await logEvent(db, thread.id, "system", "error", { where: "send", error: r.error });
    if (adminChat()) await tgSend(adminChat(), `⚠️ <b>دعم وثيق:</b> تعذّر إرسال الرد إلى ${esc(thread.contact_name || thread.contact)}\n${esc(r.error)}`);
    return false;
  }
  await db.from("support_messages").insert({ thread_id: thread.id, direction: "out", kind: "text", body: text, provider_msg_id: r.id || null, author, processed_at: new Date().toISOString() });
  await db.from("support_threads").update({ last_outbound_at: new Date().toISOString() }).eq("id", thread.id);
  await logEvent(db, thread.id, author === "owner" ? "owner" : "system", "sent", { author, chars: text.length, ...(rawText === HOLDING_REPLY ? { holding: true } : {}) });
  if (web && !sim) await notifyWeb(db, thread);
  return true;
}

function recentInboundText(hist: any[], n = 6) {
  return hist.filter((m) => m.direction === "in").slice(-n).map((m) => `• ${m.kind === "voice" ? "🎤 " : ""}${String(m.body || "(بدون نص)").slice(0, 400)}`).join("\n");
}

async function officeName(db: SupabaseClient, userId: string | null) {
  if (!userId) return "غير مشترك / رقم غير مسجّل";
  const { data } = await db.from("profiles").select("org_name, full_name").eq("id", userId).maybeSingle();
  return (data as any)?.org_name || (data as any)?.full_name || "مشترك";
}

/** يصعّد لعبيد على تليجرام — ردّه على الرسالة يعود للعميل (owner.ts) */
export async function escalate(db: SupabaseClient, thread: any, hist: any[], info: { category: string; summary: string; question: string; draft?: string | null }, sim?: Sim) {
  const office = await officeName(db, thread.user_id);
  const text = [
    "🆘 <b>دعم وثيق — يحتاج قرارك</b>",
    thread.channel === "web"
      ? `العميل: ${esc(thread.contact_name || "—")} · 🖥 من داخل الموقع · ${esc(office)}`
      : thread.channel === "telegram"
        ? `العميل: ${esc(thread.contact_name || "—")} · ✈️ تليجرام · ${esc(office)}`
        : thread.channel === "telegram_biz"
        ? `العميل: ${esc(thread.contact_name || "—")} · ✈️ تليجرام (حسابك الشخصي) · ${esc(office)}`
        : `العميل: ${esc(thread.contact_name || "—")} · ${esc(thread.contact)} · ${esc(office)}`,
    `النوع: ${esc(info.category)}`,
    `الموضوع: ${esc(info.summary)}`,
    `السؤال لك: <b>${esc(info.question)}</b>`,
    "", "آخر رسائله:", esc(recentInboundText(hist)),
    info.draft ? `\nمسودة الوكيل (لم تُرسل):\n<i>${esc(info.draft.slice(0, 1200))}</i>` : "",
    "", "↩️ <b>ردّ على هذه الرسالة</b> بقرارك وأصيغه للعميل بعد المراجعة. ابدأ ردك بـ <b>!</b> ليُرسل حرفيًّا كما كتبته.",
  ].join("\n");
  let tgId: number | null = null;
  if (sim) sim.out.push({ type: "escalated", ...info });
  else if (adminChat()) { const r: any = await tgSend(adminChat(), text); tgId = r?.result?.message_id ?? null; }
  await db.from("support_threads").update({ status: "waiting_owner" }).eq("id", thread.id);
  await logEvent(db, thread.id, "agent", "escalated", info, tgId);
}

async function createIssue(input: any, threadId: string): Promise<{ number?: number; url?: string; error?: string }> {
  const tok = process.env.GITHUB_SUPPORT_TOKEN;
  if (!tok) return { error: "GITHUB_SUPPORT_TOKEN غير مضبوط" };
  const repo = process.env.GITHUB_SUPPORT_REPO || "raseen-collab/watheq-app";
  const body = [
    `**ما حدث:**\n${input.what_happened}`, `**المتوقع:**\n${input.expected}`,
    input.steps ? `**خطوات إعادة المشكلة:**\n${input.steps}` : "", input.page ? `**الصفحة:** ${input.page}` : "",
    `**الخطورة:** ${input.risk === "high" ? "عالية — تمس المال/الحسابات: الدمج بإذن عبيد" : "منخفضة — يُدمج تلقائيًّا بعد موافقة المراجع ونجاح الفحص"}`,
    "", `<!-- support-thread:${threadId} -->`, "_بلاغ آلي من دعم وثيق — بلا بيانات عملاء._",
  ].filter(Boolean).join("\n\n");
  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST", cache: "no-store",
    headers: { Authorization: `Bearer ${tok}`, Accept: "application/vnd.github+json", "content-type": "application/json", "User-Agent": "watheq-support" },
    body: JSON.stringify({ title: `[دعم] ${input.title}`.slice(0, 240), body, labels: ["support-fix", input.risk === "high" ? "needs-owner" : "auto-ok"] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { error: String(j?.message || res.status) };
  return { number: j.number, url: j.html_url };
}

/** (v130) أداة الحساب الشخصي فقط: الرسالة ليست عن وثيق */
const NOT_WATHEQ_TOOL = { name: "not_watheq", description: "استدعها فورًا ولا تكتب أي رد إذا لم تكن الرسالة عن منصة وثيق لإدارة الأملاك: رسالة شخصية، أو عن عمل آخر لعبيد، أو تحية بلا سؤال عن وثيق، أو إن لم تتأكد. عبيد يرد عليها بنفسه.", input_schema: { type: "object", properties: { reason: { type: "string" } }, required: [] } };
const BIZ_NOTE = "[ملاحظة القناة — داخلية] هذه رسائل وصلت لحساب تليجرام الشخصي لعبيد (صاحب وثيق)، وأنت ترد نيابة عنه. رُدّ فقط إن كانت عن منصة وثيق (الاشتراك، الاستخدام، مشكلة في الحساب أو الأرقام). إن كانت شخصية أو عن عمل آخر أو مجرد تحية بلا سؤال، أو لم تتأكد: استدعِ not_watheq ولا تكتب شيئًا.";

/** حلقة الوكيل: أدوات حتى يكتب ردًّا (حدّ 8 خطوات) */
async function agentRun(ctx: Ctx, messages: Msg[], toolLog: any[], hooks: any): Promise<string> {
  const tools = ctx.channel === "telegram_biz" ? [...TOOLS, NOT_WATHEQ_TOOL] : TOOLS;
  for (let i = 0; i < 8; i++) {
    if (hooks.isSilent?.()) return "";
    const r = await claude({ model: AGENT_MODEL(), system: AGENT_SYSTEM, cacheSystem: true, messages, tools, maxTokens: 1200 });
    if (r.stop_reason === "tool_use") {
      messages.push({ role: "assistant", content: r.content });
      const results: Block[] = [];
      for (const b of r.content.filter((x) => x.type === "tool_use")) {
        /* سقف الأدوات في الجولة: البحث مستأجرًا مستأجرًا كان يستنفد الجولة بلا رد (تجربة 16 ديسمبر) */
        const out = toolLog.length >= 12
          ? JSON.stringify({ error: "تجاوزت حد الاستعلامات لهذه الرسالة. اكتب ردّك الآن بما عندك، أو اسأل العميل سؤالًا واحدًا يحدّد طلبه." })
          : await runTool(ctx, b.name, b.input, hooks);
        toolLog.push({ tool: b.name, input: b.input, result: out.slice(0, 3000) });
        await logEvent(ctx.db, ctx.threadId, "agent", "tool", { tool: b.name, input: b.input });
        results.push({ type: "tool_result", tool_use_id: b.id, content: out });
      }
      messages.push({ role: "user", content: results });
      continue;
    }
    return textOf(r.content);
  }
  return "";
}

async function review(transcript: string, toolLog: any[], draft: string) {
  const r = await claude({
    model: REVIEW_MODEL(), system: REVIEW_SYSTEM, cacheSystem: true, maxTokens: 1500,
    messages: [{ role: "user", content: `=== المحادثة ===\n${transcript}\n\n=== نتائج الأدوات ===\n${JSON.stringify(toolLog).slice(0, 12000)}\n\n=== المسودة ===\n${draft}` }],
  });
  return parseReview(textOf(r.content));
}

export async function processThread(db: SupabaseClient, threadId: string, opts: { ownerInstruction?: string; systemNote?: string; sim?: Sim } = {}) {
  const sim = opts.sim;
  if (mode() === "off" && !sim) return;
  if (!(await claim(db, threadId))) return;
  let silentRun = false;
  try {
    const { data: thread } = await db.from("support_threads").select("*").eq("id", threadId).maybeSingle();
    if (!thread) return;
    if (modeFor(thread) === "off" && !sim) return;
    const nowISO = new Date().toISOString();
    const { data: histDesc } = await db.from("support_messages").select("*").eq("thread_id", threadId).order("created_at", { ascending: false }).limit(30);
    const hist = (histDesc || []).reverse();
    const pending = hist.filter((m: any) => m.direction === "in" && !m.processed_at);
    const markDone = async () => { if (pending.length) await db.from("support_messages").update({ processed_at: nowISO }).in("id", pending.map((m: any) => m.id)); };
    const directive = opts.ownerInstruction || opts.systemNote;
    if (!pending.length && !directive) return;

    // عبيد يرد بنفسه من التطبيق: الوكيل يسكت
    if (!directive && thread.owner_active_until && new Date(thread.owner_active_until) > new Date()) { await markDone(); return; }

    // سقف يومي للمنصة ولكل محادثة (يحمي من حلقة أو رسائل مزعجة)
    const dayStart = new Date(Date.now() - 24 * 3600_000).toISOString();
    const [{ count: daySent }, { count: threadRuns }] = await Promise.all([
      db.from("support_events").select("id", { count: "exact", head: true }).eq("type", "draft").gte("created_at", dayStart),
      db.from("support_events").select("id", { count: "exact", head: true }).eq("type", "draft").eq("thread_id", threadId).gte("created_at", dayStart),
    ]);
    if ((daySent || 0) >= Number(process.env.SUPPORT_DAILY_CAP || 300) || (threadRuns || 0) >= 25) {
      await markDone();
      await escalate(db, thread, hist, { category: "other", summary: "تجاوز سقف الردود الآلية اليومي", question: "المحادثة متوقفة آليًّا حتى الغد — هل ترد بنفسك؟" }, sim);
      return;
    }

    // فويس غير مفهوم: نطلب الكتابة بدل التخمين
    if (!directive && pending.every((m: any) => m.kind === "voice" && voiceUnclear(m.body, Number(m.stt_confidence) || 0, Number(process.env.SUPPORT_STT_MIN || 0.55)))) {
      await deliver(db, thread, ASK_TO_WRITE, "system", sim);
      await logEvent(db, threadId, "system", "stt_unclear", { n: pending.length, conf: pending.map((m: any) => m.stt_confidence) });
      await markDone();
      return;
    }

    const ctx: Ctx = { db, threadId, userId: thread.user_id, contact: thread.contact, channel: thread.channel };
    let escalated = false;
    let silent = false;
    const hooks = {
      /* (v130) الحساب الشخصي: رسالة ليست عن وثيق ← لا رد إطلاقًا، عبيد يرد بنفسه */
      silent: async () => { silent = true; silentRun = true; return JSON.stringify({ ok: true, note: "لن يُرسل أي رد. انتهِ الآن." }); },
      isSilent: () => silent,
      escalate: async (i: any) => {
        escalated = true;
        await escalate(db, thread, hist, { category: String(i?.category || "other"), summary: String(i?.summary || ""), question: String(i?.question_for_owner || "") }, sim);
        return JSON.stringify({ ok: true, note: "رُفع لعبيد. أخبر العميل باختصار أن طلبه وصل وسيُرد عليه، بلا وعد بوقت أو نتيجة." });
      },
      reportBug: async (i: any) => {
        const rv = await claude({ model: REVIEW_MODEL(), system: BUG_REVIEW_SYSTEM, maxTokens: 500, messages: [{ role: "user", content: JSON.stringify(i) }] });
        const raw = textOf(rv.content); const v = parseReview(raw);
        let risk = i?.risk === "high" ? "high" : "low";
        try { if (/"risk"\s*:\s*"high"/.test(raw)) risk = "high"; } catch { /* */ }
        await logEvent(db, threadId, "reviewer", "bug_review", { verdict: v.verdict, risk, problems: v.problems });
        if (v.verdict === "revise") return JSON.stringify({ ok: false, note: `المراجع رفض نص البلاغ: ${v.notes} — أعد report_bug بعد إزالة ما ذُكر.` });
        if (v.verdict === "escalate") return JSON.stringify({ ok: false, note: `المراجع: ليس خللًا برمجيًّا (${v.notes}). عالجه كسؤال استخدام أو صعّده لعبيد.` });
        const iss = sim ? (sim.out.push({ type: "bug_report", ...i, risk }), { number: 0, url: "(تجربة — لم يُفتح بلاغ)" } as { number?: number; url?: string; error?: string }) : await createIssue({ ...i, risk }, threadId);
        await logEvent(db, threadId, "agent", "bug_report", { ...iss, risk, title: i?.title });
        if (!sim && risk === "high" && adminChat()) await tgSend(adminChat(), `🛠 <b>خلل يمس المال/الحسابات</b> — سيُجهَّز إصلاحه كطلب دمج وينتظر موافقتك.\n${esc(i?.title)}${iss.url ? `\n${iss.url}` : ""}`);
        if (!sim && iss.error && adminChat()) await tgSend(adminChat(), `🛠 <b>بلاغ خلل</b> (تعذّر فتحه في GitHub: ${esc(iss.error)})\n${esc(i?.title)}\n${esc(i?.what_happened)}`);
        return JSON.stringify({ ok: true, note: "وصل البلاغ للفريق التقني. أخبر العميل أنه سيُبلَّغ عند الحل، بلا تحديد وقت." });
      },
    };

    const turns = toTurns(hist);
    if (thread.channel === "telegram_biz" && !directive) {
      const first = turns.find((t) => t.role === "user");
      if (first) first.content = `${BIZ_NOTE}\n\n${first.content}`;
    }
    /* محادثة فيها ردود سابقة: نعلّم الجديد حتى لا يُعاد جواب سؤال قديم أو تصعيده مرة ثانية */
    if (!directive && turns.length > 1) {
      const last = turns[turns.length - 1];
      if (last?.role === "user") last.content = `[رسائل العميل الجديدة — أجب عنها هي فقط؛ ما قبلها أُجيب أو رُفع لعبيد]\n${last.content}`;
    }
    if (directive) {
      const tag = opts.ownerInstruction ? `[قرار عبيد] ${opts.ownerInstruction}` : `[تحديث داخلي] ${opts.systemNote}`;
      const last = turns[turns.length - 1];
      if (last && last.role === "user") last.content += `\n\n${tag}`; else turns.push({ role: "user", content: tag });
    }
    if (!turns.length) { await markDone(); return; }
    const transcript = turns.map((t) => `${t.role === "user" ? "العميل" : "دعم وثيق"}: ${t.content}`).join("\n");
    const messages: Msg[] = turns.map((t) => ({ role: t.role, content: t.content }));
    const toolLog: any[] = [];

    let draft = await agentRun(ctx, messages, toolLog, hooks);
    if (silent) {
      await logEvent(db, threadId, "agent", "silent", { reason: "not_watheq" });
      await markDone();
      return;
    }
    let verdict = draft ? await review(transcript, toolLog, draft) : { verdict: "escalate" as const, problems: ["مسودة فارغة"], notes: "" };
    await logEvent(db, threadId, "agent", "draft", { draft, round: 0 });
    await logEvent(db, threadId, "reviewer", "review", { ...verdict, round: 0 });
    for (let round = 1; round <= 2 && verdict.verdict === "revise"; round++) {
      messages.push({ role: "assistant", content: draft || "(فارغ)" });
      messages.push({ role: "user", content: `[ملاحظات المراجع الداخلي] ${verdict.notes}\n${verdict.problems.map((p) => `- ${p}`).join("\n")}\nاكتب الرد المعدّل فقط.` });
      draft = await agentRun(ctx, messages, toolLog, hooks);
      if (silent) break;
      verdict = draft ? await review(transcript, toolLog, draft) : { verdict: "escalate" as const, problems: ["مسودة فارغة"], notes: "" };
      await logEvent(db, threadId, "agent", "draft", { draft, round });
      await logEvent(db, threadId, "reviewer", "review", { ...verdict, round });
    }
    if (silent) { await logEvent(db, threadId, "agent", "silent", { reason: "not_watheq" }); await markDone(); return; }

    if (verdict.verdict === "approve" && draft) {
      if (modeFor(thread) === "draft" && !sim) {
        const { data: ev } = await db.from("support_events").select("id").eq("thread_id", threadId).eq("type", "draft").order("id", { ascending: false }).limit(1).maybeSingle();
        if (adminChat()) await tgSend(adminChat(), `📝 <b>مسودة رد (وافق عليها المراجع)</b> — ${esc(thread.contact_name || thread.contact)}\n\n${esc(recentInboundText(hist, 3))}\n\n<b>الرد:</b>\n${esc(draft)}`, [[{ text: "✅ أرسل", callback_data: `sup:send:${(ev as any)?.id}` }]]);
      } else {
        await deliver(db, thread, draft, "agent", sim);
      }
    } else {
      if (!escalated) await escalate(db, thread, hist, { category: "reviewer", summary: `المراجع لم يوافق: ${verdict.problems.join(" · ").slice(0, 300)}`, question: "كيف نرد على العميل؟", draft }, sim);
      const toldAlready = hist.slice(-3).some((m: any) => m.direction === "out" && m.body === HOLDING_REPLY);
      if (!toldAlready) await deliver(db, thread, HOLDING_REPLY, "system", sim);
    }
    await markDone();
  } catch (e: any) {
    Sentry.captureException(e, { tags: { job: "support-pipeline" } });
    await logEvent(db, threadId, "system", "error", { where: "pipeline", error: String(e?.message || e).slice(0, 500) });
    if (sim) sim.out.push({ type: "error", error: String(e?.message || e) });
    else {
      if (adminChat()) await tgSend(adminChat(), `⚠️ <b>دعم وثيق:</b> خطأ أثناء معالجة محادثة — ${esc(String(e?.message || e).slice(0, 300))}`);
      /* العميل لا يبقى بلا رد إن تعطّل النموذج: رد انتظار ثابت مرة واحدة، وعبيد عنده التنبيه */
      try {
        const { data: th } = await db.from("support_threads").select("*").eq("id", threadId).maybeSingle();
        /* الحساب الشخصي: لا رد انتظار عند العطل — قد لا تكون الرسالة عن وثيق أصلًا */
        if (th?.channel === "telegram_biz" || silentRun) throw new Error("skip-holding");
        const { data: last } = await db.from("support_messages").select("body, direction").eq("thread_id", threadId).order("created_at", { ascending: false }).limit(3);
        if (th && !(last || []).some((m: any) => m.direction === "out" && m.body === HOLDING_REPLY)) await deliver(db, th, HOLDING_REPLY, "system");
      } catch { /* لا شيء */ }
    }
  } finally {
    await release(db, threadId);
  }
}

/** انتظار قصير ثم المعالجة: من يرسل عدة رسائل/فويسات متتالية يُرد عليه مرة واحدة */
export async function debouncedProcess(db: SupabaseClient, threadId: string, messageId: string, waitMs = 7000) {
  await sleep(waitMs);
  const { data: newer } = await db.from("support_messages").select("id, created_at").eq("thread_id", threadId).eq("direction", "in").is("processed_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (newer && (newer as any).id !== messageId) return;   // رسالة أحدث ستتولى المعالجة
  await processThread(db, threadId);
}
