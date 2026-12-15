// ============================================================
// وثيق — مستندات العقار (v134، 14 ديسمبر 2026)
//
// مكان لكل عقار (لا لكل مستأجر) يحفظ مستنداته: الصك، عقد الإدارة مع المالك،
// المخططات، رخصة البناء، شهادة الدفاع المدني، وثيقة التأمين، وأخرى.
//
//  • تاريخ الانتهاء معلومة تُعرض فقط — لا تنبيهات نظامية (مسؤولية صاحب العقار).
//  • الحذف أرشفة: الملف يبقى في التخزين والصف يُعلَّم archived_at، فالتراجع ممكن دائمًا.
//  • المسار في التخزين ASCII فقط: {office}/{property_id}/{وقت}-{عشوائي}.{امتداد}
//    والعنوان العربي في الجدول.
// دوال نقية بلا شبكة — تُستعمل في النافذة والاختبار (tests/property-docs.js).
// ============================================================
import { arDate } from "./documents";

export const PROPERTY_DOCS_BUCKET = "property-docs";
/** نفس حدّ ملفات المستأجر (tenant-files) */
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
/** حدّ المستندات الظاهرة (غير المؤرشفة) للعقار الواحد */
export const MAX_DOCS = 60;
export const MAX_TITLE = 120;
export const ACCEPT_DOCS = "application/pdf,.pdf,image/*";

export type PropertyDocType = "deed" | "mgmt_contract" | "plans" | "building_permit" | "civil_defense" | "insurance" | "other";

export const DOC_TYPES: { key: PropertyDocType; label: string; icon: string; officeOnly?: boolean }[] = [
  { key: "deed", label: "صك الملكية", icon: "📜" },
  { key: "mgmt_contract", label: "عقد الإدارة مع المالك", icon: "🤝", officeOnly: true },
  { key: "plans", label: "المخططات", icon: "📐" },
  { key: "building_permit", label: "رخصة البناء", icon: "🏗️" },
  { key: "civil_defense", label: "شهادة الدفاع المدني", icon: "🧯" },
  { key: "insurance", label: "وثيقة التأمين", icon: "🛡️" },
  { key: "other", label: "أخرى", icon: "📄" },
];
const TYPE_KEYS = new Set<string>(DOC_TYPES.map((t) => t.key));

export const isDocType = (k: unknown): k is PropertyDocType => typeof k === "string" && TYPE_KEYS.has(k);
export const docTypeLabel = (k?: string | null) => DOC_TYPES.find((t) => t.key === k)?.label ?? "أخرى";
export const docTypeIcon = (k?: string | null) => DOC_TYPES.find((t) => t.key === k)?.icon ?? "📄";
/**
 * الأنواع المعروضة عند الرفع. «أدير أملاكي بنفسي» لا عقد إدارة له مع مالك —
 * يُخفى من الاختيار، ويبقى اسمه لمستند رُفع من قبل (current).
 */
export function docTypeOptions(selfManaged: boolean, current?: string | null) {
  return DOC_TYPES.filter((t) => !selfManaged || !t.officeOnly || t.key === current);
}

export type PropertyDoc = {
  id: string; user_id?: string; property_id: string; doc_type: string; title: string; path: string;
  mime: string | null; size: number | null; expires_on: string | null;
  uploaded_by: string | null; created_at: string; archived_at: string | null;
};

/** الأنواع المسموحة في الدلو — PDF والصور فقط (الصور تُضغط JPEG في المتصفح) */
export const DOC_MIMES: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};
const IMG_EXT = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif", "gif", "bmp"]);

export type FileCheck =
  | { ok: true; kind: "pdf" | "image"; mime: string; ext: string }
  | { ok: false; reason: string };

/**
 * فحص الملف قبل الرفع. الصورة تُقبل هنا ويُفحص حجمها بعد الضغط (checkSize)،
 * وPDF يُفحص حجمه هنا لأنه يُرفع كما هو. بعض الجوالات ترسل النوع فارغًا — نحكم بالامتداد.
 */
