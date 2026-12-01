// The launch gate and the readiness report share one eligibility rule (src/sources/eligibility.mjs), and one
// activity policy with inclusive date boundaries (src/sources/coverage-policy.mjs). A source that is not
// permitted to take part in the pipeline cannot be counted toward launch, whatever else is recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coverage, validateRegister, SECTIONS } from '../src/sources/register.mjs';
import { readiness } from '../src/sources/readiness.mjs';
import { gateEligible, purposeStatus, GATE_PURPOSE } from '../src/sources/eligibility.mjs';
import { activityState, COVERAGE_POLICY } from '../src/sources/coverage-policy.mjs';

const REAL = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const TEMPLATE = REAL.sources.find(s => s.id === 'mongabay');
const AS_OF = '2026-12-01';

// Five distinct independent owners, fully eligible and recently active, spread over three sections.
function register(edit = () => {}) {
  const reg = structuredClone(REAL);
  reg.sources = ['uk', 'world', 'science-space', 'uk', 'world'].map((sec, k) => {
    const s = structuredClone(TEMPLATE);
    Object.assign(s, { id: `src-${k}`, name: `Source ${k}`, ownerGroup: `owner-${k}`, sourceType: 'independent-news', sections: [sec] });
    s.rights.fetch = structuredClone(TEMPLATE.rights.headline); s.rights.fetch.status = 'confirmed';
    s.operational = { status: 'active', checkedAt: '2026-11-29', newestItemAt: '2026-11-28', note: 'test' };
    edit(s, k);
    return s;
  });
  return reg;
}
const gate = (reg, o = {}) => coverage(reg, { operational: true, asOf: AS_OF, ...o });
const orgs = (reg, o) => gate(reg, o).independent.organisations;

test('E0 the positive control: five eligible, active owners across three sections meet the owner requirement', () => {
  const reg = register();
  assert.equal(validateRegister(reg).ok, true, validateRegister(reg).errors.join());
  assert.equal(orgs(reg), 5);
  assert.equal(gate(reg).independent.meets, true);
});

test('E1 sources without a confirmed fetch right cannot satisfy the gate, even with a confirmed headline and evidence', () => {
  for (const state of ['pending', 'not-permitted']) {
    const reg = register(s => { s.rights.fetch = { status: state, basis: 'none', clause: 'not granted' }; });
    assert.equal(orgs(reg), 0, state);
    assert.equal(orgs(reg, { operational: false }), 0, `${state} without the activity check`);
    assert.equal(coverage(reg).gate, 'not-met');
    assert.equal(readiness(reg, null, { asOf: AS_OF }).independent.displayEligible, 0);
  }
  const some = register((s, k) => { if (k < 2) s.rights.fetch = { status: 'pending', basis: 'none', clause: 'x' }; });
  assert.equal(orgs(some), 3, 'two sources drop out; the other three still count');
  assert.equal(gate(some).independent.meets, false);
});

test('E2 a confirmed headline without its evidence is not counted', () => {
  const noArchive = register(s => { s.evidence.termsArchive = { status: 'pending' }; });
  assert.equal(orgs(noArchive), 0);
  const noBasis = register(s => { s.rights.headline.basis = 'none'; });
  assert.equal(orgs(noBasis), 0, 'a confirmed right with basis none has no evidence');
  const fetchNoEvidence = register(s => { s.rights.fetch.basis = 'none'; });
  assert.equal(orgs(fetchNoEvidence), 0, 'the fetch right needs its evidence too');
});

test('E3 written-permission rights count only when the permission is granted', () => {
  for (const status of ['not-requested', 'to-send', 'requested', 'refused']) {
    const reg = register(s => { s.rights.headline.basis = 'written-permission'; s.rights.fetch.basis = 'written-permission'; s.evidence.writtenPermission = { status, ref: 'wp-test' }; });
    assert.equal(orgs(reg), 0, status);
  }
  const granted = register(s => { s.rights.headline.basis = 'written-permission'; s.rights.fetch.basis = 'written-permission'; s.evidence.writtenPermission = { status: 'granted', ref: 'wp-test' }; });
  assert.equal(orgs(granted), 5);
});

test('E4 a not-permitted or pending headline right is never counted', () => {
  for (const status of ['pending', 'not-permitted']) assert.equal(orgs(register(s => { s.rights.headline = { status, basis: 'none', clause: 'x' }; s.rights.excerpt = { status, basis: 'none', clause: 'x' }; })), 0, status);
});

