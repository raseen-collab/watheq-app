// ============================================================
// وثيق — «سجل العمليات» خطّ زمني واحد (28 ديسمبر 2026)
//
// كان تبويبين: «المال» جدول من سبعة أعمدة يُسحب يمينًا ويسارًا على الجوال، و«التعديلات» قائمة.
// ومن يسأل «وش صار اليوم؟» أو «وش سوّى فلان؟» يفتح الاثنين ويجمع بنفسه. وحسابات المكتب
// وتحويلات الملّاك والأمانات والعهد والصيانة والمعروضات محفوظة في القاعدة بلا شاشة، وحذف
// عقار كامل لا يظهر أصلًا. هنا تتحوّل كل المصادر إلى حركة واحدة الشكل، مرتّبة بالوقت.
//
// دوال صافية بلا متصفح ولا قاعدة: tests/activity-feed.js
// ============================================================
import { auditLines, counterLine, show, type AuditLine, type AuditRow } from "@/lib/audit-diff";

export type Cat = "money" | "edit" | "undo";
export type Activity = {
  id: string; at: string; actor: string | null; support?: string | null;
  cat: Cat; title: string; who: string; unit: string | null;
  propertyId: string | null; propertyName?: string | null; tenantId: string | null;
  /** أثره في النقد: الدفعة موجبة، والتراجع والمصروف سالبان. null = لا مبلغ */
  amount: number | null; flow?: "in" | "out" | null;
  extra: string[]; changes: { label: string; from: string; to: string }[];
  /** مصدرها رابط عام لا موظف */
  fromLink?: string | null;
};

const METHOD_AR: Record<string, string> = { transfer: "تحويل", ejar: "منصة إيجار", cash: "نقدًا", pos: "شبكة", card: "بطاقة", cheque: "شيك", other: "أخرى" };
const num = (v: any) => Number(v) || 0;
const noIds = (s: any) => String(s || "").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "").replace(/\s*—\s*$/, "").replace(/\s+/g, " ").trim();
const list = (...x: any[]) => x.map((v) => noIds(v)).filter(Boolean);

/** المستأجر المكتوب وقت الدفع هو الأصل: تغيير اسم الوحدة بعدها لا ينقل الدفعة إلى غيره في السجل */
export function paymentActivity(p: any, t?: { name?: string | null; unit?: string | null } | null): Activity {
  const a = num(p.amount), neg = a < 0;
  const then = String(p.payer_name || "").trim(), now = String(t?.name || "").trim();
  return {
    id: `p-${p.id}`, at: p.created_at || p.paid_on, actor: p.created_by || null, cat: neg ? "undo" : "money",
    title: neg ? "تراجع عن دفعة" : p.applies_to === "carried" ? "سداد متأخرات سابقة" : p.applies_to === "past_debt" ? "سداد دين مستأجر سابق"
      : num(p.periods_covered) > 1 ? `دفعة عن ${num(p.periods_covered)} فترات` : num(p.periods_covered) === 1 ? "دفعة إيجار" : "سداد جزئي",
    who: then || now || "—", unit: p.unit_label || t?.unit || null, propertyId: p.property_id || null, tenantId: p.tenant_id || null,
    amount: a, flow: "in",
    extra: list(METHOD_AR[p.method || ""], p.received_by === "owner" ? "استلمها المالك" : "", p.receipt_no,
      p.paid_on && p.created_at && String(p.paid_on).slice(0, 10) !== riyadhDay(p.created_at) ? `بتاريخ ${show("paid_on", p.paid_on)}` : "",
      p.reference ? `مرجع ${p.reference}` : "", then && now && then !== now ? `اسم الوحدة الآن: ${now}` : "", p.note),
    changes: [],
  };
}

export function expenseActivity(x: any): Activity {
  return { id: `e-${x.id}`, at: x.created_at || x.spent_on, actor: x.created_by || null, cat: "money", title: "مصروف", who: show("category", x.category),
    unit: x.unit || null, propertyId: x.property_id || null, tenantId: null, amount: -Math.abs(num(x.amount)), flow: "out",
    extra: list(x.voucher_no, x.vendor, x.spent_on && x.created_at && String(x.spent_on).slice(0, 10) !== riyadhDay(x.created_at) ? `بتاريخ ${show("spent_on", x.spent_on)}` : "", x.note), changes: [] };
}

