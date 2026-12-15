"use client";
import { wqConfirm, wqAlert } from "@/lib/confirm";
// ============================================================
// وثيق — قسم «الموظفون» في الإعدادات (المالك فقط)
//
// الانضمام برمز لا ببريد: المالك يولّد رمزًا بدور محدد ويرسله
// بنفسه على واتساب، والموظف يُدخله في شاشة الترحيب. لا خدمات بريد،
// ولا انتظار، والرمز يُحرق بعد أول استخدام وينتهي بعد أسبوع.
//
// الأمان ليس هنا: هذه الواجهة عرضٌ وأزرار فقط — سياسات v9 في القاعدة
// هي التي تمنع الموظف مما لا يحق له، حتى لو عُدّلت هذه الشاشة كلها.
// ============================================================

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { getOffice, makeInviteCode, ROLE_LABEL } from "@/lib/office";
import { friendlyError, systemGap } from "@/lib/friendlyError";

type Member = { owner_id: string; member_id: string; role: string; member_name: string | null; created_at: string; perms?: Record<string, boolean> | null;
  /** (v89) null = كل العقارات · مصفوفة = هذه فقط */
  property_ids?: string[] | null };
type Prop = { id: string; name: string | null };

/**
 * الصلاحيات الدقيقة: الدور يحدد الافتراضي، وهذه استثناءات صريحة لكل موظف.
 * محصّل يسجّل الدفعات ولا يُصدر الفواتير؟ أطفئ «إصدار الفواتير» له وحده.
 */
const PERMS: { k: string; label: string; hint: string; def: Record<string, boolean>; group: string; locked?: boolean }[] = [
  { group: "التحصيل اليومي", k: "record_payments", label: "تسجيل الدفعات", hint: "زر «💰 تسجيل دفعة» في اللوحة", def: { manager: true, collector: true, viewer: false } },
  { group: "التحصيل اليومي", k: "issue_invoices",  label: "إصدار الفواتير والمطالبات", hint: "الفاتورة أو المطالبة المرقّمة", def: { manager: true, collector: true, viewer: false } },
  { group: "التحصيل اليومي", k: "send_reminders",  label: "التذكيرات والخطابات", hint: "تذكير واتساب ونموذج الإشعار", def: { manager: true, collector: true, viewer: false } },
  { group: "التحصيل اليومي", k: "add_notes",       label: "إضافة ملاحظات", hint: "سجل العقار", def: { manager: true, collector: true, viewer: false } },
  { group: "التحصيل اليومي", k: "view_activity",   label: "سجل العمليات", hint: "من سجّل ماذا ومتى", def: { manager: true, collector: true, viewer: true } },

  /* (v135) كانت إضافة العقار للمدير وحده — طلب مكتب التميز: لمحاسب بلا صلاحيات المدير */
  { group: "العقود والوحدات", k: "add_properties",  label: "إضافة العقارات وتعديل بياناتها", hint: "عقار جديد واسمه ومالكه وأتعابه — لمن عقاراته «كل العقارات»", def: { manager: true, collector: false, viewer: false } },
  { group: "العقود والوحدات", k: "edit_tenants",    label: "إضافة وتعديل الوحدات", hint: "العقود والرفع من Excel ومستندات العقار والمستأجر", def: { manager: true, collector: false, viewer: false } },
  { group: "العقود والوحدات", k: "renew_contracts", label: "تجديد العقود", hint: "تمديد المدة وتعديل الإيجار", def: { manager: true, collector: false, viewer: false } },
  { group: "العقود والوحدات", k: "move_out",        label: "الإخلاء والمخالصة", hint: "إنهاء العقد وتسوية مبلغ الضمان", def: { manager: true, collector: false, viewer: false } },

  { group: "أرقام المكتب والمالك", k: "manage_expenses",   label: "تسجيل المصروفات", hint: "ما يُدفع نيابة عن المالك", def: { manager: true, collector: false, viewer: false } },
  { group: "أرقام المكتب والمالك", k: "view_financials",   label: "أرقام المالك", hint: "تقرير المالك وكشفه وأتعاب الإدارة", def: { manager: true, collector: false, viewer: false } },
  { group: "أرقام المكتب والمالك", k: "owner_links",       label: "روابط الملّاك", hint: "إنشاؤها وإبطالها", def: { manager: true, collector: false, viewer: false } },
  { group: "أرقام المكتب والمالك", k: "export_data",       label: "تصدير بيانات المكتب", hint: "ملف Excel بكل شيء", def: { manager: true, collector: false, viewer: false } },

  { group: "المكتب", k: "manage_listings",   label: "المعروضات والطلبات", hint: "سجل المعروضات ومطابقة الباحثين", def: { manager: true, collector: false, viewer: false } },
  { group: "المكتب", k: "manage_compliance", label: "التزامات المكتب", hint: "رخصة فال وعقود الوساطة والتراخيص", def: { manager: true, collector: false, viewer: false } },

  { group: "إدارية — للمدير فقط", k: "undo_actions", label: "التراجع والحذف", hint: "إلغاء دفعة، حذف وحدة أو مصروف أو ملاحظة", def: { manager: true, collector: false, viewer: false }, locked: true },
];
const GROUPS = ["التحصيل اليومي", "العقود والوحدات", "أرقام المكتب والمالك", "المكتب", "إدارية — للمدير فقط"];
const permOn = (m: Member, k: string) => {
  const ex = (m.perms || {})[k];
  if (typeof ex === "boolean") return ex;
  return PERMS.find((p) => p.k === k)?.def[m.role] ?? false;
};
type Invite = { id: string; code: string; role: string; expires_at: string; used_at: string | null;
  /** (v90) إعداد مسبق ينتقل للموظف لحظة إدخال الرمز */
  member_name?: string | null; perms?: Record<string, boolean> | null; property_ids?: string[] | null };

