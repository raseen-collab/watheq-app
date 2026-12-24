import { effectiveVatProperty } from "@/lib/contracts";
import { createClient } from "@/lib/supabase-server";
import { fetchAllRows, fetchRowsByIds } from "@/lib/fetch-all";
import { redirect } from "next/navigation";
import Link from "next/link";
import PortfolioView from "@/components/PortfolioView";
import { issuerMarks } from "@/lib/subscription";
import { getOfficeContext } from "@/lib/office-context";
import { productProfile } from "@/lib/entitlements";
import RetryScreen from "@/components/RetryScreen";

export const metadata = { title: "نظرة عامة — وثيق" };

export const dynamic = "force-dynamic";

/** نظرة عامة على المحفظة كلها — لمكتب بعشرات العقارات */
export default async function OverviewPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  /* ملف المكتب لا ملف المستخدم: الموظف يُصدر مستندات مكتبه بباقته وهويته */
  const profile = await getOfficeContext(supabase, user.id);
  if (profile.transientError) return <RetryScreen detail={profile.transientError} />;

  // الوحدات على دفعات — لا قصّ صامت عند 1000 صف (انظر lib/fetch-all.ts)
  const { data: propsRaw } = await supabase
    .from("properties").select("*, property_notes(id, text, due_date, done_at, unit)").is("archived_at", null)
    .order("created_at", { ascending: false }).limit(200, { referencedTable: "property_notes" });   // (v117) المؤرشف خارج النظرة العامة
  const allTenants = await fetchRowsByIds(supabase, "tenants", "*", "property_id", (propsRaw || []).map((p: any) => p.id));
  const byProp: Record<string, any[]> = {};
  allTenants.forEach((t: any) => { (byProp[t.property_id] ||= []).push(t); });
  const properties = (propsRaw || []).map((p: any) => effectiveVatProperty({ ...p, tenants: byProp[p.id] || [] }, (profile as any).vat_number || null));

  /* التزامات المكتب (عقود الوساطة/الإعلانات/فال) — للمكتب كله لا لعقار، فمكانها
     هنا لا قائمة «مستندات» في صفحة العقار. قبل schema-v6 لا جدول: نمرّر [] */
  const { data: compliance } = await supabase.from("compliance_items").select("*")
    .order("end_date", { ascending: true, nullsFirst: false });
  const { trial, expired } = issuerMarks(productProfile(profile, "property"));

  const windows = {
    soon: Number((profile as any)?.due_soon_days) || 10,
    imminent: Number((profile as any)?.due_imminent_days) || 5,
    expiring: Number((profile as any)?.expiring_days) || 60,
  };

  return (
    <main className="max-w-6xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="font-display font-bold text-deep text-xl">نظرة عامة على المحفظة</h1>
          <p className="text-xs text-muted">كل العقارات في صفحة واحدة — ما يحتاج إجراءً، وبحث في كل المستأجرين.</p>
        </div>
        <Link href="/dashboard/property" className="btn btn-ghost text-sm">→ لوحة العقارات</Link>
      </div>
      <PortfolioView properties={properties as any[]} windows={windows} compliance={compliance || []} orgName={(profile as any)?.org_name || ""}
        issuer={{ ...(profile || {}), trial, expired }} />
    </main>
  );
}
