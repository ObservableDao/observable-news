// P3 fictional feed transport. A FixtureTransport answers only for addresses it was given; any other address, including a custom feed URL
// the person types, yields a refusal and never a request. It makes no network call of any kind.
export class TransportRefused extends Error { constructor(code) { super(code); this.code = code; } }
const esc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

// An item may carry the organisation the item policy reads, written into the field that policy reads (the author, or a category carrying the policy's
// prefix): `org: { from: 'author' | 'category', values: [...], prefix }`. The shared collector then decides the item exactly as it decides a fetched one.
const orgCarrier = o => !o || !Array.isArray(o.values) || !o.values.length ? ''
  : o.from === 'author' ? `<author>${esc(o.values[0])}</author>`
  : o.from === 'category' ? o.values.map(v => `<category>${esc(`${o.prefix || ''}${v}`)}</category>`).join('') : '';
export function rssOf(source, items) {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(source.name)}</title><link>${esc(source.homepage || `https://${source.id}.example/`)}</link>` +
    items.map(it => `<item><title>${esc(it.title)}</title><link>${esc(it.link)}</link><guid isPermaLink="true">${esc(it.link)}</guid><pubDate>${new Date(it.published).toUTCString()}</pubDate><description>${esc(it.summary || '')}</description>${orgCarrier(it.org)}</item>`).join('') + '</channel></rss>';
}

// `feeds` maps a feed address to its body (a string or Buffer), or to { error: code } to model a failing feed, or to { raw: body } for hostile bodies.
export class FixtureTransport {
  constructor(feeds = {}) { this.feeds = new Map(Object.entries(feeds)); this.requests = []; }
  async get(url) {
    this.requests.push(url);
    if (!this.feeds.has(url)) throw new TransportRefused('no-fixture-for-this-address');
    const f = this.feeds.get(url);
    if (f && f.error) return { status: 'error', code: f.error };
    return { status: 200, body: Buffer.from(f && f.raw !== undefined ? f.raw : f) };
  }
}

// The fictional preview feeds: each item is published `minutesAgo` before `now`.
export function previewTransport(pack, feedFixture, now) {
  const feeds = {};
  for (const s of pack.sources) {
    const list = (feedFixture.feeds[s.id] || []).map(x => ({ title: x.title, summary: x.summary, link: `https://${s.id}.example/story-${x.slug}`, published: now - x.minutesAgo * 60_000 }));
    for (const u of (s.scope && s.scope.feedUrls) || []) feeds[u] = rssOf({ id: s.id, name: s.name, homepage: s.homepage }, list);
  }
  return new FixtureTransport(feeds);
}
