// ============================================================
// وثيق — حساب «كشف التحصيل» (كان داخل CollectionStatementModal)
//
// نُقل هنا ليستعمله المكوّن وتختبره الدراسة بالمنطق نفسه. وأُصلح فيه:
//  • الصافي بمعادلة تقرير المالك نفسها (ownerNet): كان «المسجَّل − المصروفات»
//    فلا يطرح ضريبة الهيئة ولا الأتعاب — فللمالك ثلاثة «صافٍ» في ثلاثة مستندات.
//  • المصروفات: ما على المالك (billable) أيًّا كان دافعها — كان يستبعد ما
//    دفعه المكتب عن المالك ليسترده، فيخالف تقرير المالك.
//  • ترقيم الأقساط من بداية مدة العقد لا من بداية الفترة: كشف يوليو كان
//    يسمّي أول دفعة فيه «القسط الأول» وهي السابعة.
//  • دفعات الدين (مرحَّل/سابق) ودفعات مدة سابقة تُسمّى بما هي، لا أقساطًا.
// ============================================================
import { feeVatRateOf, ownerNet, feeExemptOf, feeSpecOf, feeTimes } from "@/lib/expenses";
import { vatOfPaymentsFor, type PastVat } from "@/lib/documents";
import { installmentsSum, defaultTermPeriods, type Frequency } from "@/lib/contracts";

/** أقساط العقد بأطوالها (القسط الأخير المختلف بقيمته) — للترقيم في كشف التحصيل */
const termOf = (t: any) => ({ ...t, contract_periods: Number(t.contract_periods) > 0 ? Number(t.contract_periods) : defaultTermPeriods((t.payment_frequency || "monthly") as Frequency) });
/** عدد الأقساط المغطّاة كاملة برصيد c — (تدقيق R8) يحترم القسط الأخير المختلف */
function coveredBy(t: any, c: number): number {
  const rent = Number(t.rent_amount) || 0; if (rent <= 0) return 0;
  let n = Math.max(0, Math.floor(c / rent + 1e-9));
  for (let g = 0; g < 4 && n > 0 && installmentsSum(t, n) > c + 0.005; g++) n--;
  for (let g = 0; g < 4 && installmentsSum(t, n + 1) <= c + 0.005; g++) n++;
  return n;
}

export type CollectionRowX = {
  property: string; unit: string | null; tenant: string | null; paid_on: string; amount: number;
  statement: string; contract_no: string | null; calendar?: string | null;
  /** (v107) 'office' | 'owner' — المالك استلمها مباشرة */
  received_by?: string | null;
  /** للاختبار: نطاق الأقساط الذي غطّته الدفعة، أو نوعها إن لم تكن قسطًا */
  _from?: number; _to?: number; _kind?: "rent" | "carried" | "past" | "old_term" | "adjust";
};

