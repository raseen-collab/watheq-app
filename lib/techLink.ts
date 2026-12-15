/**
 * وثيق — «رابط الفني» (schema-v133، 14 ديسمبر 2026) وصور طلب المستأجر.
 *
 * رابط عام لطلب صيانة واحد يرسله المكتب للفني: يرى المطلوب والمكان وجوال المكتب،
 * يرفع صور «قبل» و«بعد»، ويضغط «تم الإنجاز». كل كتابة عبر دوال القاعدة بمفتاح الخدمة
 * في app/r/m/[token]/** بعد التحقق من الرمز داخل القاعدة.
 *
 * هنا ما لا يحتاج شبكة: الحدود، حالة الرابط (نسخة طبق الأصل من watheq_tech_link_state)،
 * حدّ المعدل (من watheq_tech_link_upload)، فحص نوع الصورة من بايتاتها، نص واتساب، وعرض HTML.
 * يُختبر في tests/tech-link.js.
 */
import { esc, gDate, riyadhDay, frame, topBar } from "./hoaPortal";
import { requestCatAr, requestLocAr } from "./hoaMoney";
import { MAX_PHOTOS_PER_SIDE, shortDate } from "./maintenance";
import { unitWordFor } from "./domain";
import { waNumber } from "./utils";

// ─── الحدود ──────────────────────────────────────────────────────
export const TECH_LINK_DAYS = 14;
export const TECH_LINK_MAX_DAYS = 30;
/** صور المستأجر مع الطلب */
export const TENANT_MAX_PHOTOS = 3;
/** صورة واحدة بعد الضغط في المتصفح نادرًا تتجاوز 1MB؛ السقف تحت حد الدلو (5MB) */
export const PUBLIC_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
/** جسم الطلب كله — تحت حد Vercel لجسم الدالة (4.5MB) */
export const PUBLIC_BODY_MAX_BYTES = 4_400_000;
/** حدّ المعدل لكل رابط فني (مطابق لـ watheq_tech_link_upload) */
export const TECH_RATE = { windowMin: 10, perWindow: 12, total: 40 } as const;
/** نافذة «تراجع» الفني بعد «تم الإنجاز» (مطابقة لـ watheq_tech_link_undo) */
export const TECH_UNDO_MIN = 15;
export const TECH_NOTE_MAX = 500;

/** نفس شكل رمز روابط المستأجر: 64 خانة hex صغيرة (32 بايت عشوائية) */
export const TECH_TOKEN_RE = /^[0-9a-f]{64}$/;

// ─── حالة الرابط ─────────────────────────────────────────────────
export type TechState = "ok" | "invalid" | "revoked" | "used" | "closed" | "expired" | "inactive";
export type TechLinkRow = {
  id: string; request_id: string; token?: string; expires_at: string; revoked_at: string | null; used_at: string | null;
  show_tenant_phone?: boolean; tech_note?: string | null; views?: number; last_seen_at?: string | null; created_at?: string;
  upload_count?: number; upload_window_at?: string | null; upload_window_count?: number;
};

/** مطابقة لـ watheq_tech_link_state: مستعمل ← طلب مغلق ← ملغى ← منتهٍ ← اشتراك منتهٍ ← صالح */
export function techLinkState(l: TechLinkRow | null | undefined, requestStatus: string | null | undefined,
  now: Date = new Date(), officeExpired = false): TechState {
  if (!l || !l.id) return "invalid";
  if (l.used_at) return "used";
  if (!requestStatus) return "invalid";
  if (requestStatus === "done" || requestStatus === "rejected") return "closed";
  if (l.revoked_at) return "revoked";
  if (Date.parse(l.expires_at) <= now.getTime()) return "expired";
  if (officeExpired) return "inactive";
  return "ok";
}

