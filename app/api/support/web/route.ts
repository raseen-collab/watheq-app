import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import * as Sentry from "@sentry/nextjs";
import { createClient as createService } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase-server";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { debouncedProcess, logEvent } from "@/lib/support/pipeline";
import { tgSend } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 300;

/**
 * وثيق — الدعم الفني داخل الموقع (v130، 12 ديسمبر 2026).
 *
 * نفس موظف الدعم الآلي ومراجعه (v109) — القناة «web» بدل رقم واتساب مستقل.
 * GET  محادثة السائل (آخر 60 رسالة) وحالتها.
 * POST { text } رسالة جديدة ← تُحفظ ← المعالجة في الخلفية بعد انتظار قصير.
 *
 * الأمان: الجلسة شرط. جهة الاتصال = حساب السائل نفسه (لا يختارها المتصفح)،
 * والحساب الذي يقرأ منه الوكيل = مكتب السائل من watheq_my_office (auth.uid()
 * داخل الدالة) — وللموظف المقيَّد بعقارات معيّنة لا يُربط حساب (دليل الاستخدام فقط).
 * الجداول للخادم فقط (RLS بلا سياسات) فالقراءة هنا بمفتاح الخدمة مقيّدة بالسائل.
 */
const RATE = new Map<string, { n: number; t: number }>();
const WINDOW = 10 * 60_000, MAX = 12;
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const service = () => createService(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });

async function who() {
  const sb = createClient();
  const { data } = await sb.auth.getUser();
  const user = data?.user;
  if (!user) return null;
  let office: string | null = user.id, name: string | null = (user.user_metadata as any)?.full_name || user.email || null;
  try {
    const { data: m } = await sb.rpc("watheq_my_office");
    const row: any = Array.isArray(m) ? m[0] : m;
    if (row?.owner_id) office = row?.perms?.all_properties === false ? null : String(row.owner_id);
  } catch { /* يبقى صاحب حسابه */ }
  return { uid: user.id, office, name };
}

export async function GET() {
  const me = await who();
  if (!me) return NextResponse.json({ ok: false, auth: false }, { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ ok: false, error: "off" }, { status: 503 });
  const db = service();
  const { data: th } = await db.from("support_threads").select("id, status").eq("channel", "web").eq("contact", me.uid).maybeSingle();
  if (!th) return NextResponse.json({ ok: true, messages: [], status: null });
  const { data: rows } = await db.from("support_messages").select("id, direction, body, author, created_at")
    .eq("thread_id", (th as any).id).order("created_at", { ascending: false }).limit(60);
  return NextResponse.json({
    ok: true, status: (th as any).status,
    messages: (rows || []).reverse().map((r: any) => ({ id: r.id, mine: r.direction === "in", text: String(r.body || "").replace(/\n\n\(الصفحة: [^\n]*\)$/, ""), by: r.author, at: r.created_at })),
  });
}

export async function POST(req: Request) {
  const me = await who();
  if (!me) return NextResponse.json({ ok: false, auth: false, error: "سجّل الدخول أولًا." }, { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ ok: false, error: "الدعم غير متاح الآن — راسلنا على واتساب." }, { status: 503 });

  const now = Date.now();
  const cur = RATE.get(me.uid);
  if (cur && now - cur.t < WINDOW) {
    if (cur.n >= MAX) return NextResponse.json({ ok: false, error: "أرسلت رسائل كثيرة للتو — انتظر الرد أو جرّب بعد دقائق." }, { status: 429 });
    cur.n++;
  } else RATE.set(me.uid, { n: 1, t: now });
  if (RATE.size > 5000) RATE.clear();

  const body = await req.json().catch(() => null);
  const text = String(body?.text ?? "").replace(/\u0000/g, "").trim().slice(0, 2000);
  if (text.length < 2) return NextResponse.json({ ok: false, error: "اكتب سؤالك." }, { status: 400 });
  const path = String(body?.path ?? "").replace(/[?#].*$/, "").slice(0, 120);

  const db = service();
  const nowISO = new Date().toISOString();
  let { data: th } = await db.from("support_threads").select("*").eq("channel", "web").eq("contact", me.uid).maybeSingle();
  if (!th) {
    const ins = await db.from("support_threads").insert({ channel: "web", contact: me.uid, contact_name: me.name, user_id: me.office, last_inbound_at: nowISO }).select("*").single();
    if (ins.error) {
      /* سباق رسالتين أوليين: القيد الفريد يمنع محادثتين — نقرأ الموجودة */
      const again = await db.from("support_threads").select("*").eq("channel", "web").eq("contact", me.uid).maybeSingle();
      th = again.data;
      if (!th) {
        Sentry.captureMessage("support web thread: " + ins.error.message, { level: "error" });
        return NextResponse.json({ ok: false, error: "تعذّر الإرسال الآن — جرّب بعد قليل." }, { status: 500 });
      }
    } else th = ins.data;
  } else {
    /* الحساب قد يتغير (انضم لمكتب، تغيّرت صلاحيته): نحدّثه مع كل رسالة */
    await db.from("support_threads").update({ last_inbound_at: nowISO, user_id: me.office, contact_name: me.name, status: (th as any).status === "closed" ? "open" : (th as any).status }).eq("id", (th as any).id);
  }
  const threadId = (th as any).id as string;
  const { data: msg, error: me2 } = await db.from("support_messages")
    .insert({ thread_id: threadId, direction: "in", kind: "text", body: path ? `${text}\n\n(الصفحة: ${path})` : text, author: "customer" })
    .select("id").single();
  if (me2 || !msg) return NextResponse.json({ ok: false, error: "تعذّر الإرسال الآن — جرّب بعد قليل." }, { status: 500 });
  await logEvent(db, threadId, "system", "received", { channel: "web", chars: text.length });

  const mode = String(process.env.SUPPORT_MODE || "auto");
  if (mode === "off") {
    /* الوكيل موقوف: الرسالة لا تضيع — تصل عبيد على تليجرام مباشرة */
    const chat = process.env.ADMIN_TELEGRAM_CHAT_ID;
    if (chat) waitUntil(tgSend(chat, `🛟 <b>سؤال دعم من داخل الموقع</b> (الوكيل موقوف)\n${esc(me.name || me.uid)}\n\n${esc(text.slice(0, 1500))}`).then(() => undefined).catch(() => undefined));
    return NextResponse.json({ ok: true, queued: true });
  }
  waitUntil(debouncedProcess(db, threadId, (msg as any).id, 3000).catch((e) => { Sentry.captureException(e, { tags: { job: "support-web" } }); }));
  return NextResponse.json({ ok: true });
}
