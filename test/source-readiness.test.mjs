// Source readiness: stages are counted separately and never inferred from one another. Thresholds and the
// definition of "active" come from the shared coverage policy; a stale record never establishes readiness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readiness, purposeStatus, rightState, PURPOSES } from '../src/sources/readiness.mjs';
import { coverage } from '../src/sources/register.mjs';
import { COVERAGE_POLICY, activityState } from '../src/sources/coverage-policy.mjs';

const REAL = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const TAX = JSON.parse(readFileSync(new URL('../config/taxonomy.json', import.meta.url), 'utf8'));
const CAND = JSON.parse(readFileSync(new URL('../config/source-candidates.json', import.meta.url), 'utf8'));
const AS_OF = '2026-11-30';
const base = id => structuredClone(REAL.sources.find(s => s.id === id));

// A one-source register built from a real, fully-confirmed entry, then edited per test.
function regOf(mutate, from = 'mongabay') {
  const reg = structuredClone(REAL);
  const s = base(from);
  mutate(s);
  reg.sources = [s];
  return { reg, s };
}
const rd = (reg, o = {}) => readiness(reg, TAX, { asOf: AS_OF, ...o });
const pending = { status: 'pending', basis: 'none', clause: 'x' };
const grant = { status: 'confirmed', basis: 'written-permission', clause: 'x' };
const PIPE = ['fetch', 'analyse', 'group', 'headline', 'excerpt'];
const op = (status, checkedAt, newestItemAt, note = 'x') => ({ status, checkedAt, note, ...(newestItemAt ? { newestItemAt } : {}) });
const live = (s, o) => { s.operational = o; };

test('R1 a verified, active feed says nothing about rights', () => {
  const { reg, s } = regOf(s => {
    for (const r of PIPE) s.rights[r] = structuredClone(pending);
    s.feeds = [{ url: 'https://example.org/feed', verified: true }];
    live(s, op('active', '2026-11-30', '2026-11-29'));
    s.evidence = { termsArchive: { status: 'pending' }, writtenPermission: { status: 'not-requested' } };
  });
  const r = rd(reg);
  assert.deepEqual(r.stages.accessible, [s.id]);
  assert.deepEqual(r.stages.recentlyVerifiedActive, [s.id]);
  for (const k of ['headlineRightConfirmed', 'pipelineRightsConfirmed', 'groupingPermitted', 'displayPermitted', 'excerptsPermitted', 'evaluationPermitted', 'rightsConfirmedAndActive'])
    assert.deepEqual(r.stages[k], [], k);
  assert.deepEqual(r.stages.activeButRightsPending, [s.id]);
});

test('R2 confirmed rights with no archived terms are not counted as permitted', () => {
  const { reg } = regOf(s => { s.evidence = { termsArchive: { status: 'pending' }, writtenPermission: { status: 'not-requested' } }; });
  const r = rd(reg);
  assert.equal(r.stages.headlineRightConfirmed.length, 1, 'the right is recorded as confirmed');
  assert.deepEqual(r.stages.displayPermitted, [], 'but display is permitted only with evidence');
  assert.deepEqual(r.stages.groupingPermitted, []);
  assert.equal(r.purposes.display.blockedBy.headline['confirmed-without-evidence'], 1, 'and the report says why');
});

test('R3 rights-confirmed and active are separate counts', () => {
  const { reg, s } = regOf(s => live(s, op('stale', '2026-11-30')));
  const r = rd(reg);
  assert.deepEqual(r.stages.rightsConfirmedNotActive, [s.id]);
  assert.deepEqual(r.stages.rightsConfirmedAndActive, []);
  assert.deepEqual(r.stages.recentlyVerifiedActive, []);
});

test('R4 a verified feed that was found moved, blocked or missing is not accessible', () => {
  for (const status of ['moved', 'blocked', 'not-found']) {
    const { reg, s } = regOf(s => { s.feeds = [{ url: 'https://example.org/f', verified: true }]; live(s, op(status, '2026-11-30')); });
    const r = rd(reg);
    assert.ok(!r.stages.accessible.includes(s.id), status);
    assert.ok(r.stages.notAccessible.includes(s.id), status);
  }
});

