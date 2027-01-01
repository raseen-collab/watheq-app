/* (1 يناير 2027) صفحة المالك على الجوال = المستند المطبوع رقمًا برقم
   تشغيل: npx esbuild lib/ownerPortal.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/ownerPortal.js
          npx esbuild lib/documents.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/documents.js
          node tests/owner-portal.js */
const fs = require("fs"), path = require("path");
const P = require("/tmp/b/ownerPortal.js"), D = require("/tmp/b/documents.js");
let ok = 0, bad = 0; const t = (n, c, x = "") => { if (c) ok++; else { bad++; if (bad < 12) console.log("✗", n, x); } };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)], int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const num = (s) => Number(String(s).replace(/,/g, "").replace("−", "-")), iso = (d) => d.toISOString().slice(0, 10), day = (n) => iso(new Date(Date.now() + n * 864e5));
const from = day(-40), to = day(0), period = { label: "فترة", from, to };
const issuer = { billing_name: "مكتب <b>", billing_phone: "0550000000", vat_number: "300000000000003" };
const mk = (k) => {
  const fixed = rnd() < 0.3, vat = rnd() < 0.4, n = int(1, 9);
  const tenants = Array.from({ length: n }, (_, i) => ({ id: `${k}-${i}`, name: `مستأجر ${k}${i}`, unit: String(i + 1), unit_type: pick(["apartment", "shop", "office"]), vat_mode: "auto",
    status: rnd() < 0.2 ? "vacated" : "active", rent_amount: int(500, 9000) + pick([0, 0.5, 0.33]), payment_frequency: pick(["monthly", "quarterly", "semiannual", "annual"]), contract_start: day(-int(30, 500)),
    contract_periods: int(2, 12), paid_periods: int(0, 6), partial_amount: pick([0, 0, 100.25]), carried_debt: pick([0, 0, 1500]), calendar: pick(["gregorian", "hijri"]), litigation: rnd() < 0.1 }));
  const property = { id: k, name: `عمارة ${k}`, property_type: pick(["residential", "commercial"]), owner_name: "سعد", grace_days: pick([0, 5]), tenants, vat_enabled: vat, vat_rate: 15, vat_inclusive: rnd() < 0.5,
    mgmt_fee_mode: fixed ? "fixed" : "pct", mgmt_fee_amount: fixed ? int(200, 2000) : null, mgmt_fee_period: "month", mgmt_fee_pct: fixed ? null : pick([null, 2.5, 5, 7]), fee_vat_inclusive: rnd() < 0.5 };
  const payments = Array.from({ length: int(0, 7) }, (_, i) => { const x = pick(tenants); return { id: `${k}p${i}`, tenant_id: x.id, tenant_name: x.name, unit: x.unit, paid_on: day(-int(0, 39)), amount: int(100, 20000) + pick([0, 0.37]), method: "transfer", received_by: rnd() < 0.2 ? "owner" : "office", applies_to: "rent" }; });
  const expenses = Array.from({ length: int(0, 5) }, (_, i) => ({ id: `${k}e${i}`, category: "maintenance", amount: int(20, 3000) + 0.15, spent_on: day(-int(0, 39)), billable: rnd() > 0.2, paid_by: rnd() < 0.3 ? "owner" : "office", status: "paid", note: "<script>x</script>" }));
  return { property, payments, expenses, fee_pct: property.mgmt_fee_pct };
};
const html = (sections, x = {}) => P.renderOwnerPage({ title: "سعد <i>", sections, period, issuer, ...x }, { nonce: "n", base: "/r/x", today: to, fromYm: to.slice(0, 7), toYm: to.slice(0, 7) });
const at = (h, id) => num(new RegExp(`id="${id}">([^<]+)<`).exec(h)[1]);
for (let k = 0; k < 400; k++) {
  const s = mk("a" + k), h = html([s]), F = P.ownerPageFigures({ sections: [s], period, issuer });
  const doc = D.ownerReportHTML(s.property, period, s.payments, issuer, { expenses: s.expenses, fee_pct: s.fee_pct }, "full");
  const net = /صافي المالك عن فترة<\/b><\/td><td[^>]*><b[^>]*>([^<]+) ريال/.exec(doc);
  if (net) t("صافي العقار", at(h, "net") === num(net[1]), `${at(h, "net")} ${net[1]}`);
  else t("بلا حساب ختامي: الصافي = المحصَّل", F.T.net === F.T.collected);
  const due = /<div class="v(?: r)?">([^<]+)<\/div><div class="l">المتأخرات القائمة/.exec(doc);
  t("متأخر العقار", at(h, "due") === num(due[1]), `${at(h, "due")} ${due[1]}`);
  t("قائمة المصروفات = رقمها، بلا مصروفات المكتب", Math.abs(F.rows[0].exp.reduce((a, e) => a + e.amount, 0) - F.T.expenses) < 0.011, `${F.T.expenses}`);
  const tr = /<b>(المستحق تحويله للمالك|المستحق للمكتب من المالك)[^<]*<\/b>[\s\S]{0,900}?<b[^>]*>([\d.,−-]+)/.exec(doc);
  if (tr) t("المحوَّل", F.transfer.show && Math.abs(Math.abs(num(tr[2].replace("−", "-"))) - F.transfer.abs) < 0.006, `${tr[2]} ${F.transfer.abs}`); else t("لا محوَّل", !F.transfer.show, JSON.stringify(F.transfer));
}
for (let k = 0; k < 200; k++) {
  const ss = Array.from({ length: int(2, 5) }, (_, i) => mk(`c${k}${i}`)), h = html(ss), doc = D.ownerConsolidatedStatementHTML("سعد", ss, period, issuer, "full", null);
  const net = /<div class="v g" style="font-size:1.35rem">([^<]+)<\/div><div class="l"><b>صافي المالك/.exec(doc), due = /المتأخرات القائمة<\/span><span><b[^>]*>([^<]+)<\/b>/.exec(doc);
  t("صافي المجمّع", at(h, "net") === num(net[1]), `${at(h, "net")} ${net[1]}`); t("متأخر المجمّع", at(h, "due") === num(due[1]), `${at(h, "due")} ${due[1]}`);
  const tr = /<b>(المستحق تحويله للمالك|المستحق للمكتب من المالك): ([^<]+) ريال<\/b>/.exec(doc), F = P.ownerPageFigures({ sections: ss, period, issuer });
  t("محوَّل المجمّع", tr ? num(tr[2]) === F.transfer.abs : !F.transfer.show, tr && `${tr[2]} ${F.transfer.abs}`);
}
const one = html([mk("z"), mk("y")], { account: { asOf: null, opening: 0, carryIn: 0, delta: 5, closing: -20, transfers: [{ transferred_on: to, direction: "to_owner", amount: 25, voucher_no: "OT-1" }] } });
t("التهريب", !/<script>x|<i>|مكتب <b>/.test(one)); t("بلا أرقام جوال المستأجرين", !/05\d{8}/.test(one.replace(/0550000000/g, "")));
t("حساب المالك سالب = عليك", /20<\/span><span class="cur">ريال عليك/.test(one)); t("بلا NaN", !/NaN|undefined/.test(one));
const rt = fs.readFileSync(path.join(__dirname, "../app/r/[token]/route.ts"), "utf8");
t("المستند الكامل باقٍ", rt.includes('sp.get("v") === "full"') && rt.includes("ownerReportHTML(") && rt.includes("ownerConsolidatedStatementHTML("));
console.log(`owner-portal: ${ok} ✓ · ${bad} ✗`); process.exit(bad ? 1 : 0);
