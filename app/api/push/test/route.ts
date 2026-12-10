import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase-server";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { pushConfigured, sendPush, type PushTarget } from "@/lib/push";

export const dynamic = "force-dynamic";

/**
 * (v125) «إشعار تجريبي» — لأجهزة المستخدم نفسه فقط (من جلسته)، لا لغيره.
 * مفتاح الخدمة يقرأ اشتراكاته ويرسل؛ لا يُرجع شيئًا عن الأجهزة.
 */
export async function POST() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "سجّل الدخول أولًا" }, { status: 401 });
  if (!pushConfigured()) return NextResponse.json({ ok: false, error: "الإشعارات لم تُفعَّل في وثيق بعد" }, { status: 503 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "إعدادات ناقصة" }, { status: 500 });
  const db = createAdmin(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });
  const { data } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", user.id).limit(20);
  const sent = await sendPush(db, (data || []) as PushTarget[], {
    title: "🔔 إشعار تجريبي من وثيق", body: "هكذا يصلك بلاغ الحوالة وطلب الصيانة وملخّص الصباح.", url: "/dashboard/property", tag: "test",
  });
  return NextResponse.json({ ok: true, sent });
}
