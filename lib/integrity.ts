// ============================================================
// وثيق — فحص سلامة البيانات
//
// لماذا هذا الملف موجود:
// أغلب شكاوى المكاتب لم تكن أعطالًا برمجية بل بيانات معطوبة لا يراها أحد —
// وحدة مؤجّرة بلا تاريخ بداية تظهر «منتظمة» وهي خارج كل حساب، وعقد هجري
// مسجّل بتقويم ميلادي تنزاح استحقاقاته أيامًا، ووحدة مكرّرة تنقسم دفعاتها.
// الاختبارات تفحص المنطق على بيانات مثالية؛ هذا يفحص بيانات المكتب نفسها.
//
// دوال نقية بلا شبكة: تُستدعى من الصفحة وتُختبر مباشرة.
// ============================================================

import { contractState, isVacant, unitVatApplies, splitVat, firstDueGap, strictDate, isValidFreq, type Frequency } from "./contracts";
import { termRentPaidOf } from "./documents";
import { contractRemaining } from "./contract-state";

export type Severity = "critical" | "warn" | "info";

export type Group = {
  key: string;
  severity: Severity;
  title: string;
  why: string;
  fix: string;
  items: Finding[];
};

export type Finding = {
  id: string;
  severity: Severity;
  title: string;
  why: string;              // لماذا يهمّ — بأثره لا بوصفه
  fix: string;              // ما يفعله المستخدم
  propertyId?: string;
  propertyName?: string;
  unit?: string | null;
  tenantId?: string;
  tenantName?: string | null;
  /** أرقام هذه الوحدة بالتحديد — تُعرض تحت اسمها حين تتجمّع الملاحظة لعدة وحدات */
  detail?: string;
};

type T = any; type P = any;

const num = (v: any) => Number(v) || 0;
const isRealDate = (s?: string | null) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};
const yearOf = (s?: string | null) => Number(String(s || "").slice(0, 4)) || 0;

/** تحويل تاريخ ميلادي إلى هجري للمقارنة — لكشف العقد الهجري المسجّل ميلاديًّا */
const H_FMT = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" })
  : null;
function hijriDay(iso: string): number | null {
  if (!H_FMT) return null;
  try {
    const parts = H_FMT.formatToParts(new Date(iso + "T12:00:00Z"));
    return Number(parts.find((x) => x.type === "day")?.value) || null;
  } catch { return null; }
}

/**
 * الفحص الكامل لحساب مكتب.
 * يُرجع قائمة ملاحظات مرتّبة بالخطورة — كل واحدة تسمّي الوحدة وتقول ماذا يُفعل.
 */
/** يوم الرياض لطابع زمني (term_started_at يُخزَّن UTC) */
const riyadhDayOf = (ts: string | number | Date) => {
  const d = new Date(ts);
  return isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};

