// The fictional feasibility pilot: material is complete, invented, labelled by a hidden key, and scorable offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv, score } from '../scripts/eval-pilot-score.mjs';

const dir = new URL('../docs/evaluation/pilot/', import.meta.url);
const items = parseCsv(readFileSync(new URL('items.csv', dir), 'utf8'));
const key = JSON.parse(readFileSync(new URL('key.json', dir), 'utf8'));
const template = parseCsv(readFileSync(new URL('labels-template.csv', dir), 'utf8'));

test('PL1 the pilot is small: under 60 reports, 20 to 30 events, in time order', () => {
  assert.ok(items.length >= 40 && items.length < 60, String(items.length));
  const events = new Set(Object.values(key.reports).map(r => r.event));
  assert.ok(events.size >= 20 && events.size <= 30, String(events.size));
  const times = items.map(i => i.time);
  assert.deepEqual(times, [...times].sort());
});

test('PL2 items and key cover exactly the same reports, and items carry no answer', () => {
  assert.deepEqual(items.map(i => i.id).sort(), Object.keys(key.reports).sort());
  assert.deepEqual(Object.keys(items[0]).sort(), ['headline', 'id', 'outlet', 'summary', 'time']);
  assert.deepEqual(template.map(t => t.id), items.map(i => i.id));
  assert.ok(template.every(t => t.event === ''), 'the template is blank');
});

test('PL3 the key is marked fictional and the material has the case types the guide needs', () => {
  assert.equal(key.fictional, true);
  assert.match(key.note, /invented/);
  const tags = new Set(Object.values(key.reports).flatMap(r => r.tags));
  for (const t of ['roundup', 'evergreen', 'syndicated', 'preview', 'developing', 'conflicting-figures']) assert.ok(tags.has(t), t);
  const fams = new Map();
  for (const r of Object.values(key.reports)) if (r.family) fams.set(r.family, new Set([...(fams.get(r.family) || []), r.event]));
  assert.ok([...fams.values()].filter(s => s.size >= 2).length >= 6, 'at least six look-alike families, each with 2+ events');
  assert.ok(Object.values(key.reports).some(r => r.confidence === 'low'), 'at least one designed ambiguity');
});

test('PL4 the material is original: no real-person or real-outlet names, no digits-heavy real data', () => {
  const text = items.map(i => `${i.outlet} ${i.headline} ${i.summary}`).join(' ');
  for (const real of ['BBC', 'Guardian', 'Reuters', 'Sky News', 'Telegraph', 'Times', 'Starmer', 'Sunak', 'Putin', 'NASA', 'Met Office', 'Lossiemouth'])
    assert.ok(!text.includes(real), real);
});

test('PL5 scoring a perfect copy of the key gives agreement 1 and counts time', () => {
  const rows = items.map(i => ({ id: i.id, event: key.reports[i.id].event, confidence: key.reports[i.id].confidence === 'low' ? 'low' : 'high', note: '' }));
  const r = score(key, [rows], 52);
  assert.equal(r.labellers[0].againstKey.adjustedRand, 1);
  assert.equal(r.labellers[0].againstKey.eventExactMatch, 1);
  assert.equal(r.excludedByKey, 2);
  assert.equal(r.labellers[0].lowConfidence, 3);
  assert.equal(r.minutesPerReport, 1);
});

test('PL6 two labellers who differ on one event are measured, and unlabelled reports are listed', () => {
  const base = items.map(i => ({ id: i.id, event: key.reports[i.id].event, confidence: 'high', note: '' }));
  const b = base.map(r => ({ ...r, event: r.event === 'charge' ? 'stabbing' : r.event })); // B merges the charge with the stabbing
  const partial = base.slice(0, 10);
  const r = score(key, [base, b], null);
  assert.ok(r.betweenLabellers.adjustedRand < 1 && r.betweenLabellers.adjustedRand > 0.9);
  assert.ok(r.betweenLabellers.eventExactMatch < 1);
  assert.equal(score(key, [partial], null).labellers[0].unlabelled.length, items.length - 10);
});

test('PL7 the CSV reader handles quoted commas and doubled quotes', () => {
  const rows = parseCsv('id,headline\nP1,"Fire, flood and ""wind"""\nP2,plain\n');
  assert.equal(rows[0].headline, 'Fire, flood and "wind"');
  assert.equal(rows[1].headline, 'plain');
});
