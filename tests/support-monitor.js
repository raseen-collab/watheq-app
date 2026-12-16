// مراقب بوت الدعم (16 ديسمبر 2026) — العدّ، والمعلّق، واستبعاد المحادثات التجريبية، والصمت عند عدم النشاط
const M = require("/tmp/b/support-monitor.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

const now = "2026-12-17T05:00:00.000Z", since = "2026-12-16T05:00:00.000Z";
const th = [
  { id: "a", channel: "telegram", contact: "111", contact_name: "مكتب أ", status: "open", created_at: "2026-12-16T10:00:00Z" },
  { id: "b", channel: "whatsapp", contact: "9665", contact_name: "مكتب ب", status: "waiting_owner", created_at: "2026-12-16T11:00:00Z" },
  { id: "s", channel: "whatsapp", contact: "sim-anon-1", contact_name: "تجربة", status: "waiting_owner", created_at: "2026-12-16T11:00:00Z" },
  { id: "c", channel: "web", contact: "u1", contact_name: "<سكربت>", status: "waiting_owner", created_at: "2026-12-17T04:30:00Z" },
];
const E = (thread_id, type, created_at, detail = null, actor = "system") => ({ thread_id, type, created_at, detail, actor });
const ev = [
  E("a", "received", "2026-12-16T10:00:01Z"), E("a", "review", "2026-12-16T10:00:10Z", { verdict: "revise" }, "reviewer"),
  E("a", "sent", "2026-12-16T10:00:20Z", { author: "agent", chars: 200 }), E("a", "session_end", "2026-12-16T10:05:00Z"),
  E("b", "received", "2026-12-16T11:00:01Z"), E("b", "escalated", "2026-12-16T11:00:10Z", { category: "pricing", summary: "يسأل عن السعر" }, "agent"),
  E("b", "sent", "2026-12-16T11:00:20Z", { author: "agent", chars: 90 }),
  E("b", "received", "2026-12-16T12:00:01Z"), E("b", "sent", "2026-12-16T12:00:20Z", { author: "system", chars: 82, holding: true }),
  E("s", "received", "2026-12-16T11:00:01Z"), E("s", "escalated", "2026-12-16T11:00:10Z", { category: "unknown", summary: "تجربة" }, "agent"),
  E("s", "error", "2026-12-16T11:00:11Z"),
  // c: صُعّد قبل نصف ساعة فقط — لا يُعدّ «ينتظر» بعد
  E("c", "received", "2026-12-17T04:30:01Z"), E("c", "escalated", "2026-12-17T04:30:10Z", { category: "complaint", summary: "غاضب" }, "agent"),
  // حدث قديم قبل النافذة لا يُعدّ
  E("a", "received", "2026-12-10T10:00:00Z"),
];
const s = M.monitorStats(th, ev, since, now);
t("threads = 3 real active", s.threads === 3);
t("inbound excludes sim and old", s.inbound === 4);
t("auto answered", s.autoAnswered === 2);
t("holding counted", s.holding === 1);
t("escalations exclude sim", s.escalations === 2);
t("errors exclude sim", s.errors === 0);
t("revised", s.revised === 1);
t("resolved", s.resolved === 1);
t("waiting: only b (c is too recent, s is sim)", s.waiting.length === 1 && /مكتب ب/.test(s.waiting[0].name) && s.waiting[0].category === "سعر");

const txt = M.monitorText(s, "الخميس 17 ديسمبر");
t("text has counts", txt.includes("<b>3</b>") && txt.includes("رُفعت لك: <b>2</b>"));
t("text lists waiting", txt.includes("ينتظرون ردك") && txt.includes("يسأل عن السعر"));
t("no sim leak", !txt.includes("تجربة"));

// قرار عبيد بعد التصعيد يزيله من «ينتظر»
const s2 = M.monitorStats(th, [...ev, E("b", "decision", "2026-12-16T13:00:00Z", { text: "x" }, "owner")], since, now);
t("decision clears waiting", s2.waiting.length === 0);

// اسم فيه HTML يُهرَّب
const s3 = M.monitorStats(th, ev, since, "2026-12-17T08:00:00.000Z");
const txt3 = M.monitorText(s3, "x");
t("html escaped", txt3.includes("&lt;سكربت&gt;") && !txt3.includes("<سكربت>"));

// لا نشاط ولا معلّق = لا رسالة
t("silent when nothing", M.monitorText(M.monitorStats(th, [], since, now), "x") === null);
t("isSim", M.isSim({ contact: "sim-x" }) && !M.isSim({ contact: "9665" }));

console.log(`support-monitor: ${ok} ✓  ${bad} ✗`);
process.exit(bad ? 1 : 0);
