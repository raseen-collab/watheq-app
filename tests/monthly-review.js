/* «🗓️ مراجعة الشهر» (v136، 15 ديسمبر 2026) — كل كاشف وحرّاس الإنذار الكاذب، وتطابق الملخّص مع حاسبات اللوحة.
   تشغيل (من test-all): npx esbuild lib/monthly-review.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/monthly-review.js
                        node tests/monthly-review.js */
const R = require("/tmp/b/monthly-review.js");
const { buildCollection } = require("/tmp/b/collection.js");
const { ledgerSummary } = require("/tmp/b/office-ledger.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" });
const today = fmt.format(new Date());
const M = R.previousMonth(today);
const from = `${M}-01`;
const add = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const d = (n) => add(from, n);                 // يوم n من الشهر المُراجَع (0 = أوله)
const ts = (iso, h = 9) => `${iso}T${String(h).padStart(2, "0")}:00:00+03:00`;
const ago = (n) => add(today, -n);

// ── المكتب التجريبي ─────────────────────────────────────────
const T = (id, o) => ({ id, property_id: "p1", name: `مستأجر ${id}`, unit: id.toUpperCase(), status: "active", payment_frequency: "monthly",
  calendar: "gregorian", contract_periods: 12, contract_start: ago(240), created_at: ts(ago(240)), partial_amount: 0, ...o });
const tenants = [
  T("t1", { rent_amount: 1000, paid_periods: 8, partial_amount: 9 }),     // 1,009 رفعت الجزئي 9 كما تفعل دالة التسجيل
  T("t2", { rent_amount: 900, paid_periods: 8 }),
  T("t3", { rent_amount: 1000, paid_periods: 8 }),
  T("t4", { rent_amount: 1200, paid_periods: 9 }),
  T("t5", { rent_amount: 700, paid_periods: 8 }),
  T("t6", { rent_amount: 1000, contract_periods: 3, paid_periods: 3, contract_start: ago(60) }),
  /* t7 جُدّد منتصف الشهر: دفعة المدة السابقة كبيرة ولا تُقاس بالمدة الجديدة، وإيجارها القديم 1,100 */
  T("t7", { rent_amount: 1110, paid_periods: 0, contract_start: d(14), term_started_at: ts(d(14), 10) }),
  T("t8", { rent_amount: 0, covered_by: "t1", paid_periods: 0 }),
  T("t9", { rent_amount: 500, paid_periods: 2 }),
  T("t10", { rent_amount: 500, paid_periods: 2 }),
  T("t11", { rent_amount: 500, paid_periods: 2, created_at: ts(ago(30)) }),
  T("t12", { rent_amount: 800, paid_periods: 0, contract_start: null }),
];
const props = [{ id: "p1", user_id: "o1", name: "عمارة النخيل", vat_enabled: false, mgmt_fee_pct: 10, tenants },
  { id: "p2", user_id: "o1", name: "عمارة قديمة", archived_at: ts(ago(400)), mgmt_fee_pct: 5, tenants: [] }];

let n = 0;
const P = (tenant, amount, paid_on, o = {}) => ({ id: `x${++n}`, user_id: "o1", tenant_id: tenant, property_id: "p1", amount, paid_on,
  applies_to: "rent", created_at: ts(paid_on, 10), receipt_no: amount > 0 && !o.reverses ? `RC-${String(n).padStart(5, "0")}` : null, ...o });
