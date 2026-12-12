/* الدعم الفني على تليجرام (v130، 13 ديسمبر 2026) — جلسة الدعم في البوت:
   «🛟» يفتح جلسة · النص داخلها يذهب للدعم (لا لبحث المستأجرين) · «انحلّت» تغلقها ·
   تكرار نفس تحديث تليجرام لا يُكرَّر · غير المربوط بلا حساب · حدّ الرسائل.
   تشغيل: (bundle من test-all) node tests/support-telegram.js */
const Module = require("module");
const orig = Module._load;
Module._load = function (r, ...a) { if (r === "@sentry/nextjs") return { captureException() {}, captureMessage() {} }; return orig.call(this, r, ...a); };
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
          if (table === "support_messages" && v.provider_msg_id && T[table].some((r) => r.provider_msg_id === v.provider_msg_id)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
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


let tg = [];
global.fetch = async (url, init) => {
  const u = String(url); const body = init?.body && typeof init.body === "string" ? JSON.parse(init.body) : {};
  if (u.includes("api.telegram.org")) { tg.push({ m: u.split("/").pop(), text: body.text, kb: body.reply_markup }); return { ok: true, json: async () => ({ ok: true, result: { message_id: 900 + tg.length } }) }; }
  throw new Error("fetch غير متوقع: " + u);
};
process.env.TELEGRAM_BOT_TOKEN = "x"; process.env.ADMIN_TELEGRAM_CHAT_ID = "99"; process.env.SUPPORT_MODE = "off";
const C = require("/tmp/b/supportTg.js");
let ok = 0, bad = 0;
const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
const owner = { chatId: "777", officeId: "u1", name: "مكتب الاختبار" };
const guest = { chatId: "888", officeId: null, name: "زائر" };
const bgs = []; const bg = (p) => bgs.push(p);

(async () => {
  const db = makeDb({ support_threads: [], support_messages: [], support_events: [] });
  t("1 no session at start", !(await C.inSupportSession(db, "777")));
  t("2 support words", C.SUPPORT_WORDS.test("دعم") && C.SUPPORT_WORDS.test("/support") && C.SUPPORT_WORDS.test("الدعم الفني") && !C.SUPPORT_WORDS.test("سعد"));

  await C.startSupport(db, owner);
  t("3 session opened", await C.inSupportSession(db, "777"));
  t("3 thread linked to office", db.T.support_threads.length === 1 && db.T.support_threads[0].channel === "telegram" && db.T.support_threads[0].user_id === "u1");
  t("3 prompt sent with cancel", tg[0]?.text.includes("الدعم الفني") && JSON.stringify(tg[0].kb).includes("cs:end"));

  tg = [];
  await C.supportInbound(db, owner, "ليش المتأخر 1,250 وهو عليه 850؟", "tgin.777.5", bg);
  t("4 inbound stored", db.T.support_messages.filter((m) => m.direction === "in").length === 1);
  t("4 mode off → owner alerted + ack", tg.some((x) => x.text.includes("سؤال دعم من تليجرام")) && tg.some((x) => x.text.includes("وصلت رسالتك")));
  await C.supportInbound(db, owner, "ليش المتأخر 1,250 وهو عليه 850؟", "tgin.777.5", bg);
  t("5 telegram retry not duplicated", db.T.support_messages.filter((m) => m.direction === "in").length === 1);

  tg = [];
  await C.supportCallback(db, { id: "q1", data: "cs:end" }, owner);
  t("6 end closes session", !(await C.inSupportSession(db, "777")));
  t("6 owner back to menu", tg.some((x) => x.text?.includes("رجعنا للقائمة")) && JSON.stringify(tg.find((x) => x.m === "sendMessage")?.kb || {}).includes("cmd:today"));

  await C.supportCallback(db, { id: "q2", data: "cs:more" }, owner);
  t("7 more reopens", await C.inSupportSession(db, "777"));

  tg = [];
  await C.startSupport(db, guest);
  t("8 guest thread without office", db.T.support_threads.find((x) => x.contact === "888")?.user_id === null);
  t("8 guest told to link", tg.some((x) => x.text?.includes("غير مربوط")));

  /* أصبح مربوطًا لاحقًا: المحادثة نفسها تُربط بحسابه */
  await C.startSupport(db, { ...guest, officeId: "u2" });
  t("9 relink updates office", db.T.support_threads.find((x) => x.contact === "888")?.user_id === "u2");

  /* انتهاء المهلة */
  db.T.support_threads.find((x) => x.contact === "888").session_until = new Date(Date.now() - 1000).toISOString();
  t("10 expired session", !(await C.inSupportSession(db, "888")));

  /* حدّ الرسائل */
  tg = []; const g2 = { chatId: "555", officeId: null, name: "x" };
  for (let i = 0; i < 13; i++) await C.supportInbound(db, g2, "سؤال رقم " + i, "tgin.555." + i, bg);
  t("11 rate limit", db.T.support_messages.filter((m) => m.thread_id === db.T.support_threads.find((x) => x.contact === "555")?.id).length === 12 && tg.some((x) => x.text?.includes("رسائل كثيرة")));

  /* رسالة فارغة */
  tg = []; await C.supportInbound(db, { chatId: "444", officeId: null, name: "y" }, " ", null, bg);
  t("12 empty asks text", tg.some((x) => x.text?.includes("رسالة نصية")));

  console.log(`support-telegram: ${ok} ✓  ${bad} ✗`);
  process.exit(bad ? 1 : 0);
})();
