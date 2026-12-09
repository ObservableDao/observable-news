// Builds the site snapshot: everything the Astro site renders, derived from the
// pipeline state, the source register, the taxonomy and the reviewed library.
// Rights are applied here and re-checked by the validator and by the site:
// an item whose source does not permit headline display is left out entirely,
// excerpts appear only under a confirmed excerpt right, and images only under a
// confirmed image right with a complete licence record.
import { loadTaxonomy, sectionFor, tagsFor } from './taxonomy.mjs';
import { describeGroup, rankGroups, homepage, RANK_RULES_VERSION } from './rank.mjs';
import { buildEdition } from './edition.mjs';
import { usableLibrary, definitionsFor, backgroundFor, contextFor, oneThing } from './library.mjs';
import { londonToUtc, londonDate } from './time.mjs';
import { decideItem, sourceRightsMap, productionItemPolicy, mayGroup, effectiveHistory, HISTORY_RIGHT } from '../ingest/item-policy.mjs';
import { productionSignals, titleKey, cleanTimes } from '../ingest/revisions.mjs';
import { REVISION_WORDING } from './wording.mjs';
import { applyHolds, productionHolds } from '../sources/holds.mjs';
import { creditFor, attributionOf } from '../sources/attribution.mjs';
import { productionCreditRendering } from '../sources/credit-gate.mjs';
import { requireStamp } from '../product/stamp.mjs';
import { isTrustedState } from '../product/collected.mjs';

