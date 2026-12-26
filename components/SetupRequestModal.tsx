"use client";
/**
 * «نرفع بياناتك عنك خلال 24 ساعة» — 14 ديسمبر 2026 (موافقة عبيد، البند 2 من المخطط).
 *
 * المكتب يرسل ملفاته كما هي، وطلبه يصل فريق وثيق فورًا على تليجرام بروابط الملفات.
 * الحالة تظهر هنا (استلمنا · جارٍ · تم) مع الموعد. لا يعدّل المكتب الطلب ولا يحذفه:
 * لو نسي ملفًا يرسل طلبًا ثانيًا.
 */
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { officeId } from "@/lib/office";
import { systemGap } from "@/lib/friendlyError";
import {
  SETUP_BUCKET, SETUP_HOURS, SETUP_MAX_FILES, SETUP_STATUS, pickSetupFiles, setupPath, setupDueText,
  normSaPhone, fileSizeAr, type SetupFile,
} from "@/lib/setup-request";

type Req = { id: string; status: string; created_at: string; due_at: string; files: SetupFile[]; note: string | null };

const ACCEPT = ".xlsx,.xls,.csv,.pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.heic,image/*";

export default function SetupRequestModal({ db, demo = false, defaultPhone, onClose }: {
  db?: any; demo?: boolean; defaultPhone?: string | null; onClose: () => void;
}) {
  const supabase: any = useMemo(() => db || createClient(), [db]);
  const [picked, setPicked] = useState<{ file: File; mime: string }[]>([]);
  const [note, setNote] = useState("");
  const [phone, setPhone] = useState(defaultPhone || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [reqs, setReqs] = useState<Req[] | null>(null);

  function friendly(e: any) {
    const t = String(e?.message || e);
    if (/bucket.*not.*found|setup_requests.*(does not exist|not find)|relation .*setup_requests/i.test(t)) return systemGap("SetupRequest:30");
    if (/row-level security|violates|permission denied/i.test(t)) return "لا تملك صلاحية إدخال البيانات في هذا الحساب — اطلبها من صاحب الحساب.";
    if (/exceeded|too large|payload/i.test(t)) return "أحد الملفات أكبر من 15 ميجابايت";
    return t;
  }

  async function load() {
    if (demo) { setReqs([]); return; }
    const { data, error } = await supabase.from("setup_requests")
      .select("id,status,created_at,due_at,files,note").order("created_at", { ascending: false }).limit(5);
    if (error) { setReqs([]); if (!/does not exist|not find/i.test(String(error.message))) setErr(friendly(error)); return; }
    setReqs((data || []) as Req[]);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  function add(list: FileList | null) {
    if (!list || !list.length) return;
    const r = pickSetupFiles(Array.from(list), picked.length);
    setPicked([...picked, ...(r.ok as any)]);
    setErr(r.skipped.length ? `لم يُضف: ${r.skipped.join("، ")}` : null);
  }

  const phoneOk = !!normSaPhone(phone);
  const canSend = !busy && !demo && phoneOk && (picked.length > 0 || note.trim().length >= 10);

  async function send() {
    if (!canSend) return;
    setBusy(true); setErr(null);
    try {
      const office = await officeId(supabase);
      if (!office) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      const id = crypto.randomUUID();
      const files: SetupFile[] = [];
      for (let i = 0; i < picked.length; i++) {
        const { file, mime } = picked[i];
        const path = setupPath(office, id, i, mime);
        const { error } = await supabase.storage.from(SETUP_BUCKET).upload(path, file, { contentType: mime, upsert: false });
        if (error) throw error;
        files.push({ path, name: file.name.trim().slice(0, 200) || `ملف ${i + 1}`, size: file.size, mime });
      }
      const { error } = await supabase.from("setup_requests")
        .insert({ id, user_id: office, phone: normSaPhone(phone), note: note.trim().slice(0, 2000) || null, files });
      if (error) throw error;
      /* إبلاغ الفريق — لا يُفشل الطلب: الطلب محفوظ ويظهر في نبض المنصة اليومي أيضًا */
      try { await fetch("/api/setup-request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }); } catch { /* */ }
      setSent(true); setPicked([]); setNote("");
      await load();
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  return (
    <div data-wq-modal className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="نرفع بياناتك عنك">
        <div className="sticky top-0 bg-white border-b border-line px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="min-w-0">
            <h3 className="font-bold text-deep">📥 نرفع بياناتك عنك خلال {SETUP_HOURS} ساعة</h3>
            <p className="text-xs text-muted mt-0.5">أرسل ملفاتك كما هي، وفريق وثيق يدخلها في حسابك.</p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink text-xl leading-none px-2 min-h-[44px]" aria-label="إغلاق">×</button>
        </div>

        <div className="p-5 space-y-4">
          {demo ? (
            <p className="text-sm text-muted leading-relaxed">بعد تسجيل حسابك ترسل من هنا ملف إكسل أو صور العقود أو صورة دفترك، ونُدخلها في حسابك خلال {SETUP_HOURS} ساعة.</p>
          ) : sent ? (
            <div className="bg-[#E6F4EC] border border-[#B7DFC7] text-[#137a50] rounded-xl p-3 text-sm leading-relaxed" role="status">
              <b>وصل طلبك ✓</b> — نُدخل بياناتك خلال {SETUP_HOURS} ساعة من الآن، وتتابع حالته أدناه. راجع البيانات بعد اكتمالها، وأي تعديل تقدر تسويه بنفسك.
              <button type="button" className="block underline underline-offset-4 font-semibold mt-1 min-h-[44px]" onClick={() => setSent(false)}>أرسل طلبًا آخر</button>
            </div>
          ) : (<>
            <ol className="text-sm text-ink space-y-1 list-decimal ps-5 leading-relaxed">
              <li>أرفق ما عندك: ملف إكسل، صور العقود، صورة الدفتر، أو PDF.</li>
              <li>اكتب أي توضيح: أسماء العقارات، أو كيف ترتب الملف.</li>
              <li>نُدخلها في حسابك خلال {SETUP_HOURS} ساعة، ثم تراجعها أنت.</li>
            </ol>

            <div>
              <label className={`btn btn-ghost text-sm w-full justify-center cursor-pointer min-h-[44px] ${busy || picked.length >= SETUP_MAX_FILES ? "opacity-50 pointer-events-none" : ""}`}>
                + أرفق ملفات ({picked.length}/{SETUP_MAX_FILES})
                <input type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
              </label>
              <p className="text-[11.5px] text-muted mt-1">إكسل، CSV، PDF، Word، صور — حتى 15 ميجابايت للملف.</p>
              {picked.length > 0 && (
                <ul className="mt-2 divide-y divide-line border border-line rounded-xl">
                  {picked.map((p, i) => (
                    <li key={i} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                      <span className="flex-1 min-w-0 truncate" dir="auto">{p.file.name}</span>
                      <span className="text-[.7rem] text-muted whitespace-nowrap">{fileSizeAr(p.file.size)}</span>
                      <button type="button" className="text-muted hover:text-[#a5322c] px-2 min-h-[44px]" disabled={busy}
                        onClick={() => setPicked(picked.filter((_, j) => j !== i))} aria-label={`إزالة ${p.file.name}`}>✕</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <label htmlFor="setup-note" className="block text-sm font-semibold mb-1">توضيح <span className="text-muted font-normal text-xs">— اختياري إن أرفقت ملفات</span></label>
              <textarea id="setup-note" className="fld min-h-[88px]" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
                placeholder="مثال: عمارتان في حي النرجس، الملف فيه المستأجرين والإيجار وتاريخ آخر دفعة" />
            </div>

            <div>
              <label htmlFor="setup-phone" className="block text-sm font-semibold mb-1">جوال للتواصل إن احتجنا توضيحًا</label>
              <input id="setup-phone" className="fld" type="tel" inputMode="numeric" dir="ltr" value={phone}
                onChange={(e) => setPhone(e.target.value)} placeholder="05xxxxxxxx" aria-invalid={phone.length > 0 && !phoneOk} />
              {phone.length > 0 && !phoneOk && <p className="text-xs text-late font-semibold mt-1">أدخل رقمًا سعوديًا يبدأ بـ 05 (عشرة أرقام).</p>}
            </div>

            {err && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2">{err}</div>}

            <button type="button" className="btn btn-gold w-full justify-center min-h-[44px]" disabled={!canSend} onClick={send}>
              {busy ? "جارٍ الإرسال…" : "أرسل الطلب"}
            </button>
            {!busy && !canSend && (
              <p className="text-center text-xs text-goldInk font-semibold" role="status">
                {!phoneOk ? "بقي رقم الجوال" : "أرفق ملفًا أو اكتب توضيحًا (10 أحرف على الأقل)"}
              </p>
            )}
          </>)}

          {err && sent && <div className="text-xs font-semibold text-[#8f2b26] bg-[#FBE9E7] border border-[#F5C6C2] rounded-lg p-2">{err}</div>}

          {!demo && reqs && reqs.length > 0 && (
            <div>
              <h4 className="text-sm font-bold text-deep mb-2">طلباتك</h4>
              <ul className="space-y-2">
                {reqs.map((r) => (
                  <li key={r.id} className="border border-line rounded-xl p-3 text-sm">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <b className={r.status === "done" ? "text-[#137a50]" : "text-deep"}>{SETUP_STATUS[r.status] || r.status}</b>
                      <span className="text-xs text-muted" dir="ltr">{new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Asia/Riyadh", dateStyle: "short", timeStyle: "short" })}</span>
                    </div>
                    <div className="text-xs text-muted mt-1">
                      {(r.files || []).length ? `${(r.files || []).length} ملف` : "بلا ملفات"}{r.note ? ` · ${r.note.slice(0, 60)}${r.note.length > 60 ? "…" : ""}` : ""}
                    </div>
                    {setupDueText(r.due_at, r.status) && <div className="text-xs font-semibold text-goldInk mt-1">{setupDueText(r.due_at, r.status)}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
