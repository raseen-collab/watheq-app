/**
 * «تعديل المصروف» (v137، 15 ديسمبر 2026) — المنطق الصافي، يُختبر في CI.
 */
export const EDIT_KEYS = ["category", "amount", "spent_on", "unit", "note", "vendor", "invoice_no",
  "billable", "paid_by", "status", "payee_name", "payee_ref"] as const;

/** الحقول التي تغيّرت فعلًا فقط (المبلغ بفرق ≥ نصف هللة) */
export function expensePatch(before: Record<string, any>, after: Record<string, any>): Record<string, any> {
  const patch: Record<string, any> = {};
  for (const k of EDIT_KEYS) {
    if (!(k in after)) continue;
    const a = after[k] ?? null, b = before[k] ?? null;
    const changed = k === "amount" ? Math.abs(Number(a) - Number(b)) >= 0.005 : String(a ?? "") !== String(b ?? "");
    if (changed) patch[k] = a;
  }
  return patch;
}

/** تعديل يمسّ سندًا صادرًا (المبلغ أو التاريخ أو المستلم) فيلزمه إلغاء السند وإصدار جديد */
export function touchesVoucher(before: Record<string, any>, patch: Record<string, any>): boolean {
  if (!before.voucher_no) return false;
  return ["amount", "spent_on", "payee_name", "payee_ref"].some((k) => k in patch);
}

/** القيم السابقة لما تغيّر — للتراجع */
export function revertOf(before: Record<string, any>, patch: Record<string, any>): Record<string, any> {
  const r: Record<string, any> = {};
  for (const k of Object.keys(patch)) r[k] = before[k] ?? null;
  return r;
}
