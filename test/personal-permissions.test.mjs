// P2: Personal purpose-specific permissions. Fictional starter pack and temporary homes only; no real source, feed, headline or person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { PURPOSES, FEATURES, purposeState, featureStatus, capabilities, viewItem, retentionDays, PermissionRefused } from '../src/personal/permissions.mjs';
import { loadStarterPack, loadPersonalPermissions, validatePersonalConfig, STARTER_PACK_PATH } from '../src/personal/config.mjs';
import { emptyStore, admit, writeSnapshot, bookmark, sweep, deleteSource, withdraw, guardPersist, addGroup, recordProblems, RETENTION_RULES } from '../src/personal/retention.mjs';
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
  const sparse = { id: 'x-sparse', fictional: true, permissions: { 'read-display': byId['sample-local-keeper'].permissions['read-display'] }, evidence: byId['sample-local-keeper'].evidence };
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
  bad(c => { c.sources[0].reusePublicEvidence = [{ ...pack.sources[6].reusePublicEvidence[0] }]; }, 'reuse-without-a-public-record');
  bad(c => { c.sources[6].reusePublicEvidence = [{ ...pack.sources[6].reusePublicEvidence[0], purpose: 'store' }]; }, 'purpose-cannot-reuse-public-evidence');
  bad(c => { c.sources[6].sharedWithPublic = 'no-such-record'; }, 'reuse-names-a-different-public-record');
  bad(c => { c.sources[0].fictional = false; }, 'fictional-config-has-a-non-fictional-source');
  bad(c => { c.extra = 1; }, 'unexpected-field');
  refuses(() => validatePersonalConfig(null), 'not-an-object');
  refuses(() => validatePersonalConfig([]), 'not-an-object');
  const d = scratch(); const f = join(d, 'p.json'); writeFileSync(f, '{ not json'); refuses(() => loadStarterPack(f), 'unreadable-or-malformed');
  const g = join(d, 'p2.json'); writeFileSync(g, JSON.stringify(liveConfigFor('c'.repeat(24)))); refuses(() => loadStarterPack(g), 'starter-pack-must-be-fictional');
  const h = join(d, 'p3.json'); writeFileSync(h, JSON.stringify(clone(pack)).replace('sample-reading-only.example', 'news.realpublisher.com')); refuses(() => loadStarterPack(h), 'real-address-in-starter-pack');
});

const liveConfig = homeId => {
  const c = clone(pack); c.fictional = false; c.homeId = homeId; delete c.publicRecords;
  for (const x of c.sources) { delete x.fictional; delete x.items; delete x.case; delete x.sharedWithPublic; delete x.reusePublicEvidence; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: `https://terms.example/${x.id}`, retrievedAt: '2026-10-01' } }; x.scope = { ...(x.scope || {}), itemRestrictions: { mode: 'none-declared', basis: 'fictional test declaration: the feed carries only the publisher\'s own items' } }; }
  return c;
};
test('P2-7 Personal configuration loads only through a Personal home bound to it; a Public context and a fictional pack are refused', () => {
  const dir = scratch(); const home = join(dir, 'home'); initPersonalHome(home, { harness: true });
  const ctx = createProductContext({ product: 'personal', home });
  const cfg = liveConfig(ctx.homeId);
  writeFileSync(join(home, 'permissions.json'), JSON.stringify(cfg));
  assert.equal(loadPersonalPermissions(ctx, { path: join(home, 'permissions.json') }).sources.length, 8);
  refuses(() => loadPersonalPermissions(createProductContext({ product: 'public' }), { path: join(home, 'permissions.json') }), 'personal-context-required');
  refuses(() => loadPersonalPermissions(ctx, {}), 'path-required');
  refuses(() => loadPersonalPermissions(null, { path: 'x' }), 'personal-context-required');
  writeFileSync(join(home, 'fict.json'), readFileSync(STARTER_PACK_PATH)); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'fict.json') }), 'fictional-configuration-in-a-personal-home');
  writeFileSync(join(home, 'pub.json'), JSON.stringify({ ...cfg, product: 'public' })); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'pub.json') }), 'wrong-product');
  writeFileSync(join(home, 'other.json'), JSON.stringify({ ...cfg, homeId: 'f'.repeat(24) })); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'other.json') }), 'configuration-belongs-to-another-home');
  const nohome = clone(cfg); delete nohome.homeId; writeFileSync(join(home, 'nohome.json'), JSON.stringify(nohome)); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'nohome.json') }), 'home-binding-required');
  writeFileSync(join(home, 'bad.json'), '[1,2'); refuses(() => loadPersonalPermissions(ctx, { path: join(home, 'bad.json') }), 'unreadable-or-malformed');
  assert.throws(() => loadPersonalPermissions(ctx, { path: join(dir, 'outside.json') }), e => e.code === 'read-outside-home');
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

