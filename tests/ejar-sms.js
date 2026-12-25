// مطابقة تحويلات منصة إيجار (16 ديسمبر 2026) — بنصّي رسالتي مكتب الأولى حرفيًّا
const E = require("/tmp/b/ejar-sms.js");
let ok = 0, bad = 0;
const t = (n, c, d = "") => { if (c) ok++; else { bad++; console.log("✗", n, d); } };

const EJAR = `رسالة نصية من منصة إيجار
نفيدك بسداد المستأجر على غرامه محمد الأسمرى مبلغ بقيمة 3,333.00 ريال للعقد رقم 20850529413 وجاري تحويله إلى حسابك البنكي المرتبط بالعقد والمنتهي بـ 2507 خلال 5 أيام عمل.
نسعد بخدمتك
الرقم الموحد 199011
في 13/12/26`;
const BANK = `رسالة نصية من البنك
حوالة واردة محلية
مبلغ SAR 3333
مرسل من منصة ايجار
من *8882
إلى 2507*
عبر بنك الراجحي
في 16/12/26 09:06`;

const e = E.parseEjarSms(EJAR);
t("ejar amount", e.amount === 3333, JSON.stringify(e));
t("ejar contract", e.contractNo === "20850529413");
t("ejar name", e.tenantName === "على غرامه محمد الأسمرى", e.tenantName);
t("ejar date dd/mm/yy", e.paidOn === "2026-12-13", e.paidOn);
t("ejar last4", e.accountLast4 === "2507");
t("ejar detected", e.isEjar);
// نص الرسالة وحده (بلا سطر المرسل «منصة إيجار») — هكذا يلصقه المكتب غالبًا
const body = EJAR.split("\n").slice(1).join("\n");
const eb = E.parseEjarSms(body);
t("ejar body-only detected", eb.isEjar && eb.amount === 3333 && eb.contractNo === "20850529413" && eb.paidOn === "2026-12-13", JSON.stringify(eb));
t("unified number not taken as contract", e.contractNo !== "199011");

const b = E.parseBankSms(BANK);
t("bank amount", b.amount === 3333, JSON.stringify(b));
t("bank date", b.receivedOn === "2026-12-16", b.receivedOn);
t("bank from ejar", b.fromEjar);
t("bank to last4", b.toLast4 === "2507");
t("bank incoming", b.incoming);
t("bank not confused by sender *8882", b.toLast4 !== "8882");

// أرقام عربية وفواصل
const e2 = E.parseEjarSms("نفيدك بسداد المستأجر سعد محمد مبلغ بقيمة ١٢٬٥٠٠٫٠٠ ريال للعقد رقم ١٠٢٠٣٠٤٠٥٠٦ في ٠١/٠٢/٢٠٢٧");
t("arabic digits amount", e2.amount === 12500, JSON.stringify(e2));
t("arabic digits contract", e2.contractNo === "10203040506");
t("4-digit year", e2.paidOn === "2027-02-01");

// تواريخ غير صالحة
t("bad date 31/02", E.parseDmy("31/02/26") === null);
t("bad month", E.parseDmy("10/13/26") === null);
t("leap day ok", E.parseDmy("29/02/28") === "2028-02-29");

// رسالة ليست من إيجار
const junk = E.parseEjarSms("مرحبا كيف الحال");
t("junk not ejar", !junk.isEjar && junk.amount === null && junk.contractNo === null);
const out = E.parseBankSms("حوالة صادرة مبلغ SAR 500 إلى 1234 في 16/12/26");
t("outgoing not incoming", !out.incoming && !out.fromEjar);

