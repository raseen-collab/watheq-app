"use client";
import { wqConfirm } from "@/lib/confirm";
import { systemGap } from "@/lib/friendlyError";
/**
 * 🛠 قسم الصيانة (schema-v79، 5 نوفمبر 2026)
 *
 * كان الطلب يظهر فقط في شريط أعلى لوحة العقار ويختفي بعد إنجازه، بلا أولوية
 * ولا فني ولا تكلفة. هنا صفحة كاملة: فلاتر وبحث، أولوية «عاجل»، الفني وموعده،
 * صور قبل/بعد، تكلفة تُسجَّل مصروفًا فتدخل صافي المالك، وواتساب للمستأجر والفني.
 *
 * كل كتابة على الطلب عبر دوال القاعدة (الصلاحية داخلها). المصروف يُسجَّل
 * بالإدخال العادي فيمرّ بسياسة manage_expenses وسند الصرف كأي مصروف.
 */
import { useEffect, useMemo, useState } from "react";
import Icon from "@/components/Icon";
import { createClient } from "@/lib/supabase-client";
import { getOffice, OWNER_PERMS } from "@/lib/office";
import { waLink, openExternal, sar, today as todayStr, riyadhDate } from "@/lib/utils";
import { REQUEST_CATEGORIES, requestCatAr, requestLocAr } from "@/lib/hoaMoney";
import { compressImage } from "@/components/ListingPhotos";
import {
  type MaintRequest, type MaintFilter, type MaintStatus, DEFAULT_FILTER, STATUS_META, catIcon, isOpen, isUrgent,
  isLate, ageDays, agePhrase, matchesFilter, sortRequests, counts, shortDate, tenantUpdateText, techText,
  expenseNote, photoDir, PHOTO_BUCKET, MAX_PHOTOS_PER_SIDE,
  type Vendor, VENDOR_SPECIALTY, vendorsFor, cleanVendor,
} from "@/lib/maintenance";
import { type TechLinkRow, techLinkState, techLinkText, techLinkUrl, photoWho, TECH_LINK_DAYS } from "@/lib/techLink";
import { unitWordFor, unitTitle } from "@/lib/domain";

type Prop = { id: string; name: string };
type Tenant = { id: string; property_id: string; name: string; unit: string | null; phone: string | null; status?: string | null };
type LogRow = { action: string; detail: any; created_at: string };
type Notify = (k: "ok" | "err", m: string, act?: { l: string; run: () => void }) => void;
const TECH_COLS = "id,request_id,token,expires_at,revoked_at,used_at,show_tenant_phone,tech_note,views,last_seen_at,created_at";

const NEEDS = /does not exist|schema cache|Could not find/i;
function friendly(e: any): string {
  const m = String(e?.message || e || "");
  if (/not authorized|row-level security|violates/i.test(m)) return "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب.";
  if (/watheq_tenant_request_(create|update|link_expense)|watheq_tech_link|maintenance_tech_links|maintenance-photos|bucket/i.test(m) && /not.*found|does not exist|Could not find/i.test(m))
    return systemGap("MaintenanceView:35");
  if (NEEDS.test(m) && /tenant_requests|tenant_portal/i.test(m)) return systemGap("MaintenanceView:36");
  return m || "حدث خطأ — أعد المحاولة";
}

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-end sm:place-items-center bg-black/50 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-5 max-h-[92vh] overflow-auto"
        onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

const V70_COLS = "id,property_id,tenant_id,tenant_name,unit,category,location,description,status,manager_note,created_at,updated_at,closed_at";