export function auditOffice(properties: P[], payments: any[] = [], expenses: any[] = [],
  /** (جولة 4) أرشيف المستأجرين السابقين — لتمييز «إعادة التأجير» عن «التجديد المبكر» */
  past: any[] = []): Finding[] {
  const out: Finding[] = [];
  const push = (f: Omit<Finding, "id">) => out.push({ id: `${f.propertyId || ""}:${f.tenantId || ""}:${f.title}`, ...f });

  const propById: Record<string, P> = {};
  properties.forEach((p) => { propById[p.id] = p; });

  for (const p of properties) {
    const tenants: T[] = Array.isArray(p.tenants) ? p.tenants : [];
    const W = { graceDays: num(p.grace_days), soonDays: num(p.soon_days) || 10, imminentDays: num(p.imminent_days) || 5, expiringDays: num(p.expiring_days) || 60 };

    // ── على مستوى العقار ──
    if (!String(p.name || "").trim()) {
      push({ severity: "warn", title: "عقار بلا اسم", propertyId: p.id, propertyName: p.name,
        why: "يظهر فارغًا في كل الكشوف والقوائم.", fix: "افتح إعدادات العقار وأضف الاسم." });
    }
    if (p.vat_enabled && !(num(p.vat_rate) > 0)) {
      push({ severity: "warn", title: "الضريبة مفعّلة بنسبة صفر", propertyId: p.id, propertyName: p.name,
        why: "الفواتير ستخرج بلا ضريبة رغم تفعيلها.", fix: "حدّد نسبة الضريبة في إعدادات العقار (15% غالبًا)." });
    }
    if (num(p.mgmt_fee_pct) > 30) {
      push({ severity: "warn", title: `أتعاب إدارة مرتفعة (${p.mgmt_fee_pct}%)`, propertyId: p.id, propertyName: p.name,
        why: "تُخصم من صافي المالك في كل تقرير. أتعاب الإدارة في السوق 2.5–15% عادةً، وما فوق 30% يكاد يكون خطأ إدخال (من كتب «100» يقصد ريالات لا نسبة).", fix: "راجع النسبة في إعدادات العقار." });
    }

    // ── تكرار أرقام الوحدات المؤجّرة ──
    const seen: Record<string, T> = {};
    for (const t of tenants) {
      const u = String(t.unit || "").trim();
      if (!u || isVacant(t)) continue;
      if (seen[u]) {
        /* ملاحظة واحدة للطرفين لا اثنتان: التكرار حالة واحدة لا حالتان */
        push({ severity: "critical", title: `رقم الوحدة ${u} مكرّر`, propertyId: p.id, propertyName: p.name, unit: u,
          tenantId: t.id, tenantName: `${seen[u].name} و${t.name}`,
          why: `وحدتان مؤجّرتان بالرقم نفسه («${seen[u].name}» و«${t.name}») — الدفعات تنقسم بينهما والتقارير تُضاعف الإيجار.`,
          fix: "سجّل إخلاء المستأجر السابق، أو صحّح رقم إحدى الوحدتين." });
      } else seen[u] = t;
    }

    // ── على مستوى الوحدة ──
    for (const t of tenants) {
      const vac = isVacant(t);
      const st = contractState(t, W);
      const base = { propertyId: p.id, propertyName: p.name, unit: t.unit, tenantId: t.id, tenantName: t.name };
      /* تاريخ بداية فاسد يولّد ملاحظات تابعة مضلّلة («عقد منتهٍ منذ 211,288 يومًا»).
         نُبلّغ عن السبب الجذري وحده، ونصمت عمّا اشتُقّ منه. */
      const badStart = !!t.contract_start &&
        (!isRealDate(String(t.contract_start).slice(0, 10)) || yearOf(t.contract_start) < 1900 || yearOf(t.contract_start) > 2100);

      if (!vac && !t.contract_start) {
        push({ severity: "critical", title: "وحدة مؤجّرة بلا تاريخ بداية عقد", ...base,
          why: "لا يستطيع النظام حساب أي استحقاق ولا نهاية عقد — الوحدة خارج المتابعة كليًّا ولا تظهر في التذكيرات.",
          fix: "افتح الوحدة وأدخل تاريخ بداية العقد من العقد الورقي." });
      }
      if (t.contract_start && !isRealDate(String(t.contract_start).slice(0, 10))) {
        push({ severity: "critical", title: `تاريخ بداية غير صحيح: ${t.contract_start}`, ...base,
          why: "تاريخ لا وجود له يفسد كل الاستحقاقات المحسوبة منه.", fix: "أعد إدخال تاريخ البداية." });
      }
      const y = yearOf(t.contract_start);
      if (y && (y < 1900 || y > 2100)) {
        push({ severity: "critical", title: `سنة بداية العقد غير معقولة (${y})`, ...base,
          why: y < 1900 ? "يبدو تاريخًا هجريًّا حُفظ في خانة ميلادية — كل الحسابات ستكون خاطئة." : "سنة بعيدة في المستقبل.",
          fix: "افتح الوحدة، اضغط «هجري» فوق خانة التاريخ، وأدخل التاريخ الصحيح." });
      }

      // العقد الهجري المسجّل بتقويم ميلادي — أشيع خطأ صامت
      if (!vac && !badStart && t.contract_start && String(t.calendar || "gregorian") !== "hijri") {
        const hd = hijriDay(String(t.contract_start).slice(0, 10));
        /* يوم هجري «مستدير» (1 أو 15) مع عقد مكتوب بالهجري غالبًا — إلا إن كان اليوم الميلادي
           مستديرًا أيضًا: (5 ديسمبر 2026 — محاكاة ٥٠ مكتبًا) 225 من 408 عقود ميلادية حقيقية تبدأ
           يوم 1 أو 15 ميلادي؛ والتنبيه كان يصيب 30 منها، تسعة تبدأ 1 يونيو (15 ذو الحجة) — ميلادية بلا شك. */
        const gd = Number(String(t.contract_start).slice(8, 10));
        if ((hd === 1 || hd === 15) && gd !== 1 && gd !== 15) {
          push({ severity: "warn", title: "قد يكون العقد هجريًّا والتقويم ميلادي", ...base,
            why: "بداية العقد تقع على يوم هجري مستدير (1 أو 15) بينما الأقساط تُحسب بأشهر ميلادية — ينزاح الاستحقاق نحو 11 يومًا كل سنة.",
            fix: "إن كان عقدك مكتوبًا بالهجري، غيّر «تُحسب الأقساط بالتقويم» إلى هجري." });
        }
      }

      if (!vac && !t.covered_by && !(num(t.rent_amount) > 0)) {
        push({ severity: "critical", title: "وحدة مؤجّرة بإيجار صفر", ...base,
          why: "لا تُحتسب لها مستحقات ولا تدخل في الدخل المتوقع — تبدو منتظمة وهي غائبة عن الحساب.",
          fix: "أدخل دفعة الإيجار الواحدة (لا الإيجار السنوي)." });
      }
      if (num(t.rent_amount) < 0) {
        push({ severity: "critical", title: "إيجار سالب", ...base,
          why: "يقلب كل الحسابات المبنية عليه.", fix: "صحّح دفعة الإيجار." });
      }
      if (t.payment_frequency && !isValidFreq(String(t.payment_frequency))) {
        push({ severity: "warn", title: `دورة سداد غير معروفة: ${t.payment_frequency}`, ...base,
          why: "يُستعمل «شهري» افتراضًا — وقد لا يطابق عقدك فتخرج الاستحقاقات خاطئة.",
          fix: "اختر دورة السداد الصحيحة من بطاقة الوحدة." });
      }
      if (t.calendar && !["hijri", "gregorian"].includes(String(t.calendar))) {
        push({ severity: "warn", title: `تقويم غير معروف: ${t.calendar}`, ...base,
          why: "تُحسب الأقساط بالميلادي افتراضًا — وإن كان عقدك هجريًّا انزاحت المواعيد.",
          fix: "حدّد التقويم (هجري أو ميلادي) في بطاقة الوحدة." });
      }
      if (num(t.paid_periods) < 0) {
        push({ severity: "critical", title: "عدد الدفعات المسدَّدة سالب", ...base,
          why: "رقم مستحيل يفسد حساب المتأخرات.", fix: "صحّح «الدفعات المسدَّدة» في بطاقة الوحدة." });
      }
      if (!vac && !(num(t.contract_periods) > 0)) {
        push({ severity: "warn", title: "عدد الدفعات غير محدّد", ...base,
          why: "يُستعمل الافتراضي (سنة) وقد لا يطابق مدة عقدك الحقيقية.",
          fix: "حدّد مدة العقد في بطاقة الوحدة." });
      }
      if (num(t.paid_periods) > num(t.contract_periods) && num(t.contract_periods) > 0) {
        push({ severity: "warn", title: `مسدَّد ${t.paid_periods} من ${t.contract_periods} دفعة`, ...base,
          why: "المسدَّد أكثر من مدة العقد — إمّا سداد مقدَّم لمدة قادمة أو خطأ إدخال.",
          fix: "إن كان سدادًا لمدة جديدة فجدّد العقد؛ وإلا صحّح عدد الدفعات المسدَّدة." });
      }
      if (num(t.partial_amount) > num(t.rent_amount) && num(t.rent_amount) > 0) {
        push({ severity: "warn", title: "سداد جزئي أكبر من دفعة كاملة", ...base,
          why: "يُفترض أن يتحوّل إلى دفعة مكتملة — الرقم الحالي مضلّل.",
          fix: "افتح سجل المدفوعات وتحقّق من آخر دفعة." });
      }
      if (!vac && t.first_due && t.contract_start && String(t.first_due) < String(t.contract_start)) {
        push({ severity: "warn", title: "أول استحقاق قبل بداية العقد", ...base,
          why: "جدول الدفعات سيبدأ قبل سريان العقد.", fix: "امسح «أول استحقاق» أو صحّحه." });
      }
      /* (30 سبتمبر 2026) أول استحقاق بعد البداية بيوم يختلف أو بأشهر: وُجد عند مكتبين
         لمستأجرين يدفعون يوم بداية العقد (١٢←٢٣، ٣ أغسطس ← ٢٥ يونيو التالي). */
      const dg = !vac ? firstDueGap(t.contract_start, t.first_due) : null;
      if (dg && dg.days > 0 && (dg.months >= 2 || dg.dueDay !== dg.startDay)) {
        push({ severity: dg.months >= 2 ? "warn" : "info",
          title: dg.months >= 2 ? `أول استحقاق بعد ${dg.months} شهرًا من بداية العقد` : `يوم الدفع ${dg.dueDay} لا يوم بداية العقد ${dg.startDay}`, ...base,
          why: "«أول استحقاق» يحدّد يوم الدفع الشهري وبداية الجدول. إن كان المستأجر يدفع يوم بداية العقد فالمتأخرات والتنبيهات تُحسب على يوم خاطئ.",
          fix: "تأكّد من المستأجر: إن كان يدفع يوم بداية العقد فامسح «أول استحقاق» من «تعديل البيانات»." });
      }
      /* (30 سبتمبر 2026) تاريخ إخلاء غير مقروء (15/07/2026) كان يجعل دين السابق صفرًا بصمت */
      if (vac && t.move_out_date && !strictDate(t.move_out_date)) {
        push({ severity: "warn", title: "تاريخ إخلاء غير صالح", ...base,
          why: "لا يُحسب دين المستأجر السابق بدقة، وإعادة التأجير متوقفة حتى يُصحَّح.",
          fix: "افتح «تعديل البيانات» واكتب تاريخ الإخلاء من التقويم." });
      }
      /* شاغرة سُجّلت ابتداءً (بلا عقد سابق) لا تحتاج تاريخ إخلاء —
         لم يُخلِها أحد. الشكوى تخصّ من كان لها عقد وأُخليت. */
      if (vac && !t.move_out_date && t.contract_start) {
        push({ severity: "info", title: "وحدة شاغرة بلا تاريخ إخلاء", ...base,
          why: "لا تُحسب مدة الشغور ولا تتوقف المتأخرات في تاريخها الصحيح.",
          fix: "أدخل تاريخ الإخلاء من بطاقة الوحدة." });
      }
      if (!vac && !badStart && st.incomplete === false && st.endDate && st.daysToEnd !== null && st.daysToEnd < -60 && !t.litigation) {
        push({ severity: "warn", title: `عقد منتهٍ منذ ${Math.abs(st.daysToEnd)} يومًا`, ...base,
          why: "الوحدة ما زالت مؤجّرة في النظام بعقد انتهى — لا تُحتسب لها دفعات جديدة.",
          fix: "جدّد العقد، أو سجّل الإخلاء إن غادر المستأجر." });
      }
      if (!vac && t.phone && !/^0?5\d{8}$/.test(String(t.phone).replace(/\D/g, "").replace(/^966/, "0"))) {
        push({ severity: "info", title: "رقم جوال غير صالح", ...base,
          why: "تذكير واتساب لن يصل هذا المستأجر.", fix: "صحّح الرقم (يبدأ بـ05 وطوله 10 أرقام)." });
      }
      if (num(t.carried_debt) > 0 && vac) {
        push({ severity: "info", title: `متأخرات سابقة ${Math.round(num(t.carried_debt)).toLocaleString("en-US")} على وحدة شاغرة`, ...base,
          why: "دين على مستأجر سابق ما زال مفتوحًا — يحتاج متابعة أو شطبًا بقرار.",
          fix: "تابع التحصيل، أو صفّر المتأخرات السابقة من بطاقة الوحدة إن سُوّيت." });
      }
      // الضريبة على وحدة سكنية
      if (p.vat_enabled && t.vat_mode === "on" && ["apartment", "studio", "annex", "room"].includes(String(t.unit_type))) {
        push({ severity: "warn", title: "ضريبة مفروضة على وحدة سكنية", ...base,
          why: "الإيجار السكني معفى من ضريبة القيمة المضافة — الفاتورة ستطالب بمبلغ لا يُستحق.",
          fix: "غيّر «الضريبة» في بطاقة الوحدة إلى «تلقائي» أو «معفاة»." });
      }
    }
  }

  // ── الدفعات والمصروفات اليتيمة ──
  const tenantIds = new Set(properties.flatMap((p) => (p.tenants || []).map((t: T) => t.id)));
  const propIds = new Set(properties.map((p) => p.id));
  const orphanPays = (payments || []).filter((x) => x.tenant_id && !tenantIds.has(x.tenant_id)).length;
  /**
   * دفعات مسجّلة لا يعكسها «المسدَّد» (شكوى مكتب: «دافع ويطلع ما دافع»).
   *
   * تسجيل الدفعة يرفع العدّاد تلقائيًّا؛ فإن كان إيجار المدة الحالية المسجَّل أكبر
   * مما يعكسه العدّاد، فشيء أعاده بعد التسجيل — غالبًا «مسدَّد حتى» عُدّل يدويًّا.
   * فتقول المستندات «دفع» (تقرأ سجل الدفعات) وتقول الوحدة «لم يدفع» (تقرأ العدّاد)،
   * وكلاهما «صحيح» من مصدره. الاتجاه المعاكس طبيعي (رصيد افتتاحي بلا دفعات).
   * الدالة نفسها التي تبني ملاحظة الرصيد الافتتاحي في التقارير.
   */
  const allT = properties.flatMap((p) => (p.tenants || []).map((t: any) => ({ t, p })));
  const trp = termRentPaidOf(allT.map(({ t }) => t), payments || []);
  for (const { t, p } of allT) {
    if (isVacant(t) || !trp[t.id]) continue;
    const rent = num(t.rent_amount);
    const v = { enabled: !!p.vat_enabled && unitVatApplies(t, p), rate: num(p.vat_rate) || 15, inclusive: p.vat_inclusive !== false };
    const inst = v.enabled ? splitVat(rent, v).total : rent;
    const reflected = num(t.paid_periods) * inst + num(t.partial_amount);
    if (trp[t.id] > reflected + Math.max(1, inst * 0.01)) {
      push({ severity: "critical", title: "دفعات مسجّلة لا يعكسها «المسدَّد»", propertyId: p.id, propertyName: p.name, unit: t.unit, tenantId: t.id, tenantName: t.name,
        why: "المستندات تُظهر المستأجر دافعًا والوحدة تُظهره غير دافع — فيختلف كشفه عن المتأخر في لوحتك.",
        detail: `سُجّل ${Math.round(trp[t.id]).toLocaleString("en-US")} ريال إيجارًا في مدة هذا العقد، و«المسدَّد» ${num(t.paid_periods)} دفعة (${Math.round(reflected).toLocaleString("en-US")}). `
          + `فتُظهره المستندات دافعًا وتُظهره الوحدة غير دافع — غالبًا عُدّل «مسدَّد حتى» بعد تسجيل الدفعة.`,
        fix: "افتح الوحدة ← «تعديل البيانات» ← «مسدَّد حتى»: اختر آخر دفعة سُدّدت فعلًا. وإن كانت الدفعة خطأً فاعكسها من «سجل المدفوعات»." });
    }
  }

  /* ── (جولة 4) حادثة «التميز»: 16,599 مسجَّلة على عقد 10,000، وتجديد بعد ستة أسابيع ── */
  for (const { t, p } of allT) {
    if (isVacant(t) || !(num(t.rent_amount) > 0)) continue;
    const base = { propertyId: p.id, propertyName: p.name, unit: t.unit, tenantId: t.id, tenantName: t.name };
    const v = { enabled: !!p.vat_enabled && unitVatApplies(t, p), rate: num(p.vat_rate) || 15, inclusive: p.vat_inclusive !== false };
    const rem = contractRemaining(t, v);
    /* قيمة المدة بوحدة التسجيل، وشاملةً الضريبة المضافة إن وُجدت (سجل الدفعات قد يكون بأيٍّ منهما) */
    const totalMax = v.enabled && !v.inclusive ? splitVat(rem.total, v).total : rem.total;
    const byCounter = rem.paid, byLedger = num(trp[t.id]);
    const tol = Math.max(1, rem.total * 0.001);
    if (byCounter > rem.total + tol || byLedger > totalMax + tol) {
      const paidShown = Math.max(byCounter, byLedger);
      push({ severity: "warn", title: "المدفوع أكثر من قيمة العقد", ...base,
        why: "المسجَّل على مدة العقد الحالية أكبر من قيمتها كاملة — غالبًا دفعة أُدخلت بمبلغ خاطئ أو مرتين، فيتضخّم المحصَّل ويظهر المستأجر مسدِّدًا مقدَّمًا.",
        detail: `سُجّل ${Math.round(paidShown).toLocaleString("en-US")} ريال على مدة قيمتها ${Math.round(rem.total).toLocaleString("en-US")} (${rem.periods} × ${Math.round(num(t.rent_amount)).toLocaleString("en-US")}) — زيادة ${Math.round(paidShown - rem.total).toLocaleString("en-US")}.`,
        fix: "افتح «سجل المدفوعات» للوحدة واعكس الدفعة الخاطئة ثم سجّلها بمبلغها الصحيح." });
    }
    const ts = String(t.term_started_at || "");
    const startDay = String(t.contract_start || "").slice(0, 10);
    /* استثناءات (F4) — يوم الرياض لا UTC:
       • إعادة تأجير: أُرشف سابقٌ لهذه الوحدة يوم بدء المدة ±3 أيام (شاغرة ← مؤجّرة، لا تجديد)
       • عقد جديد يبدأ مستقبلًا: الصفّ نفسه أُنشئ يوم بدء المدة ±3 أيام (مستأجر لم يسكن بعد).
       لا نستثني كل بداية مستقبلية: بعد التجديد المبكر تكون «بداية العقد» في المستقبل حتمًا
       (نهاية المدة السابقة) — وهي الحالة المطلوب كشفها. */
    const tsDay = ts && !/infinity/i.test(ts) ? riyadhDayOf(ts) : "";
    const near3 = (x: any) => !!x && !!tsDay && Math.abs((new Date(riyadhDayOf(x)).getTime() - new Date(tsDay).getTime()) / 86400000) <= 3;
    const relet = !!tsDay && (past || []).some((x: any) => String(x.unit_row_id || "") === String(t.id) && near3(x.archived_at));
    const newFuture = !!tsDay && startDay > riyadhDayOf(Date.now()) && near3(t.created_at);
    if (tsDay && isRealDate(startDay) && !relet && !newFuture) {
      const early = (new Date(startDay).getTime() - new Date(tsDay).getTime()) / 86400000;
      /* بعد التجديد تكون «بداية العقد» نهاية المدة السابقة؛ الفرق بينها ويوم الضغط = كم سبق التجديد نهايتها */
      if (early > 30) {
        push({ severity: "warn", title: "تجديد مبكر", ...base,
          why: "جُدّد العقد قبل نهاية مدته السابقة بأكثر من 30 يومًا — التجديد يصفّر عدّاد الدفعات وينقل ما سُجّل قبله إلى «العقد السابق»، وقد يكون المقصود تعديل البيانات.",
        detail: `جُدّد يوم ${tsDay} والمدة السابقة تنتهي ${String(t.contract_start).slice(0, 10)} — قبلها بـ${Math.round(early)} يومًا.`,
          fix: "إن كان المقصود تعديل بيانات العقد لا تجديده: راجع «مسدَّد حتى» ومدة العقد من «تعديل البيانات»، وتأكّد أن الدفعات لم تُحسب على المدة السابقة." });
      }
    }
  }

  if (orphanPays) {
    push({ severity: "warn", title: `${orphanPays} دفعة لوحدات محذوفة`,
      why: "مبالغ مسجّلة لا تظهر في أي كشف وحدة — تختلّ بها المطابقة مع البنك.",
      fix: "راجعها في سجل العمليات." });
  }
  const orphanExp = (expenses || []).filter((x) => x.property_id && !propIds.has(x.property_id)).length;
  if (orphanExp) {
    push({ severity: "warn", title: `${orphanExp} مصروف لعقارات محذوفة`,
      why: "لا يظهر في تقرير أي مالك رغم خروجه من الصندوق.", fix: "راجعها في المصروفات." });
  }

  const rank: Record<Severity, number> = { critical: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || String(a.propertyName).localeCompare(String(b.propertyName), "ar"));
}

