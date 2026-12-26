import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * وثيق — جلب كل الصفوف بلا قصّ صامت.
 *
 * Supabase يقصّ أي استجابة عند 1000 صف افتراضيًّا ولا يخبرك — فمكتب بـ400
 * وحدة قد يرى بعضها فقط وتُحسب أرقامه ناقصة بلا أي تحذير. هذه الدالة تجلب
 * على دفعات حتى ينتهي الجدول فعلًا، وتُستعمل في كل مسار يحمل بيانات قد
 * تتجاوز الألف: الوحدات، الدفعات، المصروفات.
 */
export async function fetchAllRows<T = any>(
  db: SupabaseClient,
  table: string,
  select: string,
  shape: (q: any) => any = (q) => q,
  page = 1000,
  hardCap = 150000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    /* ترتيب ثانوي بالمعرّف: Postgres لا يضمن الترتيب نفسه بين استعلامين، فبلا
       ترتيب ثابت قد يتكرر صفّ أو يسقط عند حدود الصفحات */
    const { data, error } = await shape(db.from(table).select(select)).order("id", { ascending: true }).range(from, from + page - 1);
    /* فشل صفحة في المنتصف يُرمى خطأً — كان يُرجع ما جُمع قبله فيُعرض نصف
       البيانات كأنه كلها (أرقام مالية ناقصة بلا تحذير) */
    if (error) throw new Error(`تعذّر تحميل ${table}: ${error.message}`);
    out.push(...((data || []) as T[]));
    if (!data || data.length < page) break;
    if (out.length >= hardCap) throw new Error(`${table}: أكثر من ${hardCap} صفّ — تجاوز حدّ التحميل`);
  }
  return out;
}

/** أحدث الصفوف حتى عدد محدَّد، على دفعات (Supabase يقصّ عند 1000 بصمت). shape تضع الترتيب من الأحدث. */
export async function fetchLatest<T = any>(
  db: SupabaseClient, table: string, select: string, shape: (q: any) => any, total: number,
): Promise<{ data: T[]; more: boolean; error: any }> {
  const out: T[] = [];
  while (out.length < total) {
    const size = Math.min(1000, total - out.length);
    const { data, error } = await shape(db.from(table).select(select)).order("id", { ascending: true }).range(out.length, out.length + size - 1);
    if (error) return { data: out, more: false, error };
    out.push(...((data || []) as T[]));
    if (!data || data.length < size) return { data: out, more: false, error: null };
  }
  return { data: out, more: true, error: null };
}

/**
 * (محاكاة 50 مكتبًا × 15 سنة — 24 ديسمبر 2026) جلب صفوف عقارات بعينها على دفعات من المعرّفات.
 * بلا تصفية كانت القاعدة تمرّ على وحدات كل المكاتب وتُسقطها بالصلاحيات صفًّا صفًّا (≈600ms
 * تكبر مع نمو المنصة). التقسيم إلى 120 معرّفًا يُبقي الرابط قصيرًا مهما كثرت العقارات.
 */
export async function fetchRowsByIds<T = any>(
  db: SupabaseClient, table: string, select: string, column: string, ids: string[],
  shape: (q: any) => any = (q) => q,
): Promise<T[]> {
  const out: T[] = [];
  const uniq = Array.from(new Set(ids.filter(Boolean)));
  for (let i = 0; i < uniq.length; i += 120) {
    const part = uniq.slice(i, i + 120);
    out.push(...(await fetchAllRows<T>(db, table, select, (q) => shape(q.in(column, part)))));
  }
  return out;
}