// /2 (M2A A2): `publishers` now counts distinct publishing organisations (it counted feeds); groups gain articles, feeds, coverage and byOwner.
export const SNAPSHOT_SCHEMA = 'observable-site-snapshot/2';
const ok = (s, r) => s.rights[r] && s.rights[r].status === 'confirmed';   // source-level
const mode = list => { const n = new Map(); for (const x of list) if (x) n.set(x, (n.get(x) || 0) + 1); return [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null; };

// itemPolicy (A4): a second, independent check at the last gate before anything is rendered or indexed. Stored state is
// never trusted to have been filtered: an item of a policy source is re-decided here from its recorded organisation,
// and one that cannot be allowed (or has no recorded organisation) is left out whatever state says.
export function buildSiteSnapshot({ register, state, taxonomy, library, imageFor = () => null, now, synthetic, editionDates = [], buildId = null, itemPolicy = productionItemPolicy(), signals = productionSignals(), holds = productionHolds(), creditRendering = productionCreditRendering(), stamp = { product: 'public' }, purposes = null, editionSelector = null, liveEdition = false }) {
  requireStamp(state, stamp, 'state', { legacyPublic: isTrustedState(state, stamp.product) });
  // Documentary holds are applied here again, at the last gate, so a held right is never shown whatever the stored state holds.
  register = applyHolds(register, holds);
  const T = loadTaxonomy(taxonomy);
  const sources = new Map(register.sources.map(s => [s.id, s]));
  const nowIso = new Date(now).toISOString();

  // 1. Displayable items.
  const analysableIds = new Set(), items = [], hidden = { creditNotRendered: 0, creditIncomplete: 0, noHeadlineRight: 0, unknownSource: 0, excludedByItemPolicy: 0, fetchNotPermitted: 0, ungrouped: 0 };
  for (const it of Object.values(state.items)) {
    const s = sources.get(it.sourceId);
    if (!s) { hidden.unknownSource++; continue; }
    // Stored state is never trusted to have been swept: the CURRENT permission is applied here to every item, for ordinary
    // sources and policy sources alike, so a withdrawal shows at once even if no collector run has happened since.
    let rights = sourceRightsMap(s), decision = { decision: 'allow', rights, profile: null };
    if (itemPolicy.sources.has(s.id)) {
      const d = decideItem({ source: s, org: Array.isArray(it.org) ? it.org : [], orgFrom: it.orgFrom ?? null, policy: itemPolicy, now });
      if (d.decision === 'exclude') { hidden.excludedByItemPolicy++; continue; }
      rights = d.rights; decision = d;
    }
    if (rights.fetch !== 'confirmed') { hidden.fetchNotPermitted++; continue; }
    const rok = r => rights[r] === 'confirmed';   // item-level: the source's right narrowed by any profile
    if (!rok('headline') || !it.title) { hidden.noHeadlineRight++; continue; }
    const excerpt = rok('excerpt') && it.excerpt ? it.excerpt : null;
    // A source whose register entry carries attribution requirements is displayed only where the site renders the credit they
    // ask for (`creditRendering`, false until every surface that shows its items is verified to carry it), and only an item whose
    // credit can be complete. An item that cannot be credited as required is left out: it fails closed.
    if (s.attribution && !creditRendering) { hidden.creditNotRendered++; continue; }
    const cr = creditFor(s, it, { excerpt });
    if (!cr.ok) { hidden.creditIncomplete++; continue; }
    // Classification reads the item's EFFECTIVE analysis right: without it neither the stored categories nor the headline are
    // inspected, here or for any attachment below, however the stored record came to carry them.
    // `editionSelector` (P4) is passed only by the Personal build: it receives the same arguments as buildEdition and returns an edition. Absent (every Public build), buildEdition runs unchanged.
    // `purposes` is passed only by the Personal build: a map of source id -> { categorise, analyse } holding that source's own effective purposes, so
    // the one shared `analyse` right cannot stand in for them. Absent (every Public build), it changes nothing.
    const P = purposes ? (purposes[s.id] || { categorise: false, analyse: false }) : null;
    const analysable = rok('analyse') && (!P || P.analyse);
    const { section, how: sectionHow } = sectionFor(it, s, T, !P || P.categorise ? rights : { ...rights, analyse: 'not-permitted' });
    // Topic tags are topic matching: in the Personal build they need the source's own `categorise` purpose as well (P4), not only `analyse`.
    const tags = analysable && (!P || P.categorise) ? tagsFor(`${it.title} ${excerpt || ''}`, T) : [];
    if (analysable) analysableIds.add(it.id);
    // An item whose group right is no longer confirmed but still carries a stored hash (state not yet swept) does not take
    // part in a group here: it stands alone, so withdrawn grouping is not displayed.
    const stale = it.sh !== undefined && !mayGroup(rights);
    if (stale) hidden.ungrouped++;
    const rec = { id: it.id, src: s.id, url: it.url, title: it.title, excerpt, at: it.publishedAt, sec: section, tags, gid: stale ? `u-${it.id}` : it.groupId, ...(P ? { secHow: sectionHow } : {}) };
    if (cr.credit) rec.credit = cr.credit;
    // A3: what a retained item may carry beyond its current headline, each under its own CURRENT permission, applied here again
    // whatever the stored record holds. Previous titles need the history right (effective only where headline is); the
    // publisher-stated time needs the headline right; a correction signal needs the headline right AND the analyse right its
    // category field is read under, AND a reviewed mapping that still supports it. The observed time is shown only with
    // history. Every time is checked against the BUILD time by the one shared rule (revisions.mjs) first: an invalid or
    // unsupported time in unswept state is never shown, and a stored correction without a valid observation time is not shown.
    const history = effectiveHistory({ source: s, decision, policy: itemPolicy }) === 'confirmed';
    const held = cleanTimes(it, now);
    if (held.stated) rec.stated = held.stated;
    if (history && held.rev && Array.isArray(held.rev.recent)) {
      const cur = titleKey(it.title), partial = !!held.rev.partial;
      const earlier = [held.rev.first, ...held.rev.recent].filter((e, k, a) => e && typeof e.t === 'string' && titleKey(e.t) !== cur && a.findIndex(x => x && titleKey(x.t) === titleKey(e.t)) === k)
        .map((e, k) => ({ t: e.t, ...(e.seen ? { seen: e.seen } : {}), ...(e.stated ? { stated: e.stated } : {}), first: !partial && k === 0 && titleKey(e.t) === titleKey(held.rev.first.t) }));
      if (earlier.length) { rec.rev = { n: held.rev.n, earlier, ...(partial ? { partial: true } : {}) }; if (held.ts) rec.seenAt = held.ts; }   // the observed time is shown only where the headline has changed
    }
    if (held.corr && analysable && signals.supports(held.corr, s.id, now)) rec.corr = { kind: held.corr.kind, seen: held.corr.seen };
    const img = rok('images') ? imageFor(it, s) : null;
    if (img) {
      const L = img.licence || {};
      const complete = L.licence && L.licenceUrl && L.creator && img.alt;
      if (complete && (L.kind !== 'generated' || synthetic)) rec.img = img;
    }
    items.push(rec);
  }
  items.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1);
  const itemsById = new Map(items.map(i => [i.id, i]));
  // Text is offered to phrase matching only for an item whose effective analysis right is confirmed.
  const textOf = i => analysableIds.has(i.id) ? `${i.title} ${i.excerpt || ''}` : '';

  // 2. Groups from displayable items.
  const byGroup = new Map();
  for (const it of items) { const l = byGroup.get(it.gid) || []; l.push(it); byGroup.set(it.gid, l); }
  let groups = [...byGroup.entries()].map(([gid, its]) => {
    const g = describeGroup(gid, its, new Map([...sources].map(([k, v]) => [k, v])));
    g.section = mode(its.map(i => i.sec)) || itemsById.get(g.lead).sec;
    g.tags = [...new Set(its.flatMap(i => i.tags))].sort();
    g.page = g.owners >= 2;                 // a page for each group with two or more independent publishers
    return g;
  });
  groups = rankGroups(groups, now, sources, itemsById);
  const groupsById = new Map(groups.map(g => [g.id, g]));

  // 3. Reviewed library and editorial attachments.
  const lib = usableLibrary(library, now).map(x => ({ ...x }));
  // History & Impact: each reviewed piece belongs to the subject that holds its section.
  for (const x of lib) if (x.kind === 'history') x.subject = T.subjectOfSection.get(x.section) ?? null;
  const yearOf = x => parseInt(x.year, 10) || 0;
  const historySubjects = T.subjects.map(sub => {
    const pieces = lib.filter(x => x.kind === 'history' && x.subject === sub.id).sort((a, b) => yearOf(a) - yearOf(b) || a.id.localeCompare(b.id));
    // Featured: the piece an editor marked, otherwise the most recently reviewed. Never generated.
    const featured = pieces.find(x => x.featured) || [...pieces].sort((a, b) => (b.reviewedAt < a.reviewedAt ? -1 : b.reviewedAt > a.reviewedAt ? 1 : a.id.localeCompare(b.id)))[0] || null;
    return { id: sub.id, name: sub.name, short: sub.short || sub.name, sections: sub.sections, dek: sub.dek, pieces: pieces.map(x => x.id), featured: featured ? featured.id : null };
  });
  const libById = new Map(lib.map(x => [x.id, x]));
  const byUrl = new Map(items.map(i => [i.url, i]));
  for (const x of lib) {
    if (x.kind === 'bigger-picture') { const it = byUrl.get(x.forUrl); const g = it && groupsById.get(it.gid); if (g && g.page) g.biggerPicture = x.id; }
    if (x.kind === 'ai-evidence') { const it = byUrl.get(x.forUrl); if (it) it.evidence = x.id; }
  }
  for (const g of groups) {
    const lead = itemsById.get(g.lead);
    const att = { definitions: definitionsFor(textOf(lead), lib), background: backgroundFor(g.tags, lib), context: contextFor(g.tags, lib) };
    if (att.definitions.length || att.background || att.context) g.attachments = att;
  }

  // 4. Homepage, latest, sections.
  const home = homepage(groups, now, g => g.section);
  const latest = [...items].reverse().map(i => i.id);
  const sectionIndex = {};
  for (const s of T.sections) {
    if (s.editorial) continue;
    sectionIndex[s.id] = { items: latest.filter(id => itemsById.get(id).sec === s.id), groups: groups.filter(g => g.section === s.id).map(g => g.id) };
  }

  // 5. Daily Briefing editions, oldest first so "led yesterday" can apply.
  const editions = [];
  const featured = new Map(); // library id -> last date featured as One Thing
  let prev = null;
  for (const date of [...editionDates].sort()) {
    const [y, m, d] = date.split('-').map(Number);
    // `liveEdition` is passed only by the Personal build: its briefing is made when the person's data changes, so it covers the last 24 hours up to now
    // rather than the Public overnight window, which ends at 05:45 and would leave a briefing built at lunchtime empty.
    const builtAtMs = liveEdition ? now : londonToUtc(y, m, d, 6, 12);
    if (builtAtMs > now) continue;
    const visible = items.filter(i => Date.parse(i.at) <= builtAtMs);
    const vGroups = groups.map(g => ({ ...g, items: g.items.filter(id => Date.parse(itemsById.get(id).at) <= builtAtMs) })).filter(g => g.items.length);
    const led = new Set();
    if (prev) for (const e of prev.items) { const g = groupsById.get(e.group); const since = g && g.items.some(id => Date.parse(itemsById.get(id).at) > Date.parse(prev.builtAt)); if (!since) led.add(e.group); }
    const consulted = { items: visible.length + 0, sources: new Set(visible.map(i => i.src)).size };
    const ed = (editionSelector || buildEdition)({ date, window: liveEdition ? { from: now - 24 * 3_600_000, to: now } : null, builtAt: new Date(builtAtMs).toISOString(), groups: vGroups, items: itemsById, sources, launchOf: g => T.byId.get(g.section)?.launch ?? null, ledYesterday: led, consulted });
    // Attachments from the reviewed library.
    const ctxPerSection = new Set();
    for (const e of ed.items) {
      const lead = itemsById.get(e.lead), g = groupsById.get(e.group);
      const defs = definitionsFor(textOf(lead), lib);
      const bg = backgroundFor(g.tags, lib);
      let ctx = null;
      if (!ctxPerSection.has(e.launch)) { ctx = contextFor(g.tags, lib); if (ctx) ctxPerSection.add(e.launch); }
      if (defs.length || bg || ctx) e.attachments = { definitions: defs, background: bg, context: ctx };
    }
    const recent = new Set([...featured.entries()].filter(([, d]) => (Date.parse(date) - Date.parse(d)) / 86400_000 < 30).map(([id]) => id));
    const topTags = ed.items.slice(0, 3).flatMap(e => groupsById.get(e.group).tags);
    ed.oneThing = oneThing(topTags, lib, recent, date);
    if (ed.oneThing) featured.set(ed.oneThing, date);
    if (ed.status !== 'none') editions.push(ed);
    prev = ed;
  }

  // 6. Health for /status and partial-source notices.
  const health = Object.fromEntries([...sources.keys()].map(id => [id, (state.sources[id] && state.sources[id].health) || 'unknown']));

  return {
    schema: SNAPSHOT_SCHEMA, ...stamp, synthetic: !!synthetic, generatedAt: nowIso, today: londonDate(now), buildId,
    notice: synthetic ? 'Synthetic sample content for design review. Publishers are fictional and no headline here is real reporting.' : null,
    wording: REVISION_WORDING,
    rules: { rank: RANK_RULES_VERSION, edition: editions[0]?.rulesVersion || null },
    sections: T.sections.map(s => ({ id: s.id, name: s.name, token: s.token, launch: s.launch, priority: s.priority, kind: s.kind || 'news', editorial: !!s.editorial, dek: s.dek })),
    launchSections: T.launchSections,
    tags: T.tags.map(t => ({ id: t.id, label: t.label })),
    attribution: creditRendering ? Object.fromEntries(register.sources.filter(s => s.attribution && ok(s, 'headline') && ok(s, 'fetch')).map(s => [s.id, attributionOf(s)])) : {},
    sources: register.sources.filter(s => ok(s, 'headline') && ok(s, 'fetch') && (creditRendering || !s.attribution)).map(s => ({ id: s.id, name: s.name, ownerGroup: s.ownerGroup, sourceType: s.sourceType, typeLabel: s.typeLabel || null, homepage: s.homepage, excerpt: ok(s, 'excerpt'), images: ok(s, 'images'), licence: s.licence || null, history: ok(s, HISTORY_RIGHT), signals: (signals.bySource.get(s.id) || []).length > 0 })),
    items, groups, home, latest, sectionIndex, editions, library: lib, historySubjects, health,
    counts: { items: items.length, groups: groups.length, pages: groups.filter(g => g.page).length, hidden },
  };
}
