/* مكتب الدعم — الدوال الخالصة (6 ديسمبر 2026)
   تشغيل: npx esbuild lib/support/core.ts --bundle --format=cjs --platform=node --alias:@=. --outfile=/tmp/b/supportCore.js && node tests/support-core.js */
const { normalizePhone, sttConfidence, voiceUnclear, parseReview, scrubPublic, ownerOnlyFiles, toTurns, formatForChannel } = require("/tmp/b/supportCore.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

// الجوال
for (const [i, o] of [["0550165210", "966550165210"], ["550165210", "966550165210"], ["+966 55 016 5210", "966550165210"], ["00966550165210", "966550165210"], ["9660550165210", "966550165210"], ["٠٥٥٠١٦٥٢١٠", "966550165210"], ["966550165210", "966550165210"]])
  t(`phone ${i}`, normalizePhone(i) === o);
t("phone empty", normalizePhone(null) === "");

// ثقة الفويس
t("conf empty words = 0", sttConfidence([], 0.99) === 0);
t("conf clear", sttConfidence([{ type: "word", logprob: -0.05 }, { type: "spacing" }, { type: "word", logprob: -0.1 }], 0.98) > 0.9);
t("conf noisy", sttConfidence([{ type: "word", logprob: -2.5 }, { type: "word", logprob: -1.8 }], 0.9) < 0.3);
t("conf capped by language prob", sttConfidence([{ type: "word", logprob: 0 }], 0.4) === 0.4);
t("unclear short", voiceUnclear("اه", 0.95));
t("unclear low conf", voiceUnclear("ابغا اسجل دفعه للمستاجر", 0.3));
t("clear", !voiceUnclear("ابغا اسجل دفعة للمستأجر في شقة ٣", 0.85));
t("audio tags ignored", voiceUnclear("(ضحك) (موسيقى)", 0.9));

// حكم المراجع: أي شيء غير مفهوم = تصعيد لا موافقة
t("review approve", parseReview('{"verdict":"approve","problems":[],"notes":""}').verdict === "approve");
t("review wrapped", parseReview('هذا حكمي:\n{"verdict":"revise","problems":["رقم غير مدعوم"],"notes":"احذف المبلغ"}').verdict === "revise");
t("review garbage → escalate", parseReview("موافق").verdict === "escalate");
t("review bad verdict → escalate", parseReview('{"verdict":"ok"}').verdict === "escalate");
t("review empty → escalate", parseReview("").verdict === "escalate");

// ردّ مراجع مقطوع (16 ديسمبر): الحكم يُؤخذ إن كان revise/escalate، والموافقة لا تُستنتج من نص مقطوع
const cut = parseReview('{"verdict":"revise","problems":["مسار «الإعدادات» غير مذكور في نتائج الأدوات","زر «+ رمز دعو');
t("review truncated revise salvaged", cut.verdict === "revise" && cut.problems.length >= 1 && /الإعدادات/.test(cut.notes));
t("review truncated approve → escalate", parseReview('{"verdict":"approve","problems":["').verdict === "escalate");

// تنسيق الرد حسب القناة
const md = "نعم.\n\n**الخطوات:**\n1. من «الإعدادات» ← «👥 الفريق».\n- ملاحظة <مهمة> & أخرى\n## عنوان";
const tg = formatForChannel(md, "telegram");
t("tg bold → <b>", tg.wire.includes("<b>الخطوات:</b>") && !tg.wire.includes("**"));
t("tg escapes html", tg.wire.includes("&lt;مهمة&gt; &amp;") && !tg.wire.includes("<مهمة>"));
t("tg stored text plain", !tg.text.includes("**") && !tg.text.includes("<b>") && tg.text.includes("• ملاحظة"));
t("heading stripped", !tg.text.includes("#") && tg.text.includes("عنوان"));
const wa = formatForChannel(md, "whatsapp");
t("wa bold → *x*", wa.wire.includes("*الخطوات:*") && !wa.wire.includes("**"));
const web = formatForChannel(md, "web");
t("web plain", web.wire === web.text && !web.wire.includes("*"));
t("plain text unchanged", formatForChannel("استلمنا رسالتك 🌷", "telegram").wire === "استلمنا رسالتك 🌷");
t("numbered list kept", formatForChannel("1. أول\n2. ثاني", "whatsapp").wire === "1. أول\n2. ثاني");

// تنظيف نص البلاغ العام
const sc = scrubPublic("العميل 0551234567 بريده a.b@x.com وجواله +966551234567 وهويته 1012345678");
t("scrub phone", !/055123|966551/.test(sc));
t("scrub email", !/a\.b@x\.com/.test(sc));
t("scrub id", !/1012345678/.test(sc));

// ملفات تحتاج إذن عبيد
t("money files", ownerOnlyFiles(["lib/contracts.ts", "schema-v110-x.sql", "lib/pricing.ts", "components/PropertyView.tsx"]).length === 3);
t("ui file auto", ownerOnlyFiles(["components/PortfolioView.tsx", "lib/friendlyError.ts", "tests/x.js", "scripts/test-all.sh"]).length === 0);
t("workflows/scripts protected", ownerOnlyFiles([".github/workflows/support-merge.yml", "scripts/support-risk.mjs", "lib/support/owner-only.json", "package.json"]).length === 4);
t("support system protected", ownerOnlyFiles(["app/api/support/whatsapp/route.ts", "app/api/telegram/webhook/route.ts"]).length === 2);

// المحادثة → أدوار متناوبة تبدأ بالعميل
const turns = toTurns([
  { direction: "out", author: "owner", body: "السلام عليكم، معك عبيد من وثيق" },
  { direction: "in", body: "هلا" }, { direction: "in", kind: "voice", body: "ابغا اعرف كيف اطلع كشف" },
  { direction: "out", author: "agent", body: "أبشر" }, { direction: "out", author: "owner", body: "وأنا معك" },
  { direction: "in", body: "" },
]);
t("turns start with user", turns[0].role === "user");
t("turns merged", turns.length === 2 && /فويس/.test(turns[0].content) && /عبيد صاحب وثيق/.test(turns[1].content));

// نفس قائمة الحماية في السكربت والـJSON (السكربت يقرأ الـJSON نفسه)
const fs = require("fs");
t("risk script reads json", /owner-only\.json/.test(fs.readFileSync("scripts/support-risk.mjs", "utf8")));

console.log(`support-core: ${ok} ✓  ${bad} ✗`);
process.exit(bad ? 1 : 0);