/** تعديل «مسدَّد حتى» باليد تعديلٌ، والتراجع عن رصيد افتتاحي تراجع، وما يكتبه التجديد والتأجير يظهر معهما */
export function adjustmentActivity(a: any, t?: any): Activity | null {
  const c = counterLine(a, t);
  if (c) return { id: `a-${a.id}`, at: c.at, actor: c.actor, support: c.supportFor, cat: "edit", title: "عدّل «مسدَّد حتى»", who: c.who, unit: c.unit,
    propertyId: c.propertyId, tenantId: c.tenantId || null, amount: null, extra: [], changes: c.changes };
  const note = noIds(a.note);
  /* ما يكتبه النظام مع عملية أخرى (إضافة برصيد، تجديد، تأجير): يُضمّ إلى سطرها في buildFeed، ويُعرض وحده إن غاب */
  const kind = /^رصيد افتتاحي/.test(note) ? "أضاف وحدة" : /^تجديد/.test(note) ? "جدّد العقد" : /^(إعادة )?تأجير/.test(note) ? "أجّر الوحدة" : "";
  const title = kind || (/^شطب دين/.test(note) ? "شطب دينًا" : /قبل وثيق/.test(note) ? "تراجع عن رصيد افتتاحي" : "تصحيح عدد الدفعات");
  return { id: `a-${a.id}`, at: a.created_at, actor: a.created_by || null, support: a.support_for ?? null, cat: kind ? "edit" : "undo", title, who: String(t?.name || "—"), unit: t?.unit || null,
    propertyId: a.property_id || null, tenantId: a.tenant_id || null, amount: null, extra: list(note.replace(/^(رصيد افتتاحي) عند الإضافة/, "$1").replace(/^(تجديد العقد|إعادة تأجير|تصحيح عدّاد): /, "")), changes: [] };
}

const EVENT = { vacate: "أخلى الوحدة", relet: "أجّر الوحدة", renew: "جدّد العقد", archive: "أرشف العقار", unarchive: "أعاد العقار من الأرشيف" } as const;
const DEL = { tenants: "حذف الوحدة", properties: "حذف العقار", payments: "حذف دفعة", expenses: "حذف مصروف" } as const;

export function lineActivity(l: AuditLine): Activity {
  const one = l.changes.length === 1 ? l.changes[0].label : "";
  const title = l.kind === "delete" ? DEL[l.table] : l.kind === "add" ? (l.table === "tenants" ? "أضاف وحدة" : "أضاف عقارًا")
    : l.event ? EVENT[l.event] : l.table === "payments" ? "عدّل دفعة" : l.table === "expenses" ? "عدّل مصروفًا"
    : one ? `عدّل ${one}` : l.table === "tenants" ? "عدّل بيانات المستأجر" : "عدّل بيانات العقار";
  /* التأجير يُقرأ باسم المستأجر الجديد، لا باسم من كان قبله أو «شاغرة» */
  const renamed = l.event === "relet" ? l.changes.find((c) => c.label === "الاسم") : undefined;
  return { id: `u-${l.id}`, at: l.at, actor: l.actor, support: l.supportFor ?? null, cat: l.kind === "delete" ? "undo" : "edit", title,
    who: renamed?.to || l.who, unit: l.unit, propertyId: l.propertyId, propertyName: l.table === "properties" ? l.who : null, tenantId: l.tenantId || null, amount: null, extra: [],
    /* الأرشفة والإخلاء مفهومان من العنوان: لا «الأرشفة: فارغ ← 5 ديسمبر» */
    changes: l.changes.filter((c) => !(l.event && ["الأرشفة", "الحالة"].includes(c.label)) && !(c === renamed && c.from === "شاغرة")) };
}

// ---------------- ما كان محفوظًا بلا شاشة ----------------
/** جداول فيها أموال المكتب والملّاك: لا تُعرض لمن أُغلقت عنه «الأرقام المالية» */
export const FINANCIAL_TABLES = ["office_ledger", "owner_transfers", "owner_opening_balances", "trust_ledger", "custody_funds", "custody_entries"];
export const OTHER_TABLES = [...FINANCIAL_TABLES, "listings", "property_notes", "tenant_requests", "compliance_items", "expense_templates", "property_docs", "past_tenancies", "maintenance_vendors", "seeker_requests"];
export const CORE_TABLES = ["tenants", "properties", "payments", "expenses"];

