/* «هل غيّر التعديل الشخص؟» (23 ديسمبر 2026) — حالة التميز: نقل غرفة وصال إلى لقمان بتعديل الاسم
   تشغيل: npx esbuild lib/identity-edit.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/identityEdit.js
          node tests/identity-edit.js */
const { sameName, idChanged, personChanged, unitChanged } = require("/tmp/b/identityEdit.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

/* نفس الشخص — لا سؤال */
t("إملاء ة/ه", sameName("عائشة محمد", "عائشه محمد"));
t("همزة", sameName("أحمد علي", "احمد علي"));
t("ى/ي", sameName("مصطفى", "مصطفي"));
t("تشكيل وتطويل", sameName("مُحمّد", "محـمد"));
t("إكمال الاسم", sameName("وصال", "وصال احمد ربيع"));
t("حذف جزء من الاسم", sameName("وصال احمد ربيع", "وصال"));
t("ال التعريف", sameName("سعد الحربي", "سعد حربي"));
t("اسم المحل مع الشخص", sameName("عبدالغنى", "محل مكيفات / عبدالغنى"));
t("مسافات زائدة", sameName("  نايف   سعد ", "نايف سعد"));
t("فارغ قبل = أول إدخال", sameName("", "لقمان"));
t("فارغ بعد", sameName("لقمان", ""));
t("حالة الأحرف اللاتينية", sameName("Ahmed Ali", "ahmed ali"));

/* شخص آخر — يُسأل */
t("وصال ← لقمان", !sameName("وصال", "لقمان"));
t("وصال احمد ← لقمان محمد", !sameName("وصال احمد", "لقمان محمد"));
t("نفس اسم العائلة، شخص آخر", !sameName("سعد الحربي", "خالد الحربي"));
t("كلمة مشتركة لا تكفي", !sameName("محمد علي", "محمد سالم"));

/* الهوية */
t("هوية مختلفة", idChanged("1012345678", "1098765432"));
t("نفس الهوية بأرقام عربية", !idChanged("1012345678", "١٠١٢٣٤٥٦٧٨"));
t("أول إدخال للهوية", !idChanged("", "1012345678"));
t("حذف الهوية", !idChanged("1012345678", ""));
t("رقم ناقص قبل (إكمال)", !idChanged("10123", "1012345678"));
t("مسافات وشرطات", !idChanged("101 234 5678", "1012345678"));

/* personChanged */
t("الاسم نفسه والهوية تغيّرت", personChanged({ name: "سعد", national_id: "1012345678" }, { name: "سعد", national_id: "2098765432" }));
t("تصحيح إملاء والهوية نفسها", !personChanged({ name: "عائشة", national_id: "1012345678" }, { name: "عائشه", national_id: "1012345678" }));
t("شخص آخر بلا هوية", personChanged({ name: "وصال" }, { name: "لقمان" }));

/* رقم الوحدة */
t("6 ← 1", unitChanged("6", "1"));
t("شقة 5 = 5", !unitChanged("شقة 5", "5"));
t("٥ = 5", !unitChanged("٥", "5"));
t("أول إدخال", !unitChanged("", "3"));
t("101 ← 102", unitChanged("101", "102"));
t("A-1 = a1", !unitChanged("A-1", "a1"));

console.log(`identity-edit: ${ok} ✓  ${bad} ✗`);
if (bad) process.exit(1);
