/* اسم الوحدة في المستندات (19 ديسمبر 2026): لا «فيلا فيلا 2» ولا «محل رقم (محل 3)» ولا «شقة رقم (—)»،
   والإيجار السنوي لا يُكرَّر («12,000 سنوي = 12,000 سنويًّا»).
   تشغيل: npx esbuild lib/documents.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/docs.js */
const D = require("/tmp/docs.js");
let fails = 0;
const has = (name, html, s, want = true) => { if (html.includes(s) !== want) { fails++; console.log(`❌ ${name}: ${want ? "لا يحوي" : "يحوي"} «${s}»`); } };
const P = { name: "فلل النخيل", property_type: "residential", tenants: [] };
const base = { name: "سعد", rent_amount: 12000, payment_frequency: "annual", contract_start: "2026-02-09", contract_periods: 1, paid_periods: 1, partial_amount: 0, calendar: "gregorian", status: "active" };
const villa = { ...base, unit: "فيلا 2", unit_type: "villa" };
const shopInFlat = { ...base, unit: "محل 3", unit_type: null };
const none = { ...base, unit: "", unit_type: "apartment" };
const flat = { ...base, unit: "5", unit_type: "apartment", payment_frequency: "monthly", rent_amount: 1000, contract_periods: 12 };

has("كشف الفيلا", D.statementHTML(villa, P, {}), "كشف حساب فيلا 2<");
has("لا «فيلا رقم (فيلا 2)»", D.statementHTML(villa, P, {}), "رقم (فيلا 2)", false);
has("الرقم يحمل نوعًا آخر", D.statementHTML(shopInFlat, P, {}), "كشف حساب محل 3<");
has("بلا رقم: النوع وحده", D.statementHTML(none, P, {}), "كشف حساب شقة<");
has("بلا رقم: لا «رقم (—)»", D.statementHTML(none, P, {}), "رقم (—)", false);
has("الشقة كما كانت", D.statementHTML(flat, P, {}), "كشف حساب شقة رقم (5)");
const inv = D.invoiceHTML(villa, P, { invoice_no: "INV-1", amount: 12000, due_date: "2026-02-09", period_label: "الدفعة 1 من 1" }, {});
has("فاتورة الفيلا", inv, "أجرة فيلا 2 بعقار");
const rc = D.receiptHTML({ id: "r", receipt_no: "RC-1", paid_on: "2026-02-09", amount: 12000, periods_covered: 1 }, none, P, {});
has("سند بلا رقم وحدة: سطر العقار", rc, "<span>العقار</span><span>فلل النخيل</span>");
has("سند بلا رقم وحدة: «أجرة شقة»", rc, "أجرة شقة — دفعة واحدة");
const rep = D.ownerReportHTML({ ...P, tenants: [villa, none, flat] }, { label: "2026", from: "2026-01-01", to: "2026-12-31" }, [], {}, {}, "full");
has("تقرير المالك: لا «فيلا فيلا»", rep, "فيلا فيلا", false);
has("تقرير المالك: لا «شقة —»", rep, "<b>شقة —</b>", false);
has("الإيجار السنوي مرة واحدة", rep, "<b>12,000</b> سنويًّا");
has("لا «سنوي =»", rep, "سنوي = ", false);
has("الشهري بمعادلته", rep, "1,000 شهري = <b>12,000</b> سنويًّا");
/* رابط المالك وكشف المستأجر العامّان: زرّ «إغلاق» لا يعمل في صفحة فُتحت مباشرة — يُزال هناك فقط */
has("المستند فيه زر الإغلاق", rep, 'id="wq-close"');
has("الرابط العام بلا زر إغلاق", D.stripCloseButton(rep), 'id="wq-close"', false);
has("زر الطباعة باقٍ", D.stripCloseButton(rep), 'id="wq-print"');
console.log(fails ? `\n${fails} فشل` : "✅ unit-title: اسم الوحدة والإيجار السنوي في المستندات");
process.exit(fails ? 1 : 0);
