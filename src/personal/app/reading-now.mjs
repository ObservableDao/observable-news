// U2: the one renderer of reading-only stories (approved design H2, decision D1). The home page, Reading now and GET /api/reading-now all use it,
// so the stories look and behave the same wherever they appear. It renders only from memory (session.transient, already re-decided against what
// is permitted now): its output is never written to a generation, the stored shell, the search index, browser storage or a log.
// Nothing is inferred from a story's wording: no importance, grouping, category or analysis. Order is the order of the hand-over.
import { createHash } from 'node:crypto';
import { shortWhen } from './frame.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const VARIANTS = ['lead', 'band', 'page'];
export const LEAD_MAX = 8, BAND_MAX = 4;
export const LABEL_SHORT = 'From your reading-only sources · not kept';
export const LABEL_PAGE = 'Read, not kept: gone when Observable Personal closes';
export const GONE_TEXT = 'Observable Personal is not running. Stories from reading-only sources were only in memory, so they are gone. Start it again and refresh to read them.';

const BOOKMARK = '<svg class="ro-save-i" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 3h12v18l-6-4.5L6 21z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

// The content signal for in-place updates: it changes when any story shown is added, removed, replaced or reworded, not only when the count rises
// (design amendment "a reliable content-change signal"). A hash: it says nothing about the stories themselves.
// One story's key: a hash of everything the story shows. The page removes at once any story whose key the server no longer lists (U2 corrections,
// finding A): a withdrawal, a suspension or a narrowing (an excerpt no longer permitted) changes or removes the key.
export const itemKey = x => `k${createHash('sha256').update(JSON.stringify([x.id, x.title, x.excerpt || '', x.url, x.sourceName, x.sectionHtml || '', x.attribution || '', x.publishedAt ?? null])).digest('hex').slice(0, 16)}`;
// The pass-through lanes count in the signal too (they are not counted as stories), so an update to them is shown in place as well.
export function readingSignature(items, lanes = []) {
  const h = createHash('sha256');
  for (const x of items) h.update(itemKey(x)).update('\0');
  for (const l of lanes) { h.update(`${l.id}\0${(l.branding && l.branding.state) || 'none'}\0${(l.branding && l.branding.url) || ''}\0`); for (const x of l.items) h.update(laneKey(l, x)).update('\0'); }
  return `r${items.length}-${h.digest('hex').slice(0, 16)}`;
}

// A pass-through reading lane (BBC News; docs/sources/PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md), on Reading now only: its own clearly headed block, never
// mixed with other stories; every item the feed gives, in its order, read by lane.mjs (which states exactly how the text is displayed: as text, not
// exactly as supplied); links exactly as supplied, straight to the publisher; the publisher credited with a link in the heading; no date, section,
// Save link, image or logo. Each item carries the same content key as other reading-only stories (laneKey), so the page removes it at once when it
// is withdrawn, suspended or narrowed, Details open or not (U2's mechanism). The credit is "Name (https://address)", or the name with its homepage.
export const laneKey = (l, x) => itemKey({ id: x.id, title: x.title, excerpt: `${x.description || ''}${x.partial ? '\u0000partial' : ''}`, url: x.url || '', sourceName: l.name, attribution: l.credit || '' });
function laneBlock(l, i) {
  const m = /^(.+?) \((https:\/\/[^\s)]+)\)$/.exec(l.credit || ''), name = m ? m[1] : (l.credit || l.name), href = m ? m[2] : l.homepage;
  const credit = href ? `<a class="hl" href="${esc(href)}" rel="noreferrer">${esc(name)}</a>` : esc(name);
  const item = x => `<li class="ro-lane-item" data-ro-item="${laneKey(l, x)}"><h3 class="ro-lane-t">${x.url ? `<a class="hl" href="${esc(x.url)}" rel="noreferrer">${esc(x.title)}</a>` : esc(x.title)}</h3>`
    + (x.description ? `<p class="ro-lane-d">${esc(x.description)}</p>` : '')
    + (x.partial ? `<p class="meta-s ro-lane-p">Part of this description cannot be shown here${x.url ? `; <a class="hl" href="${esc(x.url)}" rel="noreferrer">read it at ${esc(name)}</a>` : ''}.</p>` : '') + '</li>';
  const b = l.branding || { state: 'none' }, head = `<section class="ro-lane" aria-labelledby="ro-lane-${i}" data-ro-lane="${esc(l.id)}"><h2 id="ro-lane-${i}" class="ro-lane-h">${credit}, from its feed</h2>`;
  // The feed's own channel image, as supplied, loaded from the reviewed address with no referrer; never an article image.
  const brand = b.state === 'shown' ? `<p class="ro-lane-b"><img src="${esc(b.url)}" alt="${esc(name)}, the feed's own image" referrerpolicy="no-referrer" loading="eager" decoding="async"></p>` : '';
  if (b.state === 'withheld') return `${head}<p class="meta-s ro-lane-n">${esc(name)}'s stories are not shown: the branding in its feed is not the reviewed branding, and they are not shown without it.${href ? ` <a class="hl" href="${esc(href)}" rel="noreferrer">Read them at ${esc(name)}</a>.` : ''}</p></section>`;
  const note = b.state === 'shown' ? `In the feed's order, shown as text. The image above is the feed's own ${esc(name)} branding, loaded from ${esc(name)}; article images are not loaded.` : `In the feed's order, shown as text: formatting is not shown and article images are not loaded.`;
  return `${head}${brand}<p class="meta-s ro-lane-n">${note}</p><ol class="ro-lane-list">${l.items.map(item).join('')}</ol></section>`;
}
const lanesHtml = lanes => lanes.filter(l => l.items.length || (l.branding && l.branding.state === 'withheld')).map(laneBlock).join('');