test('R5 evaluation is zero unless an evaluate right is recorded, and its absence is reported as absent', () => {
  const { reg } = regOf(() => {});
  const r = rd(reg);
  assert.equal(r.counts.evaluationPermitted, 0);
  assert.deepEqual(r.byRightState.evaluate, { confirmed: 0, pending: 0, 'not-permitted': 0, absent: 1 });
  assert.match(r.notes.evaluation, /no evaluate right yet/);
});

test('R6 grouping permission does not imply evaluation, display, or the reverse', () => {
  const { reg } = regOf(s => { s.rights.headline = structuredClone(pending); });
  const r = rd(reg);
  assert.equal(r.counts.groupingPermitted, 1, 'grouping without headline');
  assert.equal(r.counts.displayPermitted, 0, 'display needs its own right');
  assert.equal(r.counts.evaluationPermitted, 0);
  const g = regOf(s => { s.rights.group = structuredClone(pending); s.rights.evaluate = structuredClone(grant); });
  assert.equal(rd(g.reg).counts.displayPermitted, 1, 'display does not need group');
  assert.equal(rd(g.reg).counts.evaluationPermitted, 0, 'evaluate without group is not eligible');
});

test('R7 evaluation needs every prerequisite: fetch, analyse, group and evaluate, each with evidence', () => {
  const withEval = mutate => regOf(s => { s.rights.evaluate = structuredClone(grant); mutate(s); }).reg;
  const ev = reg => rd(reg).counts.evaluationPermitted;
  assert.equal(ev(withEval(s => { s.evidence.writtenPermission = { status: 'granted' }; })), 1, 'all four rights evidenced (evaluate by permission)');
  assert.equal(ev(withEval(() => {})), 0, 'evaluate confirmed by written permission that is not granted');
  for (const r of ['fetch', 'analyse', 'group']) assert.equal(ev(withEval(s => { s.evidence.writtenPermission = { status: 'granted' }; s.rights[r] = structuredClone(pending); })), 0, `${r} pending`);
  assert.equal(ev(withEval(s => { s.evidence.writtenPermission = { status: 'granted' }; s.evidence.termsArchive = { status: 'pending' }; })), 0, 'terms not archived, so fetch/analyse/group lack evidence');
  const need = PURPOSES.evaluation.requires;
  assert.deepEqual(need, ['fetch', 'analyse', 'group', 'evaluate']);
});

test('R8 summarisation, training and redistribution are reported as not recorded, never as zero permitted', () => {
  const r = rd(structuredClone(REAL));
  for (const k of ['summarisation', 'ai-training', 'dataset-redistribution']) assert.ok(k in r.notRecorded, k);
  assert.ok(!Object.keys(r.counts).some(k => /summaris|training|redistribut/i.test(k)));
  assert.ok(!('summarisation' in r.purposes) && !('ai-training' in r.purposes));
});

test('R9 the independent-organisation gate figures equal coverage(), at the same date', () => {
  const r = rd(structuredClone(REAL));
  const gate = coverage(REAL), liveCov = coverage(REAL, { operational: true, asOf: AS_OF }), recorded = coverage(REAL, { recordedOnly: true });
  assert.equal(r.independent.displayEligible, gate.independent.organisations);
  assert.equal(r.independent.displayEligibleAndActive, liveCov.independent.organisations);
  assert.equal(r.independent.headlineConfirmed, recorded.independent.organisations, 'the recorded-status count is reported separately');
  assert.equal(r.gate.displayEligible, gate.gate);
  assert.equal(r.gate.displayEligibleAndActive, liveCov.gate);
  assert.equal(recorded.gate, null, 'the recorded-status count has no gate verdict');
});

test('R10 a taxonomy launch section with no registered source reports zero, not absence', () => {
  const r = rd(structuredClone(REAL));
  const d = r.sections.find(x => x.section === 'defence-aerospace');
  assert.ok(d, 'the section is listed');
  assert.equal(d.inRegister, false);
  assert.equal(d.candidates + d.rightsConfirmed + d.active + d.groupingPermitted + d.evaluationPermitted, 0);
});

