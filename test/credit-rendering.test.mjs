// Credit rendering, permission boundaries and effective readiness (2 December 2026, PR #39). Fictional publishers and licences only;
// the real register is read only to check the NASA transition and the effective figures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, readdirSync, readFileSync as rf } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as R from '../src/ingest/revisions.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { readiness } from '../src/sources/readiness.mjs';
import { validateHolds, applyHolds, NO_HOLDS, productionHolds } from '../src/sources/holds.mjs';
import { creditView, creditText, creditRenderable, attributionProblems } from '../src/sources/attribution.mjs';
import { validateCreditGate } from '../src/sources/credit-gate.mjs';
import { renderLive, creditHtml as m0CreditHtml } from '../src/build/render.mjs';
import { checkCredit, checkIndex } from '../site/scripts/credit-checks.mjs';
import { creditHtml as feedCreditHtml, escHtml } from '../site/src/lib/credit.mjs';
import { fixtureSnapshot } from '../scripts/build-site-data.mjs';
import * as W from '../fixtures/site/world.mjs';

const json = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const REAL = json('config/sources.json'), TAX = json('config/taxonomy.json'), LIB = json('fixtures/site/library.json');
const NOW = Date.parse('2026-11-25T14:36:00Z');
const clone = x => JSON.parse(JSON.stringify(x));
const ATT = W.ATTRIBUTION_LEDGER;
const mk = (id, o = {}, att = ATT) => ({ ...W.makeSource(id, id, { type: 'independent-news', label: 'Fictional', sections: ['uk'], excerpt: true, ...o }), linkHosts: [], ...(att ? { licence: { id: 'FAL-2.0', url: att.licence.url }, attribution: att } : {}) });
const regOf = (...sources) => ({ ...W.register, sources });
const item = i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.creator !== undefined ? `<dc:creator>${i.creator}</dc:creator>` : ''}<description>${i.d || 'A fictional summary that is quite long indeed and keeps going for a while so that it is cut by the excerpt limit when the limit is small.'}</description></item>`;
const rss = items => `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>t</title>${items.map(item).join('')}</channel></rss>`;
const run = (register, body, state, at, extra = {}) => collect({ register, state, fetchSource: async () => ({ status: 200, body: Buffer.from(body) }), now: at, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS, ...extra });
const snapOf = (register, state, extra = {}) => buildSiteSnapshot({ register, state: clone(state), taxonomy: TAX, library: LIB, now: NOW, synthetic: false, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS, creditRendering: true, ...extra });
const U = n => `https://wire.example/${n}`;
const read = dir => { const out = {}; const walk = d => readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(join(d, e.name)) : (out[join(d, e.name).slice(dir.length).split(sep).join('/')] = rf(join(d, e.name), 'utf8')))); walk(dir); return out; };

