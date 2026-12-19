"use client";
// ============================================================
// وثيق — «إشعارات هذا الجهاز» (Web Push، v125).
// كل جهاز يُفعَّل وحده (جوال، لابتوب). يصل عليه: بلاغ حوالة من مستأجر، طلب صيانة،
// وملخّص الصباح لصاحب المكتب. على الآيفون يلزم «إضافة إلى الشاشة الرئيسية» أولًا (قيد أبل).
// ============================================================
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase-client";
import { officeId } from "@/lib/office";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

function b64uToBytes(s: string): Uint8Array {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type St = "loading" | "unsupported" | "ios_install" | "denied" | "off" | "on";

export default function PushToggle() {
  const [st, setSt] = useState<St>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: "ok" | "err"; m: string } | null>(null);

  useEffect(() => {
    (async () => {
      if (!KEY) return setSt("unsupported");
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || (navigator as any).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setSt(ios && !standalone ? "ios_install" : "unsupported");
      if (Notification.permission === "denied") return setSt("denied");
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js") || await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        setSt(sub ? "on" : "off");
      } catch { setSt("off"); }
    })();
  }, []);

  async function enable() {
    setBusy(true); setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setSt(perm === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(KEY) as unknown as BufferSource });
      const j = sub.toJSON() as any;
      const supabase: any = createClient();
      const oid = await officeId(supabase);
      if (!oid) throw new Error("انتهت الجلسة — سجّل الدخول مجددًا");
      const { error } = await supabase.rpc("watheq_push_subscribe", {
        p_office: oid, p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_ua: navigator.userAgent.slice(0, 200),
      });
      if (error) { await sub.unsubscribe().catch(() => {}); throw error; }
      setSt("on");
      setMsg({ t: "ok", m: "فُعّلت الإشعارات على هذا الجهاز. جرّب «إشعار تجريبي»." });
    } catch (e: any) {
      const m = String(e?.message || e);
      setMsg({ t: "err", m: /does not exist|schema cache/i.test(m) ? "الإشعارات لم تُفعَّل في وثيق بعد — جرّب لاحقًا." : /not authorized/.test(m) ? "تعذّر الربط بالمكتب — أعد تسجيل الدخول." : m });
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const supabase: any = createClient();
        await supabase.rpc("watheq_push_unsubscribe", { p_endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setSt("off");
      setMsg({ t: "ok", m: "أُوقفت الإشعارات على هذا الجهاز." });
    } catch (e: any) { setMsg({ t: "err", m: String(e?.message || e) }); } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/push/test", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      setMsg(d.ok && d.sent > 0 ? { t: "ok", m: "أُرسل إشعار تجريبي — يصل خلال ثوانٍ." } : { t: "err", m: d.error || "لم يصل لأي جهاز — أوقف الإشعارات ثم فعّلها من جديد." });
    } catch { setMsg({ t: "err", m: "تعذّر الإرسال" }); } finally { setBusy(false); }
  }

  if (st === "loading" || (st === "unsupported" && !KEY)) return null;
  return (
    <section className="bg-white border border-line rounded-2xl p-5" data-testid="push-toggle">
      <h2 className="font-semibold text-deep text-lg">🔔 إشعارات هذا الجهاز</h2>
      <p className="text-sm text-muted mt-1 leading-relaxed">
        تنبيه فوري على الجوال أو المتصفح: بلاغ حوالة من مستأجر، وطلب صيانة جديد، وملخّص الصباح لصاحب المكتب — حتى لو كان وثيق مغلقًا. يُفعَّل لكل جهاز وحده.
      </p>
      {st === "unsupported" && <p className="text-sm mt-3 text-muted">هذا المتصفح لا يدعم الإشعارات. جرّب كروم أو إيدج أو سفاري الحديث.</p>}
      {st === "ios_install" && (
        <p className="text-sm mt-3 leading-relaxed bg-paper border border-line rounded-xl p-3">
          على الآيفون: افتح وثيق في سفاري ← زر <b>⋯</b> بجانب شريط العنوان ← <b>«مشاركة»</b> (في الآيفونات الأقدم: زر المشاركة <b>⬆︎</b> أسفل الشاشة) ← <b>«إضافة إلى الشاشة الرئيسية»</b> ← خلّ «فتح كتطبيق ويب» شغّالًا ← «إضافة». ثم افتح وثيق من أيقونته الجديدة وارجع لهذه الصفحة وفعّل الإشعارات.
        </p>
      )}
      {st === "denied" && <p className="text-sm mt-3 text-late leading-relaxed">الإشعارات محظورة لهذا الموقع في المتصفح. افتح إعدادات الموقع (رمز القفل بجانب العنوان) ← الإشعارات ← سماح، ثم أعد تحميل الصفحة.</p>}
      {(st === "off" || st === "on") && (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          {st === "off"
            ? <button type="button" className="btn btn-gold" disabled={busy} onClick={enable}>{busy ? "…" : "فعّل الإشعارات على هذا الجهاز"}</button>
            : <>
                <span className="text-sm font-semibold text-[#137a50]">✓ مفعّلة على هذا الجهاز</span>
                <button type="button" className="btn btn-ghost text-sm" disabled={busy} onClick={test}>إشعار تجريبي</button>
                <button type="button" className="btn btn-ghost text-sm" disabled={busy} onClick={disable}>إيقاف</button>
              </>}
        </div>
      )}
      {msg && <p className={`text-sm mt-2 ${msg.t === "ok" ? "text-[#137a50]" : "text-late"}`}>{msg.m}</p>}
    </section>
  );
}
