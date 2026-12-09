/* (v111 — 8 ديسمبر 2026، طلبا مكتب الأولى) سند صرف مصروف المكتب + رابط موقع المعروض
   npx esbuild lib/documents.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/documents.js
   npx esbuild lib/listings.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/listings.js
   npx esbuild lib/listingPublic.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/lpub.js */
const D = require("/tmp/b/documents.js"), L = require("/tmp/b/listings.js"), PUB = require("/tmp/b/lpub.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

// ── سند الصرف ──
const issuer = { org_name: "مكتب الأولى لإدارة الأملاك" };
const v = D.officeVoucherHTML({ voucher_no: "OV-00003", amount: 4500, entry_on: "2026-12-01", category: "salaries", categoryLabel: "رواتب موظفين",
  party: "محمد أحمد", note: "راتب نوفمبر", reference: "TRX-91", created_at: "2026-12-01T09:00:00Z" }, issuer);
t("title", v.includes("<h1>سند صرف</h1>") && (v.match(/OV-00003/g) || []).length >= 3);
t("payee", v.includes("صُرف إلى") && v.includes("محمد أحمد"));
t("amount figures + words", v.includes("4,500") && v.includes("فقط أربعة آلاف وخمسمائة ريال سعودي لا غير"));
t("statement", v.includes("<span>البيان</span><span>رواتب موظفين</span>"));
t("source = office account", v.includes("من حساب المكتب"));
t("receiver signature line", v.includes("توقيع المستلم"));
t("not tax invoice", v.includes("ليس فاتورة ضريبية"));
const v2 = D.officeVoucherHTML({ voucher_no: "OV-1", amount: 10, entry_on: "2026-12-01", category: "x", categoryLabel: "أخرى", party: '<img src=x onerror=1>' }, issuer);
t("escaped payee", !v2.includes("<img src=x") && v2.includes("&lt;img"));
t("no party → dash", /صُرف إلى<\/span><span[^>]*>—</.test(D.officeVoucherHTML({ voucher_no: "OV-2", amount: 5, entry_on: "2026-12-01", category: "x", categoryLabel: "أخرى" }, issuer)));

// ── رابط الخريطة ──
const good = ["https://maps.app.goo.gl/AbC123xyz", "https://www.google.com/maps/place/24.7,46.6", "https://google.com/maps?q=24.7,46.6",
  "https://maps.google.com/?q=21.4,39.8", "https://goo.gl/maps/xyz", "https://www.google.com.sa/maps/@24.1,46.2,15z"];
for (const u of good) t("accept " + u, L.cleanMapUrl(u).ok && L.cleanMapUrl(u).url === u);
const badU = ["http://maps.app.goo.gl/x", "javascript:alert(1)", "https://evil.com/maps.app.goo.gl/", "https://maps.app.goo.gl.evil.com/x",
  "https://www.google.com/search?q=x", "https://bit.ly/abc", "https://maps.app.goo.gl/a b", "https://maps.app.goo.gl/" + "x".repeat(500)];
for (const u of badU) t("reject " + u.slice(0, 50), !L.cleanMapUrl(u).ok);
t("empty → null", L.cleanMapUrl("  ").ok && L.cleanMapUrl("  ").url === null);
t("trimmed", L.cleanMapUrl(" https://maps.app.goo.gl/q ").url === "https://maps.app.goo.gl/q");

const base = { open: true, status: "available", code: "ش-12", kind: "apartment", offer_type: "rent", price: 30000, owner_id: "o", listing_id: "l", office: { name: "مكتب", phone: "0500000000" } };
const pg = PUB.renderListingPage({ ...base, map_url: "https://maps.app.goo.gl/AbC" }, [], { nonce: "n" });
t("public page shows map button", pg.includes('href="https://maps.app.goo.gl/AbC"') && pg.includes("افتح موقع العقار في خرائط قوقل"));
const pg2 = PUB.renderListingPage({ ...base, map_url: "javascript:alert(1)" }, [], { nonce: "n" });
t("public page drops non-maps url", !pg2.includes("javascript:") && !pg2.includes("خرائط قوقل"));
const pg3 = PUB.renderListingPage({ ...base, map_url: 'https://maps.app.goo.gl/"><script>' }, [], { nonce: "n" });
t("quote cannot break attribute", !pg3.includes('"><script>'));
t("no map when absent", !PUB.renderListingPage(base, [], { nonce: "n" }).includes("خرائط قوقل"));

console.log(`office-voucher-map: ${ok} ✓ · ${bad} ✗`);
if (bad) process.exit(1);
