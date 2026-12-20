/* Local test mode: chat with the bot in the terminal, no Meta account needed.

     npm run chat                      (old bot: keyword rules, no API key needed)
     npm run chat -- --agent           (the agent; needs OPENAI_API_KEY + OPENAI_MODEL_* in .env)
     OPENAI_API_KEY=... npm run chat     (real AI understanding)

   Type a message like a customer. Special commands:
     /loc 24.80 46.60    share a location 📍
     /btn menu_branch    press a button (ids are shown next to each button)
     /new                start over as a new customer
     /quit               exit */

import readline from "node:readline";

const { handleIncoming } = await import("../lib/bot.js");
const store = await import("../lib/store.js");
const { createAgentHandler } = await import("../agent/handler.js");
const AGENT = process.argv.includes("--agent");
const agentHandle = AGENT ? createAgentHandler({ onFallback: ({ reason }) => console.log(`   (fallback: ${reason})`) }) : null;
const { config } = await import("../lib/config.js");
const { aiProvider } = await import("../lib/nlu.js");

let phone = "966500000001";
let n = 0;

function show(reply) {
  if (reply.type === "text") return console.log(`\n🤖 ${reply.text.body}`);
  if (reply.type === "location") return console.log(`\n🤖 📍 ${reply.location.name} (${reply.location.latitude}, ${reply.location.longitude})`);
  const i = reply.interactive;
  console.log(`\n🤖 ${i.body.text}`);
  if (i.type === "button") for (const b of i.action.buttons) console.log(`   [ ${b.reply.title} ]  → /btn ${b.reply.id}`);
  if (i.type === "list")
    for (const s of i.action.sections) for (const r of s.rows) console.log(`   • ${r.title}  → /btn ${r.id}\n     ${r.description ?? ""}`);
  if (i.type === "cta_url") console.log(`   [ ${i.action.parameters.display_text} ] → ${i.action.parameters.url}`);
}

function toMessage(line) {
  const id = `local.${++n}`;
  const [cmd, ...rest] = line.split(/\s+/);
  if (cmd === "/loc") return { id, type: "location", location: { latitude: Number(rest[0]), longitude: Number(rest[1]) } };
  if (cmd === "/btn") return { id, type: "interactive", interactive: { type: "button_reply", button_reply: { id: rest[0], title: rest[0] } } };
  return { id, type: "text", text: { body: line } };
}

const ai = aiProvider();
console.log(`WAF bot — local test (${ai === "openai" ? `OpenAI: ${config.openaiModel}` : "keyword rules, no API key"})`);
console.log("Write like a customer. /loc lat lng · /btn id · /new · /quit\n");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "\n👤 " });
rl.prompt();
for await (const line of rl) {
  const text = line.trim();
  if (text === "/quit") break;
  if (text === "/new") {
    phone = `9665${Math.floor(10000000 + Math.random() * 89999999)}`;
    console.log("(new customer)");
  } else if (text) {
    let replies;
    if (AGENT) {
      const m = toMessage(text);
      await store.logMessage({ phone, direction: "in", type: m.type, body: m.text?.body ?? text, role: "customer" });
      replies = await agentHandle({ phone, jobs: [], profileName: "Test" });
      for (const r of replies) await store.logMessage({ phone, direction: "out", type: r.type, body: r.text?.body ?? null, role: "agent" });
    } else replies = await handleIncoming({ phone, profileName: "Test", message: toMessage(text) });
    if (!replies.length) console.log("\n🤖 (silent: chat is with staff — type القائمة to return)");
    replies.forEach(show);
  }
  rl.prompt();
}
rl.close();
