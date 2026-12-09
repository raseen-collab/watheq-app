"use server";

import { riyadhDate } from "@/lib/utils";
import { createClient } from "@/lib/supabase-server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { noStoreFetch } from "@/lib/no-store-fetch";

/**
 * تسجيل دفعة اشتراك وتمديد الاشتراك.
 *
 * الحماية مكرّرة هنا عمدًا ولا تعتمد على حارس الصفحة:
 * أي إجراء خادم في Next هو نقطة نهاية HTTP مستقلة يمكن استدعاؤها مباشرةً.
 */
function serviceDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false }, global: { fetch: noStoreFetch } }
  );
}

async function requireAdmin(): Promise<string> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("غير مصرّح");
  const allowed = (process.env.ADMIN_USER_IDS || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.length || !allowed.includes(user.id)) throw new Error("غير مصرّح");
  return user.id;
}

export type RecordResult =
  | { ok: true; extendedTo: string; invoiceNo: string }
  | { ok: false; error: string };

export async function recordSubPayment(input: {
  userId: string;
  months: number;
  amount: number;
  plan: string | null;   // "" أو null = بلا تغيير
  /** باقة الجمعيات في الحساب المزدوج (v67) — "" أو null = بلا تغيير */
  hoaPlan?: string | null;
  method: string;
  note: string;
}): Promise<RecordResult> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, error: "غير مصرّح" };
  }
  return applySubPayment(input);
}

type PaymentInput = Parameters<typeof recordSubPayment>[0];

