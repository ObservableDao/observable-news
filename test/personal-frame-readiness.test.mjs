// U1 corrections, finding D (14 December 2026): the readiness the bar shows must agree with what a Refresh pressed at that moment would actually do.
// For mixed fictional configurations, readiness is worked out (no request, nothing written), then one standing Refresh is run on the offline seam at
// the same moment, and each source's readiness is compared with its outcome: due -> read, not due -> not due, held -> held, deferred -> deferred, and
// each "not refreshable" reason -> the same refusal (an identifier that cannot be built is refused by the Refresh before any request, recorded as a
// failed batch). The collection rules are not changed by any of this. Fictional sources, temporary homes and the in-process network only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as F from '../src/personal/app/frame.mjs';
import { atomicWrite, rel } from '../src/personal/app/home.mjs';
import { source, standingHome, fictionalNetwork, simulateStanding, nextSimulatedStart, cli } from './standing-refresh-support.mjs';
import { readRefreshOnOpen } from '../src/personal/app/refresh-on-open.mjs';
import { standingReadiness } from '../src/personal/app/real-run.mjs';
import { FETCH_STATE_FILE, readFetchState } from '../src/personal/app/fetch-state.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

installNetworkGuard();
const DAY = 86_400_000;

// Readiness at `offset` from now, with nothing written; then the Refresh at the same moment. Returns both, per source.
// Refresh on open (15 December 2026): each test also runs with the trigger "open": Refresh on open is turned on at the command line once every
// source is granted (its typed confirmation), and each Refresh is then the one a session start makes, narrowed to the approvals confirmed then. Every
// gate must behave exactly as for a press.
const TRIGGERS = ['press', 'open'];
async function homeFor(trigger, ...a) {
  const h = await standingHome(...a);
  if (trigger === 'open') { const r = await cli(['refresh-on-open', '--home', h.home, '--enable'], { ask: async () => 'enable' }); assert.equal(r.r.recorded, true, r.text); }
  return h;
}
async function readinessThenRefresh(h, net, { offset = 0, trigger = 'press' } = {}) {
  const files = ['state/health.json', FETCH_STATE_FILE].map(f => { try { return [f, readFileSync(join(h.home, f), 'utf8'), statSync(join(h.home, f)).mtimeMs]; } catch { return [f, null, null]; } });
  // At the moment the simulated Refresh below starts (simulated time only moves forward across the Refreshes of one process, so this is later than
  // the wall clock once an earlier test in this file has run one).
  const sent = net.log.length, r = standingReadiness(h.ctx, { now: nextSimulatedStart() + offset });
  assert.equal(net.log.length, sent, 'readiness sends nothing');
  for (const [f, text, m] of files) { let now = null; try { now = readFileSync(join(h.home, f), 'utf8'); } catch { /* absent */ } assert.equal(now, text, `readiness wrote nothing to ${f}`); if (m !== null) assert.equal(statSync(join(h.home, f)).mtimeMs, m); }
  const only = trigger === 'open' ? [...readRefreshOnOpen(h.ctx).confirmed] : null;
  if (trigger === 'open') assert.ok(only.length > 0, 'Refresh on open covers the approvals confirmed');
  const run = await simulateStanding(h.ctx, net, { wallOffset: () => offset, onlyApprovals: only });
  return { r, outcomes: run.out.outcomes, requests: run.out.requests };
}
const expectedOutcome = x => x.state === 'due' ? 'read' : x.state === 'blocked' && /^identifier-/.test(x.reason) ? 'failed' : x.state;
function agree(r, outcomes, label) {
  assert.ok(r.sources, `${label}: readiness known (${JSON.stringify(r)})`);
  assert.deepEqual(Object.keys(r.sources).sort(), Object.keys(outcomes).sort(), `${label}: the same sources`);
  for (const [id, x] of Object.entries(r.sources)) {
    const o = outcomes[id];
    assert.equal(o.outcome, expectedOutcome(x), `${label}: ${id} readiness ${JSON.stringify(x)} but the Refresh ${JSON.stringify(o)}`);
    if (x.state === 'blocked' && !/^identifier-/.test(x.reason)) assert.equal(o.reason, x.reason, `${label}: ${id} the same reason`);
    if (x.state === 'blocked' && /^identifier-/.test(x.reason)) assert.match(o.reason, /^batch-refused:/, `${label}: ${id} refused before any request`);
  }
}

