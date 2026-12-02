// Static page renderer used by the M0 benchmarks. It stands in for the
// Astro build that M1 introduces: the same page counts and similar page
// weight, so file counts, bytes and relative timings are meaningful. The M1
// build must be re-benchmarked with the real templates.
//
// Rights are enforced here: an item without a display headline is never rendered. So are the documentary holds (a held right is
// pending here as everywhere) and a source's attribution requirements: an item of a source that asks for credit is rendered WITH
// that credit, and one whose credit cannot be complete is not rendered at all.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { decideItem, sourceRightsMap, productionItemPolicy, mayGroup } from '../ingest/item-policy.mjs';
import { applyHolds, productionHolds } from '../sources/holds.mjs';
import { creditView } from '../sources/attribution.mjs';

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SECTIONS = { uk: 'UK', world: 'World', 'science-space': 'Science & Space', 'technology-ai': 'Technology & AI', business: 'Business' };

// Page chrome comparable to the R4 layout (rail, grouped menu, footer, inline critical CSS).
const NAV = Object.entries(SECTIONS).map(([k, v]) => `<li><a href="/topics/${k}/">${esc(v)}</a></li>`).join('');
const CSS = ':root{--ink:#14171f;--paper:#fbfaf7;--accent:#1f5eff}' + 'body{margin:0;font:16px/1.55 system-ui;color:var(--ink);background:var(--paper)}'.repeat(12);
const chrome = (title, body) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | Observable</title><style>${CSS}</style></head><body><a class="skip" href="#main">Skip to content</a><header class="top"><a href="/" class="brand">Observable</a><p class="tag">The world, in perspective</p></header><nav class="rail" aria-label="Sections"><ul><li><a href="/latest/">Latest</a></li><li><a href="/briefing/">Daily Briefing</a></li>${NAV}</ul></nav><main id="main" data-pagefind-body>${body}</main><footer><p>Headlines and excerpts are the publishers' own. Observable is built with AI-assisted development; it does not write news.</p><nav><a href="/methodology/">Methodology</a> <a href="/corrections/">Corrections</a> <a href="/privacy/">Privacy</a> <a href="/credits/">Image credits</a></nav></footer></body></html>`;

// The credit a source's attribution block asks for, as one escaped paragraph (author, publisher, link to the original, licence
// name and link, notices, no-endorsement statement, and the modification label when the excerpt is shown). Every name, notice
// and address is escaped here: they come from a register or a feed, never from this file.
export function creditHtml(p) {
  if (!p) return '';
  const notices = p.notices.map(n => `<span class="cr-n">${esc(n)}</span>`).join(' ');
  return `<p class="credit" data-credit>${p.by ? `By <span class="cr-by">${esc(p.by)}</span>, ` : ''}<span class="cr-pub">${esc(p.publisher)}</span> · <a href="${esc(p.url)}" rel="noopener">Original article</a> · <a href="${esc(p.licence.url)}" rel="license noopener">${esc(p.licence.name)}</a> ${notices} <span class="cr-ne">${esc(p.noEndorsement)}</span>${p.modified ? ` <span class="cr-mod">${esc(p.modified)}</span>` : ''}</p>`;
}

// Whether the item can be shown from this renderer at all, and the credit that goes with it. The excerpt is shown only under a
// confirmed excerpt right; an item of an attributed source whose credit cannot be complete is not shown.
function shownWith(it, source, eff) {
  if (!source || !eff || eff.fetch !== 'confirmed' || eff.headline !== 'confirmed' || !it.title) return null;
  const excerpt = it.excerpt && eff.excerpt === 'confirmed' ? it.excerpt : null;
  const cr = creditView(source, it, { excerptShown: !!excerpt });
  if (!cr.ok) return null;
  return { excerpt, credit: cr.parts };
}

// Defence in depth: rights are checked again here from the register, so a
// stored title is never shown unless the source's headline right is confirmed.
function itemCard(it, source, rights = null) {
  const eff = rights || (source ? sourceRightsMap(source) : null);
  const v = shownWith(it, source, eff);
  if (!v) return '';
  const ex = v.excerpt ? `<p class="ex">${esc(v.excerpt)}</p>` : '';
  return `<article class="item"><h3><a href="${esc(it.url)}" rel="noopener">${esc(it.title)}</a></h3>${creditHtml(v.credit)}${ex}<p class="meta"><span class="src">${esc(source.name)}</span> · <span class="type">${esc(source.sourceType)}</span> · <time datetime="${esc(it.publishedAt)}">${esc(it.publishedAt.slice(0, 16).replace('T', ' '))}</time></p></article>`;
}

function write(dir, rel, html, acc) {
  const p = join(dir, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, html);
  acc.files++; acc.bytes += Buffer.byteLength(html);
}

// Live layer: home, Latest, today's briefing, topic indexes, status, and
// story groups active in the last 7 days.
export const MIN_GROUP_PUBLISHERS = 2;  // a page for each group with two or more independent publishers

