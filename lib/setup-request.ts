/**
 * خدمة «نرفع بياناتك عنك خلال 24 ساعة» — المنطق الصافي (14 ديسمبر 2026، موافقة عبيد).
 *
 * المكتب يرسل ملفاته كما هي (إكسل، صور عقود، صورة دفتر، PDF) مع ملاحظة،
 * وفريق وثيق يدخلها في حسابه. المدة 24 ساعة من استلام الطلب — وعد للعميل،
 * فلا تتغيّر هنا دون قرار من عبيد.
 */
export const SETUP_BUCKET = "setup-uploads";
export const SETUP_HOURS = 24;
export const SETUP_MAX_FILES = 10;
export const SETUP_MAX_BYTES = 15 * 1024 * 1024;

/** النوع ← الامتداد المحفوظ. الامتداد يُشتق من النوع لا من اسم الملف */
export const SETUP_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif",
  "application/pdf": "pdf", "text/csv": "csv",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
/** متصفحات الجوال ترسل أحيانًا نوعًا فارغًا — نعرفه من الامتداد */
const EXT_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(SETUP_TYPES).map(([m, e]) => [e, m]).concat([["jpeg", "image/jpeg"]]),
);

export function setupMime(name: string, type: string): string | null {
  if (SETUP_TYPES[type]) return type;
  const ext = (String(name).split(".").pop() || "").toLowerCase();
  return EXT_TYPES[ext] || null;
}

export type SetupFile = { path: string; name: string; size: number; mime: string };
export type PickResult = { ok: { file: File | { name: string; size: number; type: string }; mime: string }[]; skipped: string[] };

/** يفرز الملفات المختارة: المقبول، والمرفوض بسببه — بلا رفع */
export function pickSetupFiles(files: { name: string; size: number; type: string }[], already = 0): PickResult {
  const ok: PickResult["ok"] = []; const skipped: string[] = [];
  for (const f of files) {
    const mime = setupMime(f.name, f.type);
    if (!mime) { skipped.push(`${f.name} (نوع غير مدعوم)`); continue; }
    if (f.size > SETUP_MAX_BYTES) { skipped.push(`${f.name} (أكبر من 15 ميجابايت)`); continue; }
    if (f.size <= 0) { skipped.push(`${f.name} (ملف فارغ)`); continue; }
    if (already + ok.length >= SETUP_MAX_FILES) { skipped.push(`${f.name} (الحد ${SETUP_MAX_FILES} ملفات للطلب)`); continue; }
    ok.push({ file: f as any, mime });
  }
  return { ok, skipped };
}

/** مسار التخزين: {office}/{request}/{رقم}.{امتداد} — مفاتيح التخزين لا تقبل العربية بأمان */
export function setupPath(office: string, requestId: string, i: number, mime: string): string {
  return `${office}/${requestId}/${String(i + 1).padStart(2, "0")}.${SETUP_TYPES[mime] || "bin"}`;
}

/** جوال سعودي بصيغة واحدة 05xxxxxxxx (يقبل الأرقام العربية و+966) — null إن لم يصح */
export function normSaPhone(raw: string | null | undefined): string | null {
  const latin = String(raw || "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  let d = latin.replace(/\D/g, "");
  if (d.startsWith("966")) d = "0" + d.slice(3);
  else if (d.length === 9 && d.startsWith("5")) d = "0" + d;
  return /^05\d{8}$/.test(d) ? d : null;
}

export const SETUP_STATUS: Record<string, string> = {
  new: "استلمنا طلبك", in_progress: "جارٍ إدخال بياناتك", done: "تم — راجع بياناتك", cancelled: "أُلغي",
};

/** نص الموعد للمكتب: «خلال 9 ساعات» أو «تأخّرنا ساعتين — نعتذر» */
export function setupDueText(dueAt: string, status: string, now = Date.now()): string {
  if (status === "done" || status === "cancelled") return "";
  const h = Math.round((Date.parse(dueAt) - now) / 3600000);
  if (h >= 1) return `الموعد: خلال ${h === 1 ? "ساعة" : h === 2 ? "ساعتين" : h <= 10 ? `${h} ساعات` : `${h} ساعة`}`;
  if (h >= 0) return "الموعد: خلال أقل من ساعة";
  const late = -h;
  return `تأخّرنا ${late <= 1 ? "ساعة" : late === 2 ? "ساعتين" : late <= 10 ? `${late} ساعات` : `${late} ساعة`} عن الموعد — نعتذر، نعمل عليه`;
}

export const fileSizeAr = (n: number) =>
  n >= 1048576 ? `${(n / 1048576).toFixed(1)} م.ب` : `${Math.max(1, Math.round(n / 1024))} ك.ب`;
