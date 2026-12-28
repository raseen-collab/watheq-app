// ============================================================
// وثيق — «تعديلات البيانات»: ما الذي تغيّر في المستأجر أو العقار، ومن غيّره (23 ديسمبر 2026)
//
// القاعدة تحفظ كل تعديل في audit_log (من v130: من، متى، قبل، بعد) — لكن لم تكن
// له شاشة. حالة التميز: موظف غيّر رقم غرفة وصال واسمها في السطر، ولم يظهر ذلك إلا
// باستعلام يدوي. هذه الدالة تحوّل صف السجل إلى سطر مقروء بالعربية.
//
// الدفعات وتصحيح العدّاد لها «الحركات المالية» — فلا نكرّرها هنا: تحديث العدّاد
// الذي تُحدثه كل دفعة يُهمَل، حتى لا يغرق السجل بمئات الأسطر.
//
// التعديل يُحفظ: old_row الصف كاملًا، وnew_row الأعمدة التي تغيّرت وحدها. فالمقارنة
// على مفاتيح new_row، والاسم والوحدة من old_row (أو من السطر الحالي احتياطًا).
// ============================================================

import { freqLabel } from "@/lib/contracts";

export type AuditRow = {
  id: string | number; table_name: string; row_id?: string | null; op: "INSERT" | "UPDATE" | "DELETE" | string;
  /** (v149) تعديل أجراه دعم وثيق: من طلبه من المكتب */
  support_for?: string | null;
  actor: string | null; at: string; old_row: Record<string, any> | null; new_row: Record<string, any> | null;
};


/** الحقول المتابَعة وأسماؤها كما يعرفها المكتب */
const TENANT_FIELDS: Record<string, string> = {
  name: "الاسم", unit: "رقم الوحدة", national_id: "رقم الهوية", phone: "الجوال", phone2: "الجوال الإضافي",
  rent_amount: "الإيجار", payment_frequency: "دورة السداد", contract_start: "بداية العقد",
  contract_periods: "عدد الدفعات", first_due: "أول استحقاق", calendar: "التقويم",
  carried_debt: "المتأخرات السابقة", status: "الحالة", move_out_date: "تاريخ الإخلاء",
  last_installment: "الدفعة الأخيرة", contract_no: "رقم عقد إيجار", contract_end: "نهاية العقد",
  litigation: "رفع للتنفيذ", unit_type: "نوع الوحدة", deposit_amount: "مبلغ الضمان",
  billing_anchor_day: "يوم الاستحقاق", msg_lang: "لغة رسائل المستأجر", rooms: "الغرف", baths: "دورات المياه", acs: "المكيفات",
};
const PROPERTY_FIELDS: Record<string, string> = {
  name: "اسم العقار", owner_name: "المالك", owner_phone: "جوال المالك", address: "العنوان", city: "المدينة",
  mgmt_fee_pct: "نسبة الأتعاب", mgmt_fee_mode: "طريقة الأتعاب", mgmt_fee_amount: "الأتعاب الثابتة",
  vat_enabled: "الضريبة", vat_inclusive: "الإيجار شامل الضريبة", vat_rate: "نسبة الضريبة",
  property_type: "نوع العقار", grace_days: "مهلة السداد", archived_at: "الأرشفة",
  expiring_days: "تنبيه نهاية العقد قبل (يوم)", soon_days: "حالة «قريب» قبل (يوم)", usage: "الاستخدام",
};

/** (27 ديسمبر 2026) تعديل دفعة أو مصروف بعد تسجيله، أو حذفه — التسجيل نفسه في «الحركات المالية» */
const PAYMENT_FIELDS: Record<string, string> = {
  amount: "المبلغ", paid_on: "تاريخ السداد", method: "طريقة السداد", received_by: "من استلم المبلغ", reference: "المرجع", note: "الملاحظة",
};
const EXPENSE_FIELDS: Record<string, string> = {
  amount: "المبلغ", spent_on: "تاريخ الصرف", category: "التصنيف", billable: "على المالك", payee_name: "المستفيد", unit: "الوحدة", note: "الملاحظة",
};
const FIELDS: Record<string, Record<string, string>> = { tenants: TENANT_FIELDS, properties: PROPERTY_FIELDS, payments: PAYMENT_FIELDS, expenses: EXPENSE_FIELDS };
const METHOD: Record<string, string> = { transfer: "تحويل", ejar: "منصة إيجار", cash: "نقدًا", pos: "شبكة", card: "بطاقة", cheque: "شيك", other: "أخرى" };
const CAT: Record<string, string> = { maintenance: "صيانة", utilities: "مرافق", cleaning: "نظافة", security: "حراسة", gov: "رسوم حكومية", government: "رسوم حكومية", salaries: "رواتب", contracts: "عقود", other: "أخرى" };
const LANG: Record<string, string> = { ar: "العربية", en: "الإنجليزية", ur: "الأردية", bn: "البنغالية", hi: "الهندية", fil: "الفلبينية" };
const DAY = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** يحسبها النظام أو يضع افتراضيها عند أول حفظ: «فارغ ← 24» ليس تعديل موظف */
const AUTO = new Set(["contract_end", "billing_anchor_day", "msg_lang"]);
const isEmpty = (v: any) => v === null || v === undefined || String(v).trim() === "";
const same = (a: any, b: any) => (isEmpty(a) && isEmpty(b)) || String(a ?? "").trim() === String(b ?? "").trim()
  || (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && !isEmpty(a) && !isEmpty(b) && Number(a) === Number(b));

