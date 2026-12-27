/* حدود الإدخال: ما تقوله الشاشة يطابق ما ترفضه القاعدة (schema-v150)
   npx esbuild lib/input-limits.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/input-limits.js */
const { expenseInputError: E, tenantInputError: U, phoneHint: P, idHint: I, sameUnitNo: S } = require("/tmp/b/input-limits.js");
const fs = require("fs"), path = require("path");
let fails = 0; const ok = (n, c) => { if (!c) fails++; console.log((c ? "✓ " : "❌ ") + n); };
const IP = require("/tmp/b/input-limits-import.js");
const T = "2026-12-28", x = (o) => E({ amount: 100, spent_on: T, status: "paid", ...o }, T);
ok("مصروف اليوم مقبول", x({}) === null);
ok("غدًا مقبول (فرق التوقيت)", x({ spent_on: "2026-12-29" }) === null);
ok("مدفوع بعد غد مرفوض", !!x({ spent_on: "2026-12-30" }));
ok("مستحق الشهر القادم مقبول", x({ spent_on: "2027-02-01", status: "due" }) === null);
ok("مستحق سنة 2050 مرفوض", !!x({ spent_on: "2050-01-01", status: "due" }));
ok("سنة 0026 مرفوضة", !!x({ spent_on: "0026-12-01" }));
ok("سنة هجرية مرفوضة", !!x({ spent_on: "1448-07-01" }));
ok("مليار مرفوض", !!x({ amount: 1e9 }));
ok("50 مليون مقبول", x({ amount: 50_000_000 }) === null);
ok("تاريخ فارغ لا رسالة (الزر معطّل أصلًا)", x({ spent_on: "" }) === null);
const sql = fs.readFileSync(path.join(__dirname, "../schema-v150-input-guard.sql"), "utf8");
ok("القاعدة بنفس الحدود", /> 50000000/.test(sql) && /d_today \+ 1 /.test(sql) && /d_today \+ 1100/.test(sql) && /2000-01-01/.test(sql));
const t = (o) => U({ name: "أحمد", unit: "5", rent_amount: 3000, contract_start: "2026-12-01", ...o }, T);
ok("وحدة سليمة", t({}) === null);
for (const [n, o] of [["إيجار سالب", { rent_amount: -1 }], ["50 مليون", { rent_amount: 5e7 }], ["1448", { contract_start: "1448-06-01" }], ["0026", { contract_start: "0026-12-01" }], ["3026", { contract_start: "3026-01-01" }], ["اسم 5000", { name: "س".repeat(5000) }], ["وحدة 100", { unit: "9".repeat(100) }]]) ok(`${n} يُمنع`, !!t(o));
ok("عقد يبدأ بعد سنة مقبول", t({ contract_start: "2027-12-01" }) === null);
for (const g of ["", "0551234567", "551234567", "+966551234567", "00966551234567", "٠٥٥١٢٣٤٥٦٧", "055 123 4567", "+201001234567"]) ok(`جوال «${g}» بلا تنبيه`, P(g) === null);
for (const g of ["05512345", "055123456789", "ما عنده", "0112345678"]) ok(`جوال «${g}» ينبّه`, !!P(g));
for (const g of ["", "1012345678", "2412345678", "7012345678", "4030123456", "A1234567"]) ok(`هوية «${g}» بلا تنبيه`, I(g) === null);
for (const g of ["10123", "24123456789"]) ok(`هوية «${g}» تنبّه`, !!I(g));
/* رفع Excel: الصف الخاطئ يُقال عنه، ولا يُقلب السالب موجبًا */
const row = (o) => { const r = { "اسم المستأجر": "أحمد", "رقم الوحدة": "1", "دفعة الإيجار": "3000", "دورة السداد": "شهري", "بداية العقد": "2026-01-01", "عدد الدفعات": "12", ...o };
  return IP.parseGrid([IP.HEADERS, IP.HEADERS.map((h) => r[h] ?? "")], [{ id: "p", name: "ع", property_type: null }], T).rows[0]._error; };
ok("Excel: صف سليم", !row({}));
for (const [n, o] of [["إيجار سالب", { "دفعة الإيجار": "-3000" }], ["إيجار مليار", { "دفعة الإيجار": "1000000000" }], ["دفعات سالبة", { "عدد الدفعات": "-3" }], ["دفعات 9999", { "عدد الدفعات": "9999" }], ["سنة 1980", { "بداية العقد": "1980-01-01" }], ["سنة 2035", { "بداية العقد": "2035-01-01" }], ["اسم 500", { "اسم المستأجر": "س".repeat(500) }]]) ok(`Excel: ${n} يُرفض`, !!row(o));
const R = [{ id: "a", unit: "103" }, { id: "b", unit: "١٠٤" }];
ok("رقم مكرر", S(R, " 103 ").length === 1 && S(R, "104").length === 1 && S(R, "103", "a").length === 0 && S(R, "").length === 0);
if (fails) { console.log(`\n${fails} فشل`); process.exit(1); } console.log("\nكل الفحوص ناجحة");
