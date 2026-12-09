"use client";

import { useEffect } from "react";

/**
 * يسجّل عامل الخدمة بعد اكتمال تحميل الصفحة.
 * لا يعرض شيئًا ولا يؤثر على أول رسم.
 */
export default function PWARegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    /* حدث «قابل للتثبيت» يُطلق مرة واحدة غالبًا عند أول تحميل — قبل أن يفتح المستخدم
       صفحة الإعدادات. نلتقطه هنا ونحفظه ليستعمله زر «ثبّت وثيق» (InstallApp) لاحقًا. */
    const onPrompt = (e: Event) => {
      e.preventDefault();
      (window as any).__wqInstallPrompt = e;
      window.dispatchEvent(new Event("wq-installable"));
    };
    const onInstalled = () => {
      (window as any).__wqInstallPrompt = null;
      window.dispatchEvent(new Event("wq-installed"));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const cleanup = () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
    if (!("serviceWorker" in navigator)) return cleanup;

    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // فشل التسجيل لا يكسر شيئًا — التطبيق يعمل بدونه
      });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return cleanup;
  }, []);

  return null;
}
