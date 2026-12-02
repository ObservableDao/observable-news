// Source register v1: schema, right rules and the M0 coverage gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRegister, coverage } from '../src/sources/register.mjs';

const REAL = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(REAL);
const find = (r, id) => r.sources.find(s => s.id === id);
const rejects = (name, mutate, code) => test(name, () => {
  const r = clone(); mutate(r);
  const v = validateRegister(r);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => e.startsWith(code)), `expected ${code}, got ${v.errors.join(' ')}`);
});

test('S0 the committed register is valid', () => assert.deepEqual(validateRegister(REAL).errors, []));

rejects('S1 a confirmed right needs a legal basis', r => { find(r, 'the-guardian').rights.headline = { status: 'confirmed', basis: 'none', clause: 'x' }; }, 'confirmed-without-basis');
rejects('S2 a confirmed excerpt needs a length limit', r => { delete find(r, 'global-voices').rights.excerpt.maxChars; }, 'excerpt-without-limit');
rejects('S3 no right can be confirmed without the fetch right', r => { find(r, 'global-voices').rights.fetch = { status: 'pending', basis: 'none', clause: 'x' }; }, 'right-without-fetch');
rejects('S4 written-permission basis needs a granted permission', r => { find(r, 'the-guardian').rights.fetch = { status: 'confirmed', basis: 'written-permission', clause: 'x' }; find(r, 'the-guardian').rights.headline = { status: 'confirmed', basis: 'written-permission', clause: 'x' }; find(r, 'the-guardian').termsUrl = 'https://example.com/t'; find(r, 'the-guardian').feeds = [{ url: 'https://example.com/f', verified: false }]; }, 'written-permission-not-granted');
rejects('S5 duplicate source ids', r => { r.sources.push(structuredClone(r.sources[0])); }, 'duplicate-id');
rejects('S6 unknown fields are rejected', r => { r.sources[0].notes = 'x'; }, 'unexpected-field');
rejects('S7 a confirmed headline needs a terms URL', r => { find(r, 'global-voices').termsUrl = null; }, 'confirmed-without-terms-url');
rejects('S8 an excerpt needs the headline right', r => { find(r, 'global-voices').rights.headline = { status: 'pending', basis: 'none', clause: 'x' }; }, 'excerpt-without-headline');
rejects('S9 an archived terms record needs its hash', r => { find(r, 'gov-uk').evidence.termsArchive = { status: 'archived' }; }, 'archive-incomplete');
rejects('S10 a non-confirmed right cannot claim a licence basis', r => { find(r, 'the-guardian').rights.headline = { status: 'pending', basis: 'open-licence', clause: 'x' }; }, 'basis-without-confirmation');

test('S11 coverage counts independent organisations by ownership group', () => {
  const r = clone();
  r.sources.push({ ...structuredClone(find(r, 'mongabay')), id: 'mongabay-india', sections: ['business'] });
  assert.equal(coverage(r).independent.organisations, coverage(REAL).independent.organisations, 'a second title from one owner counts once');
});

test('S12 government sources never count as independent news', () => {
  const r = clone(); r.sources = r.sources.filter(s => s.sourceType !== 'independent-news');
  assert.equal(coverage(r).independent.organisations, 0);
  assert.equal(coverage(r).gate, 'not-met');
});

test('S13 the gate counts only sources with their evidence; the recorded-status count does not decide anything', () => {
  const r = clone();
  for (const s of r.sources) if (s.rights.headline.status === 'confirmed') s.evidence.termsArchive = { status: 'archived', sha256: 'a'.repeat(64), textSha256: 'b'.repeat(64), retrievedAt: '2026-11-28T12:00:00Z', url: s.termsUrl };
  assert.equal(coverage(r).gate, coverage(r, { recordedOnly: true }).informationalGate);
  r.sources.find(s => s.id === 'global-voices').evidence.termsArchive = { status: 'pending' };
  assert.ok(coverage(r).independent.organisations < coverage(r, { recordedOnly: true }).independent.organisations, 'without archived terms the source drops out of the gate but stays in the recorded count');
  assert.equal(coverage(r, { recordedOnly: true }).gate, null, 'the recorded-status count has no gate verdict');
  assert.equal(coverage(r, { strict: true }).gate, coverage(r).gate, 'the old strict option is now the default behaviour');
});

test('S14 the M0 verdict from the committed register (after the live check and the Tech Policy Press review)', () => {
  const asOf = '2026-12-01';
  const legal = coverage(REAL, { recordedOnly: true }), strict = coverage(REAL), active = coverage(REAL, { operational: true, asOf });
  assert.equal(legal.independent.organisations, 3, 'Global Voices, Mongabay, Liberty Investigates');
  assert.equal(legal.independent.meets, false, 'two short of the 5 required');
  // Science & Space no longer meets the three-source line on recorded status: NASA's text rights were narrowed to pending on 2 December 2026
  // (docs/sources/register-history/nasa-2026-12-02-text-rights-narrowed.md), so only Global Voices (recorded) and Mongabay remain.
  assert.deepEqual(legal.sectionsMeeting, ['uk', 'world']);
  assert.equal(strict.independent.organisations, 3);
  // Activity needs a recent check AND a newest-item date inside the 30-day window. Two independent sources carry both
  // (newest items from the 2026-12-01 verification run); Liberty Investigates is verified stale and Tech Policy Press has no
  // confirmed headline right. Nothing is counted on a recorded status alone.
  assert.equal(active.independent.organisations, 2, 'Global Voices and Mongabay');
  assert.equal(active.asOf, asOf);
  // The same record ten days later: the verification is older than the 7-day limit, so it is historical, not active.
  assert.equal(coverage(REAL, { operational: true, asOf: '2026-12-12' }).independent.organisations, 0, 'a stale check does not establish readiness');
  assert.equal(legal.informationalGate, 'not-met');
  for (const c of [strict, active]) assert.equal(c.gate, 'not-met');
});

test('S15 operational status must be a known value', () => {
  const r = clone(); r.sources[0].operational = { status: 'fine', checkedAt: '2026-11-28', note: 'x' };
  assert.equal(validateRegister(r).ok, false);
});

test('S16 linkHosts must be hostnames', () => {
  const r = clone(); r.sources[0].linkHosts = ['https://evil.example/path'];
  assert.equal(validateRegister(r).ok, false);
  r.sources[0].linkHosts = ['science.feedback.org'];
  assert.equal(validateRegister(r).ok, true);
});
