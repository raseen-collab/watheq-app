/* (v144، 18 ديسمبر 2026) تصحيح اسم المالك يتبعه رابطه وحسابه الجاري — نسخة التجربة تطابق القاعدة.
   في الإنتاج: رابط «عائشة الملحم» صار فارغًا بعد تصحيح الاسم في العقار إلى «عائشه الملحم».
   تشغيل: npx esbuild lib/sandbox-db.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/sandbox-db.js
           node tests/owner-rename.js */
const SB = require("/tmp/b/sandbox-db.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

(async () => {
  const U = "office";
  const store = {
    properties: [
      { id: "p1", user_id: U, name: "الملحم", owner_name: "عائشة الملحم" },
      { id: "p2", user_id: U, name: "قباء", owner_name: "خالد" },
      { id: "p3", user_id: U, name: "النخيل", owner_name: "خالد" },
    ],
    tenants: [], payments: [], expenses: [], property_notes: [], invoices: [], office_messages: [],
    owner_links: [
      { id: "l1", user_id: U, owner_name: "عائشة الملحم", property_id: null, property_ids: null },
      { id: "l2", user_id: U, owner_name: "خالد", property_id: null, property_ids: null },
      { id: "l3", user_id: U, owner_name: "عائشة الملحم", property_id: "p1", property_ids: null },
    ],
    owner_transfers: [{ id: "t1", user_id: U, owner_key: "عائشة الملحم", direction: "to_owner", amount: 100, voucher_no: "OT-00001" }],
    owner_opening_balances: [{ id: "o1", user_id: U, owner_key: "عائشة الملحم", as_of: "2026-11-01", amount: 500 }],
  };
  const db = SB.sandboxClient(store);

  // تصحيح اسم: لا عقار آخر بالاسم القديم ⇒ يتبعه الرابط والتحويل والافتتاحي
  await db.from("properties").update({ owner_name: "عائشه الملحم" }).eq("id", "p1");
  t("الرابط بالاسم يتبع التصحيح", store.owner_links.find((l) => l.id === "l1").owner_name === "عائشه الملحم");
  t("رابط العقار المحدد لا يُمسّ", store.owner_links.find((l) => l.id === "l3").owner_name === "عائشة الملحم");
  t("التحويل يتبع", store.owner_transfers[0].owner_key === "عائشه الملحم" && store.owner_transfers[0].voucher_no === "OT-00001");
  t("الافتتاحي يتبع", store.owner_opening_balances[0].owner_key === "عائشه الملحم");

  // نقل عقار لمالك آخر والاسم القديم باقٍ على عقار ثانٍ ⇒ لا يتغير شيء
  await db.from("properties").update({ owner_name: "سعد" }).eq("id", "p2");
  t("نقل عقار لا يغيّر رابط المالك الباقي", store.owner_links.find((l) => l.id === "l2").owner_name === "خالد");

  // آخر عقار لخالد يُصحَّح اسمه ⇒ يتبعه رابطه
  await db.from("properties").update({ owner_name: "خالد  التركي " }).eq("id", "p3");
  t("آخر عقار للمالك: الرابط يتبع باسم مقلَّم", store.owner_links.find((l) => l.id === "l2").owner_name === "خالد التركي");

  // افتتاحي موجود بالاسم الجديد ⇒ لا يُدمج (يبقى القديم كما هو)
  store.properties.push({ id: "p4", user_id: U, name: "ج", owner_name: "أ" });
  store.owner_opening_balances.push({ id: "o2", user_id: U, owner_key: "أ", amount: 1 }, { id: "o3", user_id: U, owner_key: "ب", amount: 2 });
  await db.from("properties").update({ owner_name: "ب" }).eq("id", "p4");
  t("لا دمج افتتاحيين", store.owner_opening_balances.find((b) => b.id === "o2").owner_key === "أ");

  console.log(`${bad ? "❌" : "✅"} owner-rename: ${ok} ✓ · ${bad} ✗`);
  process.exit(bad ? 1 : 0);
})();
