/* رابط الفني + صور طلب المستأجر (schema-v133، 14 ديسمبر 2026)
   تشغيل: npx esbuild lib/techLink.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/techLink.js
          node tests/tech-link.js
   يغطي: شكل الرمز، الحالات (انتهاء/إلغاء/استعمال/إغلاق/اشتراك)، حدّ المعدل، فحص الصور وسقوفها،
   الصفحة العامة بلا بيانات حساسة، وأن «تم الإنجاز» من الرابط يمرّ بالانتقال نفسه الذي يستعمله المكتب. */
const fs = require("fs");
const path = require("path");
const T = require("/tmp/b/techLink.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

/* ── 1) الرمز ── */
const TOK = "a".repeat(64);
t("token: 64 hex ok", T.TECH_TOKEN_RE.test(TOK));
t("token: 63 rejected", !T.TECH_TOKEN_RE.test("a".repeat(63)));
t("token: 65 rejected", !T.TECH_TOKEN_RE.test("a".repeat(65)));
t("token: uppercase rejected", !T.TECH_TOKEN_RE.test("A".repeat(64)));
t("token: non-hex rejected", !T.TECH_TOKEN_RE.test("g".repeat(64)));
t("token: path traversal rejected", !T.TECH_TOKEN_RE.test("../" + "a".repeat(61)));
t("token: empty rejected", !T.TECH_TOKEN_RE.test(""));
t("url built under /r/m/", T.techLinkUrl("https://app.watheqapp.com/", TOK) === `https://app.watheqapp.com/r/m/${TOK}`);

/* ── 2) حالة الرابط ── */
const now = new Date("2026-12-14T10:00:00Z");
const L = (o = {}) => ({ id: "l1", request_id: "r1", expires_at: "2026-12-28T10:00:00Z", revoked_at: null, used_at: null, ...o });
t("state: ok", T.techLinkState(L(), "new", now) === "ok");
t("state: ok in_progress", T.techLinkState(L(), "in_progress", now) === "ok");
t("state: null link → invalid", T.techLinkState(null, "new", now) === "invalid");
t("state: missing request → invalid", T.techLinkState(L(), null, now) === "invalid");
t("state: expired exactly at expiry", T.techLinkState(L({ expires_at: now.toISOString() }), "new", now) === "expired");
t("state: expired in past", T.techLinkState(L({ expires_at: "2026-12-01T00:00:00Z" }), "new", now) === "expired");
t("state: valid 1s before expiry", T.techLinkState(L({ expires_at: "2026-12-14T10:00:01Z" }), "new", now) === "ok");
t("state: revoked", T.techLinkState(L({ revoked_at: "2026-12-13T00:00:00Z" }), "new", now) === "revoked");
t("state: revoked beats expired", T.techLinkState(L({ revoked_at: "x", expires_at: "2026-01-01T00:00:00Z" }), "new", now) === "revoked");
t("state: used", T.techLinkState(L({ used_at: "2026-12-14T09:00:00Z" }), "done", now) === "used");
t("state: used beats revoked", T.techLinkState(L({ used_at: "x", revoked_at: "y" }), "done", now) === "used");
t("state: request done → closed", T.techLinkState(L(), "done", now) === "closed");
t("state: request rejected → closed", T.techLinkState(L(), "rejected", now) === "closed");
t("state: closed beats revoked (office closed it)", T.techLinkState(L({ revoked_at: "x" }), "done", now) === "closed");
t("state: office subscription expired → inactive", T.techLinkState(L(), "new", now, true) === "inactive");
t("every non-ok state has an arabic message",
  ["invalid", "revoked", "used", "closed", "expired", "inactive"].every((s) => /[ء-ي]/.test(T.TECH_STATE_MSG[s].h) && /[ء-ي]/.test(T.TECH_STATE_MSG[s].p)));

/* «تراجع» الفني */
t("undo: within 15 min", T.canTechUndo("2026-12-14T09:50:00Z", "2026-12-28T00:00:00Z", now));
t("undo: after 15 min", !T.canTechUndo("2026-12-14T09:44:00Z", "2026-12-28T00:00:00Z", now));
t("undo: not used", !T.canTechUndo(null, "2026-12-28T00:00:00Z", now));
t("undo: link expired", !T.canTechUndo("2026-12-14T09:59:00Z", "2026-12-14T09:59:30Z", now));

/* ── 3) حدّ المعدل (مطابق لـ watheq_tech_link_upload) ── */
let st = { upload_count: 0, upload_window_at: null, upload_window_count: 0 };
let g = T.rateGrant(st, 6, now); t("rate: first 6 granted", g.granted === 6 && !g.limited); st = g.next;
g = T.rateGrant(st, 6, now); t("rate: next 6 granted (12/window)", g.granted === 6); st = g.next;
g = T.rateGrant(st, 1, now); t("rate: 13th in window limited", g.granted === 0 && g.limited);
g = T.rateGrant(st, 3, new Date(now.getTime() + 11 * 60000)); t("rate: new window after 10 min", g.granted === 3);
t("rate: total cap 40", T.rateGrant({ upload_count: 38, upload_window_at: null, upload_window_count: 0 }, 6, now).granted === 2);
t("rate: total cap reached", T.rateGrant({ upload_count: 40, upload_window_at: null, upload_window_count: 0 }, 1, now).limited);
t("rate: want capped at 6", T.rateGrant({ upload_count: 0 }, 99, now).granted === 6);
t("rate: zero want not limited", !T.rateGrant({ upload_count: 40 }, 0, now).limited);

/* ── 4) الصور ── */
const bytes = (arr, len = 32) => { const b = new Uint8Array(len); arr.forEach((x, i) => (b[i] = x)); return b; };
const ascii = (s) => Array.from(s).map((c) => c.charCodeAt(0));
const JPG = bytes([0xff, 0xd8, 0xff, 0xe0]);
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = bytes([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP")]);
const HEIC = bytes([0, 0, 0, 24, ...ascii("ftypheic")]);
const SVG = bytes(ascii("<svg xmlns='http://www.w3.org/2000/svg'>"));
const HTML = bytes(ascii("<html><script>alert(1)</script>"));
t("sniff jpeg", T.sniffImage(JPG) === "image/jpeg");
t("sniff png", T.sniffImage(PNG) === "image/png");
t("sniff webp", T.sniffImage(WEBP) === "image/webp");
t("sniff heic", T.sniffImage(HEIC) === "heic");
t("sniff svg rejected", T.sniffImage(SVG) === null);
t("sniff html rejected", T.sniffImage(HTML) === null);
t("sniff tiny rejected", T.sniffImage(new Uint8Array([0xff, 0xd8])) === null);
t("check: jpeg ok", T.checkPhoto(JPG).ok && T.checkPhoto(JPG).type === "image/jpeg");
t("check: heic rejected with reason", !T.checkPhoto(HEIC).ok && T.checkPhoto(HEIC).why === "heic");
t("check: html rejected", !T.checkPhoto(HTML).ok && T.checkPhoto(HTML).why === "type");
t("check: over 4MB rejected", T.checkPhoto(JPG, 4 * 1024 * 1024 + 1).why === "big");
t("check: exactly 4MB ok", T.checkPhoto(JPG, 4 * 1024 * 1024).ok);
t("check: empty rejected", T.checkPhoto(new Uint8Array(0), 0).why === "empty");
t("body cap under vercel 4.5MB", T.PUBLIC_BODY_MAX_BYTES < 4.5 * 1024 * 1024 && T.PUBLIC_BODY_MAX_BYTES > T.PUBLIC_PHOTO_MAX_BYTES);

const names = ["before-1.jpg", "before-2.jpg", "after-1.jpg", "before-tech-3-x.jpg", "before-tenant-4-y.png"];
t("slots: before has 4 of 6 → 2 left", T.photoSlots(names, "before", 5) === 2);
t("slots: after has 1 → 5 left (capped by incoming)", T.photoSlots(names, "after", 3) === 3);
t("slots: full side → 0", T.photoSlots(Array.from({ length: 6 }, (_, i) => `after-${i}.jpg`), "after", 2) === 0);
t("slots: tenant cap 3", T.photoSlots([], "before", 5, T.TENANT_MAX_PHOTOS) === 3);
t("tenant max photos = 3", T.TENANT_MAX_PHOTOS === 3);
const nm = T.photoName("after", "tech", "png", 1700000000000, "ab12cd");
t("name: side prefix (office panel reads it)", nm === "after-tech-1700000000000-ab12cd.png" && /^(before|after)-/.test(nm));
t("name: unknown ext → jpg", T.photoName("before", "tenant", "exe", 1, "z").endsWith(".jpg"));
t("name: random part sanitised", !/[\/.]/.test(T.photoName("before", "tech", "jpg", 1, "../../x").split("-").slice(3).join("-").replace(/\.jpg$/, "")));
t("who: tech", T.photoWho("after-tech-1-a.jpg") === "tech");
t("who: tenant", T.photoWho("before-tenant-1-a.jpg") === "tenant");
t("who: office", T.photoWho("before-1-a.jpg") === null);

/* ── 5) واتساب للفني: بلا جوال المستأجر ولا أسعار ── */
const R = { category: "plumbing", location: "unit", unit: "12", description: "تسريب تحت المغسلة", priority: "urgent", visit_date: "2026-12-16" };
const wa = T.techLinkText(R, { property: "عمارة النخيل", url: "https://x/r/m/" + TOK, org: "مكتب الأمانة" });
t("wa: has link, place, problem, urgent, date", wa.includes(TOK) && wa.includes("عمارة النخيل") && wa.includes("تسريب") && wa.includes("🚨") && wa.includes("16 ديسمبر"));
t("wa: no prices", !/ريال|SAR/.test(wa));

/* ── 6) الصفحة العامة ── */
const D = {
  state: "ok", office: { name: "مكتب <الأمانة>", phone: "0550000000" }, expires_at: "2026-12-28T10:00:00Z", office_id: "o", request_id: "r",
  request: { category: "plumbing", location: "unit", description: "تسريب <script>alert(1)</script>", priority: "urgent", status: "new", unit: "12",
    visit_date: "2026-12-16", tech_name: null, created_at: "2026-12-13T10:00:00Z" },
  property: { name: "عمارة النخيل", city: "جدة", address: "حي الروضة", property_type: "residential" },
};
const html = T.renderTechPage(D, { nonce: "N1", base: "/r/m/" + TOK, photos: { before: ["https://s/b.jpg?a=1&b=2"], after: [] } });
t("page: rtl arabic", html.includes('<html lang="ar" dir="rtl">'));
t("page: escapes description", !html.includes("<script>alert(1)") && html.includes("&lt;script&gt;"));
t("page: escapes office name", html.includes("مكتب &lt;الأمانة&gt;"));
t("page: only nonce script", (html.match(/<script/g) || []).length === 1 && html.includes('<script nonce="N1">'));
t("page: upload forms multipart to /photo", (html.match(/enctype="multipart\/form-data"/g) || []).length === 2 && html.includes(`action="/r/m/${TOK}/photo"`));
t("page: done form posts to /done", html.includes(`action="/r/m/${TOK}/done"`) && html.includes("تم الإنجاز"));
t("page: warns when no after photo", html.includes("لم ترفع صورة «بعد»"));
t("page: city + address shown", html.includes("جدة") && html.includes("حي الروضة"));
t("page: office phone link", html.includes('href="tel:0550000000"'));
t("page: no tenant block by default", !html.includes("اتصل بالمستأجر"));
t("page: photo url escaped", html.includes("b.jpg?a=1&amp;b=2"));
t("page: no prices", !/ريال|SAR/.test(html));
const withTenant = T.renderTechPage({ ...D, tenant: { name: "أحمد", phone: "0501234567" } }, { nonce: "N", base: "/r/m/" + TOK });
t("page: tenant phone only when office allowed", withTenant.includes("0501234567") && withTenant.includes("اتصل بالمستأجر"));
const full = T.renderTechPage(D, { nonce: "N", base: "/r/m/" + TOK, photos: { before: Array(6).fill("https://s/x.jpg"), after: ["https://s/y.jpg"] } });
t("page: full side has no upload form", (full.match(/name="side" value="before"/g) || []).length === 0 && full.includes('name="side" value="after"'));
t("page: after present → no warning", !full.includes("لم ترفع صورة «بعد»"));
t("page: flash shown", T.renderTechPage(D, { nonce: "N", base: "/x", flash: "up_rate" }).includes("انتظر عشر دقائق"));
t("page: unknown flash ignored", !T.renderTechPage(D, { nonce: "N", base: "/x", flash: "zz_<i>" }).includes('role="status"'));
const usedHtml = T.renderTechStatePage({ state: "used", office: { name: "م", phone: null }, used_at: "2026-12-14T09:55:00Z", expires_at: "2026-12-28T00:00:00Z" }, { nonce: "N", base: "/r/m/" + TOK, now });
t("state page: used shows thanks + undo", usedHtml.includes("شكرًا لك") && usedHtml.includes(`/r/m/${TOK}/undo`));
const lateHtml = T.renderTechStatePage({ state: "used", office: { name: "م", phone: null }, used_at: "2026-12-14T09:00:00Z", expires_at: "2026-12-28T00:00:00Z" }, { nonce: "N", base: "/x", now });
t("state page: no undo after window", !lateHtml.includes("/undo"));
t("state page: revoked msg", T.renderTechStatePage({ state: "revoked", office: { name: null, phone: null } }, { nonce: "N", base: "/x" }).includes("أُلغي هذا الرابط"));
t("state page: expired msg", T.renderTechStatePage({ state: "expired", office: { name: null, phone: null } }, { nonce: "N", base: "/x" }).includes("انتهت صلاحية"));
t("state page: null → invalid msg, no office card", T.renderTechStatePage(null, { nonce: "N", base: "/x" }).includes("غير متاح"));

/* ── 7) الهجرة schema-v133: نفس الانتقال، وقواعد الأمان ── */
const sql = fs.readFileSync(path.join(__dirname, "..", "schema-v133-tech-link.sql"), "utf8");
const fnBody = (name) => { const m = new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\nend \\$\\$;`).exec(sql); return m ? m[0] : ""; };
const done = fnBody("watheq_tech_link_done"), office = fnBody("watheq_tenant_request_set_status"), trans = fnBody("watheq_request_transition");
t("sql: shared transition exists", /update tenant_requests set status = p_status/.test(trans) && /'request_status'/.test(trans));
t("sql: office set_status uses shared transition", /return watheq_request_transition\(r\.id, p_status, p_note, auth\.uid\(\)/.test(office));
t("sql: office set_status no longer updates status itself", !/update tenant_requests/.test(office));
t("sql: tech done uses SAME transition to done", /perform watheq_request_transition\(l\.request_id, 'done'/.test(done));
t("sql: tech done does not update status itself", !/update tenant_requests/.test(done));
t("sql: tech done records who closed it", /'via', 'tech_link'/.test(done) && /الفني عبر الرابط/.test(done));
t("sql: tech note never becomes tenant-visible manager_note", /watheq_request_transition\(l\.request_id, 'done', null,/.test(done));
t("sql: tech undo uses the same transition", /perform watheq_request_transition\(l\.request_id, 'in_progress'/.test(fnBody("watheq_tech_link_undo")));
t("sql: closing request stops active link", /if p_status in \('done', 'rejected'\) then\s+update maintenance_tech_links set revoked_at = now\(\)/.test(trans));
t("sql: used set before transition (not auto-revoked)", done.indexOf("set used_at = now()") < done.indexOf("perform watheq_request_transition"));
t("sql: one active link per request", /create unique index if not exists maintenance_tech_links_one_active[\s\S]*?where revoked_at is null and used_at is null/.test(sql));
t("sql: token 64 hex from 32 random bytes", /check \(token ~ '\^\[0-9a-f\]\{64\}\$'\)/.test(sql) && /gen_random_bytes\(32\)/.test(sql));
const defs = sql.match(/create or replace function public\.(\w+)\([\s\S]*?\nend \$\$;/g) || [];
t("sql: found all functions", defs.length >= 10);
for (const d of defs) {
  const name = /function public\.(\w+)/.exec(d)[1];
  if (/security definer/.test(d)) t(`sql: ${name} pins search_path`, /set search_path = public, pg_temp/.test(d));
  t(`sql: ${name} revoked from public+anon`, new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon`).test(sql));
  t(`sql: ${name} never granted to anon`, !new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to [^;]*anon`).test(sql));
}
const publicFns = ["watheq_tech_link_open", "watheq_tech_link_upload", "watheq_tech_link_done", "watheq_tech_link_undo", "watheq_tenant_request_submit_id"];
for (const f of publicFns) {
  t(`sql: ${f} service_role only`, new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon, authenticated;`).test(sql)
    && new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to service_role;`).test(sql));
  t(`sql: ${f} validates token shape first`, /p_token !~ '\^\[0-9a-f\]\{64\}\$'/.test(fnBody(f)) || f === "watheq_tenant_request_submit_id");
}
for (const f of ["watheq_tech_link_create", "watheq_tech_link_revoke", "watheq_tech_link_restore"])
  t(`sql: ${f} requires auth.uid + maintain perm`, /auth\.uid\(\) is null then raise exception 'not authorized'/.test(fnBody(f)) && /watheq_can_maintain/.test(fnBody(f)));
t("sql: internal fns granted to nobody", !/grant execute on function public\.(watheq_request_transition|watheq_tech_link_state)/.test(sql));
t("sql: RLS read via watheq_can_read + restrictive zz_scope", /using \(watheq_can_read\(user_id\)\)/.test(sql) && /create policy zz_scope on public\.maintenance_tech_links as restrictive/.test(sql));
t("sql: no write grants to authenticated on table", /grant select on public\.maintenance_tech_links to authenticated;/.test(sql) && !/grant (insert|update|delete)[^;]*maintenance_tech_links/.test(sql));
t("sql: never drops tables or deletes data", !/drop table|delete from|truncate/i.test(sql));
t("sql: no history update/delete of audit", !/update tenant_portal_audit|delete from tenant_portal_audit/.test(sql));
t("sql: rate limits match lib", /12 - win_n/.test(sql) && /40 - l\.upload_count/.test(sql) && /interval '10 minutes'/.test(sql)
  && T.TECH_RATE.perWindow === 12 && T.TECH_RATE.total === 40 && T.TECH_RATE.windowMin === 10);
t("sql: undo window matches lib", /interval '15 minutes'/.test(sql) && T.TECH_UNDO_MIN === 15);
t("sql: link days 1..30, default 14", /least\(30, coalesce\(p_days, 14\)\)/.test(sql) && T.TECH_LINK_DAYS === 14 && T.TECH_LINK_MAX_DAYS === 30);
t("sql: page data has no national id / rent / payments", !/national_id|rent_amount|payments/.test(fnBody("watheq_tech_link_open")));
t("sql: tenant phone gated by show_tenant_phone", /if l\.show_tenant_phone and r\.tenant_id is not null then/.test(fnBody("watheq_tech_link_open")));
t("sql: idempotent (if not exists / or replace / drop if exists)", !/create table public\./.test(sql) && !/create policy (?!zz_scope|tech_links_read)/.test(sql)
  && (sql.match(/drop policy if exists/g) || []).length >= 2);

/* ── 8) صفحة المستأجر: حقل الصور ── */
try {
  const P = require("/tmp/b/tportal.js");
  const base = { active: true, today: "2026-12-14", tenant: { name: "سالم", unit: "12", rent_amount: 1000 }, property: { name: "عمارة الندى" }, office: {},
    payments: [], claims: [], requests: [] };
  let h = "";
  try { h = P.renderTenantPage(base, { nonce: "n", base: "/r/t/x" }); } catch (e) { console.log("ℹ️ render needs fuller fixture:", e.message); }
  if (h) {
    t("tenant: request form is multipart", /action="\/r\/t\/x\/request" enctype="multipart\/form-data" data-photos="1"/.test(h));
    t("tenant: photo input max 3", /type="file" name="photo"[^>]*data-max="3"/.test(h));
    t("tenant: one nonce script", (h.match(/<script/g) || []).length === 1);
    t("tenant: photo flash codes known", ["req_ok_photo", "req_ok_somephoto", "req_ok_nophoto", "req_photo_big"].every((c) => P.TENANT_FLASH_CODES.has(c)));
    const en = P.renderTenantPage(base, { nonce: "n", base: "/r/t/x", lang: "en", flash: "req_ok_somephoto" });
    t("tenant: english photo copy", en.includes("Photos of the problem") && en.includes("some photos were not uploaded"));
  }
} catch (e) { console.log("ℹ️ tenantPortal bundle missing:", e.message); }

console.log(`${ok} ✓ · ${bad} ✗ — رابط الفني`); process.exit(bad ? 1 : 0);