export function checkDocFile(f: { name?: string | null; type?: string | null; size?: number | null }): FileCheck {
  const name = String(f?.name || "");
  const type = String(f?.type || "").toLowerCase();
  const ext = (name.includes(".") ? name.split(".").pop() || "" : "").toLowerCase();
  if (type.startsWith("image/") || (!type && IMG_EXT.has(ext))) return { ok: true, kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (type === "application/pdf" || ((!type || type === "application/octet-stream") && ext === "pdf")) {
    const s = checkSize(f?.size);
    return s ? { ok: false, reason: s } : { ok: true, kind: "pdf", mime: "application/pdf", ext: "pdf" };
  }
  return { ok: false, reason: "نوع غير مدعوم — PDF أو صورة فقط" };
}

/** null = الحجم مقبول، وإلا سبب الرفض */
export function checkSize(n?: number | null): string | null {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "الملف فارغ";
  if (v > MAX_DOC_BYTES) return "أكبر من 10 ميجابايت";
  return null;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** مسار الملف في الدلو: ASCII فقط، والمجلدان الأولان = المكتب والعقار (سياسات التخزين تتحقق منهما) */
export function buildDocPath(office: string, propertyId: string, ext: string, now = Date.now(), rand = Math.random().toString(36).slice(2, 8)): string {
  if (!SAFE_ID.test(String(office)) || !SAFE_ID.test(String(propertyId))) throw new Error("معرّف غير صالح لمسار الملف");
  const e = String(ext || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  const r = String(rand).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "x";
  return `${office}/${propertyId}/${Math.floor(Number(now) || 0)}-${r}.${e}`;
}

/** عنوان نظيف: مسافات مطويّة، بلا امتداد الملف إن أُخذ من اسمه، وحدّ 120 حرفًا */
export function cleanTitle(s?: string | null): string {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE).trim();
}
/** عنوان مبدئي من اسم الملف — أو اسم النوع إن كان الاسم رقمًا من الكاميرا (IMG_2034) */
export function titleFromFile(fileName: string, type: string): string {
  const base = cleanTitle(String(fileName || "").replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[_]+/g, " "));
  if (!base || /^(img|image|scan|dsc|pxl|photo|doc|document)?[\s-]*\d[\d\s-]*$/i.test(base)) return docTypeLabel(type);
  return base;
}

/** تاريخ YYYY-MM-DD صالح أو null */
export function cleanDate(v?: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || "").trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 1900 && +m[1] <= 2200 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * سطر تاريخ الانتهاء — معلومة فقط بلون محايد، لا تنبيه ولا طلب إجراء.
 * null = لا تاريخ مسجّل.
 */
export function expiryText(expiresOn: string | null | undefined, todayISO: string): string | null {
  const d = cleanDate(expiresOn);
  if (!d) return null;
  return d < todayISO ? `انتهى في ${arDate(d)}` : `ينتهي في ${arDate(d)}`;
}

/** الحجم بالعربية كما في ملفات المستأجر */
export function fmtDocSize(n?: number | null): string {
  if (!n && n !== 0) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} ك.ب`;
  return `${(n / 1024 / 1024).toFixed(1)} م.ب`;
}

/** الظاهر مرتّبًا بالنوع (ترتيب القائمة) ثم الأحدث، والمؤرشف وحده */
export function splitDocs(rows: PropertyDoc[]): { active: PropertyDoc[]; archived: PropertyDoc[] } {
  const order = (k: string) => { const i = DOC_TYPES.findIndex((t) => t.key === k); return i < 0 ? DOC_TYPES.length : i; };
  const active = rows.filter((r) => !r.archived_at)
    .sort((a, b) => order(a.doc_type) - order(b.doc_type) || String(b.created_at).localeCompare(String(a.created_at)));
  const archived = rows.filter((r) => !!r.archived_at).sort((a, b) => String(b.archived_at).localeCompare(String(a.archived_at)));
  return { active, archived };
}
