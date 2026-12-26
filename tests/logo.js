/* (26 ديسمبر 2026) شعار البيت: فاتورة وثيق تحمله، ومستند المكتب يبقى باسم المكتب وختمه */
const { execFileSync } = require("child_process"); const fs = require("fs"), path = require("path"), os = require("os");
const root = path.join(__dirname, ".."), o = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wql-")), "d.js");
execFileSync("npx", ["esbuild", path.join(root, "lib/documents.ts"), "--bundle", "--format=cjs", "--platform=node", `--alias:@=${root}`, `--outfile=${o}`], { cwd: root, stdio: "ignore" });
const D = require(o); let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const inv = D.subscriptionInvoiceHTML({ invoice_no: "T-1", amount: 100, months: 12, from_date: "2026-01-01", to_date: "2026-12-31", paid_at: "2026-01-01" });
t("فاتورة الاشتراك تحمل الشعار", inv.includes('aria-label="وثيق"') && inv.includes("M78 58H36V36"));
const col = D.collectionStatementHTML([], [], { label: "x", from: "2026-01-01", to: "2026-01-31" }, { billing_name: "مكتب الاختبار" });
t("كشف المكتب باسمه لا بشعار وثيق", col.includes("مكتب الاختبار") && !col.includes("M78 58H36V36") && col.includes('class="seal"'));
for (const f of ["public/icons/icon-v3-192.png", "public/icons/icon-v3-512.png", "public/icons/icon-v3-512-maskable.png", "public/apple-touch-icon-v3.png", "public/favicon.png"]) t(f, fs.existsSync(path.join(root, f)));
const used = ["app/manifest.ts", "app/layout.tsx", "public/sw.js"].flatMap((f) => fs.readFileSync(path.join(root, f), "utf8").match(/\/(?:icons\/|apple-touch)[\w./-]+png/g) || []);
t("كل أيقونة مذكورة موجودة", used.length >= 6 && used.every((u) => fs.existsSync(path.join(root, "public", u))));
console.log(`logo: ${ok} ✓ · ${bad} ✗`); if (bad) process.exit(1);
