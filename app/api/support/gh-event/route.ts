import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { createClient } from "@supabase/supabase-js";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { tgSend } from "@/lib/telegram";
import { processThread, logEvent } from "@/lib/support/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * وثيق — أحداث خط الإصلاح من GitHub Actions (محمي بـ SUPPORT_HOOK_SECRET في ترويسة x-support-secret).
 *   merged      دُمج إصلاح بلاغ دعم ونُشر → يُبلَّغ العميل (الرد يمر على المراجع)
 *   needs_owner الإصلاح يمس المال/الحسابات أو فشل مرتين → تنبيه لعبيد على تليجرام برابط طلب الدمج
 */
export async function POST(req: Request) {
  const secret = process.env.SUPPORT_HOOK_SECRET;
  if (!secret || req.headers.get("x-support-secret") !== secret) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await req.json().catch(() => null);
  const type = String(body?.type || "");
  const thread = String(body?.thread || "").match(/^[0-9a-f-]{36}$/i)?.[0] || null;
  const title = String(body?.title || "").slice(0, 200);
  const url = String(body?.url || "").startsWith("https://github.com/") ? String(body.url).slice(0, 300) : "";
  const reason = String(body?.reason || "").slice(0, 600);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });

  if (type === "needs_owner") {
    const chat = process.env.ADMIN_TELEGRAM_CHAT_ID;
    if (chat) await tgSend(chat, `🛠 <b>إصلاح جاهز ينتظر موافقتك</b>\n${esc(title)}\nالسبب: ${esc(reason || "يمس المال أو الحسابات")}${url ? `\n${url}` : ""}\n\nراجع وادمج من GitHub إن كان مناسبًا — وأبلغ العميل تلقائيًّا بعد الدمج.`);
    if (thread) await logEvent(db, thread, "system", "fix_needs_owner", { title, url, reason });
    return NextResponse.json({ ok: true });
  }
  if (type === "merged" && thread) {
    waitUntil((async () => {
      await logEvent(db, thread, "system", "fix_deployed", { title, url });
      await processThread(db, thread, { systemNote: `الخلل الذي بلّغ عنه العميل («${title}») أُصلح ونُشر الآن في الموقع. أبلغه بلطف واختصار واطلب منه يجرب ويرد علينا لو بقي شي.` });
    })());
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: false, error: "type" }, { status: 400 });
}
