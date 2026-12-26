import { iconizeHtml } from "@/lib/emoji-icons";
import { portalHeaders, denyHeaders } from "@/lib/hoaPortal";
import { portalDb, newNonce } from "@/lib/hoaPortalServer";
import { renderTechPage, renderTechStatePage, TECH_TOKEN_RE, TECH_FLASH, type TechPageData } from "@/lib/techLink";
import { signedRequestPhotos, imagePageHeaders } from "@/lib/publicPhotoUpload";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * 🔧 رابط الفني — /r/m/{token} (schema-v133)
 * صفحة بلا حساب لطلب صيانة واحد: المطلوب والمكان وجوال المكتب، ورفع صور قبل/بعد، و«تم الإنجاز».
 * مفتاح الخدمة لا يستدعي إلا watheq_tech_link_open التي تتحقق من الرمز وترجع الحقول المسموحة وحدها
 * (لا هوية ولا إيجار ولا دفعات ولا مالك؛ جوال المستأجر فقط إن اختاره المكتب).
 * الملغى والمنتهي والمستعمل والمغلق: رسالة عربية واضحة. المجهول: الرد نفسه دائمًا.
 */
const stateHeaders = (nonce: string) => portalHeaders(nonce);

export async function GET(req: Request, { params }: { params: { token: string } }) {
  const token = String(params?.token || "");
  const nonce = newNonce();
  const base = `/r/m/${token}`;
  if (!TECH_TOKEN_RE.test(token)) return new Response(iconizeHtml(renderTechStatePage(null, { nonce, base })), { status: 404, headers: stateHeaders(nonce) });
  const db = portalDb();
  if (!db) return new Response("الخدمة غير مهيأة", { status: 500, headers: denyHeaders });
  try {
    const { data, error } = await db.rpc("watheq_tech_link_open", { p_token: token });
    if (error) throw error;
    const m = new URL(req.url).searchParams.get("m");
    const flash = m && TECH_FLASH[m] ? m : null;
    const d = data as TechPageData | null;
    if (!d || d.state !== "ok" || !d.request || !d.property || !d.office_id || !d.request_id) {
      return new Response(iconizeHtml(renderTechStatePage(d, { nonce, base, flash })), { status: d ? 200 : 404, headers: stateHeaders(nonce) });
    }
    const photos = await signedRequestPhotos(db, d.office_id, d.request_id);
    return new Response(iconizeHtml(renderTechPage(d, { nonce, base, flash, photos })), { headers: imagePageHeaders(portalHeaders(nonce)) });
  } catch (e: any) {
    console.error("tech link page failed", e?.message);
    return new Response(iconizeHtml(renderTechStatePage(null, { nonce, base }).replace("هذا الرابط غير متاح", "تعذّر تحميل الصفحة الآن — أعد فتح الرابط بعد قليل")),
      { status: 503, headers: stateHeaders(nonce) });
  }
}