export const SEV_META: Record<Severity, { label: string; icon: string; cls: string }> = {
  critical: { label: "يحتاج إصلاحًا الآن", icon: "🔴", cls: "bg-[#FBE9E7] text-[#a5322c] border-[#F5C6C2]" },
  warn:     { label: "يستحق المراجعة",    icon: "🟡", cls: "bg-[#FDF6E3] text-[#7a5c12] border-[#EAD9A8]" },
  info:     { label: "معلومة",            icon: "🔵", cls: "bg-[#EEF4FB] text-[#2B5C8A] border-[#CFE0F0]" },
};


/**
 * تجميع الملاحظات المتكررة.
 *
 * مكتب بمئتي عقار أنتج 926 ملاحظة، منها 733 من نوع واحد — قائمة بهذا الطول
 * لا تُقرأ فتُهمَل كلها. الأنفع: «733 عقدًا منتهيًا» سطرًا واحدًا يُفتح عند
 * الحاجة. القاعدة: نجمع بالنوع لا بالوحدة، ونرتّب بالخطورة ثم بالعدد.
 */
export function groupFindings(findings: Finding[]): Group[] {
  const map = new Map<string, Group>();
  for (const f of findings) {
    // نُجرّد الأرقام من العنوان ليتجمّع «منتهٍ منذ 30 يومًا» مع «منذ 90»
    const key = `${f.severity}:${f.title.replace(/[\d,]+/g, "#")}`;
    const g = map.get(key);
    if (g) g.items.push(f);
    else map.set(key, { key, severity: f.severity, title: f.title.replace(/[\d,]+/g, "#"), why: f.why, fix: f.fix, items: [f] });
  }
  const rank: Record<Severity, number> = { critical: 0, warn: 1, info: 2 };
  return [...map.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || b.items.length - a.items.length);
}