const reuseOf = (over = {}) => ({ ...byId['sample-shared'].reusePublicEvidence[0], ...over });
const sharedWith = (reuse, pubOver = {}, srcOver = {}) => {
  const s = { ...clone(byId['sample-shared']), ...srcOver, reusePublicEvidence: reuse }; const p = { ...clone(pubById['sample-shared']), ...pubOver };
  return [s, { asOf: ASOF, publicSource: p }];
};

test('P2-9 Public evidence is reusable only through an explicit Personal assessment of the clause, and nothing Personal widens Public', () => {
  const s = byId['sample-shared'], pub = pubById['sample-shared'], o = { asOf: ASOF, publicSource: pub };
  assert.equal(purposeState(s, 'read-display', o).via, 'public:sample-shared');
  assert.equal(purposeState(s, 'fetch', o).effective, true);
  assert.equal(purposeState(s, 'excerpt', o).effective, false, 'Public excerpt is pending and no assessment names it');
  assert.equal(purposeState(s, 'group', o).effective, false);
  assert.equal(purposeState(s, 'store', o).via, 'personal', 'storage comes only from Personal evidence');
  assert.equal(featureStatus(s, 'read-headlines', { asOf: ASOF }).available, false, 'without the Public record supplied, nothing is borrowed');
  // a bare Public right with no Personal assessment grants nothing
  const [bare, ob] = sharedWith([]); assert.equal(purposeState(bare, 'read-display', ob).effective, false);
  const no = (reuse, pubOver, srcOver, why, purpose = 'read-display') => { const [x, ox] = sharedWith(reuse, pubOver, srcOver); const st = purposeState(x, purpose, ox); assert.equal(st.effective, false, why); assert.equal(st.reason, why); };
  no([reuseOf({ publicRecord: 'someone-else' })], {}, {}, 'public-record-mismatch');
  no([reuseOf()], { id: 'unrelated-record' }, {}, 'public-record-mismatch');                        // unrelated Public evidence supplied for this source
  no([reuseOf({ scopeResolved: false })], {}, {}, 'public-reuse-scope-unresolved');
  no([reuseOf({ clause: '' })], {}, {}, 'public-reuse-assessment-incomplete');
  no([reuseOf({ conditions: undefined })], {}, {}, 'public-reuse-assessment-incomplete');
  no([reuseOf({ reviewedAt: '2027-01-01' })], {}, {}, 'public-reuse-assessment-dated-in-the-future');
  no([reuseOf({ reviewedAt: 'last week' })], {}, {}, 'public-reuse-assessment-incomplete');
  const held = clone(pubById['sample-shared']); held.heldRights = ['headline'];
  no([reuseOf()], { heldRights: ['headline'] }, {}, 'public-right-held');
  no([reuseOf()], { rights: { ...pub.rights, headline: { ...pub.rights.headline, withdrawnAt: '2026-11-01' } } }, {}, 'public-right-withdrawn');
  no([reuseOf()], { rights: { ...pub.rights, headline: { ...pub.rights.headline, expiresAt: '2026-11-01' } } }, {}, 'public-right-expired');
  no([reuseOf()], { evidence: { termsArchive: { status: 'pending' } } }, {}, 'public-right-unevidenced');
  no([reuseOf()], { rights: { ...pub.rights, headline: { status: 'pending', basis: 'none' } } }, {}, 'public-right-not-confirmed');
  no([reuseOf()], {}, { fictional: false }, 'fictional-evidence-cannot-establish-a-real-permission');
  // a Personal prohibition cannot be bypassed through inheritance
  const prohibited = { ...clone(s), permissions: { ...s.permissions, 'read-display': { status: 'not-permitted', basis: 'none', clause: 'x' } } };
  assert.equal(purposeState(prohibited, 'read-display', o).reason, 'not-permitted');
  // the Public record is only read
  const frozen = JSON.stringify(pub); purposeState(s, 'read-display', o); capabilities(s, o); assert.equal(JSON.stringify(pub), frozen);
});

