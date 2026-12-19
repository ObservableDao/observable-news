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
// ---- The home page with nothing kept (approved design "refined A", 17 December 2026): an editorial front page from memory only. ----
// The newest story leads. Below it, publishers take turns by publication time (at most FRONT_PER_PUBLISHER each after the lead, FRONT_GRID in
// all), so one publisher posting many items at once cannot fill the column; the rest, up to LEAD_MAX stories in all, are listed per publisher.
// Only permitted metadata decides: the publisher (its reviewed attribution), the configured section and the publication time; never the words.
// Each story carries its full reviewed attribution once. A pass-through lane (BBC News) has its own column, credited, with its feed's own image
// when reviewed, its items whole and in feed order; the rest of it is on Reading now. Technical wording is in Details.
export const FRONT_GRID = 6, FRONT_PER_PUBLISHER = 2, FRONT_LANE_MAX = 8;
const creditParts = (credit, fallback = '', homepage = null) => { const m = /^(.+?) \((https:\/\/[^\s)]+)\)$/.exec(credit || ''); return m ? { name: m[1], href: m[2] } : { name: credit || fallback, href: homepage }; };
const creditHtml = (credit, fallback) => { const c = creditParts(credit, fallback); return c.href ? `<a class="rf-credit" href="${esc(c.href)}" rel="noreferrer" data-attribution>${esc(c.name)}</a>` : `<span data-attribution>${esc(c.name)}</span>`; };
const publisherOf = x => x.attribution || x.sourceName;
export function frontSelection(items) {
  const at = x => (Number.isFinite(x.publishedAt) ? x.publishedAt : -Infinity);
  const sorted = items.map((x, i) => [x, i]).sort((a, b) => (at(b[0]) - at(a[0])) || (a[1] - b[1])).map(p => p[0]);
  if (!sorted.length) return { lead: null, grid: [], more: [] };
  const [lead, ...rest] = sorted, queues = new Map();
  for (const x of rest) { const k = publisherOf(x); if (!queues.has(k)) queues.set(k, []); queues.get(k).push(x); }
  const grid = [], used = new Set();
  for (let round = 0; round < FRONT_PER_PUBLISHER && grid.length < FRONT_GRID; round++)
    for (const q of queues.values()) { if (grid.length >= FRONT_GRID) break; if (q[round]) { grid.push(q[round]); used.add(q[round]); } }
  const more = rest.filter(x => !used.has(x)).slice(0, Math.max(0, LEAD_MAX - 1 - grid.length));
  return { lead, grid, more };
}
const saveBtn = x => `<button type="button" class="ro-save rf-save" data-save-link="${esc(x.id)}" aria-pressed="${x.saved ? 'true' : 'false'}">${BOOKMARK}<span class="sr"><span data-save-label>${x.saved ? 'Saved' : 'Save link'}</span>: ${esc(x.title)}</span></button>`;
const when = (x, now) => (Number.isFinite(x.publishedAt) ? ` · <time datetime="${esc(new Date(x.publishedAt).toISOString())}">${esc(shortWhen(x.publishedAt, now))}</time>` : '');
function frontCard(x, now, size) {
  const len = String(x.title || '').length, h = size === 'lead' ? `<h2 class="rf-h rf-h-lead${len > 110 ? ' rf-xlong' : len > 64 ? ' rf-long' : ''}">` : `<h3 class="rf-h">`, he = size === 'lead' ? '</h2>' : '</h3>';
  return `<article class="ro-item rf-item rf-${size}${size === 'lead' ? ' ro-big' : ''}" data-ro-item="${itemKey(x)}"><div class="rf-body">${x.sectionHtml ? `<p class="rf-kick">${x.sectionHtml}</p>` : ''}`
    + `${h}<a class="hl" href="/go/${encodeURIComponent(x.id)}">${esc(x.title)}</a>${he}`
    + (x.excerpt ? `<p class="ro-ex">${esc(x.excerpt)}</p>` : '')
    + `<p class="rf-meta">${creditHtml(x.attribution, x.sourceName)}${when(x, now)}</p></div>${saveBtn(x)}</article>`;
}
function moreGroups(more, now) {
  const by = new Map(); for (const x of more) { const k = publisherOf(x); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
  return [...by.values()].map(xs => { const c = creditParts(xs[0].attribution, xs[0].sourceName), name = c.name.replace(/^Source: /, '');
    return `<section class="rf-more" aria-label="More from ${esc(name)}"><h3 class="rf-more-h">More from ${esc(name)}</h3><ol class="rf-more-list">${xs.map(x => `<li class="ro-item rf-row" data-ro-item="${itemKey(x)}"><span class="rf-row-t">${Number.isFinite(x.publishedAt) ? `<time datetime="${esc(new Date(x.publishedAt).toISOString())}">${esc(shortWhen(x.publishedAt, now))}</time>` : ''}</span><div class="rf-body"><a class="hl rf-row-h" href="/go/${encodeURIComponent(x.id)}">${esc(x.title)}</a><p class="rf-meta">${creditHtml(x.attribution, x.sourceName)}</p></div>${saveBtn(x)}</li>`).join('')}</ol></section>`; }).join('');
}
const details = (cls, summary, body) => `<details class="rf-about ${cls}"><summary><span>${summary}</span></summary><div class="rf-about-in">${body}</div></details>`;
function laneColumn(l, i) {
  const c = creditParts(l.credit, l.name, l.homepage), name = c.name, b = l.branding || { state: 'none' }, n = l.items.length;
  const heading = `<h2 id="rf-lane-${i}" class="rf-lane-h">${c.href ? `<a class="hl" href="${esc(c.href)}" rel="noreferrer">${esc(name)}</a>` : esc(name)}</h2>`;
  if (b.state === 'withheld') return `<section class="rf-lane" id="rf-lane" aria-labelledby="rf-lane-${i}" data-ro-lane="${esc(l.id)}"><div class="rf-lane-head"><div>${heading}</div></div><p class="body-s rf-lane-sub">${esc(name)}'s stories are not shown: the branding in its feed is not the reviewed branding, and they are not shown without it.${c.href ? ` <a class="hl" href="${esc(c.href)}" rel="noreferrer">Read them at ${esc(name)}</a>.` : ''}</p></section>`;
  const brand = b.state === 'shown' ? `<img class="rf-lane-img" src="${esc(b.url)}" alt="${esc(name)}, the feed's own image" referrerpolicy="no-referrer" loading="eager" decoding="async">` : '';
  const shown = l.items.slice(0, FRONT_LANE_MAX);
  const item = x => `<li class="rf-lane-item" data-ro-item="${laneKey(l, x)}"><h3 class="rf-lane-t">${x.url ? `<a class="hl" href="${esc(x.url)}" rel="noreferrer">${esc(x.title)}</a>` : esc(x.title)}</h3>`
    + (x.description ? `<p class="rf-lane-d">${esc(x.description)}</p>` : '')
    + (x.partial ? `<p class="meta-s ro-lane-p">Part of this description cannot be shown here${x.url ? `; <a class="hl" href="${esc(x.url)}" rel="noreferrer">read it at ${esc(name)}</a>` : ''}.</p>` : '') + '</li>';
  const note = b.state === 'shown' ? `In the feed's order, shown as text. The image beside the heading is the feed's own ${esc(name)} branding, loaded from ${esc(name)}; article images are not loaded.` : `In the feed's order, shown as text: formatting is not shown and article images are not loaded.`;
  return `<section class="rf-lane" id="rf-lane" aria-labelledby="rf-lane-${i}" data-ro-lane="${esc(l.id)}"><div class="rf-lane-head">${brand}<div>${heading}<p class="rf-lane-sub">From its feed, in its order · ${plural(n, 'story', 'stories')}</p></div></div>`
    + `<ol class="rf-lane-list">${shown.map(item).join('')}</ol>`
    + `<p class="rf-all"><a class="lnk" href="/live/#ro-lane-0"><span class="hl">${n > shown.length ? `Continue with all ${n} ${esc(name)} stories` : `Open ${esc(name)} in Reading now`}</span></a></p>`
    + details('rf-about-lane', `About ${esc(name)} here`, `<p>${note}</p>`) + '</section>';
}
function frontPage({ items, lanes, now, keptNote }) {
  const n = items.length, { lead, grid, more } = frontSelection(items), shownCount = (lead ? 1 : 0) + grid.length + more.length;
  const laneCols = lanes.map(laneColumn).join(''), lanesCount = lanes.reduce((t, l) => t + l.items.length, 0), laneName = lanes[0] ? creditParts(lanes[0].credit, lanes[0].name).name : '';
  const jump = n && lanes.length ? `<nav class="rf-jump" aria-label="On this page"><a href="#ro-h"><span>Top stories</span></a><a href="#rf-lane"><span>${esc(laneName)}${lanesCount ? ` · ${lanesCount}` : ''}</span></a></nav>` : '';
  const main = n ? `<div class="rf-main"><div class="hr2"></div>${frontCard(lead, now, 'lead')}${grid.length ? `<div class="rf-grid">${grid.map(x => frontCard(x, now, 'grid')).join('')}</div>` : ''}${more.length ? moreGroups(more, now) : ''}`
    + `<p class="ro-all rf-all"><a class="lnk" href="/live/"><span class="hl">${n > shownCount ? `See all ${n} in Reading now` : 'Open Reading now'}</span></a></p>`
    + details('rf-about-main', 'About these headlines', `<p>${LABEL_SHORT}. Shown from this session's refresh: they go when Observable Personal closes. Each headline opens on its publisher's own site. Publishers take turns by publication time, so that no one publisher fills the page.</p>${keptNote}`) + '</div>' : '';
  return `<section class="ro ro-lead rf${n ? '' : ' rf-lane-only'}${lanes.length ? '' : ' rf-no-lane'}" aria-labelledby="ro-h"><h1 id="ro-h" class="ro-title">Read now</h1>${jump}<div class="rf-cols">${main}${laneCols ? `<aside class="rf-side" aria-label="${esc(laneName)}">${laneCols}</aside>` : ''}</div></section>`;
}

export function renderReadingNow({ variant, items, lanes = [], now, canKeep = false, next = null }) {
  if (!VARIANTS.includes(variant)) throw new Error(`unknown reading-now variant: ${variant}`);
  const n = items.length, sig = readingSignature(items, lanes);
  const keptNote = `<p class="body-s ro-note">Nothing is kept on this computer yet. ${canKeep ? 'Kept stories, sections and search appear here after a refresh of a source that allows keeping.' : 'Your current sources allow reading, not keeping. Kept stories, sections and search will appear when a source allows keeping.'}</p>`;
  if (variant === 'lead') {
    const live = lanes.filter(l => l.items.length || (l.branding && l.branding.state === 'withheld'));
    if (!n && !live.length) return { html: `<section class="ro ro-lead ro-empty" aria-labelledby="ro-h">${nothingYet({ now, next, heading: '<h1 id="ro-h" class="ro-title">Nothing to read yet</h1>' })}${keptNote}</section>`, count: 0, sig };
    return { html: frontPage({ items, lanes: live, now, keptNote }), count: n, sig };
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
