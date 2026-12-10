/** وثيق — استدعاء Claude API (ANTHROPIC_API_KEY الموجود في Vercel) */
export const AGENT_MODEL = () => process.env.SUPPORT_AGENT_MODEL || "claude-sonnet-5-5";
export const REVIEW_MODEL = () => process.env.SUPPORT_REVIEW_MODEL || "claude-opus-5-5";

export type Block = { type: string; [k: string]: any };
export type Msg = { role: "user" | "assistant"; content: string | Block[] };

export async function claude(opts: { model: string; system: string; cacheSystem?: boolean; messages: Msg[]; tools?: any[]; maxTokens?: number }): Promise<{ content: Block[]; stop_reason: string; usage?: any }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY غير مضبوط");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", cache: "no-store",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: opts.maxTokens || 1500,
      system: [{ type: "text", text: opts.system, ...(opts.cacheSystem ? { cache_control: { type: "ephemeral" } } : {}) }],
      messages: opts.messages,
      ...(opts.tools?.length ? { tools: opts.tools } : {}),
    }),
  });
  if (!res.ok) throw new Error(`claude ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export const textOf = (content: Block[]) => content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
