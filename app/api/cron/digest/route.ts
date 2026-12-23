import { NextResponse } from "next/server";
import { effectiveVatProperty } from "@/lib/contracts";
import { allExpired } from "@/lib/entitlements";
import * as Sentry from "@sentry/nextjs";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { sendTelegram, tgSend } from "@/lib/telegram";
import { pushConfigured, pushToOffice } from "@/lib/push";
import { digestPushText } from "@/lib/digest";
import { formatDigest, digestButtons, digestHasNews, unitText, type DigestData, type DigestItem } from "@/lib/digest";
import { statusWindows, renewalDue } from "@/lib/contract-state";
import { contractState, withVat, nextInstallmentDue } from "@/lib/contracts";
import { complianceDigestLines, type ComplianceItem } from "@/lib/compliance";
import { listingsDigestLines, type Listing } from "@/lib/listings";
import { requestsDigestLines, type SeekerRequest } from "@/lib/requests";
import { complianceState } from "@/lib/compliance";
import { arDate } from "@/lib/documents";
import { daysAr } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { tgClip } from "@/lib/reports";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { buildMonthlyReview, previousMonth, reviewNudgeText, snoozeMap } from "@/lib/monthly-review";

/** تليجرام يقرأ الرسالة كـHTML: اسم فيه < أو & يُسقط الرسالة كلها للحساب. نهرّب النصوص الحرة */
/** يوم الرياض — نفس أساس بقية النظام */
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const esc = (v: any) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const sar = (n: number) => (Number(n) || 0).toLocaleString("en-US");

/** نافذة تنبيه شهادة الجمعية — نفس عتبة شريط اللوحة (60 يومًا) */
const CERT_DAYS = 60;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

/**
 * الملخّص الإداري اليومي — يُرسل للمالك عبر تليجرام.
 * يُستدعى من Vercel Cron يوميًّا. محمي بـ CRON_SECRET.
 */
