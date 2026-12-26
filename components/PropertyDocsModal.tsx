"use client";
/**
 * 📁 مستندات العقار (v134 — 14 ديسمبر 2026).
 *
 * لكل عقار (لا لكل مستأجر): صك الملكية، عقد الإدارة مع المالك، المخططات، رخصة البناء،
 * شهادة الدفاع المدني، وثيقة التأمين، أخرى. على نمط ملفات المستأجر (TenantFilesModal):
 *  • PDF يُرفع كما هو، والصور تُضغط في المتصفح — حتى 10MB للملف.
 *  • العنوان العربي في property_docs، والمسار في التخزين ASCII فقط:
 *    {office}/{property_id}/{وقت}-{عشوائي}.{امتداد}
 *  • الفتح والتنزيل بروابط موقّتة — الدلو خاص.
 *  • تاريخ الانتهاء معلومة فقط — لا تنبيهات (مسؤولية صاحب العقار).
 *  • «حذف» = أرشفة: الملف يبقى، وإشعار «تراجع»، والمؤرشفة تُستعاد في أي وقت.
 *  • من صلاحيته اطلاع فقط (بلا edit_tenants) يرى القائمة ويفتح الملفات.
 */
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { officeId } from "@/lib/office";
import { wqConfirm } from "@/lib/confirm";
import { systemGap } from "@/lib/friendlyError";
import { arDate } from "@/lib/documents";
import { today, countAr } from "@/lib/utils";
import { compressImage } from "@/components/ListingPhotos";
import DateField from "@/components/DateField";
import {
  PROPERTY_DOCS_BUCKET as BUCKET, MAX_DOCS, MAX_TITLE, ACCEPT_DOCS, docTypeLabel, docTypeIcon, docTypeOptions,
  checkDocFile, checkSize, buildDocPath, cleanTitle, titleFromFile, cleanDate, expiryText, fmtDocSize, splitDocs,
  type PropertyDoc, type PropertyDocType,
} from "@/lib/property-docs";

const COLS = "id,user_id,property_id,doc_type,title,path,mime,size,expires_on,uploaded_by,created_at,archived_at";

