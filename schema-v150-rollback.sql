-- تراجع schema-v150: يزيل حارس الإدخال وحده، ولا يمسّ البيانات
do $$ declare t text; begin
  foreach t in array array['tenants', 'properties', 'expenses', 'office_ledger', 'listings', 'property_notes'] loop
    execute format('drop trigger if exists a00_input_guard on public.%I', t);
  end loop;
end $$;
drop function if exists public.watheq_input_guard();
