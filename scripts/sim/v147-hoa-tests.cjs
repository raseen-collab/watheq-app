const { Client } = require("pg");
let ok = 0, bad = 0; const T = (n, c, x) => { if (c) { ok++; console.log("✓", n); } else { bad++; console.log("✗", n, x ?? ""); } };
(async () => {
  const db = new Client({ host: "127.0.0.1", port: 55433, user: "postgres", database: "v147t" }); await db.connect();
  const q = (t, v) => db.query(t, v);
  const OFF = (await q("select id from profiles where org_name like 'مكتب المحاكاة%' and plan='pro' limit 1")).rows[0].id;
  await q("update profiles set account_type='both', hoa_plan='full' where id=$1", [OFF]);
  async function as(fn) { await q("begin"); try { await q("select set_config('request.jwt.claims',$1,true), set_config('role','authenticated',true)", [JSON.stringify({ sub: OFF, role: "authenticated" })]); const r = await fn(); await q("commit"); return r; } catch (e) { await q("rollback"); throw e; } }
  const rpc = (n, a) => as(async () => { const k = Object.keys(a); return (await q(`select ${n}(${k.map((x, i) => `${x}=>$${i + 1}`).join(",")}) r`, k.map((x) => a[x]))).rows[0].r; });
  // ── sign: one decision per unit
  const a = await as(async () => (await q("insert into associations (user_id,name,fee) values ($1,'T147 تصويت',100) returning *", [OFF])).rows[0]);
  const os = []; for (let i = 0; i < 3; i++) os.push(await as(async () => (await q("insert into owners (association_id,name,unit) values ($1,$2,$3) returning *", [a.id, `مالك ${i}`, String(i + 1)])).rows[0]));
  const doc = await rpc("watheq_hoa_document_create", { p_assoc: a.id, p_kind: "minutes", p_title: "قرار", p_body_html: "<p>x</p>", p_requires_signature: true, p_closes_at: "2027-01-30" });
  const t0 = await rpc("watheq_hoa_link_get_or_create", { p_owner: os[0].id });
  const s1 = (await q("select watheq_hoa_sign($1,$2,'approve','مالك 0') r", [t0, doc])).rows[0].r;
  const tr = await rpc("watheq_owner_transfer", { p_owner: os[0].id, p_new_name: "مشتري", p_new_phone: null, p_balance_to: "buyer", p_on: new Date().toISOString().slice(0, 10) });
  const tb = await rpc("watheq_hoa_link_get_or_create", { p_owner: tr.buyer.id });
  const s2 = (await q("select watheq_hoa_sign($1,$2,'approve','مشتري') r", [tb, doc])).rows[0].r;
  T("البائع وقّع ثم المشتري: صوت واحد للوحدة", s1 === "ok" && s2 === "unit_signed", { s1, s2 });
  const t2 = await rpc("watheq_hoa_link_get_or_create", { p_owner: os[1].id });
  T("مالك وحدة أخرى يصوّت عاديًّا", (await q("select watheq_hoa_sign($1,$2,'reject','مالك 1') r", [t2, doc])).rows[0].r === "ok");
  // ── claim: former owner without debt
  const c1 = (await q("select watheq_hoa_claim_submit($1, 100, current_date) r", [t0])).rows[0].r;
  T("البائع بلا دين لا يُبلغ عن حوالة", c1 === "former_owner" || c1 === "invalid_link", c1);
  // ── claim cap annual
  const b = await as(async () => (await q("insert into associations (user_id,name,fee,fee_period) values ($1,'T147 سنوي',1000,'annual') returning *", [OFF])).rows[0]);
  const ob = await as(async () => (await q("insert into owners (association_id,name,unit) values ($1,'مالك سنوي','1') returning *", [b.id])).rows[0]);
  const tbk = await rpc("watheq_hoa_link_get_or_create", { p_owner: ob.id });
  const c2 = (await q("select watheq_hoa_claim_submit($1, 15000, current_date) r", [tbk])).rows[0].r;
  const c3 = (await q("select watheq_hoa_claim_submit($1, 3000, current_date) r", [tbk])).rows[0].r;
  T("سقف البلاغ السنوي 10 رسوم", c2 === "bad_amount" && c3 === "ok", { c2, c3 });
  // ── unarchive bills current period
  const before = (await q("select accrued_through from associations where id=$1", [b.id])).rows[0].accrued_through;
  await rpc("watheq_assoc_archive", { p_assoc: b.id, p_archive: true });
  // أُرشفت السنة الماضية وفوترتها حتى 2025: الإرجاع يجب أن يفوتر السنة الحالية
  await q("update associations set accrued_through = date_trunc('year', current_date) - interval '1 year' where id=$1", [b.id]);
  await rpc("watheq_assoc_archive", { p_assoc: b.id, p_archive: false });
  const aa = (await q("select accrued_through, watheq_hoa_cur_period(a) cur from associations a where id=$1", [b.id])).rows[0];
  T("الإرجاع من الأرشيف: الفترة الحالية تُستحق", aa.accrued_through === null || new Date(aa.accrued_through) < new Date(aa.cur), { before, ...aa });
  const inv = (await q("select watheq_invariants() a, watheq_invariants_money() b")).rows[0];
  T("سلامة الأرقام", JSON.stringify(inv.a) === "[]" && JSON.stringify(inv.b) === "[]", inv);
  console.log(`hoa v147: ${ok} ✓ · ${bad} ✗`); await db.end(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FATAL", e.message); process.exit(1); });
