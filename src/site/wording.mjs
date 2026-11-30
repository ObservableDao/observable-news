// The one place for reader-facing count wording and for the checks that keep retired wording out (M2A step A2).
//
// Approved wording (Dream, 30 Nov 2026): "One report so far.", "2 articles from one publisher" (or the publisher's
// name), "Reports from 3 publishers", "Compare coverage", "New reports since it first appeared", "Page updated [time]".
// Counts are of distinct publishing organisations. A publisher count says how many organisations reported; it is not a
// measure of independent evidence (syndication and common upstream sources are limitations), nor of accuracy.

export const COMPARE_LABEL = 'Compare coverage';

// articles: reports in the group; publishers: distinct organisations; publisherName: the publisher's own name when it
// has one feed, else null.
export function coverageLabel({ articles, publishers, publisherName = null }) {
  if (!Number.isInteger(articles) || !Number.isInteger(publishers) || articles < 1 || publishers < 1 || publishers > articles) throw new RangeError(`bad counts: ${articles} articles, ${publishers} publishers`);
  if (publishers >= 2) return `Reports from ${publishers} publishers`;
  if (articles === 1) return 'One report so far.';
  return `${articles} articles from ${publisherName || 'one publisher'}`;
}

// Phrases Observable's own copy no longer uses. They said more than the system knows ("unconfirmed", "compiled"),
// or counted feeds as sources. They are searched for ONLY in Observable-generated text: publishers' headlines,
// quotations and excerpts may legitimately contain any of them.
export const RETIRED_PHRASES = [
  { re: /\bSingle source\b/i, why: 'one report is "One report so far.", not a statement about sources' },
  { re: /\bunconfirmed\b/i, why: 'Observable does not check reports, so it cannot call one unconfirmed' },
  { re: /\bCompiled from\b/i, why: 'nothing is compiled: each headline is one publisher\'s own' },
  { re: /\b\d+ sources?\b/i, why: 'counts are of publishers or articles, not of feeds' },
  { re: /\bMore outlets reported\b/i, why: 'a later report from the same publisher is not another outlet' },
];

// Removes every element that carries the data-pub attribute (publisher-owned text: a headline, an excerpt, a quoted
// claim) so that wording checks look only at what Observable wrote. The scanner follows nesting of the SAME tag name,
// handles void elements and attributes containing ">", and fails closed: a malformed or unbalanced region is an error,
// never silently skipped.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
export function stripPublisherText(html) {
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let out = '', last = 0, m;
  while ((m = tag.exec(html))) {
    const [full, close, name, attrs] = m;
    if (close || !/(?:^|\s)data-pub(?:[\s=/]|$)/.test(attrs)) continue;
    const lname = name.toLowerCase();
    out += html.slice(last, m.index);
    if (VOID.has(lname) || /\/\s*$/.test(attrs)) { last = m.index + full.length; continue; }
    let depth = 1, found = false;
    const re = new RegExp(`<(/?)${name}\\b((?:"[^"]*"|'[^']*'|[^'">])*)>`, 'gi');
    re.lastIndex = m.index + full.length;
    let n;
    while ((n = re.exec(html))) {
      if (n[1]) depth--; else if (!/\/\s*$/.test(n[2])) depth++;
      if (depth === 0) { last = n.index + n[0].length; tag.lastIndex = last; found = true; break; }
    }
    if (!found) throw new Error(`unbalanced <${name}> with data-pub at offset ${m.index}`);
  }
  return out + html.slice(last);
}

// Visible text of Observable-generated copy: publisher-owned elements, the document head (a story page's <title> is the
// publisher's headline), scripts, styles and tags removed.
export function generatedText(html) {
  return stripPublisherText(html).replace(/<head\b[\s\S]*?<\/head>/i, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
}

export function findRetiredPhrases(html) {
  const text = generatedText(html);
  return RETIRED_PHRASES.flatMap(({ re, why }) => { const m = text.match(re); return m ? [{ phrase: m[0], why }] : []; });
}