function card(x, { now, size }) {
  const time = Number.isFinite(x.publishedAt) ? `<time datetime="${esc(new Date(x.publishedAt).toISOString())}">${esc(shortWhen(x.publishedAt, now))}</time>` : '';
  return `<li class="ro-item${size === 'big' ? ' ro-big' : ''}" data-ro-item="${itemKey(x)}">`
    + `<h2 class="ro-h"><a class="hl" href="/go/${encodeURIComponent(x.id)}">${esc(x.title)}</a></h2>`
    + `<p class="ro-meta">${x.sectionHtml ? `${x.sectionHtml} · ` : ''}${esc(x.sourceName)}${time ? ` · ${time}` : ''}</p>`
    + (x.excerpt ? `<p class="ro-ex">${esc(x.excerpt)}</p>` : '')
    + (x.attribution ? `<p class="credit ro-credit" data-attribution>${esc(x.attribution)}</p>` : '')
    + `<button type="button" class="ro-save" data-save-link="${esc(x.id)}" aria-pressed="${x.saved ? 'true' : 'false'}">${BOOKMARK}<span data-save-label>${x.saved ? 'Saved' : 'Save link'}</span><span class="sr">: ${esc(x.title)}</span></button>`
    + '</li>';
}
const list = (items, o) => `<ol class="ro-list${o.grid ? ' ro-grid' : ''}">${items.map((x, i) => card(x, { now: o.now, size: o.bigFirst && i === 0 ? 'big' : 'normal' })).join('')}</ol>`;

// What a reading-only story list says when there is nothing in memory. `next` is a time worked out from the stored restrictions, or null (never invented).
function nothingYet({ now, next, heading }) {
  const when = Number.isFinite(next) && next > now ? `<p class="body-s">The next refresh is possible after ${esc(shortWhen(next, now))}.</p>` : '';
  return `${heading}<p class="body-s">Refresh reads your sources now.</p>${when}<p class="ro-act"><button type="button" class="btnk" data-personal-refresh>Refresh</button></p>`;
}

// The body of one slot. `canKeep`: whether any subscribed source may keep stories (it decides the note under the lead, so it never claims that
// none can when one can). Returns { html, count, sig }.
// `lanes`: the pass-through reading lanes, shown on the page variant only (never on the home page) and never counted as stories.
export function renderReadingNow({ variant, items, lanes = [], now, canKeep = false, next = null }) {
  if (!VARIANTS.includes(variant)) throw new Error(`unknown reading-now variant: ${variant}`);
  const n = items.length, sig = readingSignature(items, lanes);
  const keptNote = `<p class="body-s ro-note">Nothing is kept on this computer yet. ${canKeep ? 'Kept stories, sections and search appear here after a refresh of a source that allows keeping.' : 'Your current sources allow reading, not keeping. Kept stories, sections and search will appear when a source allows keeping.'}</p>`;
  if (variant === 'lead') {
    if (!n) return { html: `<section class="ro ro-lead ro-empty" aria-labelledby="ro-h">${nothingYet({ now, next, heading: '<h1 id="ro-h" class="ro-title">Nothing to read yet</h1>' })}${keptNote}</section>`, count: 0, sig };
    const shown = items.slice(0, LEAD_MAX);
    const more = n > shown.length ? `See all ${n} in Reading now` : 'Open Reading now';
    return { html: `<section class="ro ro-lead" aria-labelledby="ro-h"><header class="ro-head"><h1 id="ro-h" class="ro-title">Read now</h1><p class="ro-label">${LABEL_SHORT}</p></header>${list(shown, { now, bigFirst: true })}<p class="ro-all"><a class="lnk" href="/live/"><span class="hl">${more}</span></a></p>${keptNote}</section>`, count: n, sig };
  }
  if (variant === 'band') {
    if (!n) return { html: '', count: 0, sig };   // beside kept stories, an empty reading-only band is simply not shown
    const shown = items.slice(0, BAND_MAX);
    return { html: `<section class="ro ro-band" aria-labelledby="ro-h"><div class="hr2"></div><div class="sec-head ro-bhead"><div><h2 id="ro-h" class="sech">Read now</h2><span class="sub">${LABEL_SHORT}</span></div><a href="/live/"><span class="hl">${n > shown.length ? `See all ${n}` : 'Open Reading now'}</span></a></div>${list(shown, { now, grid: true })}</section>`, count: n, sig };
  }
  // page: every story, the label once, above the list (on the page itself)
  const lane = lanesHtml(lanes);
  if (!n) return { html: lane || `<div class="ro-none">${nothingYet({ now, next, heading: '<h2 class="ro-title ro-title-s">Nothing to read yet</h2>' })}</div>`, count: 0, sig };
  return { html: list(items, { now }) + lane, count: n, sig };
}

// A slot as served: the content, its signature, and a polite live region the script uses to announce an in-place update.
export const slotHtml = (variant, r) => `<div class="ro-slot ro-slot-${variant}" data-ro-slot="${variant}" data-ro-sig="${esc(r.sig)}"><p class="sr" role="status" data-ro-announce></p><div data-ro-body>${r.html}</div></div>`;
export const countWords = n => (n ? `${plural(n, 'story', 'stories')} to read` : 'Nothing to read yet');

// The marker the Personal build places in the home page (patches.mjs). The server replaces it on every response; nothing else does.
export const SLOT_RE = /<div data-obs-slot="reading-now" data-kept="(yes|no)"[^>]*><\/div>/g;
