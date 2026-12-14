import { denyHeaders } from "@/lib/hoaPortal";
import { portalDb, readPortalForm } from "@/lib/hoaPortalServer";
import { TECH_TOKEN_RE } from "@/lib/techLink";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * «تراجع» الفني عن الإنجاز — POST /r/m/{token}/undo. خلال 15 دقيقة وما لم يغيّر المكتب الحالة بعده،
 * يعود الطلب «قيد التنفيذ» بالانتقال المشترك نفسه ويعمل الرابط من جديد (watheq_tech_link_undo).
 */
const back = (path: string) => new Response(null, { status: 303, headers: { location: path, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const token = String(params?.token || "");
  if (!TECH_TOKEN_RE.test(token)) return new Response("هذا الرابط غير متاح", { status: 404, headers: denyHeaders });
  const base = `/r/m/${token}`;
  const r = await readPortalForm(req, 1024);
  if (!r.ok) return back(base);
  const db = portalDb();
  if (!db) return new Response("الخدمة غير مهيأة", { status: 500, headers: denyHeaders });
  try {
    const { data, error } = await db.rpc("watheq_tech_link_undo", { p_token: token });
    if (error) throw error;
    return back(`${base}?m=${data === "ok" ? "undo_ok" : "undo_late"}`);
  } catch (e: any) {
    console.error("tech link undo failed", e?.message);
    return back(`${base}?m=undo_late`);
  }
}
