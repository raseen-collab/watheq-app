/* (9 ديسمبر 2026) تنسيق رسائل تليجرام — الملخّص اليومي وتقارير البوت (lib/digest)
   npx esbuild lib/digest.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/digest.js */
const G = require("/tmp/b/digest.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

// اسم الوحدة: لا «فيلا فيلا 2» ولا «معرض مكتب 1»
t("شقة 101", G.unitText("101", "apartment", "residential") === "شقة 101");
t("فيلا 2 لا تتكرر", G.unitText("فيلا 2", "villa", "villa") === "فيلا 2");
t("مكتب 1 في معرض", G.unitText("مكتب 1", "office", "showroom") === "مكتب 1");
t("م2 = محل م2", G.unitText("م2", "shop", "mixed") === "محل م2");
t("بلا نوع وحدة = نوع العقار", G.unitText("7", null, "residential") === "شقة 7");
t("بلا رقم", G.unitText("", "shop", "mixed") === "محل");

// الاسم المختصر
t("ثلاثي → الأول والأخير", G.shortName("خالد عبدالله الجهني") === "خالد الجهني");
t("ثنائي كما هو", G.shortName("صيدلية الشفاء") === "صيدلية الشفاء");
t("منشأة كاملة", G.shortName("مكتب المستقبل للمحاماة") === "مكتب المستقبل للمحاماة");
t("عبد الله منفصلة", G.shortName("عبد الله سعد الحربي") === "عبد الله الحربي");
t("فارغ", G.shortName("") === "—");

// التواريخ
t("بلا سنة في سنتها", G.shortDate("2026-12-15", "2026-12-09") === "15 ديسمبر");
t("بسنة إن اختلفت", G.shortDate("2027-01-05", "2026-12-09") === "5 يناير 2027");
t("relDay", G.relDay(0) === "اليوم" && G.relDay(1) === "غدًا" && G.relDay(-1) === "أمس" && G.relDay(2) === "بعد يومين" && G.relDay(5) === "بعد 5 أيام" && G.relDay(-12) === "قبل 12 يومًا");
t("سطر التاريخ يبدأ باليوم", G.dateLine("2026-12-09").startsWith("الأربعاء 9 ديسمبر"));

// الجمع
t("عقود", G.contractsAr(1) === "عقد واحد" && G.contractsAr(2) === "عقدان" && G.contractsAr(7) === "7 عقود" && G.contractsAr(12) === "12 عقدًا");

// التجميع والسقف
const items = Array.from({ length: 15 }, (_, i) => ({ prop: i < 10 ? "عمارة أ" : "عمارة ب", unit: `شقة ${i}`, name: "س", amount: 100 }));
const gl = G.groupedLines(items, (x) => x.unit, 12);
t("العقار يُكتب مرة", gl.filter((l) => l.includes("عمارة أ")).length === 1);
t("السقف 12 + سطر الباقي", gl.filter((l) => l.startsWith("   • ")).length === 12 && gl[gl.length - 1].includes("و3 أخرى"));

// الملخّص
const base = { office: "مكتب <الاختبار>", today: "2026-12-09", yesterday: { amount: 2500, count: 1 },
  late: { count: 3, total: 9200.5, fresh: [{ prop: "عمارة & شركاه", unit: "شقة 3", name: "<b>x</b> سعد علي", amount: 2300 }], sinceLast: false },
  dueSoon: { within: 5, items: [{ prop: "ع", unit: "شقة 1", name: "أ ب", amount: 1000, date: "2026-12-14", days: 5 }, { prop: "ع", unit: "شقة 2", name: "ج د", amount: 2000, date: "2026-12-10", days: 1 }] },
  expiring: [{ prop: "ع", unit: "شقة 9", name: "هـ و", date: "2026-11-30", days: -9 }, { prop: "ع", unit: "شقة 8", name: "ز ح", date: "2026-12-20", days: 11 }],
  tasks: [{ prop: "ع", unit: null, text: "صيانة", icon: "🔧", lateDays: 3 }], legacyCount: 1, litigationCount: 2,
  compliance: [], listings: [], matches: [], hoa: [], hasProps: true };
const m = G.formatDigest(base);
t("الخلاصة: تحصيل أمس", m.includes("💰 تحصيل أمس: <b>2,500</b> ريال (دفعة واحدة)"));
t("الخلاصة: المتأخر", m.includes("🔴 متأخر: <b>9,200.5</b> ريال على 3 عقود"));
t("الخلاصة: القريب مجموع", m.includes("دفعتان · <b>3,000</b> ريال"));
t("ترتيب: المتأخر الجديد قبل القريب قبل العقود", m.indexOf("تأخّر اليوم") < m.indexOf("يستحق قريبًا") && m.indexOf("يستحق قريبًا") < m.indexOf("عقود تنتهي"));
t("القريب بالأقرب + غدًا", m.indexOf("شقة 2") < m.indexOf("شقة 1") && m.includes("<b>غدًا</b>"));
t("المنتهي أولًا", m.indexOf("شقة 9") < m.indexOf("شقة 8") && m.includes("انتهى قبل 9 أيام"));
t("تهريب اسم المكتب والعقار والمستأجر", m.includes("مكتب &lt;الاختبار&gt;") && m.includes("عمارة &amp; شركاه") && !m.includes("<b>x</b>"));
t("مهمة متأخرة", m.includes("(متأخرة منذ 3 أيام)"));
t("الثوابت بسطر", m.includes("في التنفيذ القضائي: عقدان") && m.includes("ديون على مستأجرين سابقين: 1"));
t("لا رابط خام ولا /late نصًّا", !m.includes("https://") && !m.includes("/late"));
t("لا أخبار ⇒ لا إرسال", !G.digestHasNews({ ...base, late: { ...base.late, count: 0, fresh: [] }, dueSoon: { within: 5, items: [] }, expiring: [], tasks: [] }));
/* (محاكاة 10 ديسمبر) يوم فيه مهمة فقط يُرسَل، وصيغة الجرّ بعد «على» */
t("مهمة وحدها ⇒ إرسال", G.digestHasNews({ ...base, late: { ...base.late, count: 0, fresh: [] }, dueSoon: { within: 5, items: [] }, expiring: [] }));
t("على عقدين / على وحدتين", G.formatDigest({ ...base, late: { ...base.late, count: 2 }, carried: { amount: 7500, count: 2 } }).includes("على عقدين")
  && G.formatDigest({ ...base, carried: { amount: 7500, count: 2 } }).includes("على وحدتين"));
t("لا متأخرات", G.formatDigest({ ...base, late: { count: 0, total: 0, fresh: [], sinceLast: false } }).includes("🟢 لا متأخرات"));
const jm = G.formatDigest({ ...base, hasProps: false, yesterday: null, hoa: ["🏗️ <b>جمعيات الملاك (1)</b>", "🔴 ملّاك متأخرون: <b>2</b>"] });
t("جمعية وحدها: بلا خلاصة عقارات", !jm.includes("تحصيل أمس") && jm.includes("جمعيات الملاك"));

// (تدقيق 9 ديسمبر) المتأخرات السابقة، «يومين/14 يومًا»، ووحدة داخل مهلة السماح
t("withinAr", G.withinAr(1) === "يوم" && G.withinAr(2) === "يومين" && G.withinAr(5) === "5 أيام" && G.withinAr(14) === "14 يومًا");
const cm = G.formatDigest({ ...base, carried: { amount: 44334, count: 3 }, dueSoon: { within: 2, items: base.dueSoon.items } });
t("سطر المتأخرات السابقة", cm.includes("💼 متأخرات سابقة: <b>44,334</b> ريال على 3 وحدات"));
t("يستحق خلال يومين", cm.includes("يستحق خلال يومين:") && !cm.includes("2 أيام"));
t("بلا متأخرات سابقة = بلا سطر", !G.formatDigest({ ...base, carried: { amount: 0, count: 0 } }).includes("متأخرات سابقة:"));
const gm = G.formatDigest({ ...base, dueSoon: { within: 5, items: [{ prop: "عمارة النخيل", unit: "شقة 4", name: "سعد", amount: 2500, date: "2026-12-08", days: -1 }] } });
t("داخل المهلة: استحق أمس", gm.includes("<b>استحق أمس</b>"));

// الأزرار: تقارير في رسالة جديدة (new:) + رابط اللوحة
const b = G.digestButtons(true).flat();
t("أزرار new:", b.filter((x) => String(x.callback_data || "").startsWith("new:")).length === 3);
t("زر اللوحة رابط", b.some((x) => x.url === "https://app.watheqapp.com/dashboard/property"));
t("زر اللوحة للجمعية", G.digestButtons(false).flat().some((x) => x.url === "https://app.watheqapp.com/dashboard/association"));
t("callback_data ≤ 64 بايت", b.every((x) => !x.callback_data || Buffer.byteLength(x.callback_data) <= 64));

console.log(`digest-format: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
