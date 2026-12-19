/* (v145، 19 ديسمبر 2026) مطابقة الأسماء بلا اعتبار للإملاء — تطابق watheq_norm_name في القاعدة.
   تشغيل: npx esbuild lib/owner-account.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/owner-account.js
           node tests/name-match.js */
const { nameMatchKey: k } = require("/tmp/b/owner-account.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
t("ة/ه", k("عائشة الملحم") === k("عائشه  الملحم"));
t("الهمزات", k("أحمد إبراهيم") === k("احمد ابراهيم") && k("آمنة") === k("امنه"));
t("ى/ي", k("مصطفى") === k("مصطفي"));
t("التشكيل والتطويل", k("مُحَمَّد") === k("محمد") && k("محـــمد") === k("محمد"));
t("حالة الأحرف والمسافات", k("  Ali   Saeed ") === k("ali saeed"));
t("اسم آخر يختلف", k("عائشة") !== k("فاطمة") && k("محمد الشمري") !== k("محمد الشهري"));
t("فارغ", k(null) === "" && k("") === "");
console.log(`${bad ? "❌" : "✅"} name-match: ${ok} ✓ · ${bad} ✗`);
process.exit(bad ? 1 : 0);
