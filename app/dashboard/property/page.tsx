import { createClient } from "@/lib/supabase-server";
import ArchivedProperties from "@/components/ArchivedProperties";
import PropertyView from "@/components/PropertyView";
import { redirect } from "next/navigation";
import { normalizeAccountType, canAccess, isMarketer } from "@/lib/roles";
import { issuerMarks } from "@/lib/subscription";
import { getOfficeContext } from "@/lib/office-context";
import { effectiveVatProperty } from "@/lib/contracts";
import { limitsFor, productProfile, toWire } from "@/lib/entitlements";
import { withClockSkewRetry, isClockSkew, isTransient } from "@/lib/db-retry";
import RetryScreen from "@/components/RetryScreen";
import { fetchAllRows, fetchRowsByIds } from "@/lib/fetch-all";

export const metadata = { title: "العقارات — وثيق" };

export const dynamic = "force-dynamic";

export default async function PropertyPage() {
  const supabase = createClient();
  const { data: { user: u } } = await supabase.auth.getUser();
  if (!u) redirect("/login");

  // حماية: هل يملك هذا الحساب صلاحية لوحة الأملاك؟
  const { data: prof, error: profErr } = await withClockSkewRetry(() =>
    supabase.from("profiles").select("account_type, role").eq("id", u.id).maybeSingle());

  /**
   * لا تبتلع خطأ الاستعلام — نفس حماية /dashboard الرئيسية.
   * فشل القراءة العابر (شبكة، جلسة باردة، انحراف ساعة) بدون هذا
   * الفحص يُقرأ «حساب بلا نوع» فيُرمى صاحب الحساب المكتمل إلى
   * شاشة الترحيب. الخطأ الصريح أهون: تحديث الصفحة يحلّه، ويصلنا أثره.
   */
  /* انحراف الساعة بعد المحاولات: شاشة لطيفة تعيد التحميل تلقائيًّا بدل صفحة خطأ */
  /* المهلة والبوابة عابرتان مثل انحراف الساعة: شاشة تعيد المحاولة أفضل من
     صفحة خطأ خادم — المستخدم لا يفهم «504» ولا ذنب له فيها. */
  if (profErr && isTransient(profErr.message)) return <RetryScreen detail={profErr.message} />;
  if (profErr) throw new Error(`تعذّر قراءة ملف الحساب: ${profErr.message}`);
  let type = normalizeAccountType(prof || {});
  /**
   * لا نوع في ملفه ≠ حساب جديد بالضرورة: قد يكون موظفًا في مكتب (v9).
   * نسأل «أين أعمل؟» قبل رميه لشاشة الترحيب — فيدخل لوحة مكتبه
   * بنوع حساب المكتب، وسياسات القاعدة تحدّ ما يفعله هناك.
   */
  if (!type) {
    const { data: office } = await supabase.rpc("watheq_my_office");
    const m = Array.isArray(office) ? office[0] : office;
    type = normalizeAccountType({ account_type: m?.account_type } as any);
  }
  if (!type) redirect("/onboarding");
  if (!canAccess(type, "property")) redirect("/dashboard/association");
  if (isMarketer(type)) redirect("/dashboard/property/listings");   // المسوّق: لا عقارات ولا عقود
  if (type === "both") {
    await supabase.from("profiles").update({ last_dashboard: "property" }).eq("id", u.id);
  }

  /**
   * الوحدات تُجلب على دفعات لا مضمّنة: Supabase يقصّ عند 1000 صف بصمت،
   * ومكتب بمئات الوحدات كان قد يرى بعضها فقط وتُحسب أرقامه ناقصة بلا تحذير.
   * الملاحظات تبقى مضمّنة بحدّ 100 لكل عقار (لا تدخل في أي حساب).
   */
  const { data: propsRaw } = await supabase
    .from("properties")
    .select("*, property_notes(*)")
    .order("created_at", { ascending: false })
    .order("note_date", { ascending: false, referencedTable: "property_notes" })
    .limit(100, { referencedTable: "property_notes" });

  const allTenants = await fetchRowsByIds(supabase, "tenants", "*", "property_id", (propsRaw || []).map((p: any) => p.id),
    (q: any) => q.order("created_at", { ascending: true }));
  const byProp: Record<string, any[]> = {};
  allTenants.forEach((t: any) => { (byProp[t.property_id] ||= []).push(t); });
  const { data: { user } } = await supabase.auth.getUser();
  /* ملف المكتب لا ملف المستخدم: الموظف يُصدر مستندات مكتبه بباقته وهويته */
  const profile = await getOfficeContext(supabase, user!.id);
  if (profile.transientError) return <RetryScreen detail={profile.transientError} />;

  /* (v117) المؤرشف خارج اللوحة كلها — يُعرض في قائمة «المؤرشفة» تحتها للاسترجاع.
     (10 ديسمبر) الضريبة تُحتسب فقط برقم ضريبي صحيح للمؤجّر — effectiveVatProperty */
  const properties = (propsRaw || []).filter((p: any) => !p.archived_at)
    .map((p: any) => effectiveVatProperty({ ...p, tenants: byProp[p.id] || [] }, profile.vat_number || null));
  const archived = (propsRaw || []).filter((p: any) => p.archived_at)
    .map((p: any) => ({ id: p.id as string, name: (p.name || "عقار") as string, archived_at: p.archived_at as string, units: (byProp[p.id] || []).length }));
  /* (تدقيق 5 #8) كشوف الفترات السابقة تشمل المؤرشف لأشهره قبل الأرشفة — كان كشف أكتوبر لعقار
     أُرشف في ديسمبر يصدر بلا تحصيله وأتعابه، ودفتر المكتب ما زال يحسبها */
  const archivedFull = (propsRaw || []).filter((p: any) => p.archived_at)
    .map((p: any) => effectiveVatProperty({ ...p, tenants: byProp[p.id] || [] }, profile.vat_number || null));

  // ثلاث حالات: مشترك = مستند نظيف · تجربة نشطة = سطر «أُنشئ عبر وثيق» · انتهت بلا اشتراك = علامة مائية
  const { trial, expired } = issuerMarks(productProfile(profile, "property"));
  /* الحدود تُطبَّق في الواجهة حين تُحسب من القاعدة فقط (v67) — وإلا القاعدة وحدها تمنع */
  const limits = profile.enforced ? toWire(limitsFor(profile, "property")) : undefined;

  // ⚖️ التزامات المكتب انتقلت إلى «نظرة عامة» — للمكتب كله لا لعقار واحد.

  return <>
    <PropertyView dueSoonDays={(profile as any)?.due_soon_days} dueImminentDays={(profile as any)?.due_imminent_days} expiringDays={(profile as any)?.expiring_days} initial={properties} orgName={profile?.org_name || ""}
    issuer={{ ...(profile || {}), trial, expired }} limits={limits} archivedFull={archivedFull} />
    <ArchivedProperties items={archived} />
  </>;
}
