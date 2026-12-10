/* سند قبض دخل المكتب (schema-v110 — 7 ديسمبر 2026، طلب مكتب الأولى)
   تشغيل: npx esbuild lib/documents.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/documents.js && node tests/office-receipt.js */
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

const issuer = { org_name: "مكتب الأولى العقارية", billing_phone: "0570000000" };
const e = { receipt_no: "OR-00012", amount: 2500, entry_on: "2026-12-07", category: "brokerage", categoryLabel: "سعي",
  party: "عبدالله العوضي", note: "سعي تأجير شقة", reference: "INV-77", property: "عمارة النخيل", unit: "شقة 5", created_at: "2026-12-07T10:15:00Z" };
const h = D.officeReceiptHTML(e, issuer);

t("title + number", h.includes("سند قبض") && (h.match(/OR-00012/g) || []).length >= 3);
t("amount figures", h.includes("2,500") || h.includes("٢٬٥٠٠"));
t("amount words", h.includes("ألفان وخمسمائة ريال") || /ألف.*خمسمائة/.test(h));
t("payer", h.includes("عبدالله العوضي"));
t("statement = category + property + unit", h.includes("سعي — عمارة النخيل · شقة 5"));
t("reference ltr", h.includes('<span dir="ltr">INV-77</span>'));
t("office name as receiver", h.includes("مكتب الأولى العقارية"));
t("not a tax invoice", h.includes("ليس فاتورة ضريبية"));
t("hijri date shown", /١٤٤٨|1448/.test(h));

// بلا طرف ولا عقار ولا مرجع: لا حقول فارغة مضلِّلة
const h2 = D.officeReceiptHTML({ receipt_no: "OR-00001", amount: 100.5, entry_on: "2026-11-01", category: "documentation", categoryLabel: "رسوم توثيق" }, issuer);
t("no party → dash", /استلمنا من<\/span><span[^>]*>—</.test(h2));
t("no reference row", !h2.includes(">المرجع<"));
t("statement plain category", h2.includes("<span>البيان</span><span>رسوم توثيق</span>"));
t("halalas in words", /هللة|هللات|هللًا/.test(h2));

// تهريب HTML في كل الحقول النصية
const h3 = D.officeReceiptHTML({ ...e, party: '<script>alert(1)</script>', note: '<img src=x onerror=1>' }, issuer);
t("escaped party", !h3.includes("<script>alert") && h3.includes("&lt;script&gt;"));
t("escaped note", !h3.includes("<img src=x"));

// علامة التجربة/الانتهاء كبقية مستندات المكتب
t("expired watermark differs", D.officeReceiptHTML(e, { ...issuer, expired: true }) !== h);

console.log(`office-receipt: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
