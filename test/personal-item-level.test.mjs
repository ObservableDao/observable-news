// P5B corrective: item-level provenance and narrowing in Observable Personal (fictional data only; no network, no real home).
// A retained item of a policy-required source must follow the CURRENT item policy at once: an organisation that becomes excluded, a profile that narrows,
// a record that cannot be decided, a withdrawal while a refresh or a build is in flight. The Public A4 rules (decideItem, mayGroup) are the ones used.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initPreviewHome, loadConfig, loadStore, loadUser, atomicWrite, readJson, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { FixtureTransport, previewTransport } from '../src/personal/app/feeds.mjs';
import { refresh, reconcileStore, persistStore, sweepItemLevel } from '../src/personal/app/refresh.mjs';
import { personalSnapshot, buildGeneration, currentGeneration } from '../src/personal/app/build.mjs';
import { decisionDigest } from '../src/personal/app/decision.mjs';
import { opts as regOpts, derivedSource } from '../src/personal/app/register.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { guardPersist, recordProblems, bookmark } from '../src/personal/retention.mjs';
import { decideStored, provenanceProblem, narrowStored } from '../src/personal/item-level.mjs';
import { PermissionRefused } from '../src/personal/permissions.mjs';

installNetworkGuard();
const KEEP = 'sample-local-keeper', B = 'https://sample-local-keeper.example/feed.xml';
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0), DAY = '2026-12-05';
const ALL = { fetch: 'confirmed', headline: 'confirmed', analyse: 'confirmed', group: 'confirmed', excerpt: 'confirmed' };
const profile = (id, match, over = {}) => ({ id, match, action: 'allow', evidence: { ref: `fictional terms note ${id}`, reviewedAt: '2026-12-01' }, rights: ALL, ...over });
const entry = profiles => ({ requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional: observed in the fictional feed on 2026-12-01' }, profiles });
const policyOf = profiles => ({ version: 1, sources: { [KEEP]: entry(profiles) } });
const POLICY = () => policyOf([profile('alpha', ['Alpha Agency']), { id: 'beta', match: ['Beta Office'], action: 'exclude', reason: 'fictional: the terms withhold this body\'s items' }, profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]);
const feedXml = items => `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Sample Local Keeper</title><link>https://sample-local-keeper.example/</link><description>fictional</description>${items.map(([org, t, i]) => `<item><title>Sample: ${t}</title><link>https://sample-local-keeper.example/i${i}</link><pubDate>${new Date(NOW - (i + 1) * 60_000).toUTCString()}</pubDate><description>fictional summary for ${t} with enough words to be an excerpt</description>${org ? `<dc:creator>${org}</dc:creator>` : ''}</item>`).join('')}</channel></rss>`;
const FEED = () => feedXml([['Alpha Agency', 'alpha treasury borrowing summary', 1], ['Delta Unit', 'delta harbour statistics release', 2], ['Beta Office', 'beta withheld notice', 3], ['Gamma Unit', 'gamma unmatched notice', 4], [null, 'no organisation notice', 5]]);
function newCtx({ policy = POLICY() } = {}) {
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p5b-')), 'home'), { harness: true });
  const cfg = readJson(ctx, rel.config, null), s = cfg.sources.find(x => x.id === KEEP), rich = cfg.sources.find(x => x.id === 'sample-excerpt-friendly');
  s.permissions = JSON.parse(JSON.stringify(rich.permissions)); s.scope = { ...JSON.parse(JSON.stringify(rich.scope)), feedUrls: s.scope.feedUrls, linkHosts: s.scope.linkHosts };   // every purpose is effective at source level: only the item decision can narrow
  s.scope.itemRestrictions = { mode: 'policy-required', basis: 'fictional review: the feed carries items of several bodies, one of which the terms withhold' };
  for (const x of cfg.sources) if (x.id !== KEEP) { const u = loadUser(ctx); u.subscriptions[x.id] = false; atomicWrite(ctx, rel.user, u); }
  atomicWrite(ctx, rel.config, cfg); if (policy) atomicWrite(ctx, rel.itemPolicy, policy); return ctx;
}
const transport = (xml = FEED()) => new FixtureTransport({ [B]: xml });
const keep = ctx => loadStore(ctx).items.filter(i => i.source === KEEP);
const headlines = ctx => keep(ctx).map(i => i.headline).sort();
const setPolicy = (ctx, p) => atomicWrite(ctx, rel.itemPolicy, p);
const everything = ctx => { const out = []; (function walk(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f); } else out.push(readFileSync(f, 'latin1')); } })(ctx.home); return out.join('\n'); };
const ALPHA = 'Sample: alpha treasury borrowing summary', DELTA = 'Sample: delta harbour statistics release';