export async function GET(req: Request) {
  // 🔒 إغلاق افتراضي: غياب السر يمنع التشغيل، لا يفتحه.
  // النسخة السابقة كانت تتخطى الفحص كليًّا إن لم يُضبط CRON_SECRET،
  // فيستطيع أي شخص استدعاء المسار وإطلاق موجة رسائل تليجرام لكل المستخدمين.
  const auth = req.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "غير مصرّح" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "إعدادات ناقصة" }, { status: 500 });

  const db = createAdmin(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });

  /* استحقاق الشهر الجديد لجمعيات الملاك (schema-v60) قبل قراءة الأرقام —
     لا يتكرر لنفس الشهر، ولا يمسّ جمعية لم يفعّل صاحبها الاستحقاق التلقائي. */
  try {
    const { error: accErr } = await db.rpc("watheq_hoa_accrue_all");
    if (accErr && !/Could not find|does not exist/.test(accErr.message)) Sentry.captureMessage("hoa accrue: " + accErr.message);
  } catch (e) { Sentry.captureException(e); }

  /* المصروفات الشهرية المتكررة (schema-v81): راتب الحارس وعقد المصاعد… تُرحَّل
     لكل المكاتب في موعدها. قبل الترحيل لا تظهر في تقرير المالك. */
  try {
    const { error: recErr } = await db.rpc("watheq_post_recurring_all");
    if (recErr && !/Could not find|does not exist/.test(recErr.message)) Sentry.captureMessage("recurring expenses: " + recErr.message);
  } catch (e) { Sentry.captureException(e); }

  /**
   * الملخص لصاحب المكتب وحده.
   *
   * الموظف لا عقارات باسمه، فكان يستلم رسالة فارغة كل صباح لو ربط حسابه —
   * ضجيج بلا فائدة. والأهم: أرقام المكتب (المتأخرات والتحصيل) قرار صاحبه
   * أن يشاركها لا أن تُرسَل تلقائيًّا لمن ربط البوت.
   */
  const { data: staff } = await db.from("team_members").select("member_id");
  const staffIds = new Set((staff || []).map((x: any) => String(x.member_id)));

  /* (v125) مكاتب فعّل صاحبها إشعار الجوال/المتصفح — يصلها ملخّص قصير ولو لم تربط تليجرام */
  const pushOwners = new Set<string>();
  if (pushConfigured()) {
    try {
      const { data: subs } = await db.from("push_subscriptions").select("office_id, user_id").limit(5000);
      for (const x of (subs || []) as any[]) if (x.office_id && x.office_id === x.user_id) pushOwners.add(String(x.office_id));
    } catch { /* قبل v125 */ }
  }
  const { data: profilesRaw } = await db
    .from("profiles")
    /* «*» لا قائمة أعمدة: account_type وhoa_plan (v67) يحدّدان انتهاء الحساب المزدوج،
       وقائمة تذكر hoa_plan تُسقط الملخّص كله إن شُغّل الكود قبل الترحيل */
    .select("*")
    .eq("notify_enabled", true)
    .limit(5000);
  const profiles = (profilesRaw || []).filter((p: any) => p.telegram_chat_id || pushOwners.has(String(p.id)));

  let sent = 0, failed = 0;
  /**
   * كل حساب دالة مستقلة، وتُعالَج الحسابات خمسةً خمسة بالتوازي:
   * 40 مكتبًا متسلسلة (استعلام + تليجرام لكل واحد) تقترب من مهلة الستين
   * ثانية؛ بالتوازي تنتهي في ربعها. وخطأ حساب واحد لا يمسّ الباقين.
   */
  const processProfile = async (p: any): Promise<"sent" | "skip" | "failed"> => {
   try {
    if (staffIds.has(String(p.id))) return "skip";   // موظف — التنبيهات لصاحب المكتب وحده

    /* منتهي الاشتراك: أوامر البوت متوقّفة، فلا معنى لإيقاظه بملخّص لا
       يستطيع التصرّف بناءً عليه. والتجربة والسماح يبقيان عاملَين. */
    if (allExpired(p as any)) return "skip";

    /* «last_digest_at» كان يُكتب ولا يُقرأ: أي إعادة تشغيل للمهمة (محاولة
       ثانية من Vercel، أو استدعاء يدوي) تُرسل الملخّص مرتين في اليوم نفسه.
       نقارن بتاريخ الرياض لا بـ24 ساعة، حتى لا ينزاح الموعد يوميًّا. */
    const riyadhDay = (d: Date | string) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" })
        .format(typeof d === "string" ? new Date(d) : d);
    const t0 = riyadhDay(new Date());
    if (p.last_digest_at && riyadhDay(p.last_digest_at) === t0) return "skip";
    /* 30 سبتمبر 2026: «تأخّر اليوم» كان يُسمّي المتأخر فقط إن عمل الملخّص يومَ تأخّره
       بالضبط — يوم بلا إرسال (فشل تليجرام، أو لا شيء يُبلَّغ) يُسقطه للأبد. الآن:
       كل من تأخّر بعد آخر ملخّص وصل. بلا ملخّص سابق = اليوم وحده (السلوك القديم).
       وسقف 31 يومًا حتى لا يُغرق من أعاد تفعيل التنبيهات بعد انقطاع طويل. */
    const gap = p.last_digest_at ? Math.max(1, Math.min(31, dayDiff(t0, riyadhDay(p.last_digest_at)))) : 1;
    const { data: propsRaw } = await db
      .from("properties").select("*, tenants(*)").eq("user_id", p.id)
      .eq("is_demo", false)                                   // التجريبي لا يوقظ أحدًا فجرًا
      .is("archived_at", null)                                // (v117) المؤرشف لا يُبلَّغ عنه
      // مكتب بمئات الوحدات: بلا هذا الحدّ الصريح قد تُقصّ الوحدات بصمت فيخرج ملخّص ناقص
      .limit(2000, { referencedTable: "tenants" });
    /* (10 ديسمبر) الضريبة برقم ضريبي صحيح للمؤجّر فقط — كاللوحة */
    const props = propsRaw ? propsRaw.map((x: any) => effectiveVatProperty(x, p.vat_number || null)) : propsRaw;
    /* 30 سبتمبر 2026: كان يخرج هنا لكل حساب بلا عقارات — فمدير الجمعية لا يصله ملخّص
       أبدًا. المسار الآن يكمل، وقسم الجمعيات يُبنى أدناه؛ والحساب المزدوج يصله القسمان. */
    const hoa = await assocDigest(db, p.id, t0);
    if (!props?.length && !hoa.length) return "skip";

    const within = p.notify_days_before ?? 5;
    /* (9 ديسمبر 2026) بنود منظَّمة لا أسطر جاهزة — التنسيق كله في lib/digest (خلاصة، ترتيب
       بالأهمية، تجميع تحت اسم العقار، أزرار). المنطق المالي هنا كما هو حرفيًّا. */
    const dueSoon: DigestItem[] = [];
    const newLate: DigestItem[] = [];
    const expiring: DigestItem[] = [];
    let lateCount = 0, legacyCount = 0, litigationCount = 0;
    let carriedTotal = 0, carriedCount = 0;
    let totalDue = 0;

    for (const prop of (props || []) as any[]) {
      for (const t of prop.tenants || []) {
        // فترة السماح نفسها التي تعتمدها اللوحة — وإلا وصلت رسالة «متأخر» لمستأجر لوحته تقول «فترة سماح»
        const st = contractState(t, statusWindows(prop, p));
        /* المبالغ كما يُطالَب بها — شاملة الضريبة في «مضافة فوق الإيجار» (كاللوحة والكشف) */
        const owed = withVat(st.amountDue, t, prop);
        const base = { prop: prop.name || "عقار", unit: unitText(t.unit, t.unit_type, prop.property_type), name: t.name || "—" };
        /* (تدقيق R2) المتأخرات السابقة محمولة على الوحدة لا على المدة — تُجمع لكل وحدة
           (مشغولة أو شاغرة أو تحت التنفيذ) كما يجمعها arrearsOf في صفحة العقار */
        const carried = Number(st.carriedDebt) || 0;
        if (carried > 0) { carriedTotal += carried; carriedCount++; }
        /* الوحدة المُخلاة لا تُذكَّر كإيجار متأخر كل صباح — ما عليها دين على من غادر */
        if (st.vacant) {
          if (st.legacyArrears > 0) legacyCount++;
          continue;
        }
        if (t.litigation) {
          if (st.amountDue > 0) litigationCount++;
          continue;
        }
        if (st.status === "late") {
          totalDue += owed;
          lateCount++;
          /* «جديد»: أقدم قسط غير مدفوع تجاوز مهلة السماح بعد آخر ملخّص (0 = اليوم) */
          const daysLate = st.daysToNextDue === null ? -1 : -st.daysToNextDue - ((Number(prop.grace_days) || 0) + 1);
          if (daysLate >= 0 && daysLate < gap) newLate.push({ ...base, amount: owed });
        } else if (st.status === "soon" && st.daysToNextDue !== null && st.daysToNextDue < 0) {
          /* (تدقيق R5) استحق وما زال داخل مهلة السماح: كانت تختفي من الملخّص أيام المهلة كلها
             بينما «نظرة عامة» تعدّها «مستحق». المبلغ = المستحق فعلًا عليه الآن */
          dueSoon.push({ ...base, amount: owed, date: st.nextDueDate, days: st.daysToNextDue });
        } else if (st.daysToNextDue !== null && st.daysToNextDue >= 0 && st.daysToNextDue <= within) {
          /* (تدقيق R3) المستحق القادم فعلًا: القسط الأخير بقيمته وناقص المسدَّد مقدّمًا */
          dueSoon.push({ ...base, amount: withVat(nextInstallmentDue(t), t, prop), date: st.nextDueDate, days: st.daysToNextDue });
        }
        if (renewalDue(t, st)) expiring.push({ ...base, date: st.endDate, days: st.daysToEnd ?? 0 });
      }
    }

    // ⚖️ التزامات المكتب: عقود وساطة تنتهي/في نافذة الشهرين، تراخيص إعلانات، فال.
    // داخل try حتى لا يُسقط غيابُ جدول schema-v6 الملخّصَ اليومي كله.
    /* مهام العقار المفتوحة: مصدر طلب المكتب — «مشاكل وإصلاحات وتكون تذكير».
       الملاحظة بلا موعد أرشيف؛ وبموعد تصير سطرًا في ملخص الصباح حتى تُغلق. */
    let tasks: DigestData["tasks"] = [];
    try {
      const propIds = (props || []).map((x: any) => x.id);
      if (propIds.length) {
        const { data: notes } = await db.from("property_notes")
          .select("property_id, text, due_date, kind, unit")
          .in("property_id", propIds).is("done_at", null).not("due_date", "is", null)
          .lte("due_date", todayISO()).order("due_date", { ascending: true }).limit(40);
        const nameOf: Record<string, string> = {};
        (props || []).forEach((x: any) => { nameOf[x.id] = x.name; });
        const KIND: Record<string, string> = { maintenance: "🔧", renewal: "🔁", government: "🏛️", financial: "💰", other: "📌" };
        tasks = (notes || []).map((n: any) => ({
          prop: nameOf[n.property_id] || "عقار", unit: n.unit || null, text: String(n.text || ""),
          icon: KIND[String(n.kind)] || "📌",
          lateDays: Math.max(0, Math.round((Date.parse(todayISO()) - Date.parse(String(n.due_date))) / 86400000)),
        }));
      }
    } catch { /* التذكيرات ثانوية — لا تُعطّل الملخص */ }

    let compliance: string[] = [];
    let brokerages: ComplianceItem[] = [];
    try {
      const { data: cItems } = await db
        .from("compliance_items").select("*").eq("user_id", p.id).eq("status", "active");
      brokerages = (cItems || []) as ComplianceItem[];
      compliance = complianceDigestLines(brokerages);
    } catch { /* الجدول غير منشأ بعد — نتجاهل القسم */ }

    // 📋 المعروضات: ما يحتاج تأكيد توفر، وما هو مفتوح بعقد وساطة منتهٍ.
    // داخل try أيضًا حتى لا يُسقط غيابُ جدول schema-v7 الملخّصَ اليومي.
    let listings: string[] = [];
    let matchLines: string[] = [];
    try {
      const { data: lItems } = await db.from("listings").select("*").eq("user_id", p.id);
      const expiredBro = new Set(
        brokerages
          .filter((b) => b.kind === "brokerage" && ["expired", "window"].includes(complianceState(b).phase))
          .map((b) => b.id),
      );
      const lRows = (lItems || []) as Listing[];
      listings = listingsDigestLines(lRows, expiredBro);

      // 🔎 طلبات لها معروضات مطابقة — مكالمة اليوم أثمن من مكالمة الأسبوع القادم
      try {
        const { data: rItems } = await db.from("seeker_requests").select("*")
          .eq("user_id", p.id).eq("status", "active");
        matchLines = requestsDigestLines((rItems || []) as SeekerRequest[], lRows);
      } catch { /* جدول الطلبات غير منشأ بعد */ }
    } catch { /* الجدول غير منشأ بعد — نتجاهل القسم */ }

    /* تحصيل أمس (10 أكتوبر 2026 — طلب مكتب التميز): سطر واحد أول الملخّص. بتاريخ الدفع
       المسجَّل وبعد طرح التراجعات، كـ«المحصَّل هذا الشهر» في اللوحة. داخل try: لا يُسقط الملخّص. */
    let yesterday: DigestData["yesterday"] = null;
    try {
      const propIds = (props || []).map((x: any) => x.id);
      if (propIds.length) {
        const yd = new Date(`${todayISO()}T00:00:00Z`); yd.setUTCDate(yd.getUTCDate() - 1);
        const y = yd.toISOString().slice(0, 10);
        const yRows = await fetchAllRows(db as any, "payments", "id,amount,reverses", (q: any) => q.in("property_id", propIds).eq("paid_on", y));
        const net = yRows.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
        /* دفعة عُكست في اليوم نفسه لا تُعدّ (المجموع صحيح بالسالب أصلًا) */
        const rev = new Set(yRows.filter((r: any) => r.reverses).map((r: any) => String(r.reverses)));
        const n = yRows.filter((r: any) => (Number(r.amount) || 0) > 0 && !rev.has(String(r.id))).length;
        yesterday = { amount: net, count: n };
      }
    } catch { /* ثانوي */ }

    const data: DigestData = {
      office: p.org_name || null, today: t0, yesterday,
      late: { count: lateCount, total: totalDue, fresh: newLate, sinceLast: gap > 1 },
      dueSoon: { within, items: dueSoon }, expiring, tasks, legacyCount, litigationCount,
      carried: { amount: Math.round(carriedTotal * 100) / 100, count: carriedCount },
      compliance, listings, matches: matchLines, hoa, hasProps: !!props?.length,
    };
    /* (v136) أول يوم في الشهر (بتوقيت الرياض): رسالة واحدة إضافية «🗓️ مراجعة شهر …» لمن ربط تليجرام.
       تُرسل ولو لم يكن في الملخّص جديد. تليجرام فقط — لا واتساب ولا مستأجرين ولا ملّاك.
       المنتهي اشتراكه والموظف خرجا أعلاه بالقاعدة نفسها. فشلها لا يُسقط الملخّص. */
    let monthly: string | null = null;
    if (p.telegram_chat_id && t0.endsWith("-01") && props?.length) {
      try { monthly = await monthlyReviewNudge(db, p, props, t0); }
      catch (e) { Sentry.captureException(e, { tags: { job: "digest-review" }, extra: { profile: p.id } }); }
    }
    const news = digestHasNews(data);
    if (!news && !monthly) return "skip";

    /* (v125) سطر واحد على الجوال/المتصفح لصاحب المكتب — التفاصيل في اللوحة أو تليجرام */
    let pushed = 0;
    if (news && pushOwners.has(String(p.id))) pushed = await pushToOffice(db, { officeId: String(p.id), perm: "view_financials", ownerOnly: true }, digestPushText(data));
    if (!p.telegram_chat_id) {
      if (pushed > 0) { await db.from("profiles").update({ last_digest_at: new Date().toISOString() }).eq("id", p.id); return "sent"; }
      return "skip";
    }
    if (news) {
      /* حد تليجرام 4096: القصّ الآمن نفسه المستعمل في تقارير البوت */
      const r = await tgSend(p.telegram_chat_id as string, tgClip(formatDigest(data)), digestButtons(!!props?.length));
      /* 30 سبتمبر 2026: كان يُبتلع — tgSend يرسله لـSentry، ونعدّه هنا في JSON.
         (v136) فشل الملخّص لا يُتبعه برسالة المراجعة: إعادة التشغيل ترسلهما معًا مرة واحدة */
      if (!r.ok) return "failed";
    }
    if (monthly) {
      const r2 = await tgSend(p.telegram_chat_id as string, monthly);
      if (!r2.ok && !news) return "failed";
    }
    /* last_digest_at بعد أي إرسال: يمنع تكرار رسالة المراجعة إن أُعيد تشغيل المهمة في اليوم نفسه */
    await db.from("profiles").update({ last_digest_at: new Date().toISOString() }).eq("id", p.id);
    return "sent";
   } catch (e) {
    // حساب واحد بخطأ غير متوقع لا يُسقط ملخّصات الباقين — نسجّل ونكمل
    console.error("digest failed for", p.id, e);
    Sentry.captureException(e, { tags: { job: "digest" }, extra: { profile: p.id } });
    return "failed";
   }
  };

  const list = profiles || [];
  for (let i = 0; i < list.length; i += 5) {
    const results = await Promise.all(list.slice(i, i + 5).map(processProfile));
    sent += results.filter((x) => x === "sent").length;
    failed += results.filter((x) => x === "failed").length;
  }

  /* سطر للمدير في تليجرام إن فشل شيء — بلا هذا لا يعرف أحد أن مكتبًا لم يصله ملخّصه */
  if (failed && process.env.ADMIN_TELEGRAM_CHAT_ID) {
    await sendTelegram(process.env.ADMIN_TELEGRAM_CHAT_ID,
      `⚠️ الملخّص اليومي: فشل الإرسال لـ<b>${failed}</b> حساب من ${list.length} (أُرسل ${sent}). التفاصيل في Sentry.`);
  }
  if (failed) Sentry.captureMessage(`digest: ${failed} failed of ${list.length}`, { level: "warning", tags: { job: "digest" } });

  return NextResponse.json({ ok: true, sent, failed, total: list.length });
}


