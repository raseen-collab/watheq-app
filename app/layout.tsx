import type { Metadata, Viewport } from "next";
import PWARegister from "@/components/PWARegister";
import FloatingMenu from "@/components/FloatingMenu";
import HelpAssistant from "@/components/HelpAssistant";
import WqAnalytics from "@/components/WqAnalytics";
import ConfirmHost from "@/components/ConfirmHost";
import ModalKeys from "@/components/ModalKeys";
import Link from "next/link";
import { createClient } from "@/lib/supabase-server";
import "./globals.css";

export const metadata: Metadata = {
  title: "وثيق — لوحة التحكم",
  description: "منصة وثيق لإدارة جمعيات الملاك والأملاك",
  applicationName: "وثيق",
  // شاشة كاملة بلا شريط عنوان المتصفح عند التثبيت على آيفون
  appleWebApp: { capable: true, title: "وثيق", statusBarStyle: "default" },
  // النسخة الحديثة من الوسم؛ apple-mobile-web-app-capable وحدها صارت مهجورة
  other: { "mobile-web-app-capable": "yes" },
  icons: {
    icon: [{ url: "/icons/icon-v2-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/apple-touch-icon-v2.png", sizes: "180x180", type: "image/png" }],
  },
};

/** لون شريط النظام في الوضع المثبَّت */
export const viewport: Viewport = {
  themeColor: "#0E3A37",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const pill: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "7px",
  borderRadius: "999px", padding: "9px 15px",
  fontSize: ".78rem", fontWeight: 600, textDecoration: "none",
  boxShadow: "0 6px 18px -8px rgba(0,0,0,.5)", whiteSpace: "nowrap",
};

/** يطبّق الوضع قبل رسم الصفحة — يمنع وميض الأبيض عند التحميل */
const THEME_INIT = `(function(){try{
var t=localStorage.getItem("watheq_theme");
if(!t)t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
if(t==="dark")document.documentElement.setAttribute("data-theme","dark");
}catch(e){}})();`;

/* إخفاء الأزرار العائمة أثناء التمرير لأسفل على الجوال — تعود عند التمرير
   لأعلى أو التوقف. بدونها تغطّي آخر سطرين من كل قائمة أثناء القراءة. */
const fabScroll = `(function(){
  if (window.innerWidth > 640) return;
  var last = 0, t;
  addEventListener("scroll", function(){
    var y = window.scrollY || 0;
    if (y > last + 8 && y > 80) document.body.classList.add("wq-scrolling");
    else if (y < last - 8) document.body.classList.remove("wq-scrolling");
    last = y;
    clearTimeout(t); t = setTimeout(function(){ document.body.classList.remove("wq-scrolling"); }, 900);
  }, { passive: true });
})();`;

/* بكسل إعلانات X (معرّف البكسل: rearl) — يقيس زيارات الحملات المدفوعة.
   ملف uwt.js يُحمَّل async فلا يؤخّر رسم الصفحة.
   30 سبتمبر 2026: كان يُحمَّل في كل المسارات بما فيها /dashboard و/admin
   و/r/* — أي سكربت طرف ثالث داخل صفحات فيها أسماء مستأجرين ومبالغ.
   صار قائمة سماح بالمسار: صفحات الدخول والتجربة والأدوات العامة، و/onboarding
   لأن حدث «تسجيل مكتمل» يُطلق منها. كل انتقال للّوحة تنقّل صلب
   (window.location.assign) فلا يبقى السكربت محمَّلًا بعد الخروج من هذه الصفحات. */
const X_PIXEL = `(function(){var p=location.pathname;
if(!/^\\/(login|demo|onboarding|tools)(\\/|$)/.test(p))return;
!function(e,t,n,s,u,a){e.twq||(s=e.twq=function(){s.exe?s.exe.apply(s,arguments):s.queue.push(arguments);
},s.version='1.1',s.queue=[],u=t.createElement(n),u.async=!0,u.src='https://static.ads-twitter.com/uwt.js',
a=t.getElementsByTagName(n)[0],a.parentNode.insertBefore(u,a))}(window,document,'script');
twq('config','rearl');})();`;

/* (28 نوفمبر 2026) Microsoft Clarity — تسجيلات استخدام مجهولة لصفحات العرض التجريبي والدخول فقط.
   الإخفاء «Strict» (كل النصوص مخفية) والكوكيز مطفأة من إعدادات المشروع.
   لا يعمل داخل الحسابات: الدخول ينتقل بتنقّل صلب (location.assign) فتنتهي الجلسة قبل اللوحة. */