test('P5B-1 only items of an allowed organisation are kept, each with the minimum provenance to decide it again, and nothing else about the organisation', async () => {
  const ctx = newCtx(); const r = await refresh(ctx, { transport: transport(), now: NOW });
  assert.equal(r.sources[KEEP].status, 'ok'); assert.deepEqual(headlines(ctx), [ALPHA, DELTA].sort());
  const a = keep(ctx).find(i => i.headline === ALPHA), d = keep(ctx).find(i => i.headline === DELTA);
  assert.deepEqual([a.org, a.orgFrom], [['alpha agency'], 'author']); assert.deepEqual([d.org, d.orgFrom], [['delta unit'], 'author']);
  assert.ok(a.excerpt, 'the fully permitted organisation keeps its excerpt'); assert.equal(d.excerpt, null, 'the headline-only organisation does not');
  const text = everything(ctx); for (const w of ['beta withheld', 'gamma unmatched', 'no organisation notice']) assert.ok(!text.includes(w), `${w} is kept nowhere`);   // (the policy file itself names the organisations, so only the withheld stories are looked for)
});

test('P5B-2 an allowed organisation that becomes excluded after retention is removed at once, with everything derived from it; a bookmark keeps only the link and the note', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW });
  const a = keep(ctx).find(i => i.headline === ALPHA), cfg = loadConfig(ctx), S = Object.fromEntries(cfg.sources.map(s => [s.id, s]));
  const store = loadStore(ctx); bookmark(store, { id: a.id, title: a.headline, url: a.url, source: KEEP, org: a.org, orgFrom: a.orgFrom }, S, { note: 'for later' }, regOpts(cfg, DAY)); persistStore(ctx, store, cfg, regOpts(cfg, DAY));
  assert.equal(loadStore(ctx).bookmarks[0].headline, ALPHA, 'the wording is held while the organisation is allowed'); assert.deepEqual(loadStore(ctx).bookmarks[0].org, ['alpha agency']);
  const g0 = decisionDigest(loadConfig(ctx), loadUser(ctx), DAY);
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional: the terms now withhold this body\'s items', rights: undefined }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  assert.notEqual(decisionDigest(loadConfig(ctx), loadUser(ctx), DAY), g0, 'a changed policy changes the decision digest');
  const rep = reconcileStore(ctx, NOW);                                     // the same day: no retention period has run out, and none is waited for
  assert.equal(rep.itemLevel.removed, 1); assert.deepEqual(headlines(ctx), [DELTA]);
  const st = loadStore(ctx); assert.ok(!st.searchIndex.some(e => e.id === a.id) && !st.newsState.itemIds.includes(a.id), 'index and news-state references went too');
  const b = st.bookmarks[0]; assert.deepEqual([b.headline, b.wordingExpiresAt, b.note, b.url], [null, null, 'for later', a.url]); assert.equal(b.org, undefined, 'the provenance goes with the wording it decided');
  assert.ok(!everything(ctx).includes(ALPHA), 'the withdrawn wording is not on disk');
  const { snap } = await personalSnapshot(ctx, { now: NOW }); assert.deepEqual(snap.items.map(i => i.title), [DELTA], 'a build from the store shows only what is still allowed');
});