for (const trigger of TRIGGERS) test(`FR-U1-D1 different profiles at one address: a grant refuses them, a later change to one is blocked alike by readiness and the Refresh, and the defensive same-origin rule is said as a possibility${trigger === 'open' ? ' [trigger: Refresh on open]' : ''}`, async () => {
  // Two sources at one address with the same profile, both granted; then beta's identification requirement is changed in the configuration.
  const h = await homeFor(trigger, [source('alpha', { host: 'shared.example', path: 'a.xml' }), source('beta', { host: 'shared.example', path: 'b.xml' }), source('gamma', { host: 'gamma.example' })]);
  const net = fictionalNetwork();
  const first = await readinessThenRefresh(h, net, { trigger }); agree(first.r, first.outcomes, 'aligned');
  assert.deepEqual(Object.values(first.r.sources).map(x => x.state), ['due', 'due', 'due']); assert.equal(first.r.estimatedRequests, 5, 'three feeds and two robots.txt');
  const cfg = JSON.parse(readFileSync(join(h.home, rel.config), 'utf8')); cfg.sources.find(x => x.id === 'beta').scope.identification.requirement = 'contact-url'; atomicWrite(h.ctx, rel.config, cfg);
  const second = await readinessThenRefresh(h, net, { offset: 61 * 60_000, trigger }); agree(second.r, second.outcomes, 'beta changed');
  assert.equal(second.r.sources.beta.state, 'blocked'); assert.equal(second.r.sources.beta.reason, 'approval-needs-review'); assert.equal(second.r.sources.alpha.state, 'due');
  // The same-origin rule itself (a Refresh blocks a source whose usable approval differs in profile from the batch's first) cannot be reached through
  // the approvals above; readiness applies the same planning function, and the bar words the risk as a possibility with no time.
  const r = F.readinessFrom({ a: { state: 'due', sharedOriginMismatch: true }, b: { state: 'blocked', reason: 'same-origin-mismatch', sharedOriginMismatch: true } }, { kind: 'standing', estimatedRequests: 2, maxRequests: 20 });
  const view = F.frameView({ now: Date.now(), readiness: r });
  assert.equal(view.state, 'ready'); assert.ok(view.more.includes('2 sources share an address with a source that has different limits, so they cannot all be read in the same refresh.'), JSON.stringify(view));
  assert.match(view.more.join(' '), /1 not refreshable now: its limits differ from another source at the same address\./); assert.doesNotMatch(F.subHtml(view), /Next eligible refresh/, 'no time is promised');
});

for (const trigger of TRIGGERS) test(`FR-U1-D2 several restrictions at once: a hold, a withdrawal, an identifier that cannot be used, an interval not reached and an approval that lapses${trigger === 'open' ? ' [trigger: Refresh on open]' : ''}`, async () => {
  const lapsing = source('epsilon', { host: 'epsilon.example' }); lapsing.evidence.termsArchive.retrievedAt = new Date(Date.now() - (730 - 5) * DAY).toISOString().slice(0, 10);
  const h = await homeFor(trigger, [source('alpha'), source('beta'), source('gamma', { requirement: 'contact-url' }), source('delta'), lapsing]);
  const net = fictionalNetwork();
  const first = await readinessThenRefresh(h, net, { trigger }); agree(first.r, first.outcomes, 'all due');
  assert.deepEqual(Object.values(first.r.sources).map(x => x.state), ['due', 'due', 'due', 'due', 'due']);
  // a hold on alpha; beta withdrawn; the identifier record no longer has the contact URL gamma needs; delta not due; epsilon's terms evidence lapses
  const fs = readFetchState(h.ctx); fs.sources.alpha = { ...fs.sources.alpha, hold: { code: 'suspended-http-403', httpStatus: 403, at: new Date().toISOString() } }; atomicWrite(h.ctx, FETCH_STATE_FILE, fs);
  await cli(['withdraw', '--home', h.home, '--source', 'beta']);
  atomicWrite(h.ctx, IDENTIFIER_RECORD, { activatedAt: new Date().toISOString(), contactRouteMonitored: false });
  const later = 10 * DAY;
  const fs2 = readFetchState(h.ctx); fs2.sources.delta = { ...fs2.sources.delta, lastRequestAt: Date.now() + later - 10 * 60_000 }; atomicWrite(h.ctx, FETCH_STATE_FILE, fs2);
  const second = await readinessThenRefresh(h, net, { offset: later, trigger }); agree(second.r, second.outcomes, 'restricted');
  const s = second.r.sources;
  assert.equal(s.alpha.state, 'held'); assert.equal(s.beta.state, 'blocked'); assert.match(s.beta.reason, /^approval-withdrawn$|^no-standing-approval$/);
  assert.equal(s.gamma.state, 'blocked'); assert.equal(s.gamma.reason, 'approval-needs-review', 'a contact URL removed from the identifier record moves the approval to review');
  assert.equal(s.delta.state, 'not-due'); assert.equal(s.epsilon.state, 'blocked'); assert.equal(s.epsilon.reason, 'approval-lapsed');
  assert.equal(second.requests, 0, 'nothing was due, so nothing was requested');
  const view = F.frameView({ now: Date.now() + later, readiness: F.readinessFrom(s, { kind: 'standing', estimatedRequests: second.r.estimatedRequests, maxRequests: second.r.maxRequests }) });
  assert.equal(view.state, 'not-due'); assert.match(view.key, /^Next eligible refresh: /); assert.deepEqual(view.warn, ['1 source suspended or held for review.']);
  assert.ok(view.more.includes('3 not refreshable now: its standing approval was withdrawn; its standing approval needs review; its standing approval has lapsed.'), JSON.stringify(view.more));
  assert.doesNotMatch(F.subHtml(view), /UTC|up to date/i);
});

