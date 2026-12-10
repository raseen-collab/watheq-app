import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase-server";
import VapidGenerator from "@/components/VapidGenerator";

export const dynamic = "force-dynamic";

/**
 * (v125) توليد مفاتيح إشعارات الجوال/المتصفح (VAPID) — للإدارة فقط.
 * المفتاحان يُولَّدان داخل متصفح عبيد (WebCrypto) ولا يمرّان بالخادم ولا بأي محادثة؛
 * ينسخهما بنفسه إلى إعدادات Vercel. الحماية نفسها في بقية لوحة الإدارة: ADMIN_USER_IDS.
 */
export default async function VapidPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const allowed = (process.env.ADMIN_USER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!user || !allowed.includes(user.id)) notFound();
  const configured = !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
  return (
    <main className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-deep text-xl mb-2">🔔 مفاتيح الإشعارات (VAPID)</h1>
      {configured
        ? <p className="text-sm text-[#137a50] font-semibold mb-4">✓ المفتاحان مضبوطان في Vercel — الإشعارات تعمل. لا تولّد مفتاحين جديدين إلا لسبب: تغييرهما يوقف إشعارات كل الأجهزة حتى يُعاد تفعيلها.</p>
        : <p className="text-sm text-muted mb-4">الإشعارات تبقى مخفية في وثيق حتى يُضبط المفتاحان في Vercel.</p>}
      <VapidGenerator />
    </main>
  );
}
