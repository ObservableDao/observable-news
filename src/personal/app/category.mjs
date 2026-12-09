// Which category label a Personal page may show beside a story, and where it comes from.
//
// There is no new store and no new analysis here. A label is one of two things that already exist:
//   1. what the current build assigned to the story (its section on the news pages), read from the generation's own map (`maps.sectionOf`),
//      which is made under the same permissions as the pages and is retired with them; or
//   2. the source's own reviewed section from the configuration (the first one listed), for a story that is not in the current build
//      (its keeping time ended, its wording was withdrawn, the source is not subscribed) and for reading-only stories, which are never built.
// A source that declares no section gets no label from either: the shared pipeline defaults an undeclared source to World, and that is a
// default, not a classification anyone reviewed, so it is never shown as one. The label is never written to a bookmark or to the history:
// it is looked up when the page is made, so when the classification stops being allowed the saved link stays and the label simply goes.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const declaredSections = source => (source && Array.isArray(source.sections) ? source.sections.filter(x => typeof x === 'string' && x) : []);

// The section ids and display names the news pages use: the reviewed taxonomy, nothing else.
export function sectionIndex(taxonomy) {
  const byId = new Map();
  for (const s of (taxonomy && taxonomy.sections) || []) if (s && s.id) byId.set(s.id, { id: s.id, name: s.name, token: s.token });
  return byId;
}

// UK and World say where an event happened. A publisher's own location is not that: a UK publisher reports trials in France, and a world
// service reports a London inquiry. So outside the build a source's reviewed section is shown only when it is a subject (Defence, Space...), never
// as UK or World. Inside the build the news pages' own answer stands, so Saved agrees with the page the story came from.
export const LOCATION_SECTIONS = Object.freeze(['uk', 'world']);

// The source's reviewed section: the first one listed, read as a section id, or as a launch name through the taxonomy's launch defaults.
// Where the source may be categorised and lists more than one section, its stories are told apart by their own classification, and a story
// that has none here (outside the build) is not given the first section by default: it shows no label.
export function reviewedSectionOf(source, taxonomy, index = sectionIndex(taxonomy), { categorise = false } = {}) {
  const list = declaredSections(source), first = list[0];
  if (!first || (categorise && list.length > 1)) return null;
  const viaLaunch = taxonomy && taxonomy.launchDefaults && taxonomy.launchDefaults[first];
  const id = viaLaunch && index.has(viaLaunch) ? viaLaunch : index.has(first) ? first : null;
  return id && !LOCATION_SECTIONS.includes(id) ? index.get(id) : null;
}

// The label for one story. `keys` are the ids it may be known by (item id, group id); `maps` is the live generation's map or null.
// Inside the current build the build's answer stands, including "no section" (so a page never shows a label the news pages do not).
//
// Two bases, and a page says which. `story`: the build classified this story itself (a publisher category or a headline rule). `source`: only the
// source's own subject stands in (the build's single-section default, or the reviewed section outside the build); the story itself was not
// classified, and an institution's story is not implied to concern the institution's main subject. A map written without a basis is read as
// `source`: a label is never called the story's own without the build saying so. A source-level answer is never UK or World (publisher location).
export function categoryFor({ keys = [], source, maps, taxonomy, index = sectionIndex(taxonomy), categorise = false }) {
  const table = maps && maps.sectionOf, how = (maps && maps.sectionBasis) || {};
  if (table) for (const k of keys) {
    if (k && Object.prototype.hasOwnProperty.call(table, k)) {
      const id = table[k]; if (!id || !index.has(id)) return null;
      const basis = how[k] === 'story' ? 'story' : 'source';
      return basis === 'source' && LOCATION_SECTIONS.includes(id) ? null : { ...index.get(id), basis };
    }
  }
  const r = reviewedSectionOf(source, taxonomy, index, { categorise });
  return r ? { ...r, basis: 'source' } : null;
}

// What the build map records: the section of each story and group the current build shows, for sources that declare reviewed sections.
export function sectionMap(snap, sourcesById) {
  const out = {}, ok = srcId => declaredSections(sourcesById[srcId]).length > 0;
  const srcOf = new Map((snap.items || []).map(i => [i.id, i.src])), byId = new Map((snap.items || []).map(i => [i.id, i]));
  for (const i of snap.items || []) if (ok(i.src)) out[i.id] = i.sec || null;
  for (const g of snap.groups || []) if ((g.items || []).length && g.items.every(id => ok(srcOf.get(id)))) out[g.id] = g.section || null;
  return out;
}

// How each of those sections was decided: `story` only where the build's own classification of the story (a publisher category or a headline
// rule) gave it; everything else is the source's subject. A group is `story` when a member that carries the group's section got it that way.
export function sectionBasisMap(snap, sourcesById) {
  const sections = sectionMap(snap, sourcesById), out = {}, byId = new Map((snap.items || []).map(i => [i.id, i]));
  const own = i => i && (i.secHow === 'category' || i.secHow === 'title');
  for (const i of snap.items || []) if (Object.prototype.hasOwnProperty.call(sections, i.id)) out[i.id] = own(i) ? 'story' : 'source';
  for (const g of snap.groups || []) if (Object.prototype.hasOwnProperty.call(sections, g.id)) out[g.id] = (g.items || []).some(id => { const i = byId.get(id); return own(i) && i.sec === g.section; }) ? 'story' : 'source';
  return out;
}

const TOKEN = /^[a-z0-9-]{1,12}$/;
// The label as a page shows it: the section's own colour class, then the source (publisher attribution stays), then anything else.
export function kickerHtml(cat, ...rest) {
  const name = cat ? (cat.basis === 'source' ? `${cat.name} source` : cat.name) : '', head = cat && TOKEN.test(cat.token || '') ? `<span class="k-${cat.token}">${esc(name)}</span>` : cat ? esc(name) : '';
  return [head, ...rest.filter(Boolean)].filter(Boolean).join(' · ');
}