export default function MaintenanceView({ orgName }: { orgName?: string | null }) {
  const db = useMemo(() => createClient(), []);
  const [office, setOffice] = useState<string | null>(null);
  const [perms, setPerms] = useState<Record<string, boolean>>(OWNER_PERMS);
  const [rows, setRows] = useState<MaintRequest[] | null>(null);
  const [props, setProps] = useState<Prop[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [v79, setV79] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [f, setF] = useState<MaintFilter>(DEFAULT_FILTER);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [finishing, setFinishing] = useState<MaintRequest | null>(null);
  const [toast, setToast] = useState<{ k: "ok" | "err"; m: string; act?: { l: string; run: () => void } } | null>(null);
  /* (v133) روابط الفنيين — آخر رابط لكل طلب. null = الجدول غير موجود بعد (لا يظهر شيء) */
  const [techLinks, setTechLinks] = useState<Record<string, TechLinkRow> | null>(null);
  /* (v94) دليل الفنيين — null = الجدول غير موجود بعد (لا يظهر شيء) */
  const [vendors, setVendors] = useState<Vendor[] | null>(null);
  const [vendorsOpen, setVendorsOpen] = useState(false);
  const today = todayStr();

  const may = (k: string) => perms[k] !== false;
  const canWork = may("edit_tenants") || may("record_payments");   // «edit_units» ليست مفتاحًا في الصلاحيات
  const canExpense = may("manage_expenses");

  const notify: Notify = (k, m, act) => {
    const t = { k, m, act };
    setToast(t);
    /* إشعار فيه «تراجع» يبقى أطول — ويُغلق فقط إن كان هو نفسه الظاهر */
    setTimeout(() => setToast((cur) => (cur === t ? null : cur)), act ? 9000 : 4500);
  };

  async function load() {
    setLoadErr(null);
    const o = await getOffice(db);
    if (!o) { setLoadErr("انتهت الجلسة — سجّل الدخول مجددًا"); setRows([]); return; }
    setOffice(o.officeId);
    setPerms(o.isOwner === false ? (o.perms || {}) : OWNER_PERMS);
    const [p, t] = await Promise.all([
      db.from("properties").select("id,name").eq("user_id", o.officeId).is("archived_at", null).order("name"),
      db.from("tenants").select("id,property_id,name,unit,phone,status").limit(5000),
    ]);
    setProps((p.data || []) as Prop[]);
    const pids = new Set(((p.data || []) as Prop[]).map((x) => x.id));
    setTenants(((t.data || []) as Tenant[]).filter((x) => x.status !== "vacated" && pids.has(x.property_id)));
    let r = await db.from("tenant_requests").select("*").eq("user_id", o.officeId).order("created_at", { ascending: false }).limit(600);
    if (!r.error && r.data && r.data.length && !("priority" in (r.data[0] as any))) setV79(false);
    if (r.error) {
      r = await db.from("tenant_requests").select(V70_COLS).eq("user_id", o.officeId).order("created_at", { ascending: false }).limit(600) as any;
      setV79(false);
    }
    if (r.error) { setLoadErr(friendly(r.error)); setRows([]); return; }
    setRows((r.data || []) as MaintRequest[]);
    void loadVendors(o.officeId);
    void loadTechLinks(o.officeId);
  }
  async function loadTechLinks(oid: string) {
    const q = await db.from("maintenance_tech_links").select(TECH_COLS).eq("user_id", oid).order("created_at", { ascending: true }).limit(2000);
    if (q.error) { setTechLinks(null); return; }
    const m: Record<string, TechLinkRow> = {};
    for (const l of (q.data || []) as TechLinkRow[]) m[l.request_id] = l;   // الأحدث يغلب
    setTechLinks(m);
  }
  function setTechLink(l: TechLinkRow) { setTechLinks((cur) => ({ ...(cur || {}), [l.request_id]: l })); }
  async function loadVendors(oid: string) {
    const v = await db.from("maintenance_vendors").select("id,name,phone,specialty,notes,active").eq("user_id", oid).order("name");
    setVendors(v.error ? null : ((v.data || []) as Vendor[]));
  }
  useEffect(() => { void load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const propName = (id: string) => props.find((p) => p.id === id)?.name || "—";
  const tenantOf = (r: MaintRequest) => tenants.find((t) => t.id === r.tenant_id) || null;
  const list = useMemo(() => sortRequests((rows || []).filter((r) => matchesFilter(r, f, propName))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, f, props]);
  const c = counts(rows || [], today);
  const scoped = useMemo(() => (rows || []).filter((r) => !f.property || r.property_id === f.property), [rows, f.property]);
  const cs = counts(scoped, today);

  function patch(id: string, p: Partial<MaintRequest>) {
    setRows((rs) => (rs || []).map((r) => (r.id === id ? { ...r, ...p } : r)));
  }

  async function setStatus(r: MaintRequest, status: MaintStatus, note?: string | null) {
    const { data, error } = await db.rpc("watheq_tenant_request_set_status", { p_request: r.id, p_status: status, p_note: note?.trim() || null });
    if (error) { notify("err", friendly(error)); return false; }
    patch(r.id, { status, manager_note: (data as any)?.manager_note ?? r.manager_note,
      closed_at: status === "done" || status === "rejected" ? new Date().toISOString() : null, updated_at: new Date().toISOString() });
    return true;
  }

  async function quickStart(r: MaintRequest) {
    if (await setStatus(r, "in_progress")) notify("ok", "بدأ التنفيذ — يراه المستأجر في صفحته. أرسل له الموعد بواتساب من البطاقة.");
  }

  const filterChips: { v: MaintFilter["status"]; l: string; n: number }[] = [
    { v: "open", l: "المفتوحة", n: cs.open },
    { v: "new", l: "جديد", n: cs.fresh },
    { v: "in_progress", l: "قيد التنفيذ", n: cs.working },
    { v: "done", l: "أُنجز", n: cs.done },
    { v: "all", l: "الكل", n: cs.all },
  ];

  return (
    <div className="max-w-5xl mx-auto" data-testid="maintenance">
      {/* الرأس */}
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h1 className="font-display font-bold text-deep text-2xl inline-flex items-center gap-2"><Icon name="wrench" size={24} /> الصيانة</h1>
          <p className="text-sm text-muted mt-1">طلبات المستأجرين من روابطهم وما يسجّله المكتب — من البلاغ حتى التكلفة في تقرير المالك.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {vendors !== null && (
            <button className="btn btn-ghost" onClick={() => setVendorsOpen(true)} title="فنيو المكتب — تُختار في الطلب بضغطة">
              👷 الفنيون{vendors.filter((v) => v.active).length ? ` (${vendors.filter((v) => v.active).length})` : ""}</button>
          )}
          {canWork && v79 && (
            <button className="btn btn-gold" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> طلب جديد</button>
          )}
        </div>
      </div>

      {!v79 && (
        <div className="mb-4 rounded-xl border border-[#EAD9A8] bg-[#FDF6E3] text-[#7a5c12] text-sm p-3 leading-relaxed">
          الطلبات وحالاتها تعمل الآن. الأولوية والفني والتكلفة والصور غير مفعّلة لحسابك بعد — راسلنا على واتساب 0550165210 ونفعّلها لك.
        </div>
      )}
      {loadErr && <div className="mb-4 rounded-xl border border-[#F5C6C2] bg-[#FBE9E7] text-[#8f2b26] text-sm p-3">{loadErr}</div>}

      {/* الأرقام */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        {[
          { l: "مفتوحة", n: c.open, cls: "text-deep", on: () => setF({ ...f, status: "open", urgentOnly: false }) },
          { l: "عاجلة", n: c.urgent, cls: c.urgent ? "text-late" : "text-deep", on: () => setF({ ...f, status: "open", urgentOnly: true }) },
          { l: "متأخرة", n: c.late, cls: c.late ? "text-late" : "text-deep", on: () => setF({ ...f, status: "open", urgentOnly: false }) },
          { l: "أُنجزت", n: c.done, cls: "text-paid", on: () => setF({ ...f, status: "done", urgentOnly: false }) },
        ].map((k) => (
          <button key={k.l} onClick={k.on} className="text-start rounded-2xl bg-white border border-line px-4 py-3 hover:border-goldSoft transition">
            <div className={`font-display font-bold text-2xl tabular-nums ${k.cls}`}>{rows ? k.n : "…"}</div>
            <div className="text-xs text-muted">{k.l}</div>
          </button>
        ))}
      </div>

      {/* الفلاتر */}
      <div className="rounded-2xl bg-white border border-line p-3 mb-4 space-y-2.5">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1">
          {filterChips.map((x) => (
            <button key={x.v} onClick={() => setF({ ...f, status: x.v })} aria-pressed={f.status === x.v}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${f.status === x.v ? "bg-deep text-white border-deep" : "bg-paper border-line text-ink hover:border-goldSoft"}`}>
              {x.l} <span className={`tabular-nums ${f.status === x.v ? "text-goldSoft" : "text-muted"}`}>{x.n}</span>
            </button>
          ))}
          {v79 && (
            <button onClick={() => setF({ ...f, urgentOnly: !f.urgentOnly })} aria-pressed={f.urgentOnly}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${f.urgentOnly ? "bg-late text-white border-late" : "bg-white border-[#F1C9C5] text-late"}`}>
              🚨 العاجل فقط
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-2">
          <label className="relative block">
            <span className="absolute inset-y-0 start-3 grid place-items-center text-muted"><Icon name="search" size={16} /></span>
            <input className="fld text-sm" style={{ paddingInlineStart: "2.25rem" }} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })}
              placeholder="ابحث باسم المستأجر أو الوحدة أو المشكلة أو الفني" />
          </label>
          <select className="fld text-sm" value={f.property} onChange={(e) => setF({ ...f, property: e.target.value })} aria-label="العقار">
            <option value="">كل العقارات</option>
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {/* القائمة */}
      {rows === null ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-36 rounded-2xl bg-white border border-line animate-pulse" />)}</div>
      ) : !list.length ? (
        <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-paper2 grid place-items-center text-deep mb-3"><Icon name="check" size={22} /></div>
          <div className="font-semibold text-deep">{(rows || []).length ? "لا طلبات بهذا الفلتر" : "لا طلبات صيانة بعد"}</div>
          <p className="text-sm text-muted mt-1 max-w-md mx-auto leading-relaxed">
            {(rows || []).length ? "غيّر الفلتر أو امسح البحث." : "أرسل لكل مستأجر رابطه (من قائمة الوحدة ← «رابط المستأجر») فيبلّغ عن أي عطل من جواله، أو سجّل طلبًا بنفسك من «طلب جديد»."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((r) => (
            <ReqCard key={r.id} r={r} today={today} office={office} v79={v79} canWork={canWork} canExpense={canExpense}
              property={propName(r.property_id)} tenant={tenantOf(r)} org={orgName || null}
              open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? null : r.id)}
              onStart={() => void quickStart(r)} onFinish={() => setFinishing(r)}
              onStatus={(s, n) => setStatus(r, s, n)} onPatch={(p) => patch(r.id, p)} db={db} notify={notify}
              vendors={vendors} onManageVendors={() => setVendorsOpen(true)}
              techLink={techLinks ? techLinks[r.id] || null : undefined} onTechLink={setTechLink} />
          ))}
        </div>
      )}

      {vendorsOpen && office && vendors !== null && (
        <VendorsModal db={db} office={office} vendors={vendors} canEdit={canWork} notify={notify}
          onChange={() => void loadVendors(office)} onClose={() => setVendorsOpen(false)} />
      )}
      {creating && office && (
        <CreateModal db={db} props={props} tenants={tenants} onClose={() => setCreating(false)}
          onDone={(id) => { setCreating(false); notify("ok", "سُجّل الطلب."); void load().then(() => setOpenId(id)); }} />
      )}
      {finishing && (
        <FinishModal r={finishing} db={db} canExpense={canExpense} today={today}
          onClose={() => setFinishing(null)}
          onDone={(p, msg) => { patch(finishing.id, p); setFinishing(null); notify("ok", msg); }}
          setStatus={(n) => setStatus(finishing, "done", n)} />
      )}

      {toast && (
        <div role="status" className={`fixed bottom-4 inset-x-4 sm:inset-x-auto sm:start-1/2 sm:-translate-x-1/2 z-[60] rounded-xl px-4 py-3 text-sm font-semibold shadow-lg flex items-center gap-3 ${toast.k === "ok" ? "bg-deep text-white" : "bg-late text-white"}`}>
          <span className="flex-1">{toast.m}</span>
          {toast.act && (
            <button className="shrink-0 rounded-lg bg-white/15 hover:bg-white/25 px-3 min-h-[36px] underline underline-offset-2"
              onClick={() => { const a = toast.act!; setToast(null); a.run(); }}>{toast.act.l}</button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── البطاقة ─────────────────────────────────────────────────────
function ReqCard({ r, today, office, v79, canWork, canExpense, property, tenant, org, open, onToggle, onStart, onFinish, onStatus, onPatch, db, notify, vendors, onManageVendors, techLink, onTechLink }: {
  r: MaintRequest; today: string; office: string | null; v79: boolean; canWork: boolean; canExpense: boolean;
  property: string; tenant: Tenant | null; org: string | null; open: boolean; onToggle: () => void;
  onStart: () => void; onFinish: () => void; onStatus: (s: MaintStatus, note?: string | null) => Promise<boolean>;
  onPatch: (p: Partial<MaintRequest>) => void; db: any; notify: Notify;
  vendors: Vendor[] | null; onManageVendors: () => void;
  /** undefined = الميزة غير مفعّلة (قبل v133) · null = لا رابط لهذا الطلب */
  techLink?: TechLinkRow | null; onTechLink: (l: TechLinkRow) => void;
}) {
  const meta = STATUS_META[r.status] || STATUS_META.new;
  const ci = catIcon(r.category);
  const age = ageDays(r, today);
  const late = isLate(r, today);
  const phone = tenant?.phone || null;
  const waTenant = phone ? waLink(phone, tenantUpdateText(r, { org })) : null;

  return (
    <article className={`relative rounded-2xl bg-white border ${late ? "border-[#F1C9C5]" : "border-line"} shadow-[0_1px_2px_rgba(11,33,31,.04)] overflow-hidden`}>
      <span aria-hidden="true" className={`absolute inset-y-0 start-0 w-1.5 ${meta.bar}`} />
      <div className="p-4 ps-5">
        <div className="flex items-start gap-3">
          <span className={`shrink-0 w-11 h-11 rounded-xl grid place-items-center ${ci.tint}`}><Icon name={ci.icon} size={22} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display font-bold text-deep text-[15.5px] leading-snug">
                {requestCatAr(r.category)} <span className="font-sans font-normal text-muted text-sm">· {requestLocAr(r.location)}</span>
              </h3>
              <span className={`shrink-0 text-[11.5px] font-bold rounded-full border px-2.5 py-0.5 ${meta.pill}`}>{meta.label}</span>
            </div>
            <div className="text-[13px] text-muted mt-0.5 truncate">
              {r.tenant_name || "بدون مستأجر"}{r.unit ? ` · ${unitTitle("وحدة", r.unit, "plain")}` : ""} · {property}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-3">
          {isUrgent(r) && <span className="text-[11.5px] font-bold rounded-md bg-[#FBE9E7] text-late px-2 py-0.5">🚨 عاجل</span>}
          <span className={`text-[11.5px] rounded-md px-2 py-0.5 inline-flex items-center gap-1 ${late ? "bg-[#FBE9E7] text-late font-bold" : "bg-paper2 text-muted"}`}>
            <Icon name="clock" size={12} /> {late ? `متأخر · ${agePhrase(age)}` : isOpen(r) ? agePhrase(age) : `استغرق ${age ? `${age} ${age === 1 ? "يوم" : age === 2 ? "يومين" : "أيام"}` : "أقل من يوم"}`}
          </span>
          {r.source === "office" && <span className="text-[11.5px] rounded-md bg-paper2 text-muted px-2 py-0.5">سجّله المكتب</span>}
          {r.tech_name && <span className="text-[11.5px] rounded-md bg-[#E6F0FA] text-[#1F4F80] px-2 py-0.5">👷 {r.tech_name}</span>}
          {techLink && techLinkState(techLink, r.status) === "ok" && <span className="text-[11.5px] rounded-md bg-[#EEE9F8] text-[#4B3A8A] px-2 py-0.5">🔗 أُرسل رابط للفني</span>}
          {techLink?.used_at && <span className="text-[11.5px] rounded-md bg-[#E3F4EA] text-paid px-2 py-0.5">✅ أنجزه الفني عبر الرابط</span>}
          {r.visit_date && <span className="text-[11.5px] rounded-md bg-[#E6F0FA] text-[#1F4F80] px-2 py-0.5 inline-flex items-center gap-1"><Icon name="calendar" size={12} /> {shortDate(r.visit_date)}</span>}
          {r.cost != null && <span className="text-[11.5px] rounded-md bg-[#E3F4EA] text-paid px-2 py-0.5 tabular-nums">💰 {sar(Number(r.cost))} ريال</span>}
        </div>

        <p className={`text-sm text-ink mt-2.5 whitespace-pre-wrap break-words leading-relaxed ${open ? "" : "line-clamp-2"}`}>{r.description}</p>
        {r.manager_note && <p className="text-[12.5px] text-muted mt-1">ردّك: {r.manager_note}</p>}

        <div className="flex flex-wrap items-center gap-2 mt-3">
          {canWork && r.status === "new" && <button className="btn btn-primary text-sm" onClick={onStart}>ابدأ التنفيذ</button>}
          {canWork && r.status === "in_progress" && <button className="btn text-sm bg-paid text-white hover:opacity-90" onClick={onFinish}><Icon name="check" size={15} /> تم الإنجاز</button>}
          {waTenant && (
            <button className="btn btn-ghost text-sm" onClick={() => openExternal(waTenant)} title="رسالة جاهزة بحالة الطلب">
              <Icon name="whatsapp" size={15} /> حدّث المستأجر
            </button>
          )}
          <button className="btn btn-ghost text-sm ms-auto" onClick={onToggle} aria-expanded={open}>
            {open ? "إخفاء التفاصيل" : "التفاصيل"} <span aria-hidden="true">{open ? "▴" : "▾"}</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-line bg-paper/60 p-4 ps-5 grid gap-4 lg:grid-cols-2">
          {v79 && <TechPanel r={r} canWork={canWork} property={property} tenant={tenant} org={org} db={db} notify={notify} onPatch={onPatch} vendors={vendors} onManageVendors={onManageVendors} />}
          {v79 && techLink !== undefined && <TechLinkPanel r={r} link={techLink} canWork={canWork} property={property} org={org} db={db} notify={notify} onLink={onTechLink} />}
          {v79 && office && <PhotosPanel r={r} office={office} canWork={canWork} db={db} />}
          {canWork && <StatusPanel r={r} onStatus={onStatus} notify={notify} />}
          {v79 && <CostPanel r={r} canWork={canWork} canExpense={canExpense} onFinish={onFinish} />}
          <HistoryPanel r={r} db={db} />
        </div>
      )}
    </article>
  );
}

const panel = "rounded-xl bg-white border border-line p-3.5";
const panelH = "text-sm font-bold text-deep mb-2.5 inline-flex items-center gap-1.5";

function TechPanel({ r, canWork, property, tenant, org, db, notify, onPatch, vendors, onManageVendors }: {
  r: MaintRequest; canWork: boolean; property: string; tenant: Tenant | null; org: string | null; db: any;
  notify: Notify; onPatch: (p: Partial<MaintRequest>) => void;
  vendors: Vendor[] | null; onManageVendors: () => void;
}) {
  const [d, setD] = useState({ priority: r.priority || "normal", tech_name: r.tech_name || "", tech_phone: r.tech_phone || "", visit_date: r.visit_date || "" });
  const [busy, setBusy] = useState(false);
  const dirty = d.priority !== (r.priority || "normal") || d.tech_name !== (r.tech_name || "") || d.tech_phone !== (r.tech_phone || "") || d.visit_date !== (r.visit_date || "");
  async function save() {
    setBusy(true);
    const { data, error } = await db.rpc("watheq_tenant_request_update", {
      p_request: r.id, p_priority: d.priority, p_tech_name: d.tech_name.trim() || null,
      p_tech_phone: d.tech_phone.trim() || null, p_visit_date: d.visit_date || null,
    });
    setBusy(false);
    if (error) return notify("err", friendly(error));
    onPatch({ priority: (data as any).priority, tech_name: (data as any).tech_name, tech_phone: (data as any).tech_phone, visit_date: (data as any).visit_date });
    notify("ok", "حُفظ.");
  }
  const cur = { ...r, priority: d.priority as any, tech_name: d.tech_name || null, visit_date: d.visit_date || null };
  const waTech = (r.tech_phone || d.tech_phone) ? waLink(d.tech_phone || r.tech_phone!, techText(cur, { property, tenantPhone: tenant?.phone, org })) : null;
  return (
    <section className={panel}>
      <h4 className={panelH}><Icon name="users" size={16} /> الفني والموعد</h4>
      <div className="grid grid-cols-2 gap-2 mb-2">
        {(["normal", "urgent"] as const).map((p) => (
          <button key={p} type="button" disabled={!canWork} onClick={() => setD({ ...d, priority: p })} aria-pressed={d.priority === p}
            className={`rounded-lg border-2 min-h-[38px] text-sm font-semibold transition ${d.priority === p ? (p === "urgent" ? "border-late bg-[#FBE9E7] text-late" : "border-deep bg-paper2 text-deep") : "border-line bg-white text-muted"}`}>
            {p === "urgent" ? "🚨 عاجل" : "عادي"}
          </button>
        ))}
      </div>
      {vendors !== null && canWork && (
        <div className="mb-2">
          {vendors.some((v) => v.active) ? (
            <select className="fld text-sm" value="" aria-label="اختر من فنيي المكتب"
              onChange={(e) => { const v = vendors.find((x) => x.id === e.target.value); if (v) setD({ ...d, tech_name: v.name, tech_phone: v.phone || "" }); }}>
              <option value="">👷 اختر من فنيي المكتب…</option>
              {vendorsFor(r.category, vendors).map((v) => (
                <option key={v.id} value={v.id}>{v.name} — {VENDOR_SPECIALTY[v.specialty] || "أخرى"}{v.phone ? ` · ${v.phone}` : ""}</option>
              ))}
            </select>
          ) : (
            <button type="button" className="text-xs text-gold underline" onClick={onManageVendors}>+ أضف فنيي مكتبك مرة واحدة واخترهم هنا بضغطة</button>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <input className="fld text-sm" disabled={!canWork} value={d.tech_name} maxLength={80} onChange={(e) => setD({ ...d, tech_name: e.target.value })} placeholder="اسم الفني" />
        <input className="fld text-sm" disabled={!canWork} type="tel" dir="ltr" value={d.tech_phone} maxLength={20} onChange={(e) => setD({ ...d, tech_phone: e.target.value })} placeholder="05xxxxxxxx" />
        <label className="col-span-2 block">
          <span className="block text-xs text-muted mb-1">موعد الزيارة</span>
          <input className="fld text-sm" disabled={!canWork} type="date" value={d.visit_date} onChange={(e) => setD({ ...d, visit_date: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2 mt-2.5">
        {canWork && <button className="btn btn-primary text-sm" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "…" : "حفظ"}</button>}
        {waTech && <button className="btn btn-ghost text-sm" onClick={() => openExternal(waTech)} title="ترسل للفني النوع والمكان والمشكلة والموعد"><Icon name="whatsapp" size={15} /> أرسل للفني</button>}
      </div>
    </section>
  );
}

/* ============================================================
 * (14 ديسمبر 2026) «رابط الفني» — schema-v133
 * صفحة بلا حساب للفني لهذا الطلب وحده: يرفع صور قبل/بعد ويضغط «تم الإنجاز»
 * فيُغلق الطلب بالانتقال نفسه الذي هنا. رابط نشط واحد · ينتهي بعد 14 يومًا أو بإغلاق الطلب.
 * الإلغاء فوري مع «تراجع» في الإشعار (يعود الرابط نفسه فلا يحتاج الفني رسالة جديدة).
 * ============================================================ */
function TechLinkPanel({ r, link, canWork, property, org, db, notify, onLink }: {
  r: MaintRequest; link: TechLinkRow | null; canWork: boolean; property: string; org: string | null; db: any;
  notify: Notify; onLink: (l: TechLinkRow) => void;
}) {
  const [showPhone, setShowPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const st = link ? techLinkState(link, r.status) : null;
  const url = link && st === "ok" ? techLinkUrl(origin, link.token || "") : "";
  const open = r.status === "new" || r.status === "in_progress";
  const unitWord = unitWordFor(null, null);
  const waText = url ? techLinkText(r, { property, url, org, unitWord }) : "";

  async function create() {
    setBusy(true);
    const { data, error } = await db.rpc("watheq_tech_link_create", { p_request: r.id, p_show_tenant_phone: showPhone, p_days: TECH_LINK_DAYS });
    setBusy(false);
    if (error || !data?.token) return notify("err", friendly(error || "تعذّر إنشاء الرابط"));
    onLink({ id: data.id, request_id: r.id, token: data.token, expires_at: data.expires_at, revoked_at: null, used_at: null,
      show_tenant_phone: !!data.show_tenant_phone, views: 0, last_seen_at: null, created_at: new Date().toISOString() });
    notify("ok", "جاهز ✓ — انسخ الرابط أو أرسله للفني واتساب.");
  }
  async function restore(l: TechLinkRow) {
    const { data, error } = await db.rpc("watheq_tech_link_restore", { p_link: l.id });
    if (error) return notify("err", friendly(error));
    onLink({ ...l, revoked_at: null, token: data?.token || l.token });
    notify("ok", "أُعيد الرابط — يعمل عند الفني كما كان.");
  }
  async function revoke() {
    if (!link) return;
    setBusy(true);
    const { data, error } = await db.rpc("watheq_tech_link_revoke", { p_link: link.id });
    setBusy(false);
    if (error) return notify("err", friendly(error));
    const before = link;
    onLink({ ...link, revoked_at: data?.revoked_at || new Date().toISOString() });
    notify("ok", "أُلغي رابط الفني — لم يعد يفتح.", { l: "تراجع", run: () => void restore(before) });
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("انسخ الرابط:", url); }
  }

  return (
    <section className={panel} data-testid="tech-link">
      <h4 className={panelH}><Icon name="link" size={16} /> رابط الفني</h4>
      {link?.used_at ? (
        <div className="rounded-lg border border-[#BFE3CD] bg-[#E3F4EA] text-paid px-3 py-2 text-sm">
          <b>✅ أنجزه الفني عبر الرابط</b> <span className="text-[12px]">· {shortDate(riyadhDate(link.used_at))}</span>
          {link.tech_note && <div className="text-ink text-[13px] mt-1 break-words">ملاحظته: {link.tech_note}</div>}
        </div>
      ) : url ? (
        <div className="space-y-2">
          <div dir="ltr" className="text-[12px] font-mono break-all text-deep bg-paper2 border border-line rounded-lg p-2 select-all">{url}</div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost text-sm" onClick={() => void copy()}>{copied ? "نُسخ ✓" : "📋 نسخ"}</button>
            <button className="btn btn-ghost text-sm" onClick={() => openExternal(waLink(r.tech_phone || "", waText))}
              title={r.tech_phone ? `إلى ${r.tech_name || r.tech_phone}` : "اختر الفني من واتساب"}>
              <Icon name="whatsapp" size={15} /> {r.tech_phone ? "أرسل للفني" : "أرسل واتساب"}
            </button>
            <a className="btn btn-ghost text-sm" href={url} target="_blank" rel="noreferrer">معاينة</a>
          </div>
          <p className="text-[11.5px] text-muted leading-relaxed">
            صالح حتى {shortDate(riyadhDate(link!.expires_at))} أو حتى يُغلق الطلب · {link!.last_seen_at ? `فتحه الفني آخر مرة ${shortDate(riyadhDate(link!.last_seen_at))}` : "لم يُفتح بعد"}
            {" · "}{link!.show_tenant_phone ? "يرى جوال المستأجر" : "لا يرى جوال المستأجر"}
          </p>
          {canWork && <button className="btn btn-ghost text-xs text-late" disabled={busy} onClick={() => void revoke()}>{busy ? "…" : "إلغاء الرابط"}</button>}
        </div>
      ) : !open ? (
        <p className="text-[12.5px] text-muted leading-relaxed">الطلب مغلق — أعد فتحه من «الحالة» إن احتجت إرسال رابط للفني.</p>
      ) : canWork ? (
        <div className="space-y-2">
          <p className="text-[12.5px] text-muted leading-relaxed">
            {st === "expired" ? "انتهت مدة الرابط السابق. " : st === "revoked" ? "أُلغي الرابط السابق. " : ""}
            صفحة بلا حساب يرى فيها الفني المشكلة والمكان وجوال مكتبك، ويرفع صور قبل وبعد ثم يضغط «تم الإنجاز». لا يرى الإيجار ولا الدفعات ولا هوية المستأجر.
          </p>
          <label className="flex items-start gap-2 text-sm cursor-pointer rounded-lg border border-line px-3 py-2">
            <input type="checkbox" className="mt-1" checked={showPhone} onChange={(e) => setShowPhone(e.target.checked)} />
            <span>أظهر جوال المستأجر للفني <span className="text-[11.5px] text-muted block">ليتفق معه على الموعد مباشرة — مخفي إن لم تختره.</span></span>
          </label>
          <button className="btn btn-primary text-sm" disabled={busy} onClick={() => void create()}>{busy ? "…" : "🔗 أنشئ رابط الفني"}</button>
        </div>
      ) : (
        <p className="text-[12.5px] text-muted">إنشاء رابط الفني يحتاج صلاحية الصيانة — اطلبها من صاحب المكتب.</p>
      )}
    </section>
  );
}

type Shot = { path: string; url: string; side: "before" | "after"; who?: "tech" | "tenant" | null };
function PhotosPanel({ r, office, canWork, db }: { r: MaintRequest; office: string; canWork: boolean; db: any }) {
  const [shots, setShots] = useState<Shot[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dir = photoDir(office, r.id);
  async function load() {
    setErr(null);
    const { data: files, error } = await db.storage.from(PHOTO_BUCKET).list(dir, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
    if (error) { setErr(friendly(error)); setShots([]); return; }
    const names = (files || []).filter((x: any) => x.name && /^(before|after)-/.test(x.name)).map((x: any) => x.name as string);
    if (!names.length) { setShots([]); return; }
    const paths = names.map((n: string) => `${dir}/${n}`);
    const { data: signed, error: e2 } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
    if (e2) { setErr(friendly(e2)); setShots([]); return; }
    setShots((signed || []).map((s: any, i: number) => ({ path: paths[i], url: s.signedUrl, side: names[i].startsWith("after-") ? "after" : "before", who: photoWho(names[i]) }))
      .filter((s: Shot) => s.url));
  }
  useEffect(() => { if (shots === null) void load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shots]);

  async function upload(side: "before" | "after", files: FileList | null) {
    if (!files?.length) return;
    setErr(null); setBusy(side);
    try {
      const have = (shots || []).filter((s) => s.side === side).length;
      const take = Array.from(files).filter((x) => /^image\//.test(x.type)).slice(0, Math.max(0, MAX_PHOTOS_PER_SIDE - have));
      if (!take.length) throw new Error(`الحد ${MAX_PHOTOS_PER_SIDE} صور ${side === "before" ? "قبل" : "بعد"} لكل طلب`);
      for (const file of take) {
        const blob = await compressImage(file);
        const path = `${dir}/${side}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
        const { error } = await db.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw error;
      }
      setShots(null);
    } catch (e) { setErr(friendly(e)); }
    setBusy(null);
  }
  async function remove(s: Shot) {
    if (!(await wqConfirm("حذف هذه الصورة نهائيًّا؟"))) return;
    setBusy(s.path);
    const { error } = await db.storage.from(PHOTO_BUCKET).remove([s.path]);
    setBusy(null);
    if (error) return setErr(friendly(error));
    setShots((shots || []).filter((x) => x.path !== s.path));
  }

  return (
    <section className={panel}>
      <h4 className={panelH}><Icon name="camera" size={16} /> صور قبل وبعد</h4>
      {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2 mb-2">{err}</div>}
      <div className="grid grid-cols-2 gap-3">
        {(["before", "after"] as const).map((side) => {
          const mine = (shots || []).filter((s) => s.side === side);
          return (
            <div key={side} className="min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span className={`text-xs font-bold ${side === "after" ? "text-paid" : "text-goldInk"}`}>{side === "before" ? "قبل" : "بعد"} <span className="text-muted font-normal">({mine.length})</span></span>
                {canWork && (
                  <label className={`text-xs font-semibold text-deep cursor-pointer rounded-md border border-line bg-paper px-2 py-0.5 ${busy ? "opacity-50 pointer-events-none" : ""}`}>
                    {busy === side ? "جارٍ الرفع…" : "+ صورة"}
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void upload(side, e.target.files); e.target.value = ""; }} />
                  </label>
                )}
              </div>
              {shots === null ? <div className="h-20 rounded-lg bg-paper2 animate-pulse" /> : !mine.length ? (
                <div className="h-20 rounded-lg border border-dashed border-line grid place-items-center text-muted"><Icon name="image" size={20} /></div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {mine.map((s) => (
                    <div key={s.path} className="relative rounded-lg overflow-hidden border border-line bg-paper aspect-square">
                      <a href={s.url} target="_blank" rel="noreferrer" title="فتح بالحجم الكامل">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={s.url} alt={side === "before" ? "قبل الصيانة" : "بعد الصيانة"} className="w-full h-full object-cover" loading="lazy" />
                      </a>
                      {s.who && <span className="absolute bottom-1 end-1 bg-black/60 text-white rounded-md text-[10px] px-1.5 py-0.5">{s.who === "tech" ? "الفني" : "المستأجر"}</span>}
                      {canWork && (
                        <button className="absolute top-1 start-1 bg-black/60 text-white rounded-md text-[10px] px-1.5 py-0.5 hover:bg-late"
                          onClick={() => void remove(s)} disabled={busy === s.path} aria-label="حذف الصورة">{busy === s.path ? "…" : "✕"}</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[11.5px] text-muted mt-2 leading-relaxed">تُضغط تلقائيًّا قبل الرفع، ويراها المستأجر في صفحته مع حالة طلبه. صور المستأجر (مع بلاغه) والفني (من رابطه) تظهر هنا بشارة.</p>
    </section>
  );
}

function StatusPanel({ r, onStatus, notify }: { r: MaintRequest; onStatus: (s: MaintStatus, n?: string | null) => Promise<boolean>; notify: Notify }) {
  const [s, setS] = useState<MaintStatus>(r.status);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setS(r.status); }, [r.status]);
  async function save() {
    if (s === "rejected" && note.trim().length < 3 && !r.manager_note) return notify("err", "اكتب سبب الرفض — يظهر للمستأجر.");
    setBusy(true);
    const ok = await onStatus(s, note);
    setBusy(false);
    if (ok) { setNote(""); notify("ok", `حُدّث الطلب: ${STATUS_META[s].label} — يراه المستأجر في صفحته.`); }
  }
  return (
    <section className={panel}>
      <h4 className={panelH}><Icon name="edit" size={16} /> الحالة وردّك للمستأجر</h4>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-2">
        {(["new", "in_progress", "done", "rejected"] as const).map((x) => (
          <button key={x} type="button" onClick={() => setS(x)} aria-pressed={s === x}
            className={`rounded-lg border text-xs font-semibold min-h-[34px] transition ${s === x ? STATUS_META[x].pill + " border-2" : "bg-white border-line text-muted"}`}>{STATUS_META[x].label}</button>
        ))}
      </div>
      <input className="fld text-sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder={s === "rejected" ? "سبب الرفض — يظهر للمستأجر" : s === "in_progress" ? "مثال: الفني يزوركم الأحد (اختياري)" : s === "done" ? "مثال: تم تغيير الخلاط (اختياري)" : "ردّ للمستأجر (اختياري)"} />
      <button className="btn btn-primary text-sm mt-2" disabled={busy || (s === r.status && !note.trim())} onClick={() => void save()}>{busy ? "…" : "حفظ"}</button>
    </section>
  );
}

function CostPanel({ r, canWork, canExpense, onFinish }: { r: MaintRequest; canWork: boolean; canExpense: boolean; onFinish: () => void }) {
  return (
    <section className={panel}>
      <h4 className={panelH}><Icon name="money" size={16} /> التكلفة</h4>
      {r.cost != null ? (
        <div className="text-sm">
          <b className="text-paid tabular-nums">{sar(Number(r.cost))} ريال</b> <span className="text-muted">سُجّلت مصروف صيانة على العقار — تجدها في «المصروفات» بخصمها من صافي المالك أو بدونه حسب اختيارك.</span>
        </div>
      ) : (
        <>
          <p className="text-[12.5px] text-muted leading-relaxed">سجّل ما دُفع للفني فيُضاف لمصروفات العقار تلقائيًّا ويُخصم من صافي المالك (أو يبقى على المكتب).</p>
          {canWork && canExpense && <button className="btn btn-ghost text-sm mt-2" onClick={onFinish}><Icon name="plus" size={15} /> {r.status === "done" ? "سجّل التكلفة" : "أنجز وسجّل التكلفة"}</button>}
          {!canExpense && <p className="text-[11.5px] text-muted mt-1">تسجيل التكلفة يحتاج صلاحية «المصروفات».</p>}
        </>
      )}
    </section>
  );
}

function HistoryPanel({ r, db }: { r: MaintRequest; db: any }) {
  const [log, setLog] = useState<LogRow[] | null>(null);
  useEffect(() => {
    void (async () => {
      const { data } = await db.from("tenant_portal_audit").select("action,detail,created_at")
        .in("action", ["request_status", "request_create", "request_edit", "request_expense", "request_tech_link"])
        .eq("detail->>request_id", r.id).order("id", { ascending: true }).limit(60);
      setLog((data || []) as LogRow[]);
    })();
  }, [db, r.id, r.status, r.updated_at]);
  const line = (x: LogRow): { t: string; tone: string } => {
    const d = x.detail || {};
    if (x.action === "request_create") return { t: "سجّله المكتب", tone: "bg-deep" };
    if (x.action === "request_status" && d.via === "tech_link")
      return { t: d.op === "undo" ? "تراجع الفني عن الإنجاز — عاد «قيد التنفيذ»"
        : `${STATUS_META[d.to as MaintStatus]?.label || d.to} — الفني عبر الرابط${d.tech_note ? `: ${d.tech_note}` : ""}`,
        tone: STATUS_META[d.to as MaintStatus]?.bar || "bg-muted" };
    if (x.action === "request_status") return { t: `${STATUS_META[d.to as MaintStatus]?.label || d.to}${d.note ? ` — ${d.note}` : ""}`, tone: STATUS_META[d.to as MaintStatus]?.bar || "bg-muted" };
    if (x.action === "request_tech_link")
      return { t: d.op === "revoke" ? "أُلغي رابط الفني" : d.op === "restore" ? "أُعيد رابط الفني (تراجع)" : `أُنشئ رابط للفني${d.tenant_phone ? " (مع جوال المستأجر)" : ""}`, tone: "bg-[#6B5BB5]" };
    if (x.action === "request_edit") return { t: [d.priority === "urgent" ? "عاجل" : null, d.tech_name ? `الفني: ${d.tech_name}` : null, d.visit_date ? `الموعد: ${shortDate(d.visit_date)}` : null].filter(Boolean).join(" · ") || "تعديل التفاصيل", tone: "bg-[#2F6FB0]" };
    return { t: `سُجّلت التكلفة: ${sar(Number(d.amount))} ريال`, tone: "bg-paid" };
  };
  return (
    <section className={`${panel} lg:col-span-2`}>
      <h4 className={panelH}><Icon name="history" size={16} /> السجل</h4>
      <ol className="relative border-s-2 border-line ms-1.5 space-y-2">
        <li className="ps-4 relative text-[13px]">
          <span className="absolute -start-[7px] top-1.5 w-3 h-3 rounded-full bg-[#C9861A]" />
          <b className="text-deep">{r.source === "office" ? "فُتح الطلب" : "بلّغ المستأجر"}</b> <span className="text-muted">· {shortDate(riyadhDate(r.created_at))}</span>
        </li>
        {(log || []).filter((x) => x.action !== "request_create").map((x, i) => {
          const L = line(x);
          return (
            <li key={i} className="ps-4 relative text-[13px]">
              <span className={`absolute -start-[7px] top-1.5 w-3 h-3 rounded-full ${L.tone}`} />
              <span className="text-ink break-words">{L.t}</span> <span className="text-muted">· {shortDate(riyadhDate(x.created_at))}</span>
            </li>
          );
        })}
        {log === null && <li className="ps-4 text-xs text-muted">…</li>}
      </ol>
    </section>
  );
}

// ─── طلب جديد من المكتب ──────────────────────────────────────────
function CreateModal({ db, props, tenants, onClose, onDone }: {
  db: any; props: Prop[]; tenants: Tenant[]; onClose: () => void; onDone: (id: string) => void;
}) {
  const [d, setD] = useState({ property: props[0]?.id || "", tenant: "", unit: "", category: "plumbing", location: "unit", priority: "normal", description: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ts = tenants.filter((t) => t.property_id === d.property).sort((a, b) => String(a.unit || "").localeCompare(String(b.unit || ""), "ar", { numeric: true }));
  async function submit() {
    setErr(null);
    if (!d.property) return setErr("اختر العقار");
    if (d.description.trim().length < 3) return setErr("اكتب وصف المشكلة");
    setBusy(true);
    const { data, error } = await db.rpc("watheq_tenant_request_create", {
      p_property: d.property, p_tenant: d.tenant || null, p_unit: d.tenant ? null : (d.unit.trim() || null),
      p_category: d.category, p_location: d.location, p_description: d.description.trim(), p_priority: d.priority,
    });
    setBusy(false);
    if (error) return setErr(friendly(error));
    onDone(String(data));
  }
  return (
    <Overlay onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-display font-bold text-deep text-lg">طلب صيانة جديد</h3>
          <p className="text-xs text-muted mt-0.5">مستأجر اتصل؟ أو لاحظت عطلًا في الأجزاء المشتركة؟ سجّله هنا ويظهر للمستأجر في صفحته.</p>
        </div>
        <button className="btn btn-ghost text-sm" onClick={onClose}>إغلاق</button>
      </div>
      <div className="space-y-3">
        <label className="block"><span className="block text-sm font-semibold mb-1">العقار</span>
          <select className="fld text-sm" value={d.property} onChange={(e) => setD({ ...d, property: e.target.value, tenant: "" })}>
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="block text-sm font-semibold mb-1">المستأجر</span>
            <select className="fld text-sm" value={d.tenant} onChange={(e) => setD({ ...d, tenant: e.target.value })}>
              <option value="">— بدون (أجزاء مشتركة) —</option>
              {ts.map((t) => <option key={t.id} value={t.id}>{t.unit ? `${t.unit} · ` : ""}{t.name}</option>)}
            </select></label>
          <label className="block"><span className="block text-sm font-semibold mb-1">الوحدة <span className="text-muted font-normal text-xs">— اختياري</span></span>
            <input className="fld text-sm" disabled={!!d.tenant} value={d.tenant ? (ts.find((t) => t.id === d.tenant)?.unit || "") : d.unit} maxLength={40}
              onChange={(e) => setD({ ...d, unit: e.target.value })} placeholder="مثال: الدرج أو 12" /></label>
        </div>
        <div>
          <span className="block text-sm font-semibold mb-1">نوع المشكلة</span>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {REQUEST_CATEGORIES.map((x) => {
              const ci = catIcon(x.v);
              return (
                <button key={x.v} type="button" onClick={() => setD({ ...d, category: x.v })} aria-pressed={d.category === x.v}
                  className={`rounded-xl border-2 p-2 text-xs font-semibold flex flex-col items-center gap-1 transition ${d.category === x.v ? "border-deep bg-paper2" : "border-line bg-white"}`}>
                  <span className={`w-8 h-8 rounded-lg grid place-items-center ${ci.tint}`}><Icon name={ci.icon} size={17} /></span>{x.l}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><span className="block text-sm font-semibold mb-1">المكان</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(["unit", "common"] as const).map((x) => (
                <button key={x} type="button" onClick={() => setD({ ...d, location: x })} aria-pressed={d.location === x}
                  className={`rounded-lg border-2 min-h-[38px] text-xs font-semibold ${d.location === x ? "border-deep bg-paper2 text-deep" : "border-line text-muted"}`}>{x === "unit" ? "داخل الوحدة" : "مشتركة"}</button>
              ))}
            </div></div>
          <div><span className="block text-sm font-semibold mb-1">الأولوية</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(["normal", "urgent"] as const).map((x) => (
                <button key={x} type="button" onClick={() => setD({ ...d, priority: x })} aria-pressed={d.priority === x}
                  className={`rounded-lg border-2 min-h-[38px] text-xs font-semibold ${d.priority === x ? (x === "urgent" ? "border-late bg-[#FBE9E7] text-late" : "border-deep bg-paper2 text-deep") : "border-line text-muted"}`}>{x === "urgent" ? "🚨 عاجل" : "عادي"}</button>
              ))}
            </div></div>
        </div>
        <label className="block"><span className="block text-sm font-semibold mb-1">الوصف</span>
          <textarea className="fld text-sm" rows={3} maxLength={1000} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })}
            placeholder="مثال: تسريب مياه تحت مغسلة المطبخ" /></label>
        {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2">{err}</div>}
        <button className="btn btn-gold w-full" disabled={busy} onClick={() => void submit()}>{busy ? "…" : "سجّل الطلب"}</button>
      </div>
    </Overlay>
  );
}

// ─── الإنجاز والتكلفة ────────────────────────────────────────────
function FinishModal({ r, db, canExpense, today, onClose, onDone, setStatus }: {
  r: MaintRequest; db: any; canExpense: boolean; today: string; onClose: () => void;
  onDone: (p: Partial<MaintRequest>, msg: string) => void; setStatus: (note?: string | null) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const [cost, setCost] = useState("");
  const [billable, setBillable] = useState(true);
  const [paidBy, setPaidBy] = useState<"collections" | "office" | "owner">("collections");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const amount = Number(String(cost).replace(/[^\d.]/g, ""));
  const alreadyDone = r.status === "done";
  /* (مراجعة 5 نوفمبر) ما نجح من الخطوات يُحفظ: إعادة المحاولة بعد فشل الربط
     لا تُدخل مصروفًا ثانيًا ولا تكرّر «أُنجز» في سجل المستأجر */
  const [closed, setClosed] = useState(alreadyDone);
  const [saved, setSaved] = useState<{ id: string; amount: number; voucher_no?: string | null } | null>(null);
  /* طلب سُجّلت تكلفته من قبل (ثم أُعيد فتحه) لا يقبل تكلفة ثانية من هنا */
  const hasCost = r.expense_id != null || r.cost != null;
  const allowCost = canExpense && !hasCost;

  async function go() {
    setErr(null);
    if (cost && (!isFinite(amount) || amount <= 0)) return setErr("المبلغ غير صحيح");
    setBusy(true);
    if (!closed) {
      const ok = await setStatus(note);
      if (!ok) { setBusy(false); return; }
      setClosed(true);
    }
    if (!(amount > 0) || !allowCost) {
      setBusy(false);
      return onDone({ status: "done" }, "أُنجز الطلب ✓ — أضف صور «بعد» من التفاصيل وأرسل للمستأجر.");
    }
    try {
      const o = await getOffice(db);
      if (!o) throw new Error("انتهت الجلسة");
      let ex: any = saved;
      if (!ex) {
      const { data, error } = await db.from("expenses").insert({
        user_id: (r as any).user_id || o.officeId, property_id: r.property_id, unit: r.unit || null, category: "maintenance",
        amount: Math.round(amount * 100) / 100, spent_on: today, note: expenseNote(r), vendor: r.tech_name || null,
        billable, paid_by: paidBy, status: "paid",
      }).select("id,amount,voucher_no").single();
      if (error) throw error;
      ex = data; setSaved(data as any);
      }
      const { error: e2 } = await db.rpc("watheq_tenant_request_link_expense", { p_request: r.id, p_expense: (ex as any).id });
      if (e2) throw e2;
      setBusy(false);
      onDone({ status: "done", cost: Number((ex as any).amount), expense_id: (ex as any).id },
        `أُنجز الطلب ✓ وسُجّلت التكلفة ${sar(Number((ex as any).amount))} ريال${(ex as any).voucher_no ? ` · سند صرف ${(ex as any).voucher_no}` : ""}.`);
    } catch (e) {
      setBusy(false);
      setErr(`${alreadyDone ? "" : "أُنجز الطلب، لكن "}تعذّر ${saved ? "ربط المصروف بالطلب (المصروف حُفظ — أعد المحاولة)" : "تسجيل التكلفة"}: ${friendly(e)}`);
    }
  }

  return (
    <Overlay onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-display font-bold text-deep text-lg inline-flex items-center gap-2"><Icon name="check" size={20} /> {alreadyDone ? "تكلفة الصيانة" : "إنجاز الطلب"}</h3>
          <p className="text-xs text-muted mt-0.5">{requestCatAr(r.category)}{r.unit ? ` · ${unitTitle("وحدة", r.unit, "plain")}` : ""}{r.tenant_name ? ` · ${r.tenant_name}` : ""}</p>
        </div>
        <button className="btn btn-ghost text-sm" onClick={onClose}>إغلاق</button>
      </div>
      <div className="space-y-3">
        {!alreadyDone && (
          <label className="block"><span className="block text-sm font-semibold mb-1">ردّك للمستأجر <span className="text-muted font-normal text-xs">— اختياري</span></span>
            <input className="fld text-sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: تم تغيير الخلاط وتنظيف التصريف" /></label>
        )}
        {hasCost ? (
          <p className="text-xs text-muted">تكلفة هذا الطلب مسجّلة من قبل ({sar(Number(r.cost || 0))} ريال) — لتغييرها عدّل المصروف من «المصروفات».</p>
        ) : canExpense ? (
          <div className="rounded-xl border border-line bg-paper p-3 space-y-2.5">
            <label className="block"><span className="block text-sm font-semibold mb-1">التكلفة <span className="text-muted font-normal text-xs">— تُسجَّل مصروف صيانة على العقار</span></span>
              <div className="relative">
                <input className="fld text-sm pe-14 tabular-nums" inputMode="decimal" dir="ltr" value={cost} readOnly={!!saved} onChange={(e) => setCost(e.target.value)} placeholder="0" />
                <span className="absolute inset-y-0 end-3 grid place-items-center text-xs text-muted">ريال</span>
              </div></label>
            {amount > 0 && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  {([["collections", "من التحصيل"], ["office", "دفعها المكتب"], ["owner", "دفعها المالك"]] as const).map(([v, l]) => (
                    <button key={v} type="button" onClick={() => setPaidBy(v)} aria-pressed={paidBy === v}
                      className={`rounded-lg border-2 min-h-[36px] text-xs font-semibold ${paidBy === v ? "border-deep bg-white text-deep" : "border-line text-muted"}`}>{l}</button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} />
                  تُخصم من صافي المالك <span className="text-muted text-xs">(ألغِها إن كانت على المكتب)</span>
                </label>
                {r.tech_name && <p className="text-[11.5px] text-muted">المورّد في السند: {r.tech_name}</p>}
              </>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted">تسجيل التكلفة يحتاج صلاحية «المصروفات» — اطلبها من صاحب المكتب.</p>
        )}
        {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2">{err}</div>}
        <button className="btn w-full bg-paid text-white hover:opacity-90" disabled={busy || (alreadyDone && !(amount > 0 && allowCost))} onClick={() => void go()}>
          {busy ? "…" : alreadyDone ? "سجّل التكلفة" : amount > 0 && allowCost ? "أنجز وسجّل التكلفة" : "تم الإنجاز"}
        </button>
      </div>
    </Overlay>
  );
}

/* ============================================================
 * (22 نوفمبر 2026) دليل الفنيين — إضافة وتعديل وإيقاف (schema-v94)
 * الإيقاف بدل الحذف: فني أُسند لطلبات سابقة يبقى اسمه فيها كما هو.
 * ============================================================ */
function VendorsModal({ db, office, vendors, canEdit, notify, onChange, onClose }: {
  db: any; office: string; vendors: Vendor[]; canEdit: boolean;
  notify: Notify; onChange: () => void; onClose: () => void;
}) {
  const empty = { id: "", name: "", phone: "", specialty: "general", notes: "" };
  const [d, setD] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const denied = "هذا الإجراء يحتاج صلاحية أعلى — اطلبه من صاحب المكتب.";
  async function save() {
    const c = cleanVendor(d);
    if (!c.ok) { setErr(c.error); return; }
    setBusy(true); setErr(null);
    const q = d.id
      ? db.from("maintenance_vendors").update(c.row).eq("id", d.id).eq("user_id", office).select("id")
      : db.from("maintenance_vendors").insert({ ...c.row, user_id: office }).select("id");
    const { data, error } = await q;
    setBusy(false);
    if (error || !data?.length) { setErr(error ? friendly(error) : denied); return; }
    notify("ok", d.id ? "حُفظ الفني." : "أُضيف الفني — يظهر الآن في كل طلب.");
    setD(empty); onChange();
  }
  async function toggle(v: Vendor) {
    const { data, error } = await db.from("maintenance_vendors").update({ active: !v.active }).eq("id", v.id).eq("user_id", office).select("id");
    if (error || !data?.length) return notify("err", error ? friendly(error) : denied);
    notify("ok", v.active ? `أُوقف ${v.name} — لا يظهر في الطلبات الجديدة.` : `أُعيد ${v.name}.`);
    onChange();
  }
  const list = vendors.slice().sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "ar"));
  return (
    <Overlay onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="font-display font-bold text-deep text-lg">👷 فنيو المكتب</h2>
          <p className="text-xs text-muted mt-0.5">احفظهم مرة واحدة، واخترهم في أي طلب بضغطة — صاحب التخصص يظهر أولًا.</p>
        </div>
        <button className="text-muted text-xl leading-none" onClick={onClose} aria-label="إغلاق">×</button>
      </div>
      {canEdit && (
        <div className="border border-line rounded-xl p-3 bg-paper mb-3">
          <div className="text-sm font-semibold text-deep mb-2">{d.id ? "تعديل فني" : "إضافة فني"}</div>
          <div className="grid grid-cols-2 gap-2">
            <input className="fld text-sm col-span-2" value={d.name} maxLength={80} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="اسم الفني أو الشركة" />
            <input className="fld text-sm" type="tel" dir="ltr" value={d.phone} maxLength={20} onChange={(e) => setD({ ...d, phone: e.target.value })} placeholder="05xxxxxxxx" />
            <select className="fld text-sm" value={d.specialty} onChange={(e) => setD({ ...d, specialty: e.target.value })} aria-label="التخصص">
              {Object.entries(VENDOR_SPECIALTY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input className="fld text-sm col-span-2" value={d.notes} maxLength={300} onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="ملاحظة (اختياري): الأسعار، أوقات العمل…" />
          </div>
          {err && <p className="text-sm text-late mt-2">{err}</p>}
          <div className="flex gap-2 mt-2">
            <button className="btn btn-gold text-sm" disabled={busy} onClick={() => void save()}>{busy ? "…" : d.id ? "حفظ التعديل" : "+ إضافة"}</button>
            {d.id && <button className="btn btn-ghost text-sm" onClick={() => { setD(empty); setErr(null); }}>إلغاء التعديل</button>}
          </div>
        </div>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-muted text-center py-6">لا فنيين بعد.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((v) => (
            <li key={v.id} className={`flex flex-wrap items-center gap-2 border border-line rounded-xl px-3 py-2 ${v.active ? "bg-white" : "bg-paper opacity-60"}`}>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm text-ink truncate">{v.name} <span className="text-xs font-normal text-muted">— {VENDOR_SPECIALTY[v.specialty] || "أخرى"}{v.active ? "" : " · موقوف"}</span></div>
                <div className="text-xs text-muted truncate"><span dir="ltr">{v.phone || "بلا جوال"}</span>{v.notes ? ` · ${v.notes}` : ""}</div>
              </div>
              {v.phone && <button className="btn btn-ghost text-xs" onClick={() => openExternal(waLink(v.phone!, ""))} title="واتساب"><Icon name="whatsapp" size={14} /></button>}
              {canEdit && <button className="btn btn-ghost text-xs" onClick={() => { setD({ id: v.id, name: v.name, phone: v.phone || "", specialty: v.specialty, notes: v.notes || "" }); setErr(null); }}>تعديل</button>}
              {canEdit && <button className="btn btn-ghost text-xs" onClick={() => void toggle(v)}>{v.active ? "إيقاف" : "إعادة"}</button>}
            </li>
          ))}
        </ul>
      )}
    </Overlay>
  );
}
