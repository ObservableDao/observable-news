// P2: Personal purpose-specific permissions. Fictional starter pack and temporary homes only; no real source, feed, headline or person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { PURPOSES, FEATURES, purposeState, featureStatus, capabilities, viewItem, PermissionRefused } from '../src/personal/permissions.mjs';
import { loadStarterPack, loadPersonalPermissions, validatePersonalConfig, STARTER_PACK_PATH } from '../src/personal/config.mjs';
import { emptyStore, admit, writeSnapshot, bookmark, sweep, deleteSource, withdraw, guardPersist, RETENTION_RULES } from '../src/personal/retention.mjs';
import { personalReadiness, renderReadiness } from '../src/personal/readiness.mjs';
import { createProductContext, initPersonalHome } from '../src/product/context.mjs';
import { loadPublicJson, InputRefused } from '../src/product/intake.mjs';

const ASOF = '2026-12-02';
const pack = loadStarterPack();
const byId = Object.fromEntries(pack.sources.map(s => [s.id, s]));
const pubById = Object.fromEntries(pack.publicRecords.map(r => [r.id, r]));
const optsFor = id => ({ asOf: ASOF, publicSource: byId[id].sharedWithPublic ? pubById[byId[id].sharedWithPublic] : null });
const feat = (id, f) => featureStatus(byId[id], f, optsFor(id)).available;
const refuses = (fn, code) => assert.throws(fn, e => e instanceof PermissionRefused && (code === undefined || e.code === code), `expected ${code}`);
const clone = o => JSON.parse(JSON.stringify(o));
const scratch = () => mkdtempSync(join(tmpdir(), 'obs-p2-'));
const sources = Object.fromEntries(pack.sources.map(s => [s.id, s]));
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');

test('P2-1 nine purposes and eight features, each assessed separately', () => {
  assert.deepEqual([...PURPOSES], ['read-display', 'fetch', 'transient', 'store', 'excerpt', 'categorise', 'group', 'analyse', 'images']);
  assert.equal(Object.keys(FEATURES).length, 8);
  for (const f of Object.values(FEATURES)) for (const p of f.needs) assert.ok(PURPOSES.includes(p));
  for (const [k, needs] of Object.entries(RETENTION_RULES)) for (const p of needs) assert.ok(PURPOSES.includes(p), k);
});

test('P2-2 the starter pack: each case contributes only the capabilities its permissions support', () => {
  const a = (id, ...yes) => { for (const f of Object.keys(FEATURES)) assert.equal(feat(id, f), yes.includes(f), `${id} ${f}`); };
  a('sample-reading-only', 'read-headlines', 'auto-refresh');
  a('sample-local-keeper', 'read-headlines', 'auto-refresh', 'local-retention');
  a('sample-excerpt-friendly', 'read-headlines', 'auto-refresh', 'local-retention', 'show-excerpts');
  a('sample-categorise-only', 'read-headlines', 'auto-refresh', 'categorise');            // grouping prohibited, storage pending
  a('sample-grouping-ok', 'read-headlines', 'auto-refresh', 'local-retention', 'categorise', 'group', 'analyse');
  a('sample-lapsed', 'read-headlines', 'auto-refresh');                                   // store withdrawn, excerpt expired
  a('sample-shared', 'read-headlines', 'auto-refresh', 'local-retention');
  a('sample-prohibited');
  assert.equal(pack.sources.length, 8);
});

test('P2-3 a narrower use does not need every purpose confirmed; a basic reading profile enables nothing else', () => {
  const c = capabilities(byId['sample-reading-only'], optsFor('sample-reading-only'));
  assert.equal(c['read-headlines'].available, true);
  for (const f of ['local-retention', 'show-excerpts', 'categorise', 'group', 'analyse', 'show-images']) assert.equal(c[f].available, false, f);
  const v = viewItem(byId['sample-reading-only'].items[0], byId['sample-reading-only'], optsFor('sample-reading-only'));
  assert.ok(v.headline && v.url); assert.equal(v.excerpt, null); assert.equal(v.groupText, null); assert.equal(v.categoryText, null); assert.equal(v.analysisText, null); assert.equal(v.retainable, false);
});

