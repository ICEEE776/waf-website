/* What was sent to staff and the owner, kept in that phone's session (wa_sessions):
   - sent: plain messages, so one that Meta refuses later (closed 24h window) can be resent as a template.
   - handoffs: customers passed to this staff member, so a free-text answer is not applied to another customer's request. */

import * as store from "../lib/store.js";

const DAY = 24 * 3600_000;
const patch = async (phone, fn) => {
  const s = (await store.getSession(phone)) ?? {};
  fn(s);
  await store.saveSession(phone, s);
};
const recent = (list, now) => (list ?? []).filter((x) => now - x.at < DAY).slice(-20);

export const rememberSent = (phone, id, body, template) =>
  id && body && template ? patch(phone, (s) => (s.sent = [...recent(s.sent, Date.now()), { id, body: body.slice(0, 1000), template, at: Date.now() }])) : null;

export const findSent = async (phone, id) => ((await store.getSession(phone))?.sent ?? []).find((x) => x.id === id) ?? null;

export const rememberHandoff = (staffPhone, customer) => patch(staffPhone, (s) => (s.handoffs = [...recent(s.handoffs, Date.now()), { customer, at: Date.now() }]));

export const handoffCustomers = async (staffPhone) => recent((await store.getSession(staffPhone))?.handoffs, Date.now()).map((x) => x.customer);
