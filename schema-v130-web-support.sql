-- ============================================================
-- وثيق — v130: الدعم الفني داخل الموقع (12 ديسمبر 2026)
--
-- موظف الدعم الآلي (v109) كان ينتظر شريحة برقم مستقل للواتساب. صار يستقبل
-- الأسئلة من داخل التطبيق أيضًا: قناة «web» جهة اتصالها حساب السائل نفسه.
--
-- تعديل قيد واحد فقط (إضافة قيمة مسموحة) — لا يمس بيانات ولا يحذف شيئًا.
-- الجداول تبقى للخادم فقط كما في v109 (RLS بلا سياسات، بلا صلاحيات للمتصفح).
-- آمن لإعادة التشغيل.
-- ============================================================

alter table public.support_threads drop constraint if exists support_threads_channel_check;
alter table public.support_threads add constraint support_threads_channel_check
  check (channel in ('whatsapp', 'email', 'web'));

comment on column public.support_threads.contact is
  'واتساب: 9665XXXXXXXX · بريد: lower(email) · web: معرّف حساب السائل (auth.users.id)';