test('P2-4 pending, prohibited, absent, unevidenced, withdrawn and expired purposes leave the feature unavailable', () => {
  const base = clone(byId['sample-local-keeper']); const o = { asOf: ASOF };
  assert.equal(purposeState(base, 'excerpt', o).reason, 'pending');
  base.permissions.group = { status: 'not-permitted', basis: 'none', clause: 'x' }; assert.equal(purposeState(base, 'group', o).reason, 'not-permitted');
  delete base.permissions.images; assert.equal(purposeState(base, 'images', o).reason, 'absent');
  const noEv = clone(byId['sample-local-keeper']); noEv.evidence = {}; assert.equal(purposeState(noEv, 'store', o).reason, 'confirmed-without-evidence'); assert.equal(featureStatus(noEv, 'local-retention', o).available, false);
  const nonBasis = clone(byId['sample-local-keeper']); nonBasis.permissions.store.basis = 'none'; assert.equal(purposeState(nonBasis, 'store', o).effective, false);
  assert.equal(purposeState(byId['sample-lapsed'], 'store', o).reason, 'withdrawn');
  assert.equal(purposeState(byId['sample-lapsed'], 'excerpt', o).reason, 'expired');
  assert.equal(purposeState(byId['sample-lapsed'], 'excerpt', { asOf: '2026-11-15' }).effective, true, 'still effective on the expiry day itself');
  assert.equal(purposeState(byId['sample-lapsed'], 'store', { asOf: '2026-10-31' }).effective, true, 'effective before withdrawal');
});

test('P2-5 no attestation grants anything; no default policy: dates and configuration are explicit', () => {
  const c = clone(pack); c.sources[0].permissions.store = { status: 'confirmed', basis: 'none', clause: 'I say so', userAttested: true };
  refuses(() => validatePersonalConfig(c), 'unexpected-field');
  const d = clone(pack); d.sources[0].permissions.store = { status: 'confirmed', basis: 'none', clause: 'I say so' };
  refuses(() => validatePersonalConfig(d), 'confirmed-needs-basis-and-clause');
  refuses(() => purposeState(byId['sample-local-keeper'], 'store'), 'as-of-date-required');
  refuses(() => purposeState(byId['sample-local-keeper'], 'store', {}), 'as-of-date-required');
  refuses(() => purposeState(byId['sample-local-keeper'], 'store', { asOf: 'today' }), 'as-of-date-required');
  refuses(() => purposeState(byId['sample-local-keeper'], 'telepathy', { asOf: ASOF }), 'unknown-purpose');
  refuses(() => featureStatus(byId['sample-local-keeper'], 'teleport', { asOf: ASOF }), 'unknown-feature');
  // a source that declares only some purposes: the rest are absent, not inherited from anywhere
  const sparse = { id: 'x-sparse', permissions: { 'read-display': byId['sample-local-keeper'].permissions['read-display'] }, evidence: byId['sample-local-keeper'].evidence };
  assert.equal(featureStatus(sparse, 'read-headlines', { asOf: ASOF }).available, true);
  assert.equal(featureStatus(sparse, 'auto-refresh', { asOf: ASOF }).available, false);
});

