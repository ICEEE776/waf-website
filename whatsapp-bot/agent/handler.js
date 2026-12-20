/* Glue between the worker and the agent loop: turns a finished run into WhatsApp messages. */

import { runAgent } from "./loop.js";
import { setAgentHandler, SAFE_REPLY } from "./worker.js";
import { defaultLlm } from "./llm.js";
import { maybeSummarize } from "./profile.js";
import { enrichJobs } from "./ingest.js";
import { REQUEST_TOOLS, requestFacts, requestsNote } from "./reqtools.js";

/* The hooks every run gets: request tools, what the staff said (for the guard), open requests (for the agent). */
export const defaultHooks = {
  extraTools: () => REQUEST_TOOLS,
  requestFacts,
  contextNote: requestsNote,
};

const text = (body) => ({ type: "text", text: { body, preview_url: false } });

/* deps: { llm, hooks, suggester, onFallback({ phone, reason, run }) , onRun(run) } */
export function createAgentHandler(deps = {}) {
  const llm = deps.llm ?? defaultLlm;
  return async function handle({ phone, jobs, profileName }) {
    await enrichJobs(jobs ?? []); // voice notes and photos become text first
    const run = await runAgent({ phone, llm, suggester: deps.suggester, hooks: deps.hooks ?? defaultHooks });
    await deps.onRun?.({ phone, run, jobs });
    if (run.status === "fallback") {
      await deps.onFallback?.({ phone, reason: run.reason, run, profileName });
      return [text(SAFE_REPLY)];
    }
    maybeSummarize(phone, llm).catch(() => {}); // fold old messages into the summary, off the reply path
    return run.texts.map(text);
  };
}

export const installAgent = (deps) => setAgentHandler(createAgentHandler(deps));
