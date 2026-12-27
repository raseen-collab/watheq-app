/* حدود الإدخال: ما تقوله الشاشة يطابق ما ترفضه القاعدة (schema-v150)
   npx esbuild lib/input-limits.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/input-limits.js */
const { expenseInputError: E } = require("/tmp/b/input-limits.js");
const fs = require("fs"), path = require("path");
let fails = 0; const ok = (n, c) => { if (!c) fails++; console.log((c ? "✓ " : "❌ ") + n); };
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
if (fails) { console.log(`\n${fails} فشل`); process.exit(1); } console.log("\nكل الفحوص ناجحة");
