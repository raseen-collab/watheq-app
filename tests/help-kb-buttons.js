// كل اسم زر أو قائمة يذكره المساعد يجب أن يكون موجودًا في التطبيق نفسه.
// يفشل حين يُعاد تسمية زر أو يُزال ويبقى شرحه القديم في lib/help-kb.ts.
const K = require("/tmp/b/helpai/help-kb.js"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, ".."), src = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name);
  if (f.isDirectory()) walk(p); else if (/\.(tsx?|js)$/.test(f.name) && !/help-(kb|ai)\./.test(f.name)) src.push(fs.readFileSync(p, "utf8")); } };
["app", "components", "lib"].forEach((d) => walk(path.join(root, d)));
const all = K.normalizeAr(src.join("\n"));
/* أمثلة وقيم يركّبها التطبيق من أجزاء، لا أسماء أزرار */
const OK = new Set(["ستكتمل دفعتان", "تبقى متأخرة بكذا", "سداد جزئي — متبقٍ كذا", "معدّلة — كانت كذا", "٣٠ جمادى الآخرة ١٤٤٧",
  "النسبة شاملة الضريبة", "📅 إشعار الانتهاء بالإنجليزية (English)", "بيانات إضافية", "عقود بلا رقم عقد إيجار", "موظف على عقارات محددة",
  "فتح @Watheqapp_bot", "مسدَّد ٣ من ١٢", "سُدّد للمالك مباشرة", "2 باقي دفعة 26 نوفمبر + 900 دفعة 26 ديسمبر", "دعم وثيق — بطلب: فلان",
  "ضمن عقد …", "حفظ بصيغة PDF", "…"].map(K.normalizeAr));
const bad = [];
for (const e of K.KB) for (const m of e.a.match(/«([^»]{1,80})»/g) || []) {
  const n = K.normalizeAr(m); if (n && !OK.has(n) && !all.includes(n)) bad.push(`${e.id}: ${m}`);
}
if (bad.length) { console.log("❌ أسماء في شرح المساعد غير موجودة في التطبيق:\n" + bad.join("\n")); process.exit(1); }
console.log(`✅ أسماء الأزرار في ${K.KB.length} مدخلًا موجودة في التطبيق`);