/** مطابقة لـ watheq_tech_link_upload: كم صورة يُسمح برفعها الآن من أصل want */
export function rateGrant(l: Pick<TechLinkRow, "upload_count" | "upload_window_at" | "upload_window_count">, want: number, now: Date = new Date()):
  { granted: number; limited: boolean; next: { upload_count: number; upload_window_count: number; upload_window_at: string | null } } {
  const w = Math.max(0, Math.min(MAX_PHOTOS_PER_SIDE, Math.floor(Number(want) || 0)));
  const inWin = !!l.upload_window_at && Date.parse(l.upload_window_at) > now.getTime() - TECH_RATE.windowMin * 60_000;
  const winN = inWin ? Number(l.upload_window_count) || 0 : 0;
  const total = Number(l.upload_count) || 0;
  const granted = Math.max(0, Math.min(w, TECH_RATE.perWindow - winN, TECH_RATE.total - total));
  return {
    granted, limited: w > 0 && granted === 0,
    next: granted > 0
      ? { upload_count: total + granted, upload_window_count: winN + granted, upload_window_at: winN === 0 ? now.toISOString() : (l.upload_window_at || null) }
      : { upload_count: total, upload_window_count: Number(l.upload_window_count) || 0, upload_window_at: l.upload_window_at || null },
  };
}

/** هل يظهر زرّ «تراجع» للفني بعد الإنجاز؟ */
export function canTechUndo(usedAt: string | null | undefined, expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!usedAt) return false;
  const u = Date.parse(usedAt);
  if (!isFinite(u) || u < now.getTime() - TECH_UNDO_MIN * 60_000) return false;
  return !expiresAt || Date.parse(expiresAt) > now.getTime();
}

// ─── الصور ──────────────────────────────────────────────────────
export type PhotoKind = "image/jpeg" | "image/png" | "image/webp";
/** نوع الصورة من بايتاتها الأولى — لا نثق بالاسم ولا بنوع المتصفح. HEIC يُرفض (الدلو لا يقبله) */
export function sniffImage(b: Uint8Array): PhotoKind | "heic" | null {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  const s = (i: number, n: number) => String.fromCharCode(...Array.from(b.slice(i, i + n)));
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return "image/webp";
  if (s(4, 4) === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif)$/.test(s(8, 4))) return "heic";
  return null;
}
export const PHOTO_EXT: Record<PhotoKind, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export type PhotoCheck = { ok: true; type: PhotoKind } | { ok: false; why: "type" | "heic" | "big" | "empty" };
export function checkPhoto(bytes: Uint8Array, size = bytes.length): PhotoCheck {
  if (!size) return { ok: false, why: "empty" };
  if (size > PUBLIC_PHOTO_MAX_BYTES) return { ok: false, why: "big" };
  const t = sniffImage(bytes);
  if (t === "heic") return { ok: false, why: "heic" };
  if (!t) return { ok: false, why: "type" };
  return { ok: true, type: t };
}

/** كم صورة تُقبل لجهة ما: سقف الجهة (6، كصور المكتب) ناقص الموجود، وسقف الطلب الواحد */
export function photoSlots(existingNames: string[], side: "before" | "after", incoming: number, cap = MAX_PHOTOS_PER_SIDE): number {
  const have = existingNames.filter((n) => n.startsWith(side + "-")).length;
  return Math.max(0, Math.min(Math.floor(Number(incoming) || 0), cap - have));
}

/** اسم الملف في {office}/{request}/ — يبدأ بالجهة فتقرؤه لوحة المكتب وصفحة المستأجر كما هما */
export function photoName(side: "before" | "after", who: "tech" | "tenant", ext: string, now = Date.now(), rand = Math.random().toString(36).slice(2, 8)): string {
  return `${side}-${who}-${now}-${rand.replace(/[^a-z0-9]/g, "").slice(0, 8) || "x"}.${/^(jpg|png|webp)$/.test(ext) ? ext : "jpg"}`;
}
/** من رفع الصورة (لشارة صغيرة في لوحة المكتب) */
export const photoWho = (name: string): "tech" | "tenant" | null =>
  /^(before|after)-tech-/.test(name) ? "tech" : /^(before|after)-tenant-/.test(name) ? "tenant" : null;

