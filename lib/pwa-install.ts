"use client";
/**
 * تثبيت وثيق كتطبيق (11 ديسمبر 2026) — مشترك بين زرّ الشريط وقسم الإعدادات.
 *
 * كروم وإيدج يطلقان beforeinstallprompt مرة عند أول تحميل؛ PWARegister يلتقطه ويحفظه في
 * window.__wqInstallPrompt ويبثّ «wq-installable». سفاري وفايرفوكس لا يطلقانه، فتُعرض خطوات المتصفح.
 */
import { useEffect, useState } from "react";

export type InstallEnv = "installed" | "prompt" | "ios" | "android" | "mac-safari" | "chromium" | "firefox" | "other";

export function detectInstallEnv(): InstallEnv {
  if (typeof window === "undefined") return "other";
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  if (standalone) return "installed";
  if ((window as any).__wqInstallPrompt) return "prompt";
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return "ios";
  if (/Android/.test(ua)) return "android"; // الجوال: خطوات قائمة المتصفح لا شريط عنوان الكمبيوتر
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\/|Chrome\//.test(ua)) return "chromium";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return "mac-safari";
  return "other";
}

/** يفتح نافذة التثبيت الأصلية؛ الحدث يُستعمل مرة واحدة فقط */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const ev = typeof window !== "undefined" ? (window as any).__wqInstallPrompt : null;
  if (!ev) return "unavailable";
  try {
    await ev.prompt();
    const choice = await ev.userChoice;
    (window as any).__wqInstallPrompt = null;
    window.dispatchEvent(new Event("wq-installable"));
    return choice?.outcome === "accepted" ? "accepted" : "dismissed";
  } catch {
    return "unavailable";
  }
}

export function useInstallEnv(): InstallEnv {
  const [env, setEnv] = useState<InstallEnv>("other");
  useEffect(() => {
    const re = () => setEnv(detectInstallEnv());
    re();
    window.addEventListener("wq-installable", re);
    window.addEventListener("wq-installed", re);
    return () => { window.removeEventListener("wq-installable", re); window.removeEventListener("wq-installed", re); };
  }, []);
  return env;
}