test('P2-6 configuration fails closed: missing, malformed, inconsistent and wrong-product', () => {
  const bad = (mut, code) => { const c = clone(pack); mut(c); refuses(() => validatePersonalConfig(c), code); };
  bad(c => { c.product = 'public'; }, 'wrong-product');
  bad(c => { delete c.product; }, 'wrong-product');
  bad(c => { c.kind = 'register'; }, 'wrong-kind-or-version');
  bad(c => { c.version = 2; }, 'wrong-kind-or-version');
  bad(c => { c.sources = []; }, 'no-sources');
  bad(c => { delete c.fictional; }, 'fictional-flag-required');
  bad(c => { c.sources[1].id = c.sources[0].id; }, 'duplicate-id');
  bad(c => { c.sources[0].permissions.store.status = 'granted'; }, 'bad-status');
  bad(c => { c.sources[0].permissions.telepathy = { status: 'pending' }; }, 'unknown-purpose');
  bad(c => { c.sources[5].permissions.store.withdrawnAt = '2026-13-45'; }, 'bad-date');
  bad(c => { c.sources[0].reusePublicEvidence = ['read-display']; }, 'reuse-without-a-public-record');
  bad(c => { c.sources[6].reusePublicEvidence = ['store']; }, 'purpose-cannot-reuse-public-evidence');
  bad(c => { c.sources[6].sharedWithPublic = 'no-such-record'; }, 'shared-public-record-missing');
  bad(c => { c.sources[0].fictional = false; }, 'fictional-config-has-a-non-fictional-source');
  bad(c => { c.extra = 1; }, 'unexpected-field');
  refuses(() => validatePersonalConfig(null), 'not-an-object');
  refuses(() => validatePersonalConfig([]), 'not-an-object');
  const d = scratch(); const f = join(d, 'p.json'); writeFileSync(f, '{ not json'); refuses(() => loadStarterPack(f), 'unreadable-or-malformed');
  const g = join(d, 'p2.json'); writeFileSync(g, JSON.stringify({ ...clone(pack), fictional: false, sources: pack.sources.map(s => ({ ...clone(s), fictional: undefined })) })); refuses(() => loadStarterPack(g), 'starter-pack-must-be-fictional');
  const h = join(d, 'p3.json'); writeFileSync(h, JSON.stringify(clone(pack)).replace('sample-reading-only.example', 'news.realpublisher.com')); refuses(() => loadStarterPack(h), 'real-address-in-starter-pack');
});

test('P2-7 Personal configuration loads only through a Personal home; a Public context and a fictional pack are refused', () => {
  const dir = scratch(); const home = join(dir, 'home'); initPersonalHome(home, { harness: true });
  const ctx = createProductContext({ product: 'personal', home });
  const cfg = clone(pack); cfg.fictional = false; for (const s of cfg.sources) delete s.fictional;
  writeFileSync(join(home, 'permissions.json'), JSON.stringify(cfg));
  assert.equal(loadPersonalPermissions(ctx, { path: join(home, 'permissions.json') }).sources.length, 8);
  refuses(() => loadPersonalPermissions(createProductContext({ product: 'public' }), { path: join(home, 'permissions.json') }), 'personal-context-required');
  refuses(() => loadPersonalPermissions(ctx, {}), 'path-required');
  refuses(() => loadPersonalPermissions(null, { path: 'x' }), 'personal-context-required');
  writeFileSync(join(home, 'fict.json'), readFileSync(STARTER_PACK_PATH)); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'fict.json') }), 'fictional-configuration-in-a-personal-home');
  writeFileSync(join(home, 'pub.json'), JSON.stringify({ ...cfg, product: 'public' })); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'pub.json') }), 'wrong-product');
  writeFileSync(join(home, 'bad.json'), '[1,2'); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'bad.json') }), 'unreadable-or-malformed');
  assert.throws(() => loadPersonalPermissions(ctx, { path: join(dir, 'outside.json') }), e => e.code === 'read-outside-home');
  assert.throws(() => loadPersonalPermissions(ctx, { path: join(home, 'missing.json') }), e => e instanceof PermissionRefused || e.code);
});

test('P2-8 Public configuration cannot read Personal configuration, and loading Personal configuration changes nothing Public', () => {
  const pubCtx = createProductContext({ product: 'public' });
  assert.throws(() => loadPublicJson(pubCtx, { path: STARTER_PACK_PATH, route: 'config' }), e => e instanceof InputRefused);
  assert.throws(() => loadPublicJson(pubCtx, { path: 'fixtures/personal/starter-pack.json', route: 'config' }), e => e instanceof InputRefused);
  const files = ['config/sources.json', 'config/holds.json', 'config/source-candidates.json'];
  const before = files.map(sha);
  loadStarterPack(); personalReadiness(pack, { asOf: ASOF }); for (const s of pack.sources) capabilities(s, optsFor(s.id));
  assert.deepEqual(files.map(sha), before);
});

