// ============================================================
// وثيق — مراقب بوت الدعم: التقرير اليومي (16 ديسمبر 2026)
//
// كل صباح على تليجرام صاحب المنصة: كم محادثة جاءت، كم رد عليها البوت بنفسه،
// وما الذي رُفع لعبيد ولماذا، وما زال ينتظر قراره، وأين تعثّر البوت (ردّ انتظار،
// خطأ، رفض المراجع). لا يُرسل شيئًا إن لم يكن هناك نشاط ولا شيء ينتظر.
// دالة صافية: تأخذ الصفوف وتبني النص — الجلب في المسار.
// المحادثات التجريبية (contact يبدأ بـ sim-) لا تُحسب.
// ============================================================
export type MThread = { id: string; channel: string; contact: string; contact_name?: string | null; user_id?: string | null; status?: string | null; created_at: string };
export type MEvent = { thread_id: string | null; actor: string; type: string; detail?: any; created_at: string };

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const CH: Record<string, string> = { telegram: "تليجرام", telegram_biz: "تليجرام الشخصي", whatsapp: "واتساب", web: "الموقع" };
const CAT: Record<string, string> = {
  pricing: "سعر", billing_refund: "فوترة/استرجاع", feature_request: "طلب ميزة", money_or_data_change: "تعديل مالي",
  complaint: "شكوى", unknown: "ما عنده جواب", other: "أخرى", reviewer: "المراجع رفض الرد",
};

export type MonitorStats = {
  threads: number; inbound: number; autoAnswered: number; holding: number; escalations: number; errors: number;
  revised: number; bugReports: number; resolved: number; voiceUnclear: number;
  waiting: { name: string; since: string; summary: string; category: string }[];
  escalated: { name: string; summary: string; category: string; decided: boolean }[];
};

export function isSim(t: Pick<MThread, "contact">) { return String(t.contact || "").startsWith("sim-"); }

export function monitorStats(threads: MThread[], events: MEvent[], sinceISO: string, nowISO: string, waitHours = 2): MonitorStats {
  const real = new Map(threads.filter((t) => !isSim(t)).map((t) => [t.id, t]));
  const ev = events.filter((e) => e.thread_id && real.has(e.thread_id));
  const recent = ev.filter((e) => e.created_at >= sinceISO);
  const n = (f: (e: MEvent) => boolean) => recent.filter(f).length;
  const active = new Set(recent.filter((e) => e.type === "received").map((e) => e.thread_id));
  const name = (id: string | null) => { const t = id ? real.get(id) : null; return t ? `${t.contact_name || "عميل"} · ${CH[t.channel] || t.channel}` : "—"; };

  const escalated = recent.filter((e) => e.type === "escalated").map((e) => ({
    name: name(e.thread_id), summary: clip(String(e.detail?.summary || ""), 160), category: CAT[String(e.detail?.category)] || String(e.detail?.category || "—"),
    decided: ev.some((d) => d.thread_id === e.thread_id && d.type === "decision" && d.created_at > e.created_at)
      || ev.some((d) => d.thread_id === e.thread_id && d.type === "sent" && d.detail?.author === "owner" && d.created_at > e.created_at),
  }));

  // ينتظر قرارك: آخر تصعيد في المحادثة بلا قرار بعده، ومرّ عليه أكثر من waitHours
  const cutoff = new Date(new Date(nowISO).getTime() - waitHours * 3600_000).toISOString();
  const waiting: MonitorStats["waiting"] = [];
  for (const t of real.values()) {
    const esc_ = ev.filter((e) => e.thread_id === t.id && e.type === "escalated").sort((a, b) => a.created_at.localeCompare(b.created_at)).pop();
    if (!esc_ || esc_.created_at > cutoff) continue;
    const answered = ev.some((d) => d.thread_id === t.id && d.created_at > esc_.created_at && (d.type === "decision" || (d.type === "sent" && d.detail?.author === "owner")));
    if (!answered && t.status === "waiting_owner") waiting.push({ name: name(t.id), since: esc_.created_at.slice(0, 16).replace("T", " "), summary: clip(String(esc_.detail?.summary || ""), 140), category: CAT[String(esc_.detail?.category)] || "—" });
  }

  return {
    threads: active.size, inbound: n((e) => e.type === "received"),
    autoAnswered: n((e) => e.type === "sent" && e.detail?.author === "agent"),
    holding: n((e) => e.type === "sent" && e.detail?.holding === true),
    escalations: escalated.length, errors: n((e) => e.type === "error"),
    revised: n((e) => e.type === "review" && e.detail?.verdict === "revise"),
    bugReports: n((e) => e.type === "bug_report"),
    resolved: n((e) => e.type === "session_end"),
    voiceUnclear: n((e) => e.type === "stt_unclear"),
    waiting, escalated,
  };
}

/** نص التقرير، أو null إن لم يكن هناك ما يُقال (لا نشاط ولا شيء ينتظر) */
export function monitorText(s: MonitorStats, dateLabel: string): string | null {
  if (!s.inbound && !s.waiting.length && !s.errors) return null;
  const L: string[] = [];
  L.push(`🛟 <b>مراقب بوت الدعم</b> — ${esc(dateLabel)}`);
  L.push("");
  if (s.inbound) {
    L.push(`💬 محادثات: <b>${s.threads}</b> · رسائل العملاء: ${s.inbound}`);
    L.push(`✅ رد عليها البوت بنفسه: <b>${s.autoAnswered}</b>`);
    L.push(`🆘 رُفعت لك: <b>${s.escalations}</b>${s.holding ? ` · منها ${s.holding} أخذ العميل فيها «استلمنا رسالتك» فقط` : ""}`);
    if (s.resolved) L.push(`👍 ضغط العميل «انحلّت»: ${s.resolved}`);
    if (s.revised) L.push(`✍️ المراجع طلب تعديل الرد قبل إرساله: ${s.revised} مرة`);
    if (s.bugReports) L.push(`🛠 بلاغات خلل برمجي: ${s.bugReports}`);
    if (s.voiceUnclear) L.push(`🎤 فويس غير واضح (طُلب من العميل يكتب): ${s.voiceUnclear}`);
  }
  if (s.errors) L.push(`⚠️ أخطاء تشغيل: <b>${s.errors}</b> — تحتاج فحص`);
  if (s.waiting.length) {
    L.push("");
    L.push(`⏳ <b>ينتظرون ردك</b> (${s.waiting.length}):`);
    for (const w of s.waiting.slice(0, 8)) L.push(`• ${esc(w.name)} — ${esc(w.category)}: ${esc(w.summary)}`);
    L.push("ردّ على رسالة التصعيد نفسها في تليجرام، وابدأ بـ <b>!</b> ليصل نصك حرفيًّا.");
  }
  const reasons = s.escalated.filter((e) => !e.decided);
  if (reasons.length && !s.waiting.length) {
    L.push("");
    L.push("🆘 <b>ما رُفع لك</b>:");
    for (const e of reasons.slice(0, 8)) L.push(`• ${esc(e.category)}: ${esc(e.summary)}`);
  }
  return L.join("\n");
}
