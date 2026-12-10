/* إشعارات الجوال والمتصفح (v125، 10 ديسمبر 2026)
   تشغيل: (bundles من test-all) node tests/push.js */
const P = require("/tmp/b/push.js");
const G = require("/tmp/b/digest.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const c = P.claimPushText({ place: "عمارة الياسمين", unit: "5", name: "نايف العتيبي" }, 2500);
t("claim title", c.title.includes("بلاغ حوالة"));
t("claim body amount+place", c.body.includes("2,500 ريال") && c.body.includes("عمارة الياسمين · وحدة 5"));
t("claim no tenant name (lock screen)", !c.body.includes("نايف"));
t("claim url internal", c.url === "/dashboard/property");
const r = P.requestPushText({ place: "عمارة", unit: "3", name: "سعد" }, true);
t("urgent request", r.title.includes("عاجل") && !r.body.includes("سعد") && r.url === "/dashboard/property/maintenance");
t("not configured → silent", P.pushConfigured() === false);
const d = G.digestPushText({ today: "2026-12-10", yesterday: { amount: 7500, count: 2 }, late: { count: 3, total: 12500, fresh: [{ name: "x" }], sinceLast: false },
  dueSoon: { within: 3, items: [{}, {}] }, expiring: [{}], tasks: [{}], legacyCount: 0, litigationCount: 0, compliance: [], listings: [], matches: [], hoa: [], hasProps: true });
t("digest line", d.body === "حُصّل أمس 7,500 ريال · متأخر 3 (12,500 ريال) · يستحق قريبًا 2 · عقود تنتهي 1 · مهام 1");
t("digest empty", G.digestPushText({ today: "x", late: { count: 0, total: 0, fresh: [], sinceLast: false }, dueSoon: { within: 3, items: [] }, expiring: [], tasks: [], legacyCount: 0, litigationCount: 0, compliance: [], listings: [], matches: [], hoa: [], hasProps: true }).body === "لا جديد اليوم");
(async () => {
  t("sendPush unconfigured sends 0", (await P.sendPush({}, [{ id: "1", endpoint: "https://x", p256dh: "a", auth: "b" }], { title: "x", body: "y" })) === 0);
  console.log(`push: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
  if (bad) process.exit(1);
})();