/**
 * ديون مستأجرين سابقين أُرشفت أقل من المستحق.
 *
 * إعادات التأجير قبل إصلاحات 22 سبتمبر: «إلغاء = سُوّي» كان يؤرشف الدين بصفر
 * بلا أثر، ومهلة السماح كانت تُسقط قسطًا حلّ قبل الخروج. الأرشيف يحفظ نسخة
 * صفّ المستأجر لحظة خروجه — فيُعاد حساب دينه منها بالحساب المصحَّح.
 * لا يُبلَّغ إلا عن نقص (المسجَّل أقل من المستحق)؛ الزيادة تأتي من عكس دفعة
 * بعد خروجه، وهي صحيحة.
 */
export type PastDebtGap = { id: string; name: string; unit: string | null; propertyId: string;
  recorded: number; expected: number; paid: number; status: string };
export function pastDebtGaps(past: any[]): PastDebtGap[] {
  const out: PastDebtGap[] = [];
  for (const a of past || []) {
    const snap = a?.snapshot;
    if (!snap || a.legacy || !snap.contract_start || !snap.move_out_date) continue;
    const t = { ...snap, status: "vacated", rent_amount: Number(snap.rent_amount) || 0,
      partial_amount: Number(snap.partial_amount) || 0, carried_debt: Number(snap.carried_debt) || 0 };
    const st = contractState(t as any, { graceDays: 0 });
    const expected = Math.round(((st.legacyArrears || 0) + Math.max(0, t.carried_debt)) * 100) / 100;
    const recorded = Number(a.debt_amount) || 0;
    if (expected > recorded + 0.99) out.push({ id: a.id, name: a.name, unit: a.unit ?? null, propertyId: a.property_id,
      recorded, expected, paid: Number(a.debt_paid) || 0, status: String(a.debt_status || "") });
  }
  return out;
}

