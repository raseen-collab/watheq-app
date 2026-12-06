/* مكتب الدعم — تحليل webhook واتساب والتحقق من التوقيع (6 ديسمبر 2026)
   تشغيل: npx esbuild lib/support/whatsapp.ts --bundle --format=cjs --platform=node --outfile=/tmp/b/supportWa.js && node tests/support-whatsapp.js */
const crypto = require("crypto");
const { parseWebhook, verifyMetaSignature } = require("/tmp/b/supportWa.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

const payload = { object: "whatsapp_business_account", entry: [{ id: "W", changes: [{ field: "messages", value: {
  messaging_product: "whatsapp", metadata: { phone_number_id: "1" },
  contacts: [{ wa_id: "966551112222", profile: { name: "أبو سعد" } }],
  messages: [
    { from: "966551112222", id: "wamid.A", timestamp: "1700000000", type: "text", text: { body: "السلام عليكم" } },
    { from: "966551112222", id: "wamid.B", timestamp: "1700000001", type: "audio", audio: { id: "MEDIA1", mime_type: "audio/ogg; codecs=opus", voice: true } },
    { from: "966551112222", id: "wamid.C", type: "image", image: { id: "IMG", caption: "شوف الخطأ" } },
  ],
  statuses: [{ id: "wamid.X", status: "read" }],
} }, { field: "smb_message_echoes", value: { message_echoes: [{ from: "966550165210", to: "966559998888", id: "wamid.E", type: "text", text: { body: "هلا، معك عبيد" } }] } }] }] };
const items = parseWebhook(payload);
t("4 items (statuses ignored)", items.length === 4);
t("text", items[0].kind === "in" && items[0].text === "السلام عليكم" && items[0].name === "أبو سعد");
t("voice media", items[1].type === "audio" && items[1].mediaId === "MEDIA1" && /ogg/.test(items[1].mime));
t("image caption", items[2].text === "شوف الخطأ" && items[2].mediaId === "IMG");
t("echo → owner message to customer", items[3].kind === "echo" && items[3].contact === "966559998888" && items[3].text === "هلا، معك عبيد");
t("garbage", parseWebhook(null).length === 0 && parseWebhook({ entry: [{}] }).length === 0);

const raw = JSON.stringify(payload);
const sig = "sha256=" + crypto.createHmac("sha256", "s3cr3t").update(raw).digest("hex");
t("sig ok", verifyMetaSignature(raw, sig, "s3cr3t"));
t("sig wrong secret", !verifyMetaSignature(raw, sig, "other"));
t("sig tampered body", !verifyMetaSignature(raw + " ", sig, "s3cr3t"));
t("sig missing", !verifyMetaSignature(raw, null, "s3cr3t") && !verifyMetaSignature(raw, "sha1=abc", "s3cr3t") && !verifyMetaSignature(raw, "sha256=zz", "s3cr3t"));

console.log(`support-whatsapp: ${ok} ✓  ${bad} ✗`);
process.exit(bad ? 1 : 0);