/** جوهر التسجيل — بلا فحص صلاحية: لا يُستدعى إلا من إجراء فحصها قبله */
async function applySubPayment(input: PaymentInput): Promise<RecordResult> {
  const months = Math.floor(Number(input.months) || 0);
  if (months < 1 || months > 36) return { ok: false, error: "عدد الأشهر غير صالح" };

  const amount = Number(input.amount) || 0;
  if (amount < 0) return { ok: false, error: "المبلغ غير صالح" };

  /* marketer (2 نوفمبر 2026): باقة المسوّق — لحساب المسوّق فقط (تُفحص أدناه بعد قراءة الملف) */
  const plan = input.plan && ["basic", "pro", "full", "marketer"].includes(input.plan) ? input.plan : null;
  const hoaPlan = input.hoaPlan && ["basic", "pro", "full"].includes(input.hoaPlan) ? input.hoaPlan : null;

  const db = serviceDb();

  const { data: prof, error: pe } = await db
    .from("profiles")
    .select("*")   // «*»: hoa_plan وaccount_type (v67) دون كسر ما قبل الترحيل
    .eq("id", input.userId)
    .maybeSingle();
  if (pe) return { ok: false, error: pe.message };
  if (!prof) return { ok: false, error: "الحساب غير موجود" };
  /* 30 سبتمبر 2026: سُجّل شهر لحساب باقته ليست مدفوعة و«الباقة: بلا تغيير» —
     فامتدّ subscribed_until وظهر مشتركًا هنا، بينما لوحته تبقى «تجربة» لأن
     subState لا يعدّ الحساب مدفوعًا إلا بباقة مدفوعة. لا دفعة بلا باقة. */
  const paidPl = (v?: string | null) => ["basic", "pro", "full", "marketer"].includes(String(v || "").toLowerCase());
  const isBoth = (prof as any).account_type === "both";
  const isMarketerAcct = (prof as any).account_type === "marketer";
  if (plan === "marketer" && !isMarketerAcct) return { ok: false, error: "باقة المسوّق لحساب «مسوّق عقاري» فقط — حوّل نوع الحساب أولًا." };
  if (isMarketerAcct && plan && plan !== "marketer") return { ok: false, error: "حساب المسوّق باقته «باقة المسوّق» وحدها — لباقة المالك/المكتب حوّل نوع الحساب أولًا." };
  const propOk = paidPl(plan || (prof as any).plan);
  const hoaOk = isBoth && paidPl(hoaPlan || (prof as any).hoa_plan);
  if (!propOk && !hoaOk) {
    return { ok: false, error: "هذا الحساب بلا باقة مدفوعة — اختر الباقة قبل التسجيل، وإلا يبقى في وضع التجربة عند صاحبه." };
  }
  if (hoaPlan && !isBoth) return { ok: false, error: "باقة الجمعيات المنفصلة للحساب المزدوج فقط." };
  /* (قرار عبيد 10 ديسمبر) اشتراك المكتب في الحساب المزدوج يعطي اتحاد الملاك اشتراكًا مجانيًا بنفس المدة */
  const effHoa = hoaPlan || (isBoth && plan === "full" ? "full" : null);

  // التمديد من أبعد الثلاثة: اليوم، نهاية الاشتراك الساري، نهاية التجربة السارية —
  // فلا يخسر أيامه من جدّد مبكرًا، ولا من اشترك وتجربته لم تنتهِ (تدقيق 9 ديسمبر:
  // كان من اليوم فتضيع بقية التجربة)، ولا يُمدَّد إلى الماضي.
  const now = new Date();
  const dateOr = (v: unknown) => { const d = v ? new Date(String(v)) : null; return d && !isNaN(d.getTime()) ? d : null; };
  const startFrom = [dateOr(prof.subscribed_until), dateOr((prof as any).trial_ends_at)]
    .reduce<Date>((m, d) => (d && d > m ? d : m), now);
  /* بلا فيضان آخر الشهر: 31 يناير + شهر = 28/29 فبراير لا 3 مارس */
  const extended = new Date(startFrom);
  const day = extended.getDate();
  extended.setDate(1);
  extended.setMonth(extended.getMonth() + months);
  extended.setDate(Math.min(day, new Date(extended.getFullYear(), extended.getMonth() + 1, 0).getDate()));

  // رقم الفاتورة: WTQ-YYYY-NNNN بترتيب السنة (سنة الرياض).
  /* 30 سبتمبر 2026: كان «عدد صفوف السنة + 1» — حذف صفٍّ واحد يعيد رقمًا صدر،
     وضغطتان متزامنتان تُعطيان الرقم نفسه. الآن: التالي بعد أعلى رقم صدر فعلًا،
     ومع تصادم فرادة (23505) نعيد بالرقم التالي. ⚠️ إعادة المحاولة لا تعمل إلا مع
     فهرس فريد على invoice_no — تنشئه schema-v59 إن لم تكن فيه أرقام مكرَّرة. */
  const year = riyadhDate(now).slice(0, 4);
  const prefix = `WTQ-${year}-`;
  const { data: last } = await db
    .from("subscription_payments")
    .select("invoice_no")
    .like("invoice_no", `${prefix}%`)
    .order("invoice_no", { ascending: false })
    .limit(1);
  let seq = (Number(String(last?.[0]?.invoice_no || "").slice(prefix.length)) || 0) + 1;

  let invoiceNo = "";
  let paymentId: string | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    invoiceNo = `${prefix}${String(seq).padStart(4, "0")}`;
    const { data: ins, error: ie } = await db.from("subscription_payments").insert({
      user_id: input.userId,
      invoice_no: invoiceNo,
      months,
      amount,
      plan,
      method: input.method || null,
      note: [input.note || "", effHoa ? `باقة الجمعيات: ${effHoa}${!hoaPlan ? " (مجانًا مع باقة المكتب)" : ""}` : ""].filter(Boolean).join(" · ") || null,
      extended_to: extended.toISOString(),
    }).select("id").single();
    if (!ie) { paymentId = (ins as any)?.id ?? null; break; }
    if ((ie as any).code === "23505") { seq++; continue; }   // رقم أُخذ للتو — التالي
    return { ok: false, error: ie.message };
  }
  if (!paymentId) return { ok: false, error: "تعذّر حجز رقم فاتورة بعد عدة محاولات — أعد المحاولة." };

  /* تحديث الحساب بعد نجاح الدفعة فقط. فإن فشل نحذف الدفعة (تعويض) لئلا تُعاد
     المحاولة فتُسجَّل دفعتان لتجديد واحد. الذرّية الكاملة تحتاج دالة SQL واحدة. */
  const patch: Record<string, any> = { subscribed_until: extended.toISOString() };
  if (plan) patch.plan = plan;
  if (effHoa) patch.hoa_plan = effHoa;
  const { error: ue } = await db.from("profiles").update(patch).eq("id", input.userId);
  if (ue) {
    const { error: rb } = await db.from("subscription_payments").delete().eq("id", paymentId);
    return { ok: false, error: rb
      ? `سُجّلت الدفعة (${invoiceNo}) لكن تعذّر تحديث الحساب: ${ue.message} — ولم يُتراجع عنها، راجعها يدويًّا.`
      : `تعذّر تحديث الحساب: ${ue.message} — أُلغيت الدفعة، أعد المحاولة.` };
  }

  revalidatePath("/admin/subs");
  revalidatePath("/admin");
  return { ok: true, extendedTo: riyadhDate(extended), invoiceNo };
}

/**
 * اسم ومنشأة «إلى» لفاتورة دفعة واحدة (schema-v72).
 * يُحفظ على الدفعة لا على الحساب — فإعادة الطباعة تخرج بالاسم نفسه.
 * فارغ = يعود لاسم الحساب ومنشأته.
 */
