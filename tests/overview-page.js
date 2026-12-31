/* نظرة عامة (26 ديسمبر 2026): ما يحتاج إجراءً قبل التفاصيل، وعدّاد كل قسم من نفس قائمته */
const fs = require("fs"), path = require("path");
const s = fs.readFileSync(path.join(__dirname, "../components/PortfolioView.tsx"), "utf8");
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.error("✗ " + m); } else console.log("✓ " + m); };
const at = (x) => s.indexOf(x);
ok(at('aria-label="الخلاصة"') > 0 && at('aria-label="الخلاصة"') < at('id="todo-h"'), "الخلاصة قبل «يحتاج منك»");
ok(at('id="todo-h"') < at('aria-label="ترتيب العقارات"') && at('aria-label="ترتيب العقارات"') < at(">المال بالتفصيل<"), "الإجراء ثم العقارات ثم تفاصيل المال");
for (const k of ["late", "ended", "due", "ending", "vacant"]) ok(new RegExp(`k: "${k}"[^\\n]*n: ${k}\\.length`).test(s) && s.includes(`cut("${k}", ${k})`), `عدّاد «${k}» وصفوفه من نفس القائمة`);
ok(/k: "tasks"[^\n]*n: tasksDue\.length/.test(s) && s.includes('cut("tasks", tasksDue)'), "عدّاد المهام وصفوفها من نفس القائمة");
ok(!s.includes("autoFocus autoComplete"), "البحث لا يفتح لوحة المفاتيح من نفسه على الجوال");
ok(/contractEnded\(t, st\) && !\(snooze/.test(s), "العقد المؤجَّل لا يُعاد طلبه هنا");
ok(s.includes('open="ended" label="جاوب"') && s.includes("&${open}=1"), "«جاوب» يفتح سؤال العقد مباشرة");
/* (31 ديسمبر 2026) بطاقة «اليوم» انتقلت من صفحة العقار: كل بنودها هنا، وروابطها تفتح نافذتها هناك */
const pv = fs.readFileSync(path.join(__dirname, "../components/PropertyView.tsx"), "utf8");
ok(!pv.includes('id="today-h"'), "لا بطاقة «اليوم» في صفحة العقار");
ok(s.includes('cut("stale", stale)') && s.includes('cur === "ejar"'), "متأخر بلا دفعات وأرقام إيجار في «يحتاج منك»");
for (const k of ["ended", "review", "ejar"]) ok(pv.includes(`sp.get("${k}")`) && pv.includes(`o === "${k}"`) && s.includes(`open="${k}"`), `«${k}» يفتح نافذته في العقار`);
ok(s.includes("dueWithVat(st, t, p)") && s.includes("annualRentRoll("), "المبالغ من نفس دوال الحساب المعتمدة");
if (bad) process.exit(1);
