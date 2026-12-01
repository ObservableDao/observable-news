// M2A step A4, corrective follow-up: restricted material must not influence ANY later decision, in the same run or
// afterwards. Two boundaries: (1) the in-memory grouping index built by the collector; (2) section and topic
// classification, which must use the EFFECTIVE item-level rights. Adversarial and fictional only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { Grouper } from '../src/ingest/group.mjs';
import { buildSiteSnapshot } from '../src/site/snapshot.mjs';
import { sectionFor, loadTaxonomy } from '../src/site/taxonomy.mjs';
import { renderLive } from '../src/build/render.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import * as W from '../fixtures/site/world.mjs';
import { mkdtempSync, readFileSync as rf, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const TAXONOMY = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
const ALLOW = (id, match, rights) => ({ id, match, action: 'allow', rights, evidence: { ref: 'fixture-ev', reviewedAt: '2026-11-20' } });
const EXC = (id, match) => ({ id, match, action: 'exclude', reason: 'fictional exclusion' });
const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };
const NOGROUP = { fetch: 'confirmed', analyse: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };   // group absent
const NOANALYSE = { fetch: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };   // analyse absent
const AUTHOR = { from: 'author', status: 'resolved', evidence: 'fictional' };
const policyOf = (profiles, ids = ['portal']) => P.loadItemPolicy({ version: 1, sources: Object.fromEntries(ids.map(id => [id, { requires: 'profile', organisation: AUTHOR, profiles }])) });
const mk = (id, o = {}) => W.makeSource(id, id, { type: 'government', label: 'Portal', sections: ['uk'], excerpt: true, ...o });
const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.author ? `<author>${i.author}</author>` : ''}${(i.cats || []).map(c => `<category>${c}</category>`).join('')}<description>${i.d || 'fictional summary'}</description></item>`).join('')}</channel></rss>`;
const feeds = byId => async s => ({ status: 200, body: Buffer.from(byId[s.id] || rss([])) });
const clone = x => JSON.parse(JSON.stringify(x));
const run = (register, byId, policy, state = emptyState()) => collect({ register, state, fetchSource: feeds(byId), now: NOW, itemPolicy: policy });
const regOf = (...sources) => ({ ...W.register, sources });
const TITLE = 'Fictional harbour authority approves ferry timetable change';
const X = { t: TITLE, l: 'https://portal.example/x', author: 'dept a' };
const Y = { t: TITLE, l: 'https://other.example/y', at: NOW - 7200e3 };          // the SAME headline, another publisher
const POLICY_A_ALLOWED = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('b', ['dept b'], NOGROUP), EXC('x', ['dept x'])]);
const byGid = state => { const m = new Map(); for (const it of Object.values(state.items)) m.set(it.groupId, [...(m.get(it.groupId) || []), it.sourceId]); return m; };

// ---------- 1. the grouping index ----------

// Builds a state in which X (portal, dept a, grouped) is retained, then runs again with the feed NOW saying dept x (excluded).
async function restrictedRun(order) {
  const portal = mk('portal', { owner: 'gov' }), other = mk('other', { owner: 'other', sections: ['uk'] });
  const reg = regOf(...(order === 'portal-first' ? [portal, other] : [other, portal]));
  const first = await run(reg, { portal: rss([X]) }, POLICY_A_ALLOWED);
  const xId = Object.values(first.state.items)[0].id, g1 = Object.values(first.state.items)[0].groupId;
  assert.ok(first.state.items[xId].sh, 'precondition: X is retained with a grouping fingerprint');
  const second = await run(reg, { portal: rss([{ ...X, author: 'dept x' }]), other: rss([Y]) }, POLICY_A_ALLOWED, clone(first.state));
  return { first, second, xId, g1 };
}

for (const order of ['portal-first', 'other-first']) {
  test(`G1 an item excluded on duplicate re-evaluation cannot seed a grouping decision in the same run (${order})`, async () => {
    const { second, xId, g1 } = await restrictedRun(order);
    assert.equal(second.state.items[xId], undefined, 'X is removed on re-evaluation');
    const y = Object.values(second.state.items).find(i => i.sourceId === 'other');
    assert.ok(y, 'Y (an ordinary, permitted source) is kept');
    assert.notEqual(y.groupId, g1, 'Y did not join the group that X created: its identical headline met no restricted fingerprint');
    assert.equal(second.state.groups[g1], undefined, 'the group X alone held no longer exists');
    assert.equal(second.state.groups[y.groupId].itemCount, 1);
    assert.equal(second.state.groups[y.groupId].publishers, 1);
  });
}

