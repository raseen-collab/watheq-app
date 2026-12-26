"use client";
/**
 * 📎 مستندات وصور ملف المستأجر (v106 — 3 ديسمبر 2026، طلب مكتب الأولى).
 *
 * صورة الهوية، العقد الموقّع، صور الوحدة عند التسليم، الإيصالات…
 *  • الصور تُضغط في المتصفح (نفس ضغط صور المعروضات) قبل الرفع.
 *  • PDF وWord وExcel تُرفع كما هي — حتى 10MB للملف.
 *  • الاسم الأصلي يُحفظ في tenant_files، والمسار في التخزين ASCII فقط:
 *    {office}/{tenant_id}/{وقت}-{عشوائي}.{امتداد}
 *  • الفتح بروابط موقّتة (ساعة) — الدلو خاص.
 */
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { officeId } from "@/lib/office";
import { wqConfirm } from "@/lib/confirm";
import { systemGap } from "@/lib/friendlyError";
import { compressImage } from "@/components/ListingPhotos";

const BUCKET = "tenant-files";
const MAX_FILES = 40;
const MAX_BYTES = 10 * 1024 * 1024;
const DOC_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
const EXT_TYPES: Record<string, string> = Object.fromEntries(Object.entries(DOC_TYPES).map(([t, e]) => [e, t]));
const ACCEPT = "image/*,.pdf,.doc,.docx,.xls,.xlsx";

type Row = { id: string; path: string; name: string; mime: string | null; size: number | null; created_at: string;
  /** (v145) ملف مستأجر سابق: انتقل مع أرشيفه عند «🔑 تأجير جديد» — يظهر منفصلًا ولا يُحسب على المستأجر الحالي */
  past_tenancy_id?: string | null; past_tenancies?: { name: string | null; archived_at: string | null } | null };