export default function PropertyDocsModal({ property, canEdit, demo = false, selfManaged = false, db, onClose, onCount }: {
  property: { id: string; name?: string | null };
  /** صلاحية edit_tenants — بدونها عرض وفتح فقط */
  canEdit: boolean;
  demo?: boolean;
  /** (v128) «أدير أملاكي بنفسي» — لا «عقد إدارة مع المالك» في الاختيار */
  selfManaged?: boolean;
  /** عميل القاعدة (قاعدة التجربة في المكتب التجريبي) — وإلا عميل المتصفح */
  db?: any;
  onClose: () => void;
  /** عدد المستندات الظاهرة — لشارة العدد في رأس العقار */
  onCount?: (n: number) => void;
}) {
  const supabase: any = useMemo(() => db || createClient(), [db]);
  const [rows, setRows] = useState<PropertyDoc[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [me, setMe] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<null | { m: string; undo?: () => void }>(null);
  // نموذج الرفع
  const [upType, setUpType] = useState<PropertyDocType>("deed");
  const [upTitle, setUpTitle] = useState("");
  const [upExp, setUpExp] = useState("");
  /* نموذج الرفع مطويّ خلف زرّ — على الجوال كان يدفع القائمة تحت الشاشة. مفتوح حين لا مستندات */
  const [upOpen, setUpOpen] = useState(false);
  // التعديل في مكانه
  const [editId, setEditId] = useState<string | null>(null);
  const [eTitle, setETitle] = useState("");
  const [eType, setEType] = useState<string>("other");
  const [eExp, setEExp] = useState("");

  const storage = supabase?.storage?.from ? supabase.storage.from(BUCKET) : null;

  function friendly(e: any) {
    const t = String(e?.message || e);
    if (/bucket.*not.*found|property_docs.*(does not exist|not find)|relation .*property_docs|Could not find the table/i.test(t)) return systemGap("PropertyDocs:58", e);
    if (/row-level security|violates|permission denied|42501/i.test(t)) return "لا تملك صلاحية على مستندات هذا العقار";
    if (/exceeded|too large|payload/i.test(t)) return "الملف أكبر من 10 ميجابايت";
    if (/mime|not supported|invalid.*type/i.test(t)) return "نوع الملف غير مدعوم — PDF أو صورة فقط";
    return t;
  }
  function say(m: string, undo?: () => void) {
    setToast({ m, undo });
    window.setTimeout(() => setToast((cur) => (cur && cur.m === m ? null : cur)), undo ? 9000 : 3600);
  }

  async function load() {
    setErr(null);
    try {
      const { data, error } = await supabase.from("property_docs").select(COLS)
        .eq("property_id", property.id).order("created_at", { ascending: false }).limit(MAX_DOCS * 3);
      if (error) throw error;
      const list = (data || []) as PropertyDoc[];
      setRows(list);
      onCount?.(list.filter((r) => !r.archived_at).length);
      if (list.length && storage && !demo) {
        const { data: signed } = await storage.createSignedUrls(list.map((r) => r.path), 3600);
        const m: Record<string, string> = {};
        (signed || []).forEach((s: any, i: number) => { if (s?.signedUrl) m[list[i].path] = s.signedUrl; });
        setUrls(m);
      } else setUrls({});
    } catch (e) { setErr(friendly(e)); setRows([]); }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [property.id]);
  /* أسماء من رفع: صاحب الحساب وفريقه (watheq_actor_names) — معرّف بلا اسم = موظف سابق */
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const { data: u } = await supabase.auth.getUser();
        if (!off) setMe(u?.user?.id || null);
        if (demo) return;
        const oid = await officeId(supabase);
        if (!oid) return;
        const { data } = await supabase.rpc("watheq_actor_names", { office: oid });
        const m: Record<string, string> = {};
        (data || []).forEach((a: any) => { if (a?.actor_id) m[a.actor_id] = a.actor_name; });
        if (!off) setNames(m);
      } catch { /* الاسم ثانوي */ }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, demo]);
  const who = (id?: string | null) => (!id ? "" : id === me ? "أنت" : names[id] || (demo ? "" : "موظف سابق"));

  async function upload(files: FileList | null) {
    if (!files || !files.length) return;
    setErr(null);
    const room = MAX_DOCS - (rows || []).filter((r) => !r.archived_at).length;
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (!list.length) return setErr(`الحد ${MAX_DOCS} مستندًا للعقار — أرشف قديمًا لترفع جديدًا`);
    if (!storage) return setErr("الرفع غير متاح هنا");
    const skipped: string[] = [];
    let added = 0;
    setBusy("رفع");
    try {
      const uid = await officeId(supabase);
      if (!uid) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      const exp = cleanDate(upExp);
      for (const f of list) {
        const chk = checkDocFile(f);
        if (!chk.ok) { skipped.push(`${f.name} (${chk.reason})`); continue; }
        let body: Blob = f;
        if (chk.kind === "image") {
          try { body = await compressImage(f); }
          catch { skipped.push(`${f.name} (صيغة صورة لا يقرؤها المتصفح)`); continue; }
          const s = checkSize(body.size);
          if (s) { skipped.push(`${f.name} (${s})`); continue; }
        }
        const path = buildDocPath(uid, property.id, chk.ext);
        const { error } = await storage.upload(path, body, { contentType: chk.mime, upsert: false });
        if (error) throw error;
        const title = (list.length === 1 && cleanTitle(upTitle)) || titleFromFile(f.name, upType);
        const { error: e2 } = await supabase.from("property_docs").insert({
          user_id: uid, property_id: property.id, doc_type: upType, title, path, mime: chk.mime, size: body.size,
          expires_on: exp,
        });
        if (e2) { await storage.remove([path]); throw e2; }
        added++;
      }
      setUpTitle(""); setUpExp(""); if (added) setUpOpen(false);
      await load();
      if (skipped.length) setErr(`لم يُرفع: ${skipped.join("، ")}`);
      if (added) say(added === 1 ? "✓ رُفع المستند" : `✓ رُفع ${added} مستندات`);
    } catch (e) { setErr(friendly(e)); await load(); }
    setBusy(null);
  }

  async function setArchived(r: PropertyDoc, archived: boolean) {
    setBusy(r.id); setErr(null);
    const { error } = await supabase.from("property_docs")
      .update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", r.id);
    setBusy(null);
    if (error) { setErr(friendly(error)); return false; }
    await load();
    return true;
  }
  async function archive(r: PropertyDoc) {
    if (!(await wqConfirm(`حذف «${r.title}» من مستندات العقار؟\nيُنقل إلى «المؤرشفة» والملف محفوظ — تستعيده متى شئت.`, { ok: "حذف", danger: true }))) return;
    if (await setArchived(r, true)) say(`نُقل «${r.title}» إلى المؤرشفة`, () => { void restore(r); });
  }
  async function restore(r: PropertyDoc) {
    if (await setArchived(r, false)) say(`✓ استُعيد «${r.title}»`);
  }

  function startEdit(r: PropertyDoc) {
    setEditId(r.id); setETitle(r.title); setEType(r.doc_type); setEExp(r.expires_on || ""); setErr(null);
  }
  async function saveEdit(r: PropertyDoc) {
    const title = cleanTitle(eTitle);
    if (!title) return setErr("اكتب اسم المستند");
    const before = { title: r.title, doc_type: r.doc_type, expires_on: r.expires_on };
    const after = { title, doc_type: eType, expires_on: cleanDate(eExp) };
    if (JSON.stringify(before) === JSON.stringify(after)) { setEditId(null); return; }
    setBusy(r.id); setErr(null);
    const { error } = await supabase.from("property_docs").update(after).eq("id", r.id);
    setBusy(null);
    if (error) return setErr(friendly(error));
    setEditId(null);
    await load();
    say("✓ حُفظ التعديل", async () => {
      const { error: e2 } = await supabase.from("property_docs").update(before).eq("id", r.id);
      if (e2) setErr(friendly(e2)); else { await load(); say("↩︎ أُعيد كما كان"); }
    });
  }

  async function download(r: PropertyDoc) {
    if (!storage || demo) return;
    const ext = r.mime === "application/pdf" ? "pdf" : (r.path.split(".").pop() || "jpg");
    const { data, error } = await storage.createSignedUrl(r.path, 300, { download: `${r.title}.${ext}` });
    if (error || !data?.signedUrl) return setErr(friendly(error || "تعذّر تجهيز رابط التنزيل — حاول مرة أخرى"));
    window.location.href = data.signedUrl;
  }

  const t0 = today();
  const { active, archived } = splitDocs(rows || []);
  const opts = docTypeOptions(selfManaged, upType);
  const iconBtn = "inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 rounded-lg text-sm";

  /* دالة عرض لا مكوّن: مكوّن معرَّف داخل المكوّن يُعاد تركيبه كل حرف فيفقد حقل التعديل تركيزه */
  const item = (r: PropertyDoc, isArchived = false) => {
    const exp = expiryText(r.expires_on, t0);
    const by = who(r.uploaded_by);
    const url = urls[r.path];
    if (editId === r.id) return (
      <li key={r.id} className="px-3 py-3 bg-paper">
        <div className="grid gap-2">
          <label className="text-xs text-muted">اسم المستند
            <input className="fld mt-1" value={eTitle} maxLength={MAX_TITLE} onChange={(e) => setETitle(e.target.value)} dir="auto" autoFocus />
          </label>
          <label className="text-xs text-muted">النوع
            <select className="fld mt-1" value={eType} onChange={(e) => setEType(e.target.value)}>
              {docTypeOptions(selfManaged, eType).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </label>
          <div className="text-xs text-muted">تاريخ الانتهاء (اختياري — للعلم فقط)
            <div className="mt-1"><DateField value={eExp} onChange={(iso) => setEExp(iso)} /></div>
            {eExp && <button type="button" className="text-xs underline mt-1 min-h-[44px]" onClick={() => setEExp("")}>بلا تاريخ انتهاء</button>}
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary text-sm min-h-[44px] flex-1 justify-center" disabled={busy === r.id} onClick={() => saveEdit(r)}>{busy === r.id ? "…" : "حفظ"}</button>
            <button type="button" className="btn btn-ghost text-sm min-h-[44px] flex-1 justify-center" onClick={() => setEditId(null)}>إلغاء</button>
          </div>
        </div>
      </li>
    );
    return (
      <li key={r.id} className="flex items-start gap-2 px-3 py-2">
        <span aria-hidden className="text-lg leading-[44px] shrink-0">{docTypeIcon(r.doc_type)}</span>
        <div className="flex-1 min-w-0 py-1.5">
          {url
            ? <a href={url} target="_blank" rel="noreferrer" className="block text-sm text-deep font-semibold truncate hover:underline" dir="auto">{r.title}</a>
            : <span className="block text-sm text-deep font-semibold truncate" dir="auto">{r.title}</span>}
          <div className="text-[.72rem] text-muted leading-relaxed">
            {docTypeLabel(r.doc_type)}{r.size ? ` · ${fmtDocSize(r.size)}` : ""}{exp ? ` · ${exp}` : ""}
          </div>
          <div className="text-[.7rem] text-muted">
            {by === "أنت" ? "رفعتَه · " : by ? `رفعه ${by} · ` : "رُفع "}{arDate(String(r.created_at || "").slice(0, 10))}
            {isArchived && r.archived_at ? ` · أُرشف ${arDate(String(r.archived_at).slice(0, 10))}` : ""}
          </div>
        </div>
        <div className="flex items-center shrink-0">
          {!demo && url && !isArchived && (
            <button type="button" className={`${iconBtn} text-muted hover:text-deep`} onClick={() => download(r)} aria-label={`تنزيل ${r.title}`} title="تنزيل">⬇</button>
          )}
          {canEdit && !isArchived && (<>
            <button type="button" className={`${iconBtn} text-muted hover:text-deep`} onClick={() => startEdit(r)} aria-label={`تعديل ${r.title}`} title="تعديل الاسم والنوع والتاريخ">✎</button>
            <button type="button" className={`${iconBtn} text-muted hover:text-[#a5322c]`} onClick={() => archive(r)} disabled={busy === r.id} aria-label={`حذف ${r.title}`} title="حذف (يُنقل إلى المؤرشفة)">
              {busy === r.id ? "…" : "✕"}
            </button>
          </>)}
          {canEdit && isArchived && (
            <button type="button" className="btn btn-ghost text-xs min-h-[44px]" onClick={() => restore(r)} disabled={busy === r.id}>{busy === r.id ? "…" : "استعادة"}</button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div data-wq-modal className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="مستندات العقار">
        <div className="sticky top-0 bg-white border-b border-line px-5 max-sm:px-4 py-3 flex items-center justify-between gap-3 z-10">
          <div className="min-w-0">
            <h3 className="font-bold text-deep">📁 مستندات العقار</h3>
            <p className="text-xs text-muted mt-0.5 truncate">{property.name || "—"}{rows ? ` · ${active.length ? countAr(active.length, "مستند واحد", "مستندان", "مستندات", "مستندًا") : "لا مستندات"}` : ""}</p>
          </div>
          <button onClick={onClose} className={`${iconBtn} text-muted hover:text-ink text-xl leading-none`} aria-label="إغلاق">×</button>
        </div>

        <div className="p-5 max-sm:p-4">
          {demo && (
            <p className="text-sm text-muted mb-3">في المكتب التجريبي لا تُرفع ملفات. في حسابك تحفظ هنا صك الملكية والمخططات ورخصة البناء وشهادة الدفاع المدني ووثيقة التأمين — كلها في مكان واحد للعقار.</p>
          )}
          {canEdit && !demo && !(upOpen || (rows !== null && !active.length)) && (
            <button type="button" className="btn btn-primary text-sm w-full justify-center min-h-[44px]" onClick={() => setUpOpen(true)}>+ رفع مستند</button>
          )}
          {canEdit && !demo && (upOpen || (rows !== null && !active.length)) && (
            <div className="border border-line rounded-xl p-3 bg-paper grid gap-2">
              <div className="grid sm:grid-cols-2 gap-2">
                <label className="text-xs text-muted">نوع المستند
                  <select className="fld mt-1" value={upType} onChange={(e) => setUpType(e.target.value as PropertyDocType)}>
                    {opts.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                </label>
                <label className="text-xs text-muted">الاسم (اختياري)
                  <input className="fld mt-1" value={upTitle} maxLength={MAX_TITLE} onChange={(e) => setUpTitle(e.target.value)} dir="auto"
                    placeholder={docTypeLabel(upType)} />
                </label>
              </div>
              <div className="text-xs text-muted">تاريخ الانتهاء (اختياري — للعلم فقط، بلا تنبيهات)
                <div className="mt-1"><DateField value={upExp} onChange={(iso) => setUpExp(iso)} /></div>
              </div>
              <label className={`btn btn-primary text-sm w-full justify-center min-h-[44px] cursor-pointer ${busy ? "opacity-50 pointer-events-none" : ""}`}>
                {busy === "رفع" ? "جارٍ الرفع…" : "+ اختر الملف وارفعه"}
                <input type="file" accept={ACCEPT_DOCS} multiple className="hidden"
                  onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
              </label>
              <p className="text-[.72rem] text-muted">PDF أو صورة — حتى 10 ميجابايت للملف. الصور تُضغط تلقائيًّا. {rows ? `(${active.length}/${MAX_DOCS})` : ""}</p>
              {active.length > 0 && (
                <button type="button" className="btn btn-ghost text-sm w-full justify-center min-h-[44px]" onClick={() => { setUpOpen(false); setUpTitle(""); setUpExp(""); }}>إلغاء</button>
              )}
            </div>
          )}
          {err && (
            <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2 mt-3 flex items-start gap-2">
              <span className="flex-1">{err}</span>
              <button type="button" className="underline shrink-0 min-h-[44px] px-1" onClick={() => setErr(null)}>إخفاء</button>
            </div>
          )}

          {rows === null ? (
            <p className="text-sm text-muted mt-4">جارٍ التحميل…</p>
          ) : !active.length ? (
            <p className="text-sm text-muted mt-4">لا مستندات بعد{canEdit && !demo ? " — ارفع صك الملكية أو المخططات أو رخصة البناء." : "."}</p>
          ) : (
            <ul className="mt-4 divide-y divide-line border border-line rounded-xl">
              {active.map((r) => item(r))}
            </ul>
          )}

          {archived.length > 0 && (
            <details className="mt-4">
              <summary className="text-sm text-muted cursor-pointer min-h-[44px] flex items-center">🗄️ المؤرشفة ({archived.length}) — محفوظة وتُستعاد</summary>
              <ul className="mt-2 divide-y divide-line border border-line rounded-xl opacity-90">
                {archived.map((r) => item(r, true))}
              </ul>
            </details>
          )}
        </div>

        {toast && (
          <div role="status" aria-live="polite" className="sticky bottom-0 mx-3 mb-3 rounded-xl px-4 py-2 text-sm font-semibold shadow-lg border flex flex-wrap items-center gap-x-3 bg-[#E6F4EC] text-[#137a50] border-[#B7DFC7]">
            <span className="flex-1 min-w-0 py-2">{toast.m}</span>
            {toast.undo && (
              <button type="button" className="underline underline-offset-4 font-bold min-h-[44px] min-w-[44px] px-1"
                onClick={() => { const u = toast.undo!; setToast(null); u(); }}>تراجع</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