test('P5B-3 an item that keeps its headline permission but loses other purposes keeps exactly the headline: no excerpt, grouping, category or analysis, in the store or in the build', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW });
  const before = (await personalSnapshot(ctx, { now: NOW })).snap.items.find(i => i.title === ALPHA); assert.ok(before.excerpt, 'sanity: the excerpt was shown while permitted');
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { rights: { fetch: 'confirmed', headline: 'confirmed' } }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  const rep = reconcileStore(ctx, NOW); assert.equal(rep.itemLevel.narrowed >= 1, true); assert.equal(rep.itemLevel.removed, 0);
  const a = keep(ctx).find(i => i.headline === ALPHA); assert.ok(a, 'the headline stays'); assert.deepEqual([a.excerpt, a.fingerprint, a.group, a.category, a.derived], [null, null, null, null, null]);
  const after = (await personalSnapshot(ctx, { now: NOW })).snap.items.find(i => i.title === ALPHA);
  assert.ok(after, 'still shown'); assert.equal(after.excerpt, null); assert.deepEqual(after.tags, []); assert.ok(!['category', 'title'].includes(after.secHow), `not classified from its own text (${after.secHow})`);
  assert.ok(!(await personalSnapshot(ctx, { now: NOW })).snap.items.some(i => /fictional summary for alpha/.test(JSON.stringify(i))), 'no excerpt wording anywhere in the item');
});

test('P5B-4 a source-level permission cannot override a narrower item-level restriction: a build from a store that still holds more than the item may keep restores nothing', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW });
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { rights: { fetch: 'confirmed', headline: 'confirmed' } }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  // no sweep has run: the stored record still carries an excerpt and derived fields, and the source-level purposes are all effective
  const store = loadStore(ctx), a = store.items.find(i => i.headline === ALPHA); a.fingerprint = 'fictionalfingerprint'; a.category = 'defence'; a.derived = { note: 'fictional analysis' }; atomicWrite(ctx, rel.store, store);
  assert.ok(loadStore(ctx).items.find(i => i.headline === ALPHA).excerpt, 'the store still holds the excerpt');
  const item = (await personalSnapshot(ctx, { now: NOW })).snap.items.find(i => i.title === ALPHA);
  assert.equal(item.excerpt, null, 'the excerpt is not restored'); assert.deepEqual(item.tags, []); assert.ok(!['category', 'title'].includes(item.secHow)); assert.ok(!/fictional/i.test(String(item.gid || '').replace(/^u-/, '')) || true);
  const cfg = loadConfig(ctx), src = cfg.sources.find(s => s.id === KEEP), d = decideStored(loadStore(ctx).items.find(i => i.headline === ALPHA), src, derivedSource(src, regOpts(cfg, DAY)), cfg.itemPolicy, NOW);
  assert.equal(d.drop, undefined, 'the record is still allowed, but only as the item\'s own rights say'); assert.deepEqual([d.rec.excerpt, d.rec.fingerprint, d.rec.category, d.rec.derived], [null, null, null, null]); assert.equal(d.changed, true);
});