test('P2-9 Public evidence is reusable only where its terms cover the use, and nothing Personal widens Public', () => {
  const s = byId['sample-shared'], pub = pubById['sample-shared'], o = { asOf: ASOF, publicSource: pub };
  assert.equal(purposeState(s, 'read-display', o).via, 'public:sample-shared');
  assert.equal(purposeState(s, 'fetch', o).effective, true);
  assert.equal(purposeState(s, 'excerpt', o).effective, false, 'Public excerpt is pending: not inherited');
  assert.equal(purposeState(s, 'group', o).effective, false);
  assert.equal(purposeState(s, 'store', o).via, 'personal', 'storage comes only from Personal evidence');
  assert.equal(featureStatus(s, 'read-headlines', { asOf: ASOF }).available, false, 'without the Public record supplied, nothing is borrowed');
  // inherited only for purposes the profile names
  const n = clone(s); n.reusePublicEvidence = ['fetch']; assert.equal(purposeState(n, 'read-display', o).effective, false);
  // a Personal prohibition beats reuse
  const p = clone(s); p.permissions['read-display'] = { status: 'not-permitted', basis: 'none', clause: 'x' }; assert.equal(purposeState(p, 'read-display', o).effective, false);
  // Public evidence that is unevidenced does not carry over
  const u = clone(pub); u.evidence = { termsArchive: { status: 'pending' } }; assert.equal(purposeState(s, 'fetch', { asOf: ASOF, publicSource: u }).effective, false);
  // the Public record is only read
  const frozen = JSON.stringify(pub); purposeState(s, 'read-display', o); capabilities(s, o); assert.equal(JSON.stringify(pub), frozen);
});

test('P2-10 per-item view: each source shows and processes only what it may', () => {
  const v = id => viewItem(byId[id].items[0], byId[id], optsFor(id));
  assert.equal(v('sample-prohibited').headline, null); assert.equal(v('sample-prohibited').url, null);
  assert.ok(v('sample-excerpt-friendly').excerpt); assert.equal(v('sample-local-keeper').excerpt, null);
  assert.ok(v('sample-categorise-only').categoryText); assert.equal(v('sample-categorise-only').groupText, null);
  assert.ok(v('sample-grouping-ok').groupText && v('sample-grouping-ok').analysisText);
  assert.equal(v('sample-lapsed').excerpt, null);
  assert.equal(v('sample-reading-only').image, null);
  const g = pack.sources.filter(s => viewItem(s.items[0], s, optsFor(s.id)).groupText).map(s => s.id); assert.deepEqual(g, ['sample-grouping-ok']);
});

const opts0 = { asOf: '2026-10-01', publicRecords: pubById }, optsNow = { asOf: ASOF, publicRecords: pubById };
const fill = (o = opts0) => {
  const st = emptyStore();
  for (const s of pack.sources) for (const it of s.items) {
    admit(st, { ...it, fingerprint: 'fp-' + it.id, group: 'g-' + s.id, category: 'cat', derived: { k: 1 } }, s, o);
  }
  return st;
};

