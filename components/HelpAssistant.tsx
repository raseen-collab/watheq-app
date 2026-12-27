"use client";
// ============================================================
// وثيق — مساعد الموقع
//
// كل سؤال مكتوب يذهب إلى /api/help-ai مع ما سبق من المحادثة: يكتب جوابًا على قدر
// السؤال من دليل lib/help-kb وحده، ويُفحص قبل عرضه. وتحت الجواب «الشرح الكامل» وهو
// المدخل المكتوب حرفيًّا. السؤال المختار من القائمة يُعرض شرحه مباشرة بلا نموذج.
// وإن تعذّر النموذج: بحث الكلمات في المتصفح (searchKB). وما لا يعرفه يقوله ويحوّله للدعم.
// ============================================================

import { useEffect, useMemo, useRef, useState } from "react";
import { searchKB, exactEntry, SUGGESTED, KB, CATEGORIES, type HelpEntry } from "@/lib/help-kb";
import { openExternal, WATHEQ_WA } from "@/lib/utils";

/* rated: تقييم المستخدم للجواب (6 نوفمبر 2026) — «وجد جوابًا» لا يعني «أفاد» */
type Kind = "answer" | "account" | "general" | "none";
/* ai: جواب مكتوب للسؤال نفسه، وentries شرحه الكامل المطويّ تحته */
type Msg = { who: "user" | "bot"; text: string; entries?: HelpEntry[]; ai?: Kind; noAnswer?: boolean; q?: string; rated?: "up" | "down" };
/* (v130) محادثة الدعم الفني داخل الموقع — نفس موظف الدعم الآلي ومراجعه */
type SupMsg = { id: string; mine: boolean; text: string; by?: string; at: string };

const WA = WATHEQ_WA;
const waAsk = (q: string) =>
  `https://wa.me/${WA}?text=${encodeURIComponent(`سؤال عن وثيق:\n${q}`)}`;