test('G2 a URL association is not kept either: an incoming copy of a removed item starts its own group', async () => {
  const portal = mk('portal', { owner: 'gov' }), second = mk('second', { owner: 'second' }); second.linkHosts = ['portal.example'];
  const pol = policyOf([ALLOW('a', ['dept a'], FULL), EXC('x', ['dept x'])], ['portal', 'second']);
  // `second` is a policy source too, and allows the same organisation. Same URL on both feeds → one stored id.
  const reg = regOf(portal, second);
  const first = await run(reg, { portal: rss([X]) }, pol);
  const g1 = Object.values(first.state.items)[0].groupId;
  const out = await run(reg, { portal: rss([{ ...X, author: 'dept x' }]), second: rss([{ ...X, author: 'dept a' }]) }, pol, clone(first.state));
  const rec = Object.values(out.state.items);
  assert.equal(rec.length, 1);
  assert.equal(rec[0].sourceId, 'second', 'the copy that is permitted under ITS OWN policy is kept, as its own record');
  assert.notEqual(rec[0].groupId, g1, 'but it did not inherit the removed record\'s group through the URL index');
  assert.equal(rec[0].ownerGroup, 'second');
});

test('G3 narrowing (grouping right lost) leaves the index: nothing joins the item, and ids never collide', async () => {
  const portal = mk('portal', { owner: 'gov' }), other = mk('other', { owner: 'other' });
  const reg = regOf(portal, other);
  const first = await run(reg, { portal: rss([X]) }, POLICY_A_ALLOWED);
  const xId = Object.values(first.state.items)[0].id;
  // The feed now says dept b: allowed, but with NO grouping right.
  const unrelated = { t: 'Entirely different fictional lighthouse restoration begins', l: 'https://other.example/z', at: NOW - 9000e3 };
  const out = await run(reg, { portal: rss([{ ...X, author: 'dept b' }]), other: rss([Y, unrelated]) }, POLICY_A_ALLOWED, clone(first.state));
  const x = out.state.items[xId];
  assert.ok(x && x.sh === undefined && x.title, 'X stays (headline right) but its fingerprint is gone');
  const y = Object.values(out.state.items).find(i => i.url === Y.l), z = Object.values(out.state.items).find(i => i.url === unrelated.l);
  assert.notEqual(y.groupId, x.groupId, 'Y did not join X: X took no part in grouping once the right was lost');
  assert.notEqual(y.groupId, first.state.items[xId].groupId, 'nor the group X used to be in');
  const gids = [x.groupId, y.groupId, z.groupId];
  assert.equal(new Set(gids).size, 3, 'three different groups: no id was handed out twice');
  const top = Math.max(...Object.values(out.state.items).map(i => Number(i.groupId.slice(1))));
  assert.ok(out.state.nextGroupId > top, 'the counter is ahead of every id in use (no regression to the grouper\'s own count)');
  const again = await run(reg, { other: rss([{ t: 'Another unrelated fictional bridge inspection result', l: 'https://other.example/w', at: NOW - 600e3 }]) }, POLICY_A_ALLOWED, clone(out.state));
  const ids = Object.values(again.state.items).map(i => i.groupId);
  assert.equal(new Set(ids).size, Object.keys(again.state.items).length, 'a later run creates a fresh id for every ungrouped item');
});

test('G4 every permission change is applied BEFORE any new grouping decision, whatever the feed order', async () => {
  // Order independence: the same inputs in either register order must give the same grouping result.
  const a = await restrictedRun('portal-first'), b = await restrictedRun('other-first');
  const shape = s => [...byGid(s.second.state).values()].map(v => v.join('+')).sort();
  assert.deepEqual(shape(a), shape(b));
});

test('G5 a permitted group keeps its identity when one member is removed; the removed member leaves no trace in the index', async () => {
  const portal = mk('portal', { owner: 'gov' }), other = mk('other', { owner: 'other' }), third = mk('third', { owner: 'third' });
  const reg = regOf(portal, other, third);
  const first = await run(reg, { portal: rss([X]), other: rss([Y]) }, POLICY_A_ALLOWED);
  const xs = Object.values(first.state.items), g = xs[0].groupId;
  assert.equal(new Set(xs.map(i => i.groupId)).size, 1, 'precondition: X and Y share a group (identical headline)');
  const V = { t: TITLE, l: 'https://third.example/v', at: NOW - 5400e3 };
  const out = await run(reg, { portal: rss([{ ...X, author: 'dept x' }]), third: rss([V]) }, POLICY_A_ALLOWED, clone(first.state));
  const rec = Object.values(out.state.items);
  assert.deepEqual(rec.map(i => i.sourceId).sort(), ['other', 'third']);
  assert.ok(rec.every(i => i.groupId === g), 'Y and V are in the group Y was already in: the id is stable');
  assert.deepEqual([out.state.groups[g].itemCount, out.state.groups[g].publishers], [2, 2], 'the removed publisher is not counted');
});

