// RSS 2.0, RSS 1.0 (RDF) and Atom → plain items. Output text is plain (no HTML).
import { parseXml, local, child, childrenNamed, textOf, FeedError } from './xml.mjs';

const HTML_ENTITIES = { nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", copy: '©', reg: '®', trade: '™', pound: '£', euro: '€' };

export function htmlToText(s) {
  return s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' '; }
      return HTML_ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ').trim();
}

// Strict feed dates: ISO 8601 / RFC 3339 (Atom) or RFC 822 / 1123 (RSS) only, with a
// real calendar day. Date.parse alone is lenient (it accepts "31 Febtember").
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|z|[+-]\d{2}:?\d{2})?$/;
const RFC822 = /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s*)?(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{2}|\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|UT|UTC|GMT|Z|[ECMP][SD]T|[A-IK-Z])?$/i;
const realDay = (y, m, d) => d >= 1 && d <= new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export function parseFeedDate(s) {
  if (!s) return null;
  const t = s.trim();
  let m = ISO.exec(t);
  if (m) { if (+m[2] < 1 || +m[2] > 12 || !realDay(+m[1], +m[2] - 1, +m[3])) return null; }
  else {
    m = RFC822.exec(t);
    if (!m) return null;
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (!realDay(y, MONTHS[m[2].toLowerCase()], +m[1])) return null;
  }
  const v = Date.parse(t.replace(/\s+(UT|UTC)$/i, ' GMT'));
  return Number.isFinite(v) ? new Date(v).toISOString() : null;
}
const date = parseFeedDate;

// Publisher-supplied categories (RSS <category>, Atom <category term|label>), used
// for rule-based section tagging. Plain text, at most 8, each at most 60 characters.
const cats = list => [...new Set(list.map(c => htmlToText(c || '')).filter(c => c && c.length <= 60))].slice(0, 8);

// A byline for attribution (a credit to an item's author), kept entirely apart from `author`, which the item policy reads as an
// organisation selector for some government feeds. A byline is a NAME: an e-mail address (RSS <author> is defined as one),
// a URL or markup is never kept. For each item the result says which of three things is true, so that "the feed gave no author"
// is never confused with "the feed gave something this parser would not keep":
//   present    at least one usable name (at most 5 names, 120 characters each, 200 in all);
//   absent     no author element, or one with no text;
//   discarded  an author element with text, none of which is a usable name (an address only, a URL, or over-long).
const EMAIL = /[^\s<>()"',;]+@[^\s<>()"',;]+/g;
const URLISH = /\bhttps?:\/\/\S+/gi;
export function bylineOf(rawValues) {
  const names = []; let sawText = false;
  for (const raw of rawValues) {
    const text = htmlToText(raw || '');
    if (!text) continue;
    sawText = true;
    // "address (Name)" and "Name <address>" keep the name; an address alone keeps nothing.
    let t = text.replace(URLISH, ' ');
    const paren = /\(([^()]{1,120})\)/.exec(t);
    if (paren && EMAIL.test(t.replace(/\([^()]*\)/, ''))) t = paren[1];
    EMAIL.lastIndex = 0;
    t = t.replace(EMAIL, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '');
    if (!t || t.length > 120 || /@/.test(t)) continue;
    if (!names.includes(t)) names.push(t);
  }
  const name = names.slice(0, 5).join(', ');
  if (name && name.length <= 200) return { byline: name, bylineState: 'present' };
  return { byline: null, bylineState: sawText ? 'discarded' : 'absent' };
}

function rssItem(n) {
  const rawDate = textOf(child(n, 'pubDate')) || textOf(child(n, 'date')) || null;
  return {
    publishedRaw: rawDate,
    title: htmlToText(textOf(child(n, 'title'))),
    link: textOf(child(n, 'link')),
    guid: textOf(child(n, 'guid')) || null,
    published: date(rawDate),
    updated: date(textOf(child(n, 'updated')) || textOf(child(n, 'modified')) || null),   // publisher-stated time of this version (A3); validated later
    summary: htmlToText(textOf(child(n, 'description')) || textOf(child(n, 'encoded'))),
    author: htmlToText(textOf(child(n, 'creator')) || textOf(child(n, 'author'))) || null,
    ...bylineOf(childrenNamed(n, 'creator').concat(childrenNamed(n, 'author')).map(c => textOf(c))),
    categories: cats(childrenNamed(n, 'category').map(c => textOf(c)).concat(childrenNamed(n, 'subject').map(c => textOf(c)))),
  };
}

function atomItem(n) {
  const links = childrenNamed(n, 'link');
  const alt = links.find(l => !l.attrs.rel || l.attrs.rel === 'alternate') || links[0];
  const author = child(n, 'author');
  const rawDate = textOf(child(n, 'published')) || textOf(child(n, 'updated')) || null;
  return {
    publishedRaw: rawDate,
    title: htmlToText(textOf(child(n, 'title'))),
    link: alt ? (alt.attrs.href || '').trim() : '',
    guid: textOf(child(n, 'id')) || null,
    published: date(rawDate),
    updated: date(textOf(child(n, 'updated')) || null),
    summary: htmlToText(textOf(child(n, 'summary')) || textOf(child(n, 'content'))),
    author: author ? htmlToText(textOf(child(author, 'name'))) || null : null,
    ...bylineOf(childrenNamed(n, 'author').map(a => textOf(child(a, 'name')))),
    categories: cats(childrenNamed(n, 'category').map(c => c.attrs.label || c.attrs.term || textOf(c))),
  };
}

export function parseFeed(bytes) {
  const root = parseXml(bytes);
  const kind = local(root.name);
  if (kind === 'rss') {
    const channel = child(root, 'channel');
    if (!channel) throw new FeedError('rss-without-channel');
    return { kind: 'rss', items: childrenNamed(channel, 'item').map(rssItem) };
  }
  if (kind === 'RDF') return { kind: 'rdf', items: childrenNamed(root, 'item').map(rssItem) };
  if (kind === 'feed') return { kind: 'atom', items: childrenNamed(root, 'entry').map(atomItem) };
  throw new FeedError('not-a-feed');
}

// <link rel="alternate" type="application/rss+xml|atom+xml" href="..."> discovery.
export function discoverFeeds(html, baseUrl) {
  const out = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const attr = n => { const a = new RegExp(`${n}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag); return a ? (a[2] ?? a[3]) : ''; };
    if (!/alternate/i.test(attr('rel')) || !/application\/(rss|atom)\+xml/i.test(attr('type'))) continue;
    try { out.push(new URL(attr('href'), baseUrl).toString()); } catch { /* ignore */ }
  }
  return [...new Set(out)];
}