const isImage = (m?: string | null) => !!m && m.startsWith("image/");
function fmtSize(n?: number | null) {
  if (!n && n !== 0) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} ك.ب`;
  return `${(n / 1024 / 1024).toFixed(1)} م.ب`;
}
function iconOf(m?: string | null) {
  if (isImage(m)) return "🖼️";
  if (m === "application/pdf") return "📕";
  if (m && /sheet|excel/.test(m)) return "📗";
  return "📘";
}

export default function TenantFilesModal({ tenant, propertyName, canEdit, demo = false, onClose }: {
  tenant: { id: string; name?: string | null; unit?: string | null };
  propertyName?: string;
  /** صلاحية edit_tenants — بدونها عرض وفتح فقط */
  canEdit: boolean;
  demo?: boolean;
  onClose: () => void;
}) {
  const supabase = createClient();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [prev, setPrev] = useState<Row[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  function friendly(e: any) {
    const t = String(e?.message || e);
    if (/bucket.*not.*found|tenant_files.*(does not exist|not find)|relation .*tenant_files/i.test(t)) return systemGap("TenantFiles:56");
    if (/row-level security|violates|permission denied/i.test(t)) return "لا تملك صلاحية على ملفات هذا المستأجر";
    if (/exceeded|too large|payload/i.test(t)) return "الملف أكبر من 10 ميجابايت";
    if (/mime|not supported|invalid.*type/i.test(t)) return "نوع الملف غير مدعوم — الصور وPDF وWord وExcel فقط";
    return t;
  }

  async function load() {
    setErr(null);
    if (demo) { setRows([]); setPrev([]); return; }
    try {
      const q = (cols: string) => supabase.from("tenant_files").select(cols).eq("tenant_id", tenant.id)
        .order("created_at", { ascending: true }).limit(MAX_FILES * 4);
      let { data, error } = await q("id,path,name,mime,size,created_at,past_tenancy_id,past_tenancies(name,archived_at)");
      /* قبل v145 لا عمود للأرشيف — يعمل كما كان */
      if (error && /past_tenanc/i.test(String(error.message))) ({ data, error } = await q("id,path,name,mime,size,created_at"));
      if (error) throw error;
      const all = (data || []) as unknown as Row[];
      const list = all.filter((r) => !r.past_tenancy_id);
      setPrev(all.filter((r) => !!r.past_tenancy_id));
      setRows(list);
      const signList = all;
      if (signList.length) {
        const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(signList.map((r) => r.path), 3600);
        const m: Record<string, string> = {};
        (signed || []).forEach((s: any, i: number) => { if (s?.signedUrl) m[signList[i].path] = s.signedUrl; });
        setUrls(m);
      } else setUrls({});
    } catch (e) { setErr(friendly(e)); setRows([]); }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [tenant.id]);

  async function upload(files: FileList | null) {
    if (!files || !files.length) return;
    setErr(null);
    const room = MAX_FILES - (rows?.length || 0);
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (!list.length) return setErr(`الحد ${MAX_FILES} ملفًا للمستأجر — احذف قديمًا لترفع جديدًا`);
    const skipped: string[] = [];
    setBusy("رفع");
    try {
      const uid = await officeId(supabase);
      if (!uid) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      for (const f of list) {
        const ext = (f.name.split(".").pop() || "").toLowerCase();
        let body: Blob = f; let mime = f.type; let outExt = ext;
        if (/^image\//.test(f.type)) {
          try { body = await compressImage(f); mime = "image/jpeg"; outExt = "jpg"; }
          catch { skipped.push(`${f.name} (صيغة صورة لا يقرؤها المتصفح)`); continue; }
        } else {
          mime = DOC_TYPES[f.type] ? f.type : (EXT_TYPES[ext] || "");
          outExt = DOC_TYPES[mime] || "";
          if (!mime) { skipped.push(`${f.name} (نوع غير مدعوم)`); continue; }
        }
        if (body.size > MAX_BYTES) { skipped.push(`${f.name} (أكبر من 10MB)`); continue; }
        const path = `${uid}/${tenant.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${outExt}`;
        const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: mime, upsert: false });
        if (error) throw error;
        const name = f.name.trim().slice(0, 200) || `ملف.${outExt}`;
        const { error: e2 } = await supabase.from("tenant_files")
          .insert({ user_id: uid, tenant_id: tenant.id, path, name, mime, size: body.size });
        if (e2) { await supabase.storage.from(BUCKET).remove([path]); throw e2; }
      }
      await load();
      if (skipped.length) setErr(`لم يُرفع: ${skipped.join("، ")}`);
    } catch (e) { setErr(friendly(e)); await load(); }
    setBusy(null);
  }

  async function remove(r: Row) {
    if (!(await wqConfirm(`حذف «${r.name}» نهائيًّا؟`))) return;
    setBusy(r.id); setErr(null);
    const { error } = await supabase.from("tenant_files").delete().eq("id", r.id);
    if (error) { setBusy(null); return setErr(friendly(error)); }
    await supabase.storage.from(BUCKET).remove([r.path]);
    setBusy(null);
    setRows((rows || []).filter((x) => x.id !== r.id));
    setPrev(prev.filter((x) => x.id !== r.id));
  }

  const imgs = (rows || []).filter((r) => isImage(r.mime));
  const docs = (rows || []).filter((r) => !isImage(r.mime));

  return (
    <div data-wq-modal className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="مستندات وصور المستأجر">
        <div className="sticky top-0 bg-white border-b border-line px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="min-w-0">
            <h3 className="font-bold text-deep">📎 مستندات وصور المستأجر</h3>
            <p className="text-xs text-muted mt-0.5 truncate">
              {tenant.unit ? `${tenant.unit} · ` : ""}{tenant.name || "—"}{propertyName ? ` · ${propertyName}` : ""}
            </p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink text-xl leading-none px-2" aria-label="إغلاق">×</button>
        </div>

        <div className="p-5">
          {demo ? (
            <p className="text-sm text-muted">في المكتب التجريبي لا تُرفع ملفات. في حسابك ترفع هنا صورة الهوية والعقد الموقّع وصور الوحدة والإيصالات.</p>
          ) : (<>
            {canEdit && (
              <label className={`btn btn-primary text-sm w-full sm:w-auto cursor-pointer ${busy ? "opacity-50 pointer-events-none" : ""}`}>
                {busy === "رفع" ? "جارٍ الرفع…" : "+ رفع مستند أو صورة"}
                <input type="file" accept={ACCEPT} multiple className="hidden"
                  onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
              </label>
            )}
            <p className="text-xs text-muted mt-2">صور، PDF، Word، Excel — حتى 10 ميجابايت للملف. الصور تُضغط تلقائيًّا. {rows ? `(${rows.length}/${MAX_FILES})` : ""}</p>
            {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2 mt-3">{err}</div>}

            {rows === null ? (
              <p className="text-sm text-muted mt-4">جارٍ التحميل…</p>
            ) : !rows.length ? (
              <p className="text-sm text-muted mt-4">لا ملفات بعد{canEdit ? " — ارفع صورة الهوية أو العقد الموقّع أو صور الوحدة." : "."}</p>
            ) : (<>
              {docs.length > 0 && (
                <ul className="mt-4 divide-y divide-line border border-line rounded-xl">
                  {docs.map((r) => (
                    <li key={r.id} className="flex items-center gap-2 px-3 py-2">
                      <span aria-hidden>{iconOf(r.mime)}</span>
                      <a href={urls[r.path]} target="_blank" rel="noreferrer" className="flex-1 min-w-0 text-sm text-deep font-semibold truncate hover:underline" dir="auto">{r.name}</a>
                      <span className="text-[.7rem] text-muted whitespace-nowrap">{fmtSize(r.size)}</span>
                      {canEdit && (
                        <button className="text-muted hover:text-[#a5322c] text-sm px-1.5" onClick={() => remove(r)} disabled={busy === r.id} aria-label={`حذف ${r.name}`}>
                          {busy === r.id ? "…" : "✕"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {imgs.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mt-4">
                  {imgs.map((r) => (
                    <div key={r.id} className="relative rounded-lg overflow-hidden border border-line bg-paper">
                      <a href={urls[r.path]} target="_blank" rel="noreferrer" title={r.name}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={urls[r.path]} alt={r.name} className="w-full h-24 object-cover" loading="lazy" />
                      </a>
                      {canEdit && (
                        <button className="absolute top-1 left-1 bg-black/60 text-white rounded-md text-[.65rem] px-1.5 py-0.5 hover:bg-[#a5322c]"
                          onClick={() => remove(r)} disabled={busy === r.id} aria-label={`حذف ${r.name}`}>
                          {busy === r.id ? "…" : "✕"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>)}
            {prev.length > 0 && (
              <details className="mt-5 border border-line rounded-xl">
                <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-muted">
                  🗄️ ملفات المستأجرين السابقين لهذه الوحدة ({prev.length})
                </summary>
                <p className="text-xs text-muted px-3">انتقلت مع أرشيف المستأجر عند «🔑 تأجير جديد» — ليست ملفات المستأجر الحالي.</p>
                <ul className="mt-2 divide-y divide-line border-t border-line">
                  {prev.map((r) => (
                    <li key={r.id} className="flex items-center gap-2 px-3 py-2">
                      <span aria-hidden>{isImage(r.mime) ? "🖼️" : iconOf(r.mime)}</span>
                      <a href={urls[r.path]} target="_blank" rel="noreferrer" className="flex-1 min-w-0 text-sm text-deep font-semibold truncate hover:underline" dir="auto">{r.name}</a>
                      <span className="text-[.7rem] text-muted whitespace-nowrap truncate max-w-[40%]" dir="auto">{r.past_tenancies?.name || "مستأجر سابق"}</span>
                      {canEdit && (
                        <button className="text-muted hover:text-[#a5322c] text-sm px-1.5" onClick={() => remove(r)} disabled={busy === r.id} aria-label={`حذف ${r.name}`}>
                          {busy === r.id ? "…" : "✕"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>)}
        </div>
      </div>
    </div>
  );
}
