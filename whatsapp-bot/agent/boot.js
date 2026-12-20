/* Installs the agent into the worker once per process (webhook and cron both import this). */
import { installAgent } from "./handler.js";
import { config } from "../lib/config.js";
import { setWindowHook } from "./worker.js";
import { windowClosedHook } from "./ownerhooks.js";

let done = false;
export function bootAgent(deps = {}) {
  if (done && !deps.force) return;
  done = true;
  installAgent(deps);
  setWindowHook(windowClosedHook);
}
export const agentEnabled = () => config.agentMode !== "off";
