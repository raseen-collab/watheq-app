// وثيق — محاكاة سنوات على نسخة محلية مطابقة للقاعدة (23 ديسمبر 2026)
// كل مكتب: 20–25 عقارًا، 200+ وحدة، عمر 5–15 سنة. الإدخال عبر دوال وثيق نفسها
// (تسجيل الدفعة، التراجع، التعديل، إعادة التأجير، الديون) وتحديثات الجداول كما يفعل التطبيق.
// الموظفون يسجّلون بهويتهم (JWT) فتعمل الصلاحيات وRLS كما في الإنتاج.
// تشغيل: node sim.cjs <from> <to>   (فهارس المكاتب)
const { Client } = require("pg");
const crypto = require("crypto");

const FROM = Number(process.argv[2] || 0), TO = Number(process.argv[3] || 1);
const SEED0 = 20261223;
const RealDate = Date;
let SIM_NOW = new RealDate().getTime();
// ساعة مزيّفة: lib/contracts يقرأ «اليوم» من new Date() — نحرّكها مع زمن المحاكاة
global.Date = class extends RealDate {
  constructor(...a) { if (a.length === 0) super(SIM_NOW); else super(...a); }
  static now() { return SIM_NOW; }
};
const C = require(process.env.CONTRACTS_JS || "./contracts.js");
const TODAY_REAL = "2026-12-23";

