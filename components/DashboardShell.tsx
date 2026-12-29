"use client";
import { Logo } from "@/components/Logo";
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
    <div className="min-h-screen bg-paper wide:flex wide:items-start">
      {/* (26 ديسمبر 2026) الشاشات العريضة: الأقسام عمود ثابت على اليمين، كما في تطبيقات الكمبيوتر —
          الشاشة عريضة وقصيرة، والشريط العلوي كان يأكل من ارتفاعها ويترك عرضها فارغًا. نفس الأزرار والأسماء. */}
      <header className="wq-chrome text-deep wq-safe-top overflow-x-hidden wide:sticky wide:top-0 wide:h-screen wide:w-[212px] wide:shrink-0 wide:overflow-y-auto wide:flex wide:flex-col wide:gap-4 wide:px-3 wide:!py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-2.5 pb-1.5 wide:contents">
          {brand ? (
            <Link href="/dashboard" className="flex items-center gap-2.5 font-display font-bold hover:opacity-90 min-w-0 wide:px-2" title={brand.name}>
              {brand.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={brand.logo} alt={`شعار ${brand.name}`} className="w-10 h-10 rounded-lg bg-white object-contain p-0.5 shrink-0" />
              ) : (
                <span className="w-10 h-10 rounded-lg bg-deep2 grid place-items-center text-goldSoft shrink-0">{brand.name.trim().charAt(0)}</span>
              )}
              <div className="min-w-0">
                <div className="truncate max-w-[60vw] sm:max-w-[260px] wide:max-w-[130px]">{brand.name}</div>
                <div className="text-[.65rem] font-normal text-muted -mt-0.5">
                  {marketer ? "المسوّق العقاري" : onProperty ? "إدارة الأملاك" : "جمعية الملاك"} · عبر وثيق
                </div>
              </div>
            </Link>
          ) : (
            <a href="https://watheqapp.com" className="flex items-center gap-2.5 font-display font-bold hover:opacity-90 wide:px-2" title="العودة إلى موقع وثيق">
              <div>
                <Logo height={28} />
                <div className="text-[.65rem] font-normal text-muted mt-1">
                  {marketer ? "المسوّق العقاري" : onProperty ? "إدارة الأملاك" : "جمعية الملاك"}
                </div>
              </div>
            </a>
          )}

          {/* مبدّل اللوحتين — للحساب المزدوج فقط */}
            {showSwitcher && allProps && (
              <div className="flex gap-1 bg-deep/[.06] rounded-xl p-1 max-w-full wide:grid wide:grid-cols-2 wide:text-center" role="tablist" aria-label="تبديل اللوحة">
                <Link href="/dashboard/property" role="tab" aria-selected={onProperty}
                  className={`px-2.5 sm:px-3.5 wide:px-1 py-1.5 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    onProperty ? "wq-seg-on text-deep" : "text-deep/80 hover:text-deep"}`}>
                  🏢 الأملاك
                </Link>
                <Link href="/dashboard/association" role="tab" aria-selected={!onProperty}
                  className={`px-2.5 sm:px-3.5 wide:px-1 py-1.5 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    !onProperty ? "wq-seg-on text-deep" : "text-deep/80 hover:text-deep"}`}>
                  🏗️ الجمعية
                </Link>
              </div>
            )}

          {/* (29 ديسمبر 2026) بجانب الشعار: كان وحده يفتح صفًّا ثانيًا من الأقسام في كل صفحة */}
          <button type="button" aria-expanded={moreNav} onClick={() => setMoreNav(!moreNav)}
            className="lg:hidden ms-auto inline-flex items-center min-h-[40px] px-2.5 rounded-lg text-sm font-semibold text-goldInk hover:bg-deep/5">
            {moreNav ? "أقل ▴" : nav.length > 5 ? "المزيد ▾" : "الحساب والمساعدة ▾"}
          </button>

          {/* على الجوال: المساعدة والإعدادات والخروج مع «المزيد» — كانت صفًّا دائمًا فوق كل صفحة */}
          <div className={`${moreNav ? "flex" : "hidden"} lg:flex flex-wrap items-center gap-2 text-sm order-4 lg:order-none w-full lg:w-auto wide:order-4 wide:w-full wide:mt-auto wide:flex-col wide:items-stretch wide:gap-0.5 wide:border-t wide:border-deep/10 wide:pt-3 wide:text-start`}>
            {/* (24 نوفمبر 2026 — تقييم P2-8) المساعدة كانت مخفية داخل زرّ الترس العائم — صارت ظاهرة في الشريط */}
            <InstallChip />
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("watheq:help"))}
              className="text-deep hover:text-deep text-sm min-h-[44px] px-1 whitespace-nowrap wide:px-2.5 wide:min-h-[36px] wide:rounded-lg wide:hover:bg-deep/5 wide:text-start">❓ مساعدة</button>
            {/* (28 نوفمبر) الموظف له «حسابي» (كلمة المرور) — إعدادات المكتب لصاحبه وحده */}
            <Link href="/settings" className="text-deep hover:text-deep text-sm min-h-[44px] inline-flex items-center px-1 wide:px-2.5 wide:min-h-[36px] wide:rounded-lg wide:hover:bg-deep/5 wide:text-start">{isOwner ? "الإعدادات" : "حسابي"}</Link>
            {/* (22 نوفمبر 2026) بلاغ مشكلة — الصفحة والجهاز يُرفقان تلقائيًّا */}
            <ReportProblem className="text-deep hover:text-deep text-sm whitespace-nowrap wide:px-2.5 wide:min-h-[36px] wide:rounded-lg wide:hover:bg-deep/5 wide:text-start" />
            <span className="text-muted hidden sm:inline max-w-[130px] truncate wide:max-w-full wide:px-2.5 wide:pt-1">{userName}</span>
            <button onClick={signOut} className="btn justify-center text-sm bg-deep/[.06] text-deep hover:bg-deep/10 ">خروج</button>
          </div>
        </div>
        {/* (26 ديسمبر 2026) كان الشريط أربعة صفوف (≈220px) على اللابتوب: ثلث الشاشة قبل أول رقم.
            صار صفّين: الهوية والحساب، ثم الأقسام في سطر واحد. على الجوال: الأربعة الأكثر استعمالًا
            + القسم المفتوح، والباقي تحت «المزيد» — بلا سطر مقصوص ولا أربعة أسطر من الأزرار. */}
        <nav aria-label="أقسام اللوحة" className="max-w-6xl mx-auto px-3 sm:px-4 pb-2 flex flex-wrap gap-1 sm:gap-0.5 wide:order-3 wide:mx-0 wide:w-full wide:p-0 wide:flex-col wide:flex-nowrap">
          {nav.map((n, i) => (
            <Link key={n.href} href={n.href} aria-current={pathname === n.href ? "page" : undefined}
              className={`${moreNav || pathname === n.href || i < 2 || (i === 2 && !nav.slice(3).some((x) => x.href === pathname)) ? "inline-flex" : i <= 3 ? "hidden sm:inline-flex" : "hidden lg:inline-flex"} items-center min-h-[40px] lg:min-h-[36px] px-2.5 rounded-lg text-sm font-semibold transition whitespace-nowrap wide:min-h-[38px] ${
                pathname === n.href ? "bg-deep/10 text-deep" : "text-deep hover:bg-deep/5"}`}>
              {n.label}
              {n.href === "/dashboard/property/maintenance" && maintOpen > 0 && (
                <span className="ms-1.5 inline-grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-goldSoft text-deep2 text-[11px] font-bold tabular-nums">{maintOpen}</span>
              )}
            </Link>
          ))}
        </nav>
      </header>

      <div className="wide:min-w-0 wide:flex-1">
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

      <main className="max-w-6xl wide:max-w-[1320px] mx-auto p-4 wide:p-6">{offLimits ? <p className="text-sm text-muted p-6 text-center">جارٍ فتح المعروضات…</p> : children}</main>

      <footer className="max-w-6xl mx-auto px-4 pb-8 text-center text-xs text-muted leading-relaxed">
        وثيق أداة تنظيمية تُنشئ <b>نماذج خطابات تذكير وإشعارات</b> لتستخدمها بنفسك.
        لا نقدّم خدمات قانونية، ولا نرفع دعاوى، ولا نستلم أو نحوّل أي مبالغ.
        <br />
        <a href="https://t.me/+966550165210" target="_blank" rel="noreferrer" className="text-gold font-semibold">تليجرام</a>
        {" · "}
        <a href="mailto:watheqdocs@gmail.com" className="text-gold font-semibold">watheqdocs@gmail.com</a>
      </footer>
      </div>

      {/* تواصل الفريق: زر عائم في كل صفحات اللوحة — العدّاد يصل أينما كان المستخدم */}
      <OfficeChat />
    </div>
  );
}
