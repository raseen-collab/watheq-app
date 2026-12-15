import { denyHeaders } from "@/lib/hoaPortal";
import { portalDb, clientIp, readPortalForm } from "@/lib/hoaPortalServer";
import { TECH_TOKEN_RE, TECH_NOTE_MAX } from "@/lib/techLink";
import { notifyTechDone } from "@/lib/portalNotify";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * «تم الإنجاز» من الفني — POST /r/m/{token}/done (نموذج عادي ≤ 4KB).
 * watheq_tech_link_done يمرّ بالانتقال نفسه الذي يستعمله المكتب (watheq_request_transition → done)
 * ويُسجّل «الفني عبر الرابط» في سجل الطلب، ثم يتوقف الرابط. بعده تنبيه فوري للمكتب.
 */
const back = (path: string) => new Response(null, { status: 303, headers: { location: path, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const token = String(params?.token || "");
  if (!TECH_TOKEN_RE.test(token)) return new Response("هذا الرابط غير متاح", { status: 404, headers: denyHeaders });
  const base = `/r/m/${token}`;
  const r = await readPortalForm(req, 4096);
  if (!r.ok) return back(`${base}?m=${r.status === 413 ? "note_long" : "done_err"}#done`);
  const note = String(r.f.get("note") || "").replace(/[ \t]+/g, " ").trim();
  if (note.length > TECH_NOTE_MAX) return back(`${base}?m=note_long#done`);
  const db = portalDb();
  if (!db) return new Response("الخدمة غير مهيأة", { status: 500, headers: denyHeaders });
  try {
    const { data, error } = await db.rpc("watheq_tech_link_done", { p_token: token, p_note: note || null, p_ip: clientIp(req) });
    if (error) throw error;
    const d = (data || {}) as { result?: string } & Record<string, any>;
    if (d.result === "bad_note") return back(`${base}?m=note_long#done`);
    if (d.result === "ok") await notifyTechDone(db, d as any, note || null);
    return back(base);
  } catch (e: any) {
    console.error("tech link done failed", e?.message);
    return back(`${base}?m=done_err#done`);
  }
}
