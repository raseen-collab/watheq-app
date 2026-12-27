// ============================================================
// وثيق — قاعدة وهمية للتجربة العامة
//
// صفحة التجربة تُفتح قبل التسجيل: لا جلسة ولا قاعدة ولا كتابة. ومع ذلك
// نريد اللوحة نفسها لا نسخة مبسّطة — فالزائر يجب أن يرى المنتج لا صورته.
//
// الحل: عميل يحاكي واجهة Supabase في الذاكرة. اللوحة تستدعيه كما تستدعي
// القاعدة، فيعمل زر تسجيل الدفعة والتراجع والملاحظات فعلًا — وتضيع النتيجة
// عند إعادة التحميل، وهذا هو المقصود.
//
// لا يكتب شيئًا ولا يقرأ شيئًا من الخادم: لا مسار تسرّب ولا عبء.
// ============================================================

type Row = Record<string, any>;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const r2 = (n: number) => Math.round(n * 100) / 100;

export type SandboxStore = {
  properties: Row[];
  tenants: Row[];
  payments: Row[];
  expenses: Row[];
  property_notes: Row[];
  invoices: Row[];
  office_messages: Row[];
  /** أرشيف المستأجرين السابقين (schema-v45) — اختياري في التجربة */
  past_tenancies?: Row[];
  /** (v87) الأمانات — تأمين وحصص عداد مشترك؛ تُنشأ عند أول قيد في التجربة */
  trust_ledger?: Row[];
  /** (v121) حساب المالك الجاري — تحويلات ورصيد افتتاحي؛ تُنشأ عند أول قيد في التجربة */
  owner_transfers?: Row[];
  owner_opening_balances?: Row[];
  /** (v131) دفتر العهد — تُنشأ عند أول قيد */
  custody_funds?: Row[];
  custody_entries?: Row[];
  /** (v134) مستندات العقار — صفوف فقط (لا تخزين في التجربة) */
  property_docs?: Row[];
  /** (v136) «صحيح، لا خطأ» في مراجعة الشهر — تُنشأ عند أول إخفاء */
  review_dismissals?: Row[];
  /** (v137) السندات الملغاة بعد تعديل المصروف */
  expense_voucher_voids?: Row[];
  /** (v140) تحويلات منصة إيجار بانتظار البنك — تُنشأ عند أول رسالة */
  ejar_transfers?: Row[];
  /** روابط الملاك — (v144) تتبع تصحيح اسم المالك */
  owner_links?: Row[];
};