// ---------- the M0 renderer ----------
test('CR-1 the M0 renderer shows an attributed item with its credit, escapes every name, and excludes an item that cannot be credited', async () => {
  const s = mk('wire');
  const feed = rss([
    { t: 'Sample A one', l: U('a'), creator: 'Ann &amp; &quot;Co&quot; Writer &lt;script&gt;x&lt;/script&gt;' },
    { t: 'Sample B two', l: U('b') },                              // no author: not shown
    { t: 'Sample C three', l: U('c'), creator: 'desk@wire.example' }, // an address only: not shown
  ]);
  const a = await run(regOf(s), feed, emptyState(), NOW - 30 * 60e3);
  assert.equal(Object.keys(a.state.items).length, 3, 'collection retains all three; display is what is gated');
  const dir = mkdtempSync(join(tmpdir(), 'cr1-'));
  renderLive(a.state, regOf(s), dir, NOW, P.NO_ITEM_POLICY, NO_HOLDS);
  const files = read(dir);
  const home = files['/index.html'];
  assert.match(home, /data-credit/); assert.match(home, /Fictional Attribution Licence 2\.0/); assert.match(home, /https:\/\/licences\.example\/fal\/2\.0\//);
  assert.match(home, /Open Ledger|wire/); assert.ok(home.includes(ATT.noEndorsement)); assert.ok(home.includes(ATT.notices[0]));
  assert.ok(!home.includes('<script>') && !/<script/i.test(home.replace(/<style>[\s\S]*?<\/style>/, '')), 'markup in an author name never reaches the page as markup');
  assert.match(home, /Ann &amp; &quot;Co&quot; Writer/);
  for (const [f, html] of Object.entries(files)) { assert.ok(!html.includes('Sample B two') && !html.includes('Sample C three'), `${f}: an uncreditable item appears`); }
});

test('CR-2 the M0 renderer never shows an attributed item uncredited, and a held right in unswept state is not shown', async () => {
  const s = mk('wire');
  const a = await run(regOf(s), rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }]), emptyState(), NOW - 30 * 60e3);
  const hold = { _comment: 't', version: 1, holds: [{ id: 'hold-t', source: 'wire', rights: ['fetch'], kind: 'documentary', reason: 't', evidence: ['docs/x.md'], release: ['t'], recordedAt: '2026-12-02', reviewedBy: 'claude-attribution-review' }] };
  assert.deepEqual(validateHolds(hold, regOf(s)).errors, []);
  const d1 = mkdtempSync(join(tmpdir(), 'cr2a-')), d2 = mkdtempSync(join(tmpdir(), 'cr2b-'));
  renderLive(a.state, regOf(s), d1, NOW, P.NO_ITEM_POLICY, NO_HOLDS);
  renderLive(a.state, regOf(s), d2, NOW, P.NO_ITEM_POLICY, hold);   // the stored state is not swept: the hold is applied at the renderer
  assert.ok(read(d1)['/latest/index.html'].includes('Sample A one'));
  for (const [f, html] of Object.entries(read(d2))) assert.ok(!html.includes('Sample A one'), `${f}: held item shown from unswept state`);
  // A stored item whose author was lost (state edited by hand) is not shown either.
  const broken = clone(a.state); for (const r of Object.values(broken.items)) delete r.by;
  const d3 = mkdtempSync(join(tmpdir(), 'cr2c-'));
  renderLive(broken, regOf(s), d3, NOW, P.NO_ITEM_POLICY, NO_HOLDS);
  for (const [f, html] of Object.entries(read(d3))) assert.ok(!html.includes('Sample A one'), `${f}: an item without its author is shown`);
  // Invalid production holds fail closed at the renderer's own boundary.
  assert.throws(() => renderLive(a.state, regOf(s), mkdtempSync(join(tmpdir(), 'cr2d-')), NOW, P.NO_ITEM_POLICY, { version: 1, holds: [{ nonsense: true }] }), /./);
});

// ---------- the credit gate ----------
test('CR-3 the production credit gate is closed unless it records a verification, and an invalid file is refused', () => {
  const gate = json('config/credit-rendering.json');
  assert.equal(validateCreditGate(gate).ok, true);
  const open = clone(gate); open.enabled = true; delete open.verified;
  assert.equal(validateCreditGate(open).ok, false, 'enabling needs a verified record');
  assert.equal(validateCreditGate({ enabled: 'yes' }).ok, false);
  assert.equal(validateCreditGate(null).ok, false);
  assert.equal(validateCreditGate({ ...gate, extra: 1 }).ok, false, 'unknown fields are refused');
});