for (const trigger of TRIGGERS) test(`FR-U1-D3 more than 19 feeds at one address: the 20th and 21st are deferred by readiness exactly as by the Refresh, with no time promised for them${trigger === 'open' ? ' [trigger: Refresh on open]' : ''}`, async () => {
  const list = Array.from({ length: 21 }, (_, i) => source(`s${String(i).padStart(2, '0')}`, { host: 'many.example', path: `f${i}.xml` }));
  const h = await homeFor(trigger, list);
  const net = fictionalNetwork();
  const first = await readinessThenRefresh(h, net, { trigger }); agree(first.r, first.outcomes, 'twenty-one at one address');
  const st = Object.values(first.r.sources).map(x => x.state);
  assert.equal(st.filter(x => x === 'due').length, 19); assert.equal(st.filter(x => x === 'deferred').length, 2);
  assert.equal(first.r.estimatedRequests, 20, '19 feeds and the robots.txt'); assert.ok(first.r.estimatedRequests <= first.r.maxRequests);
  const view = F.frameView({ now: Date.now(), readiness: F.readinessFrom(first.r.sources, { kind: 'standing', estimatedRequests: first.r.estimatedRequests, maxRequests: first.r.maxRequests }) });
  assert.equal(view.state, 'ready'); assert.ok(view.more.includes('2 sources will wait for a later refresh (more than 19 feeds at one address).'), JSON.stringify(view)); assert.doesNotMatch(view.more.join(' '), /Next eligible refresh/);
});

for (const trigger of TRIGGERS) test(`FR-U1-D4 an identifier record that is no longer valid: readiness says no source can be refreshed, as the Refresh refuses every batch before any request${trigger === 'open' ? ' [trigger: Refresh on open]' : ''}`, async () => {
  const h = await homeFor(trigger, [source('alpha'), source('beta', { requirement: 'contact-url' })]);
  const net = fictionalNetwork();
  atomicWrite(h.ctx, IDENTIFIER_RECORD, { activatedAt: 'not a date', contactRouteMonitored: false });
  const x = await readinessThenRefresh(h, net, { trigger }); agree(x.r, x.outcomes, 'identifier inactive');
  assert.deepEqual(Object.values(x.r.sources).map(v => v.reason), ['identifier-inactive', 'identifier-inactive']); assert.equal(x.requests, 0);
  const view = F.frameView({ now: Date.now(), readiness: F.readinessFrom(x.r.sources, { kind: 'standing', estimatedRequests: x.r.estimatedRequests, maxRequests: x.r.maxRequests }) });
  assert.equal(view.state, 'unavailable'); assert.equal(view.line, 'No source can be refreshed now.'); assert.equal(view.key, '2 not refreshable: the operator identifier is not active.');
});

for (const trigger of TRIGGERS) test(`FR-U1-D5 the request budget across several addresses: readiness says some due sources may wait, and the Refresh defers only sources readiness called due${trigger === 'open' ? ' [trigger: Refresh on open]' : ''}`, async () => {
  const list = []; for (const o of ['one', 'two', 'three']) for (let i = 0; i < 7; i++) list.push(source(`${o}${i}`, { host: `${o}.example`, path: `f${i}.xml` }));
  const h = await homeFor(trigger, list);
  const net = fictionalNetwork();
  const x = await readinessThenRefresh(h, net, { trigger });
  assert.equal(x.r.estimatedRequests, 24, '21 feeds and three robots.txt'); assert.equal(x.r.maxRequests, 20);
  const rd = F.readinessFrom(x.r.sources, { kind: 'standing', estimatedRequests: x.r.estimatedRequests, maxRequests: x.r.maxRequests }); assert.equal(rd.mayDefer, true);
  for (const [id, v] of Object.entries(x.r.sources)) { assert.equal(v.state, 'due', id); assert.ok(['read', 'deferred'].includes(x.outcomes[id].outcome), `${id}: ${JSON.stringify(x.outcomes[id])}`); }
  assert.ok(Object.values(x.outcomes).some(o => o.outcome === 'deferred'), 'the budget did defer some'); assert.ok(x.requests <= 20);
  const view = F.frameView({ now: Date.now(), readiness: rd });
  assert.ok(view.more.includes('A refresh sends at most 20 requests, so some due sources may wait for a later refresh.'), JSON.stringify(view)); assert.doesNotMatch(F.subHtml(view), /Next eligible refresh/);
  assert.equal(F.readinessFrom(x.r.sources, { kind: 'standing', estimatedRequests: 20, maxRequests: 20 }).mayDefer, false, 'exactly the budget is not a deferral');
});
