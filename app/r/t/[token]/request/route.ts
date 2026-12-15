import { denyHeaders, TOKEN_RE } from "@/lib/hoaPortal";
import { renderTenantDeny } from "@/lib/tenantPortal";
import { portalDb, clientIp, readPortalMultipart } from "@/lib/hoaPortalServer";
import { REQUEST_CATEGORIES } from "@/lib/hoaMoney";
import { notifyPortalEvent } from "@/lib/portalNotify";
import { PUBLIC_BODY_MAX_BYTES, TENANT_MAX_PHOTOS } from "@/lib/techLink";
import { uploadPublicPhotos } from "@/lib/publicPhotoUpload";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * طلب صيانة من صفحة المستأجر — POST /r/t/{token}/request.
 * v79: خانة «عاجل» (priority=urgent) — قبل تشغيل v79 تُرسل بدونها فلا ينكسر شيء.
 * v133: حتى 3 صور للمشكلة (multipart) تظهر للمكتب صور «قبل» في الطلب نفسه.
 *   الطلب يُحفظ أولًا عبر watheq_tenant_request_submit_id (غلاف للدالة نفسها يرجع معرّف الطلب)،
 *   ثم تُرفع الصور بمفتاح الخدمة تحت {office}/{request}/ — مسارهما من القاعدة لا من المتصفح.
 *   صورة مرفوضة (صيغة/حجم) لا تُسقط الطلب: يُحفظ النص وتُذكر الصور التي لم تُرفع.
 *   قبل تشغيل v133: الطلب يُحفظ بالدالة القديمة وتُذكر الصور أنها لم تُرفع.
 * الوصف حتى 1000 حرف. الحد (5 مفتوحة) في القاعدة. بعد الحفظ: تنبيه فوري لصاحب المكتب.
 */
const deny = (msg?: string, status = 404) => new Response(renderTenantDeny(msg), { status, headers: denyHeaders });
const back = (path: string) => new Response(null, { status: 303, headers: { location: path, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
const CATS = new Set(REQUEST_CATEGORIES.map((c) => c.v));
const MISSING = /Could not find|schema cache|does not exist/i;

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const token = String(params?.token || "");
  if (!TOKEN_RE.test(token)) return deny();
  const base = `/r/t/${token}`;
  const r = await readPortalMultipart(req, PUBLIC_BODY_MAX_BYTES);
  if (!r.ok) return r.status === 413 ? back(`${base}?m=req_photo_big#req`) : deny(r.msg, r.status);
  const f = r.f;

  const category = String(f.get("category") || "");
  const location = String(f.get("location") || "");
  const description = String(f.get("description") || "").replace(/[ \t]+/g, " ").trim();
  const priority = f.get("urgent") ? "urgent" : "normal";
  if (!CATS.has(category) || (location !== "common" && location !== "unit")) return back(`${base}?m=req_bad#req`);
  if (description.length < 3 || description.length > 1000) return back(`${base}?m=req_text#req`);
  const photos = r.files;

  const db = portalDb();
  if (!db) return deny("الخدمة غير مهيأة", 500);
  try {
    const args = { p_token: token, p_category: category, p_location: location, p_description: description, p_ip: clientIp(req) };
    let result: string | null = null;
    let reqId: string | null = null, office: string | null = null;
    if (photos.length) {
      const s = await db.rpc("watheq_tenant_request_submit_id", { ...args, p_priority: priority });
      if (s.error && !MISSING.test(s.error.message || "")) throw s.error;
      if (!s.error) { const d = (s.data || {}) as any; result = d.result || null; reqId = d.id || null; office = d.office_id || null; }
    }
    if (result === null) {
      let { data, error } = await db.rpc("watheq_tenant_request_submit", { ...args, p_priority: priority });
      /* قبل schema-v79 لا تعرف الدالة p_priority — نعيد بدونها (الطلب أهم من الأولوية) */
      if (error && /p_priority|Could not find|schema cache/i.test(error.message || "")) ({ data, error } = await db.rpc("watheq_tenant_request_submit", args));
      if (error) throw error;
      result = data as string;
    }
    switch (result) {
      case "ok": {
        let flash = "req_ok";
        if (photos.length) {
          if (!reqId || !office) flash = "req_ok_nophoto";
          else {
            const up = await uploadPublicPhotos(db, { office, request: reqId, side: "before", who: "tenant", files: photos, max: TENANT_MAX_PHOTOS })
              .catch(() => ({ uploaded: 0, rejected: photos.length, full: false, why: "error" as const }));
            flash = up.rejected ? (up.uploaded ? "req_ok_somephoto" : "req_ok_nophoto") : "req_ok_photo";
          }
        }
        await notifyPortalEvent(db, "tenant", token, { type: "request", category, location, description, urgent: priority === "urgent" });
        return back(`${base}?m=${flash}#req`);
      }
      case "bad_category": case "bad_location": return back(`${base}?m=req_bad#req`);
      case "bad_text": return back(`${base}?m=req_text#req`);
      case "too_many": return back(`${base}?m=req_many#req`);
      case "inactive": return back(`${base}?m=inactive`);
      case "invalid_link": return deny();
      default: return back(`${base}?m=req_err#req`);
    }
  } catch (e: any) {
    console.error("tenant request failed", e?.message);
    return back(`${base}?m=req_err#req`);
  }
}