const payments = [
  P("t1", 1009, d(4)),                                   // قريبة من 1,000 ← n
  P("t2", 891, d(5)), P("t2", 9, d(6)),                  // جزئية أكملتها التالية ← لا n
  P("t2", 450, d(10)), P("t2", 450, d(11)),              // نصفان مقصودان ← لا n ولا تكرار (يومان، نفس المبلغ!) — انظر أدناه
  P("t3", 1000, d(2)),                                   // ستُعكس
  P("t3", 1000, d(2)),                                   // أُعيد تسجيلها صحيحة
  P("t4", 1200, d(7)), P("t4", 1200, d(9)),              // تكرار محتمل ← p2
  P("t5", 700, d(20), { created_at: ts(d(9)) }),         // سُجّلت يوم 9 بتاريخ 20 ← f
  P("t5", 700, d(3), { created_at: ts(d(8)) }),          // تاريخ سابق ليوم التسجيل — طبيعي
  P("t6", 5000, d(3)),                                   // أكبر من قيمة المدة كلها (3,000) ← o
  P("t7", 2200, d(8), { rent_at_payment: 1100, created_at: ts(d(8)) }),   // مدة سابقة: لا o، ولا n (= قسطان بإيجارها)
  P("t9", 500, ago(150)), P("t10", 500, ago(150)),
];
const rev = { id: "rv1", user_id: "o1", tenant_id: "t3", property_id: "p1", amount: -1000, paid_on: d(2), reverses: "x6", applies_to: "rent", created_at: ts(d(2), 11) };
payments.push(rev);
/* t2: نصفان (450+450) بفارق يوم بالمبلغ نفسه — حالة حدّية: تكرار محتمل فعلًا ويُسأل عنه، لكن ليس «قريبًا من المتوقَّع» */

let e = 0;
const E = (amount, spent_on, o = {}) => ({ id: `e${++e}`, user_id: "o1", property_id: "p1", amount, spent_on, category: "maintenance", billable: true, paid_by: "collections", ...o });
const expenses = [
  E(300, d(10)), E(300, d(11)),                                      // تكرار ← e2
  E(150, d(12), { category: "cleaning", unit: "T1" }), E(150, d(12), { category: "cleaning", unit: "T2" }),   // وحدتان ← لا
  E(1500, d(1), { category: "salaries", recurring_id: "r1" }), E(1500, d(1), { category: "salaries", recurring_id: "r2" }), // قالبان ← لا
  E(0, d(14)),                                                       // صفر ← e0
  E(400, d(15), { billable: false }),                                // على المكتب
  E(250, add(from, -3)),                                             // الشهر السابق — خارج الملخّص
];

const input = { properties: props, payments, expenses, past: [], today, office: { vat_number: null }, withSummary: true, snooze: { t10: add(today, 10) } };
const r = R.buildMonthlyReview(input, M);
const items = r.sections.flatMap((s) => s.items);
const kind = (k) => items.filter((x) => x.key.startsWith(k + ":"));
const sec = (k) => r.sections.find((s) => s.key === k).items;

// (أ) فحص البيانات
t("data: وحدة بلا بداية عقد ← بند حرج", sec("data").some((x) => x.severity === "critical" && /بلا تاريخ بداية/.test(x.title) && x.tenantId === "t12"));
t("data: لا ملاحظات «معلومة»", !sec("data").some((x) => x.severity === "info"));
t("data: كل بند بزر إصلاح", sec("data").every((x) => x.fix && x.fix.href.startsWith("/dashboard/")));

// (ب) الدفعات
t("n: 1,009 قريبة من 1,000", kind("n").some((x) => x.tenantId === "t1" && /1,009/.test(x.title) && /1,000/.test(x.title)));
t("n: الجزئية المكتملة (891 ثم 9) لا تُسأل", !kind("n").some((x) => x.tenantId === "t2"));
t("n: دفعة مدة سابقة بإيجارها وقتها (2,200 = 2 × 1,100) لا تُسأل", !kind("n").some((x) => x.tenantId === "t7"));
t("n: بالضبط 1,000 لا تُسأل", !kind("n").some((x) => x.tenantId === "t3"));
t("p2: 1,200 مرتين خلال يومين", kind("p2").some((x) => x.tenantId === "t4"));
t("p2: زوج العكس (دفعة + عكسها + إعادة تسجيلها) ليس تكرارًا", !kind("p2").some((x) => x.tenantId === "t3"));
t("صف العكس السالب ليس خطأ", !items.some((x) => x.paymentId === "rv1"));
t("f: سُجّلت يوم 9 بتاريخ 20", kind("f").length === 1 && kind("f")[0].tenantId === "t5");
t("o: 5,000 على مدة قيمتها 3,000", kind("o").some((x) => x.tenantId === "t6"));
t("o: التجديد — دفعة المدة السابقة لا تُقاس بالجديدة", !kind("o").some((x) => x.tenantId === "t7"));
t("الوحدة ضمن عقد غيرها لا تُفحص", !items.some((x) => x.tenantId === "t8"));

