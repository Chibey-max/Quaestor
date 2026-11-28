/** Minimal OpenAI-compatible chat client with tool calling (xAI Grok, Groq, OpenAI, others). */
export interface LlmEnv {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export function llmFromEnv(env = process.env): LlmEnv | null {
  if (!env.LLM_API_KEY || !env.LLM_BASE_URL || !env.LLM_MODEL) return null;
  return { baseUrl: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL };
}

export async function chatWithTools(
  llm: LlmEnv,
  messages: ChatMessage[],
  tools: { name: string; description: string; parameters: unknown }[],
  timeoutMs = 45_000,
): Promise<ChatMessage> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${llm.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${llm.apiKey}` },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: llm.model,
        temperature: 0,
        messages,
        tools: tools.map((x) => ({ type: "function", function: x })),
        tool_choice: "auto",
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { choices?: { message?: ChatMessage }[] };
    const m = j.choices?.[0]?.message;
    if (!m) throw new Error("LLM returned no message");
    return { role: "assistant", content: m.content ?? null, tool_calls: m.tool_calls };
  } finally {
    clearTimeout(t);
  }
}