test('R11 every list is drawn from registered ids, and counts equal list lengths', () => {
  const r = rd(structuredClone(REAL));
  const ids = new Set(REAL.sources.map(s => s.id));
  for (const [k, list] of Object.entries(r.stages)) {
    assert.equal(r.counts[k], list.length, k);
    for (const id of list) assert.ok(ids.has(id), `${k}: ${id}`);
  }
  const total = Object.values(r.activity).reduce((n, l) => n + l.length, 0);
  assert.equal(total, REAL.sources.length, 'every source is in exactly one activity state');
});

test('R12 the report does not modify the register or the candidates it reads', () => {
  const reg = structuredClone(REAL), cand = structuredClone(CAND), b1 = JSON.stringify(reg), b2 = JSON.stringify(cand);
  readiness(reg, TAX, { candidates: cand, asOf: AS_OF });
  assert.equal(JSON.stringify(reg), b1);
  assert.equal(JSON.stringify(cand), b2);
});

test('R13 the real register records no evaluation permission and no summarisation right today', () => {
  const r = rd(structuredClone(REAL));
  assert.equal(r.counts.evaluationPermitted, 0);
  assert.ok(REAL.sources.every(s => !(s.rights && (s.rights.summarise || s.rights.evaluate))));
});

// ---- policy: thresholds are not hard-coded in the report ----

test('R14 the active-organisation target is the approved five, from the shared policy', () => {
  assert.equal(COVERAGE_POLICY.activeIndependentOrganisations, 5);
  const r = rd(structuredClone(REAL));
  assert.equal(r.independent.activeNeeded, 5, 'not the old 2');
  assert.equal(r.independent.needed, COVERAGE_POLICY.independentOrganisations);
  assert.equal(r.policy.activityWindowDays, 30);
  assert.equal(r.gate.displayEligibleAndActive, 'not-met', 'two active organisations is not five');
});

test('R15 the five-active threshold can only be met by five distinct owners with rights AND recent activity', () => {
  const reg = structuredClone(REAL);
  reg.sources = ['global-voices', 'mongabay', 'liberty-investigates', 'the-conversation-uk', 'opendemocracy'].map((id, k) => {
    const s = base(id);
    for (const r of ['fetch', 'analyse', 'group', 'headline']) s.rights[r] = structuredClone(REAL.sources.find(x => x.id === 'mongabay').rights[r]);
    s.evidence = structuredClone(REAL.sources.find(x => x.id === 'mongabay').evidence);
    s.feeds = [{ url: `https://example.org/${k}`, verified: true }];
    live(s, op('active', '2026-11-29', '2026-11-28'));
    return s;
  });
  const meets = () => coverage(reg, { operational: true, asOf: AS_OF }).independent.meets;
  assert.equal(rd(reg).independent.displayEligibleAndActive, 5);
  assert.equal(meets(), true, 'five distinct owners, rights and recent activity (the section-depth part of the gate is separate)');
  reg.sources[4].ownerGroup = reg.sources[0].ownerGroup;
  assert.equal(rd(reg).independent.displayEligibleAndActive, 4, 'a shared owner is one organisation');
  assert.equal(meets(), false);
  live(reg.sources[3], op('active', '2026-11-29', '2026-09-01'));
  assert.equal(rd(reg).independent.displayEligibleAndActive, 3, 'an item older than 30 days is not activity');
});

// ---- operational freshness ----

