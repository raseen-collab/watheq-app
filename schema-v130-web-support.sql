-- ============================================================
-- وثيق — v130: الدعم الفني داخل الموقع وعلى تليجرام (12–13 ديسمبر 2026)
--
-- موظف الدعم الآلي (v109) كان ينتظر شريحة برقم مستقل للواتساب. صار يستقبل
-- الأسئلة من داخل التطبيق أيضًا: قناة «web» جهة اتصالها حساب السائل نفسه.
--
-- وعلى بوت تليجرام نفسه (قناة «telegram»، جهة الاتصال رقم المحادثة): مجاني وبلا رقم.
-- وعلى حساب عبيد الشخصي في تليجرام عبر «تليجرام للأعمال» (قناة «telegram_biz»).
--
-- تعديل قيد (إضافة ثلاث قيم مسموحة) + عمودان اختياريان — لا يمس بيانات ولا يحذف شيئًا.
-- الجداول تبقى للخادم فقط كما في v109 (RLS بلا سياسات، بلا صلاحيات للمتصفح).
-- آمن لإعادة التشغيل.
-- ============================================================

alter table public.support_threads drop constraint if exists support_threads_channel_check;
alter table public.support_threads add constraint support_threads_channel_check
  check (channel in ('whatsapp', 'email', 'web', 'telegram', 'telegram_biz'));

-- تليجرام: البوت نفسه يبحث عن المستأجرين بأي نص. «🛟 الدعم الفني» يفتح جلسة
-- قصيرة تذهب فيها الرسائل للدعم بدل البحث، وتنتهي بزر «انتهيت» أو بعد 30 دقيقة.
alter table public.support_threads add column if not exists session_until timestamptz;

-- «تليجرام للأعمال»: عبيد يربط البوت بحسابه الشخصي، فيرد الموظف على رسائل وثيق هناك.
-- الرد يحتاج معرّف الاتصال. قناة telegram_biz جهة اتصالها معرّف العميل في تليجرام.
alter table public.support_threads add column if not exists business_connection_id text;

comment on column public.support_threads.contact is
  'واتساب: 9665XXXXXXXX · بريد: lower(email) · web: معرّف حساب السائل (auth.users.id) · telegram: رقم المحادثة';