const TRUST: Record<string, [string, "in" | "out" | null]> = { deposit_in: ["استلم ضمانًا", "in"], deposit_out: ["أعاد ضمانًا", "out"], deposit_applied: ["خصم من الضمان", null],
  utility_in: ["استلم حصة عداد", "in"], utility_out: ["سدّد فاتورة عداد مشترك", "out"] };
const CUST: Record<string, [string, "in" | "out"]> = { in: ["استلم مبلغًا للعهدة", "in"], spend: ["صرف من العهدة", "out"], return: ["أعاد من العهدة", "out"] };
const REQ: Record<string, string> = { new: "جديد", in_progress: "قيد التنفيذ", done: "منجز", rejected: "مرفوض" };
const LST: Record<string, string> = { available: "متاح", reserved: "محجوز", contracted: "تم التعاقد", withdrawn: "مسحوب" };
const DEBT: Record<string, string> = { open: "مفتوح", promised: "وعد بالسداد", settled: "مسدَّد", written_off: "مشطوب", legal: "تنفيذ" };

type Def = { noun: string; the: string; who: (r: any) => string; labels: Record<string, string>; val?: (k: string, v: any) => string | null };
const DEFS: Record<string, Def> = {
  office_ledger: { noun: "قيدًا في حسابات المكتب", the: "قيد حسابات المكتب", who: (r) => String(r.party || r.note || "حسابات المكتب"), labels: { amount: "المبلغ", entry_on: "التاريخ", party: "الطرف", note: "الملاحظة", reference: "المرجع", kind: "النوع" },
    val: (k, v) => (k === "kind" ? (v === "income" ? "دخل" : "مصروف") : null) },
  owner_transfers: { noun: "تحويلًا للمالك", the: "تحويل المالك", who: (r) => String(r.owner_key || "المالك"), labels: { amount: "المبلغ", transferred_on: "التاريخ", method: "الطريقة", reference: "المرجع", note: "الملاحظة" } },
  owner_opening_balances: { noun: "رصيدًا افتتاحيًّا لمالك", the: "الرصيد الافتتاحي للمالك", who: (r) => String(r.owner_key || "المالك"), labels: { amount: "المبلغ", as_of: "بتاريخ", note: "الملاحظة" } },
  trust_ledger: { noun: "قيدًا في الأمانات", the: "قيد الأمانات", who: (r) => String(r.party || "الأمانات"), labels: { amount: "المبلغ", entry_on: "التاريخ", party: "الطرف", note: "الملاحظة" } },
  custody_funds: { noun: "عهدة", the: "العهدة", who: (r) => String(r.name || "عهدة"), labels: { name: "الاسم", giver: "سلّمها", closed_on: "الإقفال", note: "الملاحظة" } },
  custody_entries: { noun: "قيدًا في العهدة", the: "قيد العهدة", who: (r) => String(r.vendor || (r.category ? show("category", r.category) : "العهدة")), labels: { amount: "المبلغ", entry_on: "التاريخ", vendor: "المورّد", category: "التصنيف", note: "الملاحظة" } },
  listings: { noun: "معروضًا", the: "المعروض", who: (r) => [r.code, String(r.title || "").slice(0, 60)].filter(Boolean).join(" · ") || "معروض", labels: { code: "الكود", price: "السعر", status: "الحالة", title: "العنوان", area: "المساحة", district: "الحي", unit_no: "رقم الوحدة", owner_name: "المالك", note: "الملاحظة" },
    val: (k, v) => (k === "status" ? LST[String(v)] || null : k === "price" ? num(v).toLocaleString("en-US") : null) },
  property_notes: { noun: "ملاحظة أو مهمة", the: "الملاحظة", who: (r) => String(r.text || "").slice(0, 120) || "ملاحظة", labels: { text: "النص", due_date: "الموعد" } },
  tenant_requests: { noun: "طلب صيانة", the: "طلب الصيانة", who: (r) => String(r.description || "").slice(0, 120) || "طلب صيانة", labels: { status: "الحالة", tech_name: "الفني", visit_date: "الزيارة", cost: "التكلفة", manager_note: "ملاحظة المكتب" }, val: (k, v) => (k === "status" ? REQ[String(v)] || null : null) },
  compliance_items: { noun: "التزامًا للمكتب", the: "التزام المكتب", who: (r) => String(r.title || r.ref_no || "التزام"), labels: { title: "العنوان", ref_no: "الرقم", start_date: "البداية", end_date: "النهاية", status: "الحالة", note: "الملاحظة" }, val: (k, v) => (k === "status" ? (v === "closed" ? "مغلق" : "ساري") : null) },
  expense_templates: { noun: "مصروفًا شهريًّا متكررًا", the: "المصروف المتكرر", who: (r) => `${show("category", r.category)} ${num(r.amount).toLocaleString("en-US")} ريال`, labels: { amount: "المبلغ", day_of_month: "يوم الشهر", active: "مفعّل", category: "التصنيف", note: "الملاحظة" } },
  property_docs: { noun: "مستندًا للعقار", the: "مستند العقار", who: (r) => String(r.title || "مستند"), labels: { title: "العنوان", expires_on: "ينتهي", archived_at: "الأرشفة" } },
  past_tenancies: { noun: "مستأجرًا سابقًا", the: "دين مستأجر سابق", who: (r) => String(r.name || "مستأجر سابق"), labels: { debt_amount: "الدين", debt_status: "حالة الدين", debt_note: "ملاحظة الدين" }, val: (k, v) => (k === "debt_status" ? DEBT[String(v)] || null : null) },
  maintenance_vendors: { noun: "فنيًّا", the: "الفني", who: (r) => String(r.name || "فني"), labels: { name: "الاسم", phone: "الجوال", specialty: "التخصص", active: "مفعّل" } },
  seeker_requests: { noun: "طلب باحث", the: "طلب الباحث", who: (r) => String(r.seeker_name || "باحث"), labels: { status: "الحالة", price_max: "الحد الأعلى", note: "الملاحظة", follow_up_at: "المتابعة" } },
};
const MONEYISH = new Set(["amount", "cost", "debt_amount", "price_max"]);

