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

console.log(`ejar-sms: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