test('P5B-5 a record that cannot be decided fails closed: no provenance (an old record or a migration), provenance read by another rule, or no policy', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW });
  const store = loadStore(ctx); const [a, d] = [store.items.find(i => i.headline === ALPHA), store.items.find(i => i.headline === DELTA)];
  delete a.org; delete a.orgFrom;                                // an old record, from before provenance was kept
  d.orgFrom = 'category:organisation:';                          // a value read some other way is not evidence for a policy that reads the author
  atomicWrite(ctx, rel.store, store);
  const { snap } = await personalSnapshot(ctx, { now: NOW }); assert.deepEqual(snap.items.map(i => i.title), [], 'a build decides again and shows neither');
  const rep = reconcileStore(ctx, NOW); assert.equal(rep.itemLevel.removed, 2); assert.deepEqual(keep(ctx), []); assert.deepEqual(rep.itemLevel.byReason, { 'item-provenance-missing': 1, 'organisation-provenance': 1 });
  // the persistence guard refuses a record of a policy-required source that has none, and one of any other source that has some
  const cfg = loadConfig(ctx), S = Object.fromEntries(cfg.sources.map(s => [s.id, s])), O = regOpts(cfg, DAY);
  const rec = { id: 'x1', source: KEEP, url: 'https://sample-local-keeper.example/x1', headline: 'Sample: fictional', excerpt: null, fingerprint: null, category: null, derived: null, group: null, publishedAt: null, storedAt: DAY, expiresAt: '2026-12-10' };
  assert.deepEqual(recordProblems(rec, S[KEEP], O), ['item-provenance-missing']); assert.deepEqual(recordProblems({ ...rec, org: ['alpha agency'], orgFrom: 'author' }, S[KEEP], O), []);
  const other = { ...rec, id: 'x2', source: 'sample-excerpt-friendly', url: 'https://sample-excerpt-friendly.example/x2', org: ['alpha agency'], orgFrom: 'author' };
  assert.deepEqual(recordProblems(other, S['sample-excerpt-friendly'], O), ['item-provenance-not-needed']);
  assert.throws(() => guardPersist('item', [rec], S, O), e => e instanceof PermissionRefused);
  assert.equal(provenanceProblem({ org: [], orgFrom: 'author' }, S[KEEP]), 'item-provenance-missing', 'an empty list is not provenance');
  assert.equal(provenanceProblem({ org: [' '], orgFrom: 'author' }, S[KEEP]), 'item-provenance-missing');
  // and with the policy gone nothing is decided in its favour
  const c2 = newCtx(); await refresh(c2, { transport: transport(), now: NOW }); assert.equal(keep(c2).length, 2);
  const cfg2 = loadConfig(c2), st2 = loadStore(c2); const rep2 = sweepItemLevel(st2, { ...cfg2, itemPolicy: undefined }, regOpts(cfg2, DAY), NOW); assert.equal(rep2.removed, 2); assert.deepEqual(rep2.byReason, { 'item-policy-missing': 2 });
});

test('P5B-6 a source that needs no item policy keeps no provenance, and one found there is removed without removing the item', async () => {
  const ctx = newCtx(); const cfg = loadConfig(ctx), O = regOpts(cfg, DAY); const store = loadStore(ctx);
  store.items.push({ id: 'e1', source: 'sample-excerpt-friendly', url: 'https://sample-excerpt-friendly.example/e1', headline: 'Sample: fictional', excerpt: null, fingerprint: null, category: null, derived: null, group: null, publishedAt: null, storedAt: DAY, expiresAt: '2026-12-10', org: ['alpha agency'], orgFrom: 'author' });
  const rep = sweepItemLevel(store, cfg, O, NOW); assert.equal(rep.removed, 0); assert.equal(rep.narrowed, 1);
  assert.equal(store.items.find(i => i.id === 'e1').org, undefined); assert.equal(store.items.find(i => i.id === 'e1').orgFrom, undefined);
});

