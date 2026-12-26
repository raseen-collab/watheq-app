import { unitTitle } from "./domain";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tgSend } from "./telegram";
import { requestCatAr, requestLocAr } from "./hoaMoney";
import { pushToOffice, claimPushText, requestPushText } from "./push";

/**
 * وثيق — تنبيه تليجرام فوري للمكتب حين يصل بلاغ من رابط خاص (3 أكتوبر 2026):
 * حوالة أو طلب صيانة، من مستأجر (إدارة الأملاك) أو من مالك (اتحاد الملاك).
 *
 * - البيانات من watheq_portal_notify_info (schema-v70): محادثة صاحب المكتب
 *   واسم العقار/الجمعية والوحدة والاسم — بعد التحقق من الرمز داخل القاعدة.
 * - كل نص يدخل الرسالة يُهرَّب (HTML تليجرام)، والوصف مقصوص.
 * - لا يُسقط البلاغ أبدًا: البلاغ حُفظ قبل الاستدعاء، وأي فشل هنا يُسجَّل فقط.
 * - سقف زمني قصير: لا ينتظر المستأجر تليجرام أكثر من ثانيتين ونصف.
 */
export type PortalEvent =
  | { type: "claim"; amount: number; date: string; ref?: string | null }
  | { type: "request"; category: string; location: string; description: string; urgent?: boolean };

const escT = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (n: number) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function portalNotifyText(kind: "tenant" | "hoa", info: { place?: string | null; unit?: string | null; name?: string | null }, ev: PortalEvent): string {
  const who = kind === "tenant" ? "المستأجر" : "المالك";
  const head = ev.type === "claim" ? `💳 <b>بلاغ حوالة جديد من ${who}</b>`
    : ev.urgent ? `🚨 <b>طلب صيانة عاجل من ${who}</b>` : `🛠 <b>طلب صيانة جديد من ${who}</b>`;
  const lines = [head, "",
    `${kind === "tenant" ? "🏢 العقار" : "🏢 الجمعية"}: ${escT(info.place || "—")}`,
    `🚪 الوحدة: ${escT(info.unit || "—")}`,
    `👤 ${who}: ${escT(info.name || "—")}`];
  if (ev.type === "claim") {
    lines.push(`💰 المبلغ: <b>${money(ev.amount)} ريال</b>`, `📅 تاريخ الحوالة: ${escT(ev.date)}`);
    if (ev.ref) lines.push(`🔖 المرجع: ${escT(ev.ref)}`);
    lines.push("", "طابقها مع كشف البنك ثم اعتمدها أو ارفضها من لوحتك.");
  } else {
    const d = String(ev.description || "").replace(/\s+/g, " ").trim();
    lines.push(`🔧 النوع: ${escT(requestCatAr(ev.category))} · ${escT(requestLocAr(ev.location))}`,
      `📝 ${escT(d.length > 300 ? d.slice(0, 300) + "…" : d)}`);
  }
  return lines.join("\n");
}

export async function notifyPortalEvent(db: SupabaseClient, kind: "tenant" | "hoa", token: string, ev: PortalEvent): Promise<void> {
  const work = (async () => {
    const { data, error } = await db.rpc("watheq_portal_notify_info", { p_kind: kind, p_token: token });
    if (error) {
      /* قبل تطبيق schema-v70 الدالة غير موجودة — صمت، لا ضجيج في السجلات */
      if (!/Could not find|does not exist|schema cache/i.test(error.message || "")) console.error("portal notify info failed", error.message);
      return;
    }
    const info = data as { chat_id?: string | null; place?: string; unit?: string; name?: string; office_id?: string; property_id?: string | null } | null;
    if (!info) return;
    const path = `/dashboard/${kind === "tenant" ? (ev.type === "request" ? "property/maintenance" : "property") : "association"}`;
    const url = `https://app.watheqapp.com${path}`;
    /* (v125) الإشعار على الجوال والمتصفح لمن فعّله — بجانب تليجرام لا بدله. قبل v125 لا office_id فلا إشعار */
    const push = info.office_id
      ? pushToOffice(db, { officeId: info.office_id, propertyId: info.property_id || null, perm: ev.type === "claim" ? "record_payments" : "edit_tenants" },
          { ...(ev.type === "claim" ? claimPushText(info, ev.amount) : requestPushText(info, ev.urgent)), url: path })
      : Promise.resolve(0);
    const tg = info.chat_id ? tgSend(info.chat_id, portalNotifyText(kind, info, ev), [[{ text: "افتح اللوحة", url }]]) : Promise.resolve(null);
    await Promise.all([push, tg]);
  })().catch((e) => console.error("portal notify failed", e?.message || e));
  await Promise.race([work, new Promise((r) => setTimeout(r, 2500))]);
}

/**
 * (v133) أنجز الفني الطلب من رابطه — تنبيه تليجرام وإشعار للمكتب.
 * البيانات من watheq_tech_link_done نفسها (بعد التحقق من الرمز): محادثة المكتب والعقار والوحدة.
 * لا يُسقط الإنجاز أبدًا: حُفظ قبل الاستدعاء، وأي فشل هنا يُسجَّل فقط.
 */
export type TechDoneInfo = { office_id?: string; property_id?: string | null; chat_id?: string | null; place?: string | null;
  unit?: string | null; category?: string; location?: string; tech_name?: string | null };
export function techDoneText(info: TechDoneInfo, note?: string | null): string {
  const n = String(note || "").replace(/\s+/g, " ").trim();
  const lines = [`✅ <b>أنجز الفني طلب الصيانة عبر الرابط</b>`, "",
    `🏢 العقار: ${escT(info.place || "—")}`,
    `🚪 الوحدة: ${escT(info.unit || "—")}`,
    `🔧 النوع: ${escT(requestCatAr(info.category))} · ${escT(requestLocAr(info.location))}`];
  if (info.tech_name) lines.push(`👷 الفني: ${escT(info.tech_name)}`);
  if (n) lines.push(`📝 ملاحظته: ${escT(n.length > 300 ? n.slice(0, 300) + "…" : n)}`);
  lines.push("", "راجع صور «بعد» وسجّل التكلفة من صفحة الصيانة.");
  return lines.join("\n");
}
export async function notifyTechDone(db: SupabaseClient, info: TechDoneInfo, note?: string | null): Promise<void> {
  const work = (async () => {
    if (!info?.office_id) return;
    const path = "/dashboard/property/maintenance";
    const where = [info.place, info.unit ? `${unitTitle("وحدة", info.unit, "plain")}` : null].filter(Boolean).join(" · ");
    const push = pushToOffice(db, { officeId: info.office_id, propertyId: info.property_id || null, perm: "edit_tenants" },
      { title: "✅ أنجز الفني طلب صيانة", body: where || "عبر رابط الفني", url: path, tag: "request" });
    const tg = info.chat_id ? tgSend(info.chat_id, techDoneText(info, note), [[{ text: "افتح الصيانة", url: `https://app.watheqapp.com${path}` }]]) : Promise.resolve(null);
    await Promise.all([push, tg]);
  })().catch((e) => console.error("tech done notify failed", e?.message || e));
  await Promise.race([work, new Promise((r) => setTimeout(r, 2500))]);
}
