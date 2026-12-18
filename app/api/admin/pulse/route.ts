import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { tgSend } from "@/lib/telegram";
import { subsDigest, type SubAccount } from "@/lib/subs-ops";
import { splitDemo } from "@/lib/real-data";
import { fetchAllRows } from "@/lib/fetch-all";
import { noStoreFetch } from "@/lib/no-store-fetch";
import { signupHealthLines } from "@/lib/funnel";
import { invariantLines } from "@/lib/invariants";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * نبض المنصة — ملخّص يومي يصلك على تليجرام.
 *
 * الاستدعاء:  Vercel Cron يرسل الترويسة تلقائيًّا. ويدويًّا:
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://app.watheqapp.com/api/admin/pulse
 *
 * 30 سبتمبر 2026: أُلغي ?key= — السر في الرابط يُحفظ في سجل المتصفح وسجلات
 * الخوادم والوكلاء وترويسة Referer. الترويسة وحدها.
 *
 * الغرض: أن تعرف أن أحدًا سجّل أو أضاف شيئًا — دون فتح أي لوحة.
 */
function serviceDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false }, global: { fetch: noStoreFetch } }
  );
}

const sar = (n: number) => (Number(n) || 0).toLocaleString("en-US");
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** ترويسة Authorization: Bearer <CRON_SECRET> فقط — ما يرسله Vercel Cron، وcurl يدويًّا */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

/** تاريخ الرياض لليوم مُزاحًا بعدد أيام (YYYY-MM-DD) */
const riyadhDay = (offsetDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(Date.now() + offsetDays * 86400000));

