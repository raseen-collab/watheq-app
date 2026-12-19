/**
 * (v121، قرار عبيد 10 ديسمبر 2026) «حساب المالك الجاري».
 *   الرصيد الختامي = المرحَّل + حركة الفترة − المحوَّل للمالك + المستلَم من المالك
 *   المرحَّل       = الرصيد الافتتاحي + حركات [as_of، بداية الفترة) − صافي تحويلات تلك المدة
 * «حركة الفترة» = «المستحق تحويله للمالك» في الكشوف (ownerSectionsDelta) — لا تُخزَّن، فأي
 * تصحيح لاحق على دفعة أو مصروف يظهر في الرصيد تلقائيًّا.
 * موجب = للمالك عند المكتب · سالب = للمكتب على المالك.
 * يعمل بعميل المتصفح (RLS) وبعميل الخادم في رابط المالك (officeId يحصر المكتب).
 */
import { ownerSectionsDelta, toOwnerReportPayment, type OwnerStatementSection, type OwnerAccountBlock } from "./documents";
import { fetchAllRows } from "./fetch-all";
import { feeAt, type FeeHistoryRow } from "./expenses";

export type OwnerTransfer = {
  id: string; user_id: string; owner_key: string; direction: "to_owner" | "from_owner"; amount: number;
  transferred_on: string; method?: string | null; reference?: string | null; note?: string | null;
  voucher_no?: string | null; reverses?: string | null; created_at?: string | null;
};
export type OwnerOpening = { id: string; user_id: string; owner_key: string; as_of: string; amount: number; note?: string | null };

/** مفتاح المالك = الاسم كما في properties.owner_name بعد ضمّ المسافات وتقليمها (كالقاعدة) */
export const ownerKeyOf = (name: string | null | undefined) => String(name || "").replace(/\s+/g, " ").trim();

/** (v145) مطابقة الأسماء بلا اعتبار لاختلاف الإملاء: ة/ه · ى/ي · أ/إ/آ/ٱ/ا · التشكيل والتطويل · حالة الأحرف.
 *  تصحيح «عائشة» إلى «عائشه» لا يقطع رابط المالك. مطابقة لـ watheq_norm_name في القاعدة. */
export const nameMatchKey = (name: string | null | undefined) =>
  ownerKeyOf(name).replace(/[\u064B-\u0652\u0640]/g, "").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[أإآٱ]/g, "ا").replace(/\s+/g, " ").trim().toLowerCase();
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const dayBefore = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/** صافي التحويلات: ما حُوِّل للمالك (يُنقص رصيده) وما استُلم منه (يزيده). العكس سالب فيلغي أصله */
export function transfersNet(list: Pick<OwnerTransfer, "direction" | "amount">[]) {
  let out = 0, inn = 0;
  for (const x of list) { if (x.direction === "to_owner") out += Number(x.amount) || 0; else inn += Number(x.amount) || 0; }
  return { out: r2(out), in: r2(inn), net: r2(inn - out) };
}

/** الحساب من أرقام جاهزة (يُختبر وحده) */
export function accountFrom(a: { opening: OwnerOpening | null; deltaBefore: number; transfersBefore: Pick<OwnerTransfer, "direction" | "amount">[];
  delta: number; transfersIn: OwnerTransfer[] }): OwnerAccountBlock {
  const carryIn = a.opening ? r2(Number(a.opening.amount) + a.deltaBefore + transfersNet(a.transfersBefore).net) : 0;
  const closing = r2(carryIn + a.delta + transfersNet(a.transfersIn).net);
  return { asOf: a.opening?.as_of || null, opening: r2(Number(a.opening?.amount) || 0), carryIn, delta: r2(a.delta),
    transfers: a.transfersIn.map((x) => ({ transferred_on: x.transferred_on, direction: x.direction, amount: Number(x.amount), voucher_no: x.voucher_no, reference: x.reference, method: x.method })),
    closing };
}

