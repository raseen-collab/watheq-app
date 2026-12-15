-- schema-v000 — خط الأساس: جداول كانت موجودة في قاعدة الإنتاج فقط ولا يوجد لها «create table» في أي ملف مخطط بالمستودع
--
-- لقطة مولَّدة قراءةً فقط من فهارس Postgres (pg_catalog) لمشروع الإنتاج بتاريخ 2026-12-14.
-- لا تغيّر شيئًا في الإنتاج: كل جملة «if not exists»، فتشغيلها على قاعدة فيها الجداول لا يفعل شيئًا.
-- على قاعدة فارغة تُنشئ هذه الجداول بأعمدتها وقيودها وفهارسها، ليمكن بناء بيئة جديدة من المستودع.
-- السياسات والمشغّلات معلَّقة (تعليقات) لأن ملفات المخطط اللاحقة تعرّفها؛ والمفاتيح الأجنبية إلى
-- جداول تُعرَّف في ملفات أخرى (properties وowners وtenants…) معلَّقة في آخر الملف تُفعَّل بعد إنشائها.

-- ─── public.advisor_log ───
create table if not exists public.advisor_log (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  asked_on date default CURRENT_DATE not null,
  question text not null,
  answer text,
  risk text default 'normal'::text not null,
  answered boolean default true not null,
  created_at timestamp with time zone default now(),
  constraint advisor_log_pkey PRIMARY KEY (id),
  constraint advisor_risk_allowed CHECK ((risk = ANY (ARRAY['normal'::text, 'high'::text, 'out'::text, 'error'::text]))),
  constraint advisor_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists idx_advisor_day ON public.advisor_log USING btree (user_id, asked_on);
create index if not exists idx_advisor_user ON public.advisor_log USING btree (user_id);
alter table public.advisor_log enable row level security;
-- policy advisor_delete_own: delete to public using ((user_id = ( SELECT auth.uid() AS uid)))
-- policy advisor_insert_own: insert to public with check ((user_id = ( SELECT auth.uid() AS uid)))
-- policy advisor_select_own: select to public using ((user_id = ( SELECT auth.uid() AS uid)))

-- ─── public.compliance_items ───
create table if not exists public.compliance_items (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  property_id uuid,
  kind text not null,
  title text not null,
  ref_no text,
  party text,
  deal_type text,
  exclusive boolean default false,
  platform text,
  start_date date,
  end_date date,
  commission_pct numeric(5,2),
  amount numeric(14,2),
  status text default 'active'::text not null,
  note text,
  created_at timestamp with time zone default now(),
  constraint compliance_items_pkey PRIMARY KEY (id),
  constraint compliance_items_deal_type_check CHECK (((deal_type IS NULL) OR (deal_type = ANY (ARRAY['sale'::text, 'rent'::text])))),
  constraint compliance_items_kind_check CHECK ((kind = ANY (ARRAY['brokerage'::text, 'ad_license'::text, 'fal_license'::text]))),
  constraint compliance_items_status_check CHECK ((status = ANY (ARRAY['active'::text, 'closed'::text]))),
  constraint compliance_items_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists idx_compliance_end ON public.compliance_items USING btree (user_id, end_date);
create index if not exists idx_compliance_prop ON public.compliance_items USING btree (property_id);
create index if not exists idx_compliance_user ON public.compliance_items USING btree (user_id);
alter table public.compliance_items enable row level security;
-- policy compliance_read: select to public using (watheq_can_read(user_id))
-- policy compliance_write: all to public using (watheq_perm(user_id, 'manage_compliance'::text)) with check (watheq_perm(user_id, 'manage_compliance'::text))
-- triggers (غير مضمّنة): watheq_property_office, zz_entitlement_guard, zzz_audit_d, zzz_audit_iu

-- ─── public.listings ───
create table if not exists public.listings (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  code text not null,
  kind text not null,
  offer_type text default 'sale'::text not null,
  title text,
  district text,
  city text,
  price numeric(14,2),
  area numeric(12,2),
  owner_name text,
  owner_phone text,
  source text,
  deed_no text,
  plan_no text,
  parcel_no text,
  street_count integer,
  unit_no text,
  floor_no integer,
  rooms integer,
  baths integer,
  building_age integer,
  furnished boolean default false,
  status text default 'available'::text not null,
  last_confirmed_at date,
  brokerage_id uuid,
  note text,
  created_at timestamp with time zone default now(),
  commission_pct numeric(5,2),
  my_share_pct numeric(5,2),
  owner_authorized boolean,
  authorization_ack_at timestamp with time zone,
  others_marketing boolean default false not null,
  map_url text,
  assigned_to uuid default auth.uid(),
  ad_license_no text,
  ad_license_end date,
  closed_on date,
  final_price numeric(14,2),
  deal_party text,
  deal_commission numeric(14,2),
  marketer_share numeric(14,2),
  constraint listings_pkey PRIMARY KEY (id),
  constraint listings_code_per_user UNIQUE (user_id, code),
  constraint listings_ad_license_len CHECK (((ad_license_no IS NULL) OR (char_length(ad_license_no) <= 40))),
  constraint listings_commission_pct_check CHECK (((commission_pct IS NULL) OR ((commission_pct >= (0)::numeric) AND (commission_pct <= (100)::numeric)))),
  constraint listings_deal_amounts_ok CHECK ((((final_price IS NULL) OR (final_price >= (0)::numeric)) AND ((deal_commission IS NULL) OR (deal_commission >= (0)::numeric)) AND ((marketer_share IS NULL) OR ((marketer_share >= (0)::numeric) AND (marketer_share <= COALESCE(deal_commission, marketer_share)))))),
  constraint listings_deal_party_len CHECK (((deal_party IS NULL) OR (char_length(deal_party) <= 120))),
  constraint listings_kind_check CHECK ((kind = ANY (ARRAY['land'::text, 'apartment'::text, 'villa'::text, 'building'::text, 'shop'::text, 'other'::text]))),
  constraint listings_map_url_chk CHECK (((map_url IS NULL) OR ((length(map_url) <= 500) AND (map_url ~* '^https://((www\.)?google\.[a-z.]{2,8}/maps|maps\.google\.[a-z.]{2,8}/|maps\.app\.goo\.gl/|goo\.gl/maps/)'::text)))),
  constraint listings_my_share_pct_check CHECK (((my_share_pct IS NULL) OR ((my_share_pct >= (0)::numeric) AND (my_share_pct <= (100)::numeric)))),
  constraint listings_offer_type_check CHECK ((offer_type = ANY (ARRAY['sale'::text, 'rent'::text]))),
  constraint listings_source_check CHECK (((source IS NULL) OR (source = ANY (ARRAY['owner'::text, 'broker'::text])))),
  constraint listings_status_check CHECK ((status = ANY (ARRAY['available'::text, 'reserved'::text, 'contracted'::text, 'withdrawn'::text]))),
  constraint listings_brokerage_id_fkey FOREIGN KEY (brokerage_id) REFERENCES compliance_items(id) ON DELETE SET NULL,
  constraint listings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists fk_listings_brokerage_id ON public.listings USING btree (brokerage_id);
create index if not exists idx_listings_confirm ON public.listings USING btree (user_id, last_confirmed_at);
create index if not exists idx_listings_status ON public.listings USING btree (user_id, status);
create index if not exists idx_listings_user ON public.listings USING btree (user_id);
create index if not exists listings_assigned_idx ON public.listings USING btree (user_id, assigned_to);
create index if not exists listings_closed_idx ON public.listings USING btree (user_id, closed_on) WHERE (closed_on IS NOT NULL);
alter table public.listings enable row level security;
-- policy listings_read: select to public using (watheq_can_read(user_id))
-- policy listings_write: all to public using (watheq_perm(user_id, 'manage_listings'::text)) with check (watheq_perm(user_id, 'manage_listings'::text))
-- triggers (غير مضمّنة): aa_assignee_guard, zz_entitlement_guard, zzz_audit_d, zzz_audit_iu

-- ─── public.expenses ───
-- ملاحظة: القيد expenses_category_check في الإنتاج NOT VALID (لم تُفحص الصفوف القديمة عليه)؛ هنا يُنشأ عاديًا لأن الجدول فارغ.
create table if not exists public.expenses (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  property_id uuid not null,
  unit text,
  category text default 'maintenance'::text not null,
  amount numeric(12,2) not null,
  spent_on date default now() not null,
  note text,
  created_at timestamp with time zone default now(),
  created_by uuid default auth.uid(),
  billable boolean default true not null,
  paid_by text default 'collections'::text not null,
  status text default 'paid'::text not null,
  vendor text,
  invoice_no text,
  voucher_no text,
  payee_name text,
  payee_ref text,
  recurring_id uuid,
  recurring_month date,
  constraint expenses_pkey PRIMARY KEY (id),
  constraint expenses_amount_check CHECK ((amount > (0)::numeric)),
  constraint expenses_category_check CHECK ((category = ANY (ARRAY['maintenance'::text, 'utilities'::text, 'government'::text, 'cleaning'::text, 'salaries'::text, 'contracts'::text, 'other'::text]))),
  constraint expenses_paid_by_check CHECK ((paid_by = ANY (ARRAY['collections'::text, 'office'::text, 'owner'::text]))),
  constraint expenses_payee_len CHECK (((COALESCE(char_length(payee_name), 0) <= 120) AND (COALESCE(char_length(payee_ref), 0) <= 60))),
  constraint expenses_status_check CHECK ((status = ANY (ARRAY['paid'::text, 'due'::text]))),
  constraint expenses_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists expenses_office_idx ON public.expenses USING btree (user_id, spent_on DESC);
create index if not exists expenses_office_period_idx ON public.expenses USING btree (user_id, spent_on DESC, property_id);
create index if not exists expenses_prop_date_idx ON public.expenses USING btree (property_id, spent_on DESC);
create unique index if not exists expenses_recurring_once ON public.expenses USING btree (recurring_id, recurring_month) WHERE ((recurring_id IS NOT NULL) AND (recurring_month IS NOT NULL));
create unique index if not exists expenses_voucher_uniq ON public.expenses USING btree (user_id, voucher_no) WHERE (voucher_no IS NOT NULL);
create index if not exists idx_expenses_prop_date ON public.expenses USING btree (property_id, spent_on);
create index if not exists idx_expenses_user ON public.expenses USING btree (user_id);
alter table public.expenses enable row level security;
-- policy expenses_cu: insert to public with check (watheq_perm(user_id, 'manage_expenses'::text))
-- policy expenses_del: delete to public using (watheq_perm(user_id, 'undo_actions'::text))
-- policy expenses_read: select to public using (watheq_perm(user_id, 'view_financials'::text))
-- policy expenses_upd: update to public using (watheq_perm(user_id, 'manage_expenses'::text)) with check (watheq_perm(user_id, 'manage_expenses'::text))
-- policy zz_scope: all (restrictive) to authenticated using (watheq_prop_ok(user_id, property_id)) with check (watheq_prop_ok(user_id, property_id))
-- triggers (غير مضمّنة): a_expense_voucher, expenses_recurring_skip_on_delete, watheq_maint_expense_del, watheq_maint_expense_upd, watheq_property_office, zz_entitlement_guard, zz_scope_guard, zzz_audit_d, zzz_audit_iu

-- ─── public.help_feedback ───
create table if not exists public.help_feedback (
  id uuid default gen_random_uuid() not null,
  user_id uuid,
  question text not null,
  matched_id text,
  helpful boolean not null,
  path text,
  created_at timestamp with time zone default now() not null,
  constraint help_feedback_pkey PRIMARY KEY (id),
  constraint help_feedback_matched_id_check CHECK (((matched_id IS NULL) OR (length(matched_id) <= 40))),
  constraint help_feedback_path_check CHECK (((path IS NULL) OR (length(path) <= 120))),
  constraint help_feedback_question_check CHECK (((length(question) >= 1) AND (length(question) <= 300))),
  constraint help_feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL
);
create index if not exists fk_help_feedback_user_id ON public.help_feedback USING btree (user_id);
create index if not exists help_feedback_time_idx ON public.help_feedback USING btree (created_at DESC);
alter table public.help_feedback enable row level security;
-- policy help_feedback_insert_any: insert to anon, authenticated with check (true)

-- ─── public.owner_links ───
create table if not exists public.owner_links (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  property_id uuid,
  token text not null,
  label text,
  revoked boolean default false not null,
  expires_at date,
  created_at timestamp with time zone default now(),
  owner_name text,
  property_ids uuid[],
  constraint owner_links_pkey PRIMARY KEY (id),
  constraint owner_links_token_key UNIQUE (token),
  constraint owner_links_ids_len_chk CHECK (((property_ids IS NULL) OR ((cardinality(property_ids) >= 1) AND (cardinality(property_ids) <= 200)))),
  constraint owner_links_scope_chk CHECK ((((((property_id IS NOT NULL))::integer + (((owner_name IS NOT NULL) AND (property_ids IS NULL)))::integer) + ((property_ids IS NOT NULL))::integer) = 1)),
  constraint owner_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists fk_owner_links_property_id ON public.owner_links USING btree (property_id);
create index if not exists idx_owner_links_token ON public.owner_links USING btree (token);
create index if not exists idx_owner_links_user ON public.owner_links USING btree (user_id);
create index if not exists owner_links_owner_idx ON public.owner_links USING btree (user_id, owner_name);
alter table public.owner_links enable row level security;
-- policy owner_links_read: select to public using (watheq_perm(user_id, 'view_financials'::text))
-- policy owner_links_write: all to public using (watheq_perm(user_id, 'owner_links'::text)) with check (watheq_perm(user_id, 'owner_links'::text))
-- policy zz_scope: all (restrictive) to authenticated using (watheq_prop_ok(user_id, NULL::uuid)) with check (watheq_prop_ok(user_id, NULL::uuid))
-- triggers (غير مضمّنة): owner_links_guard_trg, watheq_property_office, zz_entitlement_guard, zz_scope_guard

-- ─── public.payments ───
create table if not exists public.payments (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  tenant_id uuid,
  owner_id uuid,
  property_id uuid,
  association_id uuid,
  paid_on date default CURRENT_DATE not null,
  amount numeric(12,2) not null,
  method text default 'transfer'::text not null,
  periods_covered smallint default 0 not null,
  note text,
  created_at timestamp with time zone default now(),
  created_by uuid default auth.uid(),
  reference text,
  reverses uuid,
  past_tenancy_id uuid,
  payer_name text,
  unit_label text,
  applies_to text default 'rent'::text not null,
  is_demo boolean default false not null,
  rent_at_payment numeric(12,2),
  request_id uuid,
  receipt_no text,
  mullak_registered boolean default false not null,
  mullak_invoice_no text,
  mullak_marked_at timestamp with time zone,
  mullak_marked_by uuid,
  received_by text default 'office'::text not null,
  fee_exempt boolean default false not null,
  constraint payments_pkey PRIMARY KEY (id),
  constraint payments_amount_nonzero CHECK ((amount <> (0)::numeric)),
  constraint payments_applies_chk CHECK ((applies_to = ANY (ARRAY['rent'::text, 'carried'::text, 'past_debt'::text]))),
  constraint payments_has_subject CHECK (((tenant_id IS NOT NULL) OR (owner_id IS NOT NULL) OR (association_id IS NOT NULL) OR (past_tenancy_id IS NOT NULL))),
  constraint payments_method_allowed CHECK (((method IS NULL) OR (method = ANY (ARRAY['card'::text, 'cash'::text, 'cheque'::text, 'ejar'::text, 'other'::text, 'pos'::text, 'transfer'::text])))),
  constraint payments_mullak_invoice_chk CHECK (((mullak_invoice_no IS NULL) OR (char_length(mullak_invoice_no) <= 60))),
  constraint payments_received_by_chk CHECK ((received_by = ANY (ARRAY['office'::text, 'owner'::text]))),
  constraint payments_reverses_fkey FOREIGN KEY (reverses) REFERENCES payments(id) ON DELETE SET NULL,
  constraint payments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists idx_payments_owner ON public.payments USING btree (owner_id);
create index if not exists idx_payments_paid_on ON public.payments USING btree (paid_on DESC);
create index if not exists idx_payments_tenant ON public.payments USING btree (tenant_id);
create index if not exists idx_payments_user ON public.payments USING btree (user_id);
create index if not exists payments_assoc_paid_idx ON public.payments USING btree (association_id, paid_on) WHERE (association_id IS NOT NULL);
create index if not exists payments_demo_idx ON public.payments USING btree (user_id) WHERE is_demo;
create index if not exists payments_office_created_idx ON public.payments USING btree (user_id, created_at DESC);
create index if not exists payments_owner_idx ON public.payments USING btree (owner_id, paid_on) WHERE (owner_id IS NOT NULL);
create index if not exists payments_past_idx ON public.payments USING btree (past_tenancy_id) WHERE (past_tenancy_id IS NOT NULL);
create index if not exists payments_prop_date_idx ON public.payments USING btree (property_id, paid_on DESC);
create unique index if not exists payments_receipt_once ON public.payments USING btree (association_id, receipt_no) WHERE (receipt_no IS NOT NULL);
create index if not exists payments_ref_idx ON public.payments USING btree (user_id, reference) WHERE (reference IS NOT NULL);
create unique index if not exists payments_rent_receipt_once ON public.payments USING btree (user_id, receipt_no) WHERE ((association_id IS NULL) AND (receipt_no IS NOT NULL));
create unique index if not exists payments_request_once ON public.payments USING btree (request_id) WHERE (request_id IS NOT NULL);
create unique index if not exists payments_reverses_once ON public.payments USING btree (reverses) WHERE (reverses IS NOT NULL);
create index if not exists payments_tenant_idx ON public.payments USING btree (tenant_id, paid_on DESC);
alter table public.payments enable row level security;
-- policy payments_delete: delete to public using (((is_demo IS TRUE) AND watheq_perm(user_id, 'undo_actions'::text) AND (association_id IS NULL) AND (owner_id IS NULL)))
-- policy payments_insert: insert to public with check (watheq_can_collect(user_id))
-- policy payments_select: select to public using (watheq_can_read(user_id))
-- policy payments_update: update to public using (watheq_can_collect(user_id)) with check (watheq_can_collect(user_id))
-- policy zz_scope: all (restrictive) to authenticated using (watheq_prop_ok(user_id, COALESCE(property_id, watheq_tenant_prop(tenant_id)))) with check (watheq_prop_ok(user_id, COALESCE(property_id, watheq_tenant_prop(tenant_id))))
-- triggers (غير مضمّنة): payments_not_on_covered, payments_received_by_mirror, payments_rent_receipt_no, payments_reversal_date_guard_trg, payments_reversal_date_sync_trg, watheq_guard_assoc_office, watheq_payment_mullak_guard, watheq_property_office, watheq_receipt_immutable, watheq_rent_at_payment, watheq_tenant_claim_reopen, zz_entitlement_guard, zz_scope_guard, zzz_audit_d, zzz_audit_iu

-- ─── public.seeker_requests ───
create table if not exists public.seeker_requests (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  kind text not null,
  offer_type text default 'sale'::text not null,
  seeker_name text,
  seeker_phone text,
  districts text,
  city text,
  price_max numeric(14,2),
  area_min numeric(12,2),
  area_max numeric(12,2),
  status text default 'active'::text not null,
  note text,
  created_at timestamp with time zone default now(),
  rooms_min smallint,
  last_contact_at date,
  follow_up_at date,
  assigned_to uuid default auth.uid(),
  constraint seeker_requests_pkey PRIMARY KEY (id),
  constraint seeker_requests_kind_check CHECK ((kind = ANY (ARRAY['land'::text, 'apartment'::text, 'villa'::text, 'building'::text, 'shop'::text, 'other'::text]))),
  constraint seeker_requests_offer_type_check CHECK ((offer_type = ANY (ARRAY['sale'::text, 'rent'::text]))),
  constraint seeker_requests_rooms_min_check CHECK (((rooms_min IS NULL) OR ((rooms_min >= 1) AND (rooms_min <= 20)))),
  constraint seeker_requests_status_check CHECK ((status = ANY (ARRAY['active'::text, 'closed'::text]))),
  constraint seeker_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create index if not exists idx_requests_user ON public.seeker_requests USING btree (user_id, status);
alter table public.seeker_requests enable row level security;
-- policy requests_read: select to public using (watheq_can_read(user_id))
-- policy requests_write: all to public using (watheq_perm(user_id, 'manage_listings'::text)) with check (watheq_perm(user_id, 'manage_listings'::text))
-- triggers (غير مضمّنة): aa_assignee_guard, zz_entitlement_guard, zzz_audit_d, zzz_audit_iu

-- ─── public.subscription_payments ───
create table if not exists public.subscription_payments (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  invoice_no text,
  months integer not null,
  amount numeric(12,2) default 0 not null,
  plan text,
  method text,
  note text,
  paid_at timestamp with time zone default now() not null,
  extended_to timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  bill_to_name text,
  bill_to_org text,
  constraint subscription_payments_pkey PRIMARY KEY (id),
  constraint subscription_payments_amount_check CHECK ((amount >= (0)::numeric)),
  constraint subscription_payments_bill_to_len CHECK (((COALESCE(char_length(bill_to_name), 0) <= 120) AND (COALESCE(char_length(bill_to_org), 0) <= 120))),
  constraint subscription_payments_months_check CHECK ((months > 0)),
  constraint subscription_payments_plan_check CHECK (((plan = ANY (ARRAY['basic'::text, 'pro'::text, 'full'::text])) OR (plan IS NULL)))
);
create index if not exists idx_sub_pay_user ON public.subscription_payments USING btree (user_id, paid_at DESC);
create unique index if not exists subscription_payments_invoice_no_uniq ON public.subscription_payments USING btree (invoice_no);
alter table public.subscription_payments enable row level security;

-- ─── مفاتيح أجنبية مؤجَّلة ───
-- تشير إلى جداول تُعرَّف في ملفات مخطط أخرى (supabase/schema.sql وما بعده)؛ فعّلها بعد إنشاء تلك الجداول.
-- alter table public.compliance_items add constraint compliance_items_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;
-- alter table public.expenses add constraint expenses_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;
-- alter table public.expenses add constraint expenses_recurring_id_fkey FOREIGN KEY (recurring_id) REFERENCES public.expense_templates(id) ON DELETE SET NULL;
-- alter table public.owner_links add constraint owner_links_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;
-- alter table public.payments add constraint payments_association_id_fkey FOREIGN KEY (association_id) REFERENCES public.associations(id) ON DELETE SET NULL;
-- alter table public.payments add constraint payments_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
-- alter table public.payments add constraint payments_past_tenancy_id_fkey FOREIGN KEY (past_tenancy_id) REFERENCES public.past_tenancies(id) ON DELETE SET NULL;
-- alter table public.payments add constraint payments_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;
-- alter table public.payments add constraint payments_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
-- alter table public.subscription_payments add constraint subscription_payments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
