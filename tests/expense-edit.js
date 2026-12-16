/* «تعديل المصروف» (v137): ما يُرسل، ومتى يلزم إلغاء السند، والتراجع */
const E = require("/tmp/b/expenseEdit.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const x = { id: "1", category: "maintenance", amount: 500, spent_on: "2026-12-10", unit: null, note: "سباكة", vendor: null,
  invoice_no: null, billable: true, paid_by: "collections", status: "paid", payee_name: "سعيد", payee_ref: null, voucher_no: "PV-00012" };
let p = E.expensePatch(x, { ...x, note: "سباكة الدور الثاني" });
t("الملاحظة فقط", JSON.stringify(p) === JSON.stringify({ note: "سباكة الدور الثاني" }));
t("الملاحظة لا تمس السند", !E.touchesVoucher(x, p));
p = E.expensePatch(x, { ...x, amount: 500.001 });
t("فرق أقل من هللة ليس تغييرًا", Object.keys(p).length === 0);
p = E.expensePatch(x, { ...x, amount: 550 });
t("المبلغ يمس السند", E.touchesVoucher(x, p));
p = E.expensePatch(x, { ...x, payee_name: "سعيد العتيبي" });
t("المستلم يمس السند", E.touchesVoucher(x, p));
t("بلا سند لا يلزم إلغاء", !E.touchesVoucher({ ...x, voucher_no: null }, { amount: 1 }));
p = E.expensePatch(x, { ...x, unit: "", note: "سباكة" });
t("فارغ = null لا يُعد تغييرًا", Object.keys(p).length === 0);
p = E.expensePatch(x, { ...x, billable: false, category: "utilities" });
const r = E.revertOf(x, p);
t("التراجع يعيد القيم السابقة فقط", r.billable === true && r.category === "maintenance" && Object.keys(r).length === 2);
t("حقول غير مسموحة لا تُرسل", !("user_id" in E.expensePatch(x, { ...x, user_id: "z", voucher_no: "PV-1" })) && !("voucher_no" in E.expensePatch(x, { ...x, voucher_no: "PV-1" })));
/* (v138) السند المعدّل بنفس الرقم يُطبع عليه «معدّل» وتاريخه، والأصلي بلا علامة */
const D = require("/tmp/b/documents.js");
const P = { name: "عمارة الاختبار" };
const orig = D.expenseVoucherHTML({ ...x, voucher_rev: 0 }, P, {});
const rev1 = D.expenseVoucherHTML({ ...x, amount: 550, voucher_rev: 1, voucher_revised_on: "2026-12-15" }, P, {});
const rev2 = D.expenseVoucherHTML({ ...x, voucher_rev: 2, voucher_revised_on: "2026-12-16" }, P, {});
t("السند الأصلي بلا «معدّل»", !orig.includes("معدّل"));
t("السند المعدّل يحمل نفس الرقم وعلامة «معدّل»", rev1.includes("PV-00012") && rev1.includes("معدّل") && rev1.includes("حالة السند"));
t("التعديل الثاني يُرقَّم", rev2.includes("التعديل 2") && !rev1.includes("التعديل 1"));
t("المبلغ المعدّل في السند", rev1.includes("550"));
console.log(`expense-edit: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