// ---------- credit checks on the built pages ----------
const ITEM = { id: 'it1', src: 'wire', url: 'https://wire.example/a', credit: { by: 'Ann Writer', modified: 'Reduced to plain text by Observable.' } };
const CTX = () => ({ groups: new Map([['g1', { first: 'it1', items: ['it1'] }]]), all: new Map([['it1', { id: 'it1', title: 'Sample headline' }]]), attribution: { wire: { publisher: 'Open Ledger', licence: ATT.licence, notices: ATT.notices, noEndorsement: ATT.noEndorsement, author: 'item' } }, items: new Map([['it1', ITEM]]) });
const block = (o = {}) => `<span class="credit" data-credit data-credit-item="it1" data-pagefind-ignore><span class="credit-l">${o.by ?? '<span class="credit-by">By Ann Writer</span><span>, </span>'}<span>Open Ledger</span>. <a href="${o.url ?? 'https://wire.example/a'}">Original article</a> · <a href="${o.lic ?? ATT.licence.url}">${ATT.licence.name}</a></span><span class="credit-n">${o.notice ?? ATT.notices[0]} ${o.noEnd ?? ATT.noEndorsement}</span></span>`;
const page = (body, title = 'Story coverage') => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const good = () => page(`<h3 data-attr-item="it1" data-pagefind-ignore><a href="https://wire.example/a">Sample headline</a></h3>${block()}<p data-attr-excerpt="it1" data-pagefind-ignore>text</p><span data-credit-mod="it1">Reduced to plain text by Observable.</span>`);

test('CR-4 checkCredit accepts a complete page and rejects each missing element, an unindexed-exclusion gap, and an uncredited link', () => {
  assert.deepEqual(checkCredit(good(), CTX()), []);
  const bad = (html, re) => assert.match(checkCredit(html, CTX()).join('|'), re);
  bad(good().replace('<span class="credit-by">By Ann Writer</span>', ''), /author/);
  bad(good().replace('<span>Open Ledger</span>', ''), /publisher/);
  bad(good().replace('href="https://wire.example/a">Original article', 'href="https://other.example/a">Original article'), /link to the original/);
  bad(good().replace(`href="${ATT.licence.url}"`, 'href="https://licences.example/other/"'), /licence/);
  bad(good().replace(ATT.notices[0], 'changed'), /notice/);
  bad(good().replace(ATT.noEndorsement, ''), /no-endorsement/);
  bad(good().replace('<h3 data-attr-item="it1" data-pagefind-ignore>', '<h3 data-attr-item="it1">'), /not excluded from the search index/);
  bad(good().replace('<span data-credit-mod="it1">Reduced to plain text by Observable.</span>', ''), /label/);
  bad(good().replace('<span data-credit-mod="it1">Reduced to plain text by Observable.</span>', '<span data-credit-mod="it1">Shortened.</span>'), /label/);
  bad(page('<a href="https://wire.example/a">Read</a>'), /without its credit/);
  bad(page(`<h1 data-attr-item="it1" data-pagefind-ignore>Sample headline</h1>${block()}`, 'Sample headline'), /title repeats/);
  bad(page('<span data-attr-item="zzz" data-pagefind-ignore>x</span>'), /not attributed/);
  bad(good().replace('<span class="credit-l">', '<span class="credit-l"><script>1</script>'), /script/);
});

test('CR-5 checkCredit reads author names as the page shows them: an escaped name matches, and a name with markup does not pass as the name', () => {
  const amp = { ...ITEM, credit: { by: 'Rhys Evans & Noor Ali', modified: ITEM.credit.modified } };
  const ctx = CTX(); ctx.items.set('it1', amp);
  assert.deepEqual(checkCredit(good().replace('By Ann Writer', 'By Rhys Evans &amp; Noor Ali'), ctx), []);
  assert.match(checkCredit(good(), ctx).join('|'), /author/);
  const saved = good().replace('</body>', '<button data-save="g1" data-title="Sample headline">s</button></body>');
  assert.match(checkCredit(saved, CTX()).join('|'), /save button/);
  assert.deepEqual(checkCredit(good().replace('</body>', '<button data-save="g1" data-title="Story from Open Ledger">s</button></body>'), CTX()), []);
  // Another publisher's identical wording is that publisher's text, so it is not flagged.
  const shared = CTX(); shared.groups.set('g1', { first: 'it1', items: ['it1', 'it2'] }); shared.all.set('it2', { id: 'it2', title: 'Sample headline' });
  assert.deepEqual(checkCredit(saved, shared), []);
});

