import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { sendTelegram } from "@/lib/telegram";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { monitorStats, monitorText, type MThread, type MEvent } from "@/lib/support-monitor";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 30;

const day = (d: Date) => new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", weekday: "long", day: "numeric", month: "long" }).format(d);

/**
 * مراقب بوت الدعم — كل يوم 8 صباحًا بتوقيت الرياض (vercel.json) إلى ADMIN_TELEGRAM_CHAT_ID.
 * آخر 24 ساعة + ما ينتظر قرار عبيد. لا يرسل شيئًا إن لم يكن هناك نشاط.
 * محمي بـ CRON_SECRET (ترويسة فقط). يقرأ فقط — لا يكتب شيئًا.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "غير مصرّح" }, { status: 401 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY, chat = process.env.ADMIN_TELEGRAM_CHAT_ID;
  if (!url || !key || !chat) return NextResponse.json({ ok: false, error: "إعدادات ناقصة" }, { status: 500 });
  const db = createClient(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });
  try {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
    const back = new Date(now.getTime() - 14 * 86400_000).toISOString();   // التصعيدات المعلّقة: آخر أسبوعين
    const [th, ev] = await Promise.all([
      db.from("support_threads").select("id, channel, contact, contact_name, user_id, status, created_at").not("contact", "like", "sim-%").limit(2000),
      db.from("support_events").select("thread_id, actor, type, detail, created_at").gte("created_at", back).order("id").limit(10000),
    ]);
    if (th.error || ev.error) throw new Error((th.error || ev.error)!.message);
    const stats = monitorStats((th.data || []) as MThread[], (ev.data || []) as MEvent[], since, now.toISOString());
    const text = monitorText(stats, day(now));
    if (text) await sendTelegram(chat, text);
    return NextResponse.json({ ok: true, sent: !!text, stats: { ...stats, waiting: stats.waiting.length, escalated: stats.escalated.length } });
  } catch (e: any) {
    Sentry.captureException(e);
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