const CLARITY = `(function(){var p=location.pathname;
if(!/^\\/(login|demo)(\\/|$)/.test(p))return;
(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","zkt63ddzhn");
var iv=setInterval(function(){if(!/^\\/(login|demo)(\\/|$)/.test(location.pathname)){try{window.clarity("stop");}catch(e){}clearInterval(iv);}},1500);})();`;

const THEME_TOGGLE = `(function(){
var K="watheq_theme";
document.addEventListener("click",function(e){
  var b=e.target.closest&&e.target.closest("[data-wq-theme]");
  if(!b)return; e.preventDefault();
  var d=document.documentElement.getAttribute("data-theme")==="dark";
  if(d)document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme","dark");
  try{localStorage.setItem(K,d?"light":"dark");}catch(err){}
});
})();`;

/**
 * (29 أكتوبر 2026) حارس <label> — خطأ صامت وُجد في دراسة الاستخدام.
 * المتصفح يحوّل أي نقرة على نصّ <label> إلى نقرة على «أول عنصر قابل للربط» بداخله،
 * والأزرار قابلة للربط: لمس عنوان «دورة السداد» كان يجعل الدورة «يومي»، ولمس عنوان
 * «بداية العقد» يبدّل التقويم، ولمس نصّ تنبيه داخل حقل يضغط زرًّا لا علاقة له به —
 * بلا أي إشارة. عشرة مكوّنات تلفّ حقولها بـ<label>؛ حارس واحد هنا يغطيها كلها ومن
 * يأتي بعدها: حين يكون المربوط زرًّا والنقرة على نصّ لا على عنصر تفاعلي، تُلغى.
 * الخانات (input/select) لا تتأثر — لمس عنوانها يبقى يركّزها.
 */
const LABEL_GUARD = `(function(){
document.addEventListener("click",function(e){
  var t=e.target; if(!t||!t.closest)return;
  var l=t.closest("label"); if(!l)return;
  var c=l.control; if(!c||c.tagName!=="BUTTON")return;
  if(t.closest("button,a,input,select,textarea,summary"))return;
  e.preventDefault();
},true);
})();`;

/**
 * أزرار عائمة:
 *  • الوضع الليلي — لكل زائر
 *  • المستشار     — لكل مستخدم مسجّل دخوله
 *  • الإدارة      — لأصحاب المعرّفات في ADMIN_USER_IDS فقط
 *
 * التحقّق من الإدارة يتمّ على السيرفر: غير المصرّح له لا يصله الرابط
 * في صفحة HTML أصلًا. وأي خطأ يُبتلع بصمت حتى لا يتعطّل التطبيق.
 */
async function FloatingLinks() {
  let uid: string | null = null;
  let isAdmin = false;
  try {
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    uid = data?.user?.id ?? null;
    const allowed = (process.env.ADMIN_USER_IDS || "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    isAdmin = !!uid && allowed.length > 0 && allowed.includes(uid);
  } catch {
    /* تجاهل */
  }

  /* زرّ واحد بقائمة بدل خمسة — انظر components/FloatingMenu.tsx */
  return <FloatingMenu isAdmin={isAdmin} signedIn={!!uid} />;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    /* suppressHydrationWarning ضروري: THEME_INIT يضيف data-theme على
       <html> قبل أن يرطّب React، فيرى React سمة لم يرسلها الخادم. */
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@400;500;600;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet" />
        <script dangerouslySetInnerHTML={{ __html: X_PIXEL }} />
        <script dangerouslySetInnerHTML={{ __html: CLARITY }} />
      </head>
      <body>
        <PWARegister />
        {children}
        <FloatingLinks />
        {/* مساعد الموقع — يجيب من قاعدة معرفة مكتوبة؛ والمطابقة الذكية (v100) تختار منها فقط */}
        <HelpAssistant />
        <script dangerouslySetInnerHTML={{ __html: fabScroll }} />
        <script dangerouslySetInnerHTML={{ __html: LABEL_GUARD }} />
        <WqAnalytics />
        {/* (24 نوفمبر 2026) نوافذ التأكيد والتنبيه بتصميم وثيق بدل نوافذ المتصفح */}
        <ConfirmHost />
        <ModalKeys />
      </body>
    </html>
  );
}