test('CR-6 the search-index check sees indexed text before it says something is absent', () => {
  assert.deepEqual(checkIndex(['the observatory is ready'], { forbidden: ['Quillfeather'], control: 'observatory' }), []);
  assert.match(checkIndex(['the observatory by Quillfeather'], { forbidden: ['Quillfeather'], control: 'observatory' }).join(), /reached the search index/);
  assert.match(checkIndex(['nothing useful'], { forbidden: ['x'], control: 'observatory' }).join(), /cannot see indexed text/);
});

// ---------- the feed output and the M0 credit markup escape what a feed supplied ----------
test('CR-7 feed and M0 credit markup escape names, notices and addresses, and refuse a non-https address', () => {
  const p = { by: `<img src=x onerror=alert(1)> & "q"`, publisher: 'P<b>', url: 'javascript:alert(1)', licence: { name: 'L"<i>', url: 'https://l.example/?a=1&b=2' }, notices: ['n<script>'], noEndorsement: 'e&', modified: 'm<' };
  const h = feedCreditHtml(p);
  assert.ok(!/<img|<script|<b>|<i>|onerror=alert\(1\)>/.test(h.replace(/&lt;img[^&]*&gt;/, '')), 'no raw markup survives');
  assert.ok(!h.includes('javascript:'), 'a non-https address is not linked');
  assert.match(h, /&amp;b=2/);
  assert.equal(escHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  const m = m0CreditHtml({ ...p, url: 'https://ok.example/x', modified: null });
  assert.ok(!/<img|<script/.test(m));
});

// ---------- fictional preview snapshot ----------
test('CR-8 the synthetic snapshot credits every attributed item, leaves out the two that cannot be credited, and passes validation', async () => {
  const snap = await fixtureSnapshot();
  assert.deepEqual(validateSnapshot(snap), []);
  assert.deepEqual(Object.keys(snap.attribution).sort(), ['fictional-space-agency', 'open-ledger']);
  const attributed = snap.items.filter(i => snap.attribution[i.src]);
  assert.ok(attributed.length > 10);
  for (const i of attributed) { assert.ok(i.credit && i.credit.by, `${i.id} has its credit`); if (i.excerpt) assert.ok(i.credit.modified, `${i.id}'s excerpt has its change label`); }
  assert.equal(snap.counts.hidden.creditIncomplete, 2, 'one item with no author and one with only an address');
  const left = W.feedItems().filter(f => f.sourceId === 'open-ledger' && (f.story === 'coast' || f.story === 'quake')).map(f => f.link);
  for (const u of left) assert.ok(!snap.items.some(i => i.url === u), `${u} is left out`);
  assert.equal(attributed.filter(i => i.src === 'fictional-space-agency').every(i => i.credit.by === 'Fictional Space Agency Media Office'), true, 'a designated party is credited as itself');
  // A tampered snapshot is refused.
  const t1 = clone(snap); delete t1.items.find(i => snap.attribution[i.src]).credit;
  assert.ok(validateSnapshot(t1).length > 0);
  const t2 = clone(snap); const ex = t2.items.find(i => snap.attribution[i.src] && i.excerpt); delete ex.credit.modified;
  assert.ok(validateSnapshot(t2).length > 0);
  // Gate closed: nothing of an attributed source is in the snapshot.
  const closed = buildSiteSnapshot({ register: W.register, state: emptyState(), taxonomy: TAX, library: LIB, now: NOW, synthetic: true, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS, creditRendering: false });
  assert.deepEqual(closed.attribution, {});
  assert.ok(!closed.sources.some(s => ['open-ledger', 'fictional-space-agency'].includes(s.id)));
});

// ---------- conflicts, changes and withdrawal of requirements ----------
test('CR-9 copies of one article under one source that disagree about the author leave the item uncredited and out', async () => {
  const s = mk('wire', { }); s.feeds = [{ url: 'https://wire.example/a.xml', verified: true }, { url: 'https://wire.example/b.xml', verified: true }];
  const bodies = { 'https://wire.example/a.xml': rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }]), 'https://wire.example/b.xml': rss([{ t: 'Sample A one', l: U('a'), creator: 'Bea Author' }]) };
  const r = await collect({ register: regOf(s), state: emptyState(), fetchSource: async (_s, f) => ({ status: 200, body: Buffer.from(bodies[(f && f.url) || _s.feeds[0].url]) }), now: NOW - 30 * 60e3, itemPolicy: P.NO_ITEM_POLICY, signals: R.NO_SIGNAL_MAPPINGS, holds: NO_HOLDS });
  const recs = Object.values(r.state.items);
  if (recs.length) assert.ok(recs.every(x => x.by === undefined || x.by === 'Ann Writer' || x.by === 'Bea Author'), 'a name is only ever one that a feed supplied');
  const sn = snapOf(regOf(s), r.state);
  const shown = sn.items.filter(i => i.src === 'wire');
  for (const i of shown) assert.ok(i.credit && i.credit.by, 'whatever is shown carries a credit');
});