async function handle(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "غير مصرّح" }, { status: 401 });
  }

  const chatId = process.env.ADMIN_TELEGRAM_CHAT_ID;
  if (!chatId) {
    return NextResponse.json({ ok: false, error: "اضبط ADMIN_TELEGRAM_CHAT_ID أولًا" }, { status: 400 });
  }

  const db = serviceDb();
  /* 30 سبتمبر 2026: كانت النافذة «منذ 24 ساعة بتوقيت غرينتش» وتُسمّى «اليوم».
     المهمة تعمل 5 فجرًا بالرياض، فالنافذة الآن: من بداية أمس بتوقيت الرياض حتى
     لحظة التشغيل — يوم أمس كاملًا + ساعات اليوم، وبعنوان يقول ذلك صراحة. */
  const fromDay = riyadhDay(-1);
  const sinceISO = new Date(`${fromDay}T00:00:00+03:00`).toISOString();

  const [profiles, newProfiles, props, assoc, tenants, owners, team, pays, newPays] = await Promise.all([
    db.from("profiles").select("id"),
    db.from("profiles").select("id,full_name,org_name,account_type,created_at").gte("created_at", sinceISO),
    /* id مع user_id: حجم الحساب في تنبيه الاشتراكات يعدّ الوحدات بمعرّف العقار —
       كان يُجلب user_id وحده فيظهر «0 وحدة» لكل حساب. وعلى دفعات. */
    fetchAllRows(db, "properties", "id,user_id,is_demo").then((data) => ({ data, error: null as any }), (e) => ({ data: [] as any[], error: e })),
    db.from("associations").select("user_id"),
    /* بمعرّف العقار لا بالعدد المجرّد: العدد المجرّد يضمّ وحدات البذرة التجريبية
       فيظهر «العقارات 55 · الوحدات 543» — عقارات حقيقية ووحدات نصفها ديمو. */
    fetchAllRows(db, "tenants", "id,property_id").then((data) => ({ data, error: null as any }), (e) => ({ data: [] as any[], error: e })),
    db.from("owners").select("id", { count: "exact", head: true }),
    db.from("team_members").select("member_id"),
    /* L3: مجاميع الإيجار فقط — دفعات الجمعيات (association_id) ليست إيجارًا */
    fetchAllRows(db, "payments", "id,property_id,is_demo", (q: any) => q.is("association_id", null)).then((data) => ({ data, error: null as any }), (e) => ({ data: [] as any[], error: e })),
    /* بوقت التسجيل لا بتاريخ الدفعة: دفعة تُسجَّل اليوم بتاريخ الشهر الماضي نشاطٌ اليوم */
    db.from("payments").select("amount,paid_on,property_id,is_demo").is("association_id", null).gte("created_at", sinceISO),
  ]);

  /* التعريف الواحد للبيانات الحقيقية — lib/real-data */
  const { realProperties, realTenants, realPayments } = splitDemo(
    (props.data || []) as any[], (tenants.data || []) as any[], (pays.data || []) as any[],
  );

  /* الموظفون وحسابك ليسوا حسابات عملاء: كان «الحسابات 120 (لم يبدؤوا 80)»
     بينما /admin يقول «40 حساب · 80 موظف» — رقمان لشيء واحد في شاشتين. */
  const memberIds = new Set(((team.data || []) as any[]).map((t: any) => t.member_id));
  const own = (process.env.ADMIN_USER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
  const accountIds = ((profiles.data || []) as any[])
    .map((p: any) => p.id as string)
    .filter((id) => !memberIds.has(id) && !own.includes(id));
  const total = accountIds.length;
  const fresh = newProfiles.data || [];
  const withDataAll = new Set([
    ...realProperties.map((r: any) => r.user_id),
    ...(assoc.data || []).map((r: any) => r.user_id),
  ]);
  const withData = new Set(accountIds.filter((id) => withDataAll.has(id)));
  const dormant = Math.max(0, total - withData.size);
  const demoPropIds = new Set((props.data || []).filter((p: any) => p.is_demo).map((p: any) => p.id));
  const unitCount = realTenants.length;
  const payCount = realPayments.length;
  const dayPays = (newPays.data || []).filter((p: any) => !p.is_demo && (!p.property_id || !demoPropIds.has(p.property_id)));
  const dayTotal = dayPays.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);

  const L: string[] = [`📈 <b>نبض وثيق — منذ بداية أمس (${fromDay}) بتوقيت الرياض</b>`, ""];

  if (fresh.length) {
    L.push(`🎉 <b>${fresh.length} حساب جديد</b>`);
    fresh.slice(0, 5).forEach((p: any) =>
      L.push(`• ${esc(p.full_name || "بلا اسم")}${p.org_name ? ` — ${esc(p.org_name)}` : ""}${p.account_type ? ` (${esc(p.account_type)})` : ""}`)
    );
    L.push("");
  } else {
    L.push("لا تسجيلات جديدة منذ أمس.", "");
  }

  /* (14 ديسمبر 2026) صحة التسجيل: «لا تسجيلات» وحدها لا تفرّق بين قلة الزوار وعطل في
     التسجيل — توقف إنشاء الحسابات أسبوعًا كاملًا ولم يُعرف السبب. آخر 7 أيام. */
  try {
    const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
    const since14 = new Date(Date.now() - 14 * 86400000).toISOString();
    const [ev, recent] = await Promise.all([
      db.from("site_events").select("event,sid").gte("at", since7).limit(5000),
      db.from("profiles").select("id,full_name,account_type,created_at").gte("created_at", since14),
    ]);
    if (ev.error || recent.error) throw ev.error || recent.error;
    const mine = ((recent.data || []) as any[]).filter((p: any) => !memberIds.has(p.id) && !own.includes(p.id));
    const created7 = mine.filter((p: any) => p.created_at >= since7).length;
    const stuck = mine.filter((p: any) => !p.account_type).map((p: any) => ({ name: p.full_name }));
    L.push(...signupHealthLines((ev.data || []) as any[], created7, stuck, 7), "");
  } catch (e) {
    L.push("🧭 تعذّر فحص التسجيل هذه المرة.", "");
    Sentry.captureException(e, { tags: { job: "pulse-signup" } });
  }

  /* (14 ديسمبر 2026) «نرفع بياناتك عنك» — وعد 24 ساعة: المفتوح والمتأخر كل صباح */
  try {
    const { data: open, error: oerr } = await db.from("setup_requests")
      .select("id,user_id,due_at,status").in("status", ["new", "in_progress"]).limit(200);
    if (oerr) throw oerr;
    if ((open || []).length) {
      const late = (open || []).filter((r: any) => Date.parse(r.due_at) < Date.now()).length;
      L.push(`📥 طلبات «نرفع بياناتك عنك» مفتوحة: <b>${(open || []).length}</b>${late ? ` · ⚠️ متأخرة عن 24 ساعة: <b>${late}</b>` : ""}`, "");
    }
  } catch { /* الجدول قبل v132 — لا سطر */ }

  if (dayPays.length) L.push(`💰 دفعات سُجّلت منذ أمس: <b>${dayPays.length}</b> بمبلغ <b>${sar(dayTotal)}</b> ﷼`, "");

  /* إن فشل جلب العقارات فلا يُعرف التجريبي من الحقيقي، وتصبح «الوحدات» كلها
     بلا مالك معروف — فكانت الرسالة تُرسل «العقارات 0 · الوحدات 543». رسالة
     تصل جواله بأرقام كاذبة أسوأ من رسالة تقول إن الجلب فشل. */
  const dataOk = !props.error && !tenants.error && !pays.error;

  L.push("— الإجمالي —");
  L.push(`• الحسابات: <b>${total}</b> (فعّلوا: ${withData.size} · لم يبدؤوا: ${dormant})`);
  if (dataOk) {
    L.push(`• العقارات: <b>${realProperties.length}</b> · الوحدات: <b>${unitCount}</b>`);
    L.push(`• الجمعيات: <b>${(assoc.data || []).length}</b> · الملّاك: <b>${owners.count || 0}</b>`);
    L.push(`• الدفعات المسجّلة: <b>${payCount}</b>`);
  } else {
    L.push("• ⚠️ تعذّر تحميل العقارات أو الوحدات أو الدفعات — الأرقام محجوبة هذه المرة لا مُقدَّرة.");
    L.push(`• الجمعيات: <b>${(assoc.data || []).length}</b> · الملّاك: <b>${owners.count || 0}</b>`);
  }

  /* تنبيه الاشتراكات: من انتهى أو يقترب — بلا هذا يعتمد التجديد على أن
     أتذكّر أنا، والمكتب لا يجدّد ما لم يُذكَّر في وقته. */
  try {
    const { data: profs2 } = await db.from("profiles")
      .select("id,org_name,full_name,billing_phone,plan,trial_ends_at,subscribed_until").limit(1000);
    const byUser: Record<string, string[]> = {};
    realProperties.forEach((x: any) => { (byUser[x.user_id] ||= []).push(x.id); });
    /* على دفعات — وحدات المنصة تتجاوز 1000 */
    const perProp: Record<string, number> = {};
    realTenants.forEach((t: any) => { perProp[t.property_id] = (perProp[t.property_id] || 0) + 1; });
    /* 30 سبتمبر 2026: الموظفون وحسابات الإدارة ليسوا مشتركين — كانوا يظهرون هنا
       «تجارب منتهية» بينما /admin/subs يستبعدهم (نفس المرشّح أعلاه). */
    const accounts: SubAccount[] = (profs2 || [])
      .filter((p: any) => !memberIds.has(p.id) && !own.includes(p.id))
      .map((p: any) => {
      const ids = byUser[p.id] || [];
      return { ...p, properties: ids.length, units: ids.reduce((a: number, id: string) => a + (perProp[id] || 0), 0) };
    });
    const sd = subsDigest(accounts);
    if (sd) { L.push("", sd); }
  } catch (e) {
    /* ثانوي — لا يعطّل النبض، لكن لا يُبتلع صامتًا */
    L.push("", "⚠️ تعذّر بناء تنبيه الاشتراكات هذه المرة.");
    Sentry.captureException(e, { tags: { job: "pulse-subs" } });
  }

  /* (22 نوفمبر 2026) آخر نسخة احتياطية — مهمة توقفت لا تُرسل «فشلت»، فالسطر هنا
     يكشف الصمت نفسه: إن لم تكن نسخة اليوم موجودة يقول ذلك صراحة. */
  try {
    const { data: files, error: berr } = await db.storage.from("backups").list("daily", { limit: 1000 });
    if (berr) throw berr;
    const days = (files || []).map((f: any) => String(f.name).replace(/\.wqbk$/, "")).filter((n: string) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
    const last = days[days.length - 1];
    const today = riyadhDay(0);
    L.push("", last === today ? `🗄 النسخة الاحتياطية: ✅ نسخة اليوم موجودة (${days.length} نسخة يومية محفوظة)`
      : `🗄 النسخة الاحتياطية: ⚠️ لا نسخة لليوم — آخر نسخة: ${last || "لا شيء"}`);
  } catch {
    L.push("", "🗄 النسخة الاحتياطية: ⚠️ تعذّر فحص المخزن (هل شُغّل schema-v91؟)");
  }

  /* (17 ديسمبر 2026) فحص سلامة البيانات المالية كل ليلة (schema-v142) — قواعد يجب أن تبقى صحيحة
     دائمًا. أخطاء «تأجير جديد» الخمسة كانت كامنة لا تراها الشاشة؛ هذا يكشف أمثالها في البيانات نفسها. */
  try {
    const { data: inv, error: ierr } = await db.rpc("watheq_invariants");
    if (ierr) throw ierr;
    /* (v144) قواعد المال: رابط مالك فارغ، عهدة سالبة، متابعة إيجار لدفعة معكوسة — قبل v144 تُتخطّى بصمت */
    const { data: inv2, error: ierr2 } = await db.rpc("watheq_invariants_money");
    if (ierr2 && !/does not exist|schema cache|Could not find/i.test(String(ierr2.message || ""))) throw ierr2;
    const allInv = [...((inv as any[]) || []), ...(((ierr2 ? [] : inv2) as any[]) || [])];
    const { data: orgs } = await db.from("profiles").select("id,org_name,full_name").limit(2000);
    const name = new Map(((orgs || []) as any[]).map((o: any) => [o.id, o.org_name || o.full_name]));
    L.push("", ...invariantLines(allInv, (id) => name.get(id), own));
  } catch (e) {
    L.push("", /does not exist|schema cache|Could not find/i.test(String((e as any)?.message || ""))
      ? "🩺 فحص سلامة البيانات: ⚠️ لم يُشغَّل schema-v142 بعد" : "🩺 فحص سلامة البيانات: ⚠️ تعذّر هذه المرة");
    Sentry.captureException(e, { tags: { job: "pulse-invariants" } });
  }

  /* 30 سبتمبر 2026: فشل الإرسال كان يُبتلع — يُرسَل لـSentry (داخل tgSend) ويظهر في JSON */
  const res = await tgSend(chatId, L.join("\n"));
  const failed = res.ok ? 0 : 1;
  return NextResponse.json({ ok: !!res.ok, sent: !!res.ok, failed, ...(res.ok ? {} : { error: (res as any).error }), newSignups: fresh.length });
}

export const GET = handle;
export const POST = handle;
