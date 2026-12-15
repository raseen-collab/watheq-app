import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_BUCKET, photoDir } from "./maintenance";
import { checkPhoto, photoName, photoSlots, PHOTO_EXT } from "./techLink";

/**
 * (v133) رفع صور الصيانة من الصفحات العامة (الفني والمستأجر) بمفتاح الخدمة — خادم فقط.
 * المسار {office}/{request}/ نفسه الذي يكتب فيه المكتب، والاسم يبدأ بالجهة (before-/after-).
 * office وrequest يأتيان من دالة القاعدة بعد التحقق من الرمز، لا من الطلب.
 * كل صورة تُفحص من بايتاتها (jpeg/png/webp حتى 4MB)، والعدد لا يتجاوز سقف الجهة.
 */
export type UploadResult = { uploaded: number; rejected: number; full: boolean; why: null | "type" | "heic" | "big" | "error" };

export async function uploadPublicPhotos(db: SupabaseClient, o: { office: string; request: string; side: "before" | "after"; who: "tech" | "tenant"; files: File[]; max: number }): Promise<UploadResult> {
  const dir = photoDir(o.office, o.request);
  const bucket = db.storage.from(PHOTO_BUCKET);
  const { data: list, error: le } = await bucket.list(dir, { limit: 100 });
  if (le) return { uploaded: 0, rejected: o.files.length, full: false, why: "error" };
  const names = (list || []).map((x) => x.name);
  const slots = photoSlots(names, o.side, Math.min(o.files.length, o.max));
  const res: UploadResult = { uploaded: 0, rejected: 0, full: slots === 0 && o.files.length > 0, why: null };
  let i = 0;
  for (const file of o.files) {
    if (i >= slots) { res.rejected++; continue; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const c = checkPhoto(bytes, file.size);
    if (!c.ok) { res.rejected++; res.why = res.why || (c.why === "empty" ? "type" : c.why); continue; }
    const path = `${dir}/${photoName(o.side, o.who, PHOTO_EXT[c.type])}`;
    const { error } = await bucket.upload(path, bytes, { contentType: c.type, upsert: false });
    if (error) { res.rejected++; res.why = res.why || "error"; continue; }
    res.uploaded++; i++;
  }
  return res;
}

/** روابط موقّتة (ساعة) لصور طلب واحد — قبل/بعد، حتى 6 لكل جهة */
export async function signedRequestPhotos(db: SupabaseClient, office: string, request: string): Promise<{ before: string[]; after: string[] }> {
  const out = { before: [] as string[], after: [] as string[] };
  try {
    const dir = photoDir(office, request);
    const bucket = db.storage.from(PHOTO_BUCKET);
    const { data: files } = await bucket.list(dir, { limit: 50, sortBy: { column: "created_at", order: "asc" } });
    const names = (files || []).map((f) => f.name).filter((n) => /^(before|after)-/.test(n));
    const want = [...names.filter((n) => n.startsWith("before-")).slice(0, 6), ...names.filter((n) => n.startsWith("after-")).slice(0, 6)];
    if (!want.length) return out;
    const { data: signed } = await bucket.createSignedUrls(want.map((n) => `${dir}/${n}`), 3600);
    (signed || []).forEach((s, i) => { if (s.signedUrl) (want[i].startsWith("after-") ? out.after : out.before).push(s.signedUrl); });
  } catch { /* بلا صور */ }
  return out;
}

/** ترويسات صفحة عامة فيها صور من مضيف Supabase (كصفحة المستأجر /r/t) */
export function imagePageHeaders(base: Record<string, string>): Record<string, string> {
  const h = { ...base };
  let host = "";
  try { host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin; } catch { /* بلا صور */ }
  if (host) h["content-security-policy"] = h["content-security-policy"].replace("img-src data:", `img-src data: ${host}`);
  return h;
}
