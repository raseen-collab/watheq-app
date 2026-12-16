/* مكتب الدعم — مسار المعالجة كاملًا بقاعدة وهمية وردود Claude/واتساب/تليجرام وهمية (6 ديسمبر 2026)
   يتحقق: لا يُرسل للعميل ردّ صاغه النموذج إلا بموافقة المراجع · التصعيد · الفويس غير الواضح · سكوت الوكيل حين يرد عبيد بنفسه ·
   قيود الأدوات على حساب المرسل.
   تشغيل: npx esbuild lib/support/pipeline.ts --bundle --format=cjs --platform=node --alias:@=. --external:@sentry/nextjs --outfile=/tmp/b/supportPipeline.js && node tests/support-pipeline.js */
const Module = require("module");
const orig = Module._load;
Module._load = function (r, ...a) { if (r === "@sentry/nextjs") return { captureException() {}, captureMessage() {} }; return orig.call(this, r, ...a); };

// ── قاعدة وهمية بالحد الأدنى من واجهة supabase-js المستعملة ──
function makeDb(seed) {
  const T = JSON.parse(JSON.stringify(seed)); let seq = 1000;
  const match = (row, f) => f.every((fn) => fn(row));
  function q(table) {
    const st = { table, filters: [], order: null, lim: null, op: "select", vals: null, cols: "*", head: false, count: false, ret: false };
    const api = {
      select(cols, o) { if (st.op === "select") { st.cols = cols; if (o?.count) st.count = true; if (o?.head) st.head = true; } else st.ret = true; return api; },
      insert(v) { st.op = "insert"; st.vals = Array.isArray(v) ? v : [v]; return api; },
      update(v) { st.op = "update"; st.vals = v; return api; },
      eq(c, v) { st.filters.push((r) => String(r[c]) === String(v)); return api; },
      neq(c, v) { st.filters.push((r) => String(r[c]) !== String(v)); return api; },
      gt(c, v) { st.filters.push((r) => r[c] > v); return api; },
      gte(c, v) { st.filters.push((r) => r[c] >= v); return api; },
      lt(c, v) { st.filters.push((r) => r[c] < v); return api; },
      in(c, vs) { st.filters.push((r) => vs.map(String).includes(String(r[c]))); return api; },
      is(c, v) { st.filters.push((r) => (r[c] ?? null) === v); return api; },
      not(c, op, v) { st.filters.push((r) => (r[c] ?? null) !== v); return api; },
      or(expr) {
        const parts = expr.split(",").map((p) => p.trim());
        st.filters.push((r) => parts.some((p) => {
          const m = p.match(/^(\w+)\.(is|lt|ilike)\.(.*)$/); if (!m) return false;
          const [, c, op, v] = m;
          if (op === "is") return (r[c] ?? null) === null;
          if (op === "lt") return r[c] != null && r[c] < v;
          if (op === "ilike") return String(r[c] ?? "").toLowerCase().includes(v.replace(/%/g, "").toLowerCase());
        }));
        return api;
      },
      order(c, o) { st.order = [c, o?.ascending !== false]; return api; },
      limit(n) { st.lim = n; return api; },
      maybeSingle() { return run().then((r) => ({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data })); },
      single() { return api.maybeSingle(); },
      then(res, rej) { return run().then(res, rej); },
    };
    async function run() {
      T[table] = T[table] || [];
      if (st.op === "insert") {
        const out = [];
        for (const v of st.vals) {
          if (table === "support_messages" && v.provider_msg_id && T[table].some((r) => r.provider_msg_id === v.provider_msg_id)) return { data: null, error: { message: "duplicate" } };
          const row = { id: v.id || (table === "support_events" ? ++seq : `id-${++seq}`), created_at: new Date(Date.now() + seq).toISOString(), ...v };
          T[table].push(row); out.push(row);
        }
        return { data: out, error: null };
      }
      let rows = T[table].filter((r) => match(r, st.filters));
      if (st.op === "update") { rows.forEach((r) => Object.assign(r, st.vals)); return { data: st.ret ? rows : null, error: null }; }
      if (st.order) { const [c, asc] = st.order; rows = rows.slice().sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
      if (st.lim != null) rows = rows.slice(0, st.lim);
      return { data: st.head ? null : rows, count: rows.length, error: null };
    }
    return api;
  }
  return { from: q, T };
}

// ── fetch وهمي: Claude (سيناريو) + واتساب + تليجرام ──
let claudeScript = [], sent = [], tg = [], claudeCalls = [], tgKb = [], tgBiz = [];
global.fetch = async (url, init) => {
  const u = String(url);
  const body = init?.body && typeof init.body === "string" ? JSON.parse(init.body) : {};
  if (u.includes("api.anthropic.com")) {
    claudeCalls.push({ model: body.model, tools: !!body.tools, toolNames: (body.tools || []).map((x) => x.name), msgs: body.messages });
    const next = claudeScript.shift();
    if (!next) throw new Error("لا رد Claude متبقٍ في السيناريو");
    return { ok: true, json: async () => next(body) };
  }
  if (u.includes("graph.facebook.com")) { sent.push(body.text?.body); return { ok: true, json: async () => ({ messages: [{ id: `wamid.${sent.length}` }] }) }; }
  if (u.includes("api.telegram.org") && body.business_connection_id) { tgBiz.push(body); return { ok: true, json: async () => ({ ok: true, result: { message_id: 700 + tgBiz.length } }) }; }
  if (u.includes("api.telegram.org")) { tg.push(body.text); tgKb.push(body.reply_markup || null); return { ok: true, json: async () => ({ ok: true, result: { message_id: 500 + tg.length } }) }; }
  throw new Error("fetch غير متوقع: " + u);
};
process.env.ANTHROPIC_API_KEY = "x"; process.env.WHATSAPP_TOKEN = "x"; process.env.WHATSAPP_PHONE_NUMBER_ID = "1"; process.env.TELEGRAM_BOT_TOKEN = "x"; process.env.ADMIN_TELEGRAM_CHAT_ID = "99";

const P = require("/tmp/b/supportPipeline.js");
const text = (t) => () => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const tool = (name, input) => () => ({ content: [{ type: "tool_use", id: "tu1", name, input }], stop_reason: "tool_use" });
const review = (v, notes = "") => text(JSON.stringify({ verdict: v, problems: v === "approve" ? [] : ["مشكلة"], notes }));

const seed = () => ({
  profiles: [{ id: "u1", billing_phone: "0551112222", org_name: "مكتب الاختبار", plan: "full", subscribed_until: "2027-01-01T00:00:00Z" }, { id: "u2", billing_phone: "0553334444", org_name: "مكتب آخر" }],
  properties: [{ id: "p1", user_id: "u1", name: "عمارة أ", grace_days: 3 }, { id: "p2", user_id: "u2", name: "عمارة غيره" }],
  tenants: [
    { id: "t1", property_id: "p1", unit: "101", name: "سعد", rent_amount: 3000, payment_frequency: "monthly", contract_start: "2026-09-01", contract_periods: 12, paid_periods: 1, calendar: "gregorian", status: "active" },
    { id: "t2", property_id: "p2", unit: "101", name: "سعد الآخر", rent_amount: 5000, payment_frequency: "monthly", contract_start: "2026-01-01", contract_periods: 12, paid_periods: 0, calendar: "gregorian", status: "active" },
  ],
  payments: [{ id: "pay1", tenant_id: "t1", paid_on: "2026-09-01", amount: 3000, method: "cash", receipt_no: "RC-00001", created_at: "2026-09-01T10:00:00Z" }],
  support_threads: [{ id: "th1", channel: "whatsapp", contact: "966551112222", contact_name: "أبو سعد", user_id: "u1", status: "open" }],
  support_messages: [], support_events: [], problem_reports: [], team_members: [],
});
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const inbound = (db, body, extra = {}) => db.T.support_messages.push({ id: `m${db.T.support_messages.length + 1}`, thread_id: "th1", direction: "in", kind: "text", body, author: "customer", created_at: new Date().toISOString(), ...extra });
const reset = () => { claudeScript = []; sent = []; tg = []; claudeCalls = []; tgKb = []; tgBiz = []; };

(async () => {
  // 1) سؤال استخدام: أداة ← مسودة ← موافقة ← إرسال
  { reset(); const db = makeDb(seed()); inbound(db, "كم متأخر على سعد؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("سعد في عمارة أ عليه دفعات متأخرة."), review("approve")];
    await P.processThread(db, "th1");
    t("1 sent after approve", sent.length === 1 && /سعد/.test(sent[0]));
    t("1 reviewer is opus", claudeCalls[2].model === "claude-opus-5-5" && claudeCalls[0].model === "claude-sonnet-5-5");
    const toolRes = JSON.stringify(claudeCalls[1].msgs);
    t("1 tool scoped to own account", toolRes.includes("عمارة أ") && !toolRes.includes("سعد الآخر") && !toolRes.includes("عمارة غيره"));
    t("1 inbound marked processed", db.T.support_messages.filter((m) => m.direction === "in").every((m) => m.processed_at));
    t("1 lock released", db.T.support_threads[0].processing_until === null);
  }
  // 2) المراجع يرفض ثم يوافق على التعديل
  { reset(); const db = makeDb(seed()); inbound(db, "كيف أطلع كشف المالك؟");
    claudeScript = [text("اضغط زر التقارير الذهبي."), review("revise", "الزر غير موجود في الدليل"), text("من «أدوات» اختر «تقرير المالك»."), review("approve")];
    await P.processThread(db, "th1");
    t("2 only revised draft sent", sent.length === 1 && /تقرير المالك/.test(sent[0]) && !/الذهبي/.test(sent[0]));
    t("2 reviewer notes passed to agent", JSON.stringify(claudeCalls[2].msgs).includes("الزر غير موجود"));
  }
  // 3) المراجع يرفض 3 مرات ← لا يُرسل نص النموذج: تصعيد لعبيد + رد انتظار ثابت
  { reset(); const db = makeDb(seed()); inbound(db, "ليش الحساب غلط؟");
    claudeScript = [text("م1"), review("revise", "x"), text("م2"), review("revise", "y"), text("م3"), review("revise", "z")];
    await P.processThread(db, "th1");
    t("3 no model text sent", sent.length === 1 && /استلمنا رسالتك/.test(sent[0]) && !sent.includes("م3"));
    t("3 owner alerted with draft", tg.length === 1 && /يحتاج قرارك/.test(tg[0]) && /م3/.test(tg[0]));
    t("3 thread waiting owner", db.T.support_threads[0].status === "waiting_owner");
    t("3 escalation linked to telegram msg", db.T.support_events.some((e) => e.type === "escalated" && e.tg_message_id === 501));
  }
  // 4) سؤال سعر ← الوكيل يصعّد ← رد مراجَع للعميل + تليجرام لعبيد
  { reset(); const db = makeDb(seed()); inbound(db, "كم سعر الاشتراك السنوي؟");
    claudeScript = [tool("escalate_to_owner", { category: "pricing", summary: "يسأل عن السعر", question_for_owner: "كم نعطيه؟" }), text("وصل طلبك لعبيد وبيرد عليك."), review("approve")];
    await P.processThread(db, "th1");
    t("4 owner got question", tg.length === 1 && /كم نعطيه/.test(tg[0]));
    t("4 customer told", sent.length === 1 && /عبيد/.test(sent[0]));
  }
  // 5) قرار عبيد يعود للعميل بعد المراجعة
  { reset(); const db = makeDb(seed()); db.T.support_threads[0].status = "waiting_owner";
    claudeScript = [text("أبشر، عبيد يقول السعر الحالي حسب الصفحة الرسمية."), review("approve")];
    await P.processThread(db, "th1", { ownerInstruction: "قل له يشوف صفحة الأسعار" });
    t("5 owner decision in prompt", JSON.stringify(claudeCalls[0].msgs).includes("[قرار عبيد] قل له يشوف صفحة الأسعار"));
    t("5 sent", sent.length === 1);
  }
  // 6) فويس غير واضح ← طلب كتابة بلا أي استدعاء للنموذج
  { reset(); const db = makeDb(seed()); inbound(db, "اه", { kind: "voice", stt_confidence: 0.2 });
    await P.processThread(db, "th1");
    t("6 ask to write", sent.length === 1 && /تكتب/.test(sent[0]) && claudeCalls.length === 0);
  }
  // 7) فويس واضح ← يُعالج كنص
  { reset(); const db = makeDb(seed()); inbound(db, "ابغا اعرف كيف اسجل دفعة جزئية", { kind: "voice", stt_confidence: 0.9 });
    claudeScript = [text("من زر «تسجيل دفعة» اكتب المبلغ."), review("approve")];
    await P.processThread(db, "th1");
    t("7 voice answered", sent.length === 1 && JSON.stringify(claudeCalls[0].msgs).includes("فويس محوَّل لنص"));
  }
  // 8) عبيد يرد بنفسه من التطبيق ← الوكيل يسكت
  { reset(); const db = makeDb(seed()); db.T.support_threads[0].owner_active_until = new Date(Date.now() + 3600e3).toISOString(); inbound(db, "تمام شكرًا");
    await P.processThread(db, "th1");
    t("8 silent while owner active", sent.length === 0 && claudeCalls.length === 0);
    t("8 still marked processed", db.T.support_messages.every((m) => m.processed_at));
  }
  // 9) رقم غير مسجّل ← الأدوات لا تعطي بيانات
  { reset(); const db = makeDb(seed()); db.T.support_threads[0].user_id = null; inbound(db, "كم متأخر على سعد؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("ممكن تراسلنا من رقمك المسجل؟"), review("approve")];
    await P.processThread(db, "th1");
    const res = JSON.stringify(claudeCalls[1].msgs);
    t("9 unknown number gets no data", res.includes("found") && !res.includes("عمارة أ"));
  }
  // 10) عقد من حساب آخر عبر tenant_payments ← مرفوض
  { reset(); const db = makeDb(seed()); inbound(db, "دفعات العقد t2");
    claudeScript = [tool("tenant_payments", { tenant_id: "t2" }), text("ما لقيت هذا العقد في حسابك."), review("approve")];
    await P.processThread(db, "th1");
    t("10 cross-account blocked", JSON.stringify(claudeCalls[1].msgs).includes("ليس في حساب المرسل"));
  }
  // 11) معالج آخر يعمل ← لا تكرار
  { reset(); const db = makeDb(seed()); db.T.support_threads[0].processing_until = new Date(Date.now() + 60e3).toISOString(); inbound(db, "؟");
    await P.processThread(db, "th1");
    t("11 locked → skipped", claudeCalls.length === 0 && sent.length === 0);
  }
  // 12) وضع التجربة: لا واتساب ولا تليجرام
  { reset(); const db = makeDb(seed()); inbound(db, "سعر؟"); const sim = { out: [] };
    claudeScript = [tool("escalate_to_owner", { category: "pricing", summary: "s", question_for_owner: "q" }), text("وصل طلبك."), review("approve")];
    await P.processThread(db, "th1", { sim });
    t("12 sim no external sends", sent.length === 0 && tg.length === 0 && sim.out.some((o) => o.type === "escalated") && sim.out.some((o) => o.type === "sent"));
  }
  // 13) بلاغ خلل: المراجع يرفض النص (فيه اسم) ثم يوافق ← لا GitHub بلا رمز: تنبيه لعبيد
  { reset(); const db = makeDb(seed()); inbound(db, "زر البحث ما يشتغل");
    claudeScript = [
      tool("report_bug", { title: "البحث لا يعمل لسعد", what_happened: "x", expected: "y", risk: "low" }), text(JSON.stringify({ verdict: "revise", risk: "low", problems: ["اسم عميل"], notes: "احذف الاسم" })),
      tool("report_bug", { title: "البحث لا يعمل", what_happened: "x", expected: "y", risk: "low" }), text(JSON.stringify({ verdict: "approve", risk: "low", problems: [], notes: "" })),
      text("وصلت المشكلة للفريق التقني وبنبلغك أول ما تنحل."), review("approve")];
    await P.processThread(db, "th1");
    t("13 bug report gated by reviewer", db.T.support_events.filter((e) => e.type === "bug_review").length === 2);
    t("13 no token → owner told", tg.some((x) => /بلاغ خلل/.test(x)));
    t("13 customer told", sent.length === 1 && /التقني/.test(sent[0]));
  }
  // 14) (v130) قناة الموقع: الرد يُحفظ للعرض داخل وثيق — لا واتساب
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "web", contact: "u1", contact_name: "أبو سعد", user_id: "u1", status: "open" }; sd.push_subscriptions = [];
    const db = makeDb(sd); inbound(db, "كم متأخر على سعد؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("سعد عليه دفعات متأخرة — افتح «ليش هذا المبلغ؟»."), review("approve")];
    await P.processThread(db, "th1");
    t("14 web: no whatsapp send", sent.length === 0);
    t("14 web: reply stored for the page", db.T.support_messages.some((m) => m.direction === "out" && /ليش هذا المبلغ/.test(m.body)));
    t("14 web: tool scoped + explains amount", (() => { const r = JSON.stringify(claudeCalls[1].msgs); return r.includes("عمارة أ") && !r.includes("سعد الآخر") && r.includes("why_amount"); })());
  }
  // 15) (v130) موظف بصلاحية محدودة من الموقع: لا بيانات حساب
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "web", contact: "m9", contact_name: "موظف", user_id: null, status: "open" };
    const db = makeDb(sd); inbound(db, "كم متأخر على سعد؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("افتح «ليش هذا المبلغ؟» تحت مبلغ الوحدة."), review("approve")];
    await P.processThread(db, "th1");
    const r = JSON.stringify(claudeCalls[1].msgs);
    t("15 limited member: no data", !r.includes("عمارة أ") && r.includes("صلاحيته على عقارات محددة"));
  }
  // 16) (v130) تصعيد من الموقع: لا يظهر معرّف الحساب كرقم جوال
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "web", contact: "u1", contact_name: "أبو سعد", user_id: "u1", status: "open" }; sd.push_subscriptions = [];
    const db = makeDb(sd); inbound(db, "كم سعر الاشتراك؟");
    claudeScript = [tool("escalate_to_owner", { category: "pricing", summary: "سعر", question_for_owner: "كم؟" }), text("وصل طلبك لعبيد."), review("approve")];
    await P.processThread(db, "th1");
    t("16 escalation says from site", tg.length === 1 && /من داخل الموقع/.test(tg[0]) && !/· u1 ·/.test(tg[0]));
    t("16 web reply stored, no whatsapp", sent.length === 0 && db.T.support_messages.some((m) => m.direction === "out"));
  }
  // 17) (v130) قناة تليجرام: الرد عبر البوت نفسه (نص مهرَّب + زر الإنهاء) — لا واتساب
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram", contact: "777", contact_name: "مكتب الاختبار", user_id: "u1", status: "open" };
    const db = makeDb(sd); inbound(db, "كم متأخر على سعد؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("سعد عليه <دفعتان> — افتح «ليش هذا المبلغ؟»."), review("approve")];
    await P.processThread(db, "th1");
    t("17 telegram: no whatsapp", sent.length === 0);
    t("17 telegram: reply via bot, escaped", tg.length === 1 && tg[0].includes("&lt;دفعتان&gt;") && !tg[0].includes("<دفعتان>"));
    t("17 telegram: end button", JSON.stringify(tgKb[0] || {}).includes("cs:end"));
    t("17 telegram: stored with provider id", db.T.support_messages.some((m) => m.direction === "out" && /^tg\.777\./.test(m.provider_msg_id || "")));
    t("17 telegram: scoped to own account", (() => { const r = JSON.stringify(claudeCalls[1].msgs); return r.includes("عمارة أ") && !r.includes("سعد الآخر"); })());
  }
  // 18) (v130) تليجرام غير مربوط: لا بيانات حساب، وإرشاد للربط
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram", contact: "888", contact_name: "زائر", user_id: null, status: "open" };
    const db = makeDb(sd); inbound(db, "كم متأخر على سعد؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("اربط البوت من الإعدادات."), review("approve")];
    await P.processThread(db, "th1");
    const r = JSON.stringify(claudeCalls[1].msgs);
    t("18 unlinked telegram: no data + link hint", !r.includes("عمارة أ") && r.includes("بوت تليجرام"));
  }
  // 19) (v130) تصعيد من تليجرام: يذكر القناة، ورد العميل عبر البوت
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram", contact: "777", contact_name: "مكتب الاختبار", user_id: "u1", status: "open" };
    const db = makeDb(sd); inbound(db, "كم سعر الاشتراك؟");
    claudeScript = [tool("escalate_to_owner", { category: "pricing", summary: "سعر", question_for_owner: "كم؟" }), text("وصل طلبك لعبيد."), review("approve")];
    await P.processThread(db, "th1");
    t("19 escalation names telegram", tg.some((x) => /يحتاج قرارك|كم؟/.test(x) && /تليجرام/.test(x)));
    t("19 customer reply via bot", tg.some((x) => /وصل طلبك/.test(x)) && sent.length === 0);
  }
  // 20) (v130) حساب عبيد الشخصي: رسالة ليست عن وثيق ← سكوت تام (لا مراجع ولا رد ولا رد انتظار)
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram_biz", contact: "321", contact_name: "صديق", user_id: null, status: "open", business_connection_id: "bc1" };
    const db = makeDb(sd); inbound(db, "هلا عبيد متى نطلع العشاء؟");
    claudeScript = [tool("not_watheq", { reason: "شخصية" })];
    await P.processThread(db, "th1");
    t("20 biz personal: silent", tg.length === 0 && sent.length === 0 && claudeCalls.length === 1);
    t("20 biz personal: tool offered", claudeCalls[0].toolNames.includes("not_watheq"));
    t("20 biz personal: channel note", JSON.stringify(claudeCalls[0].msgs).includes("حساب تليجرام الشخصي لعبيد"));
    t("20 biz personal: processed + logged", db.T.support_messages.every((m) => m.direction !== "in" || m.processed_at) && db.T.support_events.some((e) => e.type === "silent"));
  }
  // 21) (v130) حساب عبيد الشخصي: سؤال عن وثيق ← رد عبر اتصال الأعمال
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram_biz", contact: "321", contact_name: "مكتب الاختبار", user_id: "u1", status: "open", business_connection_id: "bc1" };
    const db = makeDb(sd); inbound(db, "كم متأخر على سعد في وثيق؟");
    claudeScript = [tool("find_tenants", { query: "سعد" }), text("سعد عليه دفعات متأخرة."), review("approve")];
    await P.processThread(db, "th1");
    t("21 biz: reply via business connection", tgBiz.length === 1 && tgBiz[0].business_connection_id === "bc1" && String(tgBiz[0].chat_id) === "321" && !tgBiz[0].parse_mode);
    t("21 biz: scoped to sender office", (() => { const r = JSON.stringify(claudeCalls[1].msgs); return r.includes("عمارة أ") && !r.includes("سعد الآخر"); })());
  }
  // 22) (v130) عبيد رد بنفسه في المحادثة ← الموظف يسكت
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram_biz", contact: "321", contact_name: "x", user_id: null, status: "open", business_connection_id: "bc1", owner_active_until: new Date(Date.now() + 3600e3).toISOString() };
    const db = makeDb(sd); inbound(db, "طيب شكرًا");
    await P.processThread(db, "th1");
    t("22 biz: silent while owner active", claudeCalls.length === 0 && tgBiz.length === 0);
  }
  // 23) (v130) عطل النموذج في الحساب الشخصي ← لا رد انتظار للعميل (قد لا تكون عن وثيق)
  { reset(); const sd = seed(); sd.support_threads[0] = { id: "th1", channel: "telegram_biz", contact: "321", contact_name: "x", user_id: null, status: "open", business_connection_id: "bc1" };
    const db = makeDb(sd); inbound(db, "سؤال");
    claudeScript = [];
    await P.processThread(db, "th1");
    t("23 biz error: no holding reply", tgBiz.length === 0 && tg.some((x) => /خطأ أثناء معالجة/.test(x)));
  }
  // 24) (v130) قناة واتساب لا ترى not_watheq
  { reset(); const db = makeDb(seed()); inbound(db, "كيف أسجل دفعة؟");
    claudeScript = [text("من «تسجيل دفعة»."), review("approve")];
    await P.processThread(db, "th1");
    t("24 not_watheq hidden elsewhere", claudeCalls[0].toolNames.length > 0 && !claudeCalls[0].toolNames.includes("not_watheq"));
  }
  // 25) (16 ديسمبر) «مين المتأخرين؟» ← late_tenants: متأخرو حساب المرسل فقط بحكم اللوحة نفسه
  { reset(); const db = makeDb(seed()); inbound(db, "مين المتأخرين عندي؟");
    claudeScript = [tool("late_tenants", {}), text("سعد في عمارة أ متأخر."), review("approve")];
    await P.processThread(db, "th1");
    const res = JSON.stringify(claudeCalls[1].msgs);
    t("25 late list has own late tenant", res.includes("سعد") && res.includes("عمارة أ") && res.includes("amount_due"));
    t("25 late list excludes other account", !res.includes("سعد الآخر") && !res.includes("عمارة غيره"));
    t("25 sent", sent.length === 1);
  }
  // 26) late_tenants لعقار غير موجود في حساب المرسل ← لا شيء
  { reset(); const db = makeDb(seed()); inbound(db, "متأخرين عمارة غيره");
    claudeScript = [tool("late_tenants", { property: "عمارة غيره" }), text("ما لقيت العقار."), review("approve")];
    await P.processThread(db, "th1");
    t("26 other account property not found", JSON.stringify(claudeCalls[1].msgs).includes("لا عقار باسم"));
  }
  // 27) سقف الأدوات: 14 استعلامًا في جولة واحدة ← بعد 12 يُطلب الرد بما عنده
  { reset(); const db = makeDb(seed()); inbound(db, "مين المتأخرين؟");
    const many = () => ({ content: Array.from({ length: 14 }, (_, i) => ({ type: "tool_use", id: `tu${i}`, name: "find_tenants", input: { query: String(i) } })), stop_reason: "tool_use" });
    claudeScript = [many, text("أرسل لي اسم العقار."), review("approve")];
    await P.processThread(db, "th1");
    const res = JSON.stringify(claudeCalls[1].msgs);
    t("27 tool cap message after 12", (res.match(/تجاوزت حد الاستعلامات/g) || []).length === 2);
    t("27 still replies", sent.length === 1);
  }
  // 28) محادثة فيها رد سابق ← الرسالة الجديدة معلَّمة «أجب عنها هي فقط»
  { reset(); const db = makeDb(seed()); inbound(db, "كيف أعدل سند صرف", { processed_at: "2026-12-16T10:00:05Z", created_at: "2026-12-16T10:00:00Z" });
    db.T.support_messages.push({ id: "o1", thread_id: "th1", direction: "out", kind: "text", body: "رفعت سؤالك لعبيد.", author: "agent", created_at: "2026-12-16T10:00:10Z" });
    inbound(db, "كم موظف أقدر أضيف؟", { created_at: "2026-12-16T10:05:00Z" });
    claudeScript = [text("ما فيه حد."), review("approve")];
    await P.processThread(db, "th1");
    const last = claudeCalls[0].msgs[claudeCalls[0].msgs.length - 1];
    t("28 newest message marked", /أجب عنها هي فقط/.test(JSON.stringify(last)) && /كم موظف/.test(JSON.stringify(last)));
    t("28 old question not marked", !/أجب عنها هي فقط[^"]*كيف أعدل/.test(JSON.stringify(claudeCalls[0].msgs)));
  }
  // 29) تليجرام: **عريض** يصل <b>عريض</b> لا نجومًا
  { reset(); const db = makeDb(seed()); db.T.support_threads[0].channel = "telegram"; db.T.support_threads[0].contact = "777"; inbound(db, "كيف أسجل دفعة؟");
    claudeScript = [text("**الخطوات:**\n1. «💰 تسجيل دفعة»"), review("approve")];
    await P.processThread(db, "th1");
    t("29 telegram bold html", tg.some((x) => String(x).includes("<b>الخطوات:</b>")) && !tg.some((x) => String(x).includes("**")));
    t("29 stored plain", db.T.support_messages.some((m) => m.direction === "out" && m.body.startsWith("الخطوات:")));
  }
  console.log(`support-pipeline: ${ok} ✓  ${bad} ✗`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
