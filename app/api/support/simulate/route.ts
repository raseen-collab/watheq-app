import { NextResponse } from "next/server";
import { createClient as createService } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase-server";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { findAccountByPhone } from "@/lib/support/tools";
import { normalizePhone } from "@/lib/support/core";
import { processThread, type Sim } from "@/lib/support/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * وثيق — تجربة مكتب الدعم بلا واتساب (للإدارة فقط: ADMIN_USER_IDS).
 * POST { as_phone?: "05…" (يتقمّص حساب هذا الرقم المسجّل), messages: ["…"], thread_id?: لمتابعة محادثة تجريبية }
 * يعيد ما كان سيُرسل للعميل/لعبيد وحكم المراجع — بلا إرسال واتساب ولا تليجرام ولا بلاغ GitHub.
 */
export async function POST(req: Request) {
  const { data: { user } } = await createClient().auth.getUser();
  const allowed = (process.env.ADMIN_USER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!user || !allowed.includes(user.id)) return NextResponse.json({ error: "غير مصرّح" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const msgs: string[] = (Array.isArray(body?.messages) ? body.messages : []).map((m: any) => String(m || "").slice(0, 2000)).filter(Boolean).slice(0, 10);
  if (!msgs.length) return NextResponse.json({ error: "messages" }, { status: 400 });

  const db = createService(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });
  let threadId = String(body?.thread_id || "").match(/^[0-9a-f-]{36}$/i)?.[0] || null;
  if (threadId) {
    const { data: t } = await db.from("support_threads").select("contact").eq("id", threadId).maybeSingle();
    if (!t || !String((t as any).contact).startsWith("sim-")) return NextResponse.json({ error: "ليست محادثة تجريبية" }, { status: 400 });
  } else {
    const phone = normalizePhone(body?.as_phone || "");
    const userId = phone ? await findAccountByPhone(db, phone) : null;
    const { data: t, error } = await db.from("support_threads").insert({ channel: "whatsapp", contact: `sim-${phone || "anon"}-${Date.now()}`, contact_name: "تجربة", user_id: userId }).select("id").single();
    if (error || !t) return NextResponse.json({ error: error?.message || "thread" }, { status: 500 });
    threadId = (t as any).id;
  }
  const t0 = new Date().toISOString();
  for (const m of msgs) {
    const voice = m.startsWith("🎤");
    await db.from("support_messages").insert({ thread_id: threadId, direction: "in", kind: voice ? "voice" : "text", body: voice ? m.slice(2).trim() : m, stt_confidence: voice ? Number(body?.stt_confidence ?? 0.9) : null, author: "customer" });
  }
  const sim: Sim = { out: [] };
  await processThread(db, threadId!, { sim });
  const { data: events } = await db.from("support_events").select("actor, type, detail, created_at").eq("thread_id", threadId).gte("created_at", t0).order("id");
  return NextResponse.json({ thread_id: threadId, out: sim.out, events });
}
