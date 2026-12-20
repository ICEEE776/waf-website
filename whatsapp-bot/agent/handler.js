/* Glue between the worker and the agent loop: turns a finished run into WhatsApp messages. */

import { config } from "../lib/config.js";
import { runAgent } from "./loop.js";
import { setAgentHandler, SAFE_REPLY } from "./worker.js";
import { defaultLlm } from "./llm.js";
import { maybeSummarize } from "./profile.js";
import { recordRun, budgetCheck, alertOwner } from "./runs.js";
import { handoff } from "./reqtools.js";
import { enrichJobs } from "./ingest.js";
import { REQUEST_TOOLS, requestFacts, requestsNote } from "./reqtools.js";

/* The hooks every run gets: request tools, what the staff said (for the guard), open requests (for the agent). */
export const defaultHooks = {
  extraTools: () => REQUEST_TOOLS,
  requestFacts,
  contextNote: requestsNote,
};

const text = (body) => ({ type: "text", text: { body, preview_url: false } });

/* deps: { llm, hooks, suggester, onRun(info), onFallback(info) } (all optional). */
export function createAgentHandler(deps = {}) {
  const llm = deps.llm ?? defaultLlm;
  return async function handle({ phone, jobs, profileName }) {
    const t0 = Date.now();
    await enrichJobs(jobs ?? []); // voice notes and photos become text first

    /* Cost limits: over the limit = safe reply + hand-off + alert, no model call. */
    const budget = await budgetCheck(phone).catch(() => ({ ok: true }));
    let run;
    if (!budget.ok) run = { status: "fallback", reason: budget.reason, texts: [], usage: { input: 0, output: 0, cached: 0, calls: 0 }, toolsUsed: [], guardRejections: [], budget: true };
    else run = await runAgent({ phone, llm, suggester: deps.suggester, hooks: deps.hooks ?? defaultHooks });

    await recordRun({ phone, run, durationMs: Date.now() - t0 }).catch((e) => console.error("[runs]", e?.message ?? e));
    await deps.onRun?.({ phone, run, jobs });

    if (run.status === "fallback" && config.agentMode === "shadow") return []; // drafts only: no safe reply, no hand-off, no alerts
    if (run.status === "fallback") {
      /* Principle 6: every failure ends in a safe reply or a hand-off. */
      await deps.onFallback?.({ phone, reason: run.reason, run, profileName });
      await handoff({ phone, reason: "other", summary: { wants: "العميل كتب والمساعد ما قدر يرد بأمان", done: `سبب التحويل: ${String(run.reason).slice(0, 120)}`, needed: "الرد على العميل يدوياً", urgency: "normal" } }).catch(() => {});
      if (run.budget || run.guardFailed || /model error|not set/.test(run.reason ?? "")) await alertOwner(run.budget ? "budget" : run.guardFailed ? "guard" : "model", `${run.reason} (العميل ${String(phone).slice(-4)}...)`);
      return [text(SAFE_REPLY)];
    }
    maybeSummarize(phone, llm).catch(() => {}); // fold old messages into the summary, off the reply path
    return run.texts.map(text);
  };
}

export const installAgent = (deps) => setAgentHandler(createAgentHandler(deps));