export default function HelpAssistant() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [browse, setBrowse] = useState(false);
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  /* ── الدعم الفني (v130) ── */
  const [view, setView] = useState<"help" | "support">("help");
  const [sup, setSup] = useState<SupMsg[] | null>(null);
  const [supAuth, setSupAuth] = useState(true);
  const [supDraft, setSupDraft] = useState("");
  const [supBusy, setSupBusy] = useState(false);
  const [supErr, setSupErr] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<number>(0);   // وقت بدء انتظار الرد (0 = لا ننتظر)

  async function loadSupport(): Promise<SupMsg[] | null> {
    try {
      const r = await fetch("/api/support/web", { cache: "no-store" });
      if (r.status === 401) { setSupAuth(false); setSup([]); return null; }
      const j = await r.json().catch(() => null);
      if (!j?.ok) { setSup((x) => x ?? []); return null; }
      setSupAuth(true); setSup(j.messages || []);
      return j.messages || [];
    } catch { setSup((x) => x ?? []); return null; }
  }
  function openSupport(draft?: string) {
    setOpen(true); setView("support"); setSupErr(null);
    if (draft) setSupDraft(draft);
    void loadSupport();
  }
  async function sendSupport(text: string) {
    const t = text.trim();
    if (t.length < 2 || supBusy) return;
    setSupBusy(true); setSupErr(null);
    try {
      const r = await fetch("/api/support/web", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, path: typeof location !== "undefined" ? location.pathname : null }),
      });
      const j = await r.json().catch(() => null);
      if (r.status === 401) { setSupAuth(false); return; }
      if (!j?.ok) { setSupErr(j?.error || "تعذّر الإرسال — جرّب بعد قليل."); return; }
      setSupDraft("");
      setSup((m) => [...(m || []), { id: `local-${Date.now()}`, mine: true, text: t, at: new Date().toISOString() }]);
      setWaiting(Date.now());
    } catch { setSupErr("تعذّر الإرسال — تأكد من الاتصال وجرّب مرة ثانية."); }
    finally { setSupBusy(false); }
  }
  /* ننتظر الرد: نسأل كل 4 ثوانٍ حتى 4 دقائق، ونتوقف حين يصل رد بعد رسالتنا */
  useEffect(() => {
    if (!waiting || !open || view !== "support") return;
    const iv = setInterval(async () => {
      const list = await loadSupport();
      const last = list?.[list.length - 1];
      if ((last && !last.mine) || Date.now() - waiting > 4 * 60_000) { setWaiting(0); }
    }, 4000);
    return () => clearInterval(iv);
  }, [waiting, open, view]);
  /* فُتح من إشعار «رد الدعم الفني» (?support=1) */
  useEffect(() => {
    if (typeof location === "undefined") return;
    const u = new URL(location.href);
    if (u.searchParams.get("support") === "1") {
      openSupport();
      u.searchParams.delete("support");
      history.replaceState(null, "", u.pathname + (u.search ? u.search : "") + u.hash);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, open, sup, view, waiting]);
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.classList.toggle("wq-help-open", open);
    return () => { document.body.classList.remove("wq-help-open"); };
  }, [open]);

  /** تسجيل صامت للمراقبة — لا ينتظره المستخدم ولا يُفشل شيئًا */
  function log(question: string, hits: ReturnType<typeof searchKB>) {
    try {
      fetch("/api/help-log", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question, answered: hits.length > 0,
          matched_id: hits[0]?.entry.id || null,
          score: hits[0] ? Math.round(hits[0].score * 100) / 100 : null,
          path: typeof location !== "undefined" ? location.pathname : null,
        }),
        keepalive: true,
      }).catch(() => {});
    } catch { /* تجاهل */ }
  }

  const NO_ANSWER = "ما لقيت جوابًا مكتوبًا لسؤالك.\n\nبدل ما أخمّن، أرسله للدعم الفني — يشوف أرقام حسابك ويرد عليك هنا.";
  const reply = (t: string, entries: HelpEntry[]): Msg =>
    entries.length ? { who: "bot", text: "", entries, q: t } : { who: "bot", noAnswer: true, text: NO_ANSWER };

  type Expert = { kind: Kind; text: string; entries: HelpEntry[] };
  /** جواب الخبير من الدليل، أو null إن تعذّر (فنرجع للكلمات) */
  async function askExpert(t: string): Promise<Expert | null> {
    /* آخر ثلاث جولات: «ما لقيت الزر» و«طيب وللجوال؟» تُفهم مما قبلها */
    const history: { q: string; a: string }[] = [];
    msgs.forEach((m, i) => {
      if (m.who !== "bot" || msgs[i - 1]?.who !== "user") return;
      history.push({ q: msgs[i - 1].text, a: m.ai ? m.text : m.entries?.[0]?.a || m.text });
    });
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 22000);
    try {
      const r = await fetch("/api/help-ai", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({ question: t, history: history.slice(-3), path: typeof location !== "undefined" ? location.pathname : null }),
      });
      const j = await r.json().catch(() => null);
      if (!j?.ok || !j.kind) return null;
      const byId = new Map(KB.map((e) => [e.id, e]));
      return { kind: j.kind, text: String(j.text || ""), entries: (j.ids || []).map((id: string) => byId.get(id)).filter(Boolean) as HelpEntry[] };
    } catch { return null; } finally { clearTimeout(timer); }
  }

  async function ask(text: string) {
    const t = text.trim();
    if (!t || thinking) return;
    setQ(""); setBrowse(false);
    const exact = exactEntry(t);
    if (exact) {
      log(t, [{ entry: exact, score: 10 }]);
      setMsgs((m) => [...m, { who: "user", text: t }, reply(t, [exact])]);
      return;
    }
    setMsgs((m) => [...m, { who: "user", text: t }]);
    setThinking(true);
    const x = await askExpert(t);
    setThinking(false);
    if (x?.text) { setMsgs((m) => [...m, { who: "bot", text: x.text, ai: x.kind, entries: x.entries, q: t }]); return; }
    if (x) { setMsgs((m) => [...m, reply(t, x.entries)]); return; }   // لم يجتز الفحص: الشرح المكتوب حرفيًّا
    const hits = searchKB(t, 3);
    log(t, hits);                             // تعذّر النموذج: الخادم لم يسجّل
    setMsgs((m) => [...m, reply(t, hits.map((h) => h.entry))]);
  }

  /** «أفاد / ما أفاد» — يُسجَّل مرة لكل جواب، ولا ينتظره المستخدم */
  function rate(i: number, helpful: boolean) {
    const m = msgs[i];
    if (!m || m.rated) return;
    setMsgs((all) => all.map((x, k) => (k === i ? { ...x, rated: helpful ? "up" : "down" } : x)));
    try {
      fetch("/api/help-log", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "feedback", question: m.q || "", helpful,
          matched_id: m.entries?.[0]?.id || null,
          path: typeof location !== "undefined" ? location.pathname : null,
        }),
        keepalive: true,
      }).catch(() => {});
    } catch { /* تجاهل */ }
  }

  const byCat = useMemo(() => {
    const m: Record<string, HelpEntry[]> = {};
    for (const e of KB) (m[e.cat] ||= []).push(e);
    return m;
  }, []);

  /* يُفتح من القائمة الموحَّدة — كان زرًّا ثالثًا عائمًا يتزاحم مع الاثنين */
  useEffect(() => {
    /* detail.support: يفتح «الدعم الفني» مباشرة، وdetail.q سؤال جاهز يعدّله المستخدم قبل الإرسال */
    const h = (e: Event) => {
      const d = (e as CustomEvent)?.detail || {};
      if (d.support) openSupport(typeof d.q === "string" ? d.q : undefined);
      else { setOpen(true); setView("help"); if (typeof d.q === "string") setQ(d.q); }
    };
    window.addEventListener("watheq:help", h);
    return () => window.removeEventListener("watheq:help", h);
  }, []);
  /* (24 نوفمبر — التقييم الثاني) Esc يغلق اللوحة كبقية النوافذ، ويرجع التركيز لما فُتحت منه */
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    opener.current = (document.activeElement as HTMLElement) || null;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); opener.current?.focus?.(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (!open) return null;


  return (
    <div className="fixed z-[45] inset-x-2 sm:inset-x-auto sm:end-4 sm:w-[390px]
                    bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:bottom-24
                    bg-white border border-line rounded-2xl shadow-2xl flex flex-col max-h-[78vh] overflow-hidden">
      <div className="bg-deep text-[#EAF1EE] px-4 py-3 flex items-center justify-between shrink-0">
        <div>
          <div className="font-display font-bold text-goldSoft text-sm">{view === "support" ? "الدعم الفني" : "مساعد وثيق"}</div>
          <div className="text-[11px] opacity-75">{view === "support" ? "نرد عليك هنا داخل وثيق" : "اسأل عن أي شيء في المنصة"}</div>
        </div>
        <button className="text-sm opacity-95 hover:opacity-100 min-w-[44px] min-h-[44px] -m-2 grid place-items-center" onClick={() => setOpen(false)} aria-label="إغلاق المساعدة">✕</button>
      </div>

      <div className="flex border-b border-line text-xs font-semibold shrink-0" role="tablist">
        <button role="tab" aria-selected={view === "help"} onClick={() => setView("help")}
          className={`flex-1 py-2.5 min-h-[44px] ${view === "help" ? "text-deep border-b-2 border-gold" : "text-muted"}`}>💬 اسأل المساعد</button>
        <button role="tab" aria-selected={view === "support"} onClick={() => openSupport()}
          className={`flex-1 py-2.5 min-h-[44px] ${view === "support" ? "text-deep border-b-2 border-gold" : "text-muted"}`}>🛟 اسأل الدعم الفني</button>
      </div>

      {view === "support" ? (
        <>
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5" aria-live="polite">
            {sup === null ? <div className="text-xs text-muted">…</div>
              : !supAuth ? (
                <div className="bg-[#FBF1DF] border border-goldSoft rounded-xl p-3 text-[13px] leading-relaxed">
                  الدعم داخل الموقع للمشتركين — سجّل الدخول ثم اسأل، أو راسلنا على واتساب.
                  <button className="btn btn-wa text-xs w-full justify-center mt-2.5" onClick={() => openExternal(waAsk(supDraft))}>💬 واتساب</button>
                </div>
              ) : (
                <>
                  {!sup.length && (
                    <p className="text-sm text-ink leading-relaxed">
                      اكتب مشكلتك كما هي — مثل «المتأخر على وحدة 4 في عمارة النعيم 1,250 وهو عليه 850». نشوف أرقام حسابك ونرد عليك هنا بالخطوات.
                      <span className="block text-xs text-muted mt-1.5">ما يحتاج قرارًا (الأسعار، الاسترجاع، تعديل مالي) يُرفع لصاحب وثيق مباشرة.</span>
                    </p>
                  )}
                  {sup.map((m) => (
                    <div key={m.id} className={m.mine ? "text-left" : ""}>
                      <span className={`inline-block rounded-2xl px-3 py-2 text-[13px] leading-[1.8] whitespace-pre-line max-w-[88%] text-right ${m.mine ? "bg-deep text-[#EAF1EE] rounded-bl-md" : "bg-paper border border-line rounded-br-md text-ink"}`}>
                        {m.text}
                      </span>
                    </div>
                  ))}
                  {!!waiting && <div className="text-xs text-muted ps-1 animate-pulse">الدعم يراجع حسابك ويكتب الرد… (عادة أقل من دقيقة)</div>}
                  {!waiting && sup.length > 0 && sup[sup.length - 1].mine && (
                    <div className="text-[11px] text-muted ps-1">وصلت رسالتك. إذا تأخر الرد يصلك تنبيه حين يُكتب.</div>
                  )}
                </>
              )}
            <div ref={endRef} />
          </div>
          {supAuth && (
            <div className="border-t border-line p-2.5 shrink-0">
              {supErr && <div className="text-[11px] text-late mb-1.5">{supErr}</div>}
              <form onSubmit={(e) => { e.preventDefault(); void sendSupport(supDraft); }} className="flex gap-2 items-end">
                <textarea className="fld text-sm flex-1 min-h-[44px] max-h-32 resize-none" rows={2} value={supDraft} maxLength={2000}
                  onChange={(e) => setSupDraft(e.target.value)} placeholder="اكتب مشكلتك…" aria-label="رسالتك للدعم الفني"
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendSupport(supDraft); } }} />
                <button type="submit" className="btn btn-gold text-sm px-4 min-h-[44px]" disabled={supDraft.trim().length < 2 || supBusy}>{supBusy ? "…" : "أرسل"}</button>
              </form>
            </div>
          )}
        </>
      ) : (<>
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {!msgs.length && !browse && (
          <>
            <p className="text-sm text-ink leading-relaxed">
              أهلًا. اسألني عن أي شيء في وثيق بلغتك العادية، مثل «المستأجر دفع نص الإيجار» أو «كيف أعدّل مصروف». وتقدر تكمّل السؤال إذا ما وضح الجواب.
            </p>
            <div className="space-y-1.5">
              {SUGGESTED.map((s) => (
                <button key={s} onClick={() => ask(s)}
                  className="block w-full text-right text-xs bg-paper hover:bg-paper2 border border-line rounded-xl px-3 py-2 transition">
                  {s}
                </button>
              ))}
            </div>
            <button onClick={() => setBrowse(true)} className="text-xs text-goldInk font-semibold underline underline-offset-4">
              أو تصفّح كل المواضيع
            </button>
          </>
        )}

        {browse && (
          <div className="space-y-3">
            <button onClick={() => setBrowse(false)} className="text-xs text-muted">← رجوع</button>
            {Object.entries(byCat).map(([cat, list]) => (
              <div key={cat}>
                <div className="text-[11px] font-bold text-goldInk mb-1">{CATEGORIES[cat as HelpEntry["cat"]]}</div>
                <div className="space-y-1">
                  {list.map((e) => (
                    <button key={e.id} onClick={() => ask(e.q)}
                      className="block w-full text-right text-xs text-ink hover:text-deep border-b border-line/60 pb-1.5">
                      {e.q}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {msgs.map((m, i) => (
          <div key={i} className={m.who === "user" ? "text-left" : ""}>
            {m.who === "user" ? (
              <span className="inline-block bg-deep text-[#EAF1EE] rounded-2xl rounded-bl-md px-3 py-2 text-sm max-w-[85%] text-right">
                {m.text}
              </span>
            ) : (
              <div className="space-y-2">
                {m.ai && (
                  <div className="bg-paper border border-line rounded-xl p-3">
                    <div className="text-[14px] text-ink leading-[1.9] whitespace-pre-line">{m.text}</div>
                    {!!m.entries?.length && m.ai !== "none" && (
                      <div className="mt-2.5 pt-1.5 border-t border-line/70">
                        {m.entries.map((e) => (
                          <details key={e.id} className="group">
                            <summary className="cursor-pointer list-none min-h-[40px] flex items-center gap-1.5 text-[12.5px] font-semibold text-goldInk">
                              <span aria-hidden className="transition group-open:-rotate-90">‹</span><span>{e.q}</span>
                            </summary>
                            <div className="text-[13px] text-ink leading-[1.9] whitespace-pre-line pb-2">{e.a}</div>
                          </details>
                        ))}
                      </div>
                    )}
                    {m.ai !== "answer" && (
                      m.ai === "general"
                        ? <a href="/dashboard/advisor" className="btn btn-ghost text-xs w-full justify-center min-h-[44px] mt-2">🧠 افتح المستشار الذكي</a>
                        : <button className="btn btn-gold text-xs w-full justify-center min-h-[44px] mt-2" onClick={() => openSupport(m.q || "")}>🛟 اسأل الدعم الفني</button>
                    )}
                  </div>
                )}
                {!m.ai && m.entries?.map((e, k) => (
                  <div key={e.id} className="bg-paper border border-line rounded-xl p-3">
                    {k > 0 && <div className="text-[10px] text-muted mb-1">وقد تقصد أيضًا:</div>}
                    <div className="font-semibold text-deep text-sm mb-1.5">{e.q}</div>
                    <div className="text-[13px] text-ink leading-[1.9] whitespace-pre-line">{e.a}</div>
                  </div>
                ))}
                {(m.ai === "answer" || (!m.ai && !!m.entries?.length)) && (
                  <div className="flex items-center gap-2 text-[11px] text-muted ps-1">
                    {!m.rated ? (
                      <>
                        <span>أفادك الجواب؟</span>
                        <button onClick={() => rate(i, true)} className="border border-line rounded-full px-2.5 py-1 hover:bg-paper min-h-[32px]" aria-label="أفاد">👍 نعم</button>
                        <button onClick={() => rate(i, false)} className="border border-line rounded-full px-2.5 py-1 hover:bg-paper min-h-[32px]" aria-label="ما أفاد">👎 لا</button>
                      </>
                    ) : m.rated === "up" ? (
                      <span>شكرًا 🙏</span>
                    ) : (
                      <span className="flex flex-wrap items-center gap-2">
                        <span>نعتذر — أرسل سؤالك للدعم الفني ونرد عليك هنا.</span>
                        <button className="btn btn-gold text-[11px] px-3 py-1 min-h-[32px]" onClick={() => openSupport(m.q || "")}>🛟 اسأل الدعم الفني</button>
                      </span>
                    )}
                  </div>
                )}
                {m.noAnswer && (
                  <div className="bg-[#FBF1DF] border border-goldSoft rounded-xl p-3">
                    <div className="text-[13px] text-ink leading-relaxed whitespace-pre-line mb-2.5">{m.text}</div>
                    <button className="btn btn-gold text-xs w-full justify-center min-h-[44px]"
                      onClick={() => openSupport(msgs[i - 1]?.text || "")}>
                      🛟 أرسل سؤالك للدعم الفني
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {thinking && <div className="text-xs text-muted ps-1 animate-pulse" aria-live="polite">أكتب لك الجواب…</div>}
        <div ref={endRef} />
      </div>

      <div className="border-t border-line p-2.5 shrink-0">
        <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
          <input className="fld text-sm flex-1" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder={msgs.length ? "كمّل سؤالك…" : "اكتب سؤالك…"} maxLength={500} aria-label="سؤالك" />
          <button type="submit" className="btn btn-gold text-sm px-4" disabled={!q.trim() || thinking}>اسأل</button>
        </form>
        {msgs.length > 0 && (
          <button onClick={() => { setMsgs([]); setBrowse(false); }} className="text-[11px] text-muted mt-1.5">
            ابدأ من جديد
          </button>
        )}
      </div>
      </>)}
    </div>
  );
}