// ─── نص واتساب للفني ────────────────────────────────────────────
export function techLinkText(r: { category: string; location: string; unit?: string | null; description: string; priority?: string | null; visit_date?: string | null },
  o: { property: string; url: string; org?: string | null; unitWord?: string; expires?: string | null }): string {
  const L = [`طلب صيانة${r.priority === "urgent" ? " — 🚨 عاجل" : ""}`, ""];
  L.push(`🔧 النوع: ${requestCatAr(r.category)} · ${requestLocAr(r.location)}`);
  L.push(`🏢 العقار: ${o.property}`);
  if (r.unit) L.push(`🚪 ${o.unitWord || "الوحدة"}: ${r.unit}`);
  const d = String(r.description || "").replace(/\s+/g, " ").trim();
  L.push(`📝 المشكلة: ${d.length > 300 ? d.slice(0, 300) + "…" : d}`);
  if (r.visit_date) L.push(`📅 الموعد: ${shortDate(r.visit_date)}`);
  L.push("", "افتح الرابط لترى التفاصيل وترفع صور قبل وبعد، ثم اضغط «تم الإنجاز»:", o.url);
  if (o.org) L.push("", o.org);
  return L.join("\n");
}
export const techLinkUrl = (origin: string, token: string) => `${String(origin || "").replace(/\/+$/, "")}/r/m/${token}`;

// ─── رسائل الحالة ───────────────────────────────────────────────
export const TECH_STATE_MSG: Record<Exclude<TechState, "ok">, { h: string; p: string }> = {
  invalid: { h: "هذا الرابط غير متاح", p: "قد يكون الرابط ناقصًا أو قديمًا. اطلب من المكتب رابطًا جديدًا." },
  revoked: { h: "أُلغي هذا الرابط من المكتب", p: "تواصل مع المكتب إن كان الطلب ما زال عندك — يرسل لك رابطًا جديدًا." },
  used: { h: "سُجّل الإنجاز ✓ — شكرًا لك", p: "وصل المكتب إشعار بإنجاز الطلب. لم يعد الرابط يقبل صورًا." },
  closed: { h: "هذا الطلب مُغلق لدى المكتب", p: "أغلق المكتب الطلب، فلم يعد الرابط يعمل. تواصل معه إن احتجت شيئًا." },
  expired: { h: "انتهت صلاحية هذا الرابط", p: "مدة الرابط انتهت. اطلب من المكتب رابطًا جديدًا إن كان العمل لم ينتهِ." },
  inactive: { h: "الرابط متوقف مؤقتًا", p: "تواصل مع المكتب مباشرة لإكمال الطلب." },
};

export const TECH_FLASH: Record<string, { t: string; tone: "f-ok" | "f-warn" | "f-err" }> = {
  up_ok: { t: "رُفعت الصور ✓ — يراها المكتب الآن.", tone: "f-ok" },
  up_some: { t: "رُفع بعض الصور. الباقي تجاوز الحد أو صيغته غير مقبولة (JPG أو PNG أو WEBP حتى 4MB).", tone: "f-warn" },
  up_full: { t: `وصلت هذه الجهة إلى ${MAX_PHOTOS_PER_SIDE} صور — احذف من المكتب أو أرسل الباقي واتساب.`, tone: "f-warn" },
  up_type: { t: "الصورة بصيغة غير مقبولة. اختر JPG أو PNG أو WEBP (في الآيفون: الإعدادات ← الكاميرا ← الصيغ ← «الأكثر توافقًا»).", tone: "f-err" },
  up_big: { t: "الصورة أكبر من 4MB — صوّرها من جديد أو أرسلها واتساب.", tone: "f-err" },
  up_none: { t: "اختر صورة أولًا.", tone: "f-err" },
  up_rate: { t: "رفعت صورًا كثيرة في وقت قصير — انتظر عشر دقائق ثم أكمل.", tone: "f-warn" },
  up_err: { t: "تعذّر رفع الصور الآن — أعد المحاولة بعد قليل.", tone: "f-err" },
  note_long: { t: `الملاحظة أطول من ${TECH_NOTE_MAX} حرف — اختصرها ثم اضغط «تم الإنجاز».`, tone: "f-err" },
  done_err: { t: "تعذّر تسجيل الإنجاز الآن — أعد المحاولة بعد قليل.", tone: "f-err" },
  undo_ok: { t: "تراجعت عن الإنجاز — الطلب عاد «قيد التنفيذ» والرابط يعمل.", tone: "f-ok" },
  undo_late: { t: "انتهت مدة التراجع أو غيّر المكتب حالة الطلب — تواصل مع المكتب.", tone: "f-warn" },
};

