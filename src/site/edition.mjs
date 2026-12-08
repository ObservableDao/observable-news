// The unattended Daily Briefing (architecture, "The unattended Daily Briefing").
// A ranked, sectioned selection of overnight coverage in the publishers' own
// permitted words. Nothing is summarised or generated; given the same inputs
// it always produces the same edition.
import { londonToUtc, addDays } from './time.mjs';
import { TIER, stableHash } from './rank.mjs';

export const EDITION_RULES_VERSION = 'edition-1';
export const QUOTAS = { uk: 3, world: 3, 'science-space': 2, 'technology-ai': 2, business: 1, 'defence-aerospace': 1 };
export const CAP = 12, MIN_ITEMS = 6, MAX_LEADS_PER_PUBLISHER = 3;
const SECTION_PRIORITY = { uk: 1, world: 1, 'science-space': 0.7, 'technology-ai': 0.7, business: 0.5, 'defence-aerospace': 0.4 };

// Window: 06:00 the previous day to 05:45 today, Europe/London.
export function editionWindow(date) {
  const [y, m, d] = addDays(date, -1).split('-').map(Number);
  const [ty, tm, td] = date.split('-').map(Number);
  return { from: londonToUtc(y, m, d, 6, 0), to: londonToUtc(ty, tm, td, 5, 45) };
}

// groups: described groups; items: Map id -> item; sources: Map id -> source;
// launchOf(group) -> launch section id; ledYesterday: Set of group ids that led
// yesterday's edition with no new items since.
// The candidate groups for an edition, scored by the shared rule (Public and Personal use the same scoring; only the selection differs).
export function editionCandidates({ date, groups, items, sources, launchOf, ledYesterday = new Set(), window = null }) {
  const { from, to } = window || editionWindow(date);
  const inWindow = it => { const t = Date.parse(it.at); return t >= from && t <= to; };
  const src = it => sources.get(it.src);
  const candidates = [];
  for (const g of groups) {
    const its = g.items.map(id => items.get(id)).filter(inWindow);
    if (!its.length) continue;                                   // nothing from this group in the window
    const launch = launchOf(g);
    if (!launch || !(launch in QUOTAS)) continue;
    const owners = new Set(its.map(it => src(it).ownerGroup));
    const indep = new Set(its.filter(it => src(it).sourceType === 'independent-news').map(it => src(it).ownerGroup));
    const lead = [...its].sort((a, b) => (TIER[src(a).sourceType] - TIER[src(b).sourceType]) || (a.at < b.at ? -1 : 1))[0];
    const hoursBeforeEnd = (to - Date.parse(its[its.length - 1].at)) / 3_600_000;
    let s = 3 * indep.size + 1.5 * (owners.size - indep.size) + (TIER[src(lead).sourceType] === 1 ? 1 : 0) + 2 * Math.exp(-hoursBeforeEnd / 12) + 2 * SECTION_PRIORITY[launch];
    if (owners.size < 2) s -= 4;                                 // single-source penalty
    if (ledYesterday.has(g.id)) s -= 3;                          // led yesterday, nothing new since
    candidates.push({ g, its, lead, launch, owners: owners.size, independentLead: src(lead).sourceType === 'independent-news', s });
  }
  candidates.sort((a, b) => (b.s - a.s) || (stableHash(`${date}:${a.g.id}`) - stableHash(`${date}:${b.g.id}`)));
  return { candidates, from, to, src, inWindow };
}

// groups: described groups; items: Map id -> item; sources: Map id -> source;
// launchOf(group) -> launch section id; ledYesterday: Set of group ids that led
// yesterday's edition with no new items since.
export function buildEdition({ date, builtAt, groups, items, sources, launchOf, ledYesterday = new Set(), consulted }) {
  const { candidates, from, to, src, inWindow } = editionCandidates({ date, groups, items, sources, launchOf, ledYesterday });

  // Greedy pick with section quotas, the publisher-lead cap and the 12-item cap.
  const picked = [], perSection = {}, perPublisher = {};
  for (const c of candidates) {
    if (picked.length >= CAP) break;
    if ((perSection[c.launch] || 0) >= QUOTAS[c.launch]) continue;
    if ((perPublisher[c.lead.src] || 0) >= MAX_LEADS_PER_PUBLISHER) continue;
    picked.push(c); perSection[c.launch] = (perSection[c.launch] || 0) + 1; perPublisher[c.lead.src] = (perPublisher[c.lead.src] || 0) + 1;
  }
  // Balance: where independent coverage exists, at least a third of items are led by independent reporting.
  const need = Math.ceil(picked.length / 3);
  let have = picked.filter(c => c.independentLead).length;
  for (const alt of candidates) {
    if (have >= need) break;
    if (!alt.independentLead || picked.includes(alt)) continue;
    const swap = [...picked].reverse().find(c => !c.independentLead && c.launch === alt.launch);
    if (!swap) continue;
    picked[picked.indexOf(swap)] = alt; have++;
  }
  // Validation gate: every displayed headline's source permits display; nothing outside the window.
  const passed = picked.filter(c => c.its.every(inWindow) && src(c.lead).rights.headline.status === 'confirmed');
  const order = Object.keys(QUOTAS);
  passed.sort((a, b) => (order.indexOf(a.launch) - order.indexOf(b.launch)) || (b.s - a.s));
  const also = candidates.filter(c => !passed.includes(c)).slice(0, 3);
  const entry = c => ({
    group: c.g.id, lead: c.lead.id, launch: c.launch, owners: c.owners,
    alsoCovered: [...new Set(c.its.map(it => it.src).filter(s => s !== c.lead.src))],
  });
  return {
    date, status: passed.length === 0 ? 'none' : passed.length < MIN_ITEMS ? 'short' : 'published',
    builtAt, rulesVersion: EDITION_RULES_VERSION, window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    consulted, items: passed.map(entry), also: also.map(entry),
  };
}