/**
 * يجلب الافتتاحي والتحويلات (ومعاملات ما قبل الفترة إن لزم) ويحسب الحساب.
 * props: عقارات المالك بوحداتها (كما في الكشف). delta: حركة الفترة المحسوبة سلفًا من أقسام الكشف.
 * يرجع { block } أو { notice } إن بدأ الحساب بعد بداية الفترة، أو { error }.
 */
export async function loadOwnerAccount(db: any, o: {
  officeId?: string | null; ownerKey: string; props: OwnerStatementSection["property"][]; from: string; to: string;
  issuer: any; pastVat?: OwnerStatementSection["pastVat"]; delta: number;
  /** (v123) تاريخ نسبة الأتعاب — المرحَّل يُحسب بالنسبة السارية قبل الفترة */
  feeHistory?: FeeHistoryRow[];
}): Promise<{ block?: OwnerAccountBlock; notice?: string; opening?: OwnerOpening | null; transfers?: OwnerTransfer[]; error?: string }> {
  const key = ownerKeyOf(o.ownerKey);
  if (!key) return { error: "لا اسم مالك" };
  const scope = (q: any) => (o.officeId ? q.eq("user_id", o.officeId) : q);
  const op = await scope(db.from("owner_opening_balances").select("*").eq("owner_key", key)).maybeSingle();
  if (op.error) return { error: /does not exist|schema cache/i.test(op.error.message) ? "حساب المالك الجاري غير مفعّل بعد" : op.error.message };
  const opening = (op.data || null) as OwnerOpening | null;
  const tq = await scope(db.from("owner_transfers").select("*").eq("owner_key", key).lte("transferred_on", o.to)
    .order("transferred_on", { ascending: true }).order("created_at", { ascending: true }).limit(5000));
  if (tq.error) return { error: tq.error.message };
  const all = (tq.data || []) as OwnerTransfer[];
  if (opening && opening.as_of > o.from) {
    return { opening, transfers: all, notice: `الحساب الجاري لهذا المالك يبدأ من ${opening.as_of} — اختر فترة تبدأ منه أو بعده ليظهر الرصيد المرحَّل.` };
  }
  const start = opening?.as_of || o.from;
  const transfersIn = all.filter((x) => x.transferred_on >= o.from && x.transferred_on >= start);
  const transfersBefore = opening ? all.filter((x) => x.transferred_on >= opening.as_of && x.transferred_on < o.from) : [];
  let deltaBefore = 0;
  if (opening && opening.as_of < o.from) {
    const ids = o.props.map((p: any) => p.id as string);
    const to0 = dayBefore(o.from);
    try {
      const limit = (q: any) => scope(q.in("property_id", ids));
      const [pays, exps] = await Promise.all([
        fetchAllRows(db, "payments", "*", (q: any) => limit(q).gte("paid_on", opening.as_of).lte("paid_on", to0)),
        fetchAllRows(db, "expenses", "*", (q: any) => limit(q).gte("spent_on", opening.as_of).lte("spent_on", to0)),
      ]);
      const sections: OwnerStatementSection[] = o.props.map((p0) => {
        const p: any = feeAt(p0 as any, o.feeHistory, to0);
        const byId: Record<string, any> = {}; (p.tenants || []).forEach((t: any) => { byId[t.id] = t; });
        return { property: p, payments: (pays as any[]).filter((x) => x.property_id === (p as any).id).map((x) => toOwnerReportPayment(x, byId)),
          expenses: (exps as any[]).filter((x) => x.property_id === (p as any).id), fee_pct: (p as any).mgmt_fee_pct, pastVat: o.pastVat };
      });
      deltaBefore = ownerSectionsDelta(sections, { from: opening.as_of, to: to0 }, o.issuer).value;
    } catch (e: any) {
      return { error: `تعذّر حساب الرصيد المرحَّل: ${e?.message || e}` };
    }
  }
  return { opening, transfers: all, block: accountFrom({ opening, deltaBefore, transfersBefore, delta: o.delta, transfersIn }) };
}
