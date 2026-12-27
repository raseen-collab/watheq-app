/**
 * حدود الإدخال (v150 · 28 ديسمبر 2026) — تقابل دالة watheq_input_guard في القاعدة.
 * الشاشة تقولها تحت الخانة قبل الحفظ، والقاعدة آخر خط لأي طريق آخر (Excel، البوت…).
 */
export const MAX_ENTRY = 50_000_000;

/** يوم بعد n يومًا من تاريخ ISO */
export const addDaysISO = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function expenseInputError(x: { amount?: unknown; spent_on?: string | null; status?: string | null }, todayISO: string): string | null {
  if (Number(x.amount) > MAX_ENTRY) return "المبلغ أكبر من المعقول — راجع الأصفار.";
  const d = String(x.spent_on || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  if (d < "2000-01-01") return `سنة التاريخ غير صحيحة (${Number(d.slice(0, 4))}) — راجعها.`;
  if ((x.status || "paid") === "paid" && d > addDaysISO(todayISO, 1)) return "هذا التاريخ لم يأتِ بعد — إن لم يُدفع فأشّر «مستحقة ولم تُدفع بعد»، وإلا صحّح التاريخ.";
  if (d > addDaysISO(todayISO, 1100)) return "التاريخ بعيد جدًّا — راجع السنة.";
  return null;
}
