import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { parseWebhook, verifyMetaSignature, downloadMedia, markRead } from "@/lib/support/whatsapp";
import { transcribe } from "@/lib/support/stt";
import { findAccountByPhone } from "@/lib/support/tools";
import { normalizePhone } from "@/lib/support/core";
import { debouncedProcess } from "@/lib/support/pipeline";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 300;

/**
 * وثيق — webhook واتساب لمكتب الدعم (v109، 6 ديسمبر 2026).
 * GET: تحقق ميتا عند تسجيل الرابط (hub.verify_token = WHATSAPP_VERIFY_TOKEN).
 * POST: يتحقق من التوقيع، يحفظ الرسالة (ويحوّل الفويس لنص)، يرد 200 فورًا،
 *       ثم يعالج المحادثة في الخلفية (waitUntil) بعد انتظار قصير لتجميع الرسائل المتتالية.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const ok = u.searchParams.get("hub.mode") === "subscribe" && !!process.env.WHATSAPP_VERIFY_TOKEN && u.searchParams.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN;
  return ok ? new Response(u.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("forbidden", { status: 403 });
}

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });

export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.WHATSAPP_APP_SECRET;
  const authed = secret
    ? verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), secret)
    : !!process.env.WHATSAPP_VERIFY_TOKEN && new URL(req.url).searchParams.get("k") === process.env.WHATSAPP_VERIFY_TOKEN;   // 360dialog: سرّ في الرابط
  if (!authed) return NextResponse.json({ ok: false }, { status: 401 });
  let payload: any = null;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }); }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ ok: true });

  const items = parseWebhook(payload);
  if (!items.length) return NextResponse.json({ ok: true });   // حالات تسليم/قراءة
  const client = db();
  waitUntil((async () => {
    for (const m of items) {
      try { await ingest(client, m); } catch (e) { Sentry.captureException(e, { tags: { job: "support-ingest" } }); }
    }
  })());
  return NextResponse.json({ ok: true });
}

async function ingest(client: ReturnType<typeof db>, m: ReturnType<typeof parseWebhook>[number]) {
  const contact = normalizePhone(m.contact) || m.contact;
  // المحادثة (إنشاء أول مرة، وربط الحساب من الرقم المسجّل)
  let { data: thread } = await client.from("support_threads").select("*").eq("channel", "whatsapp").eq("contact", contact).maybeSingle();
  if (!thread) {
    const userId = await findAccountByPhone(client, contact);
    const ins = await client.from("support_threads").insert({ channel: "whatsapp", contact, contact_name: m.name || null, user_id: userId }).select("*").single();
    thread = ins.data;
    if (!thread) { const again = await client.from("support_threads").select("*").eq("channel", "whatsapp").eq("contact", contact).maybeSingle(); thread = again.data; }
    if (!thread) return;
  } else if (!thread.user_id) {
    const userId = await findAccountByPhone(client, contact);   // ربما حدّث رقمه في الإعدادات
    if (userId) { await client.from("support_threads").update({ user_id: userId }).eq("id", thread.id); thread.user_id = userId; }
  }

  // رسالة كتبها عبيد من تطبيق واتساب بزنس (الرقم المشترك): الوكيل يسكت في هذه المحادثة
  if (m.kind === "echo") {
    const quietH = Number(process.env.SUPPORT_OWNER_QUIET_HOURS || 12);
    await client.from("support_messages").insert({ thread_id: thread.id, direction: "out", kind: m.type === "text" ? "text" : "other", body: m.text || null, provider_msg_id: m.id, author: "owner", processed_at: new Date().toISOString() });
    await client.from("support_threads").update({ owner_active_until: new Date(Date.now() + quietH * 3600_000).toISOString(), last_outbound_at: new Date().toISOString() }).eq("id", thread.id);
    return;
  }

  let kind: "text" | "voice" | "image" | "document" | "other" = m.type === "text" || m.type === "button" || m.type === "interactive" ? "text" : m.type === "audio" ? "voice" : m.type === "image" ? "image" : m.type === "document" ? "document" : "other";
  let body = m.text || null;
  let conf: number | null = null;
  if (kind === "voice" && m.mediaId) {
    const media = await downloadMedia(m.mediaId, m.mediaUrl);
    const t = media ? await transcribe(media.buf, media.mime || m.mime || "audio/ogg") : null;
    body = t?.text || null; conf = t ? t.confidence : 0;
  }
  if ((kind === "image" || kind === "document") && !body) body = kind === "image" ? "(أرسل صورة بدون تعليق — غالبًا لقطة شاشة للمشكلة)" : "(أرسل ملفًا)";
  if (kind === "other" && !body) body = `(رسالة من نوع ${m.type})`;

  const ins = await client.from("support_messages").insert({ thread_id: thread.id, direction: "in", kind, body, stt_confidence: conf, media_id: m.mediaId || null, provider_msg_id: m.id, author: "customer" }).select("id").maybeSingle();
  if (!ins.data) return;   // مكرّرة (ميتا أعاد الإرسال) — عولجت سابقًا
  await client.from("support_threads").update({ last_inbound_at: new Date().toISOString(), contact_name: m.name || thread.contact_name, status: thread.status === "closed" ? "open" : thread.status }).eq("id", thread.id);
  await markRead(m.id);
  await debouncedProcess(client, thread.id, ins.data.id);
}