const p2 = (n) => String(n).padStart(2, "0");
const isoOf = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new RealDate(y, m - 1, d, 12); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return isoOf(d); };
const addMonths = (s, n) => { const d = parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new RealDate(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return isoOf(d); };
const setNow = (s) => { SIM_NOW = parse(s).getTime(); };
const r2 = (n) => Math.round(n * 100) / 100;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const FREQS = ["monthly", "monthly", "monthly", "quarterly", "quarterly", "semiannual", "semiannual", "annual"];
const PER_YEAR = { monthly: 12, quarterly: 4, semiannual: 2, annual: 1 };
const FIRST = ["محمد", "أحمد", "عبدالله", "سعد", "خالد", "فهد", "نايف", "تركي", "سلطان", "مشعل", "عبدالرحمن", "فيصل", "ناصر", "بندر", "ماجد", "وليد", "هند", "نورة", "سارة", "ريم", "منيرة", "لطيفة"];
const LAST = ["العتيبي", "الحربي", "الشمري", "القحطاني", "الدوسري", "الزهراني", "الغامدي", "المطيري", "العنزي", "السبيعي", "الرشيدي", "الجهني", "البلوي", "الصاعدي"];
const STATS = { payments: 0, reversals: 0, edits: 0, renewals: 0, relets: 0, moveouts: 0, expenses: 0, transfers: 0, carriedPaid: 0, writeoffs: 0, employeePayments: 0, permDenied: 0, errors: {} };
const err = (k, e) => { const m = `${k}: ${String(e.message || e).slice(0, 140)}`; STATS.errors[m] = (STATS.errors[m] || 0) + 1; };

async function main() {
  const db = new Client({ host: "127.0.0.1", port: 55433, user: "postgres", database: process.env.SIMDB || (() => { throw new Error("set SIMDB") })() });
  await db.connect();
  const q = (t, v) => db.query(t, v);
  /* استدعاء بهوية مستخدم (JWT) — كما يفعل PostgREST: دور authenticated + claims */
  async function asUser(uid, fn) {
    await q("begin");
    try {
      await q("select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
      const r = await fn();
      await q("commit"); return r;
    } catch (e) { await q("rollback"); throw e; }
  }
  const rpcAs = (uid, name, args) => asUser(uid, async () => {
    const keys = Object.keys(args);
    const sql = `select ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
    return (await q(sql, keys.map((k) => args[k]))).rows[0].r;
  });

  for (let oi = FROM; oi < TO; oi++) {
    const R = rng(SEED0 + oi * 7919);
    const pick = (a) => a[Math.floor(R() * a.length)];
    const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
    const chance = (p) => R() < p;
    const age = 5 + (oi % 11);                       // 5..15 سنة
    const start = `${2026 - age}-${p2(int(1, 12))}-01`;
    const office = crypto.randomUUID();
    const orgName = `مكتب المحاكاة ${oi + 1}`;
    await q("insert into auth.users (id, email, created_at) values ($1, $2, $3)", [office, `sim${oi}@watheq.test`, start]);
    await q(`insert into profiles (id, full_name, org_name, plan, subscribed_until, account_type, created_at, billing_name, vat_number)
             values ($1, $2, $3, 'pro', '2030-01-01', 'landlord', $4, $3, $5)`,
      [office, `مالك ${oi + 1}`, orgName, start, oi % 3 === 0 ? "300000000000003" : null]);

    /* الموظفون: مدير + محصّل (نصفهم محدود بعقارات بعينها) */
    const emps = [];
    for (let k = 0; k < int(1, 2); k++) {
      const id = crypto.randomUUID(); const role = k === 0 && chance(0.5) ? "manager" : "collector";
      await q("insert into auth.users (id, email, created_at) values ($1, $2, $3)", [id, `sim${oi}e${k}@watheq.test`, start]);
      await q("insert into profiles (id, full_name, org_name, account_type, created_at) values ($1, $2, $3, 'landlord', $4)", [id, `موظف ${k + 1}`, orgName, start]);
      emps.push({ id, role, props: null });
    }

    const nProps = int(20, 25);
    const props = [];
    for (let pi = 0; pi < nProps; pi++) {
      const commercial = chance(0.25), mixed = !commercial && chance(0.1);
      const feeMode = chance(0.15) ? "fixed" : "pct";
      const pr = {
        id: crypto.randomUUID(), name: `${commercial ? "مجمع" : "عمارة"} ${pick(LAST).replace("ال", "")} ${pi + 1}`,
        type: commercial ? "commercial" : "residential", vat: commercial || mixed, vatInc: chance(0.5),
        owner: `المالك ${int(1, Math.max(3, Math.floor(nProps / 3)))} للمكتب ${oi + 1}`,
        fee: feeMode === "pct" ? pick([5, 7.5, 8, 10]) : null, feeFixed: feeMode === "fixed" ? pick([500, 1000, 1500]) : null,
        grace: pick([0, 0, 3, 5, 10]), units: [],
      };
      props.push(pr);
      await q(`insert into properties (id, user_id, name, property_type, usage, city, owner_name, mgmt_fee_pct, mgmt_fee_mode, mgmt_fee_amount,
               mgmt_fee_period, vat_enabled, vat_inclusive, vat_rate, grace_days, created_at)
               values ($1,$2,$3,$4,$5,'المدينة المنورة',$6,$7,$8,$9,$10,$11,$12,15,$13,$14)`,
        [pr.id, office, pr.name, pr.type, commercial ? "commercial" : mixed ? "mixed" : "families", pr.owner, pr.fee, feeMode, pr.feeFixed,
         "month", pr.vat, pr.vatInc, pr.grace, start]);
    }
    for (const e of emps) {
      if (e.role === "collector" && chance(0.5)) e.props = props.filter(() => chance(0.4)).map((p) => p.id);
      await q("insert into team_members (owner_id, member_id, role, member_name, perms, property_ids, created_at) values ($1,$2,$3,$4,$5,$6,$7)",
        [office, e.id, e.role, `موظف ${e.role === "manager" ? "مدير" : "محصّل"}`, {}, e.props && e.props.length ? e.props : null, start]);
    }

    /* الوحدات */
    let unitCount = 0;
    for (const pr of props) {
      const n = int(8, 14);
      for (let u = 0; u < n; u++) {
        unitCount++;
        const freq = pick(FREQS);
        const hijri = chance(0.15);
        const baseRent = pr.type === "commercial" ? pick([30000, 45000, 60000, 90000]) : pick([12000, 15000, 18000, 24000, 30000, 36000]);
        const rentAnnual = baseRent;
        const unit = {
          id: crypto.randomUUID(), unit: String(100 * (1 + Math.floor(u / 6)) + (u % 6) + 1), freq, hijri,
          rent: r2(rentAnnual / PER_YEAR[freq]), prof: pick(["good", "good", "good", "good", "late", "late", "partial", "prepay", "defaulter"]),
          start: addMonths(start, int(0, 18)), unitType: pr.type === "commercial" ? pick(["shop", "office", "warehouse"]) : pick(["apartment", "apartment", "studio", "room"]),
        };
        pr.units.push(unit);
        const periods = PER_YEAR[freq];
        setNow(unit.start);
        const end = C.derivedEndDate(unit.start, freq, periods, null, hijri ? "hijri" : "gregorian");
        await q(`insert into tenants (id, property_id, unit, name, phone, national_id, rent_amount, payment_frequency, contract_start,
                 contract_periods, contract_end, calendar, status, paid_periods, partial_amount, carried_debt, unit_type, deposit_amount, created_at)
                 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'active',0,0,0,$13,$14,$15)`,
          [unit.id, pr.id, unit.unit, `${pick(FIRST)} ${pick(LAST)}`, `05${int(10000000, 99999999)}`, `1${int(100000000, 999999999)}`,
           unit.rent, freq, unit.start, periods, end, hijri ? "hijri" : "gregorian", unit.unitType, chance(0.4) ? unit.rent : 0, unit.start]);
      }
    }

    /* الزمن: كل وحدة على حدة بترتيب زمني */
    const actorFor = (pr) => {
      if (chance(0.55) || !emps.length) return office;
      const e = pick(emps);
      if (e.role === "collector" && e.props && !e.props.includes(pr.id)) return { denied: e.id };
      return e.id;
    };
    const payAs = async (pr, args) => {
      let who = actorFor(pr);
      if (who && who.denied) {
        // محصّل خارج نطاقه: يجب أن ترفض القاعدة — ثم يسجّلها المالك
        try { await rpcAs(who.denied, "watheq_record_payment", args); err("SCOPE_LEAK", "محصّل سجّل خارج عقاراته"); } catch { STATS.permDenied++; }
        who = office;
      }
      const r = await rpcAs(who, "watheq_record_payment", args);
      if (who !== office) STATS.employeePayments++;
      STATS.payments++;
      return r;
    };

    for (const pr of props) {
      for (const unit of pr.units) {
        let guard = 0;
        while (guard++ < 40) {
          const t = (await q("select * from tenants where id=$1", [unit.id])).rows[0];
          const tt = { ...t, contract_start: t.contract_start && isoOf(t.contract_start), contract_end: t.contract_end && isoOf(t.contract_end),
                       first_due: t.first_due && isoOf(t.first_due), move_out_date: t.move_out_date && isoOf(t.move_out_date),
                       rent_amount: Number(t.rent_amount), partial_amount: Number(t.partial_amount), carried_debt: Number(t.carried_debt),
                       last_installment: t.last_installment == null ? null : Number(t.last_installment) };
          if (tt.contract_start > TODAY_REAL) break;
          setNow(TODAY_REAL);
          const sched = C.buildSchedule(tt);
          const prof = unit.prof;
          // ١) دفعات المدة
          let stopAt = null;
          if (prof === "defaulter" && chance(0.5)) stopAt = int(1, Math.max(1, sched.length - 1));
          for (let i = Number(tt.paid_periods) || 0; i < sched.length; i++) {
            const due = sched[i].date;
            if (due > TODAY_REAL) break;
            if (stopAt !== null && i >= stopAt) break;
            let payOn = due, amount = sched[i].amount;
            if (prof === "late") payOn = addDays(due, int(5, 75));
            else if (prof === "good") payOn = addDays(due, int(-3, 4));
            else if (prof === "prepay" && i === 0) { amount = r2(sched.reduce((a, s) => a + s.amount, 0)); payOn = addDays(due, -int(0, 10)); }
            else if (prof === "prepay") break;
            if (payOn > TODAY_REAL) break;
            if (payOn < tt.contract_start && prof !== "prepay") payOn = tt.contract_start;
            const parts = prof === "partial" && chance(0.6) ? [r2(amount * pick([0.5, 0.6, 0.7])), null] : [amount];
            if (parts.length === 2) parts[1] = r2(amount - parts[0]);
            for (let k = 0; k < parts.length; k++) {
              const on = k === 0 ? payOn : addDays(payOn, int(10, 40));
              if (on > TODAY_REAL) break;
              try {
                const res = await payAs(pr, { p_tenant: unit.id, p_amount: parts[k], p_method: pick(["transfer", "transfer", "cash", "ejar", "pos"]), p_paid_on: on, p_note: null, p_reference: chance(0.3) ? String(int(1000, 9999)) : null });
                // استثناءات: تراجع فوري (1%) ثم إعادة تسجيل، تعديل مبلغ (0.5%)، «استلمها المالك» (3%)
                if (chance(0.01)) {
                  try { await rpcAs(office, "watheq_undo_payment", { p_tenant: unit.id }); STATS.reversals++;
                        await rpcAs(office, "watheq_record_payment", { p_tenant: unit.id, p_amount: parts[k], p_paid_on: on, p_method: "transfer" }); STATS.payments++; }
                  catch (e) { err("undo", e); }
                } else if (chance(0.005) && res && res.payment_id) {
                  try { await rpcAs(office, "watheq_edit_payment", { p_payment: res.payment_id, p_amount: parts[k], p_method: "cash", p_paid_on: on, p_reference: null, p_note: "تصحيح الطريقة" }); STATS.edits++; }
                  catch (e) { err("edit", e); }
                } else if (chance(0.03) && res && res.payment_id) {
                  try { await rpcAs(office, "watheq_set_received_by", { p_payment: res.payment_id, p_by: "owner" }); } catch (e) { err("received_by", e); }
                }
              } catch (e) { err("pay", e); }
            }
          }
          // ٢) نهاية المدة: تجديد أو إخلاء
          const end = tt.contract_end;
          if (!end || end > TODAY_REAL) break;
          setNow(end);
          const fresh = (await q("select * from tenants where id=$1", [unit.id])).rows[0];
          const ft = { ...tt, paid_periods: fresh.paid_periods, partial_amount: Number(fresh.partial_amount), carried_debt: Number(fresh.carried_debt) };
          const moveOut = prof === "defaulter" ? chance(0.7) : chance(0.22);
          if (!moveOut) {
            const newAmount = chance(0.3) ? r2(ft.rent_amount * pick([1.05, 1.1, 0.95])) : null;
            const newFreq = chance(0.1) ? pick(["monthly", "quarterly", "semiannual", "annual"]) : null;
            const fields = C.renewContract(ft, { periods: newFreq ? PER_YEAR[newFreq] : null, newAmount, newFrequency: newFreq, arrears: "carry" });
            const cols = Object.keys(fields).filter((k) => k !== "gap");
            try {
              await asUser(office, () => q(`update tenants set ${cols.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`, [unit.id, ...cols.map((k) => fields[k])]));
              STATS.renewals++;
              const moved = r2((Number(fields.carried_debt) || 0) - (ft.carried_debt || 0));
              if (moved > 0 && prof !== "defaulter") {
                if (chance(0.6)) { await rpcAs(office, "watheq_record_carried_payment", { p_tenant: unit.id, p_amount: moved, p_paid_on: addDays(end, int(0, 30)) > TODAY_REAL ? TODAY_REAL : addDays(end, int(0, 30)) }); STATS.carriedPaid++; }
                else if (chance(0.2)) { await rpcAs(office, "watheq_write_off_carried", { p_tenant: unit.id, p_amount: moved, p_note: "تنازل عند التجديد" }); STATS.writeoffs++; }
              }
            } catch (e) { err("renew", e); break; }
            if (newFreq) unit.freq = newFreq;
          } else {
            // إخلاء ثم إعادة تأجير بعد فراغ
            const mo = addDays(end, int(-20, 5));
            try {
              await asUser(office, () => q("update tenants set status='vacated', move_out_date=$2 where id=$1", [unit.id, mo]));
              STATS.moveouts++;
            } catch (e) { err("moveout", e); break; }
            const reletOn = addDays(mo, int(5, 120));
            if (reletOn > TODAY_REAL) break;
            setNow(reletOn);
            const vac = (await q("select * from tenants where id=$1", [unit.id])).rows[0];
            const vt = { ...ft, status: "vacated", move_out_date: mo, paid_periods: vac.paid_periods, partial_amount: Number(vac.partial_amount), carried_debt: Number(vac.carried_debt) };
            const debt = r2(Math.max(0, C.contractState(vt, { graceDays: pr.grace }).amountDue || 0));
            const freq = pick(FREQS); const hijri = chance(0.15);
            const rentAnnual = r2(Number(unit.rent) * PER_YEAR[unit.freq] * pick([1, 1, 1.05, 0.95]));
            const startN = reletOn; const periods = PER_YEAR[freq];
            const p_new = { name: `${pick(FIRST)} ${pick(LAST)}`, phone: `05${int(10000000, 99999999)}`, national_id: `2${int(100000000, 999999999)}`,
              rent_amount: r2(rentAnnual / periods), contract_start: startN, payment_frequency: freq, contract_periods: periods,
              contract_end: C.derivedEndDate(startN, freq, periods, null, hijri ? "hijri" : "gregorian"), calendar: hijri ? "hijri" : "gregorian", unit: unit.unit };
            try {
              await rpcAs(office, "watheq_relet_unit", { p_tenant: unit.id, p_debt: debt, p_new: p_new });
              STATS.relets++; unit.freq = freq; unit.rent = p_new.rent_amount;
              unit.prof = pick(["good", "good", "good", "late", "partial", "prepay", "defaulter"]);
            } catch (e) { err("relet", e); break; }
          }
        }
      }

      /* المصروفات: صيانة متفرقة + فواتير شهرية؛ وتحويلات للمالك ربع سنوية */
      for (let m = start; m <= TODAY_REAL; m = addMonths(m, 1)) {
        if (chance(0.35)) {
          const on = addDays(m, int(0, 27)); if (on > TODAY_REAL) break;
          await q(`insert into expenses (user_id, property_id, unit, category, amount, spent_on, note, created_by, billable, paid_by, status)
                   values ($1,$2,$3,$4,$5,$6,$7,$8,true,'office','paid')`,
            [office, pr.id, chance(0.5) ? pick(pr.units).unit : null, pick(["maintenance", "utilities", "cleaning", "other"]), int(150, 4500), on, "مصروف محاكاة", office]);
          STATS.expenses++;
        }
      }
    }
    // تحويلات المالك: ربع سنوية لكل مالك (مبلغ تقريبي)
    const ownersK = [...new Set(props.map((p) => p.owner))];
    for (let m = addMonths(start, 3); m <= TODAY_REAL; m = addMonths(m, 3)) {
      for (const ok of ownersK) {
        await q(`insert into owner_transfers (user_id, owner_key, direction, amount, transferred_on, method, created_by) values ($1,$2,'to_owner',$3,$4,'transfer',$1)`,
          [office, ok, int(20000, 120000), m]);
        STATS.transfers++;
      }
    }
    console.error(`office ${oi + 1}: age ${age}y · ${nProps} props · ${unitCount} units`);
  }
  await db.end();
  console.log(JSON.stringify(STATS));
}
main().catch((e) => { console.error("FATAL", e); console.log(JSON.stringify(STATS)); process.exit(1); });
