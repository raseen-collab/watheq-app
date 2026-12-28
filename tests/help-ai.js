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
// ثلاثة تحسينات من اختبار 250 سؤالًا
ck("سؤال توضيحي بلا مصدر يمرّ", A.checkAnswer(mk("وش تبي تعدّل؟ دفعة ولا بيانات وحدة؟", null)) === null);
ck("سؤال فيه زر بلا مصدر يُرفض", A.checkAnswer(mk("هل ضغطت «المصروفات»؟", null)) === "no-source");
ck("«أسبوعين» تسمح بـ14", A.checkAnswer(mk("اكتب 14 في الخانة.", "s-3"), "قبل الانتهاء بأسبوعين") === null);
ck("مثال رقم السند ليس معلومة", A.checkAnswer(mk("مثل RC-00001 ثم RC-00002.", "d-receipt")) === null);
ck("ذكر الدليل يُرفض", A.checkAnswer(mk("الدليل ما يذكر هذا.")) === "leak");
for (const [a, b] of [["ما عندي معلومة عن هذي المشكلة بالتحديد، والدليل ما يذكرها. جرّب التحديث.", "ما عندي معلومة عن هذي المشكلة بالتحديد. جرّب التحديث."],
  ["ما عندي في الدليل حل لهذي المشكلة، ولا أبغى أخمّن.", "ما عندي حل لهذي المشكلة، ولا أبغى أخمّن."], ["افتح دليل البداية ثم «المصروفات».", "افتح دليل البداية ثم «المصروفات»."]])
  ck("ذكر الدليل يُحذف وباقي الجواب يبقى", A.noGuideTalk(a) === b, A.noGuideTalk(a));
(async () => { const good = "KIND: answer\nIDS: e-1\n\nافتح «المصروفات»."; let calls = [];
  const run = async (...rs) => { calls = []; return A.askExpert(async (m) => { calls.push(m); return rs.length ? rs.shift() : null; }, "س", []); };
  let z = await run({ raw: good }); if (z.why || z.tries !== 1 || calls.length !== 1) { console.log("❌ جواب سليم لا يُعاد"); process.exitCode = 1; }
  z = await run({ raw: "افتح «المصروفات»." }, { raw: good }); if (z.why || z.tries !== 2 || calls[1].length !== 3) { console.log("❌ شكل ناقص يُعاد مرة"); process.exitCode = 1; }
  z = await run({ raw: good.replace("المصروفات", "زر وهمي") }, { raw: "بلا شكل" }); if (!z.why || !z.x) { console.log("❌ فشل الثانية يُبقي سبب الرفض"); process.exitCode = 1; }
  z = await run({ raw: "بلا شكل" }); if (z.x) { console.log("❌ لا جواب بلا شكل"); process.exitCode = 1; }
  z = await run(); if (z !== null) { console.log("❌ تعذّر الاتصال"); process.exitCode = 1; } })();
// القائمة والبديل
ck("كل سؤال مقترح مدخل مكتوب", K.SUGGESTED.every((q) => K.exactEntry(q)), K.SUGGESTED.filter((q) => !K.exactEntry(q)).join());
ck("سؤال المستخدم ليس مدخلًا حرفيًّا", K.exactEntry("كيف أعدل مصروف") === null);
ck("بحث الكلمات بديل يعمل", K.searchKB("كيف أسجّل دفعة؟", 3).length > 0);
ck("بداية يوم الرياض", A.riyadhDayStartISO(new Date("2026-11-22T22:00:00Z")) === "2026-11-22T21:00:00.000Z");
ck("قبل منتصف ليل الرياض", A.riyadhDayStartISO(new Date("2026-11-22T20:59:00Z")) === "2026-11-21T21:00:00.000Z");
console.log(fails.length ? `❌ ${fails.length} فشل` : `✅ help-ai: ${n} ✓`);
process.exit(fails.length ? 1 : 0);