// المطابقة
const P = [
  { id: "a", amount: 3333, ejar_paid_on: "2026-12-13" },
  { id: "b", amount: 3333, ejar_paid_on: "2026-12-10" },
  { id: "c", amount: 1500, ejar_paid_on: "2026-12-12" },
  { id: "d", amount: 2000, ejar_paid_on: "2026-12-12" },
  { id: "late", amount: 3333, ejar_paid_on: "2026-12-17" },    // بعد الحوالة: لا يُقترح
  { id: "old", amount: 3500, ejar_paid_on: "2026-09-01" },     // أقدم من 60 يومًا
];
const m1 = E.matchBank({ amount: 3333, receivedOn: "2026-12-16" }, P);
t("exact oldest first", m1.exact.map((x) => x.id).join() === "b,a", m1.exact.map((x) => x.id).join());
t("exact excludes after bank date", !m1.exact.some((x) => x.id === "late"));
const m2 = E.matchBank({ amount: 3500, receivedOn: "2026-12-16" }, P);
t("combo 1500+2000", m2.exact.length === 0 && m2.combos.some((c) => c.map((x) => x.id).sort().join() === "c,d"), JSON.stringify(m2));
t("too-old not matched", !m2.combos.flat().some((x) => x.id === "old"));
const m3 = E.matchBank({ amount: 99, receivedOn: "2026-12-16" }, P);
t("no match", m3.exact.length === 0 && m3.combos.length === 0);
const m4 = E.matchBank({ amount: 0.3, receivedOn: null }, [{ id: "x", amount: 0.1, ejar_paid_on: "2026-12-01" }, { id: "y", amount: 0.2, ejar_paid_on: "2026-12-01" }]);
t("float-safe combo 0.1+0.2", m4.combos.length === 1);

// التأخر
t("overdue after 20 days", E.isOverdue({ ejar_paid_on: "2026-11-20" }, "2026-12-16"));
t("not overdue at 3 days", !E.isOverdue({ ejar_paid_on: "2026-12-13" }, "2026-12-16"));
t("daysBetween", E.daysBetween("2026-12-13", "2026-12-16") === 3);

