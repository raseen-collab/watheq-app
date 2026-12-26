// البحث عن عقار بأسماء كما تكتبها المكاتب (26 ديسمبر 2026) — الأسماء هنا مختلقة على نفس النمط
const { execSync } = require("child_process");
const fs = require("fs"), path = require("path");
execSync("npx --yes esbuild@0.23.1 lib/property-search.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/propertySearch.js --log-level=error", { cwd: path.join(__dirname, "..") });
const { searchProperties } = require("/tmp/b/propertySearch.js");
const names = [["عمارة الوادى ( 1 )", "سالم الوادي"], ["عمارة الوادى ( 2 )", "سالم الوادي"], ["عمارة الوادى ( 12 )", "سالم الوادي"], ["عماره الملهم", "عائشه الملهم"],
  ["عمارة أم فيصل ", "عبد الكريم الزاهر"], ["بيت منصور 1.1", "مزنة"], ["فكهات النوير ", null], ["العمارة الكبيره / الزاويه ", "مزنة"], ["عمارة التركى ( م 1 )", "خالد"], ["نوره", null], ["عمارة ابو سلطان", null]];
const L = names.map(([name, owner_name], i) => ({ id: String(i), name, owner_name, city: "الرياض" }));
const r = (q) => searchProperties(L, q).map((p) => p.name.trim());
let bad = 0;
const eq = (q, want) => { const g = r(q); const ok = JSON.stringify(g) === JSON.stringify(want.map((x) => x.trim())); if (!ok) { bad++; console.log("✗", q, "→", g); } };
eq("الوادي 2", ["عمارة الوادى ( 2 )"]);
eq("2 وادي", ["عمارة الوادى ( 2 )"]);
eq("الوادي ٢", ["عمارة الوادى ( 2 )"]);
eq("الوادي", ["عمارة الوادى ( 1 )", "عمارة الوادى ( 2 )", "عمارة الوادى ( 12 )"]);
eq("ملهم", ["عماره الملهم"]);
eq("عمارة الملهم", ["عماره الملهم"]);
eq("ام فيصل", ["عمارة أم فيصل"]);
eq("عبدالكريم", ["عمارة أم فيصل"]);
eq("تركي", ["عمارة التركى ( م 1 )"]);
eq("التركي م1", ["عمارة التركى ( م 1 )"]);
eq("عمارة منصور", ["بيت منصور 1.1"]);
eq("الزاوية", ["العمارة الكبيره / الزاويه"]);
eq("سطان", ["عمارة ابو سلطان"]);
eq("مزنه", ["العمارة الكبيره / الزاويه", "بيت منصور 1.1"]);
eq("شي مو موجود", []);
if (r("").length !== L.length || r("  ").length !== L.length) { bad++; console.log("✗ الفارغ"); }
if (r("الرياض").length !== L.length) { bad++; console.log("✗ المدينة"); }
if (r("عماره").length < 7) { bad++; console.log("✗ عماره", r("عماره")); }
/* كل عقار يُوجد باسمه الكامل كما هو، أولًا */
for (const p of L) if (r(p.name)[0] !== p.name.trim()) { bad++; console.log("✗ الاسم نفسه", p.name, r(p.name)); }
/* القوائم القديمة لا تعود: أي قائمة عقارات جديدة تمرّ بالبحث */
const dir = path.join(__dirname, "../components");
for (const f of fs.readdirSync(dir)) if (f.endsWith(".tsx") && f !== "PropertySelect.tsx" && /\b(props|properties|items)(\.filter\([^\n]*)?\.map\(\(p\) => <option|\bowners\.map\([^\n]*<option/.test(fs.readFileSync(path.join(dir, f), "utf8"))) { bad++; console.log("✗ قائمة عقارات بلا بحث:", f); }
console.log(bad ? `✗ ${bad}` : "✓ البحث عن عقار");
process.exit(bad ? 1 : 0);