/**
 * (v136) رسالة «🗓️ مراجعة شهر …» لأول يوم في الشهر: بنود الشهر السابق بعد ما أخفاه المكتب
 * بـ«صحيح، لا خطأ». القراءة نفسها التي تبنيها صفحة /dashboard/review (lib/monthly-review)،
 * بلا الملخّص المالي (الرسالة عدد وأمثلة ورابط فقط). «صحيح، لم يدفع» من صف «اليوم» محفوظ
 * في متصفح المكتب فلا يراه الخادم — الصفحة تحترمه، والرسالة قد تعدّ تلك الوحدات.
 */
async function monthlyReviewNudge(db: any, p: any, props: any[], t0: string): Promise<string> {
  const { data: demoProps } = await db.from("properties").select("id").eq("user_id", p.id).eq("is_demo", true).limit(500);
  const demoIds = new Set(((demoProps || []) as any[]).map((x) => String(x.id)));
  const [pays, exps, past, dis] = await Promise.all([
    fetchAllRows<any>(db, "payments", "*", (q) => q.eq("user_id", p.id).is("association_id", null)),
    fetchAllRows<any>(db, "expenses", "*", (q) => q.eq("user_id", p.id)),
    fetchAllRows(db as any, "past_tenancies", "id, unit_row_id, archived_at, property_id", (q: any) => q.eq("user_id", p.id)).then((data) => ({ data, error: null as any }), (e) => ({ data: null as any, error: e })),
    db.from("review_dismissals").select("item_key,until").eq("user_id", p.id).limit(5000),
  ]);
  const review = buildMonthlyReview({
    properties: props,
    payments: pays.filter((x: any) => !x.is_demo && !demoIds.has(String(x.property_id))),
    expenses: exps.filter((x: any) => !demoIds.has(String(x.property_id))),
    past: past.error ? [] : (past.data || []),
    today: t0,
    /* قبل ترحيل v136 لا جدول — لا إخفاء، والرسالة تعمل */
    dismissed: dis.error ? [] : ((dis.data || []) as any[]).map((x) => String(x.item_key)),
    /* (16 ديسمبر) «صحيح، لم يدفع» محفوظ في الخادم — لا تُعدّ الوحدة في الرسالة */
    snooze: dis.error ? {} : snoozeMap((dis.data || []) as any[], t0),
    office: p,
    withSummary: false,
  }, previousMonth(t0));
  return reviewNudgeText(review);
}

