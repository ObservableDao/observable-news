// RESEARCH ONLY. Keeps the group-2 evaluation reproducible and on record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { benchmark } from '../scripts/bench.mjs';

const RECORDED_URL = new URL('../results/group-2.json', import.meta.url);
// SHA-256 of results/group-2.json, byte-identical to docs/grouping/group-2.json at
// commit 65462c0 on branch m2/group-2 (PR #12). The recorded results are never edited:
// a changed grouper is a new version, scored once on a new held-out set.
const RECORDED_SHA256 = 'dabe1bab8270f962387de1b944b887ab6980b7a2c114b8b9aebdae108fd577a5';
const recorded = JSON.parse(readFileSync(RECORDED_URL, 'utf8'));

test('R1 the recorded group-2 results file is unaltered', () => {
  assert.equal(createHash('sha256').update(readFileSync(RECORDED_URL)).digest('hex'), RECORDED_SHA256);
});

test('R2 the recorded group-2 evaluation is reproduced exactly, in both scopes', async () => {
  for (const scope of ['headline-only', 'evidenced']) {
    const r = await benchmark({ scope });
    assert.deepEqual(r.corpus, recorded[scope].corpus);
    assert.deepEqual(r.grouper, recorded[scope].grouper);
    assert.deepEqual(r.metrics, recorded[scope].metrics, `${scope}: results changed; a changed grouper is a new version, scored once`);
    assert.deepEqual(r.determinism, recorded[scope].determinism);
    assert.deepEqual(r.stability, recorded[scope].stability);
    assert.deepEqual(r.integrity, recorded[scope].integrity);
    assert.equal(r.stability.idsChangedAfterAssignment, 0, 'a stored group id never changes');
  }
});

test('R3 the failed acceptance criteria stay on record (held-out half, as production would run: headline-only)', () => {
  const t = recorded['headline-only'].metrics.test, e = recorded.evidenced.metrics.test;
  // Targets, set before the run (docs/GROUPING-BENCHMARK.md): pairwise precision 98% or more, zero hard-negative
  // merges, pairwise recall 70% or more, eligible story pages found 85% or more, heavy-rewording recall 50% (diagnostic).
  for (const [scope, m] of [['headline-only', t], ['evidenced', e]]) {
    assert.ok(m.pairwise.precision < 0.98, `${scope}: precision minimum not met`);
    assert.ok(m.falseMerges.hardNegativePairs > 0, `${scope}: hard-negative merges are not zero`);
    assert.ok(m.pairwise.recall < 0.70, `${scope}: recall target not met`);
    assert.ok(m.storyPages.recall < 0.85, `${scope}: story-page target not met`);
  }
  assert.deepEqual([t.pairwise.precision, t.falseMerges.hardNegativePairs, t.pairwise.recall, t.storyPages.found, t.storyPages.eligibleEvents], [0.8636, 6, 0.1792, 18, 35]);
  assert.deepEqual([e.pairwise.precision, e.falseMerges.hardNegativePairs, e.pairwise.recall, e.storyPages.found, e.storyPages.eligibleEvents], [0.8718, 5, 0.1604, 17, 35]);
});

test('R4 summary matching: the recorded results do not show a benefit in this implementation', () => {
  // The honest reading, asserted from the record so a future edit cannot overstate it.
  // Held-out, evidenced vs headline-only: precision a little higher (one fewer bad pair),
  // recall and story pages a little lower. Both runs fail every target. Nothing here
  // shows that summaries help, and nothing shows that they are inherently unhelpful.
  const h = recorded['headline-only'].metrics, v = recorded.evidenced.metrics;
  for (const split of ['test', 'dev']) {
    assert.ok(v[split].pairwise.recall < h[split].pairwise.recall, `${split}: evidenced recall is lower`);
    assert.ok(v[split].storyPages.found <= h[split].storyPages.found, `${split}: evidenced finds no more story pages`);
  }
  assert.ok(v.test.pairwise.precision > h.test.pairwise.precision && v.test.falseMerges.hardNegativePairs < h.test.falseMerges.hardNegativePairs);
});
