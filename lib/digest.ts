// ============================================================
// وثيق — تنسيق رسائل تليجرام (الملخّص اليومي وتقارير البوت) — 9 ديسمبر 2026
//
// طلب عبيد: «نظام رسائل التليجرام غير مرتب وغير منظم».
// ما كان يُتعب القارئ على الجوال:
//   • كل سطر يكرّر «الاسم — شقة 101 (اسم العقار)» فيطول ويلتف على سطرين وثلاثة.
//   • الأقسام بترتيب غير ترتيب الأهمية (القريب قبل المتأخر)، وعناوين بأشكال مختلفة.
//   • لا خلاصة أعلى الرسالة: الأرقام موزّعة بين الأقسام.
//   • الملخّص بلا أزرار — «القائمة كاملة: /late» نصًّا ورابط اللوحة خامًا.
//   • «محل محل 1» و«معرض محل 1»: كلمة نوع العقار تُلصق قبل اسم وحدة يحمل نوعه.
// الشكل الجديد: خلاصة بأربعة أرقام، ثم ما يحتاج تصرّفًا بترتيب الأهمية، مجمّعًا
// تحت اسم العقار (يُكتب مرة واحدة)، وسطر قصير لكل وحدة، وأزرار في الأسفل.
//
// دوال نقية بلا شبكة — تُختبر في tests/digest-format.js.
// ============================================================

import { unitWordFor } from "@/lib/domain";
import type { TgKeyboard } from "@/lib/telegram";

export const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const sar = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US");

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

