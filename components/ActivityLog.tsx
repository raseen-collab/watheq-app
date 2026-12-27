"use client";
import { textHas } from "@/lib/tenant-search";
import { fetchLatest } from "@/lib/fetch-all";
import { friendlyError } from "@/lib/friendlyError";
// ============================================================
// وثيق — سجل الحركات المالية: كل دفعة وكل تراجع، بمن سجّلها ولمن وبأي ساعة
//
// الغرض تدقيقي: «سُجّلت دفعة بالخطأ — على من، ومتى، ومن فعلها؟»
// يجيب بسطر واحد. المصدر جدول الدفعات نفسه (فيه created_by من v9
// وcreated_at من v11) — لا جدول سجل منفصل قد ينسى أحد الكتابة فيه.
// التراجع يُسجَّل صفًا سالبًا لا حذفًا، فالأثر لا يُمحى أبدًا.
// ============================================================

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { getOffice } from "@/lib/office";
import { auditLines, counterLine, type AuditLine } from "@/lib/audit-diff";

const catLabelAr = (c?: string | null) => ({ maintenance: "صيانة", utilities: "مرافق", cleaning: "نظافة", security: "حراسة", gov: "رسوم حكومية", other: "أخرى" } as any)[String(c || "")] || "مصروف";

type Entry = {
  id: string; created_at: string | null; paid_on: string; amount: number; method: string | null;
  note: string | null; tenant_id: string; property_id: string; created_by: string | null; periods_covered: number | null;
  /** نوع الحركة: دفعة/تراجع أو مصروف — والمصروف قد يخصّ وحدة بعينها */
  kind?: "payment" | "expense" | "adjustment"; unit?: string | null;
  /** على ماذا تُحسب الدفعة (v45): rent | carried | past_debt */
  applies_to?: string | null;
  /** اسم الدافع المحفوظ ووحدته — لدفعات مستأجر انتقل للأرشيف */
  payer_name?: string | null; unit_label?: string | null;
  support_for?: string | null;
};

const METHOD_AR: Record<string, string> = { transfer: "تحويل", ejar: "منصة إيجار", cash: "نقدًا", pos: "شبكة", card: "بطاقة", cheque: "شيك", other: "أخرى" };
const sar = (n: number) => (Number(n) || 0).toLocaleString("en-US");

/** الوقت بتوقيت السعودية، ميلادي، بأرقام لاتينية — لا اجتهاد للمتصفح */
const fmtTime = (iso: string | null) => {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", {
      timeZone: "Asia/Riyadh", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    }).format(new Date(iso));
  } catch { return iso.slice(0, 16).replace("T", " "); }
};

