import { createClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";
import { normalizeAccountType, canAccess } from "@/lib/roles";
import { getOfficeContext } from "@/lib/office-context";
import { withClockSkewRetry, isTransient } from "@/lib/db-retry";
import RetryScreen from "@/components/RetryScreen";
import MonthlyReview from "@/components/MonthlyReview";

export const metadata = { title: "مراجعة الشهر — وثيق" };

export const dynamic = "force-dynamic";

/** 🗓️ مراجعة الشهر (v136): ما يحتاج نظرة في شهر، وملخّص حساباته — بجوار «🔍 فحص البيانات» */
export default async function ReviewPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // نفس حماية لوحة الأملاك (انظر صفحة العهد)
  const { data: profile, error: profileErr } = await withClockSkewRetry(() =>
    supabase.from("profiles").select("account_type, role").eq("id", user.id).maybeSingle());
  if (profileErr && isTransient(profileErr.message)) return <RetryScreen detail={profileErr.message} />;
  if (profileErr) throw new Error(`تعذّر قراءة ملف الحساب: ${profileErr.message}`);

  let type = normalizeAccountType(profile || {});
  if (!type) {
    const { data: office } = await supabase.rpc("watheq_my_office");
    const m = Array.isArray(office) ? office[0] : office;
    type = normalizeAccountType({ account_type: m?.account_type } as any);
  }
  if (!type) redirect("/onboarding");
  if (!canAccess(type, "property")) redirect("/dashboard/association");

  /* الرقم الضريبي ونوافذ الحالة من ملف المكتب — كاللوحة (الموظف يقرؤها عبر watheq_my_entitlements) */
  const office: any = await getOfficeContext(supabase, user.id);
  if (office?.transientError) return <RetryScreen detail={office.transientError} />;

  return (
    <MonthlyReview office={{ vat_number: office?.vat_number ?? null, due_soon_days: office?.due_soon_days ?? null,
      due_imminent_days: office?.due_imminent_days ?? null, expiring_days: office?.expiring_days ?? null }} />
  );
}
