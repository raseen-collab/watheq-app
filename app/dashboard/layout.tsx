import { createClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import { normalizeAccountType, canSwitch } from "@/lib/roles";
import { subState } from "@/lib/subscription";
import { getOfficeContext } from "@/lib/office-context";
import { productSub } from "@/lib/entitlements";
import { withClockSkewRetry, isClockSkew } from "@/lib/db-retry";
import RetryScreen from "@/components/RetryScreen";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile, error: profileErr } = await withClockSkewRetry(() =>
    supabase.from("profiles").select("account_type, role, full_name, org_name, plan, trial_ends_at, subscribed_until, last_dashboard").eq("id", user.id).maybeSingle());

  /**
   * لا تبتلع خطأ الاستعلام — نفس حماية /dashboard الرئيسية.
   * فشل القراءة العابر (شبكة، جلسة باردة، انحراف ساعة) بدون هذا
   * الفحص يُقرأ «حساب بلا نوع» فيُرمى صاحب الحساب المكتمل إلى
   * شاشة الترحيب. الخطأ الصريح أهون: تحديث الصفحة يحلّه، ويصلنا أثره.
   */
  /* انحراف الساعة بعد المحاولات: شاشة لطيفة تعيد التحميل تلقائيًّا بدل صفحة خطأ */
  if (profileErr && isClockSkew(profileErr.message)) return <RetryScreen detail={profileErr.message} />;
  if (profileErr) throw new Error(`تعذّر قراءة ملف الحساب: ${profileErr.message}`);

  let accountType = normalizeAccountType(profile || {});
  /**
   * لا نوع في ملفه ≠ حساب جديد بالضرورة: قد يكون موظفًا في مكتب (v9).
   * نسأل «أين أعمل؟» قبل رميه لشاشة الترحيب — فيدخل لوحة مكتبه
   * بنوع حساب المكتب، وسياسات القاعدة تحدّ ما يفعله هناك.
   */
  let subProfile: any = profile || {};
  let isOwner = true;
  let name = profile?.org_name || profile?.full_name || (user.user_metadata?.name as string) || user.email || "";
  if (!accountType) {
    const { data: office } = await supabase.rpc("watheq_my_office");
    const m = Array.isArray(office) ? office[0] : office;
    accountType = normalizeAccountType({ account_type: m?.account_type } as any);
    if (m?.owner_id) {
      // موظف: اللوحة تُفتح وتُغلق باشتراك مكتبه لا بملفه الشخصي الفارغ،
      // ويظهر اسم المكتب في الترويسة ليعرف أين هو
      subProfile = m;
      name = m.org_name || name;
      isOwner = false;   // الإعدادات تخصّ المكتب — تُخفى عنه
    }
  }
  if (!accountType) redirect("/onboarding");

  /* حالة كل منتج من ملف المكتب (v67): في الحساب المزدوج باقتان، والموظف يرى
     باقة مكتبه. قبل v67 تبقى القراءة القديمة (ملف المستخدم أو watheq_my_office). */
  const ctx = await getOfficeContext(supabase, user.id);
  const entProfile = ctx.enforced ? ctx : { ...subProfile, account_type: accountType };
  const subs = {
    property: productSub(entProfile, "property"),
    hoa: productSub(entProfile, "hoa"),
  };

  /* (v100) هوية المكتب أعلى اللوحة — يفعّلها صاحب المكتب من الإعدادات، ويراها موظفوه */
  const brandName = String((ctx as any).billing_name || (ctx as any).org_name || "").trim();
  const brand = (ctx as any).brand_header && brandName
    ? { name: brandName, logo: (ctx as any).brand_logo || null } : null;

  return (
    <DashboardShell
      brand={brand}
      userName={name}
      accountType={accountType}
      showSwitcher={canSwitch(accountType)}
      trialEndsAt={subProfile?.trial_ends_at}
      sub={subState(subProfile)}
      subs={subs}
      isOwner={isOwner}
      selfManaged={!!(ctx as any).self_managed}
    >
      {children}
    </DashboardShell>
  );
}