// ─── سكربت ضغط الصور قبل الإرسال (يُستعمل في صفحة الفني وصفحة المستأجر) ─────
/**
 * يضغط الصور في المتصفح (أطول ضلع 1600، JPEG 0.8 — كصور المكتب) ثم يرسل النموذج نفسه.
 * بلا fetch (سياسة CSP تمنع الاتصال): الملفات المضغوطة تعود لحقل الملف عبر DataTransfer.
 * أي فشل = إرسال الأصل كما هو، والخادم يفحص النوع والحجم على كل حال. يمنع الإرسال المزدوج.
 */
export const PHOTO_FORM_SCRIPT = `(function(){var MAX=1600,Q=0.8;
function shrink(f){return new Promise(function(res){if(!f||!/^image\\//.test(f.type||'image/')||!window.createImageBitmap){res(f);return;}
createImageBitmap(f).then(function(b){var s=Math.min(1,MAX/Math.max(b.width,b.height));var c=document.createElement('canvas');c.width=Math.max(1,Math.round(b.width*s));c.height=Math.max(1,Math.round(b.height*s));var x=c.getContext('2d');if(!x){res(f);return;}x.drawImage(b,0,0,c.width,c.height);if(b.close)b.close();
c.toBlob(function(bl){if(!bl||(bl.size>=f.size&&/^image\\/(jpeg|png|webp)$/.test(f.type))){res(f);return;}res(new File([bl],String(f.name||'photo').replace(/\\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'}));},'image/jpeg',Q);}).catch(function(){res(f);});});}
document.querySelectorAll('form[data-photos]').forEach(function(form){form.addEventListener('submit',function(e){
if(form.dataset.s){e.preventDefault();return;}form.dataset.s='1';
var btn=form.querySelector('button[type=submit]');if(btn){btn.disabled=true;if(btn.dataset.busy)btn.textContent=btn.dataset.busy;}
var inp=form.querySelector('input[type=file]');if(!inp||!inp.files||!inp.files.length||!window.DataTransfer)return;
e.preventDefault();var max=+(inp.getAttribute('data-max')||6);var files=Array.prototype.slice.call(inp.files,0,max);
Promise.all(files.map(shrink)).then(function(out){try{var dt=new DataTransfer();out.forEach(function(f){dt.items.add(f);});inp.files=dt.files;}catch(_){}HTMLFormElement.prototype.submit.call(form);});
});});
document.querySelectorAll('form[data-once]').forEach(function(f){f.addEventListener('submit',function(e){if(f.dataset.s){e.preventDefault();return;}f.dataset.s='1';setTimeout(function(){f.querySelectorAll('button').forEach(function(x){x.disabled=true;});},0);});});
document.querySelectorAll('input[type=file][data-max]').forEach(function(inp){inp.addEventListener('change',function(){var n=inp.files?inp.files.length:0,m=+inp.getAttribute('data-max');var o=document.getElementById(inp.getAttribute('data-out')||'');var en=document.documentElement.lang==='en';if(o)o.textContent=n?(n>m?(en?(n+' selected — the first '+m+' will be sent'):('اخترت '+n+' — يُرفع أول '+m)):(en?(n+' selected'):('اخترت '+n+(n===1?' صورة':' صور')))):'';});});
})();`;

// ─── صفحة الفني ─────────────────────────────────────────────────
export type TechPageData = {
  state: TechState;
  office: { name: string | null; phone: string | null };
  used_at?: string | null; expires_at?: string | null;
  office_id?: string; request_id?: string;
  request?: { category: string; location: string; description: string; priority: string | null; status: string; unit: string | null;
    visit_date: string | null; tech_name: string | null; created_at: string };
  property?: { name: string; city: string | null; address: string | null; property_type: string | null };
  tenant?: { name: string | null; phone: string };
};
export type TechPhotos = { before: string[]; after: string[] };

const telHref = (p: string) => `tel:${esc(String(p).replace(/[^\d+]/g, ""))}`;
/** زرّ اختيار الصور — مشترك مع صفحة المستأجر */
export const PICK_CSS = `<style>.pick{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border:1.5px dashed #C9BFA6;border-radius:12px;background:#FBF8F1;font-weight:700;font-size:14.5px;color:#0E3A37;cursor:pointer;margin-top:10px;text-align:center;padding:8px}
.pick input{position:absolute;width:1px;height:1px;opacity:0}</style>`;
const CSS_EXTRA = PICK_CSS + `<style>
.thumbs{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.thumbs img{width:76px;height:76px;object-fit:cover;border-radius:10px;border:1px solid #E4DDCD;display:block}
.urgent{display:inline-block;font-size:12px;font-weight:700;color:#A5322C;background:#FBE9E7;border-radius:99px;padding:2px 10px}
.acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:10px}
.w100{width:100%}
textarea.fld{min-height:84px}
</style>`;