const ROLE_HELP: Record<string, string> = {
  manager: "كل شيء عدا الاشتراك والفوترة وإدارة الموظفين",
  collector: "يسجّل الدفعات والملاحظات ويقرأ — لا يحذف ولا يعدّل العقود",
  viewer: "قراءة فقط",
};

export default function TeamSection() {
  const supabase = createClient();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [role, setRole] = useState("collector");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(true);
  const [props, setProps] = useState<Prop[]>([]);
  /* (v90) تجهيز الموظف قبل الإضافة: الاسم والصلاحيات والعقارات تُحفظ في الدعوة */
  const [invName, setInvName] = useState("");
  const [invPerms, setInvPerms] = useState<Record<string, boolean>>({});
  const [invScope, setInvScope] = useState<string[] | null>(null);
  const invPermOn = (k: string) => (typeof invPerms[k] === "boolean" ? invPerms[k] : PERMS.find((p) => p.k === k)?.def[role] ?? false);
  function toggleInvPerm(k: string) {
    const meta = PERMS.find((p) => p.k === k);
    if (meta?.locked) return;
    const next = { ...invPerms, [k]: !invPermOn(k) };
    if (next[k] === meta?.def[role]) delete next[k];
    setInvPerms(next);
  }

  async function load() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const office = await getOffice(supabase);
    if (office && !office.isOwner) { setIsOwner(false); return; }
    const [m, i, p] = await Promise.all([
      supabase.from("team_members").select("*").eq("owner_id", user.id).order("created_at"),
      supabase.from("team_invites").select("*")
        .eq("owner_id", user.id).is("used_at", null).gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }),
      supabase.from("properties").select("id, name").eq("user_id", user.id).is("archived_at", null).order("name").limit(2000),
    ]);
    setProps((p.data as Prop[]) || []);
    setMembers((m.data as Member[]) || []);
    setInvites((i.data as Invite[]) || []);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  async function createInvite() {
    setBusy(true); setMsg(null);
    const { data: { user } } = await supabase.auth.getUser();
    const code = makeInviteCode();
    const preset = invName.trim() || Object.keys(invPerms).length || invScope !== null;
    const row: Record<string, unknown> = { owner_id: user!.id, code, role };
    if (preset) Object.assign(row, { member_name: invName.trim() || null, perms: invPerms, property_ids: invScope });
    const { error } = await supabase.from("team_invites").insert(row);
    setBusy(false);
    if (error) {
      setMsg(preset && /member_name|perms|property_ids/.test(error.message)
        ? systemGap("TeamSection:115")
        : systemGap("TeamSection:116"));
      return;
    }
    setInvName(""); setInvPerms({}); setInvScope(null);
    await load();
  }

  async function copyInvite(code: string) {
    // رابط التطبيق من العنوان الحالي لا من نص ثابت — الموقع التسويقي
    // (watheqapp.com) لا يحوي صفحة دخول، وكان الموظف يصل إلى 404
    const appOrigin = typeof window !== "undefined" ? window.location.origin : "https://app.watheqapp.com";
    const text = `تمت دعوتك للانضمام لحسابنا على وثيق.\n\n1. سجّل حسابًا جديدًا من هنا: ${appOrigin}/login\n2. بعد التسجيل ستظهر شاشة الترحيب — اضغط «مدعو من حساب آخر؟ عندي رمز دعوة» وأدخل الرمز: ${code}\n\nالرمز يعمل مرة واحدة وينتهي خلال 7 أيام.`;
    try { await navigator.clipboard.writeText(text); setCopied(code); setTimeout(() => setCopied(null), 1800); } catch {}
  }

  async function revokeInvite(id: string) {
    const { data: d1 } = await supabase.from("team_invites").delete().eq("id", id).select("id");
    if (!d1?.length) { (await wqAlert("هذا الإجراء يحتاج صلاحية صاحب المكتب.")); return; }
    await load();
  }

  async function changeRole(m: Member, newRole: string) {
    const { error } = await supabase.from("team_members")
      .update({ role: newRole }).eq("owner_id", m.owner_id).eq("member_id", m.member_id);
    if (!error) await load();
  }

  async function togglePerm(m: Member, k: string) {
    const meta = PERMS.find((p) => p.k === k);
    if (meta?.locked) { (await wqAlert("التراجع والحذف صلاحية إدارية — تُمنح بترقية الموظف إلى «مدير» لا باستثناء.")); return; }
    const next = { ...(m.perms || {}), [k]: !permOn(m, k) };
    // إن عاد الاستثناء لمطابقة افتراضي الدور نحذفه — نُبقي الاستثناءات الصريحة فقط
    const def = PERMS.find((p) => p.k === k)?.def[m.role];
    if (next[k] === def) delete next[k];
    const { data, error } = await supabase.from("team_members").update({ perms: next })
      .eq("owner_id", m.owner_id).eq("member_id", m.member_id).select("member_id");
    if (error) return (await wqAlert(friendlyError(error.message)));
    if (!data?.length) return (await wqAlert("هذا الإجراء يحتاج صلاحية صاحب المكتب."));
    setMembers((cur) => cur.map((x) => x.member_id === m.member_id ? { ...x, perms: next } : x));
  }

  /** (v89) نطاق العقارات: null = كل العقارات. يسري فورًا وتحرسه القاعدة (سياسات zz_scope) */
  async function saveScope(m: Member, ids: string[] | null) {
    const { data, error } = await supabase.from("team_members").update({ property_ids: ids })
      .eq("owner_id", m.owner_id).eq("member_id", m.member_id).select("member_id, property_ids");
    if (error) {
      return (await wqAlert(/property_ids/.test(error.message) ? systemGap("TeamSection:162") : friendlyError(error.message)));
    }
    if (!data?.length) return (await wqAlert("هذا الإجراء يحتاج صلاحية صاحب المكتب."));
    const saved = ((data[0] as any).property_ids ?? null) as string[] | null;
    setMembers((cur) => cur.map((x) => x.member_id === m.member_id ? { ...x, property_ids: saved } : x));
  }
  function setScopeMode(m: Member, all: boolean) {
    if (all) return saveScope(m, null);
    // التحويل إلى «محددة» يبدأ بكل العقارات الحالية — فلا يفقد الموظف شيئًا قبل أن تختار
    return saveScope(m, props.map((p) => p.id));
  }
  function toggleProp(m: Member, id: string) {
    const cur = m.property_ids || [];
    return saveScope(m, cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }

  /** (v90) اسم الموظف كما يظهر هنا وفي «سجل العمليات» — يُملأ تلقائيًّا من اسم تسجيله */
  async function renameMember(m: Member) {
    const v = prompt("اسم الموظف كما يظهر في القائمة وسجل العمليات:", m.member_name || "");
    if (v == null) return;
    const name = v.trim().slice(0, 60) || null;
    const { data, error } = await supabase.from("team_members").update({ member_name: name })
      .eq("owner_id", m.owner_id).eq("member_id", m.member_id).select("member_id");
    if (error) return (await wqAlert(/member_name|permission/.test(error.message) ? systemGap("TeamSection:185") : friendlyError(error.message)));
    if (!data?.length) return (await wqAlert("هذا الإجراء يحتاج صلاحية صاحب المكتب."));
    setMembers((cur) => cur.map((x) => x.member_id === m.member_id ? { ...x, member_name: name } : x));
  }

  async function removeMember(m: Member) {
    if (!(await wqConfirm(`إزالة «${m.member_name || "الموظف"}» من المكتب؟ يفقد الوصول فورًا، وكل ما سجّله يبقى محفوظًا باسمه.`))) return;
    // حذف رفضته السياسات يرجع بلا خطأ وبصفر صفوف — لا نوهم صاحب المكتب بالنجاح
    const { data, error } = await supabase.from("team_members").delete()
      .eq("owner_id", m.owner_id).eq("member_id", m.member_id).select("member_id");
    if (error) return (await wqAlert(friendlyError(error.message)));
    if (!data?.length) return (await wqAlert("هذا الإجراء يحتاج صلاحية صاحب المكتب."));
    await load();
  }

  if (!isOwner) return (
    <div className="bg-white border border-line rounded-2xl p-5 text-sm text-muted">
      👥 إدارة الموظفين والدعوات لصاحب المكتب.
    </div>
  );

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <h3 className="font-display font-bold text-deep text-lg mb-1">👥 الموظفون</h3>
      <p className="text-xs text-muted mb-4 leading-relaxed">
        كل موظف بحسابه وكلمة مروره ودوره — وتعرف من سجّل كل دفعة.
        الاشتراك والفوترة تبقى لك وحدك مهما كان الدور.
      </p>

      {/* إنشاء دعوة */}
      <div className="flex flex-wrap items-end gap-2 mb-1">
        <div>
          <label className="block text-xs font-semibold mb-1">دور الموظف الجديد</label>
          <select className="fld" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="collector">محصّل</option>
            <option value="manager">مدير</option>
            <option value="viewer">مشاهد</option>
          </select>
        </div>
        <button className="btn btn-gold" onClick={createInvite} disabled={busy}>
          {busy ? "..." : "+ رمز دعوة"}
        </button>
      </div>
      <p className="text-[11px] text-muted mb-2">{ROLE_HELP[role]}</p>
      {/* (v90) جهّز الموظف قبل إرسال الرمز — ينضم بهذه الصلاحيات والعقارات مباشرة */}
      <details className="mb-4 bg-paper border border-line rounded-xl p-3">
        <summary className="cursor-pointer text-sm font-semibold text-deep">
          ⚙️ الاسم والصلاحيات والعقارات قبل الإرسال <span className="text-[11px] text-muted font-normal">(اختياري)</span>
          {(invName.trim() || Object.keys(invPerms).length > 0 || invScope !== null) && <span className="text-gold text-xs ms-2">● مخصّص</span>}
        </summary>
        <div className="mt-3 space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">اسم الموظف</label>
            <input className="fld" maxLength={60} value={invName} onChange={(e) => setInvName(e.target.value)} placeholder="مثلًا: فهد — محصّل عمائر الشمال" />
          </div>
          <div>
            <div className="text-xs font-semibold mb-1">الصلاحيات <span className="font-normal text-muted">(تبدأ من افتراضي الدور)</span></div>
            {GROUPS.map((g) => (
              <div key={g} className="mb-1.5">
                <div className="text-[11px] font-bold text-muted mb-1">{g}</div>
                <div className="grid sm:grid-cols-2 gap-1">
                  {PERMS.filter((x) => x.group === g).map((perm) => (
                    <label key={perm.k} className={`flex items-center gap-2 text-sm ${perm.locked ? "opacity-60" : "cursor-pointer"}`}>
                      <input type="checkbox" className="w-4 h-4" disabled={perm.locked}
                        checked={perm.locked ? role === "manager" : invPermOn(perm.k)} onChange={() => toggleInvPerm(perm.k)} />
                      {perm.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div>
            <div className="text-xs font-semibold mb-1">العقارات المسموحة</div>
            <div className="flex flex-wrap gap-4 text-sm mb-1.5">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="inv-scope" checked={invScope === null} onChange={() => setInvScope(null)} /> كل العقارات
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="inv-scope" checked={invScope !== null} onChange={() => setInvScope([])} /> عقارات محددة
              </label>
            </div>
            {invScope !== null && (
              props.length === 0 ? <p className="text-xs text-muted">لا عقارات بعد.</p> : (
                <div className="grid sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
                  {props.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input type="checkbox" className="w-4 h-4" checked={invScope.includes(p.id)}
                        onChange={() => setInvScope(invScope.includes(p.id) ? invScope.filter((x) => x !== p.id) : [...invScope, p.id])} />
                      {p.name || "عقار بلا اسم"}
                    </label>
                  ))}
                </div>
              )
            )}
            {invScope !== null && invScope.length === 0 && <p className="text-xs text-late mt-1">لم تختر أي عقار — الموظف لن يرى شيئًا.</p>}
          </div>
          <p className="text-[11px] text-muted leading-relaxed">تُحفظ مع رمز الدعوة، وتنطبق على الموظف لحظة إدخاله الرمز. وتقدر تعدّلها بعد انضمامه من تحت اسمه.</p>
        </div>
      </details>
      {msg && <p className="text-sm text-late mb-3">{msg}</p>}

      {/* دعوات سارية */}
      {invites.length > 0 && (
        <div className="mb-5">
          <div className="text-xs font-bold text-muted mb-2">دعوات بانتظار الاستخدام</div>
          <div className="flex flex-col gap-2">
            {invites.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-2 bg-paper2 border border-line rounded-xl px-3 py-2">
                <code className="font-mono font-bold tracking-widest text-deep" dir="ltr">{i.code}</code>
                {i.member_name && <span className="text-sm text-deep">{i.member_name}</span>}
                {(Object.keys(i.perms || {}).length > 0 || i.property_ids != null) && (
                  <span className="text-[11px] text-gold">
                    {Object.keys(i.perms || {}).length > 0 ? `${Object.keys(i.perms || {}).length} صلاحية مخصّصة` : ""}
                    {Object.keys(i.perms || {}).length > 0 && i.property_ids != null ? " · " : ""}
                    {i.property_ids != null ? `${i.property_ids.length} عقار` : ""}
                  </span>
                )}
                <span className="text-xs text-muted">{ROLE_LABEL[i.role]}</span>
                <span className="text-[11px] text-muted">تنتهي {new Date(i.expires_at).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh" })}</span>
                <span className="ms-auto flex gap-1.5">
                  <button className="btn btn-ghost text-xs" onClick={() => copyInvite(i.code)}
                    title="رسالة جاهزة بالرمز والخطوات — أرسلها للموظف على واتساب">
                    {copied === i.code ? "✓ نُسخت" : "نسخ رسالة الدعوة"}
                  </button>
                  <button className="btn btn-ghost text-xs" onClick={() => revokeInvite(i.id)}>إلغاء</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* الموظفون الحاليون */}
      {members.length === 0 ? (
        <p className="text-sm text-muted">لا موظفون بعد — أنشئ رمز دعوة وأرسله لموظفك.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {members.map((m) => (
            <div key={m.member_id} className="flex flex-wrap items-center gap-2 border border-line rounded-xl px-3 py-2">
              <b className="text-deep">{m.member_name || "موظف"}</b>
              <button className="btn btn-ghost text-xs !px-2" onClick={() => renameMember(m)} title="تعديل اسم الموظف كما يظهر في القائمة وسجل العمليات">✏️ الاسم</button>
              <select className="fld !w-auto !py-1 text-sm" value={m.role}
                onChange={(e) => changeRole(m, e.target.value)}
                title={ROLE_HELP[m.role]}>
                <option value="manager">مدير</option>
                <option value="collector">محصّل</option>
                <option value="viewer">مشاهد</option>
              </select>
              <span className="ms-auto">
                <button className="btn btn-ghost text-xs text-late" onClick={() => removeMember(m)}>إزالة</button>
              </span>
              <details className="w-full mt-1">
                <summary className="cursor-pointer text-xs text-muted">صلاحيات مخصّصة {Object.keys(m.perms || {}).length > 0 && <span className="text-gold font-semibold">({Object.keys(m.perms || {}).length} استثناء)</span>}</summary>
                <div className="mt-2 bg-paper border border-line rounded-lg p-2 space-y-2">
                  {GROUPS.map((g) => (
                    <div key={g}>
                      <div className="text-[11px] font-bold text-deep mb-1">{g}</div>
                      <div className="grid sm:grid-cols-2 gap-1.5">
                        {PERMS.filter((x) => x.group === g).map((perm) => {
                          const on = permOn(m, perm.k);
                          const custom = typeof (m.perms || {})[perm.k] === "boolean";
                          return (
                            <label key={perm.k} className={`flex items-start gap-2 text-sm ${perm.locked ? "opacity-70" : "cursor-pointer"}`}
                              title={perm.locked ? "تُمنح بترقية الموظف إلى مدير" : undefined}>
                              <input type="checkbox" className="w-4 h-4 mt-0.5" checked={on} disabled={perm.locked}
                                onChange={() => togglePerm(m, perm.k)} />
                              <span>
                                {perm.label}
                                {perm.locked && <span className="text-[10px] text-muted"> 🔒</span>}
                                {custom && <span className="text-[10px] text-gold"> · مخصّص</span>}
                                <span className="block text-[11px] text-muted">{perm.hint}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-muted mt-1">بلا تخصيص تتبع صلاحياتُه دورَه. أي تغيير هنا يسري فورًا، وتحرسه قاعدة البيانات لا الواجهة.</p>
              </details>
              {/* (v89) العقارات التي يطّلع عليها — للمدير أيضًا */}
              <details className="w-full">
                <summary className="cursor-pointer text-xs text-muted">
                  العقارات المسموحة: {m.property_ids == null
                    ? <span className="text-deep font-semibold">كل العقارات</span>
                    : <span className="text-gold font-semibold">{props.filter((p) => m.property_ids!.includes(p.id)).length} من {props.length}</span>}
                </summary>
                <div className="mt-2 bg-paper border border-line rounded-lg p-2 space-y-2">
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name={`scope-${m.member_id}`} checked={m.property_ids == null} onChange={() => setScopeMode(m, true)} />
                      كل العقارات <span className="text-[11px] text-muted">(ومنها ما تضيفه لاحقًا)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name={`scope-${m.member_id}`} checked={m.property_ids != null} onChange={() => setScopeMode(m, false)} />
                      عقارات محددة
                    </label>
                  </div>
                  {m.property_ids != null && (
                    <>
                      {props.length === 0 ? <p className="text-xs text-muted">لا عقارات بعد.</p> : (
                        <div className="grid sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                          {props.map((p) => (
                            <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer">
                              <input type="checkbox" className="w-4 h-4" checked={m.property_ids!.includes(p.id)} onChange={() => toggleProp(m, p.id)} />
                              {p.name || "عقار بلا اسم"}
                            </label>
                          ))}
                        </div>
                      )}
                      {m.property_ids.length === 0 && <p className="text-xs text-late">لم تختر أي عقار — الموظف لن يرى شيئًا.</p>}
                      <p className="text-[11px] text-muted leading-relaxed">
                        يرى ويسجّل في هذه العقارات فقط: وحداتها ودفعاتها ومصروفاتها وسنداتها وتقاريرها — ولا يصل لغيرها حتى من رابط مباشر.
                        العقار الذي تضيفه لاحقًا لا يظهر له حتى تختاره هنا. ولا يرى حسابات المكتب ولا روابط الملّاك ولا جمعيات الملاك ولا يضيف عقارًا جديدًا.
                      </p>
                    </>
                  )}
                </div>
              </details>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
