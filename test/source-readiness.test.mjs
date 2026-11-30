// Source readiness: the stages are counted separately and never inferred from one another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readiness } from '../src/sources/readiness.mjs';
import { coverage } from '../src/sources/register.mjs';

const REAL = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const TAX = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
const base = id => structuredClone(REAL.sources.find(s => s.id === id));

// A one-source register built from a real, fully-confirmed entry, then edited per test.
function regOf(mutate, from = 'mongabay') {
  const reg = structuredClone(REAL);
  const s = base(from);
  mutate(s);
  reg.sources = [s];
  return { reg, s };
}
const pending = { status: 'pending', basis: 'none', clause: 'x' };
const PIPE = ['fetch', 'analyse', 'group', 'headline', 'excerpt'];

test('R1 a verified, active feed says nothing about rights', () => {
  const { reg, s } = regOf(s => {
    for (const r of PIPE) s.rights[r] = structuredClone(pending);
    s.feeds = [{ url: 'https://example.org/feed', verified: true }];
    s.operational = { status: 'active', checkedAt: '2026-11-30', note: 'x' };
    s.evidence = { termsArchive: { status: 'pending' }, writtenPermission: { status: 'not-requested' } };
  });
  const r = readiness(reg, TAX);
  assert.deepEqual(r.stages.accessible, [s.id]);
  assert.deepEqual(r.stages.active, [s.id]);
  for (const k of ['headlineRightConfirmed', 'pipelineRightsConfirmed', 'groupingPermitted', 'displayPermitted', 'excerptsPermitted', 'evaluationPermitted', 'rightsConfirmedAndActive'])
    assert.deepEqual(r.stages[k], [], k);
  assert.deepEqual(r.stages.activeButRightsPending, [s.id]);
});

test('R2 confirmed rights with no archived terms are not counted as permitted', () => {
  const { reg } = regOf(s => { s.evidence = { termsArchive: { status: 'pending' }, writtenPermission: { status: 'not-requested' } }; });
  const r = readiness(reg, TAX);
  assert.equal(r.stages.headlineRightConfirmed.length, 1, 'the right is recorded as confirmed');
  assert.deepEqual(r.stages.displayPermitted, [], 'but display is permitted only with archived terms');
  assert.deepEqual(r.stages.groupingPermitted, []);
});

test('R3 rights-confirmed and active are separate counts', () => {
  const { reg, s } = regOf(s => { s.operational = { status: 'stale', checkedAt: '2026-11-30', note: 'x' }; });
  const r = readiness(reg, TAX);
  assert.deepEqual(r.stages.rightsConfirmedNotActive, [s.id]);
  assert.deepEqual(r.stages.rightsConfirmedAndActive, []);
  assert.deepEqual(r.stages.active, []);
});

test('R4 a verified feed that was found moved, blocked or missing is not accessible', () => {
  for (const status of ['moved', 'blocked', 'not-found']) {
    const { reg, s } = regOf(s => { s.feeds = [{ url: 'https://example.org/f', verified: true }]; s.operational = { status, checkedAt: '2026-11-30', note: 'x' }; });
    const r = readiness(reg, TAX);
    assert.ok(!r.stages.accessible.includes(s.id), status);
    assert.ok(r.stages.notAccessible.includes(s.id), status);
  }
});

test('R5 evaluation is zero unless an evaluate right is recorded and confirmed', () => {
  const { reg } = regOf(() => {});
  const r = readiness(reg, TAX);
  assert.equal(r.counts.evaluationPermitted, 0);
  assert.equal(r.counts.groupingAndEvaluationPermitted, 0);
  assert.match(r.notes.evaluation, /no evaluation permission field/);
});

test('R6 grouping permission does not imply evaluation permission', () => {
  const { reg } = regOf(() => {});
  assert.equal(readiness(reg, TAX).counts.groupingPermitted, 1);
  assert.equal(readiness(reg, TAX).counts.evaluationPermitted, 0);
});

test('R7 an evaluate right counts only alongside a confirmed group right and archived terms', () => {
  const grant = { status: 'confirmed', basis: 'written-permission', clause: 'x' };
  const withEval = mutate => regOf(s => { s.rights.evaluate = structuredClone(grant); mutate(s); }).reg;
  assert.equal(readiness(withEval(() => {}), TAX).counts.evaluationPermitted, 1);
  assert.equal(readiness(withEval(s => { s.rights.group = structuredClone(pending); }), TAX).counts.evaluationPermitted, 0, 'group pending');
  assert.equal(readiness(withEval(s => { s.evidence.termsArchive = { status: 'pending' }; }), TAX).counts.evaluationPermitted, 0, 'terms not archived');
  assert.equal(readiness(withEval(s => { s.rights.evaluate = structuredClone(pending); }), TAX).counts.evaluationPermitted, 0, 'evaluate pending');
});

test('R8 summarisation is reported as not recorded, never as zero permitted', () => {
  const r = readiness(structuredClone(REAL), TAX);
  assert.ok(!('summarisationPermitted' in r.counts));
  assert.match(r.notes.summarisation, /not recorded/i);
});

test('R9 the independent-organisation gate figures equal coverage()', () => {
  const r = readiness(structuredClone(REAL), TAX);
  const strict = coverage(REAL, { strict: true }), live = coverage(REAL, { strict: true, operational: true });
  assert.equal(r.independent.headlineConfirmed, strict.independent.organisations);
  assert.equal(r.independent.headlineConfirmedAndActive, live.independent.organisations);
  assert.equal(r.gate.headline, strict.gate);
  assert.equal(r.gate.headlineAndActive, live.gate);
});

test('R10 a taxonomy launch section with no registered source reports zero, not absence', () => {
  const r = readiness(structuredClone(REAL), TAX);
  const d = r.sections.find(x => x.section === 'defence-aerospace');
  assert.ok(d, 'the section is listed');
  assert.equal(d.inRegister, false);
  assert.equal(d.candidates + d.rightsConfirmed + d.active + d.groupingPermitted + d.evaluationPermitted, 0);
});

test('R11 every list is drawn from registered ids, and counts equal list lengths', () => {
  const r = readiness(structuredClone(REAL), TAX);
  const ids = new Set(REAL.sources.map(s => s.id));
  for (const [k, list] of Object.entries(r.stages)) {
    assert.equal(r.counts[k], list.length, k);
    for (const id of list) assert.ok(ids.has(id), `${k}: ${id}`);
  }
});

test('R12 the report does not modify the register it reads', () => {
  const reg = structuredClone(REAL), before = JSON.stringify(reg);
  readiness(reg, TAX);
  assert.equal(JSON.stringify(reg), before);
});

test('R13 the real register records no evaluation permission and no summarisation right today', () => {
  const r = readiness(structuredClone(REAL), TAX);
  assert.equal(r.counts.evaluationPermitted, 0);
  assert.ok(REAL.sources.every(s => !(s.rights && s.rights.summarise)));
});