test('P2-10 dates: malformed, impossible and future review dates are refused; boundaries are exact', () => {
  const bad = (mut, code) => { const c = clone(pack); mut(c); refuses(() => validatePersonalConfig(c, { today: '2026-12-05' }), code); };
  bad(c => { c.sources[0].permissions['read-display'].reviewedAt = '2026-12-06'; }, 'review-date-missing-malformed-or-in-the-future');
  bad(c => { c.sources[0].permissions['read-display'].reviewedAt = '2026-02-30'; }, 'review-date-missing-malformed-or-in-the-future');
  bad(c => { delete c.sources[0].permissions['read-display'].reviewedAt; }, 'review-date-missing-malformed-or-in-the-future');
  bad(c => { c.sources[6].reusePublicEvidence[0].reviewedAt = '2027-01-01'; }, 'review-date-missing-malformed-or-in-the-future');
  bad(c => { c.sources[5].permissions.excerpt.expiresAt = '15/11/2026'; }, 'bad-date');
  refuses(() => validatePersonalConfig(clone(pack), { today: 'tomorrow' }), 'as-of-date-required');
  refuses(() => purposeState(byId['sample-lapsed'], 'store', { asOf: '2026-02-30' }), 'as-of-date-required');
  const s = clone(byId['sample-local-keeper']); s.permissions['read-display'].reviewedAt = '2026-12-03';
  assert.equal(purposeState(s, 'read-display', { asOf: '2026-12-02' }).effective, false, 'a review dated after the as-of date is not evidence yet');
  assert.equal(purposeState(s, 'read-display', { asOf: '2026-12-03' }).effective, true);
  assert.equal(purposeState(byId['sample-lapsed'], 'store', { asOf: '2026-11-01' }).reason, 'withdrawn', 'withdrawal takes effect on its date');
});

