/* (5 ديسمبر 2026 — محاكاة ٥٠ مكتبًا) تنبيه «قد يكون العقد هجريًّا» لا يصيب العقود الميلادية المستديرة.
   يمسح كل أيام 2026: يُنبَّه فقط حين يكون اليوم الهجري 1 أو 15 واليوم الميلادي ليس 1 ولا 15.
   يحتاج /tmp/b/integrity.js و/tmp/b/hijri.js (scripts/test-all.sh يبنيهما) */
const I = require("/tmp/b/integrity.js");
const H = require("/tmp/b/hijri.js");
let ok = 0, bad = 0, flagged = 0, roundBoth = 0;
const t = (n, c) => { if (c) ok++; else { bad++; if (bad < 6) console.log("✗", n); } };
const p2 = (n) => String(n).padStart(2, "0");
for (let d = new Date(2026, 0, 1); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
  const iso = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const h = H.toHijri(iso); if (!h) continue;
  const prop = { id: "p", name: "عمارة", tenants: [{ id: "t", name: "أ", unit: "1", rent_amount: 1000, contract_start: iso, payment_frequency: "monthly",
    contract_periods: 12, paid_periods: 0, partial_amount: 0, status: "active", calendar: "gregorian" }] };
  const hit = I.auditOffice([prop], [], [], []).some((f) => /قد يكون العقد هجريًّا/.test(f.title));
  const want = (h.d === 1 || h.d === 15) && d.getDate() !== 1 && d.getDate() !== 15;
  if (hit) flagged++;
  if ((h.d === 1 || h.d === 15) && (d.getDate() === 1 || d.getDate() === 15)) roundBoth++;
  t(`${iso} (هجري ${h.d}) ${want ? "يُنبَّه" : "لا يُنبَّه"}`, hit === want);
}
/* العقد الهجري لا يُنبَّه أبدًا */
const hij = I.auditOffice([{ id: "p", name: "ع", tenants: [{ id: "t", name: "ب", unit: "2", rent_amount: 1000, contract_start: "2026-06-16",
  payment_frequency: "monthly", contract_periods: 12, paid_periods: 0, partial_amount: 0, status: "active", calendar: "hijri" }] }], [], [], []);
t("hijri calendar never flagged", !hij.some((f) => /قد يكون العقد هجريًّا/.test(f.title)));
t("some dates still flagged (rule alive)", flagged >= 15);
console.log(`integrity-hijri-hint: ${ok} ✓ · ${bad} ✗ (flagged ${flagged} days of 365; round-both skipped ${roundBoth})`);
process.exit(bad ? 1 : 0);