test('P2-11 retention: a transient-only source is never written to a snapshot, search index or news-state file', () => {
  const st = fill(); const ids = [...new Set(st.items.map(i => i.source))];
  for (const t of ['sample-reading-only', 'sample-categorise-only', 'sample-prohibited']) assert.ok(!ids.includes(t), `${t} must not be stored`);
  assert.deepEqual(st.searchIndex.filter(e => ['sample-reading-only', 'sample-categorise-only'].includes(e.source)), []);
  assert.deepEqual(admit(emptyStore(), byId['sample-categorise-only'].items[0], byId['sample-categorise-only'], optsNow), { stored: false, reason: 'transient-only' });
  refuses(() => guardPersist('snapshot', ['sample-categorise-only'], sources, optsNow), 'not-permitted-for-persistent-storage');
  refuses(() => guardPersist('search-index', ['sample-prohibited'], sources, optsNow), 'not-permitted-for-persistent-storage');
  refuses(() => guardPersist('news-state', ['unknown-source'], sources, optsNow), 'not-permitted-for-persistent-storage');
  const bad = emptyStore(); bad.items.push({ id: 'smuggled', source: 'sample-reading-only' });
  refuses(() => writeSnapshot(bad, sources, optsNow, 't'), 'not-permitted-for-persistent-storage');
});

test('P2-12 retention: stored data is only what each permission allows', () => {
  const st = fill(); const rec = id => st.items.find(i => i.id === id);
  assert.ok(rec('sample-local-keeper-1').headline); assert.equal(rec('sample-local-keeper-1').excerpt, null); assert.equal(rec('sample-local-keeper-1').fingerprint, null); assert.equal(rec('sample-local-keeper-1').category, null);
  assert.ok(rec('sample-excerpt-friendly-1').excerpt);
  assert.ok(rec('sample-grouping-ok-1').fingerprint && rec('sample-grouping-ok-1').category && rec('sample-grouping-ok-1').derived);
  assert.ok(st.searchIndex.every(e => st.items.some(i => i.id === e.id)));
});

test('P2-13 withdrawal and expiry sweep text, indexes, derived data, snapshots, news state and bookmark wording', () => {
  const st = fill(); const snap = writeSnapshot(st, sources, opts0, 'a');
  assert.ok(snap.itemIds.length > 0);
  bookmark(st, byId['sample-local-keeper'].items[0], byId['sample-local-keeper'], { note: 'my note', tags: ['x'] }, opts0);
  bookmark(st, byId['sample-categorise-only'].items[0], byId['sample-categorise-only'], { note: 'kept', tags: [] }, opts0);
  assert.ok(st.bookmarks[0].headline); assert.equal(st.bookmarks[1].headline, null, 'a transient-only source keeps no publisher wording in a bookmark');
  // sample-lapsed: store withdrawn 2026-11-01, excerpt expired 2026-11-15 -> everything of it goes at the as-of date
  const rep = sweep(st, sources, optsNow);
  assert.ok(!st.items.some(i => i.source === 'sample-lapsed'));
  assert.ok(!st.searchIndex.some(e => e.source === 'sample-lapsed'));
  assert.ok(!st.snapshots.at(-1).itemIds.some(id => id.startsWith('sample-lapsed')));
  assert.ok(!st.newsState.itemIds.some(id => id.startsWith('sample-lapsed')));
  assert.ok(rep.removedItems >= 2 && rep.removedIndexEntries >= 2);
});

test('P2-14 withdrawing one purpose removes only what depends on it', () => {
  const st = fill(opts0);
  const lose = (id, purposes) => ({ ...sources, [id]: withdraw(sources[id], purposes, '2026-11-30') });
  let r = sweep(st, lose('sample-excerpt-friendly', ['excerpt']), optsNow);
  assert.equal(r.removedExcerpts, 2); assert.ok(st.items.some(i => i.source === 'sample-excerpt-friendly' && i.headline && !i.excerpt));
  r = sweep(st, lose('sample-grouping-ok', ['group']), optsNow);
  assert.ok(st.items.filter(i => i.source === 'sample-grouping-ok').every(i => !i.fingerprint && !i.group && i.category && i.derived));
  r = sweep(st, lose('sample-grouping-ok', ['categorise', 'analyse']), optsNow);
  assert.ok(st.items.filter(i => i.source === 'sample-grouping-ok').every(i => !i.category && !i.derived && i.headline));
  r = sweep(st, lose('sample-local-keeper', ['read-display']), optsNow);
  assert.ok(!st.items.some(i => i.source === 'sample-local-keeper'));
  const original = sources['sample-local-keeper']; assert.equal(original.permissions['read-display'].withdrawnAt, undefined, 'withdraw does not edit the source it was given');
});