test('P2-11 evidence structure: a live source needs a real archive or granted permission; fictional evidence cannot back a live one', () => {
  const live = liveConfigFor('a'.repeat(24));
  assert.doesNotThrow(() => validatePersonalConfig(live, { today: '2026-12-05' }));
  const bad = (mut, code) => { const c = clone(live); mut(c); refuses(() => validatePersonalConfig(c, { today: '2026-12-05' }), code); };
  bad(c => { c.sources[0].evidence.termsArchive.sha256 = 'short'; }, 'archived-terms-need-hash-address-and-date');
  bad(c => { c.sources[0].evidence.termsArchive.url = 'http://x.example'; }, 'archived-terms-need-hash-address-and-date');
  bad(c => { c.sources[0].evidence.termsArchive.retrievedAt = '2027-01-01'; }, 'archived-terms-need-hash-address-and-date');
  bad(c => { c.sources[0].evidence.fictional = true; }, 'fictional-evidence-cannot-establish-a-real-permission');
  bad(c => { c.sources[0].evidence.writtenPermission = { status: 'granted' }; }, 'granted-permission-needs-a-reference');
  bad(c => { c.publicRecords = [{ id: 'sample-shared', fictional: true }]; }, 'fictional-evidence-cannot-establish-a-real-permission');
  bad(c => { c.publicRecords = [{ id: 'real-one', fictional: false }]; }, 'real-public-record-needs-a-reviewed-evidence-reference');
  // the schema accepts a real reviewed reference (none are added now)
  const ok = clone(live); ok.publicRecords = [{ id: 'real-one', fictional: false, evidenceRef: 'terms-real-one', reviewedAt: '2026-11-01' }];
  assert.doesNotThrow(() => validatePersonalConfig(ok, { today: '2026-12-05' }));
  // a fictional config must use fictional evidence
  const f = clone(pack); delete f.sources[0].evidence.fictional; refuses(() => validatePersonalConfig(f, { today: '2026-12-05' }), 'fictional-config-needs-fictional-evidence');
  const fakeLive = clone(byId['sample-local-keeper']); fakeLive.fictional = false;
  assert.equal(purposeState(fakeLive, 'store', { asOf: ASOF }).reason, 'fictional-evidence-cannot-establish-a-real-permission');
});
function liveConfigFor(homeId) {
  const c = clone(pack); c.fictional = false; c.homeId = homeId; delete c.publicRecords;
  for (const x of c.sources) { delete x.fictional; delete x.items; delete x.case; delete x.sharedWithPublic; delete x.reusePublicEvidence; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: `https://terms.example/${x.id}`, retrievedAt: '2026-10-01' } }; x.scope = { ...(x.scope || {}), itemRestrictions: { mode: 'none-declared', basis: 'fictional test declaration: the feed carries only the publisher\'s own items' } }; }
  return c;
}

test('P2-12 scope and limits: retention limit, excerpt limit, text scope; no images in V1', () => {
  const o = { asOf: ASOF };
  const noLimit = clone(byId['sample-local-keeper']); delete noLimit.scope.maxRetentionDays;
  assert.equal(purposeState(noLimit, 'store', o).reason, 'retention-limit-required', 'a confirmed store purpose never implies indefinite retention');
  const dflt = clone(noLimit); dflt.scope.defaultRetentionPermitted = true; assert.equal(purposeState(dflt, 'store', o).effective, true); assert.equal(retentionDays(dflt), 14);
  assert.equal(retentionDays(byId['sample-local-keeper']), 7, 'a shorter source limit narrows the default');
  assert.equal(retentionDays(byId['sample-grouping-ok']), 14, 'a longer source limit never exceeds the project default');
  const noExc = clone(byId['sample-excerpt-friendly']); delete noExc.scope.maxExcerptChars; assert.equal(purposeState(noExc, 'excerpt', o).reason, 'excerpt-limit-required');
  const long = { ...byId['sample-excerpt-friendly'].items[0], summary: 'word '.repeat(60) };
  const v = viewItem(long, byId['sample-excerpt-friendly'], o); assert.ok(v.excerpt.length <= 60);
  // headline-only analysis never receives the summary
  const it = byId['sample-grouping-ok'].items[0];
  assert.equal(viewItem(it, byId['sample-grouping-ok'], o).analysisText, it.title);
  const both = clone(byId['sample-grouping-ok']); both.scope.analysisText = 'headline-summary';
  assert.ok(viewItem(it, both, o).analysisText.includes(it.summary));
  // no image feature exists in V1 even when the purpose is confirmed
  const img = clone(byId['sample-grouping-ok']); img.permissions.images = { ...img.permissions.analyse };
  assert.equal(featureStatus(img, 'show-images', o).available, false); assert.equal(viewItem(it, img, o).image, null);
});

const optsAt = asOf => ({ asOf, publicRecords: pubById });
const fillAt = o => {
  const st = emptyStore();
  for (const s of pack.sources) for (const it of s.items) admit(st, { ...it, fingerprint: 'fp-' + it.id, category: 'cat', derived: { k: 1 } }, s, o);
  return st;
};
const optsFill = optsAt('2026-11-29'), optsNow = optsAt(ASOF);