function officeCard(o: TechPageData["office"]): string {
  const name = o.name ? esc(o.name) : "المكتب";
  const wa = o.phone ? waNumber(o.phone) : "";
  return `<section class="card"><h2>للتواصل مع المكتب</h2>
  <div class="row"><span>${name}</span>${o.phone ? `<b dir="ltr">${esc(o.phone)}</b>` : `<span class="muted">لا رقم مسجّل</span>`}</div>
  ${o.phone ? `<div class="acts"><a class="btn b-ghost" href="${telHref(o.phone)}">📞 اتصال</a>${/^9665\d{8}$/.test(wa) ? `<a class="btn b-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener noreferrer">💬 واتساب</a>` : ""}</div>` : ""}
</section>`;
}

function photoCard(side: "before" | "after", urls: string[], base: string): string {
  const label = side === "before" ? "صور قبل الإصلاح" : "صور بعد الإصلاح";
  const full = urls.length >= MAX_PHOTOS_PER_SIDE;
  const left = Math.max(0, MAX_PHOTOS_PER_SIDE - urls.length);
  return `<section class="card" id="${side}"><h2>${label} <span class="muted">(${urls.length} من ${MAX_PHOTOS_PER_SIDE})</span></h2>
  ${urls.length ? `<div class="thumbs">${urls.map((u) => `<a href="${esc(u)}" target="_blank" rel="noreferrer"><img src="${esc(u)}" alt="${label}" loading="lazy"></a>`).join("")}</div>`
    : `<div class="muted">${side === "before" ? "صوّر المشكلة قبل أن تبدأ." : "صوّر العمل بعد الانتهاء — يراها المكتب والمستأجر."}</div>`}
  ${full ? `<div class="muted" style="margin-top:8px">اكتمل العدد لهذه الجهة.</div>` : `
  <form method="post" action="${base}/photo" enctype="multipart/form-data" data-photos="1">
    <input type="hidden" name="side" value="${side}">
    <label class="pick" style="position:relative">📷 اختر أو صوّر (حتى ${left})
      <input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/*" multiple required data-max="${left}" data-out="o-${side}"></label>
    <div class="muted" id="o-${side}" aria-live="polite" style="min-height:1.2em"></div>
    <button class="btn b-deep w100" type="submit" data-busy="جارٍ الرفع…">ارفع ${side === "before" ? "صور «قبل»" : "صور «بعد»"}</button>
  </form>`}
</section>`;
}

export function renderTechPage(d: TechPageData, opts: { nonce: string; base: string; flash?: string | null; photos?: TechPhotos }): string {
  const r = d.request!, p = d.property!;
  const ul = unitWordFor(null, p.property_type);
  const photos = opts.photos || { before: [], after: [] };
  const f = opts.flash && TECH_FLASH[opts.flash] ? `<div class="flash ${TECH_FLASH[opts.flash].tone}" role="status">${esc(TECH_FLASH[opts.flash].t)}</div>` : "";
  const where = [p.city, p.address].map((x) => String(x || "").trim()).filter(Boolean).join(" · ");
  const head = topBar(d.office.name, p.name, `${esc(requestCatAr(r.category))}${r.unit ? ` · ${esc(ul)} ${esc(r.unit)}` : ""}`, "رابط الفني");
  const job = `<section class="card"><h2>المطلوب</h2>
  ${r.priority === "urgent" ? `<div style="margin-bottom:6px"><span class="urgent">🚨 عاجل</span></div>` : ""}
  <div><b>${esc(requestCatAr(r.category))}</b> <span class="muted">· ${esc(r.location === "unit" ? `داخل ${ul}` : requestLocAr(r.location))}</span></div>
  <div style="overflow-wrap:anywhere;margin-top:6px;white-space:pre-line">${esc(r.description)}</div>
  ${r.visit_date ? `<div class="row"><span>موعد الزيارة</span><b>${gDate(r.visit_date)}</b></div>` : ""}
</section>
<section class="card"><h2>المكان</h2>
  <div class="row"><span>العقار</span><b style="text-align:end">${esc(p.name)}</b></div>
  ${r.unit ? `<div class="row"><span>${esc(ul)}</span><b>${esc(r.unit)}</b></div>` : ""}
  ${where ? `<div class="row"><span>العنوان</span><b style="text-align:end;overflow-wrap:anywhere">${esc(where)}</b></div>` : ""}
  ${d.tenant ? `<div class="row"><span>المستأجر</span><b style="text-align:end">${esc(d.tenant.name || "—")}<br><span dir="ltr">${esc(d.tenant.phone)}</span></b></div>
  <a class="btn b-ghost w100" style="margin-top:8px" href="${telHref(d.tenant.phone)}">📞 اتصل بالمستأجر</a>` : ""}
</section>`;
  const noAfter = !photos.after.length;
  const done = `<section class="card" id="done"><h2>تأكيد الإنجاز</h2>
  ${noAfter ? `<div class="flash f-warn" style="margin-top:0">لم ترفع صورة «بعد» — أضفها من الأعلى إن أمكن، أو أكمل بدونها.</div>` : ""}
  <form method="post" action="${opts.base}/done" data-once="1">
    <label class="f" for="tn">ملاحظة للمكتب <span class="muted">(اختياري)</span></label>
    <textarea class="fld" id="tn" name="note" maxlength="${TECH_NOTE_MAX}" rows="3" placeholder="مثال: تم تغيير الخلاط وتنظيف التصريف"></textarea>
    <button class="btn b-ok w100" type="submit" style="margin-top:12px">تم الإنجاز ✓</button>
  </form>
  <div class="muted" style="margin-top:8px">يُغلق الطلب ويصل المكتب إشعار. ضغطت بالخطأ؟ تستطيع التراجع خلال ${TECH_UNDO_MIN} دقيقة.</div>
</section>`;
  const foot = `<div class="foot">هذا الرابط لهذا الطلب وحده — لا تشاركه.${d.expires_at ? `<br>صالح حتى ${gDate(riyadhDay(d.expires_at))}.` : ""}<br>عبر منصة وثيق</div>`;
  return frame(`${p.name} — طلب صيانة`, CSS_EXTRA + head,
    f + job + photoCard("before", photos.before, opts.base) + photoCard("after", photos.after, opts.base) + done + officeCard(d.office) + foot,
    opts.nonce, PHOTO_FORM_SCRIPT);
}

/** صفحة الحالات الأخرى (ملغى، منتهٍ، مُنجز…) — رسالة عربية واضحة وجوال المكتب إن عُرف الرابط */
export function renderTechStatePage(d: Pick<TechPageData, "state" | "office" | "used_at" | "expires_at"> | null,
  opts: { nonce: string; base: string; flash?: string | null; now?: Date }): string {
  const st = (d?.state && d.state !== "ok" ? d.state : "invalid") as Exclude<TechState, "ok">;
  const m = TECH_STATE_MSG[st];
  const f = opts.flash && TECH_FLASH[opts.flash] ? `<div class="flash ${TECH_FLASH[opts.flash].tone}" role="status">${esc(TECH_FLASH[opts.flash].t)}</div>` : "";
  const undo = st === "used" && d && canTechUndo(d.used_at, d.expires_at, opts.now) ? `
  <form method="post" action="${opts.base}/undo" data-once="1" style="margin-top:12px">
    <button class="btn b-no w100" type="submit">ضغطت بالخطأ؟ تراجع عن الإنجاز</button>
  </form>` : "";
  const body = `${f}<section class="card" style="text-align:center"><div style="font-size:2rem">${st === "used" ? "✅" : "🔒"}</div>
  <h2 style="font-size:17px">${esc(m.h)}</h2><div class="muted">${esc(m.p)}</div>${undo}</section>
  ${d?.office && (d.office.name || d.office.phone) ? officeCard(d.office) : ""}<div class="foot">عبر منصة وثيق</div>`;
  return frame("وثيق — رابط الفني", topBar(d?.office?.name || null, "طلب صيانة", "", "رابط الفني"), body, opts.nonce, PHOTO_FORM_SCRIPT);
}
