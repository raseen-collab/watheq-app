"use client";

import { useEffect, useState } from "react";
import { promptInstall, useInstallEnv } from "@/lib/pwa-install";

const KEY = "wq-install-chip";
/** يُعيد الزرّ بعد «لا، شكرًا» — من قسم «وثيق على جهازك» في الإعدادات */
export function clearInstallDismiss() { try { localStorage.removeItem(KEY); } catch { /* */ } window.dispatchEvent(new Event("wq-installable")); }

/**
 * زرّ صغير في شريط اللوحة: يظهر فقط حين يسمح المتصفح بالتثبيت بضغطة (كروم/إيدج) ولم يُثبَّت بعد.
 * «✕» يخفيه على هذا المتصفح (ويُعاد من الإعدادات) — لا إلحاح.
 */
export default function InstallChip() {
  const env = useInstallEnv();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const read = () => { try { setHidden(localStorage.getItem(KEY) === "off"); } catch { setHidden(false); } };
    read();
    window.addEventListener("wq-installable", read);
    return () => window.removeEventListener("wq-installable", read);
  }, []);
  if (env !== "prompt" || hidden) return null;
  return (
    <span className="inline-flex items-center rounded-lg bg-goldSoft/90 text-deep2 text-xs font-bold">
      <button type="button" className="px-2.5 min-h-[36px]" title="ثبّت وثيق كبرنامج على هذا الجهاز — أيقونة ونافذة مستقلة"
        onClick={() => { void promptInstall(); }}>💻 ثبّت التطبيق</button>
      <button type="button" className="px-2 min-h-[36px] border-s border-deep2/20" aria-label="إخفاء زر التثبيت"
        title="إخفاء — تجده في الإعدادات ← وثيق على جهازك"
        onClick={() => { try { localStorage.setItem(KEY, "off"); } catch { /* */ } setHidden(true); }}>✕</button>
    </span>
  );
}
