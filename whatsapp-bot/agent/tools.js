/* The agent's tools. Every fact the agent may say about WAF comes out of these functions.
   Each call is validated against a strict schema; a bad call returns { error } the agent can read and fix.
   ctx.round records what the tools returned this round: the output guard (guard.js) checks the reply against it. */

import { branchOffers, getDomain, getService, domains, services, guessService, branchesInDistrict, mapsUrl, branchName, isOpen24h } from "../lib/catalog.js";
import { findDistrict, nearestBranches, distanceKm } from "../lib/geo.js";
import { branches, flags, contacts, branchPhone, roadsideCoverage } from "./data.js";
import { validate } from "./schema.js";

const SECOND_BRANCH_KM = 5;
const SERVICE_SLUGS = [...domains.map((d) => d.slug), ...services.map((s) => s.slug)];
const nullable = (s) => ({ anyOf: [s, { type: "null" }] });

export const newRound = () => ({ toolText: [], suggestedSizes: [], branchLookups: 0 });

function branchView(b) {
  const out = {
    slug: b.slug,
    name: branchName(b, "ar"),
    district: b.district?.ar ?? null,
    address: b.address?.ar ?? null,
    maps_url: mapsUrl(b),
    phone: branchPhone(b),
  };
  if (flags.hoursVerified && b.hours) {
    out.hours = b.hours;
    if (isOpen24h(b)) out.open_24_hours = true;
  }
  return out;
}

const withService = (b, service) => {
  const slug = service ? (getService(service) ? service : null) : null;
  const dom = service && !slug ? service : null;
  return branchOffers(b, slug, dom); // true | false | null (not per branch)
};

function offersLabel(b, service) {
  const o = service ? withService(b, service) : null;
  return o === null ? "unknown_confirm_with_staff" : o ? "yes" : "no";
}

function findNearest({ district, lat, lng, service }) {
  const complete = flags.branchesComplete;
  const pool = branches.filter((b) => !service || withService(b, service) !== false);
  const answer = (list, extra = {}) => ({ ...(extra.match === "nearest_known" && !complete ? { may_not_be_nearest: true, note: "say 'من فروعنا القريبة منك' and do not claim it is the nearest; no hand-off needed" } : {}),
    found: list.length > 0,
    data_complete: complete,
    branches: list.map((b) => ({ ...branchView(b), offers_service: offersLabel(b, service) })),
    ...extra,
  });
  const notFound = (reason) => ({ found: false, reason, data_complete: complete, ...(complete ? {} : { data_incomplete: true, note: "branch data is incomplete: do NOT tell the customer there is no branch; hand off or ask staff" }) });

  let anchor = null;
  if (Number.isFinite(lat) && Number.isFinite(lng)) anchor = { lat, lng };
  else if (district) {
    const named = branchesInDistrict(district).filter((b) => pool.includes(b));
    if (named.length) return answer(named.slice(0, 2), { match: "district_has_branch" });
    const d = findDistrict(district);
    if (!d) return notFound("district_not_recognized");
    const byOfficialName = branchesInDistrict(d.ar).filter((b) => pool.includes(b));
    if (byOfficialName.length) return answer(byOfficialName.slice(0, 2), { match: "district_has_branch" });
    anchor = { lat: d.lat, lng: d.lng };
  }
  if (!pool.length) return notFound("no_branch_for_service");
  const [first] = nearestBranches(anchor, pool, 1);
  if (!first) return notFound("no_branch_with_coordinates");
  const firstKm = distanceKm(anchor, first);
  const [second] = nearestBranches(anchor, pool.filter((b) => b.slug !== first.slug), 1).filter((b) => b.distanceKm - firstKm <= SECOND_BRANCH_KM);
  const bySlug = (s) => branches.find((b) => b.slug === s.slug);
  return answer([bySlug(first), second && bySlug(second)].filter(Boolean), { match: "nearest_known", ...(complete ? {} : { nearest_among_known_branches_only: true }) });
}

/* Coordinates count only when the customer shared them: the model must never place him on the map itself. */
const shared = (text, lat, lng) => [...String(text).matchAll(/lat=(-?\d+(?:\.\d+)?) lng=(-?\d+(?:\.\d+)?)/g)].some((m) => Math.abs(m[1] - lat) < 0.001 && Math.abs(m[2] - lng) < 0.001);

const serviceProp = { type: "string", enum: SERVICE_SLUGS, description: "service or service-area slug" };