// (ج) المصروفات
t("e2: 300 مرتين يومين متتاليين", kind("e2").length === 1 && kind("e2")[0].key.includes("e1") && kind("e2")[0].key.includes("e2"));
t("e2: وحدتان مختلفتان ليستا تكرارًا، ولا مصروفان من قالبين", kind("e2").length === 1);
t("e0: مصروف بمبلغ صفر", kind("e0").length === 1);

// (د) متأخر بلا دفعات منذ 3 أشهر
t("s: t9 بلا دفعة منذ 150 يومًا", kind("s").some((x) => x.tenantId === "t9"));
t("s: «صحيح، لم يدفع» (snooze) يُحترم", !kind("s").some((x) => x.tenantId === "t10"));
t("s: وحدة أُضيفت قبل 30 يومًا لا تُسأل", !kind("s").some((x) => x.tenantId === "t11"));
t("s: مطابق لصف «اليوم» (staleUnits)", R.staleUnits(props, payments, today, input.snooze).length === kind("s").length);

// الإخفاء والبصمة
const dupKey = kind("p2").find((x) => x.tenantId === "t4").key;
const r2 = R.buildMonthlyReview({ ...input, dismissed: [dupKey] }, M);
t("الإخفاء: البند يخرج من القسم إلى dismissed", !r2.sections.flatMap((s) => s.items).some((x) => x.key === dupKey) && r2.dismissed.some((x) => x.key === dupKey) && r2.total === r.total - 1);
const nKey = kind("n")[0].key;
const r3 = R.buildMonthlyReview({ ...input, dismissed: [nKey], payments: payments.map((x) => x.tenant_id === "t1" ? { ...x, amount: 1008 } : x) }, M);
t("البصمة: تغيّر المبلغ (1,009 ← 1,008) يعيد البند المُخفى", r3.sections.flatMap((s) => s.items).some((x) => x.tenantId === "t1" && x.key.startsWith("n:")) && !r3.dismissed.length);
const sKey = kind("s")[0].key;
const r4 = R.buildMonthlyReview({ ...input, dismissed: [sKey], properties: [{ ...props[0], tenants: tenants.map((x) => x.id === "t9" ? { ...x, paid_periods: 3 } : x) }, props[1]] }, M);
t("البصمة: تعديل «المسدَّد» يعيد بند «لا دفعة منذ 3 أشهر»", r4.sections.flatMap((s) => s.items).some((x) => x.tenantId === "t9" && x.key.startsWith("s:")));
t("المفاتيح ≤ 200 حرف وفريدة", items.every((x) => x.key.length <= 200) && new Set(items.map((x) => x.key)).size === items.length);
t("الشهر الافتراضي: الشهر السابق", R.previousMonth("2027-01-01") === "2026-12" && R.previousMonth("2026-12-15") === "2026-11");

// (هـ) الملخّص — يطابق حاسبات اللوحة لنفس الشهر
const s = r.summary;
const to = r.to;
const monthPays = payments.filter((x) => x.paid_on >= from && x.paid_on <= to);
const monthExps = expenses.filter((x) => x.spent_on >= from && x.spent_on <= to);
const { rows, fin } = buildCollection({ periodPayments: monthPays.slice().sort((a, b) => a.paid_on.localeCompare(b.paid_on)), allTenantPayments: [], expenses: monthExps,
  tenants: tenants, properties: props, issuer: {}, from, to });