export function otherActivity(r: AuditRow): Activity | null {
  const D = DEFS[r.table_name]; if (!D) return null;
  const o = r.old_row || {}, n = r.new_row || {}, b = r.op === "INSERT" ? n : o;
  const out: Activity = { id: `o-${r.id}`, at: r.at, actor: r.actor, support: r.support_for ?? null, cat: "edit", title: "", who: noIds(D.who(b)) || D.the, unit: b.unit || null,
    propertyId: b.property_id || null, tenantId: b.tenant_id || null, amount: null, extra: [], changes: [] };
  if (r.op === "DELETE") { out.cat = "undo"; out.title = `حذف ${D.the}`; if (b.amount) out.extra = [`${show("amount", b.amount)} ريال`]; return out; }
  if (r.op === "INSERT") {
    if (r.table_name === "past_tenancies") return null;              // يظهر «أخلى الوحدة» أو «أجّر الوحدة» معه
    out.title = `أضاف ${D.noun}`;
    if (FINANCIAL_TABLES.includes(r.table_name) && r.table_name !== "custody_funds") {
      const a = num(b.amount); out.cat = a < 0 ? "undo" : "money";
      let dir: "in" | "out" | null = null;
      if (r.table_name === "office_ledger") { dir = b.kind === "income" ? "in" : "out"; out.title = b.kind === "income" ? "دخل للمكتب" : "مصروف على المكتب"; }
      else if (r.table_name === "owner_transfers") { dir = b.direction === "from_owner" ? "in" : "out"; out.title = b.direction === "from_owner" ? "مبلغ من المالك" : "تحويل للمالك"; }
      else if (r.table_name === "trust_ledger") [out.title, dir] = TRUST[b.kind] || [`أضاف ${D.noun}`, null];
      else if (r.table_name === "custody_entries") [out.title, dir] = CUST[b.kind] || [`أضاف ${D.noun}`, null];
      if (a < 0) out.title = `تراجع: ${out.title}`;
      out.amount = dir === "out" ? -a : a; out.flow = null;
      out.extra = list(METHOD_AR[b.method || ""], b.receipt_no || b.voucher_no || b.doc_no, b.reference ? `مرجع ${b.reference}` : "", b.note && noIds(b.note) !== out.who ? b.note : "");
    }
    if (r.table_name === "tenant_requests" && b.source === "tenant" && !r.actor) out.fromLink = "من رابط المستأجر";
    return out;
  }
  for (const [k, label] of Object.entries(D.labels)) {
    if (!(k in n)) continue;
    const f = (v: any) => (v === null || v === undefined || v === "" ? "فارغ" : D.val?.(k, v) ?? (MONEYISH.has(k) ? num(v).toLocaleString("en-US") : show(k, v)));
    if (f(o[k]) !== f(n[k])) out.changes.push({ label, from: f(o[k]), to: f(n[k]) });
  }
  if (r.table_name === "property_notes" && "done_at" in n) out.title = n.done_at ? "أنجز المهمة" : "أعاد فتح المهمة";
  else if (r.table_name === "custody_funds" && "closed_on" in n && n.closed_on) out.title = "أقفل العهدة";
  else if (!out.changes.length) return null;
  else out.title = `عدّل ${D.the}`;
  return out;
}

