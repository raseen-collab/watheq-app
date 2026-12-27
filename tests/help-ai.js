// مساعد وثيق: يكتب من الدليل فقط — وما ليس فيه (زر، رقم، رابط) لا يمرّ
const A = require("/tmp/b/helpai/help-ai.js"), K = require("/tmp/b/helpai/help-kb.js");
const fails = []; let n = 0;
const ck = (name, ok, d = "") => { n++; if (!ok) { console.log("❌", name, d); fails.push(name); } else console.log("✅", name); };
const ids = K.KB.map((e) => e.id), by = (id) => K.KB.find((e) => e.id === id);
const guide = A.kbGuide();
ck("أرقام المداخل فريدة", new Set(ids).size === ids.length, ids.filter((x, i) => ids.indexOf(x) !== i).join());
ck("الدليل يحوي كل المداخل", ids.every((id) => guide.includes(`[${id}]`)));
ck("الدليل دون حد السعر المضاعف (100 ألف رمز)", guide.length < 150000, String(guide.length));
// القراءة
const x = A.parseExpert("KIND: answer\nIDS: e-edit, e-1\n\nافتح «المصروفات» ← «✎ تعديل».");
ck("يقرأ النوع والمصادر والنص", x.kind === "answer" && x.entries.map((e) => e.id).join() === "e-edit,e-1" && x.text.startsWith("افتح"));
ck("بلا نوع → لا جواب", A.parseExpert("افتح الإعدادات") === null);
ck("رقم مدخل مخترع يُهمل", A.parseIds("x-999, e-1").map((e) => e.id).join() === "e-1");
ck("ثلاثة مصادر كحد أقصى", A.parseIds(ids.slice(0, 6).join(",")).length === 3);
ck("تنسيق النجوم يُزال", !A.parseExpert("KIND: answer\nIDS: e-1\n\n**مهم** اكتب المبلغ").text.includes("*"));
// الفحص
const mk = (text, id = "e-edit", kind = "answer") => ({ kind, entries: id ? [by(id)] : [], text });
ck("جواب سليم يمرّ", A.checkAnswer(mk("داخل العقار: «👤 المالك ▾» ← «المصروفات» ← «✎ تعديل» ← «حفظ التعديل».")) === null);
ck("زر مخترع يُرفض", /^button/.test(A.checkAnswer(mk("اضغط «استيراد من البنك المركزي».")) || ""));
ck("سعر مخترع يُرفض", /^number/.test(A.checkAnswer(mk("الاشتراك 1,990 ريال في السنة.")) || ""));
ck("رقم من كلام المستخدم يمرّ", A.checkAnswer(mk("سجّل 4375 كما وصلتك."), "وصلني 4,375 من المستأجر") === null);
ck("ترقيم الخطوات لا يُحسب رقمًا", A.checkAnswer(mk("1. افتح العقار.\n2. «المصروفات».\n3. «✎ تعديل».")) === null);
ck("أرقام عربية تُفحص أيضًا", /^number/.test(A.checkAnswer(mk("ينتهي خلال ٨٧٦٥ يومًا")) || ""));
ck("رابط غريب يُرفض", /^url/.test(A.checkAnswer(mk("افتح https://evil.com الآن")) || ""));
ck("رابط الدخول يمرّ", A.checkAnswer(mk("من app.watheqapp.com/login", "a-pass")) === null);
ck("جواب بلا مصدر يُرفض", A.checkAnswer(mk("افتح العقار.", null)) === "no-source");
ck("«لا أعرف» يمرّ بلا مصدر", A.checkAnswer(mk("ما أعرف جواب هذا.", null, "none")) === null);
for (const e of K.KB) { const w = A.checkAnswer({ kind: "answer", entries: [e], text: e.a }); if (w && w !== "long") ck(`المدخل نفسه يجتاز الفحص: ${e.id}`, false, w); }
// المحادثة
const h = A.expertMessages("طيب وللجوال؟", [1, 2, 3, 4, 5].map((i) => ({ q: `س${i}`, a: `ج${i}` })));
ck("آخر ثلاث جولات ثم السؤال", h.length === 7 && h[0].content === "س3" && h[6].role === "user");
ck("جولة ناقصة تُهمل", A.expertMessages("س", [{ q: "x", a: "" }, null]).length === 1);
// القائمة والبديل
ck("كل سؤال مقترح مدخل مكتوب", K.SUGGESTED.every((q) => K.exactEntry(q)), K.SUGGESTED.filter((q) => !K.exactEntry(q)).join());
ck("سؤال المستخدم ليس مدخلًا حرفيًّا", K.exactEntry("كيف أعدل مصروف") === null);
ck("بحث الكلمات بديل يعمل", K.searchKB("كيف أسجّل دفعة؟", 3).length > 0);
ck("بداية يوم الرياض", A.riyadhDayStartISO(new Date("2026-11-22T22:00:00Z")) === "2026-11-22T21:00:00.000Z");
ck("قبل منتصف ليل الرياض", A.riyadhDayStartISO(new Date("2026-11-22T20:59:00Z")) === "2026-11-21T21:00:00.000Z");
console.log(fails.length ? `❌ ${fails.length} فشل` : `✅ help-ai: ${n} ✓`);
process.exit(fails.length ? 1 : 0);
