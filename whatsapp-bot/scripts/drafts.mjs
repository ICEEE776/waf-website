/* npm run drafts [-- --export <phone>]
   Shadow mode: shows each agent draft next to what the old bot actually answered (needs Supabase).
   --export <phone>: writes that customer's messages as an eval case skeleton in eval/conversations/. */

import fs from "node:fs";
const { getDb } = await import("../lib/store.js");
const db = getDb();
if (!db) {
  console.log("No Supabase configured: drafts are only kept in the database. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(0);
}
const exportIdx = process.argv.indexOf("--export");
if (exportIdx > -1) {
  const phone = process.argv[exportIdx + 1];
  const { data } = await db.from("wa_messages").select("direction,body,role,created_at").eq("phone", phone).order("id").limit(60);
  const turns = (data ?? []).filter((m) => m.direction === "in" && m.body && !m.role?.startsWith("sys")).map((m) => ({ say: m.body }));
  fs.mkdirSync(new URL("../eval/conversations/", import.meta.url), { recursive: true });
  const file = new URL(`../eval/conversations/exported-${Date.now()}.json`, import.meta.url);
  fs.writeFileSync(file, JSON.stringify({ name: "exported (edit expectations)", customer: turns, expect: { never: [] } }, null, 2));
  console.log(`wrote ${file.pathname} (customer numbers are not included; review before committing)`);
  process.exit(0);
}
const { data: drafts } = await db.from("wa_messages").select("phone,body,created_at").eq("role", "draft").order("id", { ascending: false }).limit(30);
for (const d of (drafts ?? []).reverse()) {
  const t = new Date(d.created_at);
  const { data: around } = await db.from("wa_messages").select("direction,body,role,created_at").eq("phone", d.phone).gte("created_at", new Date(t - 180_000).toISOString()).lte("created_at", new Date(+t + 60_000).toISOString()).order("id");
  const asked = [...(around ?? [])].reverse().find((m) => m.direction === "in" && m.role !== "system");
  const old = (around ?? []).find((m) => m.direction === "out" && m.role !== "draft");
  console.log(`\n── ...${d.phone.slice(-4)} · ${d.created_at}\nعميل : ${asked?.body ?? "?"}\nالقديم: ${old?.body ?? "(لا رد)"}\nالوكيل: ${d.body}`);
}