/**
 * قسم جمعيات الملاك في الملخّص اليومي — 30 سبتمبر 2026.
 * الملّاك المتأخرون (عدد وإجمالي كاللوحة: المتأخر ناقص الجزئي)، والشهادات المنتهية
 * أولًا ثم ما ينتهي خلال CERT_DAYS، ورصيد الصندوق. لا يُعيد الأسماء كل صباح:
 * المتأخر القديم بالعدد، والقائمة كاملة بأمر /late.
 * أي خطأ (جدول غير موجود…) يُرجع قسمًا فارغًا ولا يُسقط الملخّص.
 */
async function assocDigest(db: any, userId: string, t0: string): Promise<string[]> {
  try {
    /* "*" ثم تصفية المؤرشفة (v64) هنا لا في الاستعلام — يعمل قبل تطبيق v64 وبعده */
    const { data: assocsAll, error } = await db.from("associations")
      .select("*").eq("user_id", userId);
    const assocs = (assocsAll || []).filter((a: any) => !a.archived_at);
    if (error || !assocs.length) return [];
    const ids = assocs.map((a: any) => a.id);
    const byId: Record<string, any> = {};
    assocs.forEach((a: any) => { byId[a.id] = a; });
    /* "*": يشمل fee_override (v63) إن وُجد، ولا يتعطّل قبله */
    const late = await fetchAllRows<any>(db, "owners", "*",
      (q) => q.in("association_id", ids).gt("months_late", 0));
    const feeOfO = (o: any) => (Number(o.fee_override) > 0 ? Number(o.fee_override) : Number(byId[o.association_id]?.fee) || 0);
    const owed = Math.round(late.reduce((s: number, o: any) =>
      s + Math.max(0, (Number(o.months_late) || 0) * feeOfO(o) - (Number(o.partial_amount) || 0)), 0) * 100) / 100;

    const certs = assocs.filter((a: any) => a.cert_expiry)
      .map((a: any) => ({ a, d: dayDiff(String(a.cert_expiry).slice(0, 10), t0) }))
      .filter((x: any) => x.d <= CERT_DAYS)
      .sort((x: any, y: any) => x.d - y.d);            // المنتهية (سالبة) أولًا
    /* لا شيء يستدعي فعلًا ⇒ لا قسم: رصيد الصندوق وحده لا يستحق إيقاظ أحد كل صباح */
    if (!late.length && !certs.length) return [];
    const fund = assocs.reduce((s: number, a: any) => s + (Number(a.fund_balance) || 0), 0);

    const L: string[] = [`🏗️ <b>جمعيات الملاك (${assocs.length})</b>`];
    L.push(late.length
      ? `🔴 ملّاك متأخرون: <b>${late.length}</b> — إجمالي ${sar(owed)} ريال · القائمة: /late`
      : `✅ لا ملّاك متأخرين.`);
    certs.slice(0, 12).forEach(({ a, d }: any) => L.push(d < 0
      ? `⛔ <b>${esc(a.name)}</b> — <b>الشهادة منتهية</b> منذ ${daysAr(-d)} (${arDate(a.cert_expiry)})`
      : `🪪 ${esc(a.name)} — الشهادة تنتهي ${d === 0 ? "اليوم" : `خلال ${daysAr(d)}`} (${arDate(a.cert_expiry)})`));
    if (certs.length > 12) L.push(`… و${certs.length - 12} أخرى في اللوحة`);
    L.push(`💰 رصيد الصناديق: <b>${sar(fund)}</b> ريال`);
    return L;
  } catch (e) {
    Sentry.captureException(e, { tags: { job: "digest-hoa" }, extra: { profile: userId } });
    return [];
  }
}