test('R16 the activity states are distinguished, and only recently-verified-active is active', () => {
  const mk = (o, status = 'active') => activityState({ operational: o ? { status, checkedAt: o[0], note: 'x', ...(o[1] ? { newestItemAt: o[1] } : {}) } : undefined }, AS_OF);
  assert.equal(mk(null).state, 'unchecked');
  assert.equal(mk(['2026-11-29']).state, 'active-undated');
  assert.equal(mk(['2026-11-29', '2026-11-25']).state, 'recently-verified-active');
  assert.equal(mk(['2026-11-15', '2026-11-14']).state, 'historical-active', 'verified 15 days ago, past the 7-day limit');
  assert.equal(mk(['2026-11-29', '2026-10-01']).state, 'verified-inactive', 'newest item already older than 30 days at the check');
  assert.equal(mk(['2026-11-29'], 'stale').state, 'verified-inactive', 'a check that worked and found the feed stale');
  assert.equal(mk(['2026-11-29'], 'blocked').state, 'blocked', 'a refused check is not evidence of inactivity');
  for (const st of ['moved', 'not-found', 'unreachable', 'unverifiable']) assert.equal(mk(['2026-11-29'], st).state, 'unreachable', `${st}: a failed check is not evidence of inactivity`);
  assert.equal(mk(['2026/11/29', '2026-11-25']).state, 'unchecked', 'a malformed date is never active');
  assert.equal(mk(['2026-11-29', 'yesterday']).state, 'unchecked');
  assert.equal(mk(['2026-12-05', '2026-12-04']).state, 'unchecked', 'a check dated after the as-of date is not evidence');
  for (const st of ['unchecked', 'active-undated', 'historical-active', 'verified-inactive']) assert.equal(mk(st === 'unchecked' ? null : st === 'active-undated' ? ['2026-11-29'] : st === 'historical-active' ? ['2026-11-15', '2026-11-14'] : ['2026-11-29'], st === 'verified-inactive' ? 'blocked' : 'active').active, false, st);
});

test('R17 a stale recorded "active" status stops establishing readiness as time passes, without changing any right', () => {
  const reg = structuredClone(REAL);
  const now = rd(reg), later = readiness(reg, TAX, { asOf: '2026-12-20' });
  assert.ok(now.counts.rightsConfirmedAndActive >= 2);
  assert.equal(later.counts.rightsConfirmedAndActive, 0, 'same record, 20 days later: nothing is verified-active');
  assert.ok(later.activityCounts['historical-active'] >= 2, 'reported as historical, not dropped');
  assert.equal(later.counts.headlineRightConfirmed, now.counts.headlineRightConfirmed, 'rights are untouched by age');
  assert.deepEqual(later.stages.displayPermitted, now.stages.displayPermitted);
  assert.equal(later.gate.displayEligibleAndActive, 'not-met');
  assert.equal(JSON.stringify(reg), JSON.stringify(REAL), 'no register change');
});

test('R18 an item older than 30 days never counts, whether it was old at the check or aged out since', () => {
  const old = regOf(s => live(s, op('active', '2026-11-30', '2026-10-25')));
  assert.equal(rd(old.reg).activity['verified-inactive'].length, 1, 'already 36 days old when checked');
  const aged = regOf(s => live(s, op('active', '2026-11-29', '2026-10-31')));
  assert.equal(readiness(aged.reg, TAX, { asOf: '2026-11-30' }).activity['recently-verified-active'].length, 1, '30 days old at the check, inside the window');
  const r = readiness(aged.reg, TAX, { asOf: '2026-12-02' });
  assert.equal(r.activity['historical-active'].length, 1, 'check is 3 days old but the item is now 32 days old');
  assert.equal(r.counts.rightsConfirmedAndActive, 0);
});

test('R19 a recorded "active" with no newest-item date is active-undated, not active', () => {
  const { reg, s } = regOf(s => live(s, op('active', '2026-11-30')));
  const r = rd(reg);
  assert.deepEqual(r.activity['active-undated'], [s.id]);
  assert.deepEqual(r.stages.recordedActive, [s.id], 'still reported as the recorded status');
  assert.deepEqual(r.stages.recentlyVerifiedActive, []);
  assert.deepEqual(r.stages.rightsConfirmedAndActive, []);
});

// ---- permission-state reporting ----