/** شرط واحد من or(): eq/neq/gt/lt/gte/lte/ilike/like/is — والمجهول متحقق */
function sbMatch(v: any, op: string, val: string): boolean {
  const n = Number(v), m = Number(val), num = v !== null && v !== "" && Number.isFinite(n) && Number.isFinite(m);
  switch (op) {
    case "eq": return String(v) === val;
    case "neq": return String(v) !== val;
    case "gt": return num ? n > m : String(v ?? "") > val;
    case "lt": return num ? n < m : String(v ?? "") < val;
    case "gte": return num ? n >= m : String(v ?? "") >= val;
    case "lte": return num ? n <= m : String(v ?? "") <= val;
    case "is": return val === "null" ? v == null : String(v) === val;
    case "ilike": case "like": {
      if (v == null) return false;
      const re = new RegExp("^" + val.split("*").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", op === "ilike" ? "is" : "s");
      return re.test(String(v));
    }
    default: return true;
  }
}

/** منشئ استعلامات يحاكي سلسلة Supabase: select/eq/order/limit ثم await */
function table(store: SandboxStore, name: keyof SandboxStore) {
  let rows: Row[] = store[name] || [];
  let filtered = rows.slice();
  let pending: { op: "insert" | "update" | "delete"; payload?: any } | null = null;

  const cmp = (x: any, y: any) => {
    if (x == null) return -1;
    const nx = Number(x), ny = Number(y);
    if (x !== "" && y !== "" && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
    return String(x).localeCompare(String(y));
  };
  const api: any = {
    select() { return api; },
    eq(col: string, val: any) { filtered = filtered.filter((r) => String(r[col]) === String(val)); return api; },
    neq(col: string, val: any) { filtered = filtered.filter((r) => String(r[col]) !== String(val)); return api; },
    in(col: string, vals: any[]) { const s = vals.map(String); filtered = filtered.filter((r) => s.includes(String(r[col]))); return api; },
    gte(col: string, v: any) { filtered = filtered.filter((r) => String(r[col]) >= String(v)); return api; },
    lte(col: string, v: any) { filtered = filtered.filter((r) => String(r[col]) <= String(v)); return api; },
    /* (23 نوفمبر 2026) gt/lt — كان غيابهما يكسر «سند قبض» في المكتب التجريبي (Sentry WATHEQ-APP-7).
       رقمان ← مقارنة رقمية (المبالغ)، وإلا نصية (التواريخ ISO) كما في gte/lte */
    gt(col: string, v: any) { filtered = filtered.filter((r) => cmp(r[col], v) > 0); return api; },
    lt(col: string, v: any) { filtered = filtered.filter((r) => cmp(r[col], v) < 0); return api; },
    is(col: string, v: any) { filtered = filtered.filter((r) => (v === null ? r[col] == null : r[col] === v)); return api; },
    /* (24 نوفمبر 2026) or() وilike() حقيقيان — «نظرة عامة» في التجربة تبحث برقم السند ونص الحوالة.
       الصيغة كـPostgREST: "col.op.value,col.op.value" و* بدل %. عامل غير معروف يُعدّ متحققًا (كما كان السلوك القديم). */
    not() { return api; },
    or(expr: string) {
      const parts = String(expr || "").split(",").map((x) => { const a = x.indexOf("."), b = x.indexOf(".", a + 1); return a < 0 || b < 0 ? null : { col: x.slice(0, a), op: x.slice(a + 1, b), val: x.slice(b + 1) }; }).filter(Boolean) as { col: string; op: string; val: string }[];
      if (!parts.length) return api;
      filtered = filtered.filter((r) => parts.some((pt) => sbMatch(r[pt.col], pt.op, pt.val)));
      return api;
    },
    ilike(col: string, pat: string) { filtered = filtered.filter((r) => sbMatch(r[col], "ilike", String(pat).replace(/%/g, "*"))); return api; },
    order(col: string, o?: { ascending?: boolean }) {
      const asc = o?.ascending !== false;
      filtered.sort((a, b) => String(a[col] ?? "").localeCompare(String(b[col] ?? "")) * (asc ? 1 : -1));
      return api;
    },
    limit(n: number) { filtered = filtered.slice(0, n); return api; },
    /* (محاكاة 24 ديسمبر) كان لا يفعل شيئًا: fetchAllRows على أكثر من ألف صف يدور حتى سقفه ثم يفشل */
    range(from: number, to: number) { filtered = filtered.slice(Number(from) || 0, (Number(to) || 0) + 1); return api; },

    insert(payload: any) { pending = { op: "insert", payload }; return api; },
    update(payload: any) { pending = { op: "update", payload }; return api; },
    delete() { pending = { op: "delete" }; return api; },

    single() { return api.then((r: any) => ({ data: r.data?.[0] ?? null, error: r.error })); },
    maybeSingle() { return api.single(); },

    then(resolve: (v: any) => any, reject?: (e: any) => any) {
      let data: Row[] = [];
      try {
        if (pending?.op === "insert") {
          const items = Array.isArray(pending.payload) ? pending.payload : [pending.payload];
          const added = items.map((x: Row) => ({ id: `sb_${name}_${Math.random().toString(36).slice(2, 10)}`, created_at: new Date().toISOString(), ...x }));
          /* سند الصرف (v74): القاعدة تُصدر الرقم عند وجود المستلم — نحاكيها في التجربة */
          if (name === "expenses") for (const x of added as any[]) if (String(x.payee_name || "").trim() && !x.voucher_no)
            x.voucher_no = `PV-${String((store.expenses || []).filter((e) => e.voucher_no).length + 1).padStart(5, "0")}`;
          /* سندات الأمانات (v87): قبض TR- وصرف TV- — نحاكي ترقيم القاعدة */
          if (name === "trust_ledger") for (const x of added as any[]) {
            const pfx = /_in$/.test(String(x.kind)) ? "TR-" : "TV-";
            const n = [...rows, ...(added as any[])].filter((e) => String(e.doc_no || "").startsWith(pfx)).length + 1;
            x.doc_no = `${pfx}${String(n).padStart(5, "0")}`;
            x.entry_on = x.entry_on || new Date().toISOString().slice(0, 10);
          }
          /* (v99) فاتورة الأتعاب: القاعدة تلتقط البائع (المكتب) والمشتري (المالك) والضريبة — نحاكيها في التجربة */
          if (name === "invoices") for (const x of added as any[]) if (x.subject === "mgmt_fee") {
            const pp: any = (store.properties || []).find((q: any) => q.id === x.property_id) || {};
            x.seller_mode = "office"; x.doc_type = x.doc_type || "invoice"; x.seller_name = x.seller_name || "مكتب التجربة للأملاك";
            x.buyer_name = pp.owner_name || "المالك"; x.buyer_vat = pp.owner_vat_number || null;
            x.buyer_address = pp.owner_address || [pp.address, pp.city].filter(Boolean).join("، ") || null; x.property_name = pp.name;
            x.invoice_kind = /^3\d{13}3$/.test(String(pp.owner_vat_number || "")) ? "standard" : "simplified";
            x.vat_enabled = x.vat_enabled === true; x.vat_inclusive = !!pp.fee_vat_inclusive; x.vat_rate = x.vat_rate || 15; x.payment_means = x.payment_means || "deduction";
          }
          /* (v131) قيود العهدة: نحاكي حارس القاعدة — رقم CU-، العكس ينسخ أصله سالبًا ومرة واحدة، والعهدة المقفلة لا تقبل جديدًا */
          if (name === "custody_entries") for (const x of added as any[]) {
            if (x.reverses) {
              const o: any = rows.find((r) => r.id === x.reverses);
              if (!o || o.reverses) throw new Error("القيد المعكوس غير موجود");
              if (rows.some((r) => r.reverses === x.reverses)) throw new Error("custody_entries_one_reversal");
              Object.assign(x, { fund_id: o.fund_id, kind: o.kind, amount: -Math.abs(Number(o.amount)), property_id: o.property_id ?? null,
                unit: o.unit ?? null, category: o.category ?? null, vendor: o.vendor ?? null, invoice_no: o.invoice_no ?? null });
            } else {
              if (!(Number(x.amount) > 0)) throw new Error("custody_entries_sign");
              const f: any = (store.custody_funds || []).find((q: any) => q.id === x.fund_id);
              if (!f) throw new Error("العهدة غير موجودة");
              if (f.closed_on) throw new Error("العهدة مقفلة — أعد فتحها أولًا");
            }
            if (x.kind !== "spend") Object.assign(x, { property_id: null, unit: null, category: null, invoice_no: null });
            const n = [...rows, ...(added as any[])].filter((e) => e.voucher_no).length + 1;
            x.voucher_no = `CU-${String(n).padStart(5, "0")}`;
          }
          /* (v121) تحويلات المالك: نحاكي حارس القاعدة — مفتاح مقلَّم، رقم OT-، والعكس ينسخ الأصل سالبًا ومرة واحدة */
          if (name === "owner_transfers") for (const x of added as any[]) {
            x.owner_key = String(x.owner_key || "").replace(/\s+/g, " ").trim();
            if (x.reverses) {
              const o: any = rows.find((r) => r.id === x.reverses);
              if (!o || o.reverses) throw new Error("القيد المعكوس غير موجود");
              if (rows.some((r) => r.reverses === x.reverses)) throw new Error("owner_transfers_one_reversal");
              x.owner_key = o.owner_key; x.direction = o.direction; x.amount = -Math.abs(Number(o.amount));
            } else if (!(Number(x.amount) > 0)) throw new Error("owner_transfers_sign");
            const n = [...rows, ...(added as any[])].filter((e) => e.voucher_no).length + 1;
            x.voucher_no = `OT-${String(n).padStart(5, "0")}`;
          }
          store[name] = [...added, ...rows];
          data = clone(added);
        } else if (pending?.op === "update") {
          const ids = new Set(filtered.map((r) => r.id));
          store[name] = rows.map((r) => {
            if (!ids.has(r.id)) return r;
            const next = { ...r, ...pending!.payload };
            if (name === "expenses" && !r.voucher_no && String(next.payee_name || "").trim())
              next.voucher_no = `PV-${String(rows.filter((e) => e.voucher_no).length + 1).padStart(5, "0")}`;
            return next;
          });
          data = clone(store[name].filter((r) => ids.has(r.id)));
          /* (23 ديسمبر 2026) مثل audit_log في القاعدة: old كامل وnew بما تغيّر — ليعمل «تعديلات البيانات» في التجربة */
          if (name === "tenants" || name === "properties") {
            const log = ((store as any).audit_log ||= []) as Row[];
            for (const r of rows.filter((x) => ids.has(x.id))) {
              const changed: Row = {};
              for (const [k, v] of Object.entries(pending!.payload || {})) if (JSON.stringify(r[k] ?? null) !== JSON.stringify(v ?? null)) changed[k] = v;
              /* مثل tenants_counter_audit: تعديل «مسدَّد حتى» باليد */
              if (name === "tenants" && ("paid_periods" in changed || "partial_amount" in changed)) {
                const adj = ((store as any).ledger_adjustments ||= []) as Row[];
                const np = "paid_periods" in changed ? Number(changed.paid_periods) : Number(r.paid_periods) || 0;
                adj.unshift({ id: `la-${adj.length + 1}`, tenant_id: r.id, property_id: r.property_id, kind: "counter", delta: np - (Number(r.paid_periods) || 0), amount: r.rent_amount,
                  note: `تعديل يدوي للعدّاد: من ${Number(r.paid_periods) || 0} إلى ${np}` + ("partial_amount" in changed ? ` · الجزئي من ${Number(r.partial_amount) || 0} إلى ${Number(changed.partial_amount) || 0}` : ""),
                  created_at: new Date().toISOString(), created_by: r.user_id || null });
              }
              if (Object.keys(changed).length) log.unshift({ id: `al-${log.length + 1}`, table_name: name, row_id: r.id, op: "UPDATE",
                actor: r.user_id || null, at: new Date().toISOString(), old_row: clone(r), new_row: changed });
            }
          }
          /* (v144) تصحيح اسم المالك: إن لم يبقَ الاسم القديم على عقار آخر يتبعه الرابط والتحويلات والافتتاحي */
          if (name === "properties" && "owner_name" in (pending!.payload || {})) {
            const k = (v: any) => String(v || "").replace(/\s+/g, " ").trim();
            for (const r of rows.filter((x) => ids.has(x.id))) {
              const o = k(r.owner_name), n = k((pending!.payload as any).owner_name);
              if (!o || !n || o === n) continue;
              if ((store.properties || []).some((p: any) => p.id !== r.id && p.user_id === r.user_id && k(p.owner_name) === o)) continue;
              for (const l of (store.owner_links || []) as any[]) if (l.user_id === r.user_id && !l.property_id && !l.property_ids && k(l.owner_name) === o) l.owner_name = n;
              for (const t of (store.owner_transfers || []) as any[]) if (t.user_id === r.user_id && t.owner_key === o) t.owner_key = n;
              const ob = (store.owner_opening_balances || []) as any[];
              if (!ob.some((b) => b.user_id === r.user_id && b.owner_key === n)) for (const b of ob) if (b.user_id === r.user_id && b.owner_key === o) b.owner_key = n;
            }
          }
        } else if (pending?.op === "delete") {
          const ids = new Set(filtered.map((r) => r.id));
          store[name] = rows.filter((r) => !ids.has(r.id));
          data = clone([...ids].map((id) => ({ id })));
        } else {
          data = clone(filtered);
        }
      } catch (e) { return Promise.resolve({ data: null, error: { message: String(e) } }).then(resolve, reject); }
      return Promise.resolve({ data, error: null, count: data.length }).then(resolve, reject);
    },
  };
  return api;
}

/**
 * عميل التجربة. يدعم ما تستدعيه اللوحة فعلًا:
 * الجداول السبعة، ودالتَي تسجيل الدفعة والتراجع، وترقيم الفواتير.
 */
export function sandboxClient(store: SandboxStore) {
  /* (24 نوفمبر 2026) أرقام سندات القبض كما في القاعدة (schema-v80: RC-00001):
     كانت دفعات التجربة بلا رقم، فينكسر «سند قبض» في أهم لحظة للزائر. */
  const rcLabel = (n: number) => `RC-${n < 100000 ? String(n).padStart(5, "0") : n}`;
  let rcSeq = 0;
  const nextRc = () => rcLabel(++rcSeq);
  store.payments
    .filter((x) => Number(x.amount) > 0 && !x.reverses && !x.association_id)
    .sort((a, b) => String(a.created_at || a.paid_on || "").localeCompare(String(b.created_at || b.paid_on || "")))
    .forEach((x) => { if (!x.receipt_no) x.receipt_no = nextRc(); });
  /* عكس دفعة بعينها — مشترك بين «عكس» و«تراجع عن آخر دفعة» */
  const reversePay = (payId: string): { data: any; error: any } => {
      const pay = store.payments.find((x) => x.id === payId);
      if (!pay) return { data: null, error: { message: "الدفعة غير موجودة" } };
      if (!(Number(pay.amount) > 0)) return { data: null, error: { message: "هذا الصفّ عكسٌ أصلًا ولا يُعكس" } };
      if (store.payments.some((x) => x.reverses === pay.id)) return { data: null, error: { message: "سبق عكس هذه الدفعة" } };
      const amt = Number(pay.amount);
      let out: any = { reversed: amt, paid_on: pay.paid_on };
      if (pay.past_tenancy_id) {
        const a = (store.past_tenancies || []).find((x) => x.id === pay.past_tenancy_id);
        if (a) { if (pay.applies_to === "past_debt") a.debt_paid = r2(a.debt_paid - amt); else a.debt_amount = r2(a.debt_amount + amt);
                 if (a.debt_status === "settled") a.debt_status = "open"; }
      } else {
        const t = store.tenants.find((x) => x.id === pay.tenant_id);
        if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
        if (pay.applies_to === "carried") t.carried_debt = r2((Number(t.carried_debt) || 0) + amt);
        else {
          const rent = Number(t.rent_amount) || 0;
          const credit = Math.max(0, r2((Number(t.paid_periods) || 0) * rent + (Number(t.partial_amount) || 0) - amt));
          t.paid_periods = rent > 0 ? Math.floor(credit / rent + 1e-9) : 0;
          t.partial_amount = rent > 0 ? r2(credit - t.paid_periods * rent) : 0;
          out = { ...out, paid_periods: t.paid_periods, partial_amount: t.partial_amount };
        }
      }
      const id = `sb_pay_${Math.random().toString(36).slice(2, 10)}`;
      store.payments = [{ id, tenant_id: pay.tenant_id ?? null, past_tenancy_id: pay.past_tenancy_id ?? null, property_id: pay.property_id,
        paid_on: pay.paid_on, amount: -amt, method: "other", note: `عكس دفعة ${pay.paid_on}`, periods_covered: 0,
        reverses: pay.id, applies_to: pay.applies_to || "rent", payer_name: pay.payer_name, unit_label: pay.unit_label,
        created_at: new Date().toISOString() }, ...store.payments];
      const prop = store.properties.find((p) => p.id === pay.property_id);
      if (prop) prop.collected = (Number(prop.collected) || 0) - amt;
      return { data: { ...out, payment_id: id }, error: null };
  };
  const api: any = {
    from: (name: string) => table(store, name as keyof SandboxStore),
    auth: { getUser: async () => ({ data: { user: { id: "demo-user" } } }) },
    rpc: async (fn: string, args: any = {}) => {
      if (fn === "watheq_record_payment") {
        const t = store.tenants.find((x) => x.id === args.p_tenant);
        if (!t) return { data: null, error: { message: "العقد غير موجود" } };
        const rent = Number(t.rent_amount) || 0;
        if (rent <= 0) return { data: null, error: { message: "دفعة الإيجار غير محدّدة" } };
        const pool = Math.max(0, Number(t.partial_amount) || 0) + Number(args.p_amount || 0);
        const completed = Math.floor(pool / rent);
        t.partial_amount = r2(pool - completed * rent);
        t.paid_periods = Math.max(0, (Number(t.paid_periods) || 0) + completed);
        const payId = `sb_pay_${Math.random().toString(36).slice(2, 10)}`;
        const receiptNo = nextRc();
        store.payments = [{
          id: payId, receipt_no: receiptNo, tenant_id: t.id, property_id: t.property_id,
          paid_on: args.p_paid_on || new Date().toISOString().slice(0, 10), amount: args.p_amount,
          method: args.p_method || "transfer", note: args.p_note ?? null, reference: args.p_reference ?? null,
          periods_covered: completed, created_at: new Date().toISOString(),
        }, ...store.payments];
        const prop = store.properties.find((p) => p.id === t.property_id);
        if (prop) prop.collected = (Number(prop.collected) || 0) + Number(args.p_amount || 0);
        return { data: { paid_periods: t.paid_periods, partial_amount: t.partial_amount, completed, payment_id: payId, receipt_no: receiptNo }, error: null };
      }
      /* «تراجع عن آخر دفعة» بمنطق القاعدة (schema-v44/v45). كانت التجربة تُنقص
         العدّاد قسطًا كاملًا وتُبقي الجزئي ولا تكتب في الدفتر — عطل v43 نفسه. */
      if (fn === "watheq_undo_payment") {
        const t = store.tenants.find((x) => x.id === args.p_tenant);
        if (!t) return { data: null, error: { message: "العقد غير موجود" } };
        const rent = Number(t.rent_amount) || 0;
        const credit = (Number(t.paid_periods) || 0) * rent + (Number(t.partial_amount) || 0);
        const b = t.term_started_at && !/infinity/.test(String(t.term_started_at)) ? String(t.term_started_at) : "";
        const live = store.payments
          .filter((x) => x.tenant_id === t.id && Number(x.amount) > 0 && (x.applies_to || "rent") === "rent"
            && !store.payments.some((r) => r.reverses === x.id) && (!b || String(x.created_at || "") >= b))
          /* دفعات التجربة الأولية بلا وقت إنشاء: تاريخ السداد يرتّبها، والمسجَّلة أثناء التجربة
             (بوقت إنشاء) أحدث منها دائمًا */
          .sort((a, c) => String(c.created_at || c.paid_on || "").localeCompare(String(a.created_at || a.paid_on || "")))[0];
        if (!live && credit <= 0) return { data: null, error: { message: "لا دفعات مسجّلة للتراجع عنها" } };
        if (live) return reversePay(live.id);
        const c2 = Math.max(0, r2(credit - rent));                       // رصيد افتتاحي: دفعة من العدّاد بلا نقد
        t.paid_periods = rent > 0 ? Math.floor(c2 / rent + 1e-9) : 0;
        t.partial_amount = rent > 0 ? r2(c2 - t.paid_periods * rent) : 0;
        return { data: { paid_periods: t.paid_periods, partial_amount: t.partial_amount, reversed: 0, opening_balance: true }, error: null };
      }
      /* إعادة التأجير وديون السابقين (schema-v45) — نسخ مبسّطة تُبقي التجربة
         متسقة: كانت الدالة المجهولة تُرجع «نجاحًا» صامتًا فيعود القديم عند التحديث */
      /* عكس دفعة بعينها — بحساب الرصيد نفسه في القاعدة (schema-v44/v45): الرصيد
         ناقص المبلغ ثم يوزَّع. كانت التجربة تُرجع «نجاحًا» صامتًا فيظهر سطر
         سالب والعدّاد لم يتغيّر. */
      if (fn === "watheq_reverse_payment") return reversePay(args.p_payment);
      /* (v88) تعديل دفعة من المدير — المعادلة نفسها في القاعدة: المدفوع الكلي ± الفرق ثم التوزيع */
      if (fn === "watheq_edit_payment") {
        const pay = store.payments.find((x) => x.id === args.p_payment);
        if (!pay) return { data: null, error: { message: "الدفعة غير موجودة" } };
        if (Number(pay.amount) <= 0 || pay.reverses) return { data: null, error: { message: "هذا صفّ عكس ولا يُعدَّل" } };
        if (store.payments.some((r) => r.reverses === pay.id)) return { data: null, error: { message: "هذه الدفعة معكوسة — لا تُعدَّل" } };
        const amt = r2(Number(args.p_amount) || 0);
        if (amt <= 0) return { data: null, error: { message: "المبلغ يجب أن يكون أكبر من صفر" } };
        const delta = r2(amt - Number(pay.amount));
        if (Math.abs(delta) >= 0.005) {
          if (pay.past_tenancy_id) return { data: null, error: { message: "دفعة مستأجر سابق — مبلغها لا يُعدَّل؛ اعكسها وسجّل الصحيح" } };
          const t = store.tenants.find((x) => x.id === pay.tenant_id);
          if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
          if (pay.applies_to === "carried") {
            const c = r2((Number(t.carried_debt) || 0) - delta);
            if (c < 0) return { data: null, error: { message: "المبلغ الجديد أكبر من الدين المرحّل المتبقي" } };
            t.carried_debt = c;
          } else {
            const rent = Number(t.rent_amount) || 0;
            if (rent <= 0) return { data: null, error: { message: "دفعة الإيجار غير محدّدة لهذا العقد" } };
            const credit = Math.max(0, r2((Number(t.paid_periods) || 0) * rent + (Number(t.partial_amount) || 0) + delta));
            const paid = Math.floor(credit / rent + 1e-9);
            pay.periods_covered = Math.max(0, (Number(pay.periods_covered) || 0) + (paid - (Number(t.paid_periods) || 0)));
            t.paid_periods = paid; t.partial_amount = r2(credit - paid * rent);
          }
          const prop = store.properties.find((p) => p.id === pay.property_id);
          if (prop) prop.collected = r2((Number(prop.collected) || 0) + delta);
        }
        Object.assign(pay, { amount: amt, method: args.p_method || pay.method, paid_on: args.p_paid_on || pay.paid_on,
          reference: args.p_reference ?? null, note: args.p_note ?? null });
        return { data: { changed: true, payment_id: pay.id, amount: amt, delta }, error: null };
      }
      /* (v122) تسوية الضمان عند الإخلاء — نسخة مبسّطة من الدالة: دفعة إيجار، والتلفيات دين يُسدَّد منها ما يغطيه الضمان، وقيود الأمانات */
      if (fn === "watheq_settle_deposit") {
        const t: any = store.tenants.find((x) => x.id === args.p_tenant);
        if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
        if (t.deposit_settled_at) return { data: null, error: { message: "سُوّي مبلغ الضمان لهذا العقد من قبل — لا يُسوّى مرتين" } };
        const n = (k: string) => r2(Number(args[k]) || 0);
        const applied = r2(n("p_rent_gross") + n("p_carried") + n("p_damages_paid"));
        if (applied + n("p_refund") > n("p_deposit") + 0.005) return { data: null, error: { message: "المخصوم والمردود أكبر من مبلغ الضمان" } };
        const out: any = {};
        if (n("p_rent") > 0) {
          const r = await api.rpc("watheq_record_payment", { p_tenant: t.id, p_amount: n("p_rent"), p_method: "other", p_note: "من مبلغ الضمان عند الإخلاء", p_paid_on: args.p_on, p_reference: "الضمان" });
          if (r.error) return r; out.rent_payment_id = (r.data as any)?.payment_id;
        }
        if (n("p_deductions") > 0) t.carried_debt = r2((Number(t.carried_debt) || 0) + n("p_deductions"));
        /* (v126) المتأخرات السابقة والتلفيات دفعتان؛ التعويض بلا أتعاب افتراضيًّا (إعداد المكتب) */
        for (const [k, note, exempt] of [["p_carried", "من مبلغ الضمان: متأخرات سابقة", false], ["p_damages_paid", "من مبلغ الضمان: تعويض تلفيات", !(store as any).fee_on_damages]] as const) {
          if (!(n(k) > 0)) continue;
          const r = await api.rpc("watheq_record_carried_payment", { p_tenant: t.id, p_amount: n(k), p_paid_on: args.p_on, p_method: "other", p_reference: "الضمان" });
          if (r.error) return r;
          const id = (r.data as any)?.payment_id;
          if (k === "p_carried") out.carried_payment_id = id; else out.damages_payment_id = id;
          const pay: any = store.payments.find((x) => x.id === id); if (pay) { pay.note = note; pay.fee_exempt = exempt; }
        }
        const tl: any[] = (store.trust_ledger ||= []);
        const held = Math.max(0, r2(tl.filter((x) => x.tenant_id === t.id).reduce((a, x) => a + (x.kind === "deposit_in" ? 1 : x.kind === "deposit_out" || x.kind === "deposit_applied" ? -1 : 0) * Math.abs(Number(x.amount) || 0), 0)));
        const tApplied = Math.min(applied, held);
        const mk = (kind: string, amount: number, note: string, method: string) => {
          const no = `TV-${String(tl.filter((x) => x.doc_no && String(x.doc_no).startsWith("TV-")).length + 1).padStart(5, "0")}`;
          tl.unshift({ id: `sb_tr_${Math.random().toString(36).slice(2, 10)}`, property_id: t.property_id, tenant_id: t.id, unit: t.unit, kind, amount,
            entry_on: args.p_on, method, party: t.name, note, doc_no: no, created_at: new Date().toISOString() });
          return no;
        };
        if (tApplied > 0) out.trust_applied_doc = mk("deposit_applied", tApplied, "خُصم من الضمان عند الإخلاء", "other");
        out.trust_applied = tApplied;
        const tRefund = args.p_refund_now ? Math.min(n("p_refund"), Math.max(0, r2(held - tApplied))) : 0;
        if (tRefund > 0) out.trust_refund_doc = mk("deposit_out", tRefund, "ردّ باقي الضمان عند الإخلاء", args.p_refund_method || "transfer");
        out.trust_refund = tRefund;
        Object.assign(t, { deposit_amount: n("p_deposit"), deposit_deductions: n("p_deductions"), deposit_settled_at: new Date().toISOString() });
        out.debt_left = r2(Number(t.carried_debt) || 0);
        return { data: out, error: null };
      }
      if (fn === "watheq_relet_unit") {
        const t = store.tenants.find((x) => x.id === args.p_tenant);
        if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
        if (String(t.status) !== "vacated") return { data: null, error: { message: "سجّل إخلاء المستأجر الحالي أولًا" } };
        if (!String(args.p_new?.name || "").trim()) return { data: null, error: { message: "اسم المستأجر الجديد مطلوب" } };
        const debt = Math.max(0, r2(Number(args.p_debt) || 0));
        const arch = { id: `sb_past_${Math.random().toString(36).slice(2, 10)}`, property_id: t.property_id, unit_row_id: t.id,
          unit: t.unit, name: t.name || "مستأجر سابق", phone: t.phone ?? null, national_id: t.national_id ?? null,
          debt_amount: debt, debt_paid: 0, debt_status: debt > 0 ? "open" : "settled", debt_note: null,
          archived_at: new Date().toISOString(), legacy: false };
        (store.past_tenancies ||= []).unshift(arch);
        let moved = 0;
        for (const x of store.payments) if (x.tenant_id === t.id) {
          x.past_tenancy_id = arch.id; x.payer_name = x.payer_name || t.name; x.unit_label = x.unit_label || t.unit; x.tenant_id = null; moved++;
        }
        /* (v122) قيود أمانات السابق تنتقل معه */
        for (const x of (store.trust_ledger || []) as any[]) if (x.tenant_id === t.id) {
          x.past_tenancy_id = arch.id; x.party = x.party || t.name; x.unit = x.unit || t.unit; x.tenant_id = null;
        }
        (t as any).deposit_settled_at = null;
        const keep = ["name","phone","national_id","rent_amount","contract_start","payment_frequency","contract_periods","contract_end",
          "billing_anchor_day","contract_no","calendar","vat_mode","first_due","unit_type","rooms","baths","acs","elec_account",
          "water_account","meter_elec_in","meter_water_in","deposit_amount","unit",
          /* (v141) ما يخصّ الجديد ويُفرَّغ إن لم يُرسَل */
          "phone2","vat_number","billing_address","last_installment","msg_lang"];
        const pn = { phone2: null, vat_number: null, billing_address: null, last_installment: null, ...(args.p_new || {}) };
        for (const k of keep) if (k in pn) (t as any)[k] = (pn as any)[k];
        Object.assign(t, { status: "active", paid_periods: 0, partial_amount: 0, carried_debt: 0, carried_debt_note: null,
          move_out_date: null, notice_date: null, deposit_deductions: 0, meter_elec_out: null, meter_water_out: null,
          turnover_checklist: [], litigation: false, enforcement_no: null, enforcement_order: null, deposit_notes: null,
          debt_status: null, debt_note: null, debt_since: null });
        return { data: { past_tenancy_id: arch.id, payments_moved: moved, debt }, error: null };
      }
      if (fn === "watheq_record_past_payment") {
        const a = (store.past_tenancies || []).find((x) => x.id === args.p_past);
        if (!a) return { data: null, error: { message: "السجل غير موجود" } };
        const amt = r2(Number(args.p_amount) || 0), left = r2(a.debt_amount - a.debt_paid);
        if (amt <= 0) return { data: null, error: { message: "المبلغ يجب أن يكون أكبر من صفر" } };
        if (amt > left + 0.005) return { data: null, error: { message: `المبلغ أكبر من المتبقي (${left})` } };
        store.payments = [{ id: `sb_pay_${Math.random().toString(36).slice(2, 10)}`, tenant_id: null, past_tenancy_id: a.id,
          property_id: a.property_id, paid_on: args.p_paid_on || new Date().toISOString().slice(0, 10), amount: amt,
          method: "transfer", note: "سداد دين مستأجر سابق", periods_covered: 0, payer_name: a.name, unit_label: a.unit,
          applies_to: "past_debt", created_at: new Date().toISOString() }, ...store.payments];
        a.debt_paid = r2(a.debt_paid + amt); if (a.debt_paid >= a.debt_amount - 0.005) a.debt_status = "settled";
        const prop = store.properties.find((p) => p.id === a.property_id);
        if (prop) prop.collected = (Number(prop.collected) || 0) + amt;
        return { data: { debt_paid: a.debt_paid, remaining: r2(a.debt_amount - a.debt_paid) }, error: null };
      }
      if (fn === "watheq_set_past_debt") {
        const a = (store.past_tenancies || []).find((x) => x.id === args.p_past);
        if (!a) return { data: null, error: { message: "السجل غير موجود" } };
        if (args.p_status === "settled" && a.debt_paid < a.debt_amount - 0.005)
          return { data: null, error: { message: `بقي ${r2(a.debt_amount - a.debt_paid)} — سجّل سداده، أو اختر «شُطب»` } };
        a.debt_status = args.p_status; if (args.p_note) a.debt_note = args.p_note;
        return { data: { status: a.debt_status }, error: null };
      }
      if (fn === "watheq_record_carried_payment") {
        const t = store.tenants.find((x) => x.id === args.p_tenant);
        const amt = r2(Number(args.p_amount) || 0);
        if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
        if (amt <= 0 || amt > (Number(t.carried_debt) || 0) + 0.005) return { data: null, error: { message: "المبلغ أكبر من المتأخرات السابقة" } };
        store.payments = [{ id: `sb_pay_${Math.random().toString(36).slice(2, 10)}`, tenant_id: t.id, property_id: t.property_id,
          paid_on: args.p_paid_on || new Date().toISOString().slice(0, 10), amount: amt, method: args.p_method || "transfer",
          reference: args.p_reference ?? null, note: "سداد متأخرات سابقة", periods_covered: 0, payer_name: t.name, unit_label: t.unit, applies_to: "carried",
          created_at: new Date().toISOString() }, ...store.payments];
        t.carried_debt = r2((Number(t.carried_debt) || 0) - amt);
        const prop = store.properties.find((p) => p.id === t.property_id);
        if (prop) prop.collected = (Number(prop.collected) || 0) + amt;
        return { data: { remaining: t.carried_debt }, error: null };
      }
      if (fn === "watheq_write_off_carried") {          // جزئي بـ p_amount (schema-v48)، وإلا الكل
        const t = store.tenants.find((x) => x.id === args.p_tenant);
        const cur = Number(t?.carried_debt) || 0;
        if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
        if (!String(args.p_note || "").trim()) return { data: null, error: { message: "اذكر سبب الشطب" } };
        if (cur <= 0) return { data: null, error: { message: "لا متأخرات سابقة على هذه الوحدة" } };
        const amt = r2(args.p_amount == null ? cur : Number(args.p_amount));
        if (!(amt > 0) || amt > cur + 0.005) return { data: null, error: { message: "المبلغ أكبر من المتأخرات السابقة" } };
        t.carried_debt = r2(cur - amt);
        return { data: { written_off: amt, carried_debt: t.carried_debt }, error: null };
      }

      /* بصيغة القاعدة نفسها — رقمٌ خام كان يُسقط الواجهة إلى رقم افتراضي */
      if (fn === "next_invoice_no")                    // التالي بعد ما صدر في التجربة
        return { data: `INV-${new Date().getFullYear()}-${String((store.invoices || []).length + 1).padStart(4, "0")}`, error: null };
      /* (v95) الإلغاء بإشعار دائن — نفس قواعد القاعدة: سبب إلزامي، لا إلغاء مرتين، نفس التسلسل */
      if (fn === "watheq_void_invoice") {
        const list = store.invoices || [];
        const v: any = list.find((x: any) => x.id === args.p_invoice);
        const why = String(args.p_reason || "").trim();
        if (!v) return { data: null, error: { message: "الفاتورة غير موجودة." } };
        if (v.doc_type === "credit_note") return { data: null, error: { message: "الإشعار الدائن لا يُلغى." } };
        if (v.status === "void") return { data: null, error: { message: "الفاتورة ملغاة من قبل." } };
        if (why.length < 3) return { data: null, error: { message: "اكتب سبب الإلغاء (٣ أحرف على الأقل)." } };
        const no = `CN-${new Date().getFullYear()}-${String(list.length + 1).padStart(4, "0")}`;
        const cn = { ...v, id: `sb_invoices_${Math.random().toString(36).slice(2, 10)}`, invoice_no: no, doc_type: "credit_note",
          ref_invoice_id: v.id, reason: why, status: "issued", issue_date: new Date().toISOString().slice(0, 10), due_date: null, created_at: new Date().toISOString() };
        v.status = "void"; v.voided_at = new Date().toISOString();
        store.invoices = [cn, ...list];
        return { data: { id: cn.id, invoice_no: no }, error: null };
      }
      if (fn === "watheq_log_meter_notice") {
        const t = store.tenants.find((x) => x.id === args.p_tenant);
        if (!t) return { data: null, error: { message: "الوحدة غير موجودة" } };
        const at = new Date().toISOString();
        const same = (t.elec_notice_name ?? "") === String(t.name || "").trim() && (t.elec_notice_account ?? "") === String(t.elec_account || "").trim();
        t.elec_notice_at = at; t.elec_notice_count = same ? (Number(t.elec_notice_count) || 0) + 1 : 1;
        t.elec_notice_name = String(t.name || "").trim(); t.elec_notice_account = String(t.elec_account || "").trim();
        return { data: at, error: null };
      }
      if (fn === "watheq_my_office") return { data: [{ office: "demo-user", role: "owner", perms: {} }], error: null };
      /* (v102) نقل دفعة بين الأقساط والدين المرحَّل — عكس ثم تسجيل بنفس منطق القاعدة،
         ويُتحقق من الدين قبل العكس لأن التجربة بلا معاملات تتراجع */
      /* (v138) تعديل مصروف له سند: نفس الرقم ويُعلَّم معدّلًا — نحاكي القاعدة */
      if (fn === "watheq_expense_edit_voucher") {
        const x = store.expenses.find((e) => e.id === args.p_id);
        if (!x || !x.voucher_no) return { data: null, error: { message: "المصروف أو سنده غير موجود" } };
        const reason = String(args.p_reason || "").trim();
        if (reason.length < 3) return { data: null, error: { message: "اكتب سبب التعديل" } };
        const patch = args.p_patch || {};
        if ("amount" in patch && !(Number(patch.amount) > 0)) return { data: null, error: { message: "المبلغ يجب أن يكون أكبر من صفر" } };
        const prev: Row = { amount: x.amount, spent_on: x.spent_on, payee_name: x.payee_name ?? null, payee_ref: x.payee_ref ?? null };
        if ("payee_name" in patch && !String(patch.payee_name || "").trim()) return { data: null, error: { message: "سند الصرف يحتاج اسم المستلم" } };
        Object.assign(x, patch);
        x.voucher_rev = (Number(x.voucher_rev) || 0) + 1;
        x.voucher_revised_on = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
        store.expense_voucher_voids = [...(store.expense_voucher_voids || []), { id: `sb_void_${Math.random().toString(36).slice(2, 10)}`, expense_id: x.id, property_id: x.property_id,
          voucher_no: x.voucher_no, replaced_by: x.voucher_no, rev: x.voucher_rev, reason, prev_values: prev, voided_at: new Date().toISOString() }];
        return { data: { ...clone(x), revised_voucher: x.voucher_no }, error: null };
      }
      if (fn === "watheq_reclassify_payment") {
        const pay = store.payments.find((x) => x.id === args.p_payment);
        if (!pay) return { data: null, error: { message: "الدفعة غير موجودة" } };
        const from = pay.applies_to || "rent", to = args.p_to;
        if (!["rent", "carried"].includes(to) || from === to || !(Number(pay.amount) > 0) || pay.past_tenancy_id)
          return { data: null, error: { message: "تُنقل دفعات الإيجار والمتأخرات السابقة للوحدة الحالية فقط" } };
        const t = store.tenants.find((x) => x.id === pay.tenant_id);
        if (to === "carried" && Number(pay.amount) > (Number(t?.carried_debt) || 0) + 0.005)
          return { data: null, error: { message: "المبلغ أكبر من المتأخرات السابقة" } };
        const rev = reversePay(pay.id);
        if (rev.error) return rev;
        const rec = to === "carried"
          ? await api.rpc("watheq_record_carried_payment", { p_tenant: pay.tenant_id, p_amount: pay.amount, p_paid_on: pay.paid_on, p_method: pay.method, p_reference: pay.reference })
          : await api.rpc("watheq_record_payment", { p_tenant: pay.tenant_id, p_amount: pay.amount, p_paid_on: pay.paid_on, p_method: pay.method, p_reference: pay.reference });
        if (rec.error) return rec;
        const np = store.payments[0];
        np.note = [to === "carried" ? "سداد متأخرات سابقة" : "", `منقولة من ${from === "rent" ? "الأقساط" : "المتأخرات السابقة"}`].filter(Boolean).join(" — ");
        return { data: { payment_id: np.id, from, to }, error: null };
      }
      return { data: null, error: null };
    },
  };
  return api;
}
