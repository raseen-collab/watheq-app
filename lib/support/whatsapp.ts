/** ============================================================
 *  وثيق — واتساب (Cloud API من ميتا، أو 360dialog إن لزم شريك للرقم المشترك)
 *
 *  المتغيرات (يضعها عبيد في Vercel):
 *    WHATSAPP_PROVIDER        meta (افتراضي) | 360dialog
 *    WHATSAPP_TOKEN           ميتا: رمز النظام الدائم · 360dialog: D360-API-KEY
 *    WHATSAPP_PHONE_NUMBER_ID ميتا فقط
 *    WHATSAPP_APP_SECRET      ميتا: للتحقق من توقيع X-Hub-Signature-256
 *    WHATSAPP_VERIFY_TOKEN    كلمة التحقق عند تسجيل الـwebhook (وفي 360dialog: ?k= في الرابط)
 *  ============================================================ */
import crypto from "crypto";

const GRAPH = () => `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || "v23.0"}`;
const D360 = "https://waba-v2.360dialog.io";
const provider = () => (process.env.WHATSAPP_PROVIDER === "360dialog" ? "360dialog" : "meta");
const token = () => process.env.WHATSAPP_TOKEN || "";

export function whatsappConfigured(): boolean {
  return !!token() && (provider() === "360dialog" || !!process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/** توقيع ميتا: HMAC-SHA256 للجسم الخام بسرّ التطبيق — مقارنة ثابتة الزمن */
export function verifyMetaSignature(raw: string, header: string | null, secret: string): boolean {
  if (!header || !secret || !header.startsWith("sha256=")) return false;
  const exp = crypto.createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  const got = header.slice(7);
  if (!/^[0-9a-f]{64}$/i.test(got)) return false;
  return crypto.timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(exp, "hex"));
}

export type Inbound = {
  kind: "in" | "echo";            // echo = رسالة أرسلها عبيد من تطبيق واتساب بزنس (الرقم المشترك)
  contact: string;                // رقم العميل كما يرسله واتساب
  name?: string | null;
  id: string;                     // wamid
  type: string;                   // text · audio · image · document · ...
  text?: string | null;
  mediaId?: string | null;
  mediaUrl?: string | null;
  mime?: string | null;
  ts?: number | null;
};

/** يستخرج الرسائل من جسم الـwebhook (يتجاهل حالات التسليم والقراءة) */
export function parseWebhook(payload: any): Inbound[] {
  const out: Inbound[] = [];
  for (const e of payload?.entry || []) {
    for (const ch of e?.changes || []) {
      const v = ch?.value || {};
      const names = new Map<string, string>();
      for (const c of v.contacts || []) if (c?.wa_id) names.set(String(c.wa_id), c?.profile?.name || "");
      const pick = (m: any, kind: "in" | "echo") => {
        const type = String(m?.type || "unknown");
        const media = m?.[type] && typeof m[type] === "object" ? m[type] : null;
        const contact = String(kind === "in" ? m?.from : m?.to || "");
        if (!contact || !m?.id) return;
        out.push({
          kind, contact, name: names.get(contact) || null, id: String(m.id), type,
          text: type === "text" ? String(m?.text?.body || "") : (media?.caption ? String(media.caption) : type === "button" ? String(m?.button?.text || "") : type === "interactive" ? String(m?.interactive?.button_reply?.title || m?.interactive?.list_reply?.title || "") : null),
          mediaId: media?.id ? String(media.id) : null,
          mediaUrl: media?.url ? String(media.url) : null,
          mime: media?.mime_type ? String(media.mime_type) : null,
          ts: Number(m?.timestamp) || null,
        });
      };
      for (const m of v.messages || []) pick(m, "in");
      for (const m of v.message_echoes || []) pick(m, "echo");   // Coexistence: smb_message_echoes
    }
  }
  return out;
}

/** تنزيل وسائط (فويس/صورة) — يعيد البايتات أو null */
export async function downloadMedia(mediaId: string, directUrl?: string | null): Promise<{ buf: Buffer; mime: string } | null> {
  try {
    if (provider() === "360dialog") {
      const meta = await fetch(`${D360}/${encodeURIComponent(mediaId)}`, { headers: { "D360-API-KEY": token() }, cache: "no-store" });
      if (!meta.ok) return null;
      const j = await meta.json();
      const url = String(j?.url || "").replace(/^https:\/\/lookaside\.fbsbx\.com/, D360);
      const r = await fetch(url, { headers: { "D360-API-KEY": token() }, cache: "no-store" });
      if (!r.ok) return null;
      return { buf: Buffer.from(await r.arrayBuffer()), mime: r.headers.get("content-type") || j?.mime_type || "audio/ogg" };
    }
    let url = directUrl || "";
    let mime = "";
    if (!url) {
      const meta = await fetch(`${GRAPH()}/${encodeURIComponent(mediaId)}`, { headers: { Authorization: `Bearer ${token()}` }, cache: "no-store" });
      if (!meta.ok) return null;
      const j = await meta.json();
      url = String(j?.url || ""); mime = String(j?.mime_type || "");
    }
    if (!url) return null;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token()}` }, cache: "no-store" });
    if (!r.ok) return null;
    return { buf: Buffer.from(await r.arrayBuffer()), mime: mime || r.headers.get("content-type") || "audio/ogg" };
  } catch {
    return null;
  }
}

/** إرسال نص — واتساب يقبل 4096 حرفًا للرسالة، نقسم الأطول على أسطر */
export async function sendText(to: string, body: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const parts: string[] = [];
  let rest = String(body || "").trim();
  while (rest.length > 3800) {
    let cut = rest.lastIndexOf("\n", 3800);
    if (cut < 1000) cut = 3800;
    parts.push(rest.slice(0, cut)); rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  let lastId: string | undefined;
  for (const p of parts) {
    const payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: p } };
    const res = provider() === "360dialog"
      ? await fetch(`${D360}/messages`, { method: "POST", cache: "no-store", headers: { "D360-API-KEY": token(), "content-type": "application/json" }, body: JSON.stringify(payload) })
      : await fetch(`${GRAPH()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, { method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: String(j?.error?.message || res.status).slice(0, 300) };
    lastId = j?.messages?.[0]?.id;
  }
  return { ok: true, id: lastId };
}

/** علامة «مقروءة» — تُشعر العميل أن رسالته وصلت (لا يهم لو فشلت) */
export async function markRead(messageId: string): Promise<void> {
  try {
    const payload = { messaging_product: "whatsapp", status: "read", message_id: messageId };
    if (provider() === "360dialog") await fetch(`${D360}/messages`, { method: "POST", cache: "no-store", headers: { "D360-API-KEY": token(), "content-type": "application/json" }, body: JSON.stringify(payload) });
    else await fetch(`${GRAPH()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, { method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
  } catch { /* لا شيء */ }
}
