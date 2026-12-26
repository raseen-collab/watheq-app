/* ============================================================
   عامل الخدمة (Service Worker) — وثيق
   ------------------------------------------------------------
   ⚠️ بلا مستمع fetch إطلاقًا — عن قصد.

   كروم الحديث لم يعد يشترط مستمع fetch لإظهار زر «تثبيت التطبيق»،
   بل صار ينبّه على المستمع الفارغ:
     "No-op fetch handler may bring overhead during navigation.
      Consider removing the handler if possible."

   فالنسخة الأولى (respondWith) كسرت الطلبات، والثانية (مستمع فارغ)
   أضافت عبئًا بلا فائدة. الصحيح: لا مستمع أصلًا.
   التثبيت يعمل بالبيان (manifest) والأيقونات وحدها.
   ============================================================ */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

/* ============================================================
   (v125 — 10 ديسمبر 2026) إشعارات الجوال والمتصفح (Web Push)
   الحمولة من lib/push.ts: { title, body, url, tag } — والرابط داخل وثيق فقط.
   ============================================================ */
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : "" }; }
  const title = String(d.title || "وثيق").slice(0, 80);
  event.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || "").slice(0, 240),
    icon: "/icons/icon-v2-192.png",
    badge: "/icons/icon-v2-192.png",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    dir: "rtl",
    lang: "ar",
    data: { url: typeof d.url === "string" ? d.url : "/dashboard" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = "/dashboard";
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || "/dashboard", self.location.origin);
    if (u.origin === self.location.origin) target = u.href;   // لا يُفتح رابط خارجي من إشعار أبدًا
  } catch (e) { /* رابط غير صالح: اللوحة */ }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.location.origin)) {
        await w.focus();
        if ("navigate" in w) { try { await w.navigate(target); } catch (e) { /* صفحة لا تسمح */ } }
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