test('G6 Grouper.detach removes the fingerprint, URL, membership and owner, and never reuses an id', () => {
  const g = new Grouper({ nextId: 1 });
  const item = (id, url, owner, text) => ({ id, url, ownerGroup: owner, publishedAt: new Date(NOW - 3600e3).toISOString(), groupText: text });
  const a = g.add(item('a', 'https://p.example/a', 'p', TITLE)), b = g.add(item('b', 'https://q.example/b', 'q', TITLE));
  assert.equal(a, b);
  g.detach('a');
  const grp = g.groups.get(a);
  assert.deepEqual(grp.items, ['b']); assert.deepEqual([...grp.owners], ['q']);
  assert.equal(g.byUrl.has('https://p.example/a'), false);
  const c = g.add(item('c', 'https://r.example/c', 'r', TITLE));
  assert.equal(c, a, 'the remaining member still anchors the group');
  g.detach('b'); g.detach('c');
  assert.equal(g.groups.has(a), false, 'an empty group is dropped');
  assert.equal([...g.buckets.values()].reduce((n, l) => n + l.length, 0), 0, 'no fingerprint of a detached item remains in any bucket');
  const d = g.add(item('d', 'https://s.example/d', 's', TITLE));
  assert.notEqual(d, a, 'the id of a dropped group is not handed out again');
  assert.equal(g.allocateId(), `g${g.next - 1}`, 'allocateId draws from the same counter');
});

// ---------- 2. effective analysis permission ----------

const SPACE_TITLE = 'Fictional rocket launch window opens for a spacecraft';
const sourceFor = (id, o = {}) => mk(id, { owner: id, sections: ['uk'], ...o });
function snapshotOf(state, policy, source = sourceFor('portal'), library = { items: [] }) {
  return buildSiteSnapshot({ register: regOf(source), state, taxonomy: TAXONOMY, library, now: NOW + 3600e3, synthetic: true, itemPolicy: policy });
}
const stored = (o = {}) => ({ id: 'i1', sourceId: 'portal', url: 'https://portal.example/i1', publishedAt: new Date(NOW - 1800e3).toISOString(), groupId: 'g1', ownerGroup: 'portal', org: ['dept a'], orgFrom: 'author', title: SPACE_TITLE, excerpt: 'fictional', ...o });
const stateOf = (...items) => { const s = emptyState(); for (const i of items) s.items[i.id] = i; s.nextGroupId = 9; return s; };

test('C1 sectionFor without an analysis right inspects neither categories nor the headline', () => {
  const T = loadTaxonomy(TAXONOMY);
  const src = sourceFor('portal');
  const item = { title: SPACE_TITLE, cats: ['Science'] };
  const none = { fetch: 'confirmed', headline: 'confirmed', analyse: 'absent' };
  assert.equal(sectionFor(item, src, T, none).section, 'uk', 'only the register\'s own section default for a one-section source applies');
  assert.equal(sectionFor(item, src, T, none).how, 'source');
  assert.equal(sectionFor(item, { ...src, sections: ['uk', 'world'] }, T, none).section, null, 'no default, no classification: left unclassified');
  const yes = { ...none, analyse: 'confirmed' };
  assert.equal(sectionFor(item, src, T, yes).how, 'category', 'with the right, behaviour is unchanged');
  assert.equal(sectionFor({ title: SPACE_TITLE }, src, T, yes).how, 'title');
});