/**
 * عقود بدايتها بعد اليوم ولا دفعات مسدَّدة.
 *
 * في بيانات المكاتب الحقيقية: 25 من 216 عقدًا (11%)، 24 منها لمكتب واحد
 * يُدخل بياناته — «موعد الدفعة القادمة» في خانة «بداية العقد». لا تصحيح آلي:
 * البداية الحقيقية لا يعرفها إلا المكتب. والعقد الجديد فعلًا يختفي من القائمة
 * يوم بدايته من تلقاء نفسه.
 */
export type FutureStart = { tenantId: string; propertyId: string; propertyName: string; unit: string | null; name: string | null; start: string };
export function futureStartUnits(properties: any[], todayISO: string): FutureStart[] {
  const out: FutureStart[] = [];
  for (const p of properties || []) for (const t of p.tenants || []) {
    const start = String(t.contract_start || "").slice(0, 10);
    if (!start || start <= todayISO || isVacant(t)) continue;
    if ((Number(t.paid_periods) || 0) > 0 || (Number(t.partial_amount) || 0) > 0) continue;
    out.push({ tenantId: t.id, propertyId: p.id, propertyName: p.name, unit: t.unit ?? null, name: t.name ?? null, start });
  }
  return out.sort((a, b) => a.propertyName.localeCompare(b.propertyName, "ar") || String(a.unit).localeCompare(String(b.unit), "ar", { numeric: true }));
}

/** عنوان المجموعة بلا أرقام: كان «مسدَّد … من … دفعة» و«عقد منتهٍ منذ … يومًا» — جملة ناقصة لا يفهمها أحد (29 ديسمبر 2026) */
export function groupTitle(t: string): string {
  if (!t.includes("#")) return t;
  const known: [RegExp, string][] = [[/^مسدَّد #/, "المسدَّد أكثر من دفعات العقد"], [/^عقد منتهٍ منذ/, "عقد منتهٍ والمستأجر ما زال مسجَّلًا"], [/^رقم الوحدة # مكرّر/, "رقم وحدة مكرّر"],
    [/^أول استحقاق بعد #/, "أول استحقاق بعيد عن بداية العقد"], [/^يوم الدفع #/, "يوم الدفع غير يوم بداية العقد"], [/^متأخرات سابقة #/, "متأخرات سابقة على وحدة شاغرة"]];
  return known.find(([re]) => re.test(t))?.[1] || t.replace(/\s*[(:]\s*#[^)]*\)?\s*$/, "").replace(/#/g, "").replace(/\s+/g, " ").trim();
}