test('E5 grouping, excerpt and evaluation rights are reported separately and do not decide the display gate', () => {
  const reg = register(s => { s.rights.analyse = { status: 'pending', basis: 'none', clause: 'x' }; s.rights.group = { status: 'pending', basis: 'none', clause: 'x' }; });
  assert.equal(GATE_PURPOSE, 'display');
  assert.equal(orgs(reg), 5, 'the pipeline displays a source without the group right (grouped by exact URL only)');
  const r = readiness(reg, null, { asOf: AS_OF });
  assert.equal(r.counts.displayPermitted, 5);
  assert.equal(r.counts.groupingPermitted, 0, 'but it is not grouping-eligible');
  assert.equal(r.counts.evaluationPermitted, 0);
});

test('E6 the gate and the report admit exactly the same sources, over every combination of fetch, headline and evidence', () => {
  const states = ['confirmed', 'pending', 'not-permitted'], bases = ['public-licence-terms', 'written-permission', 'none'];
  const archive = [{ status: 'archived', sha256: 'a'.repeat(64), textSha256: 'b'.repeat(64), retrievedAt: '2026-11-28T12:00:00Z', url: 'https://example.org/terms' }, { status: 'pending' }];
  const permission = ['granted', 'requested', 'not-requested'];
  const reg = structuredClone(REAL); reg.sources = [];
  let n = 0;
  for (const f of states) for (const h of states) for (const fb of bases) for (const hb of bases) for (const a of archive) for (const w of permission) {
    const s = structuredClone(TEMPLATE);
    Object.assign(s, { id: `c${n}`, ownerGroup: `o${n}`, sourceType: 'independent-news', sections: [...SECTIONS] });
    s.rights.fetch = { status: f, basis: fb, clause: 'x' }; s.rights.headline = { status: h, basis: hb, clause: 'x' };
    s.evidence.termsArchive = a; s.evidence.writtenPermission = { status: w, ref: 'wp-x' };
    s.operational = { status: 'active', checkedAt: '2026-11-29', newestItemAt: '2026-11-28', note: 'x' };
    reg.sources.push(s); n++;
  }
  const fromGate = new Set(Object.values(coverage(reg).perSection).flatMap(x => x.sources));
  const fromReport = new Set(readiness(reg, null, { asOf: AS_OF }).stages.displayPermitted);
  const fromRule = new Set(reg.sources.filter(gateEligible).map(s => s.id));
  assert.equal(n, 3 * 3 * 3 * 3 * 2 * 3);
  assert.deepEqual([...fromGate].sort(), [...fromReport].sort());
  assert.deepEqual([...fromGate].sort(), [...fromRule].sort());
  assert.ok(fromGate.size > 0 && fromGate.size < n, `some but not all pass (${fromGate.size} of ${n})`);
  for (const s of reg.sources) {
    const needFetch = s.rights.fetch.status === 'confirmed' && s.rights.fetch.basis !== 'none';
    assert.equal(gateEligible(s), purposeStatus(s, 'display').eligible);
    if (s.rights.fetch.status !== 'confirmed') assert.equal(fromGate.has(s.id), false, 'no fetch right, never counted');
    if (!needFetch) assert.equal(fromGate.has(s.id), false);
  }
  const active = new Set(readiness(reg, null, { asOf: AS_OF }).stages.rightsConfirmedAndActive);
  const activeGate = new Set(Object.values(coverage(reg, { operational: true, asOf: AS_OF }).perSection).flatMap(x => x.sources));
  assert.deepEqual([...active].sort(), [...activeGate].sort(), 'the same with the activity check');
});

test('E7 the recorded-status count is informational: it has no verdict and cannot be read as the gate', () => {
  const reg = register(s => { s.rights.fetch = { status: 'pending', basis: 'none', clause: 'x' }; s.evidence.termsArchive = { status: 'pending' }; });
  const rec = coverage(reg, { recordedOnly: true });
  assert.equal(rec.independent.organisations, 5, 'status words alone would have counted all five');
  assert.equal(rec.gate, null);
  assert.equal(rec.basis, 'recorded-status-only');
  assert.equal(coverage(reg).independent.organisations, 0);
  assert.equal(coverage(reg).basis, 'display-eligible');
});