test('P2-13 a transient-only source is never written to a snapshot, search index or news-state file; unknown kinds are refused', () => {
  const st = fillAt(optsFill); const ids = [...new Set(st.items.map(i => i.source))];
  for (const t of ['sample-reading-only', 'sample-categorise-only', 'sample-prohibited', 'sample-lapsed']) assert.ok(!ids.includes(t), `${t} must not be stored`);
  assert.deepEqual(admit(emptyStore(), byId['sample-categorise-only'].items[0], byId['sample-categorise-only'], optsNow), { stored: false, reason: 'transient-only' });
  const smuggled = { id: 'x', source: 'sample-reading-only', url: 'https://sample-reading-only.example/x', headline: 'Sample: x', storedAt: ASOF, expiresAt: ASOF };
  refuses(() => guardPersist('snapshot', [smuggled], sources, optsNow), 'not-permitted-for-persistent-storage');
  refuses(() => guardPersist('item', [{ ...smuggled, source: 'unknown' }], sources, optsNow), 'not-permitted-for-persistent-storage');
  refuses(() => guardPersist('cache-of-everything', [], sources, optsNow), 'unknown-artefact-kind');
  refuses(() => guardPersist('snapshot', [], sources, {}), 'as-of-date-required');
  const bad = emptyStore(); bad.items.push(smuggled); refuses(() => writeSnapshot(bad, sources, optsNow, 't'), 'not-permitted-for-persistent-storage');
});

test('P2-14 content-aware persistence: permission to store headlines does not allow anything else', () => {
  const s = byId['sample-local-keeper'], it = s.items[0], o = optsAt('2026-11-29');
  const base = { id: it.id, source: s.id, url: it.url, headline: it.title, excerpt: null, fingerprint: null, category: null, derived: null, group: null, storedAt: '2026-11-29', expiresAt: '2026-12-06' };
  assert.deepEqual(recordProblems(base, s, o), []);
  const p = over => recordProblems({ ...base, ...over }, s, o);
  assert.ok(p({ excerpt: 'Sample excerpt' }).includes('excerpt-not-permitted'));
  assert.ok(p({ fingerprint: 'fp' }).includes('group-data-not-permitted') && p({ group: 'g1' }).includes('group-data-not-permitted'));
  assert.ok(p({ category: 'c' }).includes('category-not-permitted'));
  assert.ok(p({ derived: { a: 1 } }).includes('analysis-not-permitted'));
  assert.ok(p({ secretNote: 'x' }).includes('unknown-field:secretNote'));
  assert.ok(p({ expiresAt: '2026-12-20' }).includes('beyond-the-retention-limit'), '7-day source limit');
  assert.ok(p({ storedAt: undefined }).includes('retention-dates-missing'));
  assert.ok(recordProblems(base, s, optsAt('2026-12-07')).includes('past-retention'));
  assert.deepEqual(recordProblems(base, s, optsAt('2026-12-06')), [], 'still retained on the last day');
  assert.ok(recordProblems({ ...base, storedAt: '2026-12-05' }, s, o).includes('stored-in-the-future'));
  // excerpt over the limit is refused even where excerpts are permitted
  const e = byId['sample-excerpt-friendly']; const er = { id: 'e', source: e.id, url: e.items[0].url, headline: 'Sample: e', excerpt: 'x'.repeat(61), storedAt: '2026-11-29', expiresAt: '2026-12-13' };
  assert.ok(recordProblems(er, e, o).includes('excerpt-over-limit'));
  // a persisted payload with prohibited fields is refused as a whole, and a search entry cannot carry terms beyond the stored headline
  const st = fillAt(optsFill); st.items.find(i => i.id === 'sample-local-keeper-1').excerpt = 'smuggled';
  refuses(() => writeSnapshot(st, sources, optsFill, 't'), 'not-permitted-for-persistent-storage');
  const st2 = fillAt(optsFill); st2.searchIndex.find(e2 => e2.id === 'sample-local-keeper-1').terms.push('secret');
  refuses(() => guardPersist('search-index', st2.searchIndex, sources, optsFill, st2), 'not-permitted-for-persistent-storage');
  const st3 = fillAt(optsFill); assert.ok(writeSnapshot(st3, sources, optsFill, 't').itemIds.length > 0);
});

