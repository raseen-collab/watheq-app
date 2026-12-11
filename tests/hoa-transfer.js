/* نقل ملكية وحدة الجمعية + بيان المتأخرات بالفترات (v127، 11 ديسمبر 2026)
   تشغيل: (bundles من test-all) node tests/hoa-transfer.js */
const M = require("/tmp/b/hoaMoney.js");
const D = require("/tmp/b/documents.js");
const P = require("/tmp/b/hoaPortal.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const sar = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

// ── مثال يدوي 1: رسم 150 شهريًّا، استُحق أكتوبر ونوفمبر وديسمبر ⇒ 450
const ch = [{ period_start: "2026-12-01", amount: 150 }, { period_start: "2026-10-01", amount: "150.00" }, { period_start: "2026-11-01", amount: 150 }];
let b = M.debtBreakdown(450, ch);
t("3 periods, oldest first", b.parts.map((p) => p.period_start).join() === "2026-10-01,2026-11-01,2026-12-01" && b.older === 0);
// دفع 100 (يُخصَّص للأقدم) ⇒ 350: أكتوبر متبقٍّ 50 من 150، نوفمبر وديسمبر كاملان
b = M.debtBreakdown(350, ch);
t("partial oldest = 50 of 150", b.parts.length === 3 && b.parts[0].unpaid === 50 && b.parts[0].amount === 150 && b.parts[2].unpaid === 150);
const c350 = M.debtClauseAr(350, ch, "monthly", "7", sar);
t("clause names months and remainder", /أكتوبر 2026 \(50 ريال متبقٍّ من 150\)/.test(c350) && /نوفمبر 2026 \(150 ريال\)/.test(c350) && /ديسمبر 2026/.test(c350));
t("clause has no 'paid partially' claim or count × fee", !/جزئي|بواقع|فترة اشتراك/.test(c350));

// ── مثال يدوي 2 (البند 3 من التدقيق): الرسم تغيّر 150 → 200 في ديسمبر، لم يدفع شيئًا ⇒ 500
const ch2 = [{ period_start: "2026-10-01", amount: 150 }, { period_start: "2026-11-01", amount: 150 }, { period_start: "2026-12-01", amount: 200 }];
const c500 = M.debtClauseAr(500, ch2, "monthly", "7", sar);
t("each period at its own fee", /أكتوبر 2026 \(150 ريال\)/.test(c500) && /ديسمبر 2026 \(200 ريال\)/.test(c500) && !/متبقٍّ/.test(c500));
// ── متأخر أكبر من السجل (رصيد افتتاحي قبل v127) ⇒ الباقي «ما قبلها» بالريال
const c600 = M.debtClauseAr(600, ch2, "monthly", "7", sar);
t("older remainder in riyals", /وما قبلها من متأخرات بمبلغ \(100\) ريال/.test(c600));
// ── قبل الترقية (لا سجل) ⇒ صيغة بالريال بلا أعداد
const cNo = M.debtClauseAr(450, null, "monthly", "7", sar);
t("no charges: riyal wording", cNo === "متأخرات اشتراك الصيانة المستحقة عن الوحدة رقم (7) حتى تاريخه");
t("empty charges same as none", M.debtClauseAr(450, [], "monthly", "7", sar) === cNo);
// ── سنوي بسنة مالية تبدأ يوليو
t("annual label", M.periodLabelAr("2026-07-01", "annual") === "السنة المالية 2026/2027" && M.periodLabelAr("2026-01-01", "annual") === "السنة المالية 2026");
const cA = M.debtClauseAr(1800, [{ period_start: "2026-07-01", amount: 1800 }], "annual", "3", sar);
t("single annual period wording", /اشتراك الصيانة السنوي عن الوحدة رقم \(3\) عن السنة المالية 2026\/2027 \(1,800 ريال\)/.test(cA));
// صفر أو سالب ⇒ لا أجزاء
t("zero due", M.debtBreakdown(0, ch).parts.length === 0 && M.debtBreakdown(-50, ch).older === 0);

// ── كشف المشتري: انتقل إليه دين 150 (فترة بعد البيع)، ثم استُحق شهر ⇒ متبقٍّ 300، لم يدفع
const assoc = { name: "عمارة النخيل", fee: 150, units: 3, fee_period: "monthly" };
const buyer = { name: "مشتري جديد", unit: "7", phone: null, months_late: 2, partial_amount: 0, prepaid_months: 0, last_paid: null,
  acquired_on: "2026-11-15", transfer_balance: -150 };
const hb = D.ownerStatementHTML(buyer, assoc, {}, [], { predecessor: "بائع" });
t("buyer: transferred row with seller name", /رصيد على الوحدة انتقل إليكم من المالك السابق \(بائع\)/.test(hb) && /150 ريال عليكم/.test(hb));
t("buyer: own charges since acquisition = 150", /إجمالي الاستحقاقات منذ التملّك[\s\S]{0,200}>150 ريال</.test(hb));
t("buyer: acquisition date row", /تاريخ التملّك/.test(hb));
// رصيد مقدَّم انتقل (900) ثم استُحق شهر ⇒ رصيده 750، استحقاقاته = 150
const b2 = { ...buyer, months_late: 0, prepaid_months: 5, transfer_balance: 900 };
const hb2 = D.ownerStatementHTML(b2, assoc, {}, [], { predecessor: "بائع" });
t("credit moved: own charges = 150", /رصيد مقدَّم انتقل إليكم/.test(hb2) && /إجمالي الاستحقاقات منذ التملّك[\s\S]{0,200}>150 ريال</.test(hb2));
// كشف البائع
const seller = { name: "بائع", unit: "7", phone: null, months_late: 2, partial_amount: 50, prepaid_months: 0, last_paid: "2026-12-11",
  left_on: "2026-11-15", fee_override: 150 };
const hs = D.ownerStatementHTML(seller, assoc, {}, [{ paid_on: "2026-12-11", amount: 100, method: "cash" }], { successor: "مشتري جديد" });
t("seller: former heading + successor note", /كشف حساب المالك السابق للوحدة رقم \(7\)/.test(hs) && /انتقلت ملكية الوحدة إلى مشتري جديد/.test(hs));
t("seller: no transferred row", !/انتقل إليكم/.test(hs));
// المالك بلا نقل: الكشف كما كان
const plain = D.ownerStatementHTML({ name: "س", unit: "1", phone: null, months_late: 1, partial_amount: 0, prepaid_months: 0, last_paid: null }, assoc, {}, []);
t("plain owner unchanged wording", /إجمالي الاستحقاقات حتى تاريخه/.test(plain) && !/التملّك|المالك السابق/.test(plain));
// الحقن: اسم البائع يُعقَّم
const inj = D.ownerStatementHTML(buyer, assoc, {}, [], { predecessor: "<img src=x onerror=alert(1)>" });
t("predecessor name escaped", !/<img src=x/.test(inj));

// ── صفحة المالك السابق: لافتة، بلا طلبات صيانة ولا مستندات بانتظار الرد
const pd = (owner) => ({ association: { name: "عمارة", fee: 150, fee_period: "monthly" }, office: null, owner, today: "2026-12-11",
  payments: [], documents: [{ id: "d1", kind: "minutes", title: "محضر", created_at: "2026-11-01T10:00:00Z", requires_signature: true, closes_at: null, decision: null, decided_at: null, seen_at: null }],
  requests: [], claims: [] });
const fp = P.renderPortalPage(pd({ ...seller, left_on: "2026-11-15" }), { nonce: "n", base: "/r/o/x" });
t("portal: former banner", /انتقلت ملكية الوحدة \(7\)/.test(fp) && /ولسداد المتبقي عليك/.test(fp));
t("portal: no request form or pending box", !/طلب صيانة جديد/.test(fp) && !/بانتظار ردك/.test(fp));
const lp = P.renderPortalPage(pd({ ...seller, left_on: null }), { nonce: "n", base: "/r/o/x" });
t("portal: live owner keeps both", /طلب صيانة جديد/.test(lp) && /بانتظار ردك/.test(lp) && !/انتقلت ملكية/.test(lp));
const dv = (left_on) => P.renderDocPage({ status: "ok", association: { name: "عمارة" }, owner: { name: "بائع", unit: "7", left_on }, today: "2026-12-11",
  document: { id: "d1", kind: "minutes", title: "محضر", body_html: "<p>x</p>", body_sha256: null, created_at: "2026-11-01T10:00:00Z", requires_signature: true, closes_at: null }, mine: [] },
  { nonce: "n", base: "/r/o/x" });
t("doc page: former cannot sign", !/name="decision"/.test(dv("2026-11-15")) && /الاعتماد للمالك الحالي/.test(dv("2026-11-15")));
t("doc page: live owner can sign", /name="decision"/.test(dv(null)));

console.log(`hoa-transfer: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
if (bad) process.exit(1);