// ---------------- الجمع والتصفية ----------------
export type Sources = { payments: any[]; expenses: any[]; adjustments: any[]; audit: AuditRow[] };
export type Names = { tenant: (id: string) => any | null | undefined; property: (id: string) => string | undefined };

export function buildFeed(s: Sources, names: Names, o: { financial?: boolean } = {}): Activity[] {
  /* اسم العقار المحذوف لا يوجد إلا في صف حذفه */
  const gone = new Map<string, string>();
  for (const r of s.audit) if (r.table_name === "properties" && r.row_id) { const n = r.old_row?.name || r.new_row?.name; if (n && !gone.has(String(r.row_id))) gone.set(String(r.row_id), String(n)); }
  const core = s.audit.filter((r) => CORE_TABLES.includes(r.table_name));
  const cur = (id: string) => { const t = names.tenant(id); if (t) return { name: t.name, unit: t.unit, property_id: t.property_id }; const p = names.property(id); return p ? { name: p } : null; };
  const lines = auditLines(core, cur).map(lineActivity);
  const at = new Map<string, Activity>();
  for (const l of lines) if (l.tenantId) at.set(`${l.tenantId}|${l.title}|${ms(l.at)}`, l);
  const adjs = (s.adjustments.map((a) => adjustmentActivity(a, names.tenant(a.tenant_id))).filter(Boolean) as Activity[]).filter((a) => {
    const host = a.changes.length ? null : at.get(`${a.tenantId}|${a.title}|${ms(a.at)}`);
    if (!host) return true;
    host.extra.push(...a.extra); return false;
  });
  const out: Activity[] = [
    ...s.payments.map((p) => paymentActivity(p, names.tenant(p.tenant_id))),
    ...s.expenses.map(expenseActivity),
    ...adjs, ...lines,
    ...(s.audit.filter((r) => OTHER_TABLES.includes(r.table_name) && (o.financial !== false || !FINANCIAL_TABLES.includes(r.table_name))).map(otherActivity).filter(Boolean) as Activity[]),
  ];
  for (const a of out) if (a.propertyId) a.propertyName = names.property(a.propertyId) || gone.get(a.propertyId) || a.propertyName || null;
  return out.sort((x, y) => ms(y.at) - ms(x.at));
}
const ms = (v: string) => { const t = Date.parse(v); return Number.isNaN(t) ? 0 : t; };

const DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" });
const DAY_AR = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const TIME_AR = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit" });
export const riyadhDay = (iso?: string | null) => { const t = Date.parse(String(iso || "")); return Number.isNaN(t) ? "" : DAY_KEY.format(new Date(t)); };
export const timeAr = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? "" : ms(iso) ? TIME_AR.format(new Date(ms(iso))) : "—");
export function dayTitle(iso: string, now: Date): string {
  if (!ms(iso)) return "بلا تاريخ";
  const k = riyadhDay(iso), full = DAY_AR.format(new Date(ms(iso)));
  if (k === riyadhDay(now.toISOString())) return `اليوم — ${full}`;
  if (k === riyadhDay(new Date(now.getTime() - 86_400_000).toISOString())) return `أمس — ${full}`;
  return full;
}

