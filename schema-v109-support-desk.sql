-- ============================================================
-- وثيق — v109: مكتب الدعم الفني (6 ديسمبر 2026)
--
-- وكيل دعم (Sonnet) يرد على المشتركين عبر واتساب (والبريد لاحقًا)، ومراجع (Opus)
-- لا يخرج ردّ ولا إصلاح إلا بموافقته، وعبيد لا يصله إلا ما يحتاج قراره.
--
--   support_threads   محادثة لكل جهة اتصال وقناة
--   support_messages  كل رسالة واردة/صادرة (والفويس: نصّه وثقة التحويل)
--   support_events    سجل كل خطوة: أدوات الوكيل، حكم المراجع، التصعيد، الإرسال
--
-- الجداول للخادم فقط (service_role عبر مسارات /api/support) — لا وصول للمتصفح:
-- RLS مفعّل بلا سياسات، وتُسحب كل الصلاحيات من anon وauthenticated.
-- إضافة جداول جديدة فقط — لا يمس أي جدول قائم. آمن لإعادة التشغيل. لا يحذف بيانات.
-- ============================================================

create table if not exists public.support_threads (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('whatsapp', 'email')),
  contact text not null,                       -- واتساب: 9665XXXXXXXX · بريد: lower(email)
  contact_name text,
  user_id uuid references auth.users(id) on delete set null,   -- المكتب إن عُرف من الرقم/البريد
  status text not null default 'open' check (status in ('open', 'waiting_owner', 'closed')),
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  owner_active_until timestamptz,             -- عبيد يرد بنفسه من تطبيق واتساب: الوكيل يسكت في هذه المحادثة حتى هذا الوقت
  processing_until timestamptz,               -- قفل: معالج واحد للمحادثة في الوقت نفسه
  created_at timestamptz not null default now(),
  unique (channel, contact)
);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads(id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  kind text not null default 'text' check (kind in ('text', 'voice', 'image', 'document', 'other')),
  body text,                                   -- النص (أو نص الفويس بعد التحويل)
  stt_confidence numeric,                      -- 0..1 للفويس فقط
  media_id text,
  provider_msg_id text,                        -- wamid — يمنع معالجة الرسالة مرتين إن أعاد ميتا الإرسال
  author text check (author in ('customer', 'agent', 'owner', 'system')),
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists support_messages_provider_uq on public.support_messages(provider_msg_id) where provider_msg_id is not null;
create index if not exists support_messages_thread_idx on public.support_messages(thread_id, created_at);

create table if not exists public.support_events (
  id bigint generated always as identity primary key,
  thread_id uuid references public.support_threads(id) on delete cascade,
  actor text not null check (actor in ('agent', 'reviewer', 'owner', 'system')),
  type text not null,                          -- tool · draft · review · sent · escalated · stt_unclear · bug_report · error
  detail jsonb,
  tg_message_id bigint,                        -- رسالة التصعيد في تليجرام: ردّ عبيد عليها يُرسل للعميل
  created_at timestamptz not null default now()
);
create index if not exists support_events_thread_idx on public.support_events(thread_id, created_at);
create index if not exists support_events_tg_idx on public.support_events(tg_message_id) where tg_message_id is not null;

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_events enable row level security;

revoke all on public.support_threads, public.support_messages, public.support_events from public, anon, authenticated;
grant all on public.support_threads, public.support_messages, public.support_events to service_role;
