// بحث المستأجرين والوحدات كما يكتبه المكتب فعلًا (26 ديسمبر 2026) — أسماء وأرقام مختلقة
const { execSync } = require("child_process"); const path = require("path"); const fs = require("fs");
const root = path.join(__dirname, "..");
execSync("npx --yes esbuild@0.23.1 lib/tenant-search.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/tenantSearch.js --log-level=error", { cwd: root });
const { searchTenants, textHas } = require("/tmp/b/tenantSearch.js");
const L = [
  ["محمد سعد الدوسرى", "5", "0501234567", "EJ-2241", "عمارة النعيمي ( 2 )"],
  ["عبدالرحمن بن علي", "شقة 15", "0555678901", "10587766", "عمارة النعيمي ( 2 )"],
  ["فاطمة أحمد", "50", "551112233", "", "عمارة الملهم"],
  ["محمد الحربي", "A-5", "+966 53 987 6543", "", "عمارة الملهم"],
  ["", "7", "", "", "عمارة الملهم"],
  ["شركة النور", "محل 3", "0540000000", "", "عمارة الملهم"],
].map(([name, unit, phone, contract, prop], id) => ({ id, name, unit, phone, contract, prop }));
const f = (q) => searchTenants(L, q, (t) => ({ name: t.name, unit: t.unit, codes: [t.phone, t.contract], extra: t.prop })).map((t) => t.id).join(",");
let bad = 0; const eq = (q, w) => { const g = f(q); if (g !== w) { bad++; console.log(`✗ «${q}» → [${g}] المتوقع [${w}]`); } };
eq("محمد الدوسري", "0"); eq("الدوسري محمد", "0"); eq("محمد", "0,3"); eq("عبد الرحمن", "1"); eq("فاطمه احمد", "2");
eq("5", "0,3"); eq("٥", "0,3"); eq("شقة 5", "0,3"); eq("وحدة 15", "1"); eq("محل 3", "5"); eq("50", "2"); eq("A-5", "3"); eq("a5", "3");
eq("0501234567", "0"); eq("+966 50 123 4567", "0"); eq("00966501234567", "0"); eq("501234567", "0"); eq("050 123 4567", "0"); eq("4567", "0");
eq("0551112233", "2"); eq("0539876543", "3"); eq("055", "1,2"); eq("EJ-2241", "0"); eq("2241", "0"); eq("7766", "1");
eq("محمد الملهم", "3"); eq("الملهم", ""); eq("7 الملهم", "4"); eq("الدوصري", "0"); eq("لا احد", ""); eq("", "0,1,2,3,4,5");
eq("1", "1"); eq("666", "");
if (!textHas("الدوسري محمد", ["محمد سعد الدوسري", "شقة 5"]) || !textHas("احمد 5", ["أحمد", "شقة 5"]) || textHas("5", ["0501234567"]) || !textHas("نعيمي 2", ["عمارة النعيمي ( 2 )"])) { bad++; console.log("✗ textHas"); }
/* لا تعود المطابقة بالنص كما هو في خانات البحث */
for (const x of ["components/PropertyView.tsx", "components/PortfolioView.tsx", "components/ActivityLog.tsx", "components/AssociationView.tsx", "lib/reports.ts", "lib/maintenance.ts", "lib/listings.ts"])
  if (/\.includes\((needle|qNeedle|q)\)/.test(fs.readFileSync(path.join(root, x), "utf8"))) { bad++; console.log("✗ بحث بالنص كما هو:", x); }
console.log(bad ? `✗ ${bad}` : "✓ بحث المستأجرين"); process.exit(bad ? 1 : 0);
