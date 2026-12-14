/* دفتر العهد (v131، 14 ديسمبر 2026) — أمثلة محسوبة يدويًّا
   تشغيل: npx esbuild lib/custody.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/custody.js
           npx esbuild lib/documents.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/documents.js
           node tests/custody.js */
const C = require("/tmp/b/custody.js");
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const near = (a, b) => Math.abs(a - b) < 0.005;

let seq = 0;
const E = (kind, amount, on, extra = {}) => ({ id: `e${++seq}`, fund_id: "f1", kind, amount, entry_on: on, voucher_no: `CU-${String(seq).padStart(5, "0")}`, created_at: `2026-12-14T0${seq % 10}:00:00Z`, ...extra });
const fund = { id: "f1", user_id: "o", name: "عهدة صيانة — عمارة النعيم", giver: "أبو فهد", property_id: "p1" };
const names = { p1: "عمارة النعيم", p2: "عمارة الروضة" };

// 1) المثال الأساسي: 20,000 ثم صيانة 1,200 و3,500.50 ونظافة 600 → الباقي 14,699.50
const in1 = E("in", 20000, "2026-12-01");
const s1e = [in1, E("spend", 1200, "2026-12-03", { category: "maintenance", property_id: "p1", unit: "4", vendor: "أبو علي السباك", invoice_no: "INV-77" }),
  E("spend", 3500.5, "2026-12-10", { category: "maintenance", property_id: "p2", note: "صيانة مضخة" }),
  E("spend", 600, "2026-12-12", { category: "cleaning", property_id: "p1" })];
const s1 = C.summarize(s1e);
t("received 20000", s1.received === 20000);
t("spent 5300.50", near(s1.spent, 5300.5));
t("closing 14699.50", near(s1.closing, 14699.5));
t("running balance last", near(s1.lines[3].balance, 14699.5) && near(s1.lines[1].balance, 18800));
t("byCategory maintenance 4700.50 first", s1.byCategory[0].category === "maintenance" && near(s1.byCategory[0].total, 4700.5) && s1.byCategory[1].total === 600);
t("byProperty p1 1800 / p2 3500.50", s1.byProperty.length === 2 && near(s1.byProperty.find((x) => x.property_id === "p2").total, 3500.5) && s1.byProperty.find((x) => x.property_id === "p1").total === 1800);

// 2) فترة: يناير — الباقي قبلها يُرحَّل
const jan = [...s1e, E("spend", 699.5, "2027-01-05", { category: "other" }), E("in", 5000, "2027-01-20")];
const s2 = C.summarize(jan, { from: "2027-01-01", to: "2027-01-31" });
t("Jan before 14699.50", near(s2.before, 14699.5));
t("Jan closing 19000", near(s2.closing, 19000));
t("Jan lines 2", s2.lines.length === 2 && near(s2.lines[0].balance, 14000));
// ما بعد نهاية الفترة لا يدخل
const s2b = C.summarize(jan, { to: "2026-12-31" });
t("to-only excludes Jan", near(s2b.closing, 14699.5) && s2b.lines.length === 4);

// 3) العكس يلغي أصله ويبقى السطران موسومين
const sp = E("spend", 1000, "2026-12-05", { category: "maintenance" });
const rv = E("spend", -1000, "2026-12-06", { category: "maintenance", reverses: sp.id });
const s3 = C.summarize([in1, sp, rv]);
t("reversal cancels", s3.closing === 20000 && s3.spent === 0);
t("reversed marked", s3.lines.find((l) => l.id === sp.id).reversed === true && s3.lines.length === 3);
t("reversed category nets to 0 (hidden)", s3.byCategory.length === 0);

// 4) الإرجاع
const s4 = C.summarize([in1, E("spend", 5000, "2026-12-02", { category: "maintenance" }), E("return", 15000, "2026-12-30")]);
t("returned 15000 → 0", s4.returned === 15000 && s4.closing === 0);

