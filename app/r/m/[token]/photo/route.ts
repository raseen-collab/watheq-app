import { denyHeaders } from "@/lib/hoaPortal";
import { portalDb, readPortalMultipart } from "@/lib/hoaPortalServer";
import { TECH_TOKEN_RE, PUBLIC_BODY_MAX_BYTES } from "@/lib/techLink";
import { MAX_PHOTOS_PER_SIDE } from "@/lib/maintenance";
import { uploadPublicPhotos } from "@/lib/publicPhotoUpload";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * رفع صور الفني — POST /r/m/{token}/photo (multipart: side + photo[]).
 * 1) watheq_tech_link_upload يتحقق من الرابط ويطبّق حدّ المعدل (12 كل 10 دقائق · 40 للرابط)
 *    ويرجع مكتب الطلب ومعرّفه — المسار لا يأتي من المتصفح أبدًا.
 * 2) كل صورة تُفحص من بايتاتها (jpeg/png/webp ≤ 4MB) ولا تتجاوز الجهة 6 صور (كصور المكتب).
 */
const back = (path: string) => new Response(null, { status: 303, headers: { location: path, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const token = String(params?.token || "");
  if (!TECH_TOKEN_RE.test(token)) return new Response("هذا الرابط غير متاح", { status: 404, headers: denyHeaders });
  const base = `/r/m/${token}`;
  const r = await readPortalMultipart(req, PUBLIC_BODY_MAX_BYTES);
  if (!r.ok) return back(`${base}?m=${r.status === 413 ? "up_big" : "up_err"}`);
  const side = r.f.get("side") === "after" ? "after" : r.f.get("side") === "before" ? "before" : null;
  if (!side) return back(`${base}?m=up_err`);
  if (!r.files.length) return back(`${base}?m=up_none#${side}`);
  const db = portalDb();
  if (!db) return new Response("الخدمة غير مهيأة", { status: 500, headers: denyHeaders });
  try {
    const { data, error } = await db.rpc("watheq_tech_link_upload", { p_token: token, p_count: Math.min(r.files.length, MAX_PHOTOS_PER_SIDE) });
    if (error) throw error;
    const g = data as { state: string; office_id?: string; request_id?: string; granted?: number };
    if (g.state === "rate") return back(`${base}?m=up_rate#${side}`);
    if (g.state !== "ok" || !g.office_id || !g.request_id) return back(base);
    const up = await uploadPublicPhotos(db, { office: g.office_id, request: g.request_id, side, who: "tech", files: r.files, max: Number(g.granted) || 0 });
    if (up.uploaded && !up.rejected) return back(`${base}?m=up_ok#${side}`);
    if (up.uploaded) return back(`${base}?m=up_some#${side}`);
    if (up.full) return back(`${base}?m=up_full#${side}`);
    const m = up.why === "big" ? "up_big" : up.why === "type" || up.why === "heic" ? "up_type" : (Number(g.granted) || 0) < r.files.length ? "up_rate" : "up_err";
    return back(`${base}?m=${m}#${side}`);
  } catch (e: any) {
    console.error("tech link upload failed", e?.message);
    return back(`${base}?m=up_err#${side}`);
  }
}
