/**
 * حدود الإدخال (v150 · 28 ديسمبر 2026) — تقابل دالة watheq_input_guard في القاعدة.
 * الشاشة تقولها تحت الخانة قبل الحفظ، والقاعدة آخر خط لأي طريق آخر (Excel، البوت…).
 */
export const MAX_ENTRY = 50_000_000;

/** يوم بعد n يومًا من تاريخ ISO */
export const addDaysISO = (iso: string, n: number) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return new Date((Number.isNaN(t) ? Date.now() : t) + n * 86_400_000).toISOString().slice(0, 10);
};

export function expenseInputError(x: { amount?: unknown; spent_on?: string | null; status?: string | null }, todayISO: string): string | null {
  if (Number(x.amount) > MAX_ENTRY) return "المبلغ أكبر من المعقول — راجع الأصفار.";
  const d = String(x.spent_on || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  if (d < "2000-01-01") return `سنة التاريخ غير صحيحة (${Number(d.slice(0, 4))}) — راجعها.`;
  if ((x.status || "paid") === "paid" && d > addDaysISO(todayISO, 1)) return "هذا التاريخ لم يأتِ بعد — إن لم يُدفع فأشّر «مستحقة ولم تُدفع بعد»، وإلا صحّح التاريخ.";
  if (d > addDaysISO(todayISO, 1100)) return "التاريخ بعيد جدًّا — راجع السنة.";
  return null;
}

/** ما يمنع حفظ الوحدة — يقابل watheq_input_guard، ويُقال في النموذج بدل رسالة بعد الإرسال */
export function tenantInputError(x: { name?: unknown; unit?: unknown; rent_amount?: unknown; contract_start?: string | null; carried_debt?: unknown }, todayISO: string): string | null {
  if (String(x.name || "").trim().length > 160) return "الاسم طويل جدًّا (160 حرفًا كحد أقصى).";
  if (String(x.unit || "").length > 60) return "رقم الوحدة طويل جدًّا — اكتب الرقم أو الاسم المختصر.";
  const r = Number(x.rent_amount) || 0;
  if (r < 0) return "الإيجار لا يكون سالبًا.";
  if (r > 10_000_000) return "الإيجار أكبر من المعقول (الحد 10,000,000 ريال للدفعة) — راجع الأصفار.";
  if ((Number(x.carried_debt) || 0) > 100_000_000) return "المتأخرات السابقة أكبر من المعقول — راجع الأصفار.";
  const d = String(x.contract_start || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    if (d < "1990-01-01") return `سنة بداية العقد غير صحيحة (${Number(d.slice(0, 4))}) — إن كان التاريخ هجريًّا فاضغط «هجري» فوق الخانة.`;
    if (d > addDaysISO(todayISO, 1830)) return "بداية العقد بعيدة جدًّا — راجع السنة.";
  }
  return null;
}

const en = (s: unknown) => String(s ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

/** تنبيه لا منع: رقم أجنبي أو ثابت قد يكون مقصودًا */
export function phoneHint(raw: unknown): string | null {
  const s = en(raw).trim(); if (!s) return null;
  const n = s.replace(/\D/g, "").replace(/^00/, "");
  if (/^(966|0)?5\d{8}$/.test(n)) return null;
  if (/^(966)?0?5\d*$/.test(n)) return `الرقم ${n.length < 10 ? "ناقص" : "زائد"} — جوال السعودية 10 أرقام يبدأ بـ05. رسالة واتساب لن تصل.`;
  if (/^[+]|^00/.test(s) && n.length >= 10 && n.length <= 15) return null;   // رقم دولي
  return "ليس رقم جوال سعوديًّا — تأكد منه، وإلا لن تصل رسالة واتساب.";
}

/** هوية وطنية أو إقامة (1/2)، أو سجل تجاري / رقم موحّد. فيه حروف = جواز، يُقبل */
export function idHint(raw: unknown): string | null {
  const s = en(raw).replace(/[\s-]/g, ""); if (!s || /[^\d]/.test(s)) return null;
  if (/^\d{10}$/.test(s)) return null;
  return `${s.length} ${s.length <= 10 ? "أرقام" : "رقمًا"} — الهوية والإقامة والسجل 10 أرقام. تأكد منه.`;
}

/** وحدات أخرى في العقار بالرقم نفسه */
export function sameUnitNo<T extends { id: string; unit?: string | null }>(rows: T[], unit: unknown, selfId?: string | null): T[] {
  const k = (v: unknown) => en(v).trim().replace(/\s+/g, " ").toLowerCase();
  const u = k(unit); if (!u) return [];
  return (rows || []).filter((t) => t.id !== selfId && k(t.unit) === u);
}