test('C2 snapshot from UNSWEPT state: an item whose effective analyse right is absent gets no category, title rule, tag or definition', () => {
  const pol = policyOf([ALLOW('a', ['dept a'], NOANALYSE)]);
  const library = { items: [{ id: 'def-orbit', kind: 'definition', term: 'spacecraft', body: 'Fictional definition.', reference: { title: 't', url: 'https://x.example', publisher: 'p' }, reviewedAt: '2026-11-01' }, { id: 'exp-launch', kind: 'explainer', tags: ['launches'], title: 'Launches', reviewedAt: '2026-11-01' }] };
  // Stored with categories and a headline that, if read, would classify the item as space/science and tag it.
  const snap = snapshotOf(stateOf(stored({ cats: ['Science'] })), pol, sourceFor('portal'), library);
  const it = snap.items[0];
  assert.equal(it.sec, 'uk', 'section from the source default only');
  assert.deepEqual(it.tags, []);
  assert.equal(snap.groups[0].section, 'uk');
  assert.equal(snap.groups[0].attachments, undefined, 'the headline was not read to attach a definition, explainer or history');
  // Control: with the right the same stored record IS classified.
  const ok = snapshotOf(stateOf(stored({ cats: ['Science'] })), policyOf([ALLOW('a', ['dept a'], FULL)]), sourceFor('portal'), library);
  assert.equal(ok.items[0].sec, 'science');
  assert.ok(ok.items[0].tags.includes('launches'));
  assert.deepEqual(ok.groups[0].attachments?.definitions, ['def-orbit']);
});

test('C3 the same holds for the title rule alone, and for an ordinary source narrowed only at item level', () => {
  const pol = policyOf([ALLOW('a', ['dept a'], NOANALYSE)]);
  const snap = snapshotOf(stateOf(stored()), pol);
  assert.equal(snap.items[0].sec, 'uk', 'no title rule');
  const ok = snapshotOf(stateOf(stored()), policyOf([ALLOW('a', ['dept a'], FULL)]));
  assert.equal(ok.items[0].sec, 'space', 'control: the title rule applies with the right');
  // A source whose OWN analyse right is absent: stored categories are still ignored (they should not exist, and are not trusted).
  const noRight = sourceFor('portal'); noRight.rights.analyse = { status: 'absent' };
  const s2 = snapshotOf(stateOf(stored({ org: undefined, orgFrom: undefined, cats: ['Science'] })), P.loadItemPolicy({ version: 1, sources: {} }), noRight);
  assert.equal(s2.items[0].sec, 'uk');
  assert.deepEqual(s2.items[0].tags, []);
});

test('C4 a mixed group: only the analysable member contributes classification; the lead\'s text is read only if it is analysable', () => {
  const pol = policyOf([ALLOW('a', ['dept a'], NOANALYSE), ALLOW('b', ['dept b'], FULL)]);
  const library = { items: [{ id: 'def-orbit', kind: 'definition', term: 'spacecraft', body: 'Fictional definition.', reference: { title: 't', url: 'https://x.example', publisher: 'p' }, reviewedAt: '2026-11-01' }] };
  const noA = stored({ id: 'i1', org: ['dept a'] });
  const snap = snapshotOf(stateOf(noA), pol, sourceFor('portal'), library);
  assert.equal(snap.groups[0].attachments, undefined, 'a lone non-analysable lead: no definition from its headline');
  const withA = snapshotOf(stateOf(stored({ id: 'i2', org: ['dept b'], url: 'https://portal.example/i2' })), pol, sourceFor('portal'), library);
  assert.deepEqual(withA.groups[0].attachments.definitions, ['def-orbit']);
});

// ---------- 3. the M0 renderer ----------

test('M1 the M0 renderer does not group an item whose group right is gone, even from unswept state', () => {
  const pol = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('b', ['dept b'], NOGROUP)]);
  const portal = mk('portal', { owner: 'gov' });
  const mkRec = (id, org, sh) => ({ id, sourceId: 'portal', url: `https://portal.example/${id}`, publishedAt: new Date(NOW - 1800e3).toISOString(), groupId: 'g1', ownerGroup: 'gov', org, orgFrom: 'author', title: `Fictional headline ${id}`, ...(sh ? { sh: '1234' } : {}) });
  const state = stateOf(mkRec('p', ['dept a'], true), mkRec('q', ['dept b'], true));
  state.groups.g1 = { id: 'g1', firstSeen: new Date(NOW - 1800e3).toISOString(), lastSeen: new Date(NOW - 1800e3).toISOString(), itemCount: 2, publishers: 2 };
  const dir = mkdtempSync(join(tmpdir(), 'a4c-'));
  renderLive(state, regOf(portal), dir, NOW, pol);
  const html = rf(join(dir, 'groups/g1/index.html'), 'utf8');
  assert.match(html, /Fictional headline p/);
  assert.doesNotMatch(html, /Fictional headline q/, 'q has no group right: it is not shown inside a group page');
});
