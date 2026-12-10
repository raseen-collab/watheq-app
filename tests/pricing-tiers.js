/* (9 ديسمبر 2026 — schema-v115) أسعار الأملاك السنوية بشريحة الوحدات — مرآة watheq_sub_price2.
   القيم نفسها جُرّبت على الإنتاج داخل معاملة مُتراجَع عنها (سلم الأماني 72 وحدة ← 990).
   npx esbuild lib/pricing.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/pricing.js */
const P = require("/tmp/b/pricing.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
// الحدود: أقل من 100 / من 100 إلى 200 / أكثر من 200
t("0 وحدة ← 490", P.unitTierPrice(0) === 490);
t("12 وحدة ← 490", P.unitTierPrice(12) === 490);
t("20 وحدة ← 490", P.unitTierPrice(20) === 490);
t("21 وحدة ← 990", P.unitTierPrice(21) === 990);
t("72 وحدة ← 990", P.unitTierPrice(72) === 990);
t("99 ← 990", P.unitTierPrice(99) === 990);
t("100 ← 1200", P.unitTierPrice(100) === 1200);
t("200 ← 1200", P.unitTierPrice(200) === 1200);
t("201 ← 1990", P.unitTierPrice(201) === 1990);
t("275 ← 1990", P.unitTierPrice(275) === 1990);
t("null ← null", P.unitTierPrice(null) === null && P.unitTierPrice(-1) === null);
// الطلب
t("مكتب سنوي 72", P.subPrice("full", null, 12, 72) === 990);
t("مكتب شهري ممنوع", P.subPrice("full", null, 1, 72) === null);
t("باقة المالك القديمة لا تُطلب", P.subPrice("basic", null, 12, 5) === null);
t("بلا عدد وحدات لا سعر", P.subPrice("full", null, 12, null) === null);
t("مزدوج: اتحاد الملاك مجانًا مع المكتب ← 990", P.subPrice("full", "full", 12, 72) === 990);
t("مزدوج شهري ممنوع", P.subPrice("full", "pro", 1, 72) === null);
t("جمعيات وحدها شهري 99", P.subPrice(null, "pro", 1, null) === 99);
t("جمعيات وحدها سنوي غير متاح", P.subPrice(null, "pro", 12, null) === null);
t("المسوّق 399", P.subPrice("marketer", null, 12, null) === 399);
t("الشرائح مرتبة", P.UNIT_TIERS.map((x) => x.yearly).join() === "490,990,1200,1990");
t("مكتب سنوي 12 وحدة ← 490", P.subPrice("full", null, 12, 12) === 490);
console.log(`pricing-tiers: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
