"use client";
/** (26 ديسمبر 2026) «المظهر» في الإعدادات — كان الوضع الليلي في زر ⋯ وحده، ومن بدّله يدويًّا لا يعود لاتباع جهازه */
import { useEffect, useState } from "react";
import Icon, { type IconName } from "@/components/Icon";

const KEY = "watheq_theme";
type Mode = "auto" | "light" | "dark";
const OPTIONS: { k: Mode; l: string; icon: IconName }[] = [
  { k: "auto", l: "حسب الجهاز", icon: "settings" }, { k: "light", l: "نهاري", icon: "sun" }, { k: "dark", l: "ليلي", icon: "moon" },
];

export default function ThemeChoice() {
  const [mode, setMode] = useState<Mode>("auto");
  useEffect(() => {
    const read = () => { try { const t = localStorage.getItem(KEY); setMode(t === "dark" || t === "light" ? t : "auto"); } catch { /* */ } };
    read();
    window.addEventListener("wq-theme", read);
    return () => window.removeEventListener("wq-theme", read);
  }, []);
  function pick(m: Mode) {
    try { if (m === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, m); } catch { /* */ }
    const dark = m === "dark" || (m === "auto" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    setMode(m);
    window.dispatchEvent(new Event("wq-theme"));
  }
  return (
    <section className="bg-white border border-line rounded-2xl p-5 mb-5">
      <h2 className="font-display font-bold text-deep text-lg mb-1">المظهر</h2>
      <p className="text-sm text-muted mb-3">لون اللوحة على هذا الجهاز. المستندات والروابط التي ترسلها لا تتأثر.</p>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="المظهر">
        {OPTIONS.map((o) => (
          <button key={o.k} type="button" role="radio" aria-checked={mode === o.k} onClick={() => pick(o.k)}
            className={`min-h-[52px] rounded-xl border-2 px-2 py-2 text-sm font-semibold inline-flex items-center justify-center gap-2 ${mode === o.k ? "border-deep bg-deep text-goldSoft" : "border-line bg-white text-deep hover:bg-paper2"}`}>
            <Icon name={o.icon} /> {o.l}
          </button>
        ))}
      </div>
    </section>
  );
}
