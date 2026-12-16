/**
 * ============================================================
 * وثيق — مطابقة تحويلات منصة إيجار (16 ديسمبر 2026 — طلب مكتب الأولى)
 *
 * المستأجر يدفع عبر منصة إيجار، فتصل المكتب رسالتان في يومين مختلفين:
 *   ١) رسالة إيجار: اسم المستأجر + المبلغ + رقم العقد + التاريخ — «وجاري تحويله … خلال 5 أيام عمل».
 *   ٢) رسالة البنك بعد أيام: حوالة واردة بالمبلغ فقط، «مرسل من منصة ايجار» — بلا اسم ولا عقد.
 * الأولى تحدد الوحدة (برقم العقد) وتُسجَّل بها الدفعة؛ والثانية تُطابَق على ما ينتظر وصوله.
 *
 * دوال خالصة (بلا شبكة ولا قاعدة) — تُختبر في tests/ejar-sms.js.
 * ============================================================
 */

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩", FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
/** أرقام عربية/فارسية ← لاتينية، والفاصلة العربية ← فاصلة */
export function latinDigits(s: string): string {
  return String(s || "")
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/٫/g, ".").replace(/[٬،]/g, ",");
}

/** «3,333.00» ← 3333 — null إن لم يكن رقمًا موجبًا معقولًا */
export function parseAmount(raw: string | null | undefined): number | null {
  const s = latinDigits(String(raw ?? "")).replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return n > 0 && n < 10_000_000 ? n : null;
}

/**
 * «13/12/26» ← 2026-12-13 (يوم/شهر/سنة، كما تكتبها إيجار والبنوك السعودية).
 * يقبل سنة برقمين أو أربعة، و- أو . فاصلًا. تاريخ غير صالح ← null.
 */
export function parseDmy(raw: string | null | undefined): string | null {
  const m = latinDigits(String(raw ?? "")).match(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]);
  let y = Number(m[3]);
  if (m[3].length === 2) y += 2000;
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return null;
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > dim) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export type EjarSms = {
  amount: number | null;
  contractNo: string | null;
  tenantName: string | null;
  paidOn: string | null;       // YYYY-MM-DD
  accountLast4: string | null; // آخر أربعة من حساب المكتب المرتبط بالعقد
  isEjar: boolean;             // النص يبدو رسالة منصة إيجار
};

/** رسالة منصة إيجار: «نفيدك بسداد المستأجر … مبلغ بقيمة 3,333.00 ريال للعقد رقم 20850529413 … في 13/12/26» */
export function parseEjarSms(text: string): EjarSms {
  const raw = String(text || "");
  const s = latinDigits(raw).replace(/\s+/g, " ").trim();
  const amountM = s.match(/مبلغ\s*(?:بقيمة|وقدره|قدره)?\s*:?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:ريال|ر\.?\s?س|SAR)/i)
    || s.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:ريال|ر\.?\s?س)/);
  const contractM = s.match(/(?:للعقد|العقد|عقد)\s*(?:رقم|برقم|رقمه)?\s*:?\s*(\d{6,20})/)
    || s.match(/\b(\d{10,14})\b/);
  /* الاسم بين «المستأجر» و«مبلغ» — يبقى كما كتبته إيجار (قد يبدأ بـ«علي/على») */
  const nameM = s.match(/المستأجرة?\s+(.{2,80}?)\s+(?:مبلغ|بمبلغ)/);
  const dateM = s.match(/(?:في|بتاريخ)\s*(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{2,4})/) || s.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})/);
  const lastM = s.match(/(?:المنتهي|ينتهي)\s*(?:بـ|ب)?\s*-?\s*(\d{4})/);
  return {
    amount: amountM ? parseAmount(amountM[1]) : null,
    contractNo: contractM ? contractM[1] : null,
    tenantName: nameM ? nameM[1].trim() : null,
    paidOn: dateM ? parseDmy(dateM[1]) : null,
    accountLast4: lastM ? lastM[1] : null,
    /* نص رسالة إيجار نفسه قد لا يذكر «إيجار» (الاسم في المرسل فقط): «سداد المستأجر … للعقد رقم» يكفي */
    isEjar: /(?:سداد|بسداد|دفع)\s*المستأجر/.test(s) || (/المستأجر/.test(s) && /العقد/.test(s)) || (/إيجار|ايجار|ejar/i.test(s) && /عقد/.test(s)),
  };
}

