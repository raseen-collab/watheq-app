"use client";
/**
 * (26 ديسمبر 2026) نوافذ بلا زرّ لوحة مفاتيح: عشرون نافذة كانت لا تُغلق بـEscape ولا يعرفها قارئ
 * الشاشة نافذةً (كشف التحصيل، كشف العقار، المصروفات، الضمان …). خلفية كل نافذة منها تحمل
 * data-wq-modal وتُغلق أصلًا بنقرة عليها — فـEscape يفعل النقرة نفسها على الأعلى فقط.
 * النوافذ التي تعالج Escape بنفسها (وتسأل قبل ضياع التعديل) لا تحمل العلامة ولا تتأثر.
 */
import { useEffect } from "react";

const isOverlay = (el: Element) => el instanceof HTMLElement && el.getClientRects().length > 0;

export default function ModalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      const all = [...document.querySelectorAll(".fixed.inset-0")].filter(isOverlay);
      const top = all[all.length - 1] as HTMLElement | undefined;
      if (!top || !top.hasAttribute("data-wq-modal")) return;
      e.stopImmediatePropagation();
      top.click();
    };
    const label = () => {
      document.querySelectorAll("[data-wq-modal]").forEach((o) => {
        const box = o.firstElementChild as HTMLElement | null;
        if (!box || box.hasAttribute("role") || o.querySelector('[role="dialog"]')) return;
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        const h = box.querySelector("h1,h2,h3,.font-display");
        const t = (h?.textContent || "").trim();
        if (t && !box.hasAttribute("aria-label")) box.setAttribute("aria-label", t.slice(0, 80));
      });
    };
    const mo = new MutationObserver(() => label());
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("keydown", onKey, true);
    return () => { mo.disconnect(); window.removeEventListener("keydown", onKey, true); };
  }, []);
  return null;
}
