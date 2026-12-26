/* (26 ديسمبر 2026) فحص شامل — حُرّاس ما أُصلح */
const { execFileSync } = require("child_process"); const fs = require("fs"), path = require("path"), os = require("os");
const root = path.join(__dirname, ".."), out = fs.mkdtempSync(path.join(os.tmpdir(), "wqa-"));
const load = (f) => { const o = path.join(out, path.basename(f) + ".js"); execFileSync("npx", ["esbuild", path.join(root, f), "--bundle", "--format=cjs", "--platform=node", `--alias:@=${root}`, `--outfile=${o}`], { cwd: root, stdio: "ignore" }); return require(o); };
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const M = load("lib/tenant-messages.ts"), B = load("lib/backupReminder.ts"), D = load("lib/documents.ts");
t("لا «وحدة فيلا 2» في رسالة الدين", M.pastDebtMsg({ name: "سعد", propertyName: "فلل", unit: "فيلا 2", amount: 100 }).includes("— فيلا 2 بمقدار"));
t("الرقم المجرّد يبقى «وحدة 5»", M.pastDebtMsg({ name: "سعد", propertyName: "عمارة", unit: "5", amount: 100 }).includes("— وحدة 5 بمقدار"));
t("نسخة تليجرام أحدث", B.latestCopy("2026-01-01", "2026-12-01") === "2026-12-01");
t("بلا نسخ", B.latestCopy(null, null) === null);
t("نسخة واحدة", B.latestCopy(null, "2026-12-01") === "2026-12-01" && B.latestCopy("2026-12-01", null) === "2026-12-01");
const h = D.collectionStatementHTML([], [{ note: "سباكة", amount: 50, spent_on: "2026-12-03", property: "عمارة أ", unit: "محل 3" }], { label: "ديسمبر", from: "2026-12-01", to: "2026-12-31" }, {});
t("المصروف بتاريخه وعقاره", h.includes("3 ديسمبر 2026") && h.includes("عمارة أ · محل 3"));
t("لا ملف خارجي يوقف عرض المستند، والخط من موقعنا", !/<link[^>]+stylesheet/.test(h) && !/googleapis|gstatic/.test(h) && h.includes("https://app.watheqapp.com/fonts/plex-1/arabic-400.woff2") && /font-src data: https:\/\/app\.watheqapp\.com/.test(h));
const shell = fs.readFileSync(path.join(root, "components/BackupReminder.tsx"), "utf8");
t("«تصدير الآن» يفتح تبويب بياناتي", shell.includes("/settings#data"));
console.log(`audit-26dec: ${ok} ✓ · ${bad} ✗`); if (bad) process.exit(1);
