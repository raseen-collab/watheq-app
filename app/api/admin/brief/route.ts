import { today, riyadhMonthStartISO } from "@/lib/utils";
import { NextResponse } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase-server";
import { fetchAllRows } from "@/lib/fetch-all";
import { splitDemo, isPayingCustomer } from "@/lib/real-data";
import { noStoreFetch } from "@/lib/no-store-fetch";

/* على دفعات: Supabase يقصّ كل استجابة عند 1000 صف بصمت — والمنصة تجاوزتها
   (كل حساب جرّب البيانات التجريبية أضاف ~80 وحدة ودفعاتها)، فكانت أرقام
   اللوحة ناقصة. الشكل {data, error} نفسه ليبقى التفكيك كما هو. */
const page = (db: any, t: string, cols: string) =>
  fetchAllRows(db, t, cols).then((data) => ({ data, error: null as any }), (e) => ({ data: [] as any[], error: e }));

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/**
 * مستشار المنصة — إحاطة يومية لصاحب وثيق.
 *
 * يقرأ أرقام اليوم الفعلية (القمع، التسجيلات، النشاط، الإيرادات، القنوات)
 * ويعيد: أولوية اليوم، خطوات تنفيذية، تغريدات، إعلان حراج، وخطة الأسبوع.
 *
 * خصوصية: لا تُرسل أسماء عملاء ولا جوالات ولا بيانات مستأجرين إلى النموذج
 * — أرقام مجمّعة فقط. الرسائل الشخصية تُبنى محليًّا من قوالب لا بالذكاء.
 */