// ---- date boundaries ----
const st = (checkedAt, newestItemAt, status = 'active') => activityState({ operational: { status, checkedAt, newestItemAt, note: 'x' } }, AS_OF).state;
const daysBefore = (n, from = AS_OF) => new Date(Date.parse(`${from}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

test('E8 boundaries are inclusive and use whole UTC days: 7 days since the check and 30 days old still count, one more does not', () => {
  assert.equal(COVERAGE_POLICY.verificationMaxAgeDays, 7);
  assert.equal(COVERAGE_POLICY.activityWindowDays, 30);
  assert.equal(st(AS_OF, daysBefore(1)), 'recently-verified-active', 'checked today');
  assert.equal(st(daysBefore(7), daysBefore(8)), 'recently-verified-active', 'checked exactly 7 days ago');
  assert.equal(st(daysBefore(8), daysBefore(9)), 'historical-active', 'checked 8 days ago');
  assert.equal(st(AS_OF, daysBefore(30)), 'recently-verified-active', 'newest item exactly 30 days old');
  assert.equal(st(AS_OF, daysBefore(31)), 'verified-inactive', 'newest item 31 days old at the check');
  assert.equal(st(daysBefore(1), daysBefore(31)), 'historical-active', 'exactly 30 days old when checked yesterday (counted then), 31 days old now (not current)');
});

test('E8b a check that was fine but whose item has since aged past the window is historical, with the same boundary', () => {
  assert.equal(st(daysBefore(2), daysBefore(31)), 'historical-active', 'checked 2 days ago, item was 29 days old then and is 31 now');
  assert.equal(st(daysBefore(2), daysBefore(30)), 'recently-verified-active', 'item is exactly 30 days old now');
});

test('E8c an invalid or future date is never active', () => {
  for (const [c, n] of [['2026-13-40', '2026-11-28'], ['30/11/2026', '2026-11-28'], ['2026-11-29', 'not-a-date'], ['2026-11-29T10:00:00Z', '2026-11-28'], ['', '2026-11-28'], [undefined, undefined]])
    assert.equal(st(c, n), 'unchecked', `${c} ${n}`);
  assert.equal(st(daysBefore(-1), daysBefore(2)), 'unchecked', 'a check dated after the as-of date');
  assert.throws(() => activityState({ operational: { status: 'active', checkedAt: AS_OF, note: 'x' } }, 'later'), /YYYY-MM-DD/);
});

test('E9 only a check that worked and found the feed stale is evidence of inactivity', () => {
  assert.equal(st(AS_OF, '2026-01-01', 'stale'), 'verified-inactive');
  assert.equal(st(AS_OF, undefined, 'blocked'), 'blocked');
  for (const status of ['moved', 'not-found', 'unreachable', 'unverifiable']) assert.equal(st(AS_OF, undefined, status), 'unreachable', status);
  const reg = register(s => { s.operational.status = 'unverifiable'; });
  assert.equal(orgs(reg), 0, 'a failed check does not establish activity');
  assert.equal(readiness(reg, null, { asOf: AS_OF }).activityCounts['verified-inactive'], 0, 'and is not reported as inactive');
  assert.equal(readiness(reg, null, { asOf: AS_OF }).activityCounts.unreachable, 5);
  assert.equal(validateRegister(reg).ok, true, 'the register accepts the new status words');
});

test('E10 Liberty Investigates: a completed check found the feed stale, which is not evidence the publisher stopped, and the earlier unverifiable history is kept', () => {
  const lib = REAL.sources.find(s => s.id === 'liberty-investigates');
  const a = activityState(lib, AS_OF);
  assert.equal(lib.operational.status, 'stale');
  assert.equal(a.state, 'verified-inactive');
  assert.match(lib.operational.note, /2020-01-21/, 'the newest item date is preserved');
  assert.match(lib.operational.note, /unverifiable/, 'the earlier unverifiable record is kept in the history');
  assert.match(lib.operational.note, /2026-09-29/, 'the earlier site evidence is preserved');
  assert.match(lib.operational.note, /Not evidence the publisher stopped publishing/);
});

test('E11 the approved interim restriction: GOV.UK excerpts are held, and no right was added or upgraded to do it', () => {
  const gov = REAL.sources.find(s => s.id === 'gov-uk');
  assert.equal(gov.rights.excerpt.status, 'pending');
  assert.equal(gov.rights.excerpt.basis, 'none');
  assert.match(gov.rights.excerpt.clause, /Interim restriction/);
  assert.equal(gov.rights.images.status, 'pending');
  for (const r of ['fetch', 'analyse', 'group', 'headline']) assert.equal(gov.rights[r].status, 'confirmed', `${r} is unchanged`);
  assert.equal(purposeStatus(gov, 'excerpts').eligible, false);
  assert.equal(purposeStatus(gov, 'display').eligible, true, 'display is unchanged');
});
