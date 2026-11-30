// The numbers quoted in docs/evaluation/READINESS-CRITERIA.md are recomputed here, so a table cannot drift from the maths.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cpUpper, cpLower, zeroUpper, effectiveN, adjustedRand, pairF1, eventExactMatch, pairKappa, pooledAdjustedRand, bootstrapByWindow } from '../scripts/lib/eval-stats.mjs';

const pct = x => Math.round(x * 1000) / 10;
const doc = readFileSync(new URL('../docs/evaluation/READINESS-CRITERIA.md', import.meta.url), 'utf8');
const labels = sizes => sizes.flatMap((s, e) => Array(s).fill('e' + e));

test('E1 zero observed events: the upper bound is 1-0.05^(1/n), and equals the exact bound', () => {
  for (const n of [25, 30, 40, 60, 100, 150, 300]) assert.ok(Math.abs(zeroUpper(n) - cpUpper(0, n)) < 1e-9, n);
  assert.equal(pct(zeroUpper(30)), 9.5); assert.equal(pct(zeroUpper(100)), 3); assert.equal(pct(zeroUpper(40)), 7.2); assert.equal(pct(zeroUpper(300)), 1);
});

test('E2 zero observed merges never means a zero rate: the bound is always above zero', () => {
  for (const n of [10, 100, 1000, 100000]) assert.ok(zeroUpper(n) > 0 && cpUpper(0, n) > 0);
});

test('E3 the recall table in the criteria document matches the exact lower bounds', () => {
  const rows = [[100, [77.8, 83.6, 87.3, 89.8]], [150, [79.7, 85.0, 89.0, 91.4]], [200, [80.2, 85.8, 89.3, 91.7]], [300, [81.2, 86.7, 90.1, 92.4]]];
  for (const [n, want] of rows) [0.85, 0.9, 0.93, 0.95].forEach((r, k) => assert.equal(pct(cpLower(Math.round(r * n), n)), want[k], `${n} @ ${r}`));
  for (const [n, want] of rows) for (const v of want) assert.ok(doc.includes(v.toFixed(1)), `the document shows ${v} (n=${n})`);
});

test('E4 clustered cases carry less evidence: with full within-family correlation the family count is the sample size', () => {
  assert.equal(effectiveN(100, 2.5, 1), 40);
  assert.equal(pct(zeroUpper(effectiveN(100, 2.5, 1))), 7.2, '100 cases from 40 families bound the rate near 7.2%, not 3%');
  assert.equal(pct(zeroUpper(effectiveN(100, 2.5, 0.5))), 5.1);
  assert.equal(pct(zeroUpper(effectiveN(100, 2.5, 0.2))), 3.8);
  assert.equal(effectiveN(100, 1, 0.9), 100, 'no clustering, no loss');
});

test('E5 agreement measures: identical labellings score 1, and relabelling event names changes nothing', () => {
  const a = labels([6, 5, 4, 3, 2, 2, 1]), b = a.map(x => x.toUpperCase() + '!');
  for (const f of [adjustedRand, pairF1, eventExactMatch, pairKappa]) assert.equal(f(a, b), 1);
});

test('E6 the worked example in the criteria document is reproduced', () => {
  const sizes = [6, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 2, 1, 1];
  const a = labels(sizes), b = a.slice(); let c = 0;
  b.forEach((x, i) => { if (x === 'e8') b[i] = 'e7'; if (x === 'e0') b[i] = c++ < 3 ? 'e0' : 'e0b'; });
  b[b.indexOf('e1')] = 'e2';
  assert.equal(a.length, 40);
  assert.equal(Math.round(adjustedRand(a, b) * 100) / 100, 0.77);
  assert.equal(Math.round(pairF1(a, b) * 100) / 100, 0.78);
  assert.equal(Math.round(eventExactMatch(a, b) * 100) / 100, 0.58);
  assert.equal(Math.round(pairKappa(a, b) * 100) / 100, 0.77);
  for (const v of ['0.77', '0.78', '0.58']) assert.ok(doc.includes(v), v);
});

test('E7 pooling across windows uses within-window pairs, so cross-window pairs do not inflate agreement', () => {
  const w1 = { a: labels([3, 2]), b: labels([3, 2]).map((x, i) => (i === 3 ? 'e0' : x)) }; // one disagreement
  const w2 = { a: labels([2, 2]), b: labels([2, 2]) };
  const pooled = pooledAdjustedRand([w1, w2]);
  const naive = adjustedRand([...w1.a, ...w2.a.map(x => 'w2' + x)], [...w1.b, ...w2.b.map(x => 'w2' + x)]);
  assert.ok(pooled < naive, `pooled ${pooled} should be below the naive ${naive}`);
  assert.ok(pooled < 1 && pooled > 0);
});

test('E8 the bootstrap resamples windows, is deterministic, and brackets the estimate', () => {
  const wins = [0, 1, 2, 3, 4, 5].map(k => ({ a: labels([3, 2, 2]), b: labels(k === 2 ? [4, 2, 1] : [3, 2, 2]) }));
  const r1 = bootstrapByWindow(wins, undefined, { reps: 500, seed: 7 }), r2 = bootstrapByWindow(wins, undefined, { reps: 500, seed: 7 });
  assert.deepEqual(r1, r2);
  assert.ok(r1.low <= r1.estimate && r1.estimate <= r1.high + 1e-9);
  assert.equal(r1.windows, 6);
});
