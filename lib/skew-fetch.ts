/**
 * وثيق — إعادة المحاولة عند «JWT issued at future» في طبقة fetch نفسها.
 *
 * القاعدة ترفض أحيانًا رمزًا جُدِّد قبل لحظة (ساعتها متأخرة عن ساعة المصادقة)،
 * والطلب نفسه بعد جزء من الثانية يُقبل. كانت الإعادة في withClockSkewRetry،
 * لكن React يحفظ ردّ كل GET متطابق داخل الصفحة الواحدة، فكانت «الإعادة»
 * تستلم الرفض المحفوظ ولا تخرج إلى القاعدة أصلًا — فينتظر المستخدم 4 ثوانٍ
 * ثم يرى شاشة الانتظار (سجل القاعدة، 27 ديسمبر 2026: رفض واحد بلا أي إعادة).
 *
 * العلاج: signal خاص مع كل إعادة — به يتجاوز React ذاكرته ويخرج الطلب فعلًا.
 * الإعادة آمنة حتى مع الكتابة: الرفض 401 يقع قبل تنفيذ أي شيء.
 */
const SKEW = /issued at future/i;
export const SKEW_WAITS = [300, 1200, 3000];

export async function fetchWithSkewRetry(
  run: typeof fetch, input: any, init?: any, waits: number[] = SKEW_WAITS,
): Promise<Response> {
  let res = await run(input, init);
  for (const w of waits) {
    if (res.status !== 401) return res;
    let text = "";
    try { text = await res.clone().text(); } catch { return res; }
    if (!SKEW.test(text)) return res;
    await new Promise((r) => setTimeout(r, w));
    if (init?.signal?.aborted) return res;
    res = await run(input, { ...(init || {}), signal: init?.signal ?? new AbortController().signal });
  }
  return res;
}
