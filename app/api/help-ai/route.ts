import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createClient as admin } from "@supabase/supabase-js";
import { EXPERT_SYSTEM, EXPERT_TAIL, askExpert, kbGuide, riyadhDayStartISO, type Turn } from "@/lib/help-ai";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * مساعد وثيق: يكتب الجواب من دليل lib/help-kb وحده، ويُفحص قبل عرضه (lib/help-ai).
 *
 * يعيد: { ok, kind, text, ids } — وtext فارغ يعني أن الجواب لم يجتز الفحص، فتعرض
 * الواجهة المداخل المكتوبة حرفيًّا. وعند أي تعذّر (off/capped/limited/error) تعود
 * الواجهة للبحث بالكلمات بصمت.
 *
 * التكلفة: الدليل مخزَّن مؤقتًا (prompt caching)، ومعدّل لكل عنوان (20 سؤالًا/10 دقائق)،
 * وسقف يومي للمنصة (HELP_AI_DAILY، افتراضيًّا 200).
 * لا يُرسل للنموذج إلا نص المحادثة نفسها — لا بيانات حساب ولا وحدات ولا مستأجرين.
 */
const RATE = new Map<string, { n: number; t: number }>();
const WINDOW = 10 * 60_000;
const PREVIEW = process.env.VERCEL_ENV === "preview";   // نسخة الاختبار: لا تكتب في سجل الأسئلة
const MAX = PREVIEW ? 200 : 20;
const SYSTEM = EXPERT_SYSTEM + kbGuide() + EXPERT_TAIL;

export async function POST(req: Request) {
  const none = (extra: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ids: [], text: "", ...extra });
  try {
    const body = await req.json().catch(() => null);
    const question = String(body?.question || "").trim().slice(0, 500);
    if (question.length < 2) return NextResponse.json({ ok: false }, { status: 400 });
    const history: Turn[] = Array.isArray(body?.history) ? body.history.slice(-3) : [];

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
    const now = Date.now(), cur = RATE.get(ip);
    if (cur && now - cur.t < WINDOW) { if (cur.n >= MAX) return none({ limited: true }); cur.n++; }
    else RATE.set(ip, { n: 1, t: now });
    if (RATE.size > 5000) RATE.clear();

    const key = process.env.ANTHROPIC_API_KEY;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key || !url || !sk) return none({ off: true });
    const db = admin(url, sk, { auth: { persistSession: false } });

    const cap = Math.max(0, Number(process.env.HELP_AI_DAILY ?? 200) || 0);
    const { count } = await db.from("help_queries").select("id", { count: "exact", head: true })
      .eq("via", "ai").gte("created_at", riyadhDayStartISO());
    if ((count ?? 0) >= cap) return none({ capped: true });

    let uid: string | null = null;
    try { uid = (await createClient().auth.getUser()).data?.user?.id ?? null; } catch { /* زائر */ }

    /* محاولتان على الأكثر ضمن 27 ثانية: الثانية فقط إن لم يجتز الجواب الأول الفحص */
    const until = Date.now() + 27_000; let usage: unknown = null, down = false;
    const asked = await askExpert(async (messages) => {
      const left = until - Date.now(); if (left < 4_000) return null;
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        cache: "no-store", method: "POST", signal: AbortSignal.timeout(Math.min(20_000, left)),
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: process.env.HELP_MODEL || "claude-haiku-5-5",
          max_tokens: 4000,   // يشمل تفكير النموذج قبل الجواب؛ 1200 كانت تقطع بعض الأجوبة
          system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
          messages,
        }),
      });
      if (!res.ok) { console.error("help-ai", res.status, (await res.text()).slice(0, 200)); down = true; return null; }
      const data = await res.json(); usage = data?.usage;
      return { raw: (data?.content || []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("\n"), stop: data?.stop_reason };
    }, question, history);
    if (!asked?.x) { if (!down) console.error("help-ai: شكل غير متوقع"); return none({ error: true }); }
    const { x, why, raw, tries } = asked;
    if (why) console.warn("help-ai: لم يجتز الفحص", why, tries);

    if (!PREVIEW) await db.from("help_queries").insert({
      user_id: uid, question: question.slice(0, 300), answered: x.kind === "answer" && x.entries.length > 0,
      matched_id: x.entries[0]?.id || null, score: null, via: "ai",
      path: body?.path ? String(body.path).slice(0, 120) : null,
    });
    return NextResponse.json({ ok: true, kind: x.kind, text: why ? "" : x.text, ids: x.entries.map((e) => e.id),
      ...(PREVIEW ? { why, raw, tries, usage } : {}) });
  } catch (e) {
    console.error("help-ai", e);
    return none({ error: true });
  }
}
