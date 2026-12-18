// فحص السلامة الليلي (17 ديسمبر 2026) — صياغة السطور، واستبعاد حسابات الإدارة، والهروب من HTML
const I = require("/tmp/b/invariants.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const org = (id) => ({ o1: "التميز", o2: "الأولى" })[id];

let L = I.invariantLines([], org);
t("لا مخالفات = سطر واحد", L.length === 1 && L[0].includes("✅"));
t("null آمن", I.invariantLines(null, org)[0].includes("✅"));

const rows = [
  { check: "counter_below_payments", office: "o1", property: "عماره الملحم", unit: "1", detail: "وصال: العدّاد يعادل 0 والدفعات 955" },
  { check: "counter_below_payments", office: "admin", property: "برج", unit: "15", detail: "تجربة" },
  { check: "relet_columns", detail: "عمود «x» <b>" },
];
L = I.invariantLines(rows, org, ["admin"]);
t("حساب الإدارة مستبعد", !L.join("\n").includes("تجربة"));
t("العدد في العنوان بعد الاستبعاد", L[0].includes("2 مخالفات"));
t("اسم المكتب والعقار والوحدة", L.some((x) => x.includes("التميز — عماره الملحم — وحدة 1:")));
t("عنوان الفحص بالعربي", L.some((x) => x.includes("عدّاد الوحدة أقل من دفعاتها المسجّلة")));
t("هروب HTML في التفصيل", L.some((x) => x.includes("&lt;b&gt;")) && !L.join("").includes("<b>»"));
t("فحص بلا مكتب يُعرض بلا بادئة", L.some((x) => x.trim().startsWith("◦ عمود")));

const many = Array.from({ length: 8 }, (_, i) => ({ check: "reversal", office: "o2", detail: "d" + i }));
L = I.invariantLines(many, org, [], 5);
t("الحد لكل فحص + «و N أخرى»", L.filter((x) => x.includes("◦ الأولى")).length === 5 && L.some((x) => x.includes("و3 أخرى")));
t("مخالفة واحدة بالمفرد", I.invariantLines([many[0]], org)[0].includes("1 مخالفة"));
t("فحص غير معروف يظهر باسمه", I.invariantLines([{ check: "new_check", detail: "x" }], org).some((x) => x.includes("new_check")));
t("مكتب غير معروف = «مكتب»", I.invariantLines([{ check: "trust", office: "zz", detail: "x" }], org).some((x) => x.includes("مكتب: x")));

// (v144) عناوين القواعد الجديدة بالعربي
for (const [k, w] of [["owner_link_orphan", "رابط مالك يفتح فارغًا"], ["custody_negative", "عهدة رصيدها سالب"], ["ejar_orphan", "تحويل إيجار بانتظار البنك"]])
  t("عنوان " + k, I.invariantLines([{ check: k, office: "o1", detail: "x" }], org).some((x) => x.includes(w)));

console.log(`${bad ? "❌" : "✅"} invariants: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
