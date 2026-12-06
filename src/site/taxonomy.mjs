// Rule-based section and topic tagging (architecture: "Topic pages: rule-based
// topic tagging from the taxonomy file"). No model is involved: publisher
// categories first, then fixed title phrases, then the source's only section.
export function loadTaxonomy(tax) {
  const sections = tax.sections;
  const byId = new Map(sections.map(s => [s.id, s]));
  const byCategory = new Map();
  for (const s of sections) for (const c of s.categories || []) byCategory.set(c.toLowerCase(), s.id);
  // History & Impact subjects are sets of sections, so a piece's section decides its subject.
  const subjects = (tax.historySubjects && tax.historySubjects.list) || [];
  const subjectOfSection = new Map();
  for (const sub of subjects) for (const sec of sub.sections) {
    if (!byId.has(sec)) throw new Error(`history subject ${sub.id} names unknown section ${sec}`);
    if (subjectOfSection.has(sec)) throw new Error(`section ${sec} is in two history subjects`);
    subjectOfSection.set(sec, sub.id);
  }
  return { ...tax, sections, byId, byCategory, subjects, subjectOfSection };
}

const norm = s => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9' -]+/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();
let lastText = null, lastNorm = '';
// Whole-phrase match, allowing a plural ending: "solar storm" matches "solar storms", "ai" never matches "aid".
export function phraseIn(text, phrase) {
  let re = cache.get(phrase);
  if (!re) { re = new RegExp(`(^| )${esc(norm(phrase))}(s|es)?( |$)`); cache.set(phrase, re); }
  if (text !== lastText) { lastText = text; lastNorm = norm(text); }   // a headline is tested against many phrases: normalise it once
  return re.test(lastNorm);
}

// Returns { section, how } or { section: null }.
// `rights` are the item's EFFECTIVE rights (the source's, narrowed by any item-level profile). Where analysis is not
// confirmed neither the retained publisher categories nor the headline are read: only the register's own section default
// for a one-section source applies, or the item stays unclassified. The default for `rights` is the source-level right.
export function sectionFor(item, source, T, rights = null) {
  const analyse = rights ? rights.analyse === 'confirmed' : (source.rights.analyse && source.rights.analyse.status === 'confirmed');
  if (analyse) {
    for (const c of item.cats || []) { const id = T.byCategory.get(c.toLowerCase().trim()); if (id) return { section: id, how: 'category' }; }
    if (item.title) for (const r of T.titleRules) if (r.patterns.some(p => phraseIn(item.title, p))) return { section: r.section, how: 'title' };
  }
  const launch = (source.sections || []);
  if (launch.length === 1 && T.launchDefaults[launch[0]]) return { section: T.launchDefaults[launch[0]], how: 'source' };
  return { section: null, how: 'untagged' };
}

// Topic tags by whole-phrase match on text the source lets us analyse.
export function tagsFor(text, T) {
  if (!text) return [];
  // A tag may list `not` phrases that cancel it ("nuclear powers" are states, not power stations); most tags have none.
  return T.tags.filter(tag => tag.patterns.some(p => phraseIn(text, p)) && !(tag.not || []).some(p => phraseIn(text, p))).map(tag => tag.id);
}

export const launchOf = (sectionId, T) => T.byId.get(sectionId)?.launch ?? null;