export function show(field: string, v: any): string {
  if (isEmpty(v)) return "فارغ";
  if (field === "payment_frequency") return freqLabel(String(v));
  if (field === "status") return String(v) === "vacated" ? "شاغرة" : String(v) === "active" ? "مؤجّرة" : String(v);
  if (field === "msg_lang") return LANG[String(v)] || String(v);
  if (field === "method") return METHOD[String(v)] || String(v);
  if (field === "category") return CAT[String(v)] || String(v);
  if (field === "received_by") return String(v) === "owner" ? "المالك" : "المكتب";
  if (field === "calendar") return String(v) === "hijri" ? "هجري" : "ميلادي";
  if (field === "mgmt_fee_mode") return String(v) === "fixed" ? "مبلغ ثابت" : "نسبة";
  if (typeof v === "boolean" || v === "true" || v === "false") return String(v) === "true" ? "نعم" : "لا";
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) { const d = new Date(`${String(v).slice(0, 10)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : DAY.format(d); }
  if (["amount", "rent_amount", "carried_debt", "last_installment", "mgmt_fee_amount", "deposit_amount"].includes(field) && Number.isFinite(Number(v)))
    return Number(v).toLocaleString("en-US");
  return String(v).slice(0, 60);
}

export type AuditLine = {
  id: string; at: string; actor: string | null; kind: "add" | "edit" | "delete"; rowId?: string | null;
  table: "tenants" | "properties" | "payments" | "expenses"; who: string;      // اسم المستأجر أو العقار وقت التعديل
  unit: string | null; propertyId: string | null; tenantId?: string | null;
  /** null = من المكتب · نص = دعم وثيق بطلب صاحب الاسم */
  supportFor?: string | null;
  changes: { label: string; from: string; to: string }[];
  /** ما حدث فعلًا حين يكون معروفًا: إخلاء، تأجير، تجديد */
  event?: "vacate" | "relet" | "renew" | "archive" | "unarchive" | null;
};

/** الإخلاء والتأجير والتجديد تُكتب حقولًا (الحالة، بداية المدة) — نسمّيها باسمها */
function eventOf(tbl: string, o: Record<string, any>, n: Record<string, any>): AuditLine["event"] {
  if (tbl === "properties") return "archived_at" in n ? (n.archived_at ? "archive" : "unarchive") : null;
  if ("status" in n && n.status !== o.status) return n.status === "vacated" ? "vacate" : o.status === "vacated" ? "relet" : null;
  if ("term_started_at" in n && "contract_start" in n && !("name" in n)) return "renew";
  return null;
}

/** صف السجل ← سطر مقروء، أو null إن لم يتغيّر شيء متابَع (تحديث عدّاد الدفعات مثلًا) */
export type CurrentRow = { name?: string | null; unit?: string | null; property_id?: string | null };
export function auditLine(r: AuditRow, current?: CurrentRow | null): AuditLine | null {
  const tbl = (r.table_name in FIELDS ? r.table_name : null) as AuditLine["table"] | null;
  if (!tbl) return null;
  const F = FIELDS[tbl];
  if (tbl === "payments" || tbl === "expenses") return moneyLine(r, tbl, F);
  const o = r.old_row || {}; const n = r.new_row || {};
  const base = r.op === "DELETE" ? o : n;
  const line: AuditLine = {
    id: String(r.id), at: r.at, actor: r.actor, table: tbl, rowId: r.row_id ?? null,
    kind: r.op === "INSERT" ? "add" : r.op === "DELETE" ? "delete" : "edit",
    tenantId: tbl === "tenants" ? (r.row_id ?? null) : null, supportFor: r.support_for ?? null,
    who: String(base.name || o.name || current?.name || "—"),
    unit: tbl === "tenants" ? (base.unit ?? o.unit ?? current?.unit ?? null) : null,
    propertyId: tbl === "tenants" ? (base.property_id ?? current?.property_id ?? null) : (base.id ?? r.row_id ?? null), changes: [],
  };
  if (r.op === "UPDATE") {
    /* الشكل الفعلي في القاعدة: old_row الصف كاملًا قبل التعديل، وnew_row الأعمدة التي تغيّرت وحدها —
       فغياب حقل من new_row يعني «لم يتغيّر» لا «صار فارغًا». نقارن ما في new_row فقط. */
    for (const k of Object.keys(F)) {
      if (!(k in n)) continue;
      if (AUTO.has(k) && isEmpty(o[k])) continue;                       // ملأها النظام عند الحفظ، لا الموظف
      if (!same(o[k], n[k])) line.changes.push({ label: F[k], from: show(k, o[k]), to: show(k, n[k]) });
    }
    if (!line.changes.length) return null;
    line.event = eventOf(tbl, o, n);
    line.who = String(o.name || n.name || current?.name || "—");   // الاسم قبل التعديل: «وصال ← لقمان» يُقرأ تحت وصال
    line.unit = tbl === "tenants" ? (o.unit ?? n.unit ?? current?.unit ?? null) : null;
  }
  return line;
}

/** دفعة أو مصروف عُدّل أو حُذف. التسجيل الأول والأعمدة الداخلية (أرشفة، ربط) لا تُعرض */
function moneyLine(r: AuditRow, tbl: "payments" | "expenses", F: Record<string, string>): AuditLine | null {
  if (r.op === "INSERT") return null;
  const o = r.old_row || {}, n = r.new_row || {};
  if (o.association_id) return null;
  const title = tbl === "payments" ? `دفعة ${show("amount", o.amount)} ريال${o.payer_name ? ` — ${o.payer_name}` : ""}${o.receipt_no ? ` (${o.receipt_no})` : ""}`
    : `مصروف ${show("amount", o.amount)} ريال${o.category ? ` — ${show("category", o.category)}` : ""}`;
  const line: AuditLine = { id: String(r.id), at: r.at, actor: r.actor, table: tbl, rowId: r.row_id ?? null, kind: r.op === "DELETE" ? "delete" : "edit",
    who: title, unit: o.unit_label ?? o.unit ?? null, propertyId: o.property_id ?? null, tenantId: o.tenant_id ?? null, supportFor: r.support_for ?? null, changes: [] };
  if (r.op === "UPDATE") {
    for (const k of Object.keys(F)) if (k in n && !same(o[k], n[k])) line.changes.push({ label: F[k], from: show(k, o[k]), to: show(k, n[k]) });
    if (!line.changes.length) return null;
  }
  return line;
}

/** تعديل «مسدَّد حتى» باليد (ledger_adjustments) ← سطر مفهوم. null لما يكتبه التجديد والتأجير والدفعات */
export function counterLine(a: { id: any; created_at: string; created_by: string | null; note: string | null; tenant_id: string | null; property_id: string | null; support_for?: string | null },
  current?: CurrentRow | null): AuditLine | null {
  const m = /^تعديل يدوي للعد[ّ]?اد: من (\d+) إلى (\d+)(?: · الجزئي من ([\d.]+) إلى ([\d.]+))?/.exec(String(a.note || ""));
  if (!m) return null;
  const line: AuditLine = { id: `c-${a.id}`, at: a.created_at, actor: a.created_by, kind: "edit", rowId: a.tenant_id, table: "tenants", who: String(current?.name || "—"),
    unit: current?.unit ?? null, propertyId: a.property_id, tenantId: a.tenant_id, supportFor: a.support_for ?? null, changes: [] };
  if (m[1] !== m[2]) line.changes.push({ label: "الدفعات المسدَّدة (مسدَّد حتى)", from: m[1], to: m[2] });
  if (m[3] !== undefined && Number(m[3]) !== Number(m[4])) line.changes.push({ label: "السداد الجزئي", from: show("amount", m[3]), to: show("amount", m[4]) });
  return line.changes.length ? line : null;
}

/**
 * (محاكاة 24 ديسمبر) إعادة التأجير والتجديد يكتبان الحقول بعدة أوامر في المعاملة نفسها —
 * فتصير سطرًا لكل حقل. نضمّ أسطر الصف نفسه بالتوقيت نفسه (توقيت المعاملة) في سطر واحد،
 * تحت أقدم اسم (اسم من كان قبل التعديل).
 */
export function auditLines(rows: AuditRow[], current: (id: string) => CurrentRow | null | undefined = () => null): AuditLine[] {
  const out: AuditLine[] = [];
  const byKey = new Map<string, AuditLine>();
  for (const r of rows) {
    const l = auditLine(r, r.row_id ? current(String(r.row_id)) : null);
    if (!l) continue;
    const key = l.kind === "edit" && l.rowId ? `${l.table}|${l.rowId}|${l.at}` : null;
    const prev = key ? byKey.get(key) : undefined;
    if (prev) {
      // الصفوف مرتّبة من الأحدث: السطر اللاحق في القائمة أقدم — اسمه ووحدته هما «قبل»
      for (const c of l.changes) if (!prev.changes.some((x) => x.label === c.label)) prev.changes.unshift(c);
      if (!prev.event && l.event) prev.event = l.event;
      const oldName = l.changes.find((c) => c.label === "الاسم")?.from;
      if (oldName && oldName !== "فارغ") prev.who = oldName;
      continue;
    }
    if (key) byKey.set(key, l);
    out.push(l);
  }
  return out;
}