export type BankSms = {
  amount: number | null;
  receivedOn: string | null;   // YYYY-MM-DD
  fromEjar: boolean;           // المرسل منصة إيجار
  toLast4: string | null;      // حساب المكتب المستلم
  incoming: boolean;           // حوالة واردة (لا صادرة)
};

/** رسالة البنك: «حوالة واردة محلية / مبلغ SAR 3333 / مرسل من منصة ايجار / إلى 2507* / في 16/12/26 09:06» */
export function parseBankSms(text: string): BankSms {
  const s = latinDigits(String(text || "")).replace(/\s+/g, " ").trim();
  const amountM = s.match(/(?:مبلغ|المبلغ|Amount)\s*:?\s*(?:SAR|ر\.?\s?س|ريال)?\s*([\d,]+(?:\.\d{1,2})?)/i)
    || s.match(/(?:SAR|ر\.?\s?س)\s*([\d,]+(?:\.\d{1,2})?)/i)
    || s.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:SAR|ريال|ر\.?\s?س)/i);
  const dateM = s.match(/(?:في|بتاريخ|On|Date)\s*:?\s*(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{2,4})/i) || s.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})/);
  const toM = s.match(/(?:إلى|الى|To)\s*:?\s*\*?\s*(\d{4})\s*\*?/i);
  return {
    amount: amountM ? parseAmount(amountM[1]) : null,
    receivedOn: dateM ? parseDmy(dateM[1]) : null,
    fromEjar: /منصة\s*(?:إيجار|ايجار)|ejar/i.test(s),
    toLast4: toM ? toM[1] : null,
    incoming: /وارد|إيداع|ايداع|incoming|credit/i.test(s) && !/صادر|outgoing/i.test(s),
  };
}

export type PendingTransfer = { id: string; amount: number; ejar_paid_on: string; label?: string };

/** فرق الأيام بين تاريخين ISO (b − a) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}

/** حدّ «تأخّر وصولها»: إيجار تقول 5 أيام عمل، ومكتب الأولى رأى حتى 20 يومًا */
export const EJAR_LATE_DAYS = 20;
export const isOverdue = (t: { ejar_paid_on: string }, today: string) => daysBetween(t.ejar_paid_on, today) > EJAR_LATE_DAYS;

/**
 * يقترح ما ينتظر البنك ويطابق حوالة واردة:
 *  - exact: دفعات بالمبلغ نفسه تمامًا، الأقدم أولًا (المرجّح أن إيجار حوّلت الأقدم)
 *  - combos: إن لم تطابق دفعة واحدة — مجموعات (حتى 4 دفعات) مجموعها يساوي المبلغ
 * لا يُقترح ما سُدّد في إيجار بعد تاريخ وصول الحوالة، ولا ما مضى عليه أكثر من 60 يومًا قبلها.
 */
export function matchBank(bank: { amount: number; receivedOn: string | null }, pending: PendingTransfer[]): { exact: PendingTransfer[]; combos: PendingTransfer[][] } {
  const amt = Math.round(bank.amount * 100);
  const pool = pending
    .filter((p) => !bank.receivedOn || (p.ejar_paid_on <= bank.receivedOn && daysBetween(p.ejar_paid_on, bank.receivedOn) <= 60))
    .sort((a, b) => a.ejar_paid_on.localeCompare(b.ejar_paid_on) || a.id.localeCompare(b.id));
  const exact = pool.filter((p) => Math.round(p.amount * 100) === amt);
  if (exact.length) return { exact, combos: [] };
  const combos: PendingTransfer[][] = [];
  const items = pool.slice(0, 18);   // سقف للبحث
  const walk = (start: number, sum: number, pick: PendingTransfer[]) => {
    if (combos.length >= 5) return;
    if (sum === amt && pick.length >= 2) { combos.push(pick.slice()); return; }
    if (pick.length >= 4 || sum >= amt) return;
    for (let i = start; i < items.length; i++) {
      const c = Math.round(items[i].amount * 100);
      if (sum + c > amt) continue;
      pick.push(items[i]); walk(i + 1, sum + c, pick); pick.pop();
    }
  };
  walk(0, 0, []);
  return { exact: [], combos };
}
