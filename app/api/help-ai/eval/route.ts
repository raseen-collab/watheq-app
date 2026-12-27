import { NextResponse } from "next/server";
import { EXPERT_SYSTEM, checkAnswer, expertMessages, kbGuide, parseExpert } from "@/lib/help-ai";
export const dynamic = "force-dynamic"; export const maxDuration = 60;
const QS: { q: string; h?: { q: string; a: string }[] }[] = [
 {q:"كيف انقل مستأجر من شقة 3 الى شقة 7"},{q:"ابي ارفع اكسل فيه 200 شقة وش الاعمدة"},{q:"كيف اغير بريدي"},{q:"المستاجر سكن 15 رمضان كيف ادخلها"},{q:"هل تقدر توزع الايجار على الورثة"},{q:"مستاجر طلع وعليه 2000 والتامين 3000 كيف احسبها"},{q:"كيف اضيف محاسب يشوف بس ما يعدل"},{q:"موظفي ما يطلع له زر تسجيل دفعة"},{q:"الموظف ما يقدر يتراجع عن دفعة"},{q:"وصلني تحويل من ايجار بس ما ادري لاي مستاجر"},{q:"المستاجر دفع 3 شهور قدام"},{q:"ابي اوقف التذكير عن مستاجر رفعت عليه"},{q:"كيف احط شعار مكتبي"},{q:"وش يصير لو ما جددت الاشتراك"},{q:"ابي نسخة من بياناتي كلها"},{q:"فاتورة كهربا مشتركة بين 3 محلات"},{q:"سجلت التامين كانه ايجار"},{q:"ابي اطلع سند القبض انجليزي وارسله واتس"},{q:"كيف احسب نسبة المكتب من المالك"},{q:"حولت للمالك 20000 وين اكتبها"},{q:"المالك يقول وصلني اقل من التقرير"},{q:"ابي اجتماع الجمعية ومحضره"},{q:"الزبون اخذ الشقة وابي احسب السعي"},{q:"كيف اخلي وثيق عندي بالشاشة الرئيسية بالايفون"},{q:"عندي مصعد وحارس والفواتير تتكرر"},{q:"قسط اخير يختلف"},{q:"المستاجر عنده رقمين"},{q:"ليه نسبة الاشغال 90"},{q:"وش الجديد في وثيق"},{q:"تقدر تكلم المستاجر عني"},
];
export async function GET(req: Request) {
  if (process.env.VERCEL_ENV !== "preview") return new NextResponse("Not Found", { status: 404 });
  const u = new URL(req.url), from = +(u.searchParams.get("from") || 0), to = +(u.searchParams.get("to") || 14), model = u.searchParams.get("m") || "claude-haiku-5-5";
  const system = [{ type: "text", text: EXPERT_SYSTEM + kbGuide(), cache_control: { type: "ephemeral" } }];
  const one = async (x: (typeof QS)[0]) => { const t = Date.now();
    const r = await fetch("https://api.anthropic.com/v1/messages", { cache: "no-store", method: "POST", headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 4000, system, messages: expertMessages(x.q, x.h) }) });
    const d = await r.json(); if (!r.ok) return { q: x.q, err: d };
    const raw = (d.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n"), e = parseExpert(raw);
    return { q: x.q, ms: Date.now() - t, kind: e?.kind, ids: e?.entries.map((z) => z.id), why: e ? checkAnswer(e, [x.q, ...(x.h || []).map((z) => z.q)].join("\n")) : "parse", text: e?.text || raw, u: d.usage && [d.usage.input_tokens, d.usage.cache_creation_input_tokens, d.usage.cache_read_input_tokens, d.usage.output_tokens], stop: d.stop_reason }; };
  const list = QS.slice(from, to), out = [await one(list[0])]; out.push(...await Promise.all(list.slice(1).map(one)));
  return NextResponse.json(out);
}