// 5) التجاوز
const s5 = C.summarize([E("in", 1000, "2026-12-01"), E("spend", 1250.25, "2026-12-02", { category: "maintenance" })]);
t("overdrawn -250.25", near(s5.closing, -250.25));

// 6) الكسور: لا انجراف عشري (0.1 + 0.2)
const s6 = C.summarize([E("in", 0.3, "2026-12-01"), E("spend", 0.1, "2026-12-02", { category: "other" }), E("spend", 0.2, "2026-12-03", { category: "other" })]);
t("no float drift", s6.closing === 0 && s6.spent === 0.3);

// 7) التحقق من المدخلات
const today = "2026-12-14";
t("valid", C.validateEntry({ kind: "spend", amount: "350.5", entry_on: "2026-12-14", category: "maintenance" }, today) === null);
t("3 decimals rejected", !!C.validateEntry({ kind: "in", amount: "1.555", entry_on: "2026-12-14" }, today));
t("zero rejected", !!C.validateEntry({ kind: "in", amount: "0", entry_on: "2026-12-14" }, today));
t("future rejected", /المستقبل/.test(C.validateEntry({ kind: "in", amount: "10", entry_on: "2026-12-15" }, today)));
t("spend needs category", !!C.validateEntry({ kind: "spend", amount: "10", entry_on: "2026-12-14", category: "" }, today));
t("arabic digits 20,000", C.normAmount("٢٠،٠٠٠") === "20000" && C.normAmount("1,250.50") === "1250.50");

// 8) التقرير
const html = D.custodyReportHTML(fund, s1e, {}, { propNames: names });
t("report title", html.includes("تقرير عهدة: عهدة صيانة — عمارة النعيم"));
t("report giver", html.includes("سلّمها: أبو فهد"));
t("report closing", html.includes("14,699.50") && html.includes("الباقي من العهدة"));
t("report each service line", html.includes("أبو علي السباك") && html.includes("INV-77") && html.includes("صيانة مضخة") && html.includes("عمارة الروضة"));
t("report by category + property", html.includes("المصروف حسب النوع") && html.includes("المصروف حسب العقار"));
t("report separate from owner", html.includes("منفصلة عن إيجارات العقارات وتقرير المالك"));
const over = D.custodyReportHTML(fund, [E("in", 1000, "2026-12-01"), E("spend", 1250.25, "2026-12-02", { category: "maintenance" })], {}, {});
t("report overdrawn", over.includes("صُرف أكثر من العهدة") && over.includes("250.25"));
const per = D.custodyReportHTML(fund, jan, {}, { from: "2027-01-01", to: "2027-01-31", propNames: names });
t("period report shows before", per.includes("الباقي قبل الفترة") && per.includes("14,699.50") && per.includes("19,000"));
// تعقيم مرة واحدة
const ev = D.custodyReportHTML({ ...fund, name: "<b>x</b> & y" }, [E("spend", 10, "2026-12-02", { category: "other", note: "<img src=x>" })], {}, {});
t("escaped once", ev.includes("&lt;b&gt;x&lt;/b&gt; &amp; y") && !ev.includes("&amp;lt;") && !ev.includes("<img src=x>") && ev.includes("&lt;img src=x&gt;"));

// 9) السندات
const v1 = D.custodyVoucherHTML(in1, fund, {}, { balanceAfter: 20000 });
t("voucher in", v1.includes("سند استلام عهدة") && v1.includes("عشرون ألف") && v1.includes("20,000"));
const v2 = D.custodyVoucherHTML(s1e[1], fund, {}, { propertyName: "عمارة النعيم", balanceAfter: 18800 });
t("voucher spend", v2.includes("سند صرف من عهدة") && v2.includes("لا يُخصم من إيجارات العقار") && v2.includes("وحدة 4") && v2.includes("18,800"));
const v3 = D.custodyVoucherHTML(rv, fund, {}, {});
t("voucher reversal", v3.includes("قيد عكس") && v3.includes("1,000"));

console.log(`custody: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