export type Filter = { cat: "all" | Cat; actor: string | null; days: number | null; tenantId?: string | null };
export const NO_ACTOR = "none", SUPPORT = "support";
export const actorKey = (a: Activity) => (a.support ? SUPPORT : a.actor || NO_ACTOR);
export function applyFilter(rows: Activity[], f: Filter, now: Date): Activity[] {
  /* «آخر 7 أيام» أيام تقويمية بتوقيت الرياض، واليوم أولها */
  const from = f.days ? riyadhDay(new Date(now.getTime() - (f.days - 1) * 86_400_000).toISOString()) : "";
  return rows.filter((a) => (f.cat === "all" || a.cat === f.cat) && (!f.actor || actorKey(a) === f.actor)
    && (!from || riyadhDay(a.at) >= from) && (!f.tenantId || a.tenantId === f.tenantId));
}
export function groupByDay(rows: Activity[]): { day: string; at: string; rows: Activity[] }[] {
  const out: { day: string; at: string; rows: Activity[] }[] = [];
  for (const a of rows) { const d = riyadhDay(a.at); const last = out[out.length - 1]; if (last && last.day === d) last.rows.push(a); else out.push({ day: d, at: a.at, rows: [a] }); }
  return out;
}
/** حذف عقار يحذف وحداته ودفعاته ومصروفاته في اللحظة نفسها: سطر العقار يقول كم حُذف معه */
function foldDeletes(rows: Activity[]): Activity[] {
  const hosts = rows.filter((a) => a.title === DEL.properties && a.propertyId);
  if (!hosts.length) return rows;
  const by = new Map(hosts.map((h) => [`${h.propertyId}|${ms(h.at)}`, { h, n: new Map<string, number>() }]));
  const kept = rows.filter((a) => {
    if (a.cat !== "undo" || a.title === DEL.properties || !a.title.startsWith("حذف")) return true;
    const e = by.get(`${a.propertyId}|${ms(a.at)}`); if (!e) return true;
    e.n.set(a.title, (e.n.get(a.title) || 0) + 1); return false;
  });
  const word: Record<string, string> = { [DEL.tenants]: "وحدات", [DEL.payments]: "دفعات", [DEL.expenses]: "مصروفات" };
  const done = new Map<string, Activity>([...by.values()].filter((e) => e.n.size).map((e) => {
    const rest = [...e.n].filter(([k]) => !word[k]).reduce((x, [, v]) => x + v, 0);
    const bits = [...e.n].filter(([k]) => word[k]).map(([k, v]) => `${word[k]}: ${v}`); if (rest) bits.push(`غيرها: ${rest}`);
    return [e.h.id, { ...e.h, extra: [...e.h.extra, `حُذف معه — ${bits.join("، ")}`] }] as [string, Activity];
  }));
  return kept.map((a) => done.get(a.id) || a);
}

/** رفع Excel يضيف عشرات الوحدات في لحظة: سطر واحد «أضاف 58 وحدة» بدل 58 سطرًا */
export function collapseAdds(all: Activity[]): Activity[] {
  const rows = foldDeletes(all);
  const out: Activity[] = [];
  for (let i = 0; i < rows.length;) {
    const a = rows[i]; let j = i + 1;
    if (a.title === "أضاف وحدة") while (j < rows.length && rows[j].title === a.title && rows[j].propertyId === a.propertyId && actorKey(rows[j]) === actorKey(a) && Math.abs(ms(rows[j - 1].at) - ms(rows[j].at)) <= 120_000) j++;
    const run = rows.slice(i, j);
    if (run.length >= 4) out.push({ ...a, id: `${a.id}+${run.length}`, title: `أضاف ${run.length} ${run.length > 10 ? "وحدة" : "وحدات"}`, who: a.propertyName || "العقار", unit: null, tenantId: null, changes: [],
      extra: [run.slice(0, 8).map((x) => x.unit || x.who).join("، ") + (run.length > 8 ? "…" : "")] });
    else out.push(...run);
    i = j;
  }
  return out;
}
/** المحصَّل = الدفعات ناقص التراجع. المصروف مصروفات العقارات وحدها، لا أموال المكتب والملّاك */
export function feedTotals(rows: Activity[]) {
  let received = 0, spent = 0, edits = 0, undo = 0;
  for (const a of rows) { if (a.flow === "in") received += a.amount || 0; if (a.flow === "out") spent += Math.abs(a.amount || 0); if (a.cat === "edit") edits++; if (a.cat === "undo") undo++; }
  return { count: rows.length, received: Math.round(received * 100) / 100, spent: Math.round(spent * 100) / 100, edits, undo };
}
