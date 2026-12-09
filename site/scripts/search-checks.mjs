// Checks on what the search index and the indexed pages declare. Plain functions, so the repository's tests run them on small examples and
// check-dist.mjs runs them over the built site (HTML) and the built Pagefind index (fragments).
//
// Every indexed page says what it is (a Pagefind filter `kind`) and, where it has one, which section (a filter `section`), so a result can show
// both without anything being analysed again. Interface wording that only labels controls and notes must stay out of the index, so a snippet
// is made of what the page is about.
export const KINDS = ['story', 'section', 'briefing', 'library', 'history'];
// Wording found only in the story page's own controls, notes and table headings, and in the Save buttons.
export const INTERFACE_PHRASES = ['Grouped automatically', 'Only where they differ', 'How they put it', 'Built from publication times', 'Headline as published by', 'Save for later', 'Read it there'];

const filtersOf = html => [...html.matchAll(/\bdata-pagefind-filter="([^"]*)"/g)].map(m => m[1]);

// One built HTML page: if it is indexed (it has a data-pagefind-body) it declares exactly one known kind and at most one well-formed section.
export function checkSearchPage(html) {
  if (!/\bdata-pagefind-body\b/.test(html)) return [];
  const errs = [], f = filtersOf(html), kinds = f.filter(x => x.startsWith('kind:')), secs = f.filter(x => x.startsWith('section:'));
  if (kinds.length !== 1) errs.push(`an indexed page declares ${kinds.length} search kinds (needs exactly one)`);
  else if (!KINDS.includes(kinds[0].slice(5))) errs.push(`unknown search kind "${kinds[0].slice(5)}"`);
  if (secs.length > 1) errs.push('an indexed page declares more than one section');
  for (const s of secs) if (!/^section:[a-z0-9-]+$/.test(s)) errs.push(`malformed section filter "${s}"`);
  return errs;
}

// The built index: fragments are JSON (gunzipped by the caller). Each has its url, its text, its filters and its title.
export function checkSearchFragments(texts, { phrases = INTERFACE_PHRASES } = {}) {
  const errs = []; let seen = 0;
  for (const t of texts) {
    let f; try { f = JSON.parse(t); } catch { continue; }
    if (!f || typeof f !== 'object' || typeof f.content !== 'string' || typeof f.url !== 'string') continue;
    seen++;
    const kind = f.filters && f.filters.kind;
    if (!kind || !kind.length) errs.push(`${f.url}: indexed without a kind filter`);
    else if (!KINDS.includes(kind[0])) errs.push(`${f.url}: unknown kind "${kind[0]}"`);
    if (!f.meta || !f.meta.title) errs.push(`${f.url}: indexed without a title`);
    // A story result always names whose headline it is, so the index must say: a publisher filter on every story, and a section basis that is one of two words.
    if (kind && kind[0] === 'story' && !((f.filters.publisher || []).some(x => typeof x === 'string' && x))) errs.push(`${f.url}: a story indexed without a publisher filter`);
    for (const b of (f.filters && f.filters.secbasis) || []) if (b !== 'story' && b !== 'source') errs.push(`${f.url}: unknown section basis "${b}"`);
    for (const p of phrases) if (f.content.includes(p)) errs.push(`${f.url}: interface wording in the search text ("${p}")`);
  }
  if (!seen) errs.push(`no search fragments could be read, so the index could not be checked (${texts.length} files; first starts ${JSON.stringify(String(texts[0] || '').slice(0, 48))})`);
  return errs;
}