const ORD = ["", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر", "الحادي عشر", "الثاني عشر"];
const ord = (n: number) => (ORD[n] ? `القسط ${ORD[n]}` : `القسط رقم ${n}`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const sarF = (n: number) => { const v = Math.abs(Number(n) || 0); return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const inTerm = (x: any, t: any) => {
  const b = t?.term_started_at ? String(t.term_started_at) : null;
  return !b || /infinity/.test(b) || String(x.created_at || "") >= b;
};

export function buildCollection(input: {
  periodPayments: any[];            // دفعات الفترة (كل الأنواع، مرتّبة بالتاريخ)
  allTenantPayments: any[];         // كل دفعات الساكنين الحاليين (كل الأوقات) — للترقيم
  expenses: any[];                  // مصروفات الفترة (كل الحقول)
  tenants: any[];                   // صفوف الساكنين الحاليين (كل الحقول)
  properties: any[];                // العقارات (بإعدادات الضريبة ونسبة الأتعاب)
  pastVat?: PastVat;
  issuer?: { vat_number?: string | null };
  from: string;
  /** (v86) نهاية الفترة — لحساب مرات استحقاق الأتعاب الثابتة؛ بدونه تُعدّ مرة واحدة */
  to?: string;
}) {
  const { periodPayments, allTenantPayments, expenses, tenants, properties, pastVat, issuer, from, to } = input;
  const pName: Record<string, string> = Object.fromEntries((properties || []).map((p: any) => [p.id, p.name]));
  const tById: Record<string, any> = Object.fromEntries((tenants || []).map((t: any) => [t.id, t]));

  // ── إسقاط الدفعة المعكوسة مع عكسها (المنطق السابق كما هو) ──
  const positives = (periodPayments || []).filter((x: any) => Number(x.amount) > 0);
  const reversals = (periodPayments || []).filter((x: any) => Number(x.amount) < 0);
  const dropped = new Set<string>(); const unmatched: any[] = [];
  for (const rev of reversals) {
    const amt = Math.abs(Number(rev.amount));
    const hit = (rev.reverses && positives.find((x: any) => !dropped.has(x.id) && x.id === rev.reverses))
      || positives.find((x: any) => !dropped.has(x.id) && String(x.tenant_id) === String(rev.tenant_id) && Math.abs(Number(x.amount) - amt) < 0.01);
    if (hit) dropped.add(hit.id); else unmatched.push(rev);
  }
  const clean = positives.filter((x: any) => !dropped.has(x.id));

  // ── رصيد كل ساكن قبل بداية الفترة: الافتتاحي + أقساط مدته قبلها ──
  const credit: Record<string, number> = {};
  for (const t of tenants || []) {
    const rent = Number(t.rent_amount) || 0; if (rent <= 0) continue;
    const term = (allTenantPayments || []).filter((x: any) => x.tenant_id === t.id && (x.applies_to || "rent") === "rent" && inTerm(x, t));
    const recorded = term.reduce((a: number, x: any) => a + (Number(x.amount) || 0), 0);
    /* (تدقيق R8) بأطوال الأقساط الفعلية — كان «المسدَّد × الإيجار» فيولّد رصيدًا افتتاحيًّا وهميًّا
       (4 ريالات في عقد 1,667×11+1,663، و871 في عقد قسطه الأخير 796) */
    const counted = installmentsSum(termOf(t), Number(t.paid_periods) || 0) + (Number(t.partial_amount) || 0);
    const opening = Math.max(0, r2(counted - recorded));                         // دُفع قبل التسجيل
    const beforeFrom = term.filter((x: any) => String(x.paid_on) < from).reduce((a: number, x: any) => a + (Number(x.amount) || 0), 0);
    credit[t.id] = r2(opening + beforeFrom);
  }

  const rows: CollectionRowX[] = clean.map((x: any) => {
    const t = (x.tenant_id && tById[x.tenant_id]) || {};
    const amt = Number(x.amount) || 0;
    const base = { property: pName[x.property_id] || "—", unit: t.unit ?? x.unit_label ?? null, tenant: t.name ?? x.payer_name ?? null,
      paid_on: x.paid_on, amount: amt, contract_no: t.contract_no || (x.reference ? `حوالة ${x.reference}` : null), calendar: t.calendar,
      received_by: x.received_by || "office" };   // (v107)
    if (!x.tenant_id) return { ...base, statement: x.applies_to === "past_debt" || x.note === "سداد دين مستأجر سابق" ? "سداد دين مستأجر سابق" : "دفعة (مستأجر سابق)", _kind: "past" as const };
    if (x.applies_to === "carried") return { ...base, statement: "سداد متأخرات سابقة", _kind: "carried" as const };
    if (!inTerm(x, t)) return { ...base, statement: "دفعة من مدة سابقة", _kind: "old_term" as const };
    const rent = Number(t.rent_amount) || 0;
    if (rent <= 0) return { ...base, statement: "دفعة", _kind: "rent" as const };
    const before = credit[t.id] || 0, after = r2(before + amt); credit[t.id] = after;
    /* (تدقيق R8) الترقيم بأطوال الأقساط الفعلية لا بالقسمة على الإيجار */
    const tt = termOf(t);
    const nBefore = coveredBy(tt, before), nAfter = coveredBy(tt, after);
    const idx = nBefore + 1;
    const doneBefore = r2(before - installmentsSum(tt, nBefore));
    let st: string, last = idx;
    if (nAfter > nBefore) {
      last = nAfter;
      st = last > idx ? `الأقساط ${idx}–${last}` : doneBefore > 0.01 ? `إكمال ${ord(idx)}` : ord(idx);
    } else {
      st = `جزء من ${ord(idx)} — باقٍ ${sarF(r2(installmentsSum(tt, idx) - after))}`;
    }
    const note = x.note && !/بوت|تراجع|عكس/.test(String(x.note)) && !/^جزء من/.test(st) ? ` · ${x.note}` : "";
    return { ...base, statement: st + note, _from: idx, _to: last, _kind: "rent" as const };
  });
  for (const rev of unmatched) {
    const t = tById[rev.tenant_id] || {};
    rows.push({ property: pName[rev.property_id] || "—", unit: t.unit ?? rev.unit_label ?? null, tenant: t.name ?? rev.payer_name ?? null,
      paid_on: rev.paid_on, amount: Number(rev.amount) || 0, statement: "تصحيح لدفعة مسجَّلة سابقًا",
      contract_no: t.contract_no || null, calendar: t.calendar, received_by: rev.received_by || "office", _kind: "adjust" });
  }
  rows.sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on)));

  // ── المصروفات والصافي بمعادلة تقرير المالك، لكل عقار ثم المجموع ──
  const billable = (expenses || []).filter((e: any) => e.billable !== false);
  const expRows = billable.map((e: any) => ({ note: e.note, category: e.category, amount: Number(e.amount) || 0, spent_on: e.spent_on ?? null, property: pName[e.property_id] || null, unit: e.unit ?? null }));
  const fin = { gross: 0, vat: 0, collected: 0, expenses: 0, fee: 0, feeVat: 0, net: 0, ownerPaid: 0, direct: 0, feePcts: [] as number[],
    /** (تدقيق الجزء 2 #7) المستحق لكل مالك على حدة — نطاق «كل العقارات» كان يقاصّ بين ملّاك مختلفين في رقم واحد */
    byOwner: [] as { owner: string; value: number }[] };
  const ownerAcc: Record<string, number> = {};
  for (const p of properties || []) {
    const pays = (periodPayments || []).filter((x: any) => x.property_id === p.id);
    const unitOf: Record<string, string> = Object.fromEntries((tenants || []).filter((t: any) => t.property_id === p.id).map((t: any) => [t.id, t.unit]));
    const payU = pays.map((x: any) => ({ ...x, unit: (x.tenant_id && unitOf[x.tenant_id]) || x.unit_label || null }));
    const vt = vatOfPaymentsFor({ ...p, tenants: (tenants || []).filter((t: any) => t.property_id === p.id) }, payU, pastVat);
    const exps = billable.filter((e: any) => e.property_id === p.id);
    const recorded = pays.reduce((a: number, x: any) => a + (Number(x.amount) || 0), 0);
    const f = ownerNet(recorded + vt.onTop, exps, feeSpecOf(p, feeTimes(p, from, to)), vt.inside + vt.onTop, feeVatRateOf(issuer, p), feeExemptOf(pays));
    fin.gross += f.grossCollected ?? f.collected; fin.vat += f.vatCollected ?? 0; fin.collected += f.collected;
    fin.expenses += f.expenses; fin.fee += f.feeBase ?? f.fee; fin.feeVat += f.feeVat ?? 0; fin.net += f.net;
    fin.ownerPaid += exps.filter((e: any) => e.paid_by === "owner").reduce((a: number, e: any) => a + (Number(e.amount) || 0), 0);
    /* (v107) ما استلمه المالك مباشرة — العكس يرث القيمة فيتصفّى */
    const dir = pays.filter((x: any) => x.received_by === "owner").reduce((a: number, x: any) => a + (Number(x.amount) || 0), 0);
    fin.direct += dir;
    const oKey = String(p.owner_name || "").trim() || `(${p.name || "عقار"})`;
    ownerAcc[oKey] = (ownerAcc[oKey] || 0) + f.net + exps.filter((e: any) => e.paid_by === "owner").reduce((a: number, e: any) => a + (Number(e.amount) || 0), 0) - dir;
    if (f.feePct !== null && !fin.feePcts.includes(f.feePct)) fin.feePcts.push(f.feePct);
  }
  for (const k of ["gross", "vat", "collected", "expenses", "fee", "feeVat", "net", "ownerPaid", "direct"] as const) (fin as any)[k] = r2((fin as any)[k]);
  fin.byOwner = Object.entries(ownerAcc).map(([owner, v]) => ({ owner, value: r2(v) }));
  return { rows, expRows, fin };
}