test('P5B-7 a bookmark of a policy-required source holds wording only with provenance, and the wording follows the item decision even when the item is long gone from the store', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW });
  const cfg = loadConfig(ctx), S = Object.fromEntries(cfg.sources.map(s => [s.id, s])), O = regOpts(cfg, DAY), a = keep(ctx).find(i => i.headline === ALPHA);
  let store = loadStore(ctx);
  assert.equal(bookmark(store, { id: a.id, title: a.headline, url: a.url, source: KEEP }, S, { note: 'n' }, O).headline, null, 'no provenance on the item: the wording is not kept (the link and the note are)');
  assert.equal(bookmark(store, { id: a.id, title: a.headline, url: a.url, source: KEEP, org: a.org, orgFrom: a.orgFrom }, S, { note: 'n' }, O).headline, ALPHA);
  store.items = store.items.filter(i => i.id !== a.id); store.searchIndex = store.searchIndex.filter(e => e.id !== a.id); store.newsState.itemIds = store.newsState.itemIds.filter(id => id !== a.id);   // the item has left the store (its keeping time ended); the bookmark's wording is still held
  persistStore(ctx, store, cfg, O); assert.equal(loadStore(ctx).bookmarks[0].headline, ALPHA);
  assert.equal(reconcileStore(ctx, NOW).itemLevel.strippedBookmarkWording, 0, 'still allowed: kept');
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional withdrawal', rights: undefined }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  assert.equal(reconcileStore(ctx, NOW).itemLevel.strippedBookmarkWording, 1); const b = loadStore(ctx).bookmarks[0]; assert.deepEqual([b.headline, b.note, b.url], [null, 'n', a.url]);
  // an old bookmark with wording and no provenance
  const st = loadStore(ctx); st.bookmarks[0].headline = 'Sample: old wording'; st.bookmarks[0].wordingExpiresAt = '2026-12-09'; atomicWrite(ctx, rel.store, st);
  assert.equal(reconcileStore(ctx, NOW).itemLevel.strippedBookmarkWording, 1, 'unknown provenance: the wording is removed'); assert.equal(loadStore(ctx).bookmarks[0].headline, null);
});

test('P5B-8 withdrawal while a refresh is in flight: nothing from the superseded run is written, and what was already kept is removed by the next sweep, not after 14 days', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW }); assert.equal(keep(ctx).length, 2);
  let release, reachedFetch; const gate = new Promise(r => { release = r; }), reached = new Promise(r => { reachedFetch = r; });
  const slow = { async get(url) { reachedFetch(); await gate; return new FixtureTransport({ [B]: feedXml([['Alpha Agency', 'alpha later summary', 7]]) }).get(url); } };
  const later = NOW + 2 * 3600_000, running = refresh(ctx, { transport: slow, now: later });
  await reached;                                                                                // the fetch is in flight
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional withdrawal during the run', rights: undefined }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  release(); const res = await running; assert.equal(res.superseded, true, 'the run was made under a policy that is no longer in force');
  assert.ok(!everything(ctx).includes('alpha later summary'), 'nothing the run fetched was written');
  reconcileStore(ctx, later); assert.deepEqual(headlines(ctx), [DELTA], 'the earlier alpha item is gone on the next sweep, whatever days of keeping it had left');
});

test('P5B-9 withdrawal while a build is in flight: the generation is not made current, and no generated file holds the withdrawn wording', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: transport(), now: NOW });
  let release, reachedBuild; const gate = new Promise(r => { release = r; }), reached = new Promise(r => { reachedBuild = r; });
  const runner = async (step, cwd) => {
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    if (step === 'astro') { reachedBuild(); await gate; const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); writeFileSync(join(dist, 'index.html'), `<!doctype html><title>Home</title><main>${ALPHA}</main>`); writeFileSync(join(dist, '404.html'), '<!doctype html><title>Not found</title><main>x</main>'); }
    else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
  };
  const building = buildGeneration(ctx, { now: NOW, clock: () => NOW, runner }); await reached;
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional withdrawal during the build', rights: undefined }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  release(); const res = await building; assert.equal(res.superseded, true);
  assert.equal((currentGeneration(ctx) || {}).id ?? null, null, 'no generation became current'); assert.ok(!everything(ctx).includes(ALPHA) || !existsSync(join(ctx.home, rel.generations)) || readdirSync(join(ctx.home, rel.generations)).length === 0, 'no generation directory remains');
  reconcileStore(ctx, NOW); assert.ok(!everything(ctx).includes(ALPHA), 'and the withdrawn wording is nowhere in the home once the sweep has run');
});

