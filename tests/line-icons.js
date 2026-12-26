/* الأيقونات الخطية (26 ديسمبر 2026): التحويل على الشاشة فقط، والنص والرسائل كما هي */
const { execFileSync } = require("child_process"); const path = require("path"); const assert = require("assert");
const root = path.join(__dirname, ".."), out = "/tmp/b/emoji-icons.js";
execFileSync("npx", ["esbuild", path.join(root, "lib/emoji-icons.ts"), "--bundle", "--format=cjs", "--platform=node", `--outfile=${out}`], { cwd: root, stdio: "ignore" });
const { splitIcons, iconizeHtml } = require(out);
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
ok(splitIcons("تسجيل دفعة 3,000 ريال") === null, "نص بلا رمز لا يُمسّ");
const a = splitIcons("🖨️ طباعة"); ok(a.length === 2 && a[0].d && a[1] === " طباعة", "الرمز بمُحدِّده يُستبدل كاملًا");
ok(splitIcons("🔴 متأخر")[0].fill, "دائرة الحالة تبقى ملوّنة");
ok(splitIcons("أهلًا 👋") === null, "رمز بلا شكل يبقى");
ok(splitIcons("من 💰 إلى 🧾").filter((x) => typeof x === "string").join("") === "من  إلى ", "النص حول الرموز محفوظ");
const h = iconizeHtml('<title>🏠 ع</title><style>.a::before{content:"💰"}</style><script>var x="💬<b>"</script><p title="💰">💰 مبلغ</p><textarea>💬</textarea><option>🏢 ع</option>');
ok(h.includes("<title>🏠 ع</title>") && h.includes('content:"💰"') && h.includes('var x="💬<b>"') && h.includes('title="💰"') && h.includes("<textarea>💬") && h.includes("<option>🏢"), "العنوان والسكربت والحقول لا تُمسّ");
ok(/<p title="💰"><svg[^>]*>.*<\/svg> مبلغ<\/p>/.test(h), "نص الصفحة يُستبدل");
console.log(`line-icons: ${n} ✓ · 0 ✗`);
