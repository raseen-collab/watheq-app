/* (1 يناير 2027) نافذة الروابط، ورابط المستأجر في التذكير
   تشغيل: npx esbuild lib/tenant-messages.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/tenantMessages.js
          npx esbuild lib/tenant-preview.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/tenantPreview.js
          npx esbuild components/LinksHub.tsx --bundle --format=cjs --platform=node --alias:@=. --jsx=automatic --external:react --external:react/jsx-runtime --outfile=/tmp/b/linksHub.js
          node tests/links-hub.js */
const fs = require("fs"), path = require("path");
const M = require("/tmp/b/tenantMessages.js"), P = require("/tmp/b/tenantPreview.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const base = { tenantName: "خالد", unitText: "شقة 1", propertyName: "عمارة", unpaid: 1, nextDueDate: "2026-12-01", daysToNextDue: -30, instalment: 3000, instalmentVat: 0, owed: 3000, carried: 0, signer: "المكتب" };
const u = "https://app.watheqapp.com/r/t/abc";
t("بلا رابط: الرسالة كما كانت", !/https?:/.test(M.reminderText(base)) && !/https?:/.test(M.reminderTextEn(base)));
t("برابط: في السطر وحده مرة واحدة", M.reminderText({ ...base, portalUrl: u }).split("\n").filter((x) => x === u).length === 1);
t("الإنجليزي", M.reminderTextEn({ ...base, portalUrl: u }).split("\n").includes(u));
const ten = { id: "t1", name: "خالد", unit: "1", unit_type: "apartment", rent_amount: 3000, payment_frequency: "monthly", contract_start: "2026-03-01", contract_periods: 12, paid_periods: 8, partial_amount: 0, carried_debt: 0, calendar: "gregorian", status: "active" };
const h = P.tenantPreviewHtml(ten, { name: "عمارة الياسمين", property_type: "residential" }, {}, []);
t("المعاينة: لا إرسال ولا روابط حيّة", !/method="post"/.test(h) && !/type="submit"/.test(h) && !/\/r\/t\//.test(h) && !/#preview\/|#preview"/.test(h));
t("المعاينة موسومة", h.includes("معاينة ببيانات تجريبية"));
const pv = fs.readFileSync(path.join(__dirname, "../components/PropertyView.tsx"), "utf8"), hub = fs.readFileSync(path.join(__dirname, "../components/LinksHub.tsx"), "utf8");
t("زر الروابط ظاهر في شريط العقار", pv.includes('aria-label="روابط المالك والمستأجرين"'));
t("المُبطَل واسم المستأجر السابق لا يُحسبان", hub.includes('.is("revoked_at", null)') && hub.includes("x.tenant_name"));
t("الرابط يُنشأ عند الإرسال فقط", hub.split("watheq_tenant_link_get_or_create").length === 2);
(async () => {
  const H = (() => { try { return require("/tmp/b/linksHub.js"); } catch { return null; } })();
  if (H) {
    const db = { from: () => ({ select: () => ({ eq: () => ({ is: () => ({ limit: async () => ({ data: [
      { tenant_id: "a", tenant_name: "خالد ", token: "1", last_seen_at: null }, { tenant_id: "b", tenant_name: "قديم", token: "2", last_seen_at: "x" }, { tenant_id: "z", tenant_name: "غائب", token: "3" }] }) }) }) }) }) };
    const r = await H.tenantLinksOf(db, "p", [{ id: "a", name: "خالد" }, { id: "b", name: "جديد" }]);
    t("روابط المستأجرين الحاليين فقط", Object.keys(r).join() === "a" && r.a.seen === false);
  }
  console.log(`links-hub: ${ok} ✓ · ${bad} ✗`); process.exit(bad ? 1 : 0);
})();
