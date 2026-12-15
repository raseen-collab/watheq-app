/* البنود 1 و2 و4 من مخطط وثيق (14 ديسمبر 2026): صحة التسجيل، «نرفع بياناتك عنك»، رقم عقد إيجار.
   يُبنى عبر scripts/test-all.sh (funnel · setupRequest · ejar · firstSteps · importParse) */
const F = require("/tmp/b/funnel.js");
const S = require("/tmp/b/setupRequest.js");
const E = require("/tmp/b/ejar.js");
const FS = require("/tmp/b/firstSteps.js");
const I = require("/tmp/b/importParse.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const SID = (i) => `Sess${String(i).padStart(8, "0")}xx`;

/* ── المحطات الجديدة تُقبل، والقمع القديم لا يعدّها ── */
for (const e of ["signup_google", "signup_error", "onboard_view", "onboard_done"]) {
  t(`يقبل ${e}`, F.parseFunnelBody(JSON.stringify({ e, v: SID(1) }))?.event === e);
}
t("حدث مجهول مرفوض", F.parseFunnelBody(JSON.stringify({ e: "signup_hack", v: SID(1) })) === null);
const sum = F.summarizeFunnel([{ event: "signup_google", src: null, at: "2026-12-14T00:00:00Z" }, { event: "visit", src: null, at: "2026-12-14T00:00:00Z" }], 0);
t("القمع يتجاهل محطات التشخيص", sum.total.visit === 1 && !("signup_google" in sum.total));
t("أعمدة الإعلانات أربعة كما هي", F.FUNNEL_EVENTS.length === 4);

/* ── سطور النبض ── */
const ev = (e, i) => ({ event: e, sid: SID(i) });
let L = F.signupHealthLines([ev("signup_view", 1), ev("signup_submit", 1), ev("signup_view", 2), ev("signup_submit", 2), ev("signup_google", 2)], 0, [], 7);
t("بريد 1 وقوقل 1", /أنشأ بالبريد 1 · بقوقل 1/.test(L[0]));
t("محاولتان بلا حساب = إنذار", L.some((x) => /2 محاولات إنشاء حساب بلا أي حساب جديد/.test(x)));
L = F.signupHealthLines([ev("signup_submit", 1), ev("signup_submit", 2)], 1, [], 7);
t("حساب أُنشئ = لا إنذار", !L.some((x) => /⚠️/.test(x)));
L = F.signupHealthLines([ev("signup_submit", 1)], 0, [], 7);
t("محاولة واحدة لا تكفي للإنذار", !L.some((x) => /⚠️/.test(x)));
L = F.signupHealthLines([ev("signup_error", 1), ev("signup_error", 2)], 3, [], 7);
t("رفضان = تنبيه أخطاء", L.some((x) => /رُفض إنشاء الحساب 2/.test(x)));
L = F.signupHealthLines([ev("signup_submit", 1), ev("signup_submit", 1)], 0, [], 7);
t("الجلسة تُعدّ مرة", /أنشأ بالبريد 1/.test(L[0]));
L = F.signupHealthLines([], 0, [{ name: "مكتب <b>" }, { name: null }], 7);
t("العالقون بالعدد والاسم مهرَّبًا", L.some((x) => /<b>2<\/b> \(مكتب b، بلا اسم\)/.test(x)));
L = F.signupHealthLines([ev("onboard_view", 1), ev("onboard_view", 2), ev("onboard_done", 1)], 1, [], 7);
t("شاشة نوع الحساب 2 وأكملها 1", /وصل شاشة نوع الحساب 2 وأكملها 1/.test(L[0]));

/* ── «نرفع بياناتك عنك» ── */
t("المدة 24 ساعة (وعد للعميل)", S.SETUP_HOURS === 24);
t("نوع من الامتداد حين يكون فارغًا", S.setupMime("بيانات.xlsx", "") === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
t("jpeg", S.setupMime("a.JPEG", "") === "image/jpeg");
t("exe مرفوض", S.setupMime("x.exe", "application/x-msdownload") === null);
let r = S.pickSetupFiles([{ name: "a.xlsx", size: 1000, type: "" }, { name: "b.exe", size: 10, type: "" }, { name: "c.pdf", size: 16 * 1048576, type: "application/pdf" }, { name: "d.png", size: 0, type: "image/png" }]);
t("يقبل الإكسل فقط من الأربعة", r.ok.length === 1 && r.skipped.length === 3);
r = S.pickSetupFiles(Array.from({ length: 4 }, (_, i) => ({ name: `${i}.pdf`, size: 10, type: "application/pdf" })), 8);
t("الحد 10 ملفات مع الموجود", r.ok.length === 2 && /الحد 10/.test(r.skipped[0]));
t("مسار لاتيني بالامتداد من النوع", S.setupPath("o1", "r1", 0, "application/pdf") === "o1/r1/01.pdf");
t("جوال بأرقام عربية", S.normSaPhone("٠٥٥ ١٢٣ ٤٥٦٧") === "0551234567");
t("+966", S.normSaPhone("+966 55 123 4567") === "0551234567");
t("جوال ناقص", S.normSaPhone("05512") === null);
const now = Date.parse("2026-12-14T12:00:00Z");
t("خلال 9 ساعات", S.setupDueText("2026-12-14T21:00:00Z", "new", now) === "الموعد: خلال 9 ساعات");
t("خلال ساعتين", S.setupDueText("2026-12-14T14:00:00Z", "in_progress", now) === "الموعد: خلال ساعتين");
t("متأخر 3 ساعات = اعتذار", /تأخّرنا 3 ساعات/.test(S.setupDueText("2026-12-14T09:00:00Z", "new", now)));
t("المنجز بلا موعد", S.setupDueText("2026-12-14T09:00:00Z", "done", now) === "");

/* ── رقم عقد إيجار ── */
t("أرقام عربية ← لاتينية", E.normContractNo(" ٢٠٤٥٦٧٨٩٠١٢ ") === "20456789012");
t("فارغ ← null", E.normContractNo("   ") === null);
const ts = [
  { id: "1", name: "أحمد", contract_no: null },
  { id: "2", name: "سعد", contract_no: "  " },
  { id: "3", name: "خالد", contract_no: "123" },
  { id: "4", name: "", contract_no: null },                        // شاغرة بلا اسم
  { id: "5", name: "ماجد", status: "vacated", contract_no: null }, // مُخلاة
  { id: "6", name: "شركة", covered_by: "1", contract_no: null },   // مغطاة بعقد الوحدة 1
];
t("الناقص: 1 و2 فقط", E.missingContractNos(ts).map((x) => x.id).join() === "1,2");
t("تكرار الرقم يُكتشف", E.sameContractNo(ts, "١٢٣", "9").map((x) => x.id).join() === "3");
t("لا تكرار مع نفسه", E.sameContractNo(ts, "123", "3").length === 0);
for (const h of ["رقم عقد إيجار", "رقم عقد ايجار", "Ejar", "رقم العقد"]) {
  t(`عنوان «${h}» ← contract_no`, I.HEADER_LOOKUP[I.headerKey(h)] === "contract_no");
}
/* لا اسم عمود لحقلين */
const seen = {}; let clash = "";
for (const [f, arr] of Object.entries(I.SYNONYMS)) for (const s of arr) { const k = I.headerKey(s); if (seen[k] && seen[k] !== f) clash = `${s}: ${seen[k]}/${f}`; seen[k] = f; }
t(`لا تعارض بين أسماء الأعمدة ${clash}`, !clash);

/* ── خطوات البداية ── */
const P = (tenants, demo = false) => ({ id: Math.random().toString(36), is_demo: demo, tenants });
let st = FS.firstStepsState([P([])], 0);
t("عقار بلا مستأجر: تظهر والخطوة 2 ناقصة", st.show && st.hasProp && !st.hasTenant);
st = FS.firstStepsState([P([{ id: "a", name: "أحمد" }])], 0);
t("مستأجر بلا دفعة: الخطوة 3", st.show && st.hasTenant && !st.hasPayment);
st = FS.firstStepsState([P([{ id: "a", name: "أحمد" }])], 2);
t("بعد أول دفعة تختفي", !st.show);
st = FS.firstStepsState([P([{ id: "a", name: "أحمد" }], true)], 0);
t("التجريبي وحده لا يُظهرها", !st.show);
st = FS.firstStepsState([P([{ id: "a", name: "أحمد" }])], null);
t("تعذّر العدّ = لا تظهر", !st.show);
st = FS.firstStepsState([P([{ id: "a", name: "أحمد", status: "vacated" }])], 0);
t("المُخلى ليس مستأجرًا", !st.hasTenant);

console.log(`${ok} ناجح · ${bad} فاشل`);
process.exit(bad ? 1 : 0);
