/* أدوات مكاتب الوساطة (v129، 11 ديسمبر 2026): ترخيص الإعلان، الصفقة والسعي، تقرير المسوّقين، اللصق من إكسل
   تشغيل: (bundles من test-all) node tests/brokerage.js */
const L = require("/tmp/b/listings.js");
const P = require("/tmp/b/lpub.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

// ── ترخيص الإعلان
t("no license", L.adLicenseState({}, "2026-12-11").state === "none");
t("no end = ok", L.adLicenseState({ ad_license_no: "7200" }, "2026-12-11").state === "ok");
t("7 days = soon", (() => { const s = L.adLicenseState({ ad_license_no: "7200", ad_license_end: "2026-12-18" }, "2026-12-11"); return s.state === "soon" && s.days === 7; })());
t("8 days = ok", L.adLicenseState({ ad_license_no: "7200", ad_license_end: "2026-12-19" }, "2026-12-11").state === "ok");
t("today = soon 0", L.adLicenseState({ ad_license_no: "7200", ad_license_end: "2026-12-11" }, "2026-12-11").days === 0);
t("yesterday = expired", L.adLicenseState({ ad_license_no: "7200", ad_license_end: "2026-12-10" }, "2026-12-11").state === "expired");
t("blank number = none", L.adLicenseState({ ad_license_no: "  ", ad_license_end: "2027-01-01" }, "2026-12-11").state === "none");

// ── سعي الصفقة (مثال يدوي): بيع 1,000,000 مطلوب، أُغلق بـ 950,000، السعي 2.5%، نصيب المكتب 50%
const sale = { id: "a", code: "أ-101", kind: "land", offer_type: "sale", price: 1000000, final_price: 950000, commission_pct: 2.5, my_share_pct: 50, status: "contracted" };
t("commission from final price: 950000×2.5%×50% = 11875", L.dealCommission(sale) === 11875);
t("explicit commission wins", L.dealCommission({ ...sale, deal_commission: 12000 }) === 12000);
t("explicit zero respected", L.dealCommission({ ...sale, deal_commission: 0 }) === 0);
t("no final price → asking price: 1,000,000×2.5%×50% = 12500", L.dealCommission({ ...sale, final_price: null }) === 12500);
t("no pct and no explicit → null", L.dealCommission({ ...sale, commission_pct: null }) === null);

// ── تقرير المسوّقين: ديسمبر 2026
const items = [
  { ...sale, id: "1", assigned_to: "m1", closed_on: "2026-12-03", deal_commission: 11875, marketer_share: 4000 },
  { id: "2", code: "ش-101", kind: "apartment", offer_type: "rent", price: 40000, final_price: 38000, commission_pct: 2.5, status: "contracted", assigned_to: "m1", closed_on: "2026-12-09" },
  { id: "3", code: "ف-101", kind: "villa", offer_type: "sale", price: 2000000, deal_commission: 50000, marketer_share: 20000, status: "contracted", assigned_to: "m2", closed_on: "2026-12-10" },
  { id: "4", code: "ف-102", kind: "villa", offer_type: "sale", price: 900000, deal_commission: 9000, status: "contracted", assigned_to: "m2", closed_on: "2026-11-30" },  // نوفمبر
  { id: "5", code: "ف-103", kind: "villa", offer_type: "sale", price: 900000, deal_commission: 9000, status: "contracted", assigned_to: "m2" },                         // بلا تاريخ
  { id: "6", code: "ف-104", kind: "villa", offer_type: "sale", price: 900000, deal_commission: 9000, status: "available", assigned_to: "m2", closed_on: "2026-12-05" }, // ليس متعاقدًا
];
const r = L.dealsByMarketer(items, "2026-12-01", "2026-12-31");
const m1 = r.rows.find((x) => x.assigned_to === "m1"), m2 = r.rows.find((x) => x.assigned_to === "m2");
// m1: صفقتان = 950,000 + 38,000 = 988,000 · سعي 11,875 + (38,000×2.5% = 950) = 12,825 · نصيب 4,000
t("m1 deals/value", m1 && m1.deals === 2 && m1.value === 988000);
t("m1 commission 12,825", m1 && m1.commission === 12825 && m1.marketer === 4000);
// m2: الفيلا الوحيدة في ديسمبر — نوفمبر والبلا تاريخ والمتاح خارج التقرير
t("m2 only December contracted", m2 && m2.deals === 1 && m2.value === 2000000 && m2.commission === 50000 && m2.marketer === 20000);
t("sorted by commission (m2 first)", r.rows[0].assigned_to === "m2");
t("totals", r.total.deals === 3 && r.total.value === 2988000 && r.total.commission === 62825 && r.total.marketer === 24000);
t("unassigned grouped as null", L.dealsByMarketer([{ ...items[0], assigned_to: null }], "2026-12-01", "2026-12-31").rows[0].assigned_to === null);

// ── اللصق من إكسل
const existing = [{ code: "ش-105", kind: "apartment" }, { code: "أ-120", kind: "land" }];
const txt = "النوع\tالعرض\tالمدينة\tالحي\tالسعر\tالمساحة\tالغرف\nشقة\tللإيجار\tالرياض\tالنرجس\t٤٥،٠٠٠\t150\t3\tأبو فهد\t٠٥٠٠ ١١١ ٢٢٢\tمدخلين\nشقة\tللبيع\tجدة\tالروضة\t850000\nالأرض\tبيع\tالمدينة\tالعزيزية\t1,200,000\t625\t4\nبيت\tللبيع\nشقة\tاستثمار\n\nفيلا\tللإيجار\tالدمام\tالشاطئ\t-5\n";
const p = L.parseListingsPaste(txt, existing, "2026-12-11");
const good = p.filter((x) => x.data), errs = p.filter((x) => x.error);
t("header skipped, 3 good, 3 errors", good.length === 3 && errs.length === 3);
t("codes continue after existing (ش-106, ش-107, أ-121)", good.map((x) => x.data.code).join() === "ش-106,ش-107,أ-121");
t("arabic digits and separators", good[0].data.price === 45000 && good[0].data.owner_phone === "0500111222" && good[0].data.rooms === 3);
t("land drops rooms, «الأرض» and «بيع» accepted", good[2].data.kind === "land" && good[2].data.offer_type === "sale" && good[2].data.rooms === null && good[2].data.price === 1200000);
t("defaults: available, confirmed today, owner source", good[1].data.status === "available" && good[1].data.last_confirmed_at === "2026-12-11" && good[1].data.source === "owner");
t("errors name the row", errs[0].row === 5 && /بيت/.test(errs[0].error) && /للبيع/.test(errs[1].error) && /السعر/.test(errs[2].error));
t("comma-separated fallback", L.parseListingsPaste("محل,للإيجار,الخبر,العقربية,60000", [], "2026-12-11")[0].data.kind === "shop");
t("empty text", L.parseListingsPaste("  \n ", [], "2026-12-11").length === 0);

// ── صفحة الزبون: رقم الترخيص الساري يظهر، والمنتهي لا يصل من القاعدة أصلًا
const base = { open: true, status: "available", code: "ش-101", kind: "apartment", offer_type: "rent", price: 40000, office: { name: "مكتب", phone: "0500000000" } };
t("public page shows license", /ترخيص الإعلان: <bdi dir="ltr">7200001234<\/bdi>/.test(P.renderListingPage({ ...base, ad_license_no: "7200001234" }, [], { nonce: "n" })));
t("public page without license", !/ترخيص الإعلان/.test(P.renderListingPage(base, [], { nonce: "n" })));
t("license escaped", !/<script>/.test(P.renderListingPage({ ...base, ad_license_no: "<script>x" }, [], { nonce: "n" })));

console.log(`brokerage: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
if (bad) process.exit(1);
