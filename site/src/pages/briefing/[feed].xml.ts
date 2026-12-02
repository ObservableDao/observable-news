// Atom feed of Daily Briefing editions: one entry per edition, headlines only,
// each linking to the original article or the group page.
import { editions, item, group, source, storyHref, snap, SYNTHETIC, creditParts } from '../../lib/data';
import { creditHtml } from '../../lib/credit.mjs';
// DEMONSTRATION: no feed exists. A feed would let a reader subscribe to fictional "editions" as if they were a live news
// service, so the route generates nothing for a synthetic build (no file, no link, no autodiscovery).
export function getStaticPaths() { return SYNTHETIC ? [] : [{ params: { feed: 'feed' } }]; }
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
// The same credit the site shows beside an attributed headline, as markup (every value escaped: see lib/credit.mjs).
const credit = (i: ReturnType<typeof item>) => { const p = creditParts(i); return p ? ` ${creditHtml(p)}` : ''; };
export function GET({ site }: { site: URL | undefined }) {
  const base = (site ? site.toString() : 'https://observable.invalid/').replace(/\/$/, '');
  const entries = editions.map(ed => {
    const list = ed.items.map(e => { const i = item(e.lead); const { href } = storyHref(group(e.group), i); return `<li><a href="${esc(href.startsWith('/') ? base + href : href)}">${esc(i.title)}</a> (${esc(source(i.src).name)})${credit(i)}</li>`; }).join('');
    return `<entry><title>The Daily Briefing, ${ed.date}</title><id>${base}/briefing/${ed.date}/</id><link href="${base}/briefing/${ed.date}/"/><updated>${ed.builtAt}</updated><content type="html">${esc(`<ol>${list}</ol><p>Selected automatically from permitted sources. Headlines are the publishers’ own.</p>`)}</content></entry>`;
  }).join('');
  const body = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Observable: The Daily Briefing${snap.synthetic ? ' (synthetic preview)' : ''}</title><id>${base}/briefing/</id><link rel="self" href="${base}/briefing/feed.xml"/><link href="${base}/briefing/"/><updated>${editions[0]?.builtAt || snap.generatedAt}</updated><author><name>Observable</name></author>${entries}</feed>`;
  return new Response(body, { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } });
}
