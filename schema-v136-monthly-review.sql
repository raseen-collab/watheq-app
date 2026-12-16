-- schema-v136 — «🗓️ مراجعة الشهر»: بنود أخفاها المكتب بـ«صحيح، لا خطأ» (15 ديسمبر 2026)
--
-- صفحة «مراجعة الشهر» (/dashboard/review) تعرض كل شهر ما يحتاج نظرة: أخطاء البيانات، ودفعات
-- ومصروفات تبدو غير صحيحة، ومتأخرًا بلا دفعات. زر «صحيح، لا خطأ» يُخفي البند للمكتب كله
-- (مشترك بين الموظفين). المفتاح يحمل بصمة القيم التي بُني عليها البند — فإن تغيّرت البيانات
-- تغيّر المفتاح وعاد البند وحده؛ لا حاجة لأي منطق هنا غير الحفظ.
--
-- لا property_id في الجدول: المفتاح نص مُجزّأ (hash) لا يحمل اسمًا ولا مبلغًا، فلا حاجة لـzz_scope.
-- لا security definer: الصلاحيات كلها في RLS بالدوال القائمة (watheq_can_read، watheq_perm).
-- آمن لإعادة التشغيل. لا يمسّ أي جدول قائم.

create table if not exists public.review_dismissals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,     -- المكتب
  item_key text not null check (char_length(item_key) between 1 and 200),
  month date not null,                                                         -- الشهر الذي أُخفي منه (أوله)
  dismissed_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint review_dismissals_once unique (user_id, item_key)
);
-- (16 ديسمبر، قرار عبيد) «صحيح، لم يدفع» من صف «⚡ اليوم» يُحفظ هنا أيضًا: item_key = 'snooze:<tenantId>'
-- و until = حتى متى لا يُسأل عنه (شهر). كان في المتصفح فقط فلا تراه الأجهزة الأخرى ولا رسالة تليجرام.
alter table public.review_dismissals add column if not exists until date;
create index if not exists review_dismissals_user_idx on public.review_dismissals (user_id, created_at desc);

alter table public.review_dismissals enable row level security;

drop policy if exists review_dismissals_read on public.review_dismissals;
create policy review_dismissals_read on public.review_dismissals for select
  using (watheq_can_read(user_id));

-- يُخفي من يستطيع العمل في المكتب (صلاحية «الملاحظات»: المدير والمحصّل افتراضيًّا)، وباسمه هو
drop policy if exists review_dismissals_ins on public.review_dismissals;
create policy review_dismissals_ins on public.review_dismissals for insert
  with check (watheq_perm(user_id, 'add_notes') and dismissed_by = (select auth.uid()));

-- «تراجع»: صاحب الإخفاء نفسه، أو صاحب المكتب
drop policy if exists review_dismissals_del on public.review_dismissals;
create policy review_dismissals_del on public.review_dismissals for delete
  using (watheq_perm(user_id, 'add_notes') and (dismissed_by = (select auth.uid()) or user_id = (select auth.uid())));

-- لا تعديل: الإخفاء يُحذف ويُعاد، لا يُغيَّر
revoke all on public.review_dismissals from anon;
revoke update, truncate on public.review_dismissals from authenticated;
grant select, insert, delete on public.review_dismissals to authenticated;

-- سجل الحركات (v103) كبقية الجداول
drop trigger if exists zzz_audit_iu on public.review_dismissals;
create trigger zzz_audit_iu after insert or update on public.review_dismissals
  for each row execute function watheq_audit('user');
drop trigger if exists zzz_audit_d on public.review_dismissals;
create trigger zzz_audit_d before delete on public.review_dismissals
  for each row execute function watheq_audit('user');