/** «15 ديسمبر» — والسنة فقط إن خالفت سنة اليوم */
export function shortDate(iso?: string | null, todayIso?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return "—";
  const s = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] || ""}`;
  return todayIso && todayIso.slice(0, 4) !== m[1] ? `${s} ${m[1]}` : s;
}

/** «اليوم» · «غدًا» · «بعد 3 أيام» · «أمس» · «قبل 12 يومًا» — للمواعيد القريبة */
export function relDay(days: number): string {
  const d = Math.round(Number(days) || 0);
  if (d === 0) return "اليوم";
  if (d === 1) return "غدًا";
  if (d === -1) return "أمس";
  const n = Math.abs(d);
  const w = n === 2 ? "يومين" : n % 100 >= 3 && n % 100 <= 10 ? `${n} أيام` : `${n} يومًا`;
  return d > 0 ? `بعد ${w}` : `قبل ${w}`;
}

/** موعد الدفعة القادمة في سطر: «<b>غدًا</b>» · «15 ديسمبر» · «<b>استحق أمس</b>» (داخل مهلة السماح) */
export function dueWhen(days: number | null | undefined, date: string | null | undefined, todayIso: string): string {
  if (days == null) return shortDate(date, todayIso);
  if (days < 0) return `<b>استحق ${relDay(days)}</b>`;
  if (days <= 2) return `<b>${relDay(days)}</b>`;
  return shortDate(date, todayIso);
}

/** رأس الرسالة: «الأربعاء 9 ديسمبر · 18 جمادى الآخرة» — الهجري بأم القرى إن دعمه المحرّك */
export function dateLine(todayIso: string): string {
  const d = new Date(`${todayIso}T12:00:00Z`);
  const g = `${DAYS[d.getUTCDay()]} ${shortDate(todayIso)}`;
  try {
    const h = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", timeZone: "UTC" }).format(d);
    return /\d/.test(h) ? `${g} · ${h}` : g;
  } catch { return g; }
}

/** اسم الوحدة كما يقرؤه الإنسان: «شقة 101» — ولا يكرر النوع إن كان في الاسم («محل 1» لا «محل محل 1») */
export function unitText(unit: unknown, unitType?: string | null, propertyType?: string | null): string {
  const u = String(unit ?? "").trim();
  const w = unitWordFor(unitType, propertyType);
  if (!u) return w;
  /* «محل 1» · «فيلا 3» · «مكتب 2» — الاسم يبدأ بكلمة نوع فيُكتب كما هو؛ «م2» و«101» يُسبقان بالنوع */
  if (/^(شقة|شقه|محل|مكتب|فيلا|فيلة|فله|فلة|معرض|مستودع|استديو|استوديو|غرفة|غرفه|ملحق|وحدة|وحده|أرض|ارض|قطعة|دور|دوبلكس|بنتهاوس)(\s|\d|$)/.test(u)) return u;
  return `${w} ${u}`;
}

/** «خالد عبدالله الجهني» → «خالد الجهني»: الأول والأخير يكفيان لتمييزه في سطر قصير */
const ORG_WORD = /^(مكتب|مؤسسة|مؤسسه|شركة|شركه|صيدلية|صيدليه|مطعم|مغسلة|مغسله|محل|محلات|مركز|مجموعة|مجموعه|معرض|عيادة|عياده|مجمع|جمعية|جمعيه|بنك|مصنع|ورشة|ورشه|متجر|سوبرماركت|بقالة|بقاله|مقهى|كافيه|فندق)$/;
export function shortName(name: unknown): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return parts.join(" ") || "—";
  /* اسم منشأة («مكتب المستقبل للمحاماة») يُكتب كاملًا — اختصاره يُضيّع معناه */
  if (ORG_WORD.test(parts[0])) return parts.join(" ");
  /* «عبد الله» و«أبو …» تُعامل كلمة واحدة مع ما بعدها */
  const first = /^(عبد|ابو|أبو|بن)$/.test(parts[0]) && parts[1] ? `${parts[0]} ${parts[1]}` : parts[0];
  return `${first} ${parts[parts.length - 1]}`;
}

export type DigestItem = {
  prop: string;          // اسم العقار — عنوان المجموعة
  unit: string;          // جاهز من unitText
  name: string;          // اسم المستأجر (يُختصر عند العرض)
  amount?: number;       // المبلغ المطالَب به (شامل الضريبة إن وجبت)
  date?: string | null;  // ISO
  days?: number | null;  // للمواعيد: + قادم، − مضى
  note?: string;         // نص إضافي قصير جاهز (مُهرَّب)
};

/** مجموعات بحسب العقار بترتيب أول ظهور — اسم العقار يُكتب مرة واحدة */
export function groupByProp(items: DigestItem[]): [string, DigestItem[]][] {
  const m = new Map<string, DigestItem[]>();
  for (const it of items) { const k = it.prop || "عقار"; if (!m.has(k)) m.set(k, []); m.get(k)!.push(it); }
  return Array.from(m.entries());
}

/** قسم مجمّع: «🏢 العقار» ثم سطر لكل وحدة؛ وسقف للأسطر مع ذكر الباقي */
export function groupedLines(items: DigestItem[], line: (it: DigestItem) => string, cap = 12): string[] {
  const out: string[] = [];
  let shown = 0;
  for (const [prop, list] of groupByProp(items)) {
    if (shown >= cap) break;
    out.push(`🏢 <b>${esc(prop)}</b>`);
    for (const it of list) {
      if (shown >= cap) break;
      out.push(`   • ${line(it)}`);
      shown++;
    }
  }
  if (items.length > shown) out.push(`   <i>و${items.length - shown} أخرى — في التقرير بالزر أدناه</i>`);
  return out;
}

const countAr = (n: number, one: string, two: string, few: string, many = one) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;
export const contractsAr = (n: number) => countAr(n, "عقد واحد", "عقدان", "عقود", "عقدًا");
/** صيغة الجرّ بعد «على»: «على عقدين» لا «على عقدان» */
export const contractsGenAr = (n: number) => countAr(n, "عقد واحد", "عقدين", "عقود", "عقدًا");
export const paymentsAr = (n: number) => countAr(n, "دفعة واحدة", "دفعتان", "دفعات", "دفعة");
export const unitsAr = (n: number) => countAr(n, "وحدة واحدة", "وحدتان", "وحدات", "وحدة");
export const unitsGenAr = (n: number) => countAr(n, "وحدة واحدة", "وحدتين", "وحدات", "وحدة");
/** «يوم» · «يومين» · «5 أيام» · «14 يومًا» — المدة في سطر «يستحق خلال …» */
export const withinAr = (n: number) => (n === 1 ? "يوم" : n === 2 ? "يومين" : n % 100 >= 3 && n % 100 <= 10 ? `${n} أيام` : `${n} يومًا`);

export type DigestData = {
  office?: string | null;
  today: string;                                         // ISO بتوقيت الرياض
  yesterday?: { amount: number; count: number } | null;  // null = لا عقارات
  late: { count: number; total: number; fresh: DigestItem[]; sinceLast: boolean };
  dueSoon: { within: number; items: DigestItem[] };
  expiring: DigestItem[];                                 // days: + ينتهي بعد، − انتهى منذ
  tasks: { prop: string; unit?: string | null; text: string; icon: string; lateDays: number }[];
  legacyCount: number;
  litigationCount: number;
  /** (9 ديسمبر — تدقيق R2) المتأخرات السابقة على المستأجرين (carried_debt) — كانت غائبة عن الملخّص
   *  بينما صفحة العقار و/summary تعرضها؛ اختيارية حتى لا تنكسر الاستدعاءات القديمة */
  carried?: { amount: number; count: number };
  compliance: string[];   // أسطر جاهزة (مُهرَّبة)
  listings: string[];
  matches: string[];
  hoa: string[];
  hasProps: boolean;
};

/**
 * (v125) سطر الملخّص على الجوال/المتصفح — قصير (شاشة القفل) وبلا أسماء مستأجرين.
 * مثال: «متأخر 3 (12,500 ريال) · يستحق خلال 3 أيام 2 · ينتهي 1 · مهام 1».
 */
export function digestPushText(d: DigestData): { title: string; body: string; url: string; tag: string } {
  const n = (x: number) => Number(x || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const parts: string[] = [];
  if (d.late.count) parts.push(`متأخر ${n(d.late.count)} (${n(d.late.total)} ريال)`);
  if (d.dueSoon.items.length) parts.push(`يستحق قريبًا ${n(d.dueSoon.items.length)}`);
  if (d.expiring.length) parts.push(`عقود تنتهي ${n(d.expiring.length)}`);
  if (d.tasks?.length) parts.push(`مهام ${n(d.tasks.length)}`);
  if (d.hoa.length) parts.push("تنبيهات الجمعية");
  if (d.compliance.length) parts.push("التزامات المكتب");
  if (d.yesterday && d.yesterday.count) parts.unshift(`حُصّل أمس ${n(d.yesterday.amount)} ريال`);
  return { title: "☀️ ملخص اليوم — وثيق", body: parts.join(" · ") || "لا جديد اليوم", url: "/dashboard/property", tag: "digest" };
}

/** هل في الملخّص ما يستحق إرساله؟ (نفس شرط الإرسال السابق) */
export function digestHasNews(d: DigestData): boolean {
  /* (محاكاة 10 ديسمبر) المهام وحدها تكفي للإرسال — نموذج المهمة يَعِد بظهورها في تليجرام حتى تُغلق */
  return !!(d.dueSoon.items.length || d.late.count || d.expiring.length || d.compliance.length || d.listings.length || d.matches.length || d.hoa.length || (d.tasks?.length || 0));
}

/** نص الملخّص اليومي */
export function formatDigest(d: DigestData): string {
  const P: string[] = [];
  P.push(`☀️ <b>ملخّص وثيق اليومي</b>${d.office ? ` — ${esc(d.office)}` : ""}`);
  P.push(`<i>${dateLine(d.today)}</i>`);

  /* ── الخلاصة: أربعة أرقام تُقرأ في ثانيتين ── */
  if (d.hasProps) {
    const S: string[] = [];
    if (d.yesterday) S.push(d.yesterday.count
      ? `💰 تحصيل أمس: <b>${sar(d.yesterday.amount)}</b> ريال (${paymentsAr(d.yesterday.count)})`
      : `💰 تحصيل أمس: لا دفعات مسجّلة`);
    S.push(d.late.count ? `🔴 متأخر: <b>${sar(d.late.total)}</b> ريال على ${contractsGenAr(d.late.count)}` : `🟢 لا متأخرات`);
    if (d.carried && d.carried.amount > 0) S.push(`💼 متأخرات سابقة: <b>${sar(d.carried.amount)}</b> ريال على ${unitsGenAr(d.carried.count)}`);
    if (d.dueSoon.items.length) {
      const sum = d.dueSoon.items.reduce((s, x) => s + (Number(x.amount) || 0), 0);
      S.push(`🟡 يستحق خلال ${withinAr(d.dueSoon.within)}: ${paymentsAr(d.dueSoon.items.length)} · <b>${sar(sum)}</b> ريال`);
    }
    if (d.expiring.length) S.push(`📄 للتجديد أو الإخلاء: ${contractsAr(d.expiring.length)}`);
    P.push("", ...S);
  }

  const sec = (title: string, body: string[]) => { if (body.length) P.push("", "━━━━━━━━━━", title, ...body); };

  /* ── ١. تأخّر جديد: الاسم يُذكر يوم تأخّره فقط؛ القديم بالعدد في الخلاصة ── */
  if (d.late.fresh.length) sec(`🔴 <b>${d.late.sinceLast ? "تأخّر منذ آخر ملخّص" : "تأخّر اليوم"}</b> (${d.late.fresh.length})`,
    groupedLines(d.late.fresh, (x) => `${esc(x.unit)} — ${esc(shortName(x.name))} · <b>${sar(x.amount || 0)}</b>`));

  /* ── ٢. يستحق قريبًا بالأقرب ── */
  if (d.dueSoon.items.length) {
    const items = [...d.dueSoon.items].sort((a, b) => (a.days ?? 99) - (b.days ?? 99));
    sec(`🟡 <b>يستحق قريبًا</b> (${items.length})`,
      groupedLines(items, (x) => `${esc(x.unit)} — ${esc(shortName(x.name))} · <b>${sar(x.amount || 0)}</b> · ${dueWhen(x.days, x.date, d.today)}`));
  }

  /* ── ٣. العقود: المنتهية أولًا ثم الأقرب ── */
  if (d.expiring.length) {
    const items = [...d.expiring].sort((a, b) => (a.days ?? 0) - (b.days ?? 0));
    sec(`📄 <b>عقود تنتهي — جدّد أو سجّل الإخلاء</b> (${items.length})`,
      groupedLines(items, (x) => `${esc(x.unit)} — ${esc(shortName(x.name))} · ${(x.days ?? 0) < 0
        ? `<b>انتهى ${relDay(x.days ?? 0)}</b>` : (x.days ?? 0) <= 2 ? `<b>ينتهي ${relDay(x.days ?? 0)}</b>` : `ينتهي ${shortDate(x.date, d.today)}`}`));
  }

  /* ── ٤. مهام العقارات المستحقة ── */
  if (d.tasks.length) {
    const T = d.tasks.slice(0, 10).map((t) => `• ${t.icon} <b>${esc(t.prop)}</b>${t.unit ? ` · ${esc(t.unit)}` : ""} — ${esc(t.text.slice(0, 70))}${t.lateDays > 0 ? ` <i>(متأخرة منذ ${relDay(-t.lateDays).replace("قبل ", "")})</i>` : ""}`);
    if (d.tasks.length > 10) T.push(`<i>و${d.tasks.length - 10} أخرى في اللوحة</i>`);
    sec(`🔧 <b>مهام اليوم</b> (${d.tasks.length})`, T);
  }

  /* ── ٥. المكتب: التزامات ومعروضات وطلبات ── */
  const office = [...d.compliance.slice(0, 8), ...d.listings, ...d.matches];
  if (office.length) sec(`🗂️ <b>المكتب</b>`, office.map((l) => (/^[•⚖️📋⚠️🔎🪪📢🏷️]/u.test(l) ? l : `• ${l}`)));

  if (d.hoa.length) sec(d.hoa[0], d.hoa.slice(1));

  /* ── ثوابت بسطر واحد — لا تُكرَّر بالأسماء كل صباح ── */
  const quiet: string[] = [];
  if (d.litigationCount) quiet.push(`⚖️ في التنفيذ القضائي: ${contractsAr(d.litigationCount)} (لا تُرسل لهم تذكيرات)`);
  if (d.legacyCount) quiet.push(`💼 ديون على مستأجرين سابقين: ${d.legacyCount} — «المتأخرات السابقة» في اللوحة`);
  if (quiet.length) P.push("", ...quiet.map((q) => `<i>${q}</i>`));

  return P.join("\n");
}

/** أزرار الملخّص: التقارير التي كانت أوامر نصية + اللوحة */
export function digestButtons(hasProps: boolean): TgKeyboard {
  const dash = hasProps ? "https://app.watheqapp.com/dashboard/property" : "https://app.watheqapp.com/dashboard/association";
  return [
    /* «new:» تفتح التقرير في رسالة جديدة ويبقى الملخّص كما هو (webhook) */
    [{ text: "⚠️ المتأخرات", callback_data: "new:late" }, { text: "📅 القريبة", callback_data: "new:today" }],
    [{ text: "📋 حالة العقود", callback_data: "new:status" }, { text: "🔗 افتح وثيق", url: dash }],
  ];
}
