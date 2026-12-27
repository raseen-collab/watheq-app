"use client";
// ============================================================
// وثيق — شاشة «الاتصال تعثّر، نعيد المحاولة»
//
// تظهر بعد أن تفشل الإعادات الصامتة في الخادم. أول مرة تكون تحميلًا هادئًا
// بلا كلام عن أعطال ثم إعادة سريعة؛ فإن تكرر التعثّر خلال دقيقة ظهرت رسالة
// صريحة وزر. السبب التقني لا يُعرض للمستخدم (يبقى في السمة data-detail).
// ============================================================

import { useEffect, useState } from "react";

const KEY = "wq_retry";

export default function RetryScreen({ detail }: { detail?: string }) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let n = 1;
    try {
      const p = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (p && Date.now() - p.t < 60000) n = p.n + 1;
      sessionStorage.setItem(KEY, JSON.stringify({ n, t: Date.now() }));
    } catch { n = 2; /* بلا ذاكرة متصفح: الرسالة الصريحة أسلم من تحميل لا ينتهي */ }
    if (n > 1) setSlow(true);
    const r = setTimeout(() => window.location.reload(), n > 1 ? 5000 : 1000);
    return () => clearTimeout(r);
  }, []);

  return (
    <div className="min-h-[70vh] grid place-items-center p-6" data-detail={detail} role="status" aria-live="polite">
      <div className="max-w-md text-center">
        <div className="mx-auto mb-4 h-8 w-8 rounded-full border-2 border-line border-t-deep animate-spin" aria-hidden />
        <h1 className="font-display font-bold text-deep text-lg mb-2">{slow ? "الاتصال بطيء الآن" : "نفتح مكتبك…"}</h1>
        {slow && (
          <>
            <p className="text-sm text-muted leading-relaxed mb-4">بياناتك سليمة. نعيد المحاولة تلقائيًّا كل بضع ثوانٍ.</p>
            <button className="btn btn-gold" onClick={() => window.location.reload()}>إعادة المحاولة الآن</button>
          </>
        )}
      </div>
    </div>
  );
}