export async function setSubInvoiceBillTo(
  paymentId: string, name: string, org: string,
): Promise<{ ok: true; name: string | null; org: string | null } | { ok: false; error: string }> {
  try { await requireAdmin(); } catch { return { ok: false, error: "غير مصرّح" }; }
  const clean = (v: string) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 120) || null;
  const n = clean(name), o = clean(org);
  const { data, error } = await serviceDb().from("subscription_payments")
    .update({ bill_to_name: n, bill_to_org: o }).eq("id", paymentId).select("id");
  if (error) {
    const missing = /bill_to_(name|org)|schema cache|does not exist/i.test(error.message || "");
    return { ok: false, error: missing ? "شغّل schema-v72-sub-invoice-billto.sql في Supabase أولًا." : error.message };
  }
  if (!data?.length) return { ok: false, error: "الدفعة غير موجودة — حدّث الصفحة." };
  revalidatePath("/admin/subs");
  return { ok: true, name: n, org: o };
}

/* ═══ طلبات «أرسلت الحوالة» من صفحة /subscribe (schema-v71) ═══ */

const PROP_PRICE: Record<string, string> = { basic: "باقة المالك", full: "باقة المكتب", marketer: "باقة المسوّق" };

/**
 * اعتماد طلب: يحجزه أولًا (pending → processing) فلا يعتمده ضغطان مرتين،
 * ثم يسجّل الدفعة بالمسار نفسه للتسجيل اليدوي، ثم يربطه بها.
 * فشل التسجيل يعيد الطلب «معلّقًا» كما كان.
 */
export async function approveSubClaim(claimId: string): Promise<RecordResult> {
  try { await requireAdmin(); } catch { return { ok: false, error: "غير مصرّح" }; }
  const db = serviceDb();
  const { data: claim, error: ce } = await db.from("subscription_claims")
    .update({ status: "processing" }).eq("id", claimId).eq("status", "pending")
    .select("*").maybeSingle();
  if (ce) return { ok: false, error: ce.message };
  if (!claim) return { ok: false, error: "الطلب غير موجود أو عولج من قبل — حدّث الصفحة." };
  const c = claim as any;

  // حساب الجمعيات وحدها يحفظ باقته في plan؛ المزدوج في hoa_plan
  const isHoaOnly = c.account_type === "hoa_manager";
  const plan = isHoaOnly ? c.hoa_plan : c.prop_plan;
  const hoaPlan = c.account_type === "both" ? c.hoa_plan : null;
  const label = [c.prop_plan ? PROP_PRICE[c.prop_plan] || c.prop_plan : "", c.hoa_plan ? `جمعيات: ${c.hoa_plan}` : ""].filter(Boolean).join(" + ");

  const res = await applySubPayment({
    userId: c.user_id, months: c.months, amount: Number(c.amount),
    plan: plan || null, hoaPlan, method: "تحويل بنكي",
    note: [`طلب من صفحة الاشتراك (${label})`, `المحوِّل: ${c.payer_name}`, c.bank_ref ? `المرجع: ${c.bank_ref}` : "", `تاريخ التحويل: ${c.transfer_date}`].filter(Boolean).join(" · "),
  });
  if (!res.ok) {
    await db.from("subscription_claims").update({ status: "pending" }).eq("id", claimId).eq("status", "processing");
    return res;
  }
  const { data: pay } = await db.from("subscription_payments").select("id").eq("invoice_no", res.invoiceNo).maybeSingle();
  await db.from("subscription_claims")
    .update({ status: "approved", decided_at: new Date().toISOString(), payment_id: (pay as any)?.id ?? null })
    .eq("id", claimId);
  revalidatePath("/admin/subs");
  return res;
}

export async function rejectSubClaim(claimId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  try { await requireAdmin(); } catch { return { ok: false, error: "غير مصرّح" }; }
  const r = String(reason || "").trim().slice(0, 200) || null;
  const { data, error } = await serviceDb().from("subscription_claims")
    .update({ status: "rejected", reject_reason: r, decided_at: new Date().toISOString() })
    .eq("id", claimId).eq("status", "pending").select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "الطلب غير موجود أو عولج من قبل — حدّث الصفحة." };
  revalidatePath("/admin/subs");
  return { ok: true };
}

/**
 * توقيع صاحب المنصة على فواتير الاشتراك (schema-v72 · platform_settings).
 * صورة PNG/JPEG واحدة؛ null = حذف التوقيع والعودة لخط التوقيع الفارغ.
 */