test('P2-15 retention period, withdrawal and expiry sweep text, indexes, derived data, snapshots, news state and bookmark wording', () => {
  const st = fillAt(optsFill); writeSnapshot(st, sources, optsFill, 'a');
  const k = byId['sample-local-keeper'];
  bookmark(st, { ...k.items[0], source: k.id }, sources, { note: 'my note', tags: ['x'] }, optsFill);
  bookmark(st, { ...byId['sample-categorise-only'].items[0], source: 'sample-categorise-only' }, sources, { note: 'kept' }, optsFill);
  assert.ok(st.bookmarks[0].headline); assert.equal(st.bookmarks[1].headline, null, 'a transient-only source keeps no publisher wording in a bookmark');
  const before = st.items.length;
  // inside the retention period nothing is removed
  assert.equal(sweep(st, sources, optsAt('2026-12-02')).removedItems, 0); assert.equal(st.items.length, before);
  // past the retention period (7 days for the local keeper) its material goes everywhere, and the wording leaves the bookmark
  const rep = sweep(st, sources, optsAt('2026-12-07'));
  assert.ok(rep.removedPastRetention > 0);
  assert.ok(!st.items.some(i => i.source === 'sample-local-keeper'));
  assert.ok(!st.searchIndex.some(e => e.source === 'sample-local-keeper'));
  assert.ok(!st.snapshots.at(-1).itemIds.some(id => id.startsWith('sample-local-keeper')) && !st.newsState.itemIds.some(id => id.startsWith('sample-local-keeper')));
  assert.equal(st.bookmarks[0].headline, null); assert.equal(st.bookmarks[0].note, 'my note'); assert.ok(st.bookmarks[0].url);
  assert.ok(st.items.some(i => i.source === 'sample-grouping-ok'), 'a source with a longer limit is still inside its period');
});

test('P2-16 withdrawing one purpose removes only what depends on it', () => {
  const st = fillAt(optsFill); const lose = (id, purposes) => ({ ...sources, [id]: withdraw(sources[id], purposes, '2026-11-30') });
  let r = sweep(st, lose('sample-excerpt-friendly', ['excerpt']), optsNow);
  assert.equal(r.removedExcerpts, 2); assert.ok(st.items.some(i => i.source === 'sample-excerpt-friendly' && i.headline && !i.excerpt));
  sweep(st, lose('sample-grouping-ok', ['group']), optsNow);
  assert.ok(st.items.filter(i => i.source === 'sample-grouping-ok').every(i => !i.fingerprint && !i.group && i.category && i.derived));
  sweep(st, lose('sample-grouping-ok', ['categorise', 'analyse']), optsNow);
  assert.ok(st.items.filter(i => i.source === 'sample-grouping-ok').every(i => !i.category && !i.derived && i.headline));
  sweep(st, lose('sample-local-keeper', ['read-display']), optsNow);
  assert.ok(!st.items.some(i => i.source === 'sample-local-keeper'));
  assert.equal(sources['sample-local-keeper'].permissions['read-display'].withdrawnAt, undefined, 'withdraw does not edit the source it was given');
  refuses(() => withdraw(sources['sample-local-keeper'], ['store'], 'soon'), 'as-of-date-required');
});

