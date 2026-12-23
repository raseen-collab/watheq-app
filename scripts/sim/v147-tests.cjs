const { Client } = require("pg");
const DB = process.env.DB || "v147t";
let ok = 0, bad = 0; const T = (n, c, extra) => { if (c) { ok++; console.log("✓", n); } else { bad++; console.log("✗", n, extra ?? ""); } };
(async () => {
  const db = new Client({ host: "127.0.0.1", port: 55433, user: "postgres", database: DB }); await db.connect();
  const q = (s, v) => db.query(s, v);
  const as = async (uid, fn) => { await q("begin"); try { await q("select set_config('request.jwt.claims',$1,true), set_config('role','authenticated',true)", [JSON.stringify({ sub: uid, role: "authenticated" })]); const r = await fn(); await q("commit"); return r; } catch (e) { await q("rollback"); throw e; } };
  const office = (await q("select id from profiles where org_name like 'مكتب المحاكاة%' and plan='pro' limit 1")).rows[0].id;
  const props = (await q("select id, owner_name from properties where user_id=$1 order by created_at, id", [office])).rows;
  // ── 1) audit scope: make a scoped manager
  const mgr = (await q("select gen_random_uuid() id")).rows[0].id;
  await q("insert into auth.users(id,email) values ($1,'mgr147@t')", [mgr]);
  await q("insert into profiles(id,full_name,account_type) values ($1,'مدير محدود','landlord')", [mgr]);
  await q("insert into team_members(owner_id,member_id,role,member_name,property_ids) values ($1,$2,'manager','مدير محدود',$3)", [office, mgr, [props[0].id, props[1].id]]);
  const seen = await as(mgr, async () => (await q(`select count(*) n, count(*) filter (where table_name='tenants' and watheq_try_uuid(coalesce(new_row,old_row)->>'property_id') <> all($1::uuid[])) outside from audit_log`, [[props[0].id, props[1].id]])).rows[0]);
  T("مدير محدود: لا يرى تعديلات خارج عقاريه", Number(seen.outside) === 0 && Number(seen.n) > 0, seen);
  const seenOwner = await as(office, async () => (await q("select count(*) n from audit_log")).rows[0].n);
  T("المالك يرى كل السجل", Number(seenOwner) > Number(seen.n));
  // ── 2) rename follow
  const pA = props.find((p) => !props.some((x) => x.id !== p.id && x.owner_name === p.owner_name)) || props[0];
  const okey = pA.owner_name;
  await q("insert into owner_transfers(user_id,owner_key,direction,amount,transfered_on) values ($1,$2,'to_owner',1000,'2026-01-01')".replace("transfered_on","transferred_on"), [office, okey]).catch(()=>{});
  const nBefore = (await q("select count(*) n from owner_transfers where user_id=$1 and owner_key=$2", [office, okey])).rows[0].n;
  const solo = !props.some((x) => x.id !== pA.id && x.owner_name === okey);
  const sameOwner = props.filter((x) => x.owner_name === okey).map((x) => x.id);
  for (const id of sameOwner) await as(office, () => q("update properties set owner_name=$2 where id=$1", [id, "مشتري جديد مختلف"]));
  const nAfter = (await q("select count(*) n from owner_transfers where user_id=$1 and owner_key=$2", [office, okey])).rows[0].n;
  T("بيع لمالك آخر: تحويلات البائع تبقى له", nAfter === nBefore, { nBefore, nAfter });
  for (const id of sameOwner) await as(office, () => q("update properties set owner_name=$2 where id=$1", [id, okey]));
  for (const id of sameOwner) await as(office, () => q("update properties set owner_name=$2 where id=$1", [id, okey + " للاستثمار"]));
  const nFix = (await q("select count(*) n from owner_transfers where user_id=$1 and owner_key=$2", [office, okey + " للاستثمار"])).rows[0].n;
  T("إكمال اسم المالك: التحويلات تتبعه", Number(nFix) === Number(nBefore), { nFix, nBefore });
  for (const id of sameOwner) await as(office, () => q("update properties set owner_name=$2 where id=$1", [id, okey]));
  // ── 3) listing link cross-office
  const other = (await q("select gen_random_uuid() id")).rows[0].id;
  await q("insert into auth.users(id,email) values ($1,'o2@t')", [other]);
  await q("insert into profiles(id,org_name,plan,subscribed_until,account_type) values ($1,'مكتب آخر','pro','2030-01-01','landlord')", [other]);
  const lst = (await q("insert into listings(user_id, code, title, kind, offer_type) values ($1,'L-T147','شقة للإيجار','apartment','rent') returning id", [office]).catch((e) => ({ rows: [], e }))).rows[0];
  if (lst) {
    let blocked = false; try { await as(other, () => q("insert into listing_links(user_id, listing_id, token) values ($1,$2, encode(gen_random_bytes(24),'hex'))", [other, lst.id])); } catch (e) { blocked = /ليس من/.test(e.message) || /permission|policy/.test(e.message); if (!blocked) console.log(e.message); }
    T("مكتب آخر لا ينشر إعلان غيره", blocked);
  } else console.log("skip listings");
  // ── 4/5) deposit-derived payment & to_trust owner
  const t1 = (await q(`select t.* from tenants t join properties p on p.id=t.property_id where p.user_id=$1 and t.status='active' and t.rent_amount>0 and t.paid_periods>0 limit 1`, [office])).rows[0];
  await as(office, () => q("insert into trust_ledger(user_id, property_id, tenant_id, unit, kind, amount, entry_on, method, party) values ($1,$2,$3,$4,'deposit_in',3000,'2026-01-01','transfer',$5)", [office, t1.property_id, t1.id, t1.unit, t1.name]));
  await as(office, () => q("update tenants set status='vacated', move_out_date='2026-12-01', deposit_amount=3000 where id=$1", [t1.id]));
  let settled = null; try { settled = await as(office, async () => (await q("select watheq_settle_deposit($1,3000,0,2000,2000,0,0,1000,false,'transfer','2026-12-01') r", [t1.id])).rows[0].r); } catch (e) { console.log("settle:", e.message); }
  if (settled) {
    let b1 = false; try { await as(office, () => q("select watheq_undo_payment($1)", [t1.id])); } catch (e) { b1 = /الضمان/.test(e.message); }
    T("التراجع عن دفعة من الضمان ممنوع", b1);
    const dp = (await q("select id from payments where tenant_id=$1 and reference='الضمان' and amount>0 limit 1", [t1.id])).rows[0];
    let b2 = false; try { await as(office, () => q("select watheq_reverse_payment($1)", [dp.id])); } catch (e) { b2 = /الضمان/.test(e.message); }
    T("عكس دفعة من الضمان ممنوع", b2);
  } else T("تسوية الضمان (إعداد الاختبار)", false);
  const t2 = (await q(`select t.* from tenants t join properties p on p.id=t.property_id where p.user_id=$1 and t.status='active' and t.rent_amount>0 limit 1 offset 3`, [office])).rows[0];
  const pr = await as(office, async () => (await q("select watheq_record_payment($1, $2) r", [t2.id, Number(t2.rent_amount)])).rows[0].r);
  await as(office, () => q("select watheq_set_received_by($1,'owner')", [pr.payment_id]));
  let b3 = false; try { await as(office, () => q("select watheq_payment_to_trust($1,'deposit_in')", [pr.payment_id])); } catch (e) { b3 = /المالك/.test(e.message); }
  T("دفعة استلمها المالك لا تصير أمانة", b3);
  // ── 6) relet defaults first_due/anchor
  const t3 = (await q(`select t.* from tenants t join properties p on p.id=t.property_id where p.user_id=$1 and t.status='active' limit 1 offset 7`, [office])).rows[0];
  await q("update tenants set first_due='2020-01-15', billing_anchor_day=15, carried_debt=500 where id=$1", [t3.id]);
  await as(office, () => q("update tenants set status='vacated', move_out_date='2026-11-01' where id=$1", [t3.id]));
  await as(office, () => q("select watheq_relet_unit($1, 0, $2)", [t3.id, JSON.stringify({ name: "مستأجر جديد ١٤٧", rent_amount: 1000, contract_start: "2026-12-01", payment_frequency: "monthly", contract_periods: 12, contract_end: "2027-12-01" })]));
  const r3 = (await q("select first_due, billing_anchor_day from tenants where id=$1", [t3.id])).rows[0];
  const pt3 = (await q("select debt_amount, debt_status from past_tenancies where unit_row_id=$1 order by archived_at desc limit 1", [t3.id])).rows[0];
  T("إعادة تأجير: أول استحقاق ويوم الدفع يُصفَّران", r3.first_due === null && r3.billing_anchor_day === null, r3);
  T("إعادة تأجير: الدين لا يقل عن المرحَّل", Number(pt3.debt_amount) === 500 && pt3.debt_status === "open", pt3);
  // ── 10) portal: claim from previous same-name tenant not approvable
  const t4 = (await q(`select t.* from tenants t join properties p on p.id=t.property_id where p.user_id=$1 and t.status='active' limit 1 offset 11`, [office])).rows[0];
  const cl = (await q("insert into tenant_payment_claims(user_id, property_id, tenant_id, tenant_name, unit, amount, transfer_date, status) values ($1,$2,$3,$4,$5,500,'2026-12-01','pending') returning id", [office, t4.property_id, t4.id, t4.name, t4.unit])).rows[0];
  await as(office, () => q("update tenants set status='vacated', move_out_date='2026-12-02' where id=$1", [t4.id]));
  await as(office, () => q("select watheq_relet_unit($1, 0, $2)", [t4.id, JSON.stringify({ name: t4.name, rent_amount: 1000, contract_start: "2026-12-03", payment_frequency: "monthly", contract_periods: 12, contract_end: "2027-12-03" })]));
  let b4 = false; try { await as(office, () => q("select watheq_tenant_claim_approve($1, 500)", [cl.id])); } catch (e) { b4 = /المستأجر السابق|تغيّر مستأجر/.test(e.message); if (!b4) console.log(e.message); }
  T("بلاغ المستأجر السابق بنفس الاسم لا يُعتمد للجديد", b4);
  // ── 11) actor names keep removed employee
  const emp = (await q("select member_id from team_members tm where owner_id=$1 and member_id<>$2 and exists (select 1 from payments p where p.created_by=tm.member_id) limit 1", [office, mgr])).rows[0];
  if (emp) {
    const before = await as(office, async () => (await q("select count(*) n from watheq_actor_names($1)", [office])).rows[0].n);
    await q("delete from team_members where owner_id=$1 and member_id=$2", [office, emp.member_id]);
    const names = await as(office, async () => (await q("select actor_id, actor_name from watheq_actor_names($1)", [office])).rows);
    T("موظف محذوف يبقى اسمه (سابق)", names.some((n) => n.actor_id === emp.member_id && /سابق/.test(n.actor_name)), names.length + " vs " + before);
  }
  // ── 12) snapshot column grants
  await q("grant update (note) on public.payments to authenticated");
  const snap = (await q("select watheq_schema_snapshot() s")).rows[0].s;
  T("النسخة تحمل منح الأعمدة", /grant UPDATE \(note\) on public\.payments to authenticated/.test(snap));
  const inv = (await q("select watheq_invariants() a, watheq_invariants_money() b")).rows[0];
  T("سلامة الأرقام بعد كل شيء", JSON.stringify(inv.a) === "[]" && JSON.stringify(inv.b) === "[]", inv);
  console.log(`v147: ${ok} ✓ · ${bad} ✗`); await db.end(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FATAL", e.message); process.exit(1); });
