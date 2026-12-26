/**
 * وثيق — إشعارات الجوال والمتصفح (Web Push، schema-v125، 10 ديسمبر 2026).
 *
 * خادم فقط (مفتاح الخدمة + VAPID). المفاتيح في Vercel يُدخلها عبيد بنفسه:
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY · VAPID_PRIVATE_KEY  (تُولَّد من /admin/vapid داخل متصفحه)
 * بلا مفاتيح: لا شيء يُرسل ولا خطأ يظهر — الميزة صامتة حتى تُضبط.
 *
 * لا يُسقط حدثًا أبدًا: البلاغ حُفظ قبل الاستدعاء، وأي فشل هنا يُسجَّل فقط.
 * الاشتراك المنتهي (404/410 من خادم الدفع) يُحذف؛ وغيره يُعدّ فشله ويُحذف بعد 5 مرات متتالية.
 */
import { unitTitle } from "./domain";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PushPayload = { title: string; body: string; url?: string; tag?: string };
export type PushTarget = { id: string; endpoint: string; p256dh: string; auth: string };

/** نص الإشعار: بلا أسماء أشخاص (يظهر على شاشة القفل) — العقار والوحدة والمبلغ فقط */
export function claimPushText(info: { place?: string | null; unit?: string | null }, amount: number): PushPayload {
  const where = [info.place, info.unit ? `${unitTitle("وحدة", info.unit, "plain")}` : null].filter(Boolean).join(" · ");
  return { title: "💳 بلاغ حوالة جديد", body: `${Number(amount || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} ريال${where ? ` — ${where}` : ""}. طابقه مع البنك ثم اعتمده.`, url: "/dashboard/property", tag: "claim" };
}
export function requestPushText(info: { place?: string | null; unit?: string | null }, urgent?: boolean): PushPayload {
  const where = [info.place, info.unit ? `${unitTitle("وحدة", info.unit, "plain")}` : null].filter(Boolean).join(" · ");
  return { title: urgent ? "🚨 طلب صيانة عاجل" : "🛠 طلب صيانة جديد", body: where || "من رابط المستأجر", url: "/dashboard/property/maintenance", tag: "request" };
}

export const pushConfigured = () => !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

let configured = false;
async function lib() {
  const wp = (await import("web-push")).default;
  if (!configured) {
    wp.setVapidDetails("https://app.watheqapp.com", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
    configured = true;
  }
  return wp;
}

/** يرسل لأجهزة محددة ويرتّب الاشتراكات بعدها. يرجع عدد ما وصل */
export async function sendPush(db: SupabaseClient, targets: PushTarget[], payload: PushPayload): Promise<number> {
  if (!pushConfigured() || !targets.length) return 0;
  const wp = await lib();
  const body = JSON.stringify({ ...payload, title: payload.title.slice(0, 80), body: payload.body.slice(0, 240) });
  let ok = 0;
  await Promise.all(targets.slice(0, 50).map(async (t) => {
    try {
      await wp.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, body, { TTL: 6 * 3600, urgency: "high", timeout: 5000 });
      ok++;
      await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), fail_count: 0 }).eq("id", t.id);
    } catch (e: any) {
      const code = Number(e?.statusCode) || 0;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", t.id);
      else {
        const { data } = await db.from("push_subscriptions").select("fail_count").eq("id", t.id).maybeSingle();
        const n = (Number((data as any)?.fail_count) || 0) + 1;
        if (n >= 5) await db.from("push_subscriptions").delete().eq("id", t.id);
        else await db.from("push_subscriptions").update({ fail_count: n }).eq("id", t.id);
        console.error("push failed", code, String(e?.body || e?.message || e).slice(0, 200));
      }
    }
  }));
  return ok;
}

/** حدث لمكتب: صاحبه + الموظفون بالصلاحية ونطاق العقار (watheq_push_targets) */
export async function pushToOffice(db: SupabaseClient, o: { officeId: string; propertyId?: string | null; perm: string; ownerOnly?: boolean }, payload: PushPayload): Promise<number> {
  if (!pushConfigured() || !o.officeId) return 0;
  try {
    const { data, error } = await (db as any).rpc("watheq_push_targets", { p_office: o.officeId, p_property: o.propertyId || null, p_perm: o.perm, p_owner_only: !!o.ownerOnly });
    if (error) {
      if (!/Could not find|does not exist|schema cache/i.test(error.message || "")) console.error("push targets failed", error.message);
      return 0;
    }
    return await sendPush(db, (data || []) as PushTarget[], payload);
  } catch (e: any) { console.error("push office failed", e?.message || e); return 0; }
}
