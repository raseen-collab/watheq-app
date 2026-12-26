"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import InstallChip from "@/components/InstallChip";
import { createClient } from "@/lib/supabase-client";
import { trialDaysLeft } from "@/lib/domain";
import { isMarketer, marketerAllowed, type AccountType } from "@/lib/roles";
import type { SubState } from "@/lib/subscription";
import OfficeChat from "@/components/OfficeChat";
import BackupReminder from "@/components/BackupReminder";
import ReportProblem from "@/components/ReportProblem";
import { daysAr } from "@/lib/utils";
import { getOffice, allProperties } from "@/lib/office";

/* أزرار التجديد والاشتراك تفتح صفحة /subscribe (v71) بدل واتساب */

export default function DashboardShell({
  userName, accountType, showSwitcher, trialEndsAt, sub: subAll, subs, isOwner = true, brand = null, selfManaged = false, children,
}: {
  /** (v128) «أدير أملاكي بنفسي»: لا «حسابات المكتب» ولا «المعروضات» في القائمة */
  selfManaged?: boolean;
  /** (v100) هوية المكتب: شعاره واسمه بدل «وثيق» في الترويسة */
  brand?: { name: string; logo: string | null } | null;
  userName: string;
  accountType: AccountType;
  showSwitcher: boolean;
  /** الإعدادات تخصّ المكتب كله — تُخفى عن الموظفين بدل عرض باب مقفل */
  isOwner?: boolean;
  trialEndsAt?: string | null;
  sub?: SubState;
  /** حالة كل منتج (v67): الشريط يتبع اللوحة المفتوحة — الحساب المزدوج له باقتان */
  subs?: { property: SubState; hoa: SubState };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const days = trialDaysLeft(trialEndsAt);
  // كل لوحة لها مستشارها الخاص، فالمسار نفسه يحدّد اللوحة — بلا استثناءات
  /* كان يُحدَّد بوجود «/property» في المسار — فصفحة فحص البيانات
     (/dashboard/health) والمستشار تُعاملان كجمعية: شريط ناقص وعنوان
     فرعي «جمعية الملاك» وسط لوحة أملاك. الصواب: الجمعية هي الاستثناء. */
  const onProperty = !pathname.includes("/association");
  const current = onProperty ? "property" : "association";
  const sub = subs ? (onProperty ? subs.property : subs.hoa) : subAll;

  /* المسوّق العقاري (2 نوفمبر 2026): لوحته صفحة المعروضات وحدها. أي صفحة أخرى
     من اللوحة تُعاد إلى المعروضات — القاعدة تمنع الكتابة في غيرها أصلًا
     (schema-v78)، وهذا يمنع الضياع في صفحات فارغة. */
  const marketer = isMarketer(accountType);
  const offLimits = marketer && !marketerAllowed(pathname);
  useEffect(() => { if (offLimits) router.replace("/dashboard/property/listings"); }, [offLimits, router]);

  /* (v89) موظف مقيَّد بعقارات محددة: تُخفى صفحات المكتب كله (القاعدة تحجب بياناتها أصلًا) */
  const [allProps, setAllProps] = useState(true);
  useEffect(() => { getOffice(createClient()).then((o) => setAllProps(allProperties(o))).catch(() => {}); }, []);
  const OFFICE_WIDE = ["/dashboard/property/ledger", "/dashboard/property/custody", "/dashboard/property/import"];
  /* الفرد لا أتعاب له ولا معروضات للوساطة — الصفحتان تبقيان بروابطهما لمن يحتاجهما */
  const SELF_HIDDEN = ["/dashboard/property/ledger", "/dashboard/property/listings"];

  /* عدّاد طلبات الصيانة المفتوحة بجوار رابطها (v79) — فشل القراءة يُخفي العدّاد فقط */
  const [maintOpen, setMaintOpen] = useState(0);
  const [moreNav, setMoreNav] = useState(false);
  useEffect(() => { setMoreNav(false); }, [pathname]);
  useEffect(() => {
    if (marketer || !onProperty) return;
    const supabase = createClient();
    supabase.from("tenant_requests").select("id", { count: "exact", head: true }).in("status", ["new", "in_progress"])
      .then(({ count, error }) => { if (!error) setMaintOpen(count || 0); });
  }, [marketer, onProperty, pathname]);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  // روابط اللوحة الحالية فقط — لا تزاحم بين عالمين
  const nav = marketer
    ? [{ href: "/dashboard/property/listings", label: "📋 المعروضات والطلبات" }]
    : onProperty
    ? ([
        { href: "/dashboard/property", label: "🏢 عقاراتي" },
        { href: "/dashboard/property/overview", label: "🗂️ نظرة عامة" },
        { href: "/dashboard/property/maintenance", label: "🛠 الصيانة" },
        { href: "/dashboard/property/ledger", label: "📒 حسابات المكتب" },
        { href: "/dashboard/property/custody", label: "🧰 العهد" },
        { href: "/dashboard/health", label: "🔍 فحص البيانات" },
        /* (v136) مراجعة الشهر: ما يحتاج نظرة في شهر + ملخّص حساباته — بجوار فحص البيانات */
        { href: "/dashboard/review", label: "🗓️ مراجعة الشهر" },
        { href: "/dashboard/property/listings", label: "📋 المعروضات" },
        { href: "/dashboard/property/import", label: "📥 رفع Excel" },
        { href: "/dashboard/property/advisor", label: "🧠 المستشار" },
      ] as { href: string; label: string }[]).filter((n) => allProps || !OFFICE_WIDE.includes(n.href))
        .filter((n) => !selfManaged || !SELF_HIDDEN.includes(n.href))
    : [
        { href: "/dashboard/association", label: "🏘️ جمعيتي" },
        { href: "/dashboard/association/advisor", label: "🧠 المستشار" },
      ];

  return (
    <div className="min-h-screen bg-paper">
      <header className="bg-deep text-[#EAF1EE] wq-safe-top overflow-x-hidden">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-2.5 pb-1.5">
          {brand ? (
            <Link href="/dashboard" className="flex items-center gap-2.5 font-display font-bold hover:opacity-90 min-w-0" title={brand.name}>
              {brand.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={brand.logo} alt={`شعار ${brand.name}`} className="w-10 h-10 rounded-lg bg-white object-contain p-0.5 shrink-0" />
              ) : (
                <span className="w-10 h-10 rounded-lg bg-deep2 grid place-items-center text-goldSoft shrink-0">{brand.name.trim().charAt(0)}</span>
              )}
              <div className="min-w-0">
                <div className="truncate max-w-[60vw] sm:max-w-[260px]">{brand.name}</div>
                <div className="text-[.65rem] font-normal text-[#9FB8B3] -mt-0.5">
                  {marketer ? "المسوّق العقاري" : onProperty ? "إدارة الأملاك" : "جمعية الملاك"} · عبر وثيق
                </div>
              </div>
            </Link>
          ) : (
            <a href="https://watheqapp.com" className="flex items-center gap-2.5 font-display font-bold hover:opacity-90" title="العودة إلى موقع وثيق">
              <span className="w-8 h-8 rounded-lg bg-deep2 grid place-items-center text-goldSoft">و</span>
              <div>
                <div>وثيق</div>
                <div className="text-[.65rem] font-normal text-[#9FB8B3] -mt-1">
                  {marketer ? "المسوّق العقاري" : onProperty ? "إدارة الأملاك" : "جمعية الملاك"}
                </div>
              </div>
            </a>
          )}

          {/* مبدّل اللوحتين — للحساب المزدوج فقط */}
            {showSwitcher && allProps && (
              <div className="flex gap-1 bg-white/10 border border-white/15 rounded-xl p-1 max-w-full " role="tablist" aria-label="تبديل اللوحة">
                <Link href="/dashboard/property" role="tab" aria-selected={onProperty}
                  className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    onProperty ? "bg-goldSoft text-deep2" : "text-[#CFE0DB] hover:bg-white/10"}`}>
                  🏢 الأملاك
                </Link>
                <Link href="/dashboard/association" role="tab" aria-selected={!onProperty}
                  className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    !onProperty ? "bg-goldSoft text-deep2" : "text-[#CFE0DB] hover:bg-white/10"}`}>
                  🏗️ الجمعية
                </Link>
              </div>
            )}

          {/* على الجوال: المساعدة والإعدادات والخروج مع «المزيد» — كانت صفًّا دائمًا فوق كل صفحة */}
          <div className={`${moreNav ? "flex" : "hidden"} lg:flex flex-wrap items-center gap-2 text-sm order-4 lg:order-none w-full lg:w-auto`}>
            {/* (24 نوفمبر 2026 — تقييم P2-8) المساعدة كانت مخفية داخل زرّ الترس العائم — صارت ظاهرة في الشريط */}
            <InstallChip />
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("watheq:help"))}
              className="text-[#CFE0DB] hover:text-white text-sm min-h-[44px] px-1 whitespace-nowrap">❓ مساعدة</button>
            {/* (28 نوفمبر) الموظف له «حسابي» (كلمة المرور) — إعدادات المكتب لصاحبه وحده */}
            <Link href="/settings" className="text-[#CFE0DB] hover:text-white text-sm min-h-[44px] inline-flex items-center px-1">{isOwner ? "الإعدادات" : "حسابي"}</Link>
            {/* (22 نوفمبر 2026) بلاغ مشكلة — الصفحة والجهاز يُرفقان تلقائيًّا */}
            <ReportProblem className="text-[#CFE0DB] hover:text-white text-sm whitespace-nowrap" />
            <span className="text-[#9FB8B3] hidden sm:inline max-w-[130px] truncate">{userName}</span>
            <button onClick={signOut} className="btn text-sm bg-white/10 text-[#EAF1EE] hover:bg-white/20 border border-white/15">خروج</button>
          </div>
        </div>
        {/* (26 ديسمبر 2026) كان الشريط أربعة صفوف (≈220px) على اللابتوب: ثلث الشاشة قبل أول رقم.
            صار صفّين: الهوية والحساب، ثم الأقسام في سطر واحد. على الجوال: الأربعة الأكثر استعمالًا
            + القسم المفتوح، والباقي تحت «المزيد» — بلا سطر مقصوص ولا أربعة أسطر من الأزرار. */}
        <nav aria-label="أقسام اللوحة" className="max-w-6xl mx-auto px-3 sm:px-4 pb-2 flex flex-wrap gap-1 sm:gap-0.5">
          {nav.map((n, i) => (
            <Link key={n.href} href={n.href} aria-current={pathname === n.href ? "page" : undefined}
              className={`${i >= 4 && !moreNav && pathname !== n.href ? "hidden lg:inline-flex" : "inline-flex"} items-center min-h-[40px] lg:min-h-[36px] px-2.5 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                pathname === n.href ? "bg-white/15 text-white" : "text-[#CFE0DB] hover:bg-white/10"}`}>
              {n.label}
              {n.href === "/dashboard/property/maintenance" && maintOpen > 0 && (
                <span className="ms-1.5 inline-grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-goldSoft text-deep2 text-[11px] font-bold tabular-nums">{maintOpen}</span>
              )}
            </Link>
          ))}
          <button type="button" aria-expanded={moreNav} onClick={() => setMoreNav(!moreNav)}
              className="lg:hidden inline-flex items-center min-h-[40px] px-2.5 rounded-lg text-sm font-semibold text-goldSoft hover:bg-white/10">
              {moreNav ? "أقل ▴" : nav.length > 5 ? "المزيد ▾" : "الحساب والمساعدة ▾"}
            </button>
        </nav>
      </header>

      {/* (v87) تذكير شهري بحفظ نسخة من البيانات — لصاحب المكتب */}
      {isOwner && <BackupReminder />}
      {/* دورة التذكير بالتجديد: 7 أيام قبل (ذهبي) → سماح 5 أيام (أحمر بعدّاد) → انتهى */}
      {sub?.kind === "paid_soon" && sub.subDaysLeft !== null && (
        <div className="text-center text-sm py-2 px-4 bg-[#FBF1DF] text-[#8a5a11] border-b border-[#EBD9AA]">
          💳 اشتراكك ينتهي {sub.subDaysLeft <= 0 ? "اليوم" : sub.subDaysLeft === 1 ? "غدًا" : `خلال ${daysAr(sub.subDaysLeft)}`}.
          {" "}<Link href="/subscribe" className="underline font-bold">جدّد الآن</Link> ولا ينقطع شيء.
        </div>
      )}
      {sub?.grace && sub.graceDaysLeft !== null && (
        <div className="text-center text-sm py-2 px-4 bg-[#FBE9E7] text-[#8f2b26] border-b border-[#F5C6C2]">
          ⏳ انتهى اشتراكك — كل المزايا تعمل لـ<b>{sub.graceDaysLeft}</b> {sub.graceDaysLeft === 1 ? "يوم" : "أيام"} أخرى، ثم يصير الحساب للقراءة والتصدير فقط حتى التجديد.
          {" "}<Link href="/subscribe" className="underline font-bold">جدّد الآن</Link>
        </div>
      )}
      {sub?.expired && (
        <div className="text-center text-sm py-2 px-4 bg-[#FBE9E7] text-[#8f2b26] border-b border-[#F5C6C2]">
          🔒 {sub.planPaid ? <>انتهى اشتراكك</> : <>انتهت تجربتك المجانية</>} — الحساب الآن <b>للقراءة والتصدير فقط</b>:
          بياناتك كلها محفوظة وتستطيع عرضها وتصديرها، والإضافة والتعديل تعود فور التفعيل.
          والمستندات تخرج الآن بعلامة «نسخة تجريبية — غير معتمدة» حتى التفعيل.{" "}
          <Link href="/subscribe" className="underline font-bold">اشترك الآن</Link>
        </div>
      )}

      {sub?.trial && days !== null && (days <= 30 || marketer) && days > 0 && (
        <div className={`text-center text-sm py-2 px-4 ${
          days <= 5 ? "bg-[#FBE9E7] text-[#8f2b26] border-b border-[#F5C6C2]"
                    : "bg-[#FBF1DF] text-[#8a5a11] border-b border-[#EBD9AA]"}`}>
          🎁 تجربتك المجانية — متبقٍ <b>{days}</b> يومًا{marketer ? "" : " من أصل 30"}. كل المزايا مفعّلة.
          {/* (24 نوفمبر 2026 — تقييم رحلة العميل) ما يظهر على المستندات يُقال مسبقًا لا يُكتشف عند الطباعة */}
          <span className="hidden sm:inline"> مستندات التجربة في آخرها سطر صغير «أُنشئ عبر وثيق».</span>
          {days > 5 && <> <Link href="/subscribe" className="underline font-bold">اختر باقتك</Link></>}
          {days <= 5 && <> بعدها يصير الحساب للقراءة والتصدير فقط، وتخرج المستندات بعلامة «نسخة تجريبية»، حتى تشترك — <Link href="/subscribe" className="underline font-bold">اختر باقتك</Link></>}
        </div>
      )}

      <main className="max-w-6xl mx-auto p-4">{offLimits ? <p className="text-sm text-muted p-6 text-center">جارٍ فتح المعروضات…</p> : children}</main>

      <footer className="max-w-6xl mx-auto px-4 pb-8 text-center text-xs text-muted leading-relaxed">
        وثيق أداة تنظيمية تُنشئ <b>نماذج خطابات تذكير وإشعارات</b> لتستخدمها بنفسك.
        لا نقدّم خدمات قانونية، ولا نرفع دعاوى، ولا نستلم أو نحوّل أي مبالغ.
        <br />
        <a href="https://t.me/+966550165210" target="_blank" rel="noreferrer" className="text-gold font-semibold">تليجرام</a>
        {" · "}
        <a href="mailto:watheqdocs@gmail.com" className="text-gold font-semibold">watheqdocs@gmail.com</a>
      </footer>

      {/* تواصل الفريق: زر عائم في كل صفحات اللوحة — العدّاد يصل أينما كان المستخدم */}
      <OfficeChat />
    </div>
  );
}