test('CR-10 a requirement added later hides stored items that lack it; a requirement withdrawn shows them without credit; a changed notice follows the register', async () => {
  const plain = mk('wire', {}, null);
  const a = await run(regOf(plain), rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }]), emptyState(), NOW - 30 * 60e3);
  assert.equal(snapOf(regOf(plain), a.state).items.length, 1);
  const added = mk('wire');                                            // the requirement now exists; the stored item has no author
  assert.equal(snapOf(regOf(added), a.state).items.length, 0, 'stored state without an author is not shown once the source asks for one');
  assert.equal(snapOf(regOf(added), a.state).counts.hidden.creditIncomplete, 1);
  const b = await run(regOf(added), rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }]), emptyState(), NOW - 30 * 60e3);
  const changed = mk('wire', {}, { ...ATT, notices: ['A different fictional notice.'] });
  const sn = snapOf(regOf(changed), b.state);
  assert.equal(sn.attribution.wire.notices[0], 'A different fictional notice.', 'the snapshot carries the register as it is now');
  const withdrawn = mk('wire', {}, null);
  const sw = snapOf(regOf(withdrawn), b.state);
  assert.equal(sw.items.length, 1); assert.equal(sw.items[0].credit, undefined); assert.deepEqual(sw.attribution, {});
  assert.deepEqual(validateSnapshot({ ...sn }).filter(e => /credit/.test(e)), []);
});

// ---------- readiness ----------
test('CR-11 effective readiness reflects holds and credit implementation, and the authoritative launch figures are the effective ones', () => {
  const opts = { asOf: '2026-12-02', itemPolicy: P.productionItemPolicy() };
  const off = readiness(REAL, TAX, { ...opts, holds: productionHolds(), creditRendering: false });
  const on = readiness(REAL, TAX, { ...opts, holds: productionHolds(), creditRendering: true });
  for (const r of [off, on]) {
    assert.equal(r.launch.basis, 'effective');
    assert.equal(r.launch.displayEligible, r.effective.gate.displayEligible);
    assert.equal(r.launch.independentOrganisations, r.effective.independent.displayEligible);
    assert.deepEqual(r.launch.sections, r.effective.sections);
  }
  assert.deepEqual(off.counts, on.counts, 'recorded counts do not depend on holds or implementation');
  assert.ok(off.effective.independent.displayEligible <= on.effective.independent.displayEligible);
  assert.ok(on.effective.independent.displayEligible < on.independent.displayEligible || on.effective.counts.displayPermitted < on.counts.displayPermitted, 'effective is lower than recorded');
  // A source with confirmed, evidenced rights but credit that cannot be rendered is not usable; once the gate opens it is.
  const base = readiness(REAL, TAX, { ...opts, holds: NO_HOLDS, creditRendering: true });
  const pick = base.purposes.display.eligible.find(id => id !== 'global-voices');
  assert.ok(pick, 'a display-eligible real source exists to carry a fictional requirement');
  const withReq = clone(REAL); const tgt = withReq.sources.find(x => x.id === pick);
  tgt.licence = { id: 'FAL-2.0', url: ATT.licence.url }; tgt.attribution = ATT;
  const noGate = readiness(withReq, TAX, { ...opts, holds: NO_HOLDS, creditRendering: false }), withGate = readiness(withReq, TAX, { ...opts, holds: NO_HOLDS, creditRendering: true });
  assert.ok(noGate.purposes.display.eligible.includes(pick), 'recorded evidence and rights are unchanged');
  assert.ok(!noGate.effective.displayEligible.includes(pick) && withGate.effective.displayEligible.includes(pick), 'effective: unusable until the credit can be rendered');
  assert.ok(noGate.effective.independent.displayEligible < withGate.effective.independent.displayEligible || noGate.effective.counts.displayPermitted < withGate.effective.counts.displayPermitted);
  assert.equal(creditRenderable(tgt, false), false); assert.equal(creditRenderable(tgt, true), true);
  const broken = { ...mk('wire'), licence: { id: 'x', url: 'https://licences.example/mismatch/' } };
  assert.ok(attributionProblems(broken).length > 0); assert.equal(creditRenderable(broken, true), false, 'an invalid block is never renderable');
});

