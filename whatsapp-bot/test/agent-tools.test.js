import test from "node:test";
import assert from "node:assert/strict";
import { createToolset, newRound } from "../agent/tools.js";
import { _setFlags } from "../agent/data.js";

const mk = (suggester) => { const ctx = { round: newRound() }; return { ctx, t: createToolset({ ctx, suggester }) }; };

test("rejects bad arguments with a readable error", async () => {
  const { t } = mk();
  assert.match((await t.call("find_nearest_branches", {})).error, /district or lat/);
  assert.match((await t.call("find_nearest_branches", { lat: 24.7 })).error, /together/);
  assert.match((await t.call("find_nearest_branches", { district: "x", service: "nonsense" })).error, /one of/);
  assert.match((await t.call("find_nearest_branches", { district: "x", extra: 1 })).error, /not allowed/);
  assert.match((await t.call("nope", {})).error, /unknown tool/);
});

test("incomplete data never denies a branch", async () => {
  _setFlags({ branchesComplete: false });
  const { t } = mk();
  const r = await t.call("find_nearest_branches", { district: "حي غير موجود ابداً" });
  assert.equal(r.found, false);
  assert.equal(r.data_incomplete, true);
  const near = await t.call("find_nearest_branches", { lat: 24.9, lng: 46.7 });
  assert.equal(near.found, true);
  assert.equal(near.data_complete, false);
  assert.equal(near.nearest_among_known_branches_only, true);
});

test("complete data may say not found, without the incomplete warning", async () => {
  _setFlags({ branchesComplete: true });
  const { t } = mk();
  const r = await t.call("find_nearest_branches", { district: "حي غير موجود ابداً" });
  assert.equal(r.found, false);
  assert.equal(r.data_incomplete, undefined);
  _setFlags({ branchesComplete: false });
});

test("district with a branch is matched by name, typos included; no distances in output", async () => {
  const { t } = mk();
  const r = await t.call("find_nearest_branches", { district: "النرجز" });
  assert.equal(r.branches[0].slug, "al-narjis-14");
  assert.ok(!/distance|km/i.test(JSON.stringify(r)));
});

test("hours appear only when verified", async () => {
  _setFlags({ hoursVerified: false });
  let r = await mk().t.call("get_branch", { slug: "al-narjis-14" });
  assert.equal(r.branch.hours, undefined);
  _setFlags({ hoursVerified: true });
  r = await mk().t.call("get_branch", { slug: "al-narjis-14" });
  assert.ok(r.branch.hours);
  _setFlags({ hoursVerified: false });
});

test("a branch with no phone of its own offers no number", async () => {
  const r = await mk().t.call("get_branch", { slug: "al-qayrawan" });
  assert.equal("phone" in JSON.parse(JSON.stringify(r.branch)), false);
});

test("suggest_size: marks suggestions, rejects malformed or low-confidence", async () => {
  const good = mk(async () => ({ size: "205/55 r16", confidence: "high" }));
  const r = await good.t.call("suggest_size", { car_make: "Toyota", car_model: "Camry", car_year: 2020 });
  assert.deepEqual([r.size, r.is_suggestion], ["205/55R16", true]);
  assert.deepEqual(good.ctx.round.suggestedSizes, ["205/55R16"]);
  const low = mk(async () => ({ size: "205/55R16", confidence: "low" }));
  assert.equal((await low.t.call("suggest_size", { car_make: "Xx", car_model: "Y", car_year: 2020 })).size, null);
  const junk = mk(async () => ({ size: "big", confidence: "high" }));
  assert.equal((await junk.t.call("suggest_size", { car_make: "Xx", car_model: "Y", car_year: 2020 })).size, null);
  assert.match((await good.t.call("suggest_size", { car_make: "Xx", car_model: "Y", car_year: 1800 })).error, />=/);
});

test("contacts: roadside scope excludes towing; tool output is recorded for the guard", async () => {
  const { t, ctx } = mk();
  const r = await t.call("get_contacts", {});
  assert.match(r.roadside_scope, /No towing/);
  assert.equal(ctx.round.toolText.length, 1);
});

test("get_contacts exposes only the roadside number (customers are never sent to a staff line)", async () => {
  const { contacts } = await import("../agent/data.js");
  assert.deepEqual(Object.keys(contacts()), ["roadside"]);
});