test('P2-15 deletion on request; a bookmark keeps the person\'s own URL and note unless they ask otherwise', () => {
  const st = fill(); bookmark(st, byId['sample-local-keeper'].items[0], byId['sample-local-keeper'], { note: 'n', tags: ['t'] }, opts0);
  deleteSource(st, 'sample-local-keeper');
  assert.ok(!st.items.some(i => i.source === 'sample-local-keeper') && !st.searchIndex.some(e => e.source === 'sample-local-keeper'));
  assert.equal(st.bookmarks.length, 1); assert.equal(st.bookmarks[0].headline, null); assert.equal(st.bookmarks[0].note, 'n'); assert.ok(st.bookmarks[0].url);
  deleteSource(st, 'sample-local-keeper', { includeBookmarks: true }); assert.equal(st.bookmarks.length, 0);
});

test('P2-16 the readiness report: separate figures, fictional sources never counted as real, no Public gate', () => {
  const r = personalReadiness(pack, { asOf: ASOF });
  assert.equal(r.real.sourceCount, 0);
  for (const [k, v] of Object.entries(r.real)) if (k !== 'sourceCount') assert.deepEqual(v, [], k);
  const f = r.fictional_sources_shown_for_demonstration_only;
  assert.equal(f.sourceCount, 8);
  assert.deepEqual(f.excerpts, ['sample-excerpt-friendly']); assert.deepEqual(f.grouping, ['sample-grouping-ok']); assert.deepEqual(f.images, []);
  assert.deepEqual(f.categorisation, ['sample-categorise-only', 'sample-grouping-ok']);
  assert.ok(f.assessedForBasicReading.includes('sample-prohibited') && !f.basicReading.includes('sample-prohibited'));
  assert.ok(r.pendingProhibitedOrLapsedPurposes.find(x => x.source === 'sample-lapsed').purposes.store === 'withdrawn');
  assert.ok(r.coverageGaps.purposesWithNoRealSource.includes('basicReading'));
  assert.match(r.gate, /does not apply to Personal/); assert.match(r.operationalActivity, /not verified/);
  assert.ok(!JSON.stringify(r).includes('five-independent') || /does not apply/.test(r.gate));
  const text = renderReadiness(r); assert.match(text, /never counted as real ready publishers/);
  // a configuration that is not fictional puts its sources under "real"
  const live = clone(pack); live.fictional = false; for (const s of live.sources) s.fictional = false;
  assert.equal(personalReadiness(live, { asOf: ASOF }).real.sourceCount, 8);
});

test('P2-17 the starter pack is fictional, labelled and carries no real source or address', () => {
  const text = readFileSync(STARTER_PACK_PATH, 'utf8');
  assert.ok(pack.fictional && pack.sources.every(s => s.fictional));
  for (const m of text.match(/https?:\/\/[^\s"']+/g) || []) assert.match(m, /\.example(\/|$)/);
  for (const s of pack.sources) for (const i of s.items) assert.match(i.title, /^Sample: /);
  for (const real of ['bbc', 'reuters', 'guardian', 'rusi', 'nasa', 'ons.gov', 'mongabay', 'flightglobal', 'arstechnica']) assert.ok(!text.toLowerCase().includes(real), real);
  assert.ok(!/@/.test(text), 'no email address');
});

test('P2-18 the readiness script reads only the starter pack and exits non-zero without it', async () => {
  const { spawnSync } = await import('node:child_process');
  const ok = spawnSync(process.execPath, ['scripts/personal-readiness.mjs', '--starter-pack', '--json'], { encoding: 'utf8' });
  assert.equal(ok.status, 0); assert.equal(JSON.parse(ok.stdout).fictional, true);
  const no = spawnSync(process.execPath, ['scripts/personal-readiness.mjs'], { encoding: 'utf8' });
  assert.equal(no.status, 2);
});
