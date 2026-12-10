/* حساب المالك الجاري (v121، 10 ديسمبر 2026) — أمثلة محسوبة يدويًّا
   تشغيل: npx esbuild lib/owner-account.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/owner-account.js
           npx esbuild lib/documents.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/documents.js
           node tests/owner-account.js */
const A = require("/tmp/b/owner-account.js");
const D = require("/tmp/b/documents.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const near = (a, b) => Math.abs(a - b) < 0.005;

const prop = { id: "p1", name: "عمارة الاختبار", owner_name: "عبدالله", mgmt_fee_pct: 10, vat_enabled: false,
  tenants: [{ id: "t1", name: "مستأجر", unit: "1", rent: 26267, vat_enabled: false }] };
const pay = (id, amount, paid_on) => ({ id, property_id: "p1", tenant_id: "t1", amount, paid_on, received_by: "office" });
const sec = (payments, expenses = []) => [{ property: prop, payments: payments.map((x) => D.toOwnerReportPayment(x, { t1: prop.tenants[0] })), expenses, fee_pct: 10 }];

// 1) حركة الفترة: 26,267 − 10% (2,626.70) = 23,640.30
const dDec = D.ownerSectionsDelta(sec([pay("a", 26267, "2026-12-03")]), { from: "2026-12-01", to: "2026-12-31" }, {});
t("delta Dec 23640.30", near(dDec.value, 23640.30));
// مع مصروف صيانة 640.30 يدفعه المكتب: 23,640.30 − 640.30 = 23,000
const dExp = D.ownerSectionsDelta(sec([pay("a", 26267, "2026-12-03")], [{ id: "e", property_id: "p1", amount: 640.30, spent_on: "2026-12-05", paid_by: "office" }]), { from: "2026-12-01", to: "2026-12-31" }, {});
t("delta with expense 23000", near(dExp.value, 23000));

// 2) صافي التحويلات والعكس
t("net out", A.transfersNet([{ direction: "to_owner", amount: 20000 }]).net === -20000);
t("reversal cancels", A.transfersNet([{ direction: "to_owner", amount: 20000 }, { direction: "to_owner", amount: -20000 }]).net === 0);
t("from owner adds", A.transfersNet([{ direction: "from_owner", amount: 500 }]).net === 500);

// 3) المثال الأساسي: افتتاحي 0 في 1 ديسمبر، حركة 23,640.30، تحويل 20,000 → 3,640.30 للمالك
const T = (id, direction, amount, transferred_on, extra = {}) => ({ id, user_id: "o", owner_key: "عبدالله", direction, amount, transferred_on, voucher_no: `OT-${id}`, ...extra });
const b1 = A.accountFrom({ opening: { id: "x", user_id: "o", owner_key: "عبدالله", as_of: "2026-12-01", amount: 0 }, deltaBefore: 0, transfersBefore: [], delta: 23640.30, transfersIn: [T("1", "to_owner", 20000, "2026-12-08")] });
t("closing 3640.30", near(b1.closing, 3640.30) && b1.carryIn === 0);
// تحويل أكثر من المستحق: 25,000 → −1,359.70 (للمكتب على المالك)
const b2 = A.accountFrom({ opening: { as_of: "2026-12-01", amount: 0 }, deltaBefore: 0, transfersBefore: [], delta: 23640.30, transfersIn: [T("1", "to_owner", 25000, "2026-12-08")] });
t("overpaid −1359.70", near(b2.closing, -1359.70));
// المرحَّل: افتتاحي 5,000 في 1 نوفمبر + نوفمبر 23,640.30 − تحويل نوفمبر 28,000 = 640.30؛ ديسمبر +23,640.30 − 20,000 = 4,280.60
const b3 = A.accountFrom({ opening: { as_of: "2026-11-01", amount: 5000 }, deltaBefore: 23640.30, transfersBefore: [T("0", "to_owner", 28000, "2026-11-20")], delta: 23640.30, transfersIn: [T("1", "to_owner", 20000, "2026-12-08")] });
t("carryIn 640.30", near(b3.carryIn, 640.30));
t("closing 4280.60", near(b3.closing, 4280.60));
// بلا افتتاحي: حساب الفترة وحدها، المرحَّل 0
const b4 = A.accountFrom({ opening: null, deltaBefore: 999, transfersBefore: [], delta: 1000, transfersIn: [] });
t("no opening period only", b4.carryIn === 0 && b4.closing === 1000 && b4.asOf === null);

// 4) المحمِّل مع قاعدة وهمية: يحسب المرحَّل من دفعات نوفمبر ويستبعد ما قبل بداية الحساب
function fakeDb(tables) {
  return { from(name) {
    let rows = [...(tables[name] || [])]; const q = {
      select() { return q; }, eq(c, v) { rows = rows.filter((r) => r[c] === v); return q; },
      in(c, vs) { rows = rows.filter((r) => vs.includes(r[c])); return q; },
      gte(c, v) { rows = rows.filter((r) => r[c] >= v); return q; }, lte(c, v) { rows = rows.filter((r) => r[c] <= v); return q; },
      order() { return q; }, limit() { return q; },
      range(a, b) { return Promise.resolve({ data: rows.slice(a, b + 1), error: null }); },
      maybeSingle() { return Promise.resolve({ data: rows[0] || null, error: null }); },
      then(res, rej) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
    }; return q; } };
}
(async () => {
  const db = fakeDb({
    owner_opening_balances: [{ id: "ob", user_id: "o", owner_key: "عبدالله", as_of: "2026-11-01", amount: 5000 }],
    owner_transfers: [
      T("9", "to_owner", 777, "2026-10-15"),            // قبل بداية الحساب — لا يدخل
      T("0", "to_owner", 28000, "2026-11-20"),
      T("1", "to_owner", 20000, "2026-12-08"),
      T("2", "to_owner", -20000, "2026-12-09", { reverses: "1" }),
      T("3", "to_owner", 20000, "2026-12-09"),
    ],
    payments: [pay("o1", 26267, "2026-10-05"), pay("n1", 26267, "2026-11-03")],
    expenses: [],
  });
  const r = await A.loadOwnerAccount(db, { ownerKey: " عبدالله ", props: [prop], from: "2026-12-01", to: "2026-12-31", issuer: {}, delta: 23640.30 });
  t("loader no error", !r.error && !!r.block);
  t("loader carryIn 640.30 (Oct excluded)", r.block && near(r.block.carryIn, 640.30));
  t("loader closing 4280.60 after reversal", r.block && near(r.block.closing, 4280.60));
  t("loader period transfers 3", r.block && r.block.transfers.length === 3);
  const r2 = await A.loadOwnerAccount(db, { ownerKey: "عبدالله", props: [prop], from: "2026-10-01", to: "2026-10-31", issuer: {}, delta: 0 });
  t("loader notice when account starts later", !!r2.notice && !r2.block);
  const r3 = await A.loadOwnerAccount(fakeDb({ owner_opening_balances: [], owner_transfers: [] }), { ownerKey: "زيد", props: [prop], from: "2026-12-01", to: "2026-12-31", issuer: {}, delta: 100 });
  t("loader empty owner", r3.block && r3.block.closing === 100 && r3.transfers.length === 0);

  // 5) HTML: القسم والسند
  const h = D.ownerAccountHTML(r.block);
  t("html closing", h.includes("4,280.60") && h.includes("للمالك عند المكتب"));
  t("html reversal sign +", /عكس: تحويل للمالك[\s\S]*?\+20,000</.test(h));
  t("html escapes", !D.ownerAccountHTML({ ...b4, transfers: [{ transferred_on: "2026-12-01", direction: "to_owner", amount: 5, reference: "<img src=x>" }] }).includes("<img src=x>"));
  const v = D.ownerTransferVoucherHTML({ voucher_no: "OT-00001", direction: "to_owner", amount: 20000, transferred_on: "2026-12-08", method: "transfer", reference: "TRX1" }, "عبدالله", {});
  t("voucher title + words", v.includes("سند تحويل للمالك") && v.includes("OT-00001") && v.includes("عشرون ألف"));
  const vr = D.ownerTransferVoucherHTML({ voucher_no: "OT-00002", direction: "to_owner", amount: -20000, transferred_on: "2026-12-09" }, "عبدالله", {});
  t("reversal voucher", vr.includes("قيد عكس") && vr.includes("20,000 ريال") && !vr.includes("-20,000"));
  const stmt = D.ownerConsolidatedStatementHTML("عبدالله", sec([pay("a", 26267, "2026-12-03")]), { label: "ديسمبر 2026", from: "2026-12-01", to: "2026-12-31" }, {}, "brief", r.block);
  t("statement includes account", stmt.includes("حسابك معنا") && stmt.includes("4,280.60"));
  t("statement without account unchanged", !D.ownerConsolidatedStatementHTML("عبدالله", sec([]), { label: "x", from: "2026-12-01", to: "2026-12-31" }, {}, "brief").includes("حسابك معنا"));
  console.log(`owner-account: ${ok} ✓ ${bad ? bad + " ✗" : ""}`);
  if (bad) process.exit(1);
})();
