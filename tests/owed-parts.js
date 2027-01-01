/* المتأخر مفصَّلًا + الجزئي يتبع «مسدَّد حتى» (27 ديسمبر 2026 — التميز، الملحم 6) */
/* (1 يناير 2027) التاريخ مثبَّت على منتصف الشهر: دفعة اليوم «تستحق اليوم» لا متأخرة، فكان الاختبار يفشل أول كل شهر */
{ const R = Date, T = R.parse("2026-12-15T12:00:00+03:00") - R.now(); global.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + T); } static now() { return R.now() + T; } }; }
const { execFileSync } = require("child_process"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
for (const f of ["owed-parts", "contracts"]) execFileSync("npx", ["esbuild", `lib/${f}.ts`, "--bundle", "--format=cjs", "--platform=node", "--alias:@=.", `--outfile=/tmp/b/${f}.js`], { cwd: root, stdio: "ignore" });
const O = require("/tmp/b/owed-parts.js"), C = require("/tmp/b/contracts.js");
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? "✓ " : "✗ ") + m); };
const now = new Date(), y = now.getFullYear(), m = now.getMonth();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/* بداية قبل 5 أشهر في اليوم 1 ← حلّت 6 دفعات دائمًا */
const base = { name: "س", status: "active", rent_amount: 900, payment_frequency: "monthly", contract_start: iso(new Date(y, m - 5, 1)), billing_anchor_day: 1, calendar: "gregorian", partial_amount: 898 };
const st = (p, x = {}) => { const t = { ...base, ...x, paid_periods: p }; return [t, C.contractState(t)]; };
const line = (p, x) => { const [t, s] = st(p, x); return O.owedLine(t, s, (d) => d); };
const d = (k) => iso(new Date(y, m - 5 + k, 1));
ok(st(4)[1].amountDue === 902 && line(4) === `2 باقي دفعة ${d(4)} + 900 دفعة ${d(5)}`, "أربع مسدَّدة + 898: عليه 902 مفصَّلة على شهرين");
ok(st(5)[1].amountDue === 2 && line(5) === `2 باقي دفعة ${d(5)}`, "خمس مسدَّدة + 898: الباقي 2 من الدفعة الأخيرة");
ok(line(3) === `2 باقي دفعة ${d(3)} + 1,800 (دفعتان بعدها)`, "أكثر من دفعتين: الباقي مجموعًا");
ok(line(6) === null && line(4, { partial_amount: 0 }) === null, "لا سطر بلا متأخر أو بلا جزئي");
ok(O.partialLandsOn(st(4)[0], 4) === d(4) && O.partialLandsOn(st(5)[0], 5) === d(5), "الجزئي يقع على أول دفعة بعد المسدَّد");
let same = true;
for (const f of ["monthly", "quarterly", "semiannual", "yearly"]) for (const cal of ["gregorian", "hijri"]) for (let p = 0; p < 5; p++) for (const part of [0, 1, 450.5, 899]) {
  const t = { ...base, payment_frequency: f, calendar: cal, contract_start: "2023-03-09", billing_anchor_day: 9, contract_periods: 12, last_installment: 850, paid_periods: p, partial_amount: part };
  const s = C.contractState(t), o = O.owedParts(t, s);
  if (s.amountDue > 0 && !s.vacant && (!o || Math.abs(o.reduce((a, x) => a + x.left, 0) - s.amountDue) > 0.01)) { same = false; console.log(f, cal, p, part, s.amountDue, s.unpaid, o); }
}
ok(same, "مجموع الأجزاء = المتأخر المعتمد في كل الدورات والتقاويم");
const v = fs.readFileSync(path.join(root, "components/PropertyView.tsx"), "utf8");
ok(v.includes('partQ && !isAnswered("part", partSig)'), "تغيير «مسدَّد حتى» مع سداد جزئي لا يُحفظ بلا جواب");
ok(/partChanged\) guard\("partial_amount", init\.partial_amount\)/.test(v), "الجزئي لا يُكتب فوق دفعة سجّلها زميل");
/* الأجوبة الثلاثة لحالة الملحم 6: كان 3 مسدَّدة + 898، واختار الخامسة */
ok(st(4)[1].amountDue === 902 && st(5, { partial_amount: 0 })[1].amountDue === 900 && st(5)[1].amountDue === 2, "ناقصة 902 · كاملة 900 · للشهر التالي 2");
if (bad) process.exit(1);