test('P2-17 mixed-source derived data is recomputed or removed when one contributing permission is withdrawn', () => {
  const two = ['sample-grouping-ok', 'sample-excerpt-friendly'];
  const g = { ...clone(byId['sample-excerpt-friendly']), permissions: { ...byId['sample-excerpt-friendly'].permissions, group: { ...byId['sample-grouping-ok'].permissions.group } } };   // a second source that may group
  const S = { ...sources, 'sample-excerpt-friendly': g };
  const st = emptyStore();
  for (const id of two) for (const it of S[id].items) admit(st, it, S[id], optsFill);
  addGroup(st, 'g1', ['sample-grouping-ok-1', 'sample-excerpt-friendly-1', 'sample-excerpt-friendly-2'], S, optsFill);
  refuses(() => addGroup(st, 'g2', ['sample-grouping-ok-1', 'sample-local-keeper-1'], S, optsFill), 'group-needs-two-stored-items');
  const stk = fillAt(optsFill); refuses(() => addGroup(stk, 'g3', ['sample-grouping-ok-1', 'sample-local-keeper-1'], S, optsFill), 'group-not-permitted-for-every-contributing-source');
  assert.equal(st.groups[0].members.length, 3);
  const rep = sweep(st, { ...S, 'sample-excerpt-friendly': withdraw(g, ['group'], '2026-11-30') }, optsNow);
  assert.equal(st.groups.length, 0, 'fewer than two permitted members dissolves the group'); assert.equal(rep.removedGroups, 1);
  assert.ok(st.items.every(i => i.group === null && (i.fingerprint === null || i.source === 'sample-grouping-ok')));
  // with three sources, one withdrawal drops that source's members and the group is recomputed from the rest
  const h = { ...clone(byId['sample-local-keeper']), permissions: { ...byId['sample-local-keeper'].permissions, transient: { ...byId['sample-grouping-ok'].permissions.transient }, group: { ...byId['sample-grouping-ok'].permissions.group } } };
  const S3 = { ...S, 'sample-local-keeper': h }; const st3 = emptyStore();
  for (const id of ['sample-grouping-ok', 'sample-excerpt-friendly', 'sample-local-keeper']) admit(st3, S3[id].items[0], S3[id], optsFill);
  addGroup(st3, 'g9', st3.items.map(i => i.id), S3, optsFill);
  sweep(st3, { ...S3, 'sample-local-keeper': withdraw(h, ['group'], '2026-11-30') }, optsNow);
  assert.deepEqual(st3.groups[0].members.sort(), ['sample-excerpt-friendly-1', 'sample-grouping-ok-1']);
  assert.equal(st3.items.find(i => i.id === 'sample-local-keeper-1').group, null);
});

test('P2-18 bookmarks take their source from the item\'s provenance; inconsistent claims and foreign URLs are refused', () => {
  const st = emptyStore(), k = byId['sample-local-keeper'], it = { ...k.items[0], source: k.id };
  assert.equal(bookmark(st, it, sources, { note: 'n' }, optsFill).source, 'sample-local-keeper');
  refuses(() => bookmark(st, it, sources, { claimedSource: 'sample-grouping-ok' }, optsFill), 'bookmark-source-inconsistent');
  refuses(() => bookmark(st, { ...it, source: 'no-such-source' }, sources, {}, optsFill), 'bookmark-source-unknown');
  refuses(() => bookmark(st, { ...it, url: 'https://elsewhere.example/a' }, sources, {}, optsFill), 'bookmark-url-outside-the-source');
  refuses(() => bookmark(st, { ...it, url: 'not a url' }, sources, {}, optsFill), 'bookmark-url-invalid');
  refuses(() => bookmark(st, { ...it, source: undefined }, sources, {}, optsFill), 'bookmark-source-unknown');
});