export const TOOL_DEFS = [
  {
    name: "find_nearest_branches",
    description: "Nearest one or two WAF branches by district name or shared location. Returns name, address, map link, phone, whether it offers the service. No distances.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        district: { type: "string", maxLength: 80, description: "district name as the customer wrote it (typos and dialect are fine)" },
        lat: { type: "number", minimum: 15, maximum: 35 },
        lng: { type: "number", minimum: 34, maximum: 56 },
        service: serviceProp,
      },
    },
    run: (input, ctx) => {
      let a = input;
      if ((a.lat !== undefined || a.lng !== undefined) && typeof ctx?.customerText === "string" && !shared(ctx.customerText, a.lat, a.lng)) {
        const { lat, lng, ...rest } = a;
        if (!rest.district?.trim()) return { error: "the customer did not share a location: pass the district he named, never coordinates" };
        a = rest;
      }
      const hasPoint = a.lat !== undefined || a.lng !== undefined;
      if (hasPoint && (a.lat === undefined || a.lng === undefined)) return { error: "lat and lng must be given together" };
      if (!hasPoint && !a.district?.trim()) return { error: "give a district or lat+lng" };
      return findNearest(a);
    },
  },
  {
    name: "get_branch",
    description: "Details of one branch by slug.",
    parameters: { type: "object", additionalProperties: false, required: ["slug"], properties: { slug: { type: "string", enum: branches.map((b) => b.slug) } } },
    run: ({ slug }) => ({ branch: branchView(branches.find((b) => b.slug === slug)), data_complete: flags.branchesComplete }),
  },
  {
    name: "list_branches",
    description: "Branches that offer a service (or all branches).",
    parameters: { type: "object", additionalProperties: false, properties: { service: serviceProp } },
    run: ({ service }) => ({
      data_complete: flags.branchesComplete,
      branches: branches.filter((b) => !service || withService(b, service) !== false).map((b) => ({ ...branchView(b), offers_service: offersLabel(b, service) })),
      ...(flags.branchesComplete ? {} : { note: "list may be incomplete" }),
    }),
  },
  {
    name: "get_service_info",
    description: "What WAF offers for a topic (tyres, batteries, oils, accessories, roadside, alignment...). Text from the company's own service pages.",
    parameters: { type: "object", additionalProperties: false, required: ["query"], properties: { query: { type: "string", minLength: 2, maxLength: 120 } } },
    run: ({ query }) => {
      const g = guessService(query);
      const d = g && getDomain(g.domain);
      if (!d) return { found: false, note: "not in the service pages: do not invent; hand off if needed" };
      return { found: true, area: { slug: d.slug, name: d.name.ar, summary: d.summary.ar }, services: d.subServices.map((s) => s.name.ar), offered_per_branch: branchOffers(branches[0], null, d.slug) !== null };
    },
  },
  {
    name: "get_contacts",
    description: "The roadside-assistance number (the only number you may give for roadside needs: flat tyre, puncture, air, battery, jump start, fitting a full tyre set at home or on the road). There is no other number to give the customer.",
    parameters: { type: "object", additionalProperties: false, properties: {} },
    run: () => ({ ...contacts(), roadside_coverage: roadsideCoverage, roadside_scope: "mobile tyre service (fitting a full set of tyres at the customer's home or on the road, mobile puncture repair), air, battery and jump start only. No towing, fuel or unlocking. Give the number ready to call." }),
  },
  {
    name: "suggest_size",
    description: "A SUGGESTED tyre size for a car (from general knowledge, unconfirmed). Only source for a size the customer did not say. Always present it as a suggestion and ask for confirmation from the tyre sidewall or door sticker.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["car_make", "car_model", "car_year"],
      properties: {
        car_make: { type: "string", minLength: 2, maxLength: 40 },
        car_model: { type: "string", minLength: 1, maxLength: 40 },
        car_year: { type: "integer", minimum: 1990, maximum: new Date().getFullYear() + 1 },
      },
    },
    run: null, // needs the model: built in createToolset
  },
];

const SIZE_RE = /^\d{3}\/\d{2}R\d{2}$/;

/* extra = other tool definitions from the other modules (profile, requests...). suggester(args) -> {size, confidence}. */
export function createToolset({ ctx, suggester = null, extra = [] }) {
  const all = [...TOOL_DEFS, ...extra];
  const byName = new Map(all.map((t) => [t.name, t]));
  return {
    definitions: all.map(({ name, description, parameters }) => ({ name, description, parameters })),
    async call(name, args) {
      const tool = byName.get(name);
      if (!tool) return { error: `unknown tool ${name}` };
      const bad = validate(tool.parameters, args ?? {}, "args");
      if (bad) return { error: bad };
      let result;
      try {
        if (name === "suggest_size") {
          const r = suggester ? await suggester(args) : null;
          const size = typeof r?.size === "string" ? r.size.replace(/\s+/g, "").toUpperCase() : null;
          if (!size || !SIZE_RE.test(size) || !["high", "medium"].includes(r?.confidence)) {
            result = { size: null, is_suggestion: true, reason: "not sure for this car: ask the customer for a photo of the tyre sidewall" };
          } else {
            ctx.round.suggestedSizes.push(size);
            result = { size, confidence: r.confidence, is_suggestion: true };
          }
        } else result = await tool.run(args ?? {}, ctx);
      } catch (err) {
        result = { error: `tool failed: ${String(err?.message ?? err).slice(0, 120)}` };
      }
      ctx.round.toolText.push(JSON.stringify(result));
      return result;
    },
  };
}
