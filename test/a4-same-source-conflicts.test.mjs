// M2A step A4, second corrective: SAME-SOURCE conflicting copies of one item inside one collection run. The order the copies
// arrive in must never decide permission. Adversarial and fictional only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import * as P from '../src/ingest/item-policy.mjs';
import { applyRights } from '../src/ingest/rights.mjs';
import { PURPOSES } from '../src/sources/eligibility.mjs';
import * as W from '../fixtures/site/world.mjs';

const NOW = Date.parse('2026-11-25T14:36:00Z');
const ALLOW = (id, match, rights) => ({ id, match, action: 'allow', rights, evidence: { ref: 'fixture-ev', reviewedAt: '2026-11-20' } });
const EXC = (id, match) => ({ id, match, action: 'exclude', reason: 'fictional exclusion' });
const FULL = { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };
const NOGROUP = { fetch: 'confirmed', analyse: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' };   // group absent
const AUTHOR = { from: 'author', status: 'resolved', evidence: 'fictional' };
const policyOf = (profiles, ids = ['portal']) => P.loadItemPolicy({ version: 1, sources: Object.fromEntries(ids.map(id => [id, { requires: 'profile', organisation: AUTHOR, profiles }])) });
const mk = (id, o = {}) => W.makeSource(id, id, { type: 'government', label: 'Portal', sections: ['uk'], excerpt: true, ...o });
const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${new Date(i.at ?? NOW - 3600e3).toUTCString()}</pubDate>${i.author ? `<author>${i.author}</author>` : ''}<description>${i.d || 'fictional summary'}</description></item>`).join('')}</channel></rss>`;
const feeds = byId => async s => ({ status: 200, body: Buffer.from(byId[s.id] || rss([])) });
const clone = x => JSON.parse(JSON.stringify(x));
const run = (register, byId, policy, state = emptyState()) => collect({ register, state, fetchSource: feeds(byId), now: NOW, itemPolicy: policy });
const regOf = (...sources) => ({ ...W.register, sources });
const TITLE = 'Fictional harbour authority approves ferry timetable change';
const EXCLUDED_TITLE = 'Fictional excluded copy of the ferry timetable story';
const URL_X = 'https://portal.example/x';
const A = { t: TITLE, l: URL_X, author: 'dept a' };
const B = { t: TITLE, l: URL_X, author: 'dept b' };
const X = { t: EXCLUDED_TITLE, l: URL_X, author: 'dept x' };
const POLICY = policyOf([ALLOW('a', ['dept a'], FULL), ALLOW('b', ['dept b'], NOGROUP), EXC('x', ['dept x'])]);
const portal = () => mk('portal', { owner: 'gov' });
const other = () => ({ ...mk('other', { owner: 'other' }), linkHosts: ['portal.example'] });   // a syndication partner whose feed may list the same URL
const noTrace = (state, text) => assert.ok(!JSON.stringify(state).includes(text), `no trace of "${text}" in state`);

// ---------- S1, S2: a NEW url, both orders ----------
for (const [name, items] of [['S1 new URL, allowed then excluded', [A, X]], ['S2 new URL, excluded then allowed', [X, A]]]) {
  test(`${name}: the excluded copy prevails, nothing is admitted, grouped or kept`, async () => {
    const r = await run(regOf(portal()), { portal: rss(items) }, POLICY);
    assert.deepEqual(r.state.items, {}, 'nothing admitted');
    assert.deepEqual(r.state.groups, {}, 'no group, so nothing to group against');
    assert.equal(r.stats.newItems, 0);
    assert.equal(r.stats.excluded, 2, 'both fresh copies are counted as excluded, by reason only');
    assert.deepEqual(r.stats.excludedByReason, { 'excluded:x': 2 });
    assert.equal(r.stats.sameSourceConflicts, 1);
    noTrace(r.state, EXCLUDED_TITLE); noTrace(r.state, TITLE);
  });
}

// ---------- S3: a previously RETAINED url ----------
for (const [name, items] of [['S3a retained URL, excluded then allowed', [X, A]], ['S3b retained URL, allowed then excluded', [A, X]]]) {
  test(`${name}: the item is removed and no allowing copy reintroduces it in the same run`, async () => {
    const reg = regOf(portal());
    const first = await run(reg, { portal: rss([A]) }, POLICY);
    const id = Object.keys(first.state.items)[0];
    assert.ok(first.state.items[id].sh, 'precondition: retained and grouped');
    const second = await run(reg, { portal: rss(items) }, POLICY, clone(first.state));
    assert.equal(second.state.items[id], undefined, 'removed');
    assert.equal(second.stats.newItems, 0, 'not admitted again by the allowing copy');
    assert.equal(second.stats.removedOnRecheck, 1);
    assert.deepEqual(second.state.groups, {});
    noTrace(second.state, EXCLUDED_TITLE);
  });
}

// ---------- S4: several ALLOWED copies with different effective rights ----------
test('S4 allowed copies with conflicting effective rights: the narrowest applies, in either order', async () => {
  const out = [];
  for (const items of [[A, B], [B, A]]) {
    const r = await run(regOf(portal()), { portal: rss(items) }, POLICY);
    const [rec] = Object.values(r.state.items);
    assert.equal(Object.keys(r.state.items).length, 1);
    assert.equal(rec.sh, undefined, 'dept b has no grouping right, so the item is not fingerprinted');
    assert.deepEqual(rec.org, ['dept a', 'dept b'], 'the record names every organisation its copies named');
    assert.ok(rec.title, 'the headline right is shared by both, so the headline is kept');
    assert.equal(r.stats.sameSourceConflicts, 1);
    // The stored record re-decides to the same narrow right later (sweep) and on any later run.
    const d = P.decideItem({ source: portal(), org: rec.org, orgFrom: rec.orgFrom, policy: POLICY, now: NOW });
    assert.equal(P.mayGroup(d.rights), false);
    out.push(rec);
  }
  assert.deepEqual(out[0], out[1], 'the stored record does not depend on the order of the copies');
});

test('S4b allowed copies that leave no usable right between them are excluded', async () => {
  const policy = policyOf([ALLOW('h', ['dept h'], { fetch: 'confirmed', analyse: 'confirmed', headline: 'confirmed' }), ALLOW('g', ['dept g'], { fetch: 'confirmed', analyse: 'confirmed', group: 'confirmed' })]);
  for (const items of [[{ ...A, author: 'dept h' }, { ...A, author: 'dept g' }], [{ ...A, author: 'dept g' }, { ...A, author: 'dept h' }]]) {
    const r = await run(regOf(portal()), { portal: rss(items) }, policy);
    assert.deepEqual(r.state.items, {});
    assert.deepEqual(r.stats.excludedByReason, { 'no-usable-right': 2 });
  }
});

// ---------- S5: another SOURCE's independent permission is preserved ----------
for (const order of ['portal-first', 'other-first']) {
  test(`S5 cross-feed: an independently permitted copy from another source is admitted whatever the other source decided (${order})`, async () => {
    const reg = regOf(...(order === 'portal-first' ? [portal(), other()] : [other(), portal()]));
    const r = await run(reg, { portal: rss([A, X]), other: rss([{ t: 'Fictional independent report of the ferry timetable', l: URL_X }]) }, POLICY);
    const items = Object.values(r.state.items);
    assert.equal(items.length, 1, 'one record');
    assert.equal(items[0].sourceId, 'other', 'it is the other source\'s own record, under its own rights');
    assert.equal(items[0].title, 'Fictional independent report of the ferry timetable', 'carrying only that source\'s own text');
    noTrace(r.state, EXCLUDED_TITLE);
    assert.equal(r.stats.excluded, 2, 'the portal copies are counted as excluded whichever feed was read first');
  });
}

test('S5b cross-feed: a stored record of one source is never replaced, narrowed or removed by another source\'s conflicting copies', async () => {
  const reg = regOf(portal(), other());
  const first = await run(reg, { other: rss([{ t: 'Fictional independent report', l: URL_X }]) }, POLICY);
  const id = Object.keys(first.state.items)[0];
  const second = await run(reg, { portal: rss([X, A]), other: rss([{ t: 'Fictional independent report', l: URL_X }]) }, POLICY, clone(first.state));
  assert.equal(second.state.items[id].sourceId, 'other');
  assert.equal(second.state.items[id].title, 'Fictional independent report');
});

// ---------- S6: no grouping influence from an excluded same-source copy ----------
for (const order of ['portal-first', 'other-first']) {
  test(`S6 an excluded same-source copy does not influence any grouping decision, new or retained (${order})`, async () => {
    const reg = regOf(...(order === 'portal-first' ? [portal(), other()] : [other(), portal()]));
    const Y = { t: TITLE, l: 'https://other.example/y', at: NOW - 7200e3 };   // the SAME headline as A, another publisher
    // new: the conflicting copies must leave no fingerprint for Y to meet
    const fresh = await run(reg, { portal: rss([A, X]), other: rss([Y]) }, POLICY);
    const y = Object.values(fresh.state.items);
    assert.equal(y.length, 1); assert.equal(y[0].sourceId, 'other');
    assert.equal(fresh.state.groups[y[0].groupId].itemCount, 1, 'Y stands alone: no restricted fingerprint to join');
    assert.equal(fresh.stats.joinedExisting, 0);
    // retained: the stored item is detached before Y is decided
    const first = await run(reg, { portal: rss([A]) }, POLICY);
    const g1 = Object.values(first.state.items)[0].groupId;
    const second = await run(reg, { portal: rss([X, A]), other: rss([Y]) }, POLICY, clone(first.state));
    const y2 = Object.values(second.state.items);
    assert.equal(y2.length, 1);
    assert.notEqual(y2[0].groupId, g1, 'Y did not join the group the removed item created');
    assert.equal(second.state.groups[g1], undefined);
    assert.equal(second.state.groups[y2[0].groupId].itemCount, 1);
    assert.ok(Number(y2[0].groupId.slice(1)) >= Number(g1.slice(1)), 'group ids are never reused downward');
  });
}

// ---------- order independence, exhaustively ----------
test('decideCopies gives one answer for every ordering of the copies', () => {
  const copies = [A, B, X, { ...A, author: 'dept zzz' }];
  const perms = xs => xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map(p => [x, ...p]));
  for (let mask = 1; mask < 16; mask++) {
    const sub = copies.filter((_, i) => mask & (1 << i));
    const answers = new Set(perms(sub).map(p => JSON.stringify(P.decideCopies({ source: portal(), raws: p.map(c => ({ ...c, author: c.author })), policy: POLICY, now: NOW }))));
    assert.equal(answers.size, 1, `mask ${mask}: ${[...answers].join(' | ')}`);
  }
});