// ── صيغ أخرى (مصاغة على شكل رسائل البنوك الشائعة — ليست نصوصًا حقيقية مستلمة) ──
const BANKS = [
  ["الراجحي إنجليزي", "Incoming Local Transfer\nAmount: SAR 3,333.00\nFrom: EJAR\nTo: *2507\nOn: 16/12/26 09:06", 3333, "2026-12-16", true],
  ["الأهلي", "حوالة واردة\nبمبلغ: 3,333.00 SAR\nمن: منصة ايجار\nالحساب: **2507\nفي: 2026-12-16 09:06", 3333, "2026-12-16", true],
  ["الإنماء", "إيداع حوالة محلية واردة\nالمبلغ: 3333.00 ر.س\nمن: EJAR PLATFORM\nإلى الحساب: ...2507\nالتاريخ: 16-12-2026", 3333, "2026-12-16", true],
  ["الرياض مع رصيد", "حوالة سريع واردة\nمبلغ 3,333.00 SAR\nمن شركة ايجار\nالرصيد: 45,120.50 SAR\n16/12/2026", 3333, "2026-12-16", true],
  ["الرصيد قبل المبلغ", "Credit Alert\nAvail Bal: SAR 45,120.50\nAmount: SAR 1,500\nFrom: EJAR\n2026/12/16", 1500, "2026-12-16", true],
  ["أرقام عربية", "حوالة واردة مبلغ ٣٬٣٣٣٫٠٠ ر.س من منصة إيجار في ١٦/١٢/٢٦", 3333, "2026-12-16", true],
  ["حوالة من المستأجر نفسه", "حوالة واردة محلية\nمبلغ SAR 2,000\nمن محمد احمد\nفي 16/12/26", 2000, "2026-12-16", false],
];
for (const [n, txt, amt, d, ej] of BANKS) {
  const r = E.parseBankSms(txt);
  t(`bank ${n}: amount`, r.amount === amt, JSON.stringify(r));
  t(`bank ${n}: date`, r.receivedOn === d, JSON.stringify(r));
  t(`bank ${n}: from ejar=${ej}`, r.fromEjar === ej);
  t(`bank ${n}: incoming`, r.incoming);
}
const EJARS = [
  ["بلا سطر المرسل، تاريخ 4 خانات", "نفيدك بسداد المستأجر سعد العتيبي مبلغ بقيمة 12,500.00 ريال للعقد رقم 10203040506 في 01/02/2027", 12500, "10203040506", "2027-02-01"],
  ["صيغة «تم سداد» والمبلغ بعد العقد", "تم سداد دفعة الإيجار للعقد رقم 30405060708 بمبلغ 4500 ريال بتاريخ 2026/12/10", 4500, "30405060708", "2026-12-10"],
  ["إنجليزي", "Ejar: The tenant Mohammed has paid SAR 3,333.00 for contract No. 20850529413. It will be transferred within 5 working days. 13/12/2026", 3333, "20850529413", "2026-12-13"],
  ["فيها جوال المستأجر", "نفيدك بسداد المستأجر خالد 0551234567 مبلغ بقيمة 900 ريال للعقد رقم 50607080901 في 05/12/26", 900, "50607080901", "2026-12-05"],
];
for (const [n, txt, amt, c, d] of EJARS) {
  const r = E.parseEjarSms(txt);
  t(`ejar ${n}: amount`, r.amount === amt, JSON.stringify(r));
  t(`ejar ${n}: contract`, r.contractNo === c, JSON.stringify(r));
  t(`ejar ${n}: date`, r.paidOn === d, JSON.stringify(r));
  t(`ejar ${n}: detected`, r.isEjar);
}
// رقم العقد لا يُستبدل بجوال حين لا تذكر الرسالة «العقد»
const phoneOnly = E.parseEjarSms("سداد المستأجر مبلغ 900 ريال جوال 0551234567");
t("phone not taken as contract", phoneOnly.contractNo === null, JSON.stringify(phoneOnly));
// تواريخ غامضة وغير منطقية
t("yy/mm/dd ambiguity 26/12/13", E.findDate("في 26/12/13") === "2026-12-13", E.findDate("في 26/12/13"));
t("dd/mm/yy normal 13/12/26", E.findDate("في 13/12/26") === "2026-12-13");
t("ISO", E.findDate("2026-12-16 09:06") === "2026-12-16");
t("no date", E.findDate("مرحبا 3333 ريال") === null);
t("old year rejected", E.findDate("في 13/12/2019") === null);
t("time not a date", E.findDate("09:06") === null);
// مبالغ شاذة
t("zero amount → null", E.parseEjarSms("سداد المستأجر مبلغ بقيمة 0 ريال للعقد رقم 1234567890").amount === null);
t("huge amount → null", E.parseEjarSms("سداد المستأجر مبلغ بقيمة 99,999,999 ريال للعقد رقم 1234567890").amount === null);
t("garbage bank → nulls", (() => { const r = E.parseBankSms("؟؟؟"); return r.amount === null && r.receivedOn === null && !r.fromEjar; })());
t("empty input safe", E.parseEjarSms("").amount === null && E.parseBankSms("").amount === null);

/* (25 ديسمبر) رقم العملية من رسالة ملصوقة */
const R = E.extractTransferRef;
t("ref: رقم العملية", R("حوالة صادرة محلية\nمبلغ SAR 1500\nرقم العملية: 2635912345\nفي 20/12/26") === "2635912345");
t("ref: الرقم المرجعي", R("الرقم المرجعي 99887766A") === "99887766A");
t("ref: المرجع FT", R("المرجع: FT26359ABC12") === "FT26359ABC12");
t("ref: Ref No", R("Transfer SAR 200 Ref No. 1234-5678") === "1234-5678");
t("ref: FT standalone", R("حوالة واردة FT2635900112233 من فلان") === "FT2635900112233");
t("ref: Arabic digits", R("رقم الحوالة: ٤٥٦٧٨٩١٢") === "45678912");
t("ref: none in plain al-rajhi msg", R("حوالة صادرة داخلية ب 4500 SAR\nل0110* عزام عون\nمن2507* مكتب الأولى\n15/12/26 15:31") === null);
t("ref: not a word after مرجع", R("مرجع الحوالة سيصلك لاحقًا") === null);
t("ref: empty", R("") === null && R(null) === null);

console.log(`ejar-sms: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
