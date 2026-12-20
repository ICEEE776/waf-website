/* Provider adapter: the agent talks only to this small interface, so the provider can change later.

   chat({ model, system, messages, tools, jsonSchema, maxOutputTokens, cacheKey, signal })
     system:   string (stable text first: it is what prompt caching reuses)
     messages: neutral items
                 { role: "user", content }
                 { role: "assistant", content, toolCalls?: [{ id, name, args }] }
                 { role: "tool", callId, name, content }
     tools:    [{ name, description, parameters }]
     jsonSchema: { name, schema }  ask for strict JSON text instead of free text
   -> { text, toolCalls: [{ id, name, args }], usage: { input, output, cached } }

   OpenAI implementation: Responses API, stateless (store:false). Model ids come from the environment. */

import OpenAI from "openai";
import { config } from "../lib/config.js";

let client = null;
export const getClient = () => (client ??= new OpenAI({ apiKey: config.openaiKey, timeout: 40_000, maxRetries: 1 }));

const toInput = (messages) =>
  messages.flatMap((m) => {
    if (m.role === "tool") return [{ type: "function_call_output", call_id: m.callId, output: m.content }];
    if (m.role === "assistant") {
      const items = [];
      if (m.content) items.push({ role: "assistant", content: m.content });
      for (const c of m.toolCalls ?? []) items.push({ type: "function_call", call_id: c.id, name: c.name, arguments: JSON.stringify(c.args ?? {}) });
      return items;
    }
    return [{ role: "user", content: m.content }];
  });

export async function openaiChat({ model, system, messages, tools = [], jsonSchema = null, maxOutputTokens = 700, cacheKey = "waf-agent", signal }) {
  if (!model) throw new Error("model id is not set (OPENAI_MODEL_* in the environment)");
  const body = {
    model,
    instructions: system,
    input: toInput(messages),
    store: false,
    max_output_tokens: maxOutputTokens,
    prompt_cache_key: cacheKey,
  };
  if (tools.length) body.tools = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters }));
  if (jsonSchema) body.text = { format: { type: "json_schema", name: jsonSchema.name, schema: jsonSchema.schema, strict: true } };
  const res = await getClient().responses.create(body, { signal });
  const toolCalls = (res.output ?? [])
    .filter((o) => o.type === "function_call")
    .map((o) => {
      let args = {};
      try { args = JSON.parse(o.arguments || "{}"); } catch { args = { __invalid_json: true }; }
      return { id: o.call_id, name: o.name, args };
    });
  return {
    text: (res.output_text ?? "").trim(),
    toolCalls,
    usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, cached: res.usage?.input_tokens_details?.cached_tokens ?? 0 },
  };
}

/* The model-like object the rest of the code receives. Tests pass a scripted one instead. */
export const defaultLlm = { chat: openaiChat };

/* Scripted LLM for tests and offline demos: steps are objects or functions(request) -> object. */
export function scriptedLlm(steps) {
  const queue = [...steps];
  const calls = [];
  return {
    calls,
    async chat(req) {
      calls.push(req);
      const step = queue.shift();
      if (!step) throw new Error("scriptedLlm: no more steps");
      const r = typeof step === "function" ? await step(req) : step;
      if (r instanceof Error) throw r;
      return { text: "", toolCalls: [], usage: { input: 100, output: 20, cached: 0 }, ...r };
    },
  };
}
