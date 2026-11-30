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
  assert.deepEqual(r.integrity, baseline.integrity);
  assert.deepEqual(r.runs.incremental.comparisons, baseline.runs.incremental.comparisons, 'same SimHash comparisons: same candidates examined');
});

test('H2 the loop accepts only the two named engines', async () => {
  assert.deepEqual([...ENGINES], ['simhash-1', 'group-2']);
  await assert.rejects(() => collectExperimental({ register: { sources: [] }, state: emptyState(), fetchSource: async () => ({ status: 304 }), engine: 'group-3' }), /unknown grouping engine/);
});