export async function saveInvoiceSignature(
  dataUrl: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try { await requireAdmin(); } catch { return { ok: false, error: "غير مصرّح" }; }
  const v = dataUrl ? String(dataUrl) : null;
  if (v && !(v.length <= 400000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v))) {
    return { ok: false, error: "الصورة غير صالحة أو كبيرة — استعمل PNG أو JPG أصغر." };
  }
  const db = serviceDb();
  const { error } = v
    ? await db.from("platform_settings").upsert({ key: "invoice_signature", value: v, updated_at: new Date().toISOString() })
    : await db.from("platform_settings").delete().eq("key", "invoice_signature");
  if (error) {
    const missing = /platform_settings|schema cache|does not exist/i.test(error.message || "");
    return { ok: false, error: missing ? "شغّل schema-v72-sub-invoice-billto.sql في Supabase أولًا." : error.message };
  }
  revalidatePath("/admin/subs");
  return { ok: true };
}


/* ═══ المسوّق العقاري (2 نوفمبر 2026) ═══ */

/**
 * منح تجربة ممدودة: أول 5 مسوّقين يأخذون 3 أشهر — تُحدَّد يدويًّا من هنا.
 * التمديد من اليوم أو من نهاية التجربة السارية (الأبعد)، لا يمسّ الاشتراك
 * المدفوع. days بين 1 و180 حتى لا تمنح ضغطةٌ خاطئة سنةً.
 */
export async function grantTrialDays(userId: string, days: number): Promise<{ ok: true; trialEndsAt: string } | { ok: false; error: string }> {
  try { await requireAdmin(); } catch { return { ok: false, error: "غير مصرّح" }; }
  const d = Math.floor(Number(days) || 0);
  if (d < 1 || d > 180) return { ok: false, error: "المدة بين يوم و180 يومًا" };
  const db = serviceDb();
  const { data: prof, error: pe } = await db.from("profiles").select("id, trial_ends_at").eq("id", userId).maybeSingle();
  if (pe) return { ok: false, error: pe.message };
  if (!prof) return { ok: false, error: "الحساب غير موجود" };
  const now = new Date();
  const cur = (prof as any).trial_ends_at ? new Date((prof as any).trial_ends_at) : null;
  const from = cur && cur > now ? cur : now;
  const until = new Date(from.getTime() + d * 86400000);
  const { error: ue } = await db.from("profiles").update({ trial_ends_at: until.toISOString() }).eq("id", userId);
  if (ue) return { ok: false, error: ue.message };
  revalidatePath("/admin/subs"); revalidatePath("/admin");
  return { ok: true, trialEndsAt: riyadhDate(until) };
}

/**
 * تحويل نوع الحساب من لوحة الإدارة (المستخدم لا يغيّره بنفسه بعد الاشتراك —
 * zz_profile_type_guard v67 يمنعه، ومفتاح الخدمة يمرّ). عند التحويل إلى
 * «مسوّق» تُمسح باقة أملاك سابقة غير متوافقة (المسوّق باقته marketer فقط)؛
 * وعند الخروج من «مسوّق» تُمسح باقة marketer. التجربة والاشتراك لا يُمسّان.
 */
export async function setAccountType(userId: string, type: "landlord" | "hoa_manager" | "both" | "marketer"):
  Promise<{ ok: true } | { ok: false; error: string }> {
  try { await requireAdmin(); } catch { return { ok: false, error: "غير مصرّح" }; }
  if (!["landlord", "hoa_manager", "both", "marketer"].includes(type)) return { ok: false, error: "نوع غير صالح" };
  const db = serviceDb();
  const { data: prof, error: pe } = await db.from("profiles").select("id, account_type, plan").eq("id", userId).maybeSingle();
  if (pe) return { ok: false, error: pe.message };
  if (!prof) return { ok: false, error: "الحساب غير موجود" };
  const { count } = await db.from("team_members").select("owner_id", { count: "exact", head: true }).eq("owner_id", userId);
  if (type === "marketer" && (count || 0) > 0) return { ok: false, error: "هذا الحساب فيه موظفون — المسوّق فرد بلا فريق. احذف الموظفين أولًا أو أبقه على باقة المكتب." };
  const patch: Record<string, any> = { account_type: type };
  const pl = String((prof as any).plan || "").toLowerCase();
  if (type === "marketer" && pl && pl !== "marketer") patch.plan = null;
  if (type !== "marketer" && pl === "marketer") patch.plan = null;
  const { error: ue } = await db.from("profiles").update(patch).eq("id", userId);
  if (ue) {
    const chk = /account_type_chk|check constraint/i.test(ue.message || "");
    return { ok: false, error: chk ? "شغّل schema-v78-marketer.sql في Supabase أولًا (قيد نوع الحساب لا يعرف «marketer» بعد)." : ue.message };
  }
  revalidatePath("/admin/subs"); revalidatePath("/admin");
  return { ok: true };
}