export default function ActivityLog({ properties, onClose, db, tenant = null }: { properties: any[]; onClose: () => void; db?: any;
  /** «مين عدّل هنا؟» من قائمة الوحدة: السجل لهذه الوحدة وحدها */
  tenant?: { id: string; name: string; unit: string } | null }) {
  const [only, setOnly] = useState(tenant);

  /* قفل تمرير الصفحة خلف النافذة — يُزال حتمًا عند الإغلاق */
  useEffect(() => {
    document.body.classList.add("wq-modal-open");
    return () => document.body.classList.remove("wq-modal-open");
  }, []);
  const supabase: any = db || createClient();
  const [rows, setRows] = useState<Entry[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [me, setMe] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  /* (23 ديسمبر 2026) تبويب «تعديلات البيانات»: من غيّر اسم مستأجر أو وحدته أو إيجاره أو عقده — من audit_log */
  const [tab, setTab] = useState<"money" | "edits">(tenant ? "edits" : "money");
  const officeRef = useRef<string | null>(null);
  const [edits, setEdits] = useState<AuditLine[] | null>(null);
  const [editsErr, setEditsErr] = useState<string | null>(null);

  /* (26 ديسمبر 2026) كان السجل يحمّل آخر 300 دفعة فقط، والبحث عن أقدم منها يقول «لا نتائج» وهي موجودة.
     أول بحث (أو «حمّل الأقدم») يوسّع إلى آخر 5000 من كل نوع، والحدّ يُقال صراحةً. */
  const [deep, setDeep] = useState(!!tenant);
  const editsDeep = useRef(false);
  const [more, setMore] = useState(false);
  const [editsMore, setEditsMore] = useState(false);
  const [deepBusy, setDeepBusy] = useState(false);
  useEffect(() => { if (q.trim().length < 2 || deep) return; const tm = setTimeout(() => setDeep(true), 400); return () => clearTimeout(tm); }, [q, deep]);

  useEffect(() => {
    let live = true;
    (async () => {
      if (deep) setDeepBusy(true);
      const [{ data: { user } }, office] = await Promise.all([supabase.auth.getUser(), getOffice(supabase)]);
      setMe(user?.id || null);
      /* الدفعات والمصروفات معًا: الاثنان يؤثران في صافي المالك، ولا يفيد
         أن يرى المكتب أحدهما بلا الآخر عند مراجعة اختلاف في الأرقام. */
      /* (محاكاة 50 مكتبًا × 15 سنة — 24 ديسمبر 2026) بلا تصفية بالمكتب كانت القاعدة تمرّ على صفوف
         كل المكاتب وتُسقطها بالصلاحيات صفًّا صفًّا: 22 ثانية على 650 ألف دفعة (تتجاوز مهلة القاعدة).
         بالتصفية تستعمل الفهرس (user_id, created_at): أجزاء من الثانية. التجربة (db) بلا تصفية. */
      officeRef.current = office?.officeId || null;
      const mine = (qb: any) => (!db && office?.officeId ? qb.eq("user_id", office.officeId) : qb);
      const [pay, exp, adj] = await Promise.all([
        /* L3: سجل الإيجارات — دفعات الجمعيات (association_id) لها سجلها في لوحة الجمعيات */
        fetchLatest(supabase as any, "payments", "*", (qb: any) => mine(qb.is("association_id", null)).order("created_at", { ascending: false }), deep ? 5000 : 300),
        fetchLatest(supabase as any, "expenses", "id, created_at, spent_on, amount, category, note, property_id, unit, created_by",
          (qb: any) => mine(qb).order("created_at", { ascending: false }), deep ? 5000 : 150),
        /* تصحيحات لا نقد فيها (v43): التراجع عن رصيد افتتاحي. كانت صامتة —
           لا يُعرف من صحّح ولا متى. الخطأ مُبتلَع لأن الجدول قد لا يوجد بعد. */
        fetchLatest(supabase as any, "ledger_adjustments", "*",
          (qb: any) => mine(qb).order("created_at", { ascending: false }), deep ? 5000 : 100),
      ]);
      if (!live) return;
      setDeepBusy(false); setMore(pay.more || exp.more || adj.more);
      if (pay.error) { setErr(friendlyError(pay.error.message)); setLoading(false); return; }
      const merged: Entry[] = [
        ...((pay.data || []) as any[]).map((x) => ({ ...x, kind: "payment" as const })),
        // المصروفات لا تخصّ مستأجرًا: تُعرض بوحدتها إن ذُكرت
        ...(exp.error ? [] : ((exp.data || []) as any[])).map((x) => ({
          id: x.id, created_at: x.created_at, paid_on: x.spent_on, amount: -Math.abs(Number(x.amount) || 0),
          method: null, note: [catLabelAr(x.category), x.note].filter(Boolean).join(" — "),
          tenant_id: "", property_id: x.property_id, created_by: x.created_by, periods_covered: null,
          unit: x.unit || null, kind: "expense" as const,
        })),
        /* المبلغ صفر: التصحيح لا يمسّ النقد — ويُعرض بملاحظته لا بمبلغ */
        ...(adj.error ? [] : ((adj.data || []) as any[])).map((x) => ({
          id: x.id, created_at: x.created_at, paid_on: String(x.created_at || "").slice(0, 10), amount: 0,
          method: null, note: x.note, tenant_id: x.tenant_id || "", property_id: x.property_id,
          created_by: x.created_by, periods_covered: x.delta, kind: "adjustment" as const, support_for: x.support_for,
        })),
      ].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
      setRows(merged);
      if (office?.officeId) {
        const { data: actors } = await supabase.rpc("watheq_actor_names", { office: office.officeId });
        const m: Record<string, string> = {};
        (actors || []).forEach((a: any) => { m[a.actor_id] = a.actor_name; });
        setNames(m);
      }
      setLoading(false);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deep]);

  const pName: Record<string, string> = {}; const tById: Record<string, any> = {};
  properties.forEach((p) => { pName[p.id] = p.name; (p.tenants || []).forEach((t: any) => { tById[t.id] = t; }); });

  useEffect(() => {
    if (tab !== "edits" || (edits !== null && editsDeep.current === deep)) return;
    editsDeep.current = deep;
    let live = true;
    (async () => {
      const { data, error, more: m } = await fetchLatest(supabase as any, "audit_log", "*",
        (qb: any) => (!db && officeRef.current ? qb.eq("user_id", officeRef.current) : qb)   // الفهرس audit_log_office_at
          .in("table_name", ["tenants", "properties", "payments", "expenses"]).order("at", { ascending: false }), deep ? 3000 : 600);
      if (!live) return;
      setEditsMore(m);
      if (error) { setEditsErr(friendlyError(error.message)); setEdits([]); return; }
      const lines = auditLines((data || []) as any[], (id) => tById[id] ? { name: tById[id].name, unit: tById[id].unit, property_id: tById[id].property_id }
        : pName[id] ? { name: pName[id] } : null);
      /* عقارات المستخدم وحدها (المحذوف منها يبقى ظاهرًا لأنه لم يعد في القائمة) */
      /* عقارات المستخدم وحدها: المدير المحدود بعقارات لا يرى تعديلات غيرها (ولا ما لا يُعرف عقاره) */
      const { data: adj } = await fetchLatest(supabase as any, "ledger_adjustments", "*",
        (qb: any) => (!db && officeRef.current ? qb.eq("user_id", officeRef.current) : qb).eq("kind", "counter").order("created_at", { ascending: false }), deep ? 3000 : 300);
      if (!live) return;
      const counters = ((adj || []) as any[]).map((a) => counterLine(a, tById[a.tenant_id])).filter(Boolean) as AuditLine[];
      setEdits([...lines, ...counters].filter((l) => !!l.propertyId && !!pName[l.propertyId]).sort((a, b) => String(b.at).localeCompare(String(a.at))));
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, deep]);
  const editsShown = (edits || []).filter((l) => {
    if (only && l.tenantId !== only.id) return false;
    return textHas(q, [l.supportFor || "",l.who, l.unit, l.propertyId ? pName[l.propertyId] : "", names[l.actor || ""] || "", ...l.changes.map((c) => `${c.label} ${c.from} ${c.to}`)]);
  });

  const who = (id: string | null) => !id ? "—" : id === me ? `${names[id] || "أنا"} (أنا)` : names[id] || "موظف";
  /** من فعلها: موظف باسمه، أو دعم وثيق مع من طلبه — ولا يُنسب تعديل الدعم لأحد من المكتب */
  const By = ({ id, support }: { id: string | null; support?: string | null }) => support
    ? <span><b className="text-[#9A4B00]">دعم وثيق</b><span className="block text-[11px] text-muted whitespace-normal">بطلب: {support}</span></span>
    : id ? <>{who(id)}</> : <span className="text-muted">{db ? "أنت (تجربة)" : "غير مسجّل"}</span>;
  const needle = q.trim();
  const shown = rows.filter((r) => {
    if (only && r.tenant_id !== only.id) return false;
    const t = tById[r.tenant_id];
    return textHas(q, [r.payer_name, t?.name, t?.unit || r.unit_label, pName[r.property_id], who(r.created_by), r.note, (r as any).receipt_no, (r as any).reference]);
  });

  return (
    <div data-wq-modal className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-3xl min-w-0 bg-white rounded-2xl border border-line shadow-xl p-4 sm:p-5 max-h-[88vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        {/* الترويسة لاصقة: زرّ الإغلاق يبقى في متناول الإبهام مهما طال السجل */}
        <div className="flex items-start justify-between gap-3 mb-3 sticky top-0 bg-white z-10 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-deep text-lg sm:text-xl">🕘 سجل العمليات</h2>
            {/* الشرح الطويل يزاحم الزرّ على الشاشة الصغيرة */}
            <p className="text-xs text-muted hidden sm:block">{tab === "money"
              ? "كل دفعة ومصروف وتراجع وتصحيح عدّاد — بمن سجّله ولأي وحدة وبأي ساعة."
              : "كل تعديل على المستأجرين والعقارات والدفعات والمصروفات — الاسم والوحدة والإيجار والعقد — بمن غيّره ومتى، وما كان قبله."}</p>
          </div>
          <button className="btn btn-ghost text-sm shrink-0 !px-3" onClick={onClose} aria-label="إغلاق">✕</button>
        </div>
        <div className="flex gap-1.5 mb-3 shrink-0" role="tablist" aria-label="نوع السجل">
          {([["money", "💰 الحركات المالية"], ["edits", "✏️ تعديلات البيانات"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`btn text-xs min-h-[40px] ${tab === k ? "btn-primary" : "btn-ghost"}`}>{l}</button>
          ))}
        </div>
        {only && (
          <div className="flex items-center justify-between gap-2 mb-3 rounded-xl bg-paper border border-line px-3 py-1.5 shrink-0 text-sm">
            <span className="min-w-0 truncate">سجل <b>{only.name}</b>{only.unit ? ` · الوحدة ${only.unit}` : ""}</span>
            <button type="button" className="text-xs underline underline-offset-4 min-h-[40px] shrink-0" onClick={() => setOnly(null)}>كل المكتب</button>
          </div>)}
        <input className="fld mb-3 shrink-0" placeholder="ابحث باسم المستأجر أو الوحدة أو العقار أو الموظف…" value={q} onChange={(e) => setQ(e.target.value)} />
        {deepBusy ? <p role="status" className="text-xs text-muted mb-2 shrink-0">جارٍ تحميل الحركات الأقدم…</p>
          : (tab === "edits" ? editsMore : more) && (
          <div className="flex items-center justify-between gap-2 text-xs text-muted mb-2 shrink-0">
            <span>{deep ? "يُعرض الأحدث فقط — الأقدم في كشف حساب المستأجر." : "تُعرض آخر الحركات فقط."}</span>
            {!deep && <button type="button" className="btn btn-ghost text-xs min-h-[40px]" onClick={() => setDeep(true)}>حمّل الأقدم</button>}
          </div>)}

        <div className="overflow-auto flex-1 min-w-0 border border-line rounded-xl">
          {tab === "edits" ? (
            edits === null ? <div className="p-6 text-center text-muted text-sm">جارٍ التحميل…</div>
            : editsErr ? <div className="p-6 text-sm text-late">{editsErr}</div>
            : editsShown.length === 0 ? <div className="p-6 text-center text-muted text-sm">{needle ? "لا تعديلات مطابقة." : "لا تعديلات مسجّلة بعد. (يظهر هذا السجل لصاحب المكتب والمدير.)"}</div>
            : (
            /* قائمة لا جدول: أربعة أعمدة على الجوال كانت تُقرأ بالسحب يمينًا ويسارًا */
            <ul className="divide-y divide-line">
              {editsShown.map((l) => (
                <li key={l.id} className={`p-3 text-sm ${l.kind === "delete" ? "bg-[#FBE9E7]" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-semibold"><By id={l.actor} support={l.supportFor} /></div>
                    <div className="text-[12px] text-muted shrink-0">{fmtTime(l.at)}</div>
                  </div>
                  {(!only || l.table === "payments") && <div className="text-[12px] text-muted">{[l.who, l.table !== "properties" && l.unit ? `الوحدة ${l.unit}` : "", l.table !== "properties" && l.propertyId ? pName[l.propertyId] : ""].filter(Boolean).join(" · ")}</div>}
                  <div className="mt-1">
                    {l.kind === "add" ? <span className="font-semibold text-[#137a50]">{l.table === "tenants" ? "أضاف المستأجر/الوحدة" : "أضاف العقار"}</span>
                    : l.kind === "delete" ? <span className="font-semibold text-late">{l.table === "tenants" ? "حذف الوحدة" : l.table === "properties" ? "حذف العقار" : l.table === "payments" ? "حذف الدفعة" : "حذف المصروف"}</span>
                    : <ul className="space-y-0.5">{l.changes.map((c, i) => (
                        <li key={i}><span className="text-muted">{c.label}:</span> <bdi className="line-through text-muted">{c.from}</bdi> ← <bdi className="font-semibold">{c.to}</bdi></li>
                      ))}</ul>}
                  </div>
                </li>
              ))}
            </ul>
            )
          ) : loading ? <div className="p-6 text-center text-muted text-sm">جارٍ التحميل…</div>
          : err ? <div className="p-6 text-sm text-late">{err}</div>
          : shown.length === 0 ? <div className="p-6 text-center text-muted text-sm">لا عمليات بعد.</div>
          : (
            <table className="w-full text-sm">
              <thead className="bg-paper sticky top-0">
                <tr className="text-right">
                  <th className="p-2">الوقت</th><th className="p-2">العملية</th><th className="p-2">المستأجر</th>
                  <th className="p-2">العقار</th><th className="p-2">المبلغ</th><th className="p-2">بواسطة</th><th className="p-2">ملاحظة</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const t = tById[r.tenant_id]; const neg = Number(r.amount) < 0;
                  return (
                    <tr key={r.id} className={`border-t border-line ${neg ? "bg-[#FBE9E7]" : ""}`}>
                      <td className="p-2 whitespace-nowrap text-muted" dir="ltr">{fmtTime(r.created_at)}</td>
                      <td className="p-2 whitespace-nowrap">{r.kind === "adjustment" ? <span className="font-semibold text-[#5B21B6]">⚙︎ تصحيح عدّاد</span>
                        : r.kind === "expense" ? <span className="font-semibold text-[#9A4B00]">💸 مصروف</span>
                        : neg ? <span className="font-semibold text-late">↩︎ تراجع عن دفعة</span>
                        : r.applies_to === "carried" ? "💳 سداد متأخرات سابقة" : r.applies_to === "past_debt" ? "💳 سداد دين مستأجر سابق"
                        : r.periods_covered ? `✔ دفعة (${r.periods_covered})` : "½ سداد جزئي"}</td>
                      <td className="p-2">{r.kind === "expense" ? <span className="text-muted">{r.unit ? `الوحدة ${r.unit}` : "على العقار"}</span> : <>{t?.name || r.payer_name || "—"}{(t?.unit || r.unit_label) && <span className="text-muted text-xs"> · {t?.unit || r.unit_label}</span>}{!r.tenant_id && r.payer_name && <span className="text-[10px] text-muted"> (سابق)</span>}</>}</td>
                      <td className="p-2 text-muted">{pName[r.property_id] || "—"}</td>
                      <td className={`p-2 font-semibold whitespace-nowrap ${neg ? "text-late" : ""}`}>
                        {r.kind === "adjustment"
                          ? <span className="text-muted font-normal text-xs">بلا أثر نقدي</span>
                          : <>{sar(r.amount)} <span className="text-[11px] text-muted">{METHOD_AR[r.method || ""] || ""}</span></>}
                      </td>
                      <td className="p-2 whitespace-nowrap"><By id={r.created_by} support={r.support_for} /></td>
                      <td className="p-2 text-muted">{r.note ? String(r.note).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "").replace(/\s*—\s*$/, "") : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <p className="text-[11px] text-muted mt-2">الوقت بتوقيت السعودية. الحمراء عمليات تراجع — تبقى في السجل ولا تُحذف، فالأثر محفوظ دائمًا.</p>
      </div>
    </div>
  );
}
