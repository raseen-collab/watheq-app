-- تراجع v148: يعيد حد 300. يفشل عمدًا إن وُجدت ملاحظة أطول (لا يقطع بيانات المكاتب بصمت).
alter table public.office_ledger    drop constraint if exists office_ledger_note_check;
alter table public.office_ledger    add  constraint office_ledger_note_check    check (note is null or char_length(note) <= 300);
alter table public.trust_ledger     drop constraint if exists trust_ledger_note_check;
alter table public.trust_ledger     add  constraint trust_ledger_note_check     check (note is null or char_length(note) <= 300);
alter table public.owner_transfers  drop constraint if exists owner_transfers_note_check;
alter table public.owner_transfers  add  constraint owner_transfers_note_check  check (note is null or char_length(note) <= 300);
alter table public.custody_entries  drop constraint if exists custody_entries_note_check;
alter table public.custody_entries  add  constraint custody_entries_note_check  check (note is null or char_length(note) <= 300);
