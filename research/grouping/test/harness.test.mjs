// RESEARCH ONLY. The experimental collection loop must not tilt the comparison:
// run with production's own SimHash it has to form exactly the groups that
// production collect() forms (whose benchmark is recorded in docs/grouping/baseline.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { benchmark } from '../scripts/bench.mjs';
import { collectExperimental, emptyState, ENGINES } from '../src/harness.mjs';

test('H1 the loop with SimHash reproduces production\'s recorded baseline exactly', async () => {
  const baseline = JSON.parse(readFileSync(new URL('../../../docs/grouping/baseline.json', import.meta.url), 'utf8'));
  const r = await benchmark({ grouping: 'simhash-1', scope: 'headline-only' });
  for (const split of ['test', 'dev', 'all']) {
    const { recallHeavyByText, ...production } = r.metrics[split];   // the one research-only addition
    assert.deepEqual(production, baseline.metrics[split], `${split} metrics differ from production's recorded baseline`);
  }
  assert.deepEqual(r.corpus, baseline.corpus);
  assert.deepEqual(r.determinism, baseline.determinism);
  assert.deepEqual(r.stability, baseline.stability);
  // A3: production now keeps a stored item's current headline up to date, so its recorded `revisionsShown` is 2. The research
  // loop is a grouping comparison and does not model headline display; everything else must still match exactly.
  const { revisionsShown: _r, ...integrity } = r.integrity, { revisionsShown: _b, ...recordedIntegrity } = baseline.integrity;
  assert.deepEqual(integrity, recordedIntegrity);
  assert.deepEqual(r.runs.incremental.comparisons, baseline.runs.incremental.comparisons, 'same SimHash comparisons: same candidates examined');
});

test('H2 the loop accepts only the two named engines', async () => {
  assert.deepEqual([...ENGINES], ['simhash-1', 'group-2']);
  await assert.rejects(() => collectExperimental({ register: { sources: [] }, state: emptyState(), fetchSource: async () => ({ status: 304 }), engine: 'group-3' }), /unknown grouping engine/);
});

// The harness keeps its own copy of the retention and recount code. This test compares it with
// production's collect() directly, through a multi-run scenario with pruning, so that the two cannot drift.
import { collect, emptyState as prodEmptyState } from '../../../src/ingest/collect.mjs';

test('H3 with SimHash the harness matches production collect(), including recounted group summaries after pruning', async () => {
  const H = 3600e3, T0 = Date.parse('2026-11-16T08:00:00Z');
  const src = (id, owner = id) => ({ id, name: id, homepage: `https://${id}.example/`, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'],
    feeds: [{ url: `https://${id}.example/feed.xml`, verified: true }],
    rights: Object.fromEntries(['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'].map(r => [r, { status: ['excerpt', 'images', 'embed'].includes(r) ? 'pending' : 'confirmed', basis: 'open-licence', clause: 'x' }])),
    evidence: { termsArchive: { status: 'pending' } } });
  const register = { sources: [src('a'), src('b'), src('c', 'a')] };   // c shares an owner with a
  const rss = (s, items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${s.id}</title><link>${s.homepage}</link>${items.map(i => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${new Date(i.at).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
  const storm = 'Storm Ilsa brings 90mph gusts to Scotland as amber warnings take effect';
  const budget = 'Chancellor confirms surprise cut to fuel duty in emergency statement to Commons';
  const feeds = { a: [{ title: storm, link: 'https://a.example/1', at: T0 }], b: [], c: [] };
  const fetchSource = async s => ({ status: 200, body: Buffer.from(rss(s, feeds[s.id] || [])) });
  const steps = [
    { now: T0 + 1 * H },
    { now: T0 + 31 * H, add: () => { feeds.b = [{ title: storm, link: 'https://b.example/1', at: T0 + 30 * H }]; feeds.c = [{ title: budget, link: 'https://c.example/1', at: T0 + 30 * H }]; } },
    { now: T0 + 60 * H },                                   // the first storm report is pruned; its group survives through b
    { now: T0 + 100 * H, add: () => { feeds.a = []; feeds.b = []; feeds.c = []; } },   // everything pruned: every group removed
  ];
  let prod = prodEmptyState(), exp = emptyState(), midGroups = [];
  for (const s of steps) {
    if (s.add) s.add();
    prod = (await collect({ register, state: prod, fetchSource, now: s.now, retentionDays: 2 })).state;
    exp = (await collectExperimental({ register, state: exp, fetchSource, now: s.now, retentionDays: 2, engine: 'simhash-1' })).state;
    const assignment = st => Object.fromEntries(Object.values(st.items).map(it => [it.id, it.groupId]));
    assert.deepEqual(assignment(exp), assignment(prod), `item to group assignment at +${(s.now - T0) / H}h`);
    assert.deepEqual(exp.groups, prod.groups, `group summaries at +${(s.now - T0) / H}h`);
    if (s.now === T0 + 60 * H) midGroups = Object.values(prod.groups);
  }
  assert.deepEqual(prod.groups, {}, 'setup: the last run pruned every group');
  assert.deepEqual(midGroups.map(g => [g.itemCount, g.publishers]).sort(), [[1, 1], [1, 1]], 'setup: after the first pruning both groups were recounted down to one report from one organisation');
});