const near = (a, b) => Math.abs(a - b) < 0.005;
t("المحصَّل = مجموع أسطر كشف التحصيل", near(s.collected, rows.reduce((a, x) => a + x.amount, 0)));
/* «قُبض هذا الشهر» في صفحة العقار: مجموع amount لدفعات العقار في الشهر (بالسالب) */
t("المحصَّل = بطاقة «قُبض هذا الشهر» في صفحة العقار", near(s.collected, monthPays.filter((x) => x.property_id === "p1").reduce((a, x) => a + x.amount, 0)));
t("المحصَّل = 1,009 + 900 + 900 + 1,000 + 2,400 + 1,400 + 5,000 + 2,200", near(s.collected, 1009 + 900 + 900 + 1000 + 2400 + 1400 + 5000 + 2200));
const L = ledgerSummary({ fees: { fee: fin.fee, feeVat: fin.feeVat }, entries: [], propertyExpenses: monthExps });
t("الأتعاب = دفتر «حسابات المكتب»", near(s.fees, L.income.fees) && near(s.feeVat, L.income.feeVat || 0));
t("الأتعاب = 10% من المحصَّل", near(s.fees, s.collected * 0.1));
t("المصروفات = كل مصروفات الشهر (بلا السابق)", near(s.expenses, 300 + 300 + 150 + 150 + 1500 + 1500 + 0 + 400));
t("على الملّاك = كشف التحصيل", near(s.ownerExpenses, fin.expenses));
t("السندات: الموجبة ذات الرقم فقط", s.receipts === monthPays.filter((x) => x.receipt_no && x.amount > 0).length && s.receipts === 13);
t("عدد الدفعات الصحيحة: بلا العكس وما عُكس", s.payments === 12);
const noFees = R.monthSummary({ properties: [{ ...props[0], mgmt_fee_pct: null }], payments, expenses, from, to });
t("بلا أتعاب محدّدة ← لا رقم أتعاب (لا اختلاق)", noFees.fees === null);
const staffR = R.buildMonthlyReview({ ...input, withSummary: false }, M);
t("بلا صلاحية الأرقام المالية ← لا ملخّص", staffR.summary === null);

// رسالة تليجرام الشهرية
const msg = R.reviewNudgeText(r);
t("الرسالة: العدد والعنوان والرابط", msg.includes(`مراجعة شهر ${r.label}`) && msg.includes("https://app.watheqapp.com/dashboard/review") && /تحتاج نظرة|يحتاج نظرة|يحتاجان نظرة/.test(msg));
t("الرسالة: 3 أمثلة على الأكثر", (msg.match(/^• /gm) || []).length === Math.min(3, r.total));
const empty = R.buildMonthlyReview({ properties: [], payments: [], expenses: [], today }, M);
t("الرسالة الفارغة: ✓ لا شيء يحتاج مراجعة", empty.total === 0 && R.reviewNudgeText(empty).includes("✓ لا شيء يحتاج مراجعة"));
t("الرسالة تهرّب HTML", !R.reviewNudgeText({ ...empty, label: "<b>x" }).includes("<b>x"));

/* (16 ديسمبر) لا تكرار: t6 دفعته أكبر من المتبقي ⇒ لا يعود في فحص البيانات بـ«المدفوع أكثر من قيمة العقد» */
{
  const I = require("/tmp/b/integrity.js");
  const raw = I.auditOffice(props.filter((p) => !p.is_demo && !p.archived_at), payments, expenses, []).filter((f) => f.title === R.OVER_CONTRACT_TITLE && f.tenantId === "t6");
  
  t("تكرار: فحص البيانات يجد t6 أصلًا (الاختبار له معنى)", raw.length >= 1);
  t("تكرار: t6 لا يظهر مرتين", !r.sections.find((s) => s.key === "data").items.some((x) => x.tenantId === "t6" && x.title.includes("أكثر من قيمة العقد")));
}
/* (16 ديسمبر) «صحيح، لم يدفع» من الخادم */
{
  const m = R.snoozeMap([
    { item_key: "snooze:t10", until: add(today, 10) },
    { item_key: "snooze:t11", until: today },            // انتهى اليوم ⇒ يعود
    { item_key: "snooze:t12", until: add(today, -5) },   // قديم
    { item_key: "d:abc:def", until: null },              // إخفاء عادي ليس تأجيلًا
    { item_key: "snooze:t10", until: add(today, 3) },    // الأبعد يفوز
  ], today);
  t("snoozeMap: الساري فقط", Object.keys(m).join(",") === "t10" && m.t10 === add(today, 10));
  const r2 = R.buildMonthlyReview({ ...input, snooze: m, dismissed: ["snooze:t10"] }, R.previousMonth(today));
  t("snoozeMap: يُخفي الوحدة من «بلا دفعات»", !r2.sections.find((s) => s.key === "stale").items.some((x) => x.tenantId === "t10"));
}
console.log(bad ? `❌ monthly-review: ${bad} فشل، ${ok} نجح` : `✅ monthly-review: ${ok} نجح`);
process.exit(bad ? 1 : 0);
