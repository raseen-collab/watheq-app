"use client";
/**
 * (25 ديسمبر 2026 — طلب مكتب الأولى) خانة «ملاحظة / نص رسالة التحويل» موحّدة لكل القيود المالية:
 *  - خانة متعددة الأسطر تكبر مع النص (كانت سطرًا واحدًا في حسابات المكتب والأمانات وتحويلات
 *    المالك والعهد: يلصق المكتب رسالة البنك فتلتصق أسطرها في سطر واحد ويُقطع آخرها).
 *  - عند اللصق: يُستخرج رقم العملية/المرجع إلى خانة «المرجع» إن كانت فارغة.
 *  - إن كان الملصوق أطول من الحد يُقال ذلك صراحة بدل القطع الصامت.
 */
import { useState } from "react";
import { extractTransferRef } from "@/lib/ejar-sms";

/** حدّ ملاحظة القيود المالية في القاعدة (حسابات المكتب، الأمانات، تحويلات المالك، العهد) */
export const LEDGER_NOTE_MAX = 1000;

export function TransferNote({
  value, onChange, max = 1000, placeholder, onRef, refValue, className = "", minRows = 2, ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  max?: number;
  placeholder?: string;
  /** يُستدعى برقم العملية المستخرج من نص ملصوق — فقط إن كانت خانة المرجع فارغة */
  onRef?: (ref: string) => void;
  refValue?: string | null;
  className?: string;
  minRows?: number;
  ariaLabel?: string;
}) {
  const [cut, setCut] = useState(0);
  const lines = String(value || "").split("\n").length;
  const rows = Math.min(8, Math.max(minRows, lines));
  return (
    <>
      <textarea
        className={`fld leading-relaxed ${className}`}
        rows={rows}
        maxLength={max}
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); if (cut && e.target.value.length < max) setCut(0); }}
        onPaste={(e) => {
          const txt = e.clipboardData?.getData("text") || "";
          if (!txt) return;
          const room = max - (String(value || "").length - ((e.currentTarget.selectionEnd ?? 0) - (e.currentTarget.selectionStart ?? 0)));
          setCut(txt.length > room ? txt.length - Math.max(0, room) : 0);
          if (onRef && !String(refValue || "").trim()) {
            const r = extractTransferRef(txt);
            if (r) onRef(r.slice(0, 80));
          }
        }}
      />
      {cut > 0 ? (
        <div className="text-[11px] text-late mt-1">النص الملصوق أطول من المسموح ({max} حرف) — قُصّ آخره ({cut} حرف). احذف ما لا يلزم منه (مثل الرصيد) والصقه من جديد.</div>
      ) : String(value || "").length > max * 0.8 ? (
        <div className="text-[11px] text-muted mt-1 tabular-nums">{String(value || "").length} / {max}</div>
      ) : null}
    </>
  );
}
