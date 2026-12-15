import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@/lib/supabase-server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { tgSend } from "@/lib/telegram";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { SETUP_BUCKET, fileSizeAr } from "@/lib/setup-request";

export const dynamic = "force-dynamic";

/**
 * «نرفع بياناتك عنك» — إبلاغ فريق وثيق بطلب جديد (14 ديسمبر 2026).
 *
 * - الطلب نفسه يُنشأ من المتصفح بجلسة المستخدم (سياسات القاعدة تتحقق).
 * - هنا فقط: نقرأ الطلب بجلسة المستخدم (فلا يُبلَّغ عن طلب لا يراه)، ثم نرسل
 *   لتليجرام الإدارة بيانات المكتب وروابط موقّتة للملفات (3 أيام) بمفتاح الخادم.
 * - فشل الإبلاغ لا يُفشل الطلب: الطلبات المفتوحة تظهر في نبض المنصة اليومي.
 */
const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });

  let id = "";
  try { id = String((await req.json())?.id || ""); } catch { /* */ }
  if (!UUID.test(id)) return NextResponse.json({ ok: false }, { status: 400 });

  const { data: r } = await supabase.from("setup_requests")
    .select("id,user_id,created_by,phone,note,files,created_at,due_at,status").eq("id", id).maybeSingle();
  if (!r || (r as any).created_by !== user.id) return NextResponse.json({ ok: false }, { status: 404 });

  const chat = process.env.ADMIN_TELEGRAM_CHAT_ID;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chat || !url || !key) return NextResponse.json({ ok: true, notified: false });

  try {
    const admin = createAdmin(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });
    const rr = r as any;
    const files = Array.isArray(rr.files) ? rr.files : [];
    const [{ data: prof }, signed] = await Promise.all([
      admin.from("profiles").select("org_name,full_name,billing_phone").eq("id", rr.user_id).maybeSingle(),
      files.length
        ? admin.storage.from(SETUP_BUCKET).createSignedUrls(files.map((f: any) => f.path), 3 * 86400)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const p = (prof || {}) as any;
    const due = new Date(rr.due_at).toLocaleString("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh", weekday: "long", hour: "numeric", minute: "2-digit" });
    const L = [
      `📥 <b>طلب «نرفع بياناتك عنك»</b>`,
      `المكتب: <b>${esc(p.org_name || p.full_name || "بلا اسم")}</b>`,
      `جوال التواصل: ${esc(rr.phone || p.billing_phone || "—")}`,
      `الموعد (24 ساعة): <b>${esc(due)}</b>`,
      rr.note ? `\nالتوضيح:\n${esc(String(rr.note).slice(0, 1500))}` : "",
      files.length ? `\nالملفات (${files.length}) — الروابط صالحة 3 أيام:` : "\nبلا ملفات.",
      ...files.map((f: any, i: number) => {
        const u = (signed as any)?.data?.[i]?.signedUrl;
        return `• ${u ? `<a href="${esc(u)}">${esc(f.name)}</a>` : esc(f.name)} (${fileSizeAr(Number(f.size) || 0)})`;
      }),
    ].filter(Boolean);
    const res: any = await tgSend(chat, L.join("\n"));
    return NextResponse.json({ ok: true, notified: !!res?.ok });
  } catch (e) {
    Sentry.captureException(e, { tags: { job: "setup-request-notify" } });
    return NextResponse.json({ ok: true, notified: false });
  }
}