// ---------- the grouping purpose: one definition ----------
test('S7 grouping prerequisites are the same in actual decisions and in readiness eligibility', () => {
  assert.deepEqual([...P.GROUPING_REQUIRES], PURPOSES.grouping.requires);
  const src = mk('portal');
  const item = { id: 'i', title: 'Fictional title', summary: 's', categories: [] };
  for (const missing of ['fetch', 'analyse', 'group']) {
    const rights = { ...FULL, [missing]: 'absent' };
    assert.equal(P.mayGroup(rights), false, `${missing} missing: not groupable`);
    assert.equal(applyRights(item, src, rights).groupText, null, `${missing} missing: no grouping text is derived`);
  }
  assert.equal(applyRights(item, src, FULL).groupText, 'Fictional title');
});

test('S7b an item with the group right but without the analyse right is not grouped, and is ungrouped when retained', async () => {
  const policy = policyOf([ALLOW('g', ['dept g'], { fetch: 'confirmed', group: 'confirmed', headline: 'confirmed' })]);   // analyse absent
  const reg = regOf(portal());
  const r = await run(reg, { portal: rss([{ ...A, author: 'dept g' }]) }, policy);
  const [rec] = Object.values(r.state.items);
  assert.equal(rec.sh, undefined, 'no fingerprint without the analyse right: readiness says this source cannot be grouped, and neither does the pipeline');
  assert.ok(rec.title, 'the headline right still shows it');
});

test('S7c a retained fingerprint is removed by the sweep when the analyse right is gone, so grouping stays consistent with readiness', async () => {
  const reg = regOf(portal());
  const first = await run(reg, { portal: rss([A]) }, POLICY);
  const [rec] = Object.values(first.state.items);
  assert.ok(rec.sh && rec.groupId, 'precondition: grouped');
  const narrowed = policyOf([ALLOW('a', ['dept a'], { fetch: 'confirmed', group: 'confirmed', headline: 'confirmed' })]);   // analyse no longer confirmed
  const state = clone(first.state);
  const sweep = P.sweepState(state, reg, narrowed, NOW);
  assert.equal(sweep.ungrouped, 1);
  const after = Object.values(state.items)[0];
  assert.equal(after.sh, undefined);
  assert.notEqual(after.groupId, rec.groupId);
});
