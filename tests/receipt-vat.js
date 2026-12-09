/* (9 ديسمبر 2026 — تدقيق الجزء 3 #1/#3) سند قبض الإيجار: الضريبة المضافة، والشاملة، وتعديل المبلغ
   يحتاج /tmp/b/documents.js */
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const pay = { id: "p1", receipt_no: "RC-00042", paid_on: "2026-12-01", amount: 22500, method: "transfer", periods_covered: 1, applies_to: "rent" };
const ten = { name: "شركة النخبة", unit: "م1", unit_type: "showroom", payment_frequency: "semiannual" };
/* معرض 45,000 «مضافة فوق الإيجار»، دفعة 22,500 ⇒ ضريبة 3,375، الإجمالي المستلَم 25,875 (كبوابة المستأجر) */
const excl = { name: "مجمع الواحة", property_type: "showroom", vat_enabled: true, vat_rate: 15, vat_inclusive: false };
const h = D.receiptHTML(pay, ten, excl, { billing_name: "مكتب" });
t("مضافة: الإيجار 22,500", /الإيجار<\/span><span>22,500 ريال/.test(h));
t("مضافة: الضريبة 3,375", /ضريبة القيمة المضافة 15%<\/span><span>3,375 ريال/.test(h));
t("مضافة: الإجمالي المستلَم 25,875", /الإجمالي المستلَم<\/span><span[^>]*>25,875 ريال/.test(h));
t("مضافة: التفقيط على 25,875", h.includes("خمسة وعشرون ألفًا وثمانمائة وخمسة وسبعون ريال سعودي"));
t("ليس فاتورة ضريبية", h.includes("ليس فاتورة ضريبية"));
t("الإنجليزي: Total received SAR 25,875", h.includes("Total received") && h.includes("SAR 25,875"));
/* شاملة: 11,500 فيها 1,500 ضريبة — المبلغ كما هو مع ذكر الضريبة */
const incl = { ...excl, vat_inclusive: true };
const h2 = D.receiptHTML({ ...pay, amount: 11500 }, ten, incl, {});
t("شاملة: المبلغ 11,500 (شامل ضريبة 1,500)", /11,500 ريال <span[^>]*>\(شامل ضريبة 1,500\)/.test(h2) && !h2.includes("الإجمالي المستلَم"));
/* سكني بلا ضريبة: كما كان */
const res = { name: "عمارة", property_type: "residential", vat_enabled: false };
const h3 = D.receiptHTML({ ...pay, amount: 3000 }, { ...ten, unit_type: "apartment" }, res, {});
t("سكني: المبلغ 3,000 بلا ضريبة", /المبلغ<\/span><span[^>]*>3,000 ريال<\/span>/.test(h3) && !h3.includes("ليس فاتورة ضريبية"));
/* سداد متأخرات سابقة في «مضافة»: شامل دائمًا — لا ضريبة فوقه */
const h4 = D.receiptHTML({ ...pay, amount: 1150, applies_to: "carried" }, ten, excl, {});
t("متأخرات سابقة: 1,150 شاملة لا 1,322.5", h4.includes("1,150 ريال") && !h4.includes("1,322.5"));
/* #3 تعديل المبلغ بعد صدور السند */
const h5 = D.receiptHTML({ ...pay, amount: 5000, amount_edits: [{ from: 4750, to: 5000, at: "2026-12-05T10:00:00Z" }] }, { ...ten, unit_type: "apartment" }, res, {});
t("سطر تعديل المبلغ", h5.includes("عُدّل المبلغ المسجَّل من 4,750 إلى 5,000 ريال"));
console.log(`receipt-vat: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
