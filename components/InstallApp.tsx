"use client";

import { useEffect, useState } from "react";

/**
 * «ثبّت وثيق على جهازك» — تطبيق للكمبيوتر والجوال بلا متجر وبلا تحميل ملف.
 *
 * وثيق تطبيق ويب قابل للتثبيت (manifest + sw.js). كروم وإيدج يطلقان حدث
 * beforeinstallprompt فنعرض زرًّا يثبّته بضغطة (يلتقطه PWARegister عند أول
 * تحميل ويحفظه في window.__wqInstallPrompt). سفاري وفايرفوكس لا يطلقانه،
 * فنعرض خطوات المتصفح نفسه بدل زر لا يعمل.
 */
type Env = "installed" | "prompt" | "ios" | "mac-safari" | "chromium" | "firefox" | "other";

function detect(): Env {
  if (typeof window === "undefined") return "other";
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  if (standalone) return "installed";
  if ((window as any).__wqInstallPrompt) return "prompt";
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return "ios";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\/|Chrome\//.test(ua)) return "chromium";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return "mac-safari";
  return "other";
}

export default function InstallApp() {
  const [env, setEnv] = useState<Env>("other");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setEnv(detect());
    const re = () => setEnv(detect());
    window.addEventListener("wq-installable", re);
    window.addEventListener("wq-installed", re);
    return () => { window.removeEventListener("wq-installable", re); window.removeEventListener("wq-installed", re); };
  }, []);

  async function install() {
    const ev = (window as any).__wqInstallPrompt;
    if (!ev) { setEnv(detect()); return; }
    setBusy(true);
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      (window as any).__wqInstallPrompt = null; // الحدث يُستعمل مرة واحدة فقط
      setNote(choice?.outcome === "accepted" ? "تم التثبيت — تجد وثيق الآن بين تطبيقات جهازك." : "لم يُثبَّت. تقدر تثبّته متى شئت من هنا أو من شريط العنوان.");
    } catch {
      setNote("تعذّر فتح نافذة التثبيت. استعمل أيقونة التثبيت في آخر شريط العنوان.");
    } finally {
      setBusy(false);
      setEnv(detect());
    }
  }

  return (
    <section className="bg-white border border-line rounded-2xl p-6 mb-5">
      <h2 className="font-semibold text-deep text-lg mb-1">💻 وثيق على جهازك</h2>
      <p className="text-sm text-muted mb-3">
        ثبّت وثيق كتطبيق على الكمبيوتر أو الجوال: أيقونة خاصة، نافذة مستقلة بلا شريط المتصفح، ويفتح مباشرة على لوحتك.
        نفس حسابك ونفس بياناتك — لا تحميل ملفات ولا تحديثات يدوية.
      </p>

      {env === "installed" && (
        <div className="rounded-xl p-3 text-sm bg-[#E6F4EC] border border-[#B7DFC7] text-[#137a50]">✓ وثيق مثبّت على هذا الجهاز وتستعمله الآن كتطبيق.</div>
      )}

      {env === "prompt" && (
        <button type="button" onClick={install} disabled={busy} className="btn btn-primary min-h-[44px]">
          {busy ? "جارٍ الفتح…" : "⬇️ ثبّت وثيق على هذا الجهاز"}
        </button>
      )}

      {env === "chromium" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li>اضغط أيقونة التثبيت <span aria-hidden>⊕</span> في آخر شريط العنوان (بجانب النجمة).</li>
          <li>أو من قائمة المتصفح <span dir="ltr">⋮</span> ← «Install page as app» (كروم) أو «Apps ← Install this site as an app» (إيدج).</li>
          <li>اضغط «تثبيت» — تظهر أيقونة وثيق على سطح المكتب وفي قائمة البرامج.</li>
        </ol>
      )}

      {env === "mac-safari" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li>من شريط القوائم في سفاري اختر «File» ثم «Add to Dock».</li>
          <li>اضغط «Add» — يظهر وثيق في الـDock ويفتح كتطبيق مستقل.</li>
        </ol>
      )}

      {env === "ios" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li>اضغط زر المشاركة <span aria-hidden>⬆️</span> أسفل سفاري.</li>
          <li>اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة».</li>
        </ol>
      )}

      {(env === "firefox" || env === "other") && (
        <p className="text-sm text-ink">هذا المتصفح لا يدعم تثبيت المواقع كتطبيقات. افتح وثيق في <b>كروم</b> أو <b>إيدج</b> (الكمبيوتر) أو <b>سفاري</b> (آيفون وماك) وثبّته من هذه الصفحة نفسها.</p>
      )}

      {note && <p role="status" className="text-sm text-deep mt-3">{note}</p>}
    </section>
  );
}