test('P2-19 deletion on request covers items, index, snapshots, groups; a bookmark keeps the person\'s own URL and note unless they ask otherwise', () => {
  const st = fillAt(optsFill); writeSnapshot(st, sources, optsFill, 't'); const k = byId['sample-local-keeper'];
  bookmark(st, { ...k.items[0], source: k.id }, sources, { note: 'n', tags: ['t'] }, optsFill);
  deleteSource(st, 'sample-local-keeper');
  assert.ok(!st.items.some(i => i.source === 'sample-local-keeper') && !st.searchIndex.some(e => e.source === 'sample-local-keeper'));
  assert.ok(!st.snapshots[0].itemIds.some(id => id.startsWith('sample-local-keeper')));
  assert.equal(st.bookmarks.length, 1); assert.equal(st.bookmarks[0].headline, null); assert.equal(st.bookmarks[0].note, 'n'); assert.ok(st.bookmarks[0].url);
  deleteSource(st, 'sample-local-keeper', { includeBookmarks: true }); assert.equal(st.bookmarks.length, 0);
});

test('P2-20 the readiness report: separate figures, fictional sources never counted as real, no Public gate', () => {
  const r = personalReadiness(pack, { asOf: ASOF });
  assert.equal(r.real.sourceCount, 0);
  for (const [k, v] of Object.entries(r.real)) if (k !== 'sourceCount') assert.deepEqual(v, [], k);
  const f = r.fictional_sources_shown_for_demonstration_only;
  assert.equal(f.sourceCount, 8);
  assert.deepEqual(f.excerpts, ['sample-excerpt-friendly']); assert.deepEqual(f.grouping, ['sample-grouping-ok']); assert.deepEqual(f.images, [], 'no image is fetched in V1');
  assert.deepEqual(f.categorisation, ['sample-categorise-only', 'sample-grouping-ok']);
  assert.ok(f.assessedForBasicReading.includes('sample-prohibited') && !f.basicReading.includes('sample-prohibited'));
  assert.equal(r.pendingProhibitedOrLapsedPurposes.find(x => x.source === 'sample-lapsed').purposes.store, 'withdrawn');
  assert.ok(r.coverageGaps.purposesWithNoRealSource.includes('basicReading'));
  assert.match(r.gate, /does not apply to Personal/); assert.match(r.operationalActivity, /not verified/);
  assert.match(renderReadiness(r), /never counted as real ready publishers/);
  const live = personalReadiness(liveConfigFor('b'.repeat(24)), { asOf: ASOF });
  assert.equal(live.real.sourceCount, 8);
});

test('P2-21 Public files unchanged and the Public intake refuses the starter pack', () => {
  const pubCtx = createProductContext({ product: 'public' });
  assert.throws(() => loadPublicJson(pubCtx, { path: STARTER_PACK_PATH, route: 'config' }), e => e instanceof InputRefused);
  const files = ['config/sources.json', 'config/holds.json', 'config/source-candidates.json']; const before = files.map(sha);
  loadStarterPack(); personalReadiness(pack, { asOf: ASOF }); for (const s of pack.sources) capabilities(s, optsFor(s.id));
  assert.deepEqual(files.map(sha), before);
});

test('P2-22 the starter pack is fictional, labelled and carries no real source or address; the script reads only it', async () => {
  const text = readFileSync(STARTER_PACK_PATH, 'utf8');
  assert.ok(pack.fictional && pack.sources.every(s => s.fictional));
  for (const m of text.match(/https?:\/\/[^\s"']+/g) || []) assert.match(m, /\.example(\/|$)/);
  for (const s of pack.sources) for (const i of s.items) assert.match(i.title, /^Sample: /);
  for (const real of ['bbc', 'reuters', 'guardian', 'rusi', 'nasa', 'ons.gov', 'mongabay', 'flightglobal', 'arstechnica']) assert.ok(!text.toLowerCase().includes(real), real);
  assert.ok(!/@/.test(text));
  const { spawnSync } = await import('node:child_process');
  const ok = spawnSync(process.execPath, ['scripts/personal-readiness.mjs', '--starter-pack', '--json'], { encoding: 'utf8' });
  assert.equal(ok.status, 0); assert.equal(JSON.parse(ok.stdout).fictional, true);
  assert.equal(spawnSync(process.execPath, ['scripts/personal-readiness.mjs'], { encoding: 'utf8' }).status, 2);
});