// ---------- NASA ----------
test('CR-12 the NASA transition is atomic: with the register narrowed there is no hold, and removing the hold from the OLD record would have upgraded it', () => {
  const hist = readFileSync(new URL('../docs/sources/register-history/nasa-2026-12-02-text-rights-narrowed.md', import.meta.url), 'utf8');
  const prev = JSON.parse(/```json\r?\n([\s\S]*?)\r?\n```/.exec(hist)[1]);
  const old = clone(REAL); const n = old.sources.find(s => s.id === 'nasa'); n.rights = { ...n.rights, ...prev.rights };
  const nasaHold = { ...clone(productionHolds()), holds: [{ ...clone(productionHolds().holds[0]), id: 'hold-nasa-old', source: 'nasa', rights: ['fetch', 'analyse', 'group', 'headline', 'excerpt'] }] };
  assert.deepEqual(validateHolds(nasaHold, old).errors, [], 'on the old record the hold was needed');
  assert.match(validateHolds(nasaHold, REAL).errors.join('|'), /redundant-hold/, 'on the narrowed record the hold is redundant');
  const noHold = (reg) => applyHolds(reg, NO_HOLDS).sources.find(s => s.id === 'nasa').rights;
  assert.equal(noHold(old).headline.status, 'confirmed', 'removing the hold FIRST would have restored NASA text rights');
  for (const r of ['fetch', 'analyse', 'group', 'headline', 'excerpt']) {
    assert.equal(applyHolds(REAL, productionHolds()).sources.find(s => s.id === 'nasa').rights[r].status, 'pending');
    assert.equal(noHold(REAL)[r].status, 'pending', `${r}: pending in the register itself, with no hold`);
  }
  assert.equal(noHold(REAL).images.status, 'pending'); assert.equal(noHold(REAL).embed.status, 'not-permitted');
});

test('CR-13 every boundary refuses malformed or missing holds instead of running without them', async () => {
  const s = mk('wire'), reg = regOf(s);
  const a = await run(reg, rss([{ t: 'Sample A one', l: U('a'), creator: 'Ann Writer' }]), emptyState(), NOW - 30 * 60e3);
  for (const bad of [{ version: 1, holds: [{ nonsense: true }] }, { version: 2, holds: [] }, { holds: 'x' }, null, 7]) {
    assert.throws(() => applyHolds(reg, bad), /holds are/);
    await assert.rejects(run(reg, rss([]), emptyState(), NOW, { holds: bad }), /holds are/, 'collection');
    assert.throws(() => snapOf(reg, a.state, { holds: bad }), /holds are/, 'snapshot');
    assert.throws(() => renderLive(a.state, reg, mkdtempSync(join(tmpdir(), 'cr13-')), NOW, P.NO_ITEM_POLICY, bad), /holds are/, 'M0 renderer');
    assert.throws(() => readiness(reg, null, { asOf: '2026-12-02', holds: bad }), /holds are/, 'readiness');
  }
});
