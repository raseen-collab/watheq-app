"use client";

import { useState } from "react";
import { promptInstall, useInstallEnv } from "@/lib/pwa-install";
import { clearInstallDismiss } from "@/components/InstallChip";

/**
 * «💻 وثيق على جهازك» في الإعدادات — تطبيق للكمبيوتر والجوال بلا متجر وبلا تحميل ملف.
 * كروم وإيدج: زر يثبّت بضغطة. سفاري: خطوات «File ← Add to Dock» (ماك) أو «إضافة إلى الشاشة الرئيسية» (آيفون).
 */
export default function InstallApp() {
  const env = useInstallEnv();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function install() {
    setBusy(true);
    const r = await promptInstall();
    setBusy(false);
    setNote(r === "accepted" ? "تم التثبيت — تجد وثيق الآن بين برامج جهازك."
      : r === "dismissed" ? "لم يُثبَّت. تقدر تثبّته متى شئت من هنا أو من أيقونة التثبيت في شريط العنوان."
      : "تعذّر فتح نافذة التثبيت — استعمل أيقونة التثبيت في آخر شريط العنوان.");
  }

  return (
    <section className="bg-white border border-line rounded-2xl p-6 mb-5" data-testid="install-app">
      <h2 className="font-semibold text-deep text-lg mb-1">💻 وثيق على جهازك</h2>
      <p className="text-sm text-muted mb-3">
        ثبّت وثيق كبرنامج على الكمبيوتر أو الجوال: أيقونة في قائمة البرامج وشريط المهام، ونافذة مستقلة بلا أشرطة المتصفح،
        ويفتح على لوحتك مباشرة. نفس حسابك وبياناتك — لا ملف يُنزَّل ولا تحديث يدوي. يحتاج إنترنت كالموقع.
      </p>

      {env === "installed" && (
        <div className="rounded-xl p-3 text-sm bg-[#E6F4EC] border border-[#B7DFC7] text-[#137a50]">✓ تستعمل وثيق الآن كبرنامج مثبّت على هذا الجهاز.</div>
      )}

      {env === "prompt" && (
        <button type="button" onClick={install} disabled={busy} className="btn btn-primary min-h-[44px]">
          {busy ? "جارٍ الفتح…" : "⬇️ ثبّت وثيق على هذا الجهاز"}
        </button>
      )}

      {env === "chromium" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li><b>كروم:</b> اضغط أيقونة التثبيت في آخر شريط العنوان (شاشة صغيرة عليها سهم) ثم «<bdi>Install</bdi>». أو من القائمة <span dir="ltr">⋮</span> ← «<bdi>Cast, save, and share</bdi>» ← «<bdi>Install page as app</bdi>».</li>
          <li><b>إيدج:</b> القائمة <span dir="ltr">⋯</span> ← «<bdi>Apps</bdi>» ← «<bdi>Install this site as an app</bdi>».</li>
          <li>تظهر أيقونة وثيق في قائمة البرامج، وتقدر تثبّتها في شريط المهام.</li>
        </ol>
      )}

      {env === "android" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li>افتح وثيق في <b>كروم</b> واضغط القائمة <span dir="ltr">⋮</span> أعلى الشاشة.</li>
          <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية» ثم «تثبيت».</li>
          <li>تظهر أيقونة وثيق بين تطبيقات جوالك.</li>
        </ol>
      )}

      {env === "mac-safari" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li>من شريط القوائم في سفاري: «File» ← «Add to Dock» (ماك Sonoma وما بعده).</li>
          <li>اضغط «Add» — يظهر وثيق في الـDock ويفتح كبرنامج مستقل.</li>
          <li>نسخة ماك أقدم؟ افتح وثيق في كروم أو إيدج وثبّته من هذه الصفحة نفسها.</li>
        </ol>
      )}

      {env === "ios" && (
        <ol className="text-sm text-ink list-decimal pr-5 space-y-1">
          <li>في سفاري اضغط زر «⋯» بجانب شريط العنوان ثم «مشاركة». (في الآيفونات الأقدم: زر المشاركة أسفل الشاشة — مربع يخرج منه سهم.)</li>
          <li>اختر «إضافة إلى الشاشة الرئيسية»، وخلّ «فتح كتطبيق ويب» شغّالًا إن ظهر، ثم «إضافة».</li>
        </ol>
      )}

      {(env === "firefox" || env === "other") && (
        <p className="text-sm text-ink">هذا المتصفح لا يثبّت المواقع كبرامج. افتح وثيق في <b>كروم</b> أو <b>إيدج</b> على الكمبيوتر، أو <b>سفاري</b> على الآيفون والماك، وثبّته من هذه الصفحة نفسها.</p>
      )}

      {env !== "installed" && (
        <button type="button" className="block text-[11px] text-muted underline underline-offset-2 mt-3" onClick={() => { clearInstallDismiss(); setNote("سيظهر زر «ثبّت التطبيق» في شريط اللوحة من جديد حين يسمح المتصفح بالتثبيت."); }}>
          أظهر زر التثبيت في شريط اللوحة من جديد
        </button>
      )}
      {note && <p role="status" className="text-sm text-deep mt-3">{note}</p>}
    </section>
  );
}