export async function POST() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
  const allowed = (process.env.ADMIN_USER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(user.id)) return NextResponse.json({ error: "غير مصرّح" }, { status: 403 });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "مفتاح الذكاء غير مضبوط" }, { status: 500 });

  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });
  const [{ data: profiles }, propsRes, tenantsRes, paysRes, { data: subs }, { data: team }] = await Promise.all([
    db.from("profiles").select("id,account_type,created_at,trial_ends_at,subscribed_until,plan,signup_source,telegram_chat_id"),
    page(db, "properties", "id,user_id,created_at,is_demo"),
    page(db, "tenants", "id,property_id,created_at"),
    page(db, "payments", "id,user_id,created_at,paid_on,property_id,is_demo"),
    db.from("subscription_payments").select("amount,paid_at,user_id"),
    db.from("team_members").select("member_id"),
  ]);

  /* الإحاطة تُبنى على هذه الأرقام ثم تُقرأ كأنها حقيقة، ويُصرف عليها وقت اليوم.
     فإن فشل جلب أيٍّ منها لا تُكتب إحاطة على أرقام ناقصة — يُقال إن الجلب فشل.
     (حدث فعلًا: `JWT issued at future` على العقارات جعل اللوحة تطبع «0 عقار ·
     543 وحدة» — ولو مرّ إلى المستشار لكتب خطة يوم على أرقام كاذبة.) */
  for (const [name, r] of [["العقارات", propsRes], ["الوحدات", tenantsRes], ["الدفعات", paysRes]] as const) {
    if (r?.error) {
      return NextResponse.json(
        { error: `تعذّر تحميل ${name} — لا تُبنى إحاطة على أرقام ناقصة. أعد المحاولة.` },
        { status: 503 },
      );
    }
  }
  const props = propsRes.data, tenants = tenantsRes.data, pays = paysRes.data;

  const members = new Set((team || []).map((t: any) => t.member_id));
  const accounts = (profiles || []).filter((p: any) => !members.has(p.id));

  /* بذرة التجربة (is_demo) ليست استخدامًا: حسابان لم يُدخلا شيئًا كانا يظهران
     «أضاف عقارًا» و«سجّل دفعة» بـ5 عقارات و80 وحدة و148 دفعة — وهي أرقام الديمو
     حرفيًّا. التعريف في lib/real-data ليكون واحدًا لكل اللوحات. */
  const { realProperties: realProps, realTenants, realPayments: realPays } =
    splitDemo((props || []) as any[], (tenants || []) as any[], (pays || []) as any[]);

  const owner: Record<string, string> = {}; realProps.forEach((p: any) => (owner[p.id] = p.user_id));
  const since = (v?: string | null) => { const t = Date.parse(String(v || "")); return isNaN(t) ? null : Math.round((Date.now() - t) / 86400000); };
  const withProps = new Set(realProps.map((p: any) => p.user_id));
  const withPays = new Set(realPays.map((p: any) => p.user_id));
  /* حساب صاحب المنصة نفسه مشترك حتى 2028 — لو حُسب ضمن الدافعين لبدا أن هناك
     عميلًا دافعًا واحدًا وليس صفرًا، وهي أسوأ كذبة تُقال لصاحب منصة. */
  /* التعريف الواحد (lib/real-data): مقارنة subscribed_until مباشرةً تتجاهل
     فترة السماح والباقات المضبوطة يدويًّا بلا تاريخ، فتخالف /admin. */
  const paying = accounts.filter((p: any) => isPayingCustomer(p, { admins: allowed, memberIds: members }));
  /* بتوقيت الرياض لا غرينتش، ومن منتصف الليل لا من ساعة اللحظة: setDate(1)
     وحدها تُبقي وقت التنفيذ، فدفعة سُجّلت في 1 سبتمبر 09:00Z تُستبعد إن وُلّدت
     الإحاطة 14:30Z، وإيراد أغسطس كله يُحسب «هذا الشهر» إن وُلّدت 1 سبتمبر 1 فجرًا
     بالرياض. و/admin يستعمل riyadhMonthStartISO() — فكان الرقمان يتناقضان. */
  const monthStart = new Date(riyadhMonthStartISO());

  const snapshot = {
    اليوم: today(),                       // تاريخ الرياض — الخادم بتوقيت غرينتش
    الحسابات: accounts.length,
    أكملوا_الترحيب: accounts.filter((p: any) => p.account_type).length,
    أضافوا_عقارًا: accounts.filter((p: any) => withProps.has(p.id)).length,
    سجّلوا_دفعة: accounts.filter((p: any) => withPays.has(p.id)).length,
    مشتركون_دافعون: paying.length,
    إجمالي_العقارات: realProps.length,
    إجمالي_الوحدات: realTenants.length,
    وحدات_أضيفت_هذا_الأسبوع: realTenants.filter((t: any) => (since(t.created_at) ?? 99) <= 7).length,
    دفعات_هذا_الأسبوع: realPays.filter((p: any) => (since(p.created_at || p.paid_on) ?? 99) <= 7).length,
    تسجيلات_هذا_الأسبوع: accounts.filter((p: any) => (since(p.created_at) ?? 99) <= 7).length,
    تسجيلات_الأسبوع_الماضي: accounts.filter((p: any) => { const d = since(p.created_at) ?? 999; return d > 7 && d <= 14; }).length,
    تجارب_تنتهي_خلال_أسبوع: accounts.filter((p: any) => { const d = p.trial_ends_at ? Math.round((Date.parse(p.trial_ends_at) - Date.now()) / 86400000) : null; return d !== null && d >= 0 && d <= 7; }).length,
    محصَّل_هذا_الشهر: (subs || []).filter((s: any) => !allowed.includes(s.user_id) && Date.parse(s.paid_at) >= monthStart.getTime()).reduce((a: number, s: any) => a + (Number(s.amount) || 0), 0),
    القنوات: Object.entries((accounts as any[]).reduce((m: any, p: any) => { const k = p.signup_source || "غير معروف"; m[k] = (m[k] || 0) + 1; return m; }, {})),
  };

  const system = `أنت مستشار نمو لمنصة سعودية اسمها "وثيق" — إدارة أملاك وجمعيات ملاك للمكاتب العقارية الصغيرة.
الحقائق الثابتة: التسعير سنوي حسب عدد الوحدات (حتى 20 وحدة 490 ريال، من 21 إلى 99 وحدة 990، من 100 إلى 200 وحدة 1,200، أكثر من 200 وحدة 1,990) — للمعلومة الداخلية فقط: الأسعار لا تُنشر في الموقع ولا الإعلانات وتُعطى لمن يسأل، فلا تقترح نشرها. ميزة وثيق: السعر، البساطة، والتعامل المباشر مع المطوّر. قنوات التوزيع: حراج، تويتر، قروبات تليجرام/واتساب، والتواصل المباشر مع مكاتب جدة.
صاحب المنصة طبيب مقيم يعمل عليها في وقته الخاص — وقته ضيق جدًا. لا تقترح ما يستغرق أسابيع؛ اقترح ما يُنجز اليوم في أقل من ساعة.
تحدث بالعربية السعودية المهنية. لا مبالغة ولا تحفيز فارغ. إن كانت الأرقام سيئة قلها صراحة.
أعد JSON فقط بلا أي نص قبله أو بعده، بهذا الشكل:
{"today":"جملة واحدة: أهم شيء يفعله اليوم ولماذا","reading":"قراءة الأرقام في 2-3 جمل: ما تحسّن وما ساء","actions":["خطوة تنفيذية محددة تُنجز اليوم","...حتى 4"],"tweets":["تغريدة جاهزة للنشر بلا هاشتاقات كثيرة","...3 تغريدات"],"haraj":"نص إعلان حراج جاهز: عنوان ثم وصف قصير ثم دعوة تواصل","week":["هدف الأسبوع 1","...حتى 3"]}`;

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      cache: "no-store",
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ADVISOR_MODEL || "claude-sonnet-4-6",
        max_tokens: 1600,
        system,
        messages: [{ role: "user", content: `أرقام المنصة اليوم:\n${JSON.stringify(snapshot, null, 1)}` }],
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      console.error("admin brief API error", res.status, t.slice(0, 400));
      return NextResponse.json({ error: `تعذّر الوصول للمستشار (${res.status})` }, { status: 502 });
    }
    const data = await res.json();
    const raw = (data?.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
    const clean = raw.replace(/^```json|^```|```$/gm, "").trim();
    let brief: any;
    try { brief = JSON.parse(clean); }
    catch { return NextResponse.json({ error: "رد غير مفهوم من المستشار", raw: clean.slice(0, 300) }, { status: 502 }); }
    return NextResponse.json({ ok: true, brief, snapshot, at: new Date().toISOString() });
  } catch (e: any) {
    console.error("admin brief failed", e);
    return NextResponse.json({ error: e?.message || "تعذّر الاتصال" }, { status: 500 });
  }
}
