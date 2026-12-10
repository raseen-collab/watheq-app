/* (قرار عبيد 10 ديسمبر 2026) الضريبة تُحتسب فقط برقم ضريبي صحيح للمؤجّر.
   مثال يدوي: معرض 30,000 «مضافة فوق الإيجار» 15% — مع رقم المكتب الصحيح المطالبة 34,500،
   وبلا رقم 30,000 فقط (كانت 34,500 بلا وجه). يحتاج /tmp/b/contracts.js (scripts/test-all.sh) */
const K = require("/tmp/b/contracts.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const OFFICE_OK = "300000000000003", OWNER_OK = "311111111111113";
const prop = { property_type: "commercial", vat_enabled: true, vat_rate: 15, vat_inclusive: false, rent_seller: "office" };
const shop = { unit_type: "showroom", rent_amount: 30000 };

t("رقم صحيح", K.validVatNo(OFFICE_OK) && K.validVatNo(" 3000 0000 0000 003 ") && !K.validVatNo("300000000000001") && !K.validVatNo("") && !K.validVatNo(null));
const a = K.effectiveVatProperty(prop, OFFICE_OK);
t("المكتب برقم صحيح ← تُحتسب", a.vat_enabled === true && a.vat_blocked === false && K.rentWithVat(shop, a) === 34500);
const b = K.effectiveVatProperty(prop, null);
t("المكتب بلا رقم ← لا تُحتسب", b.vat_enabled === false && b.vat_blocked === true && b.vat_enabled_setting === true && K.rentWithVat(shop, b) === 30000);
t("رقم خاطئ ← لا تُحتسب", K.effectiveVatProperty(prop, "123").vat_enabled === false);
const o1 = K.effectiveVatProperty({ ...prop, rent_seller: "owner", owner_vat_number: OWNER_OK }, null);
t("الفاتورة باسم المالك برقمه ← تُحتسب ولو المكتب بلا رقم", o1.vat_enabled === true);
const o2 = K.effectiveVatProperty({ ...prop, rent_seller: "owner", owner_vat_number: null }, OFFICE_OK);
t("باسم المالك بلا رقمه ← لا تُحتسب ولو للمكتب رقم", o2.vat_enabled === false && o2.vat_blocked === true);
t("متطابقة على نفسها (الحفظ ثم إعادة التطبيق)", K.effectiveVatProperty(b, OFFICE_OK).vat_enabled === true && K.effectiveVatProperty(K.effectiveVatProperty(b, null), null).vat_enabled_setting === true);
t("الضريبة مطفأة تبقى مطفأة", K.effectiveVatProperty({ ...prop, vat_enabled: false }, OFFICE_OK).vat_enabled === false
  && K.effectiveVatProperty({ ...prop, vat_enabled: false }, OFFICE_OK).vat_blocked === false);
t("شاملة بلا رقم: المطالبة = الإيجار ولا جزء ضريبة", K.unitVat(shop, K.effectiveVatProperty({ ...prop, vat_inclusive: true }, null)).enabled === false);
console.log(`vat-seller-gate: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
