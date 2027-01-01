// «انتهى العقد، وش صار؟» — متى نسأل، وما ينتج عن «تجدّد بنفس الإيجار» (26 ديسمبر 2026)
/* (1 يناير 2027) التاريخ مثبَّت على منتصف الشهر: دفعة اليوم «تستحق اليوم» لا متأخرة، فكان الاختبار يفشل أول كل شهر */
{ const R = Date, T = R.parse("2026-12-15T12:00:00+03:00") - R.now(); global.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + T); } static now() { return R.now() + T; } }; }
const { execSync } = require("child_process"); const path = require("path"); const root = path.join(__dirname, "..");
execSync("npx --yes esbuild@0.23.1 lib/contract-ended.ts lib/contracts.ts --bundle --format=cjs --platform=node --alias:@=. --outdir=/tmp/b/ended --log-level=error", { cwd: root });
const E = require("/tmp/b/ended/contract-ended.js"), C = require("/tmp/b/ended/contracts.js");
let bad = 0; const ok = (n, c, x = "") => { if (!c) { bad++; console.log("✗", n, x); } };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const now = new Date(), TODAY = iso(now);
const back = (m, day = 1) => iso(new Date(now.getFullYear(), now.getMonth() - m, day));
const no = { enabled: false, rate: 15, inclusive: true };
const base = (o) => ({ id: "t", name: "أ", status: "active", rent_amount: 2000, payment_frequency: "monthly", contract_periods: 12, paid_periods: 12, partial_amount: 0, carried_debt: 0, calendar: "gregorian", ...o });
const mk = (o) => { const t = base(o); return { ...t, contract_end: C.derivedEndDate(t.contract_start, t.payment_frequency, t.contract_periods, null, t.calendar) }; };
const ended = (t) => E.contractEnded(t, C.contractState(t, {}));

/* انتهى أول هذا الشهر −2: حلّت ثلاث دفعات (−2، −1، الشهر الحالي) */
const a = mk({ contract_start: back(14) });
ok("المنتهي يُسأل عنه", ended(a)); ok("قبل الجواب المتأخر صفر", C.contractState(a, {}).amountDue === 0);
let r = E.sameRenewal(a, no, TODAY);
ok("3 دفعات بعد التجديد", r.st.unpaid === 3 && r.st.amountDue === 6000, `${r.st.unpaid} ${r.st.amountDue}`);
ok("المدة تبدأ من نهاية السابقة", r.fields.contract_start === C.contractState(a).endDate); ok("بلا نموذج", !r.needsForm); ok("لا دين مرحَّل", !r.fields.carried_debt);
/* دفع بعد النهاية دفعتين سُجّلتا على العقد القديم: تُحتسبان من الجديد */
r = E.sameRenewal({ ...a, paid_periods: 14 }, no, TODAY); ok("الدفع بعد النهاية يُحتسب", r.st.amountDue === 2000, r.st.amountDue);
/* عليه دفعة من السابق: تُرحَّل ولا تضيع */
r = E.sameRenewal({ ...a, paid_periods: 11 }, no, TODAY); ok("متأخر السابق مرحَّل", r.fields.carried_debt === 2000 && r.st.amountDue === 6000);
/* عقد سنوي انتهى قبل 14 شهرًا: المدة المجددة نفسها مضت */
const y = mk({ contract_start: back(26), payment_frequency: "annual", contract_periods: 1, paid_periods: 1, rent_amount: 20000 });
ok("منتهٍ من زمن يحتاج مدة", E.sameRenewal(y, no, TODAY).needsForm);
/* هجري */
const h = mk({ contract_start: back(13), calendar: "hijri" }); if (ended(h)) { const x = E.sameRenewal(h, no, TODAY); ok("هجري", x.st.unpaid >= 1 && x.fields.rent_amount === 2000); }
/* من لا يُسأل عنه */
ok("الساري", !ended(mk({ contract_start: back(6) }))); ok("الشاغر", !ended({ ...a, status: "vacated", move_out_date: back(1) }));
ok("ضمن عقد", !ended({ ...a, covered_by: "x" })); ok("التنفيذ", !ended({ ...a, litigation: true }));
console.log(bad ? `✗ ${bad}` : "✓ سؤال نهاية العقد"); process.exit(bad ? 1 : 0);
