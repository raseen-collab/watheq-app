"use client";
import { useState } from "react";

/** مفتاحا VAPID بصيغة web-push: العام 65 بايت (غير مضغوط) والخاص 32 بايت — base64url، داخل المتصفح فقط */
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...Array.from(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export default function VapidGenerator() {
  const [keys, setKeys] = useState<{ pub: string; priv: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  async function gen() {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    setKeys({ pub: b64u(pub), priv: String(jwk.d || "") });
  }
  async function copy(k: string, v: string) {
    try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 2000); } catch { /* انسخ يدويًّا */ }
  }
  const row = (name: string, v: string, secret: boolean) => (
    <div className="mb-3">
      <div className="text-xs font-semibold mb-1"><span dir="ltr" className="font-mono">{name}</span>{secret ? <span className="text-late"> — سرّي: لا تشاركه مع أحد ولا في أي محادثة</span> : null}</div>
      <div className="flex gap-2">
        <input readOnly dir="ltr" className="fld font-mono text-xs" value={v} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-ghost text-xs shrink-0" onClick={() => copy(name, v)}>{copied === name ? "✓ نُسخ" : "نسخ"}</button>
      </div>
    </div>
  );
  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      {!keys ? (
        <button type="button" className="btn btn-gold" onClick={gen}>ولّد المفتاحين</button>
      ) : (
        <>
          {row("NEXT_PUBLIC_VAPID_PUBLIC_KEY", keys.pub, false)}
          {row("VAPID_PRIVATE_KEY", keys.priv, true)}
          <ol className="text-sm leading-relaxed list-decimal ps-5 mt-4 space-y-1">
            <li>افتح vercel.com ← مشروع <b dir="ltr">watheq-app</b> ← <b>Settings</b> ← <b>Environment Variables</b>.</li>
            <li>اضغط <b>Add New</b> ← الاسم <span dir="ltr" className="font-mono">NEXT_PUBLIC_VAPID_PUBLIC_KEY</span> ← الصق المفتاح الأول ← البيئات: <b>Production</b> و<b>Preview</b> ← <b>Save</b>.</li>
            <li>كرّر للاسم <span dir="ltr" className="font-mono">VAPID_PRIVATE_KEY</span> بالمفتاح الثاني، وفعّل <b>Sensitive</b>.</li>
            <li>من <b>Deployments</b> ← آخر نشر ← <b>⋯</b> ← <b>Redeploy</b> (المفتاح العام يُقرأ وقت البناء).</li>
            <li>بعد النشر: الإعدادات ← التنبيهات ← «فعّل الإشعارات على هذا الجهاز» ← «إشعار تجريبي».</li>
          </ol>
          <p className="text-xs text-muted mt-3">المفتاحان وُلّدا في متصفحك ولم يُحفظا في أي مكان — إن أغلقت الصفحة قبل نسخهما ولّد غيرهما.</p>
        </>
      )}
    </div>
  );
}