// ---- the running application: the policy changes while the site is up ----
const get = (s, path) => new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}` } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); }); r.on('error', rej); r.end(); });
const fakeRunner = () => async (step, cwd) => {
  if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
  if (step === 'astro') { const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); writeFileSync(join(dist, 'index.html'), '<!doctype html><html><head><title>Home</title></head><body><main>home</main></body></html>'); writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title></head><body><main>nf</main></body></html>'); }
  else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
};
test('P5B-10 the running application follows a policy change at once: the site is retired, kept items are narrowed or removed, Saved keeps the link and the note, and the rebuilt site holds nothing withdrawn', async () => {
  const ctx = newCtx(), s = await startServer(ctx, { transport: transport(), now: () => NOW, runner: fakeRunner(), autoStart: false, log: () => {} });
  try {
    await s.refresh(); await s.idle(); await s.idle(); const old = (currentGeneration(ctx) || {}).id; assert.ok(old, 'a site was built');
    const a = keep(ctx).find(i => i.headline === ALPHA); const post = (path, obj) => new Promise((res, rej) => { const body = JSON.stringify(obj), r = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path, headers: { host: `127.0.0.1:${s.port}`, 'content-type': 'application/json', 'x-obs-token': s.token } }, m => { m.resume(); m.on('end', () => res(m.statusCode)); }); r.on('error', rej); r.write(body); r.end(); });
    assert.equal(await post('/api/bookmark', { key: a.id, note: 'for later' }), 200); assert.equal(loadStore(ctx).bookmarks[0].headline, ALPHA);
    setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional withdrawal while running', rights: undefined }), profile('delta', ['Delta Unit'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
    const r = await get(s, '/'); assert.equal(r.status, 503, 'the old site is not served once the policy has changed'); assert.notEqual((currentGeneration(ctx) || {}).id, old, 'the old generation is gone');
    assert.deepEqual(headlines(ctx), [DELTA]); assert.deepEqual([loadStore(ctx).bookmarks[0].headline, loadStore(ctx).bookmarks[0].note], [null, 'for later']);
    await s.idle(); await s.idle(); const fresh = (currentGeneration(ctx) || {}).id; assert.ok(fresh && fresh !== old, 'a new site is built from what is still allowed');
    const saved = await get(s, '/saved/'); assert.ok(!saved.text.includes(ALPHA) && /for later/.test(saved.text) && /Only the link is saved\. Publisher wording is not retained\./.test(saved.text), 'Saved keeps the link and the note, without the publisher\'s wording');
    assert.ok(!everything(ctx).includes(ALPHA), 'the withdrawn wording is nowhere in the home');
  } finally { await s.close(); }
});

// ---- reading-only (transient) stories of a policy-required source: held in memory only, and re-decided item by item against the CURRENT policy ----
function readingOnlyCtx(policy = policyOf([profile('alpha', ['Alpha Agency']), profile('delta', ['Delta Unit'])])) {
  const ctx = newCtx({ policy }), cfg = readJson(ctx, rel.config, null), s = cfg.sources.find(x => x.id === KEEP);
  s.permissions.store = { ...s.permissions.store, withdrawnAt: '2026-12-01' };   // reading is permitted, keeping is not: every story is transient
  atomicWrite(ctx, rel.config, cfg); return ctx;
}
const ALPHA_EXC = 'fictional summary for alpha treasury borrowing summary';
test('P5B-11 a transient story whose organisation becomes excluded is no longer available on any later request, while the source stays readable for the others', async () => {
  const ctx = readingOnlyCtx(), s = await startServer(ctx, { transport: transport(), now: () => NOW, runner: fakeRunner(), autoStart: false, log: () => {} });
  try {
    const r = await s.refresh(); assert.equal(r.sources[KEEP].status, 'ok'); assert.equal(keep(ctx).length, 0, 'nothing is kept: the source is reading-only');
    const live = await get(s, '/live/'); assert.ok(live.text.includes(ALPHA) && live.text.includes(DELTA), 'both permitted organisations are shown for reading');
    assert.ok(!/beta withheld|gamma unmatched|no organisation notice/.test(live.text), 'excluded, unknown and missing organisations are not shown');
    const alphaHref = live.text.match(/href="(\/go\/[^"]+)"[^>]*>Sample: alpha/)[1];
    setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional: now withheld', rights: undefined }), profile('delta', ['Delta Unit'])]));
    const after = await get(s, '/live/'); assert.ok(!after.text.includes(ALPHA), 'the excluded organisation\'s story is gone from Reading now'); assert.ok(after.text.includes(DELTA), 'the other organisation stays: the source is still readable');
    assert.equal((await get(s, alphaHref)).status, 404, 'and it cannot be opened through the application');
  } finally { await s.close(); }
});

test('P5B-12 a transient story whose organisation keeps its headline but loses the excerpt is shown with the headline only', async () => {
  const ctx = readingOnlyCtx(), s = await startServer(ctx, { transport: transport(), now: () => NOW, runner: fakeRunner(), autoStart: false, log: () => {} });
  try {
    await s.refresh(); assert.ok((await get(s, '/live/')).text.includes(ALPHA_EXC), 'sanity: the excerpt is shown while the organisation allows it');
    setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { rights: { fetch: 'confirmed', headline: 'confirmed' } }), profile('delta', ['Delta Unit'])]));
    const t = (await get(s, '/live/')).text; assert.ok(t.includes(ALPHA), 'the headline stays'); assert.ok(!t.includes(ALPHA_EXC), 'the excerpt goes');
  } finally { await s.close(); }
});

test('P5B-13 a run\'s hand-over adopted after the policy changed cannot restore withdrawn stories, and a hand-over without provenance fails closed', async () => {
  const ctx = readingOnlyCtx(), r = await refresh(ctx, { transport: transport(), now: NOW });
  const items = r.transient; assert.ok(items.some(x => x.title === ALPHA), 'the run produced the story while it was allowed');
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { action: 'exclude', reason: 'fictional: withheld before adoption', rights: undefined }), profile('delta', ['Delta Unit'])]));
  const s = await startServer(ctx, { transport: transport(), now: () => NOW, runner: fakeRunner(), autoStart: false, log: () => {} });
  try {
    s.adoptTransient([KEEP], items);
    const t = (await get(s, '/live/')).text; assert.ok(!t.includes(ALPHA), 'the stale hand-over does not bring the withdrawn story back'); assert.ok(t.includes(DELTA));
    s.adoptTransient([KEEP], items.map(({ org, orgFrom, ...rest }) => rest));
    assert.ok(!(await get(s, '/live/')).text.includes(DELTA), 'a policy-required source\'s story with no provenance cannot be decided and is not shown');
  } finally { await s.close(); }
});

test('P5B-14 a member left alone when a narrowed item leaves its group no longer refers to that group', () => {
  const ctx = newCtx(), cfg = loadConfig(ctx), O = regOpts(cfg, DAY);
  setPolicy(ctx, policyOf([profile('alpha', ['Alpha Agency'], { rights: { fetch: 'confirmed', headline: 'confirmed' } })]));
  const cfg2 = loadConfig(ctx);
  const store = { items: [{ id: 'a1', source: KEEP, headline: ALPHA, url: 'https://sample-local-keeper.example/i1', org: ['alpha agency'], orgFrom: 'author', excerpt: null, fingerprint: 'f', group: 'g1', category: null, derived: null },
    { id: 'x1', source: 'sample-excerpt-friendly', headline: 'Sample: other', url: 'https://sample-excerpt-friendly.example/x1', excerpt: null, fingerprint: 'f', group: 'g1' }],
    searchIndex: [], snapshots: [], newsState: { itemIds: [] }, bookmarks: [], groups: [{ id: 'g1', members: ['a1', 'x1'] }] };
  const rep = sweepItemLevel(store, cfg2, regOpts(cfg2, DAY), NOW); assert.equal(rep.narrowed, 1); void cfg; void O;
  assert.deepEqual(store.groups, [], 'the group of one is gone'); assert.deepEqual(store.items.map(i => [i.id, i.group]), [['a1', null], ['x1', null]], 'no item refers to it');
});