// itemPolicy: the item-level permission (A4) is applied here as well, from the item's recorded organisation, because this
// renderer reads stored state directly. The default is the production policy.
export function renderLive(state, register, outDir, now = Date.now(), itemPolicy = productionItemPolicy(), holds = productionHolds()) {
  const acc = { files: 0, bytes: 0 };
  // The documentary holds apply here too: this renderer reads stored state directly, so a right the pipeline treats as pending
  // must be pending here as well. A missing or invalid holds file throws (productionHolds) and nothing is rendered.
  register = applyHolds(register, holds);
  const src = new Map(register.sources.map(s => [s.id, s]));
  const rightsOf = it => {
    const s = src.get(it.sourceId); if (!s) return null;
    if (!itemPolicy.sources.has(s.id)) return sourceRightsMap(s);
    const d = decideItem({ source: s, org: Array.isArray(it.org) ? it.org : [], orgFrom: it.orgFrom ?? null, policy: itemPolicy, now });
    return d.decision === 'allow' ? d.rights : null;
  };
  const shown = it => { const r = rightsOf(it); return !!shownWith(it, src.get(it.sourceId), r); };
  const items = Object.values(state.items).filter(shown).sort((a, b) => a.publishedAt < b.publishedAt ? 1 : -1);
  const card = it => itemCard(it, src.get(it.sourceId), rightsOf(it));
  const byGroup = new Map();
  // An item whose group right is no longer confirmed, but which still carries a stored fingerprint (state not yet swept),
  // stands alone: stored state is never trusted to have been swept, exactly as in the site snapshot.
  const groupKey = it => (it.sh !== undefined && !mayGroup(rightsOf(it))) ? `u-${it.id}` : it.groupId;
  for (const it of items) { const k = groupKey(it), l = byGroup.get(k) || []; l.push(it); byGroup.set(k, l); }
  const active = Object.values(state.groups).filter(g => now - Date.parse(g.lastSeen) <= 7 * 86400_000 && byGroup.has(g.id));
  const ranked = [...active].sort((a, b) => (b.publishers - a.publishers) || (a.lastSeen < b.lastSeen ? 1 : -1));
  const lead = g => byGroup.get(g.id)[0];
  const inSection = (it, sec) => (src.get(it.sourceId).sections || []).includes(sec);
  write(outDir, 'index.html', chrome('Home', `<h1>Today</h1>${ranked.slice(0, 40).map(g => card(lead(g))).join('')}`), acc);
  write(outDir, 'latest/index.html', chrome('Latest', `<h1>Latest</h1>${items.slice(0, 200).map(card).join('')}`), acc);
  const briefing = Object.keys(SECTIONS).map(sec => `<section><h2>${esc(SECTIONS[sec])}</h2>${ranked.filter(g => inSection(lead(g), sec)).slice(0, 6).map(g => card(lead(g))).join('')}</section>`).join('');
  write(outDir, 'briefing/index.html', chrome('Daily Briefing', `<h1>Daily Briefing</h1><p class="note">Selected automatically from permitted sources. Headlines and excerpts are the publishers' own. Not checked by an editor.</p>${briefing}`), acc);
  for (const sec of Object.keys(SECTIONS)) write(outDir, `topics/${sec}/index.html`, chrome(SECTIONS[sec], `<h1>${esc(SECTIONS[sec])}</h1>${items.filter(i => inSection(i, sec)).slice(0, 100).map(card).join('')}`), acc);
  write(outDir, 'status/index.html', chrome('Status', `<h1>Status</h1><table>${Object.entries(state.sources).map(([id, s]) => `<tr><td>${esc(src.get(id)?.name || id)}</td><td>${esc(s.health || 'unknown')}</td></tr>`).join('')}</table>`), acc);
  let groupPages = 0;
  for (const g of active) {
    if (g.publishers < MIN_GROUP_PUBLISHERS) continue;
    groupPages++;
    // The page title and heading are the lead item's headline: for an item of an attributed source the heading carries its credit and
    // the browser title is neutral (a title is shown outside the page, where no credit can be).
    const L = lead(g), Ls = src.get(L.sourceId), lc = creditView(Ls, L, { excerptShown: false });
    write(outDir, `groups/${g.id}/index.html`, chrome(Ls && Ls.attribution ? 'Story coverage' : L.title, `<h1>${esc(L.title)}</h1>${creditHtml(lc.parts)}<p class="meta">${g.publishers} publishers · ${g.itemCount} items</p>${byGroup.get(g.id).map(card).join('')}`), acc);
  }
  acc.groupPages = groupPages; acc.activeGroups = active.length;
  return acc;
}

// Archive: 12 months of synthetic, clearly labelled pages (architecture test set-up).
export function renderArchive({ groups, explainers, editions }, outDir, holds = productionHolds()) {
  const acc = { files: 0, bytes: 0 };
  // Archive items carry their own source object. The same effective-register rule applies: a held right is pending, so a held source
  // is not rendered from the archive path either. (Memoised per source object: 5,000 groups share a handful of sources.)
  const memo = new Map();
  const eff = source => { if (!source) return source; if (!memo.has(source)) memo.set(source, applyHolds({ sources: [source] }, holds).sources[0]); return memo.get(source); };
  const label = '<p class="demo">SYNTHETIC BENCHMARK PAGE: not real news.</p>';
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    write(outDir, `archive/groups/${g.id}/index.html`, chrome(g.title, `${label}<h1>${esc(g.title)}</h1>${g.items.map(it => itemCard(it, eff(it.source))).join('')}`), acc);
  }
  for (const e of explainers) write(outDir, `explainers/${e.id}/index.html`, chrome(e.title, `${label}<h1>${esc(e.title)}</h1>${e.paragraphs.map(p => `<p>${esc(p)}</p>`).join('')}`), acc);
  for (const ed of editions) write(outDir, `briefing/${ed.date}/index.html`, chrome(`Briefing ${ed.date}`, `${label}<h1>Daily Briefing, ${esc(ed.date)}</h1>${ed.items.map(it => itemCard(it, eff(it.source))).join('')}`), acc);
  return acc;
}
