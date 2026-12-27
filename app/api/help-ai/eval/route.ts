import { NextResponse } from "next/server";
import { EXPERT_SYSTEM, EXPERT_TAIL, checkAnswer, expertMessages, kbGuide, parseExpert, retryNote } from "@/lib/help-ai";
import { KB } from "@/lib/help-kb";
import QS from "./questions.json";
export const dynamic = "force-dynamic"; export const maxDuration = 60;
type Q = { q: string; id?: string | null; kind?: string; h?: { q: string; a: string }[]; src?: string };
const A = "https://api.anthropic.com/v1/messages/batches";
const H = () => ({ "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" });
const MODEL = "claude-haiku-5-5";
export async function GET(req: Request) {
  if (process.env.VERCEL_ENV !== "preview") return new NextResponse("Not Found", { status: 404 });
  const u = new URL(req.url).searchParams, a = u.get("a"), qs = QS as Q[];
  const start = async (requests: any[]) => { const r = await fetch(A, { cache: "no-store", method: "POST", headers: H(), body: JSON.stringify({ requests }) }); return NextResponse.json(await r.json()); };
  if (a === "gen") return start(KB.map((e, i) => ({ custom_id: `g${i}`, params: { model: MODEL, max_tokens: 3000, messages: [{ role: "user", content:
    `أنت تكتب أسئلة اختبار لمساعد برنامج إدارة أملاك سعودي. الموضوع:\n${e.q}\n${e.a}\n\nاكتب 16 سؤالًا مختلفًا يكتبها صاحب مكتب عقاري أو موظفه من جواله ويكون جوابها هذا الموضوع بالتحديد لا غيره. نوّع: لهجات (نجدية، حجازية، جنوبية، ومصري أو سوداني يعمل موظفًا)، أخطاء إملائية، كلمات قليلة، وصف مشكلة أو موقف واقعي بدون اسم الميزة، سؤال نعم/لا، وشكوى. لا تستعمل أسماء الأزرار إلا في سؤال أو سؤالين، ولا تنسخ صيغة السؤال أعلاه. سؤال في كل سطر، بلا ترقيم ولا أي كلام آخر.` }] } })));
  if (a === "run") { const from = +(u.get("from") || 0), to = +(u.get("to") || 0);
    const system = [{ type: "text", text: EXPERT_SYSTEM + kbGuide() + EXPERT_TAIL, cache_control: { type: "ephemeral", ttl: "1h" } }];
    return start(qs.slice(from, to).map((x, i) => ({ custom_id: `q${from + i}`, params: { model: MODEL, max_tokens: 4000, system, messages: expertMessages(x.q, x.h) } }))); }
  const id = u.get("id") || ""; if (!/^msgbatch_\w+$/.test(id)) return NextResponse.json({ n: qs.length });
  const b = await (await fetch(`${A}/${id}`, { cache: "no-store", headers: H() })).json();
  if (a === "retry" && b.processing_status === "ended") {
    const ls = (await (await fetch(`${A}/${id}/results`, { cache: "no-store", headers: H() })).text()).trim().split("\n").map((l) => JSON.parse(l));
    const system = [{ type: "text", text: EXPERT_SYSTEM + kbGuide() + EXPERT_TAIL, cache_control: { type: "ephemeral", ttl: "1h" } }];
    const reqs = ls.flatMap((l) => { const m = l.result?.message; if (!m) return []; const x = qs[+l.custom_id.slice(1)];
      const raw = (m.content || []).filter((z: any) => z.type === "text").map((z: any) => z.text).join("\n"), e = parseExpert(raw);
      const why = m.stop_reason === "max_tokens" ? "cut" : e ? checkAnswer(e, [x.q, ...(x.h || []).map((z) => z.q)].join("\n")) : "parse";
      return why ? [{ custom_id: l.custom_id, params: { model: MODEL, max_tokens: 4000, system, messages: [...expertMessages(x.q, x.h), { role: "assistant", content: raw.trim().slice(0, 3000) || "-" }, { role: "user", content: retryNote(why) }] } }] : []; });
    return reqs.length ? start(reqs) : NextResponse.json({ none: true }); }
  if (b.processing_status !== "ended" || a === "st") return NextResponse.json({ st: b.processing_status, c: b.request_counts, e: b.error });
  const lines = (await (await fetch(`${A}/${id}/results`, { cache: "no-store", headers: H() })).text()).trim().split("\n").map((l) => JSON.parse(l));
  const use = [0, 0, 0, 0]; let err: any = null;
  const out = lines.map((l) => { const m = l.result?.message; if (!m) { err ||= l.result; return { i: l.custom_id, err: l.result?.type }; }
    const c = m.usage || {}; use[0] += c.input_tokens || 0; use[1] += c.cache_creation_input_tokens || 0; use[2] += c.cache_read_input_tokens || 0; use[3] += c.output_tokens || 0;
    const raw = (m.content || []).filter((z: any) => z.type === "text").map((z: any) => z.text).join("\n");
    if (l.custom_id[0] === "g") return { i: l.custom_id, id: KB[+l.custom_id.slice(1)].id, t: raw };
    const x = qs[+l.custom_id.slice(1)], e = parseExpert(raw);
    return { i: +l.custom_id.slice(1), k: e?.kind, ids: e?.entries.map((z) => z.id), why: m.stop_reason === "max_tokens" ? "cut" : e ? checkAnswer(e, [x.q, ...(x.h || []).map((z) => z.q)].join("\n")) : "parse", t: e?.text || raw }; });
  return NextResponse.json({ use, err, out });
}
