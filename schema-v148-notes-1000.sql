-- وثيق v148 (25 ديسمبر 2026 — طلب مكتب الأولى): ملاحظة القيود المالية 1000 حرف بدل 300
-- تُلصق فيها رسالة التحويل كاملة (رسائل البنوك 130–530 حرفًا)؛ 300 كانت تقطع آخرها (رقم العملية).
-- يوسّع قيد التحقق فقط — لا يمس أي صف. التراجع: schema-v148-rollback.sql
alter table public.office_ledger    drop constraint if exists office_ledger_note_check;
alter table public.office_ledger    add  constraint office_ledger_note_check    check (note is null or char_length(note) <= 1000);
alter table public.trust_ledger     drop constraint if exists trust_ledger_note_check;
alter table public.trust_ledger     add  constraint trust_ledger_note_check     check (note is null or char_length(note) <= 1000);
alter table public.owner_transfers  drop constraint if exists owner_transfers_note_check;
alter table public.owner_transfers  add  constraint owner_transfers_note_check  check (note is null or char_length(note) <= 1000);
alter table public.custody_entries  drop constraint if exists custody_entries_note_check;
alter table public.custody_entries  add  constraint custody_entries_note_check  check (note is null or char_length(note) <= 1000);