test('R20 pending, not-permitted, absent and confirmed are four distinct states and sum to the register', () => {
  const r = rd(structuredClone(REAL));
  for (const [right, st] of Object.entries(r.byRightState)) assert.equal(st.confirmed + st.pending + st['not-permitted'] + st.absent, REAL.sources.length, right);
  const s = base('mongabay'); delete s.rights.embed; s.rights.images = { ...s.rights.images, status: 'not-permitted' };
  assert.equal(rightState(s, 'embed'), 'absent');
  assert.equal(rightState(s, 'images'), 'not-permitted');
  assert.equal(rightState({ rights: { fetch: pending } }, 'fetch'), 'pending');
  assert.equal(rightState(base('mongabay'), 'fetch'), 'confirmed');
  assert.ok(r.byRightState.images['not-permitted'] > 0 && r.byRightState.fetch.pending > 0, 'real data shows more than one state');
});

test('R21 an evaluation-ready source needs every prerequisite, and the report names what is missing', () => {
  const s = base('mongabay');
  const p = purposeStatus(s, 'evaluation');
  assert.equal(p.eligible, false);
  assert.deepEqual(p.missing, [{ right: 'evaluate', state: 'absent', evidenced: null }]);
  const t = base('tech-policy-press');
  const miss = purposeStatus(t, 'evaluation').missing.map(m => `${m.right}:${m.state}`);
  assert.deepEqual(miss, ['fetch:pending', 'analyse:pending', 'group:pending', 'evaluate:absent']);
  const r = rd(structuredClone(REAL));
  assert.ok(r.purposes.evaluation.oneStepAway.evaluate.includes('mongabay'), 'mongabay is one right short');
  assert.ok(!r.purposes.evaluation.oneStepAway.evaluate.includes('tech-policy-press'));
});

test('R22 per-source eligibility is complete, not a single right, and excerpts need the excerpt right too', () => {
  const r = rd(structuredClone(REAL));
  const m = r.sources.find(x => x.id === 'mongabay'), g = r.sources.find(x => x.id === 'global-voices');
  assert.equal(m.eligible.display, true);
  assert.equal(m.eligible.excerpts, false, 'mongabay excerpt right is pending');
  assert.equal(g.eligible.excerpts, true);
  assert.equal(g.eligible.evaluation, false);
  assert.equal(g.launchEligible, true);
  assert.equal(r.sources.find(x => x.id === 'tech-policy-press').launchEligible, false);
});

// ---- research candidates stay separate ----

test('R23 research candidates are reported apart and never counted in any stage, purpose or gate', () => {
  const without = rd(structuredClone(REAL)), withC = rd(structuredClone(REAL), { candidates: CAND });
  assert.deepEqual(withC.counts, without.counts);
  assert.deepEqual(withC.purposes, without.purposes);
  assert.deepEqual(withC.independent, without.independent);
  assert.deepEqual(withC.gate, without.gate);
  assert.equal(withC.research.countedInAnyFigureAbove, 0);
  assert.equal(withC.research.unregistered, CAND.candidates.length);
  assert.equal(without.research, null);
});

test('R24 a candidate that is already registered is flagged and not double-counted; a same-owner candidate is flagged', () => {
  const cand = structuredClone(CAND);
  cand.candidates.push({ ...cand.candidates[0], id: 'mongabay' });
  const r = rd(structuredClone(REAL), { candidates: cand });
  assert.deepEqual(r.research.overlapWithRegister, ['mongabay']);
  assert.equal(r.research.unregistered, CAND.candidates.length, 'the overlapping one is not an unregistered candidate');
  const own = r.research.sameOwnerAsRegistered.map(x => x.id);
  assert.ok(own.includes('mod-news') && own.includes('dstl'), 'MOD News and Dstl share the gov-uk owner');
  assert.equal(r.research.sameOwnerAsRegistered.find(x => x.id === 'mod-news').registeredSource, 'gov-uk');
});

test('R25 research candidates carry status counts, and none is rights-confirmed', () => {
  const r = rd(structuredClone(REAL), { candidates: CAND });
  assert.equal(Object.values(r.research.byStatus).reduce((a, b) => a + b, 0), r.research.unregistered);
  for (const k of Object.keys(r.research.byStatus)) assert.ok(!/confirmed|permitted/.test(k), k);
  const def = r.sections.find(x => x.section === 'defence-aerospace');
  assert.equal(def.candidates, 0, 'no registered source in defence-aerospace');
  assert.ok(def.researchCandidates >= 3, 'research candidates shown in their own column');
});
