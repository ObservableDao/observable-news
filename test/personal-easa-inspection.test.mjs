// The EASA structure-only inspection tool, against FICTIONAL local responses only. No test can reach EASA: every request goes to a function defined
// here, and the network guard refuses anything else. Nothing here records an approval or activates an identifier outside a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { objectSha256 } from '../src/bundle/signature.mjs';
import { PLAN, PLAN_HASH, URLS, TOOL, loadApproval, preflight, runInspection, validateResult, InspectionRefused } from '../src/personal/inspect/easa-structure.mjs';
import { main } from '../scripts/inspect-easa-structure-personal.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { initPreviewHome, atomicWrite, readJson } from '../src/personal/app/home.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { APPROVALS_FILE } from '../src/personal/app/run-plan.mjs';

installNetworkGuard();
const NOW = new Date(Date.UTC(2026, 11, 10, 9, 0, 0));
const ID = { activatedAt: '2026-12-01T00:00:00Z', contactUrl: 'https://contact.example/observable', contactRouteMonitored: false };   // fictional, for tests only; the route is honestly not monitored
const HOME_ID = 'b'.repeat(24);
const APPROVAL = (over = {}) => ({ approval: { id: 'easa-structure-fictional-1', by: 'test', tool: TOOL, at: '2026-12-10', validFrom: '2026-12-10', validUntil: '2026-12-11', planHash: PLAN_HASH, urls: [...URLS], homeId: HOME_ID, ...over }, retired: [] });
const rss = items => `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Fictional</title>${items.map(i => `<item><title>Fictional title ${i}</title><link>https://fictional.example/${i}</link><dc:creator>Fictional Directorate ${i}</dc:creator><category>Fictional topic</category></item>`).join('')}</channel></rss>`;
const ROBOTS_OK = 'User-agent: *\nDisallow: /private/\n';
const body = s => ({ async *[Symbol.asyncIterator]() { yield Buffer.from(s); } });
// A fictional responder: answers by URL, and records every request made to it.
function responder(map) {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, ua: opts.headers['User-Agent'] }); const r = map[url]; if (!r) throw Object.assign(new Error('no such fictional address'), { code: 'ENOTFOUND' }); if (r.throw) throw r.throw; return { status: r.status, body: r.body !== undefined ? body(r.body) : null }; };
  return { fetchImpl, calls };
}
const OK = () => ({ [URLS[0]]: { status: 200, body: ROBOTS_OK }, [URLS[1]]: { status: 200, body: rss([1, 2]) }, [URLS[2]]: { status: 200, body: rss([3]) } });
const simClock = () => { let t = 0; const sleeps = []; return { clock: () => t, sleep: async ms => { sleeps.push(ms); t += ms; }, sleeps }; };
let spent = 0; const consumeOnce = () => { let used = false; return async () => { if (used) throw Object.assign(new Error('used'), { code: 'approval-already-used' }); used = true; spent++; }; };
const run = (map, o = {}) => { const r = responder(map), c = simClock(); return { ...r, ...c, p: runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, consume: consumeOnce(), version: '1.0.0', fetchImpl: r.fetchImpl, now: () => NOW, sleep: c.sleep, clock: c.clock, ...o }) }; };
const home = () => { const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'easa-home-')), 'home'), { harness: true }); atomicWrite(ctx, IDENTIFIER_RECORD, ID); return ctx; };

test('E1 the plan is the reviewed plan: pinned hash, three exact addresses on the EASA host, the reviewed limits', () => {
  assert.equal(objectSha256(PLAN), PLAN_HASH); assert.equal(PLAN_HASH, 'e23713ebe25de57b0daa2c6d6ea478d23c023a6175baa768a7a4fefab171a91c');
  assert.deepEqual(URLS, ['https://www.easa.europa.eu/robots.txt', 'https://www.easa.europa.eu/newsroom-and-events/news/feed.xml', 'https://www.easa.europa.eu/newsroom-and-events/press-releases/feed.xml']);
  assert.deepEqual(PLAN.limits, { maxRequests: 3, minSpacingMs: 2000, timeoutMs: 20000, robotsMaxBytes: 65536, feedMaxBytes: 2097152, retries: 0, runs: 1 });
  assert.equal(PLAN.valueSelection, null); assert.equal(PLAN.redirects, 'none'); assert.ok(Object.isFrozen(PLAN) && Object.isFrozen(PLAN.requests) && PLAN.requests.every(Object.isFrozen));
});

test('E2 the repository approves only the reviewed plan for Dream\'s home, and the command plans without any request', async () => {
  // Null, or (from 16 December 2026) exactly one approval: the reviewed plan, its three addresses, Dream's Personal home, a three-day window.
  const raw = JSON.parse(readFileSync(new URL('../config/personal-easa-inspection-approval.json', import.meta.url), 'utf8'));
  if (raw.approval !== null) {
    const { approval, errors } = loadApproval(raw); assert.deepEqual(errors, []);
    assert.deepEqual([approval.id, approval.planHash, approval.homeId, approval.validFrom, approval.validUntil], ['easa-structure-2026-12-17', PLAN_HASH, 'd8cb356402295e3ae6ec8c48', '2026-12-17', '2026-12-19']);
    assert.deepEqual(approval.urls, URLS);
  }
  const r = responder(OK()); let printed = ''; const res = await main([], { fetchImpl: r.fetchImpl, out: s => { printed += s; }, now: () => NOW });
  assert.equal(res.mode, 'plan-only'); assert.equal(res.requestsMade, 0); assert.equal(res.wouldRunNow, false); assert.equal(r.calls.length, 0);
  assert.ok(res.whyNot.includes(raw.approval === null ? 'no approval is recorded' : 'no Personal home was given (--home)')); assert.ok(res.whyNot.some(w => /operator identifier is not active/.test(w)));
  await assert.rejects(main(['--run', '--out-dir', mkdtempSync(join(tmpdir(), 'easa-'))], { fetchImpl: r.fetchImpl, out: () => {}, now: () => NOW }), InspectionRefused); assert.equal(r.calls.length, 0, '--run without an approval makes no request');
});

test('E3 every refusal comes before the first request: no, expired, too long, wrong hash, wrong or reordered addresses, wrong tool, retired, inactive or malformed identifier record', async () => {
  const cases = [
    ['no approval', { approval: null }, ID], ['expired', APPROVAL({ validFrom: '2026-12-01', validUntil: '2026-12-03' }), ID], ['not yet valid', APPROVAL({ validFrom: '2026-12-12', validUntil: '2026-12-12' }), ID],
    ['longer than 3 days', APPROVAL({ validFrom: '2026-12-09', validUntil: '2026-12-12' }), ID], ['wrong hash', APPROVAL({ planHash: 'a'.repeat(64) }), ID],
    ['reordered', APPROVAL({ urls: [URLS[0], URLS[2], URLS[1]] }), ID], ['extra address', APPROVAL({ urls: [...URLS, 'https://www.easa.europa.eu/x'] }), ID], ['wrong tool', APPROVAL({ tool: 'inspect-feed-structure/1' }), ID],
    ['retired', { ...APPROVAL(), retired: [{ id: 'easa-structure-fictional-1' }] }, ID], ['no home named', APPROVAL({ homeId: undefined }), ID], ['another home', APPROVAL({ homeId: 'c'.repeat(24) }), ID],
    ['identifier inactive', APPROVAL(), null], ['identifier record without an activation date', APPROVAL(), { ...ID, activatedAt: undefined }], ['identifier record that does not state monitoring', APPROVAL(), { ...ID, contactRouteMonitored: undefined }],
  ];
  for (const [label, raw, idr] of cases) {
    const { approval, errors } = loadApproval(raw); const why = preflight({ approval, approvalErrors: errors, identifierRecord: idr, version: '1.0.0', now: NOW, homeId: HOME_ID });
    assert.ok(why.length > 0, `${label}: refused`);
    const r = responder(OK());
    await assert.rejects(runInspection({ approval, identifierRecord: idr, homeId: HOME_ID, consume: consumeOnce(), version: '1.0.0', fetchImpl: r.fetchImpl, now: () => NOW, sleep: async () => {} }), InspectionRefused, label);
    assert.equal(r.calls.length, 0, `${label}: no request`);
  }
});

test('E4 a complete fictional run: robots first, two feeds, at least two seconds apart, structure only, a closed-shape result that holds no value', async () => {
  const x = run(OK()), res = await x.p;
  assert.deepEqual(x.calls.map(c => c.url), URLS, 'exactly the three addresses, in order, each once');
  assert.ok(x.calls.every(c => c.ua === 'ObservablePersonal/1.0.0'), 'the product-only Personal identifier, with no contact URL although one is recorded, never the Public one');
  assert.deepEqual(x.sleeps, [2000, 2000], 'two seconds between requests');
  assert.equal(res.requestsMade, 3); assert.equal(res.stopped, null); assert.deepEqual(res.robots, { httpStatus: 200, allows: { 'easa-news': true, 'easa-press-releases': true } });
  assert.deepEqual(res.feeds.map(f => [f.id, f.outcome]), [['easa-news', 'inspected'], ['easa-press-releases', 'inspected']]);
  assert.deepEqual(validateResult(res), []);
  const text = JSON.stringify(res); for (const v of ['Fictional title', 'Fictional Directorate', 'Fictional topic', 'fictional.example']) assert.ok(!text.includes(v), `no value (${v}) in the result`);
  assert.ok(/not evidence that its articles are unrestricted/.test(res.notice));
  assert.ok(res.feeds[0].report.candidateOrganisationFields.creator.present, 'the structure shows where a carrier is, by name only');
});

test('E5 stop conditions end the run at once with no further request and no retry', async () => {
  const big = 'x'.repeat(2097153);
  const cases = [
    ['robots disallows a feed', { [URLS[0]]: { status: 200, body: 'User-agent: *\nDisallow: /newsroom-and-events/news/\n' } }, 1, 'robots-disallows-a-feed'],
    ['robots disallows for the product', { [URLS[0]]: { status: 200, body: 'User-agent: ObservablePersonal\nDisallow: /\n' } }, 1, 'robots-disallows-a-feed'],
    ['robots redirects', { [URLS[0]]: { status: 302 } }, 1, 'robots-redirect'], ['robots server error', { [URLS[0]]: { status: 503, body: '' } }, 1, 'robots-server-error'],
    ['robots missing', { [URLS[0]]: { status: 404, body: '' } }, 1, 'robots-not-200'], ['robots too large', { [URLS[0]]: { status: 200, body: 'x'.repeat(65537) } }, 1, 'robots-over-size-limit'],
    ['robots timeout', { [URLS[0]]: { throw: Object.assign(new Error('aborted'), { name: 'AbortError' }) } }, 1, 'robots-timeout'],
    ['feed redirects', { [URLS[1]]: { status: 301 } }, 2, 'redirect'], ['feed not 200', { [URLS[1]]: { status: 403, body: '' } }, 2, 'not-200'],
    ['feed too large', { [URLS[1]]: { status: 200, body: big } }, 2, 'over-size-limit'], ['feed has a DTD', { [URLS[1]]: { status: 200, body: '<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY a "b">]><rss/>' } }, 2, 'dtd'],
    ['feed not well-formed', { [URLS[1]]: { status: 200, body: '<rss><channel><item></rss' } }, 2, 'not-well-formed'],
    ['unsafe destination', { [URLS[2]]: { throw: Object.assign(new Error('unsafe'), { code: 'EUNSAFEDEST' }) } }, 3, 'unsafe-destination'],
  ];
  for (const [label, over, made, code] of cases) {
    const x = run({ ...OK(), ...over }), res = await x.p;
    assert.equal(res.requestsMade, made, `${label}: ${made} request(s)`); assert.equal(x.calls.length, made, `${label}: nothing further was requested`);
    assert.equal(new Set(x.calls.map(c => c.url)).size, x.calls.length, `${label}: no retry`); assert.deepEqual(res.stopped, { seq: made, code }, label);
    assert.deepEqual(validateResult(res), [], `${label}: the stopped result is still closed-shape`);
  }
});

test('E6 the command needs a Personal home, writes one file into a new, empty folder outside the repository, and refuses unsuitable folders before any request', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'easa-cmd-')), approval = join(dir, 'approval.json'), ctx = home();
  writeFileSync(approval, JSON.stringify(APPROVAL({ homeId: ctx.homeId })));
  const r = responder(OK()), c = simClock(), opts = { fetchImpl: r.fetchImpl, out: () => {}, now: () => NOW, sleep: c.sleep, clock: c.clock, allowFictionalHome: true };
  await assert.rejects(main(['--run', '--approval', approval, '--out-dir', join(dir, 'x')], opts), /no Personal home was given/);
  await assert.rejects(main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(dir, 'x')], { ...opts, allowFictionalHome: false }), /fictional preview home cannot run a real inspection/);
  await assert.rejects(main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(process.cwd(), 'easa-out-in-repo')], opts), /outside the repository/);
  const full = join(dir, 'full'); mkdirSync(full); writeFileSync(join(full, 'other.txt'), 'x');
  await assert.rejects(main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', full], opts), /new and empty/);
  assert.equal(r.calls.length, 0, 'refused runs make no request'); assert.ok(!readJson(ctx, APPROVALS_FILE, { used: {} }).used || !Object.keys(readJson(ctx, APPROVALS_FILE, { used: {} }).used).length, 'and spend nothing');
  const outDir = join(dir, 'scratch'); const res = await main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', outDir], opts);
  assert.equal(res.requestsMade, 3); assert.deepEqual(readdirSync(outDir), ['easa-structure-easa-structure-fictional-1.json']);
});

test('E8 single use, whatever the output folder: the same approval with a different new, empty folder is refused before any request (the defect found in review, reproduced)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'easa-once-')), approval = join(dir, 'approval.json'), ctx = home(); writeFileSync(approval, JSON.stringify(APPROVAL({ homeId: ctx.homeId })));
  const r = responder(OK()), c = simClock(), opts = { fetchImpl: r.fetchImpl, out: () => {}, now: () => NOW, sleep: c.sleep, clock: c.clock, allowFictionalHome: true };
  assert.equal((await main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(dir, 'first')], opts)).requestsMade, 3);
  assert.ok(readJson(ctx, APPROVALS_FILE, null).used['easa-structure:easa-structure-fictional-1'], 'spent in the home\'s single-use ledger');
  await assert.rejects(main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(dir, 'second')], opts), /already been used/);
  assert.equal(r.calls.length, 3, 'the second attempt made no request'); assert.deepEqual(readdirSync(dir).sort(), ['approval.json', 'first'], 'and created no folder');
  const plan = await main(['--approval', approval, '--home', ctx.home], opts); assert.equal(plan.wouldRunNow, false); assert.ok(plan.whyNot.some(w => /already been used/.test(w)));
});

test('E9 the approval is spent before the first request, even when the run then stops at once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'easa-spend-')), approval = join(dir, 'approval.json'), ctx = home(); writeFileSync(approval, JSON.stringify(APPROVAL({ homeId: ctx.homeId })));
  const r = responder({ ...OK(), [URLS[0]]: { status: 503, body: '' } }), c = simClock(), opts = { fetchImpl: r.fetchImpl, out: () => {}, now: () => NOW, sleep: c.sleep, clock: c.clock, allowFictionalHome: true };
  const res = await main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(dir, 'a')], opts); assert.deepEqual(res.stopped, { seq: 1, code: 'robots-server-error' });
  await assert.rejects(main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(dir, 'b')], opts), /already been used/); assert.equal(r.calls.length, 1);
});

test('E10 the approval and the identifier are checked again immediately before every request, after the spacing wait', async () => {
  // validUntil is 2026-12-11: start one second before midnight at its end, so the two-second wait after robots.txt crosses into an expired day
  let t = Date.UTC(2026, 11, 11, 23, 59, 59); const r = responder(OK());
  const res = await runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, consume: consumeOnce(), version: '1.0.0', fetchImpl: r.fetchImpl, now: () => new Date(t), sleep: async ms => { t += ms; }, clock: () => t });
  assert.equal(r.calls.length, 1, 'only robots.txt was requested'); assert.deepEqual(res.stopped, { seq: 2, code: 'approval-expired' });
  let record = ID; const r2 = responder({ ...OK(), [URLS[0]]: { status: 200, body: ROBOTS_OK } }), c = simClock();
  const wrapped = async (url, o) => { const x = await r2.fetchImpl(url, o); record = null; return x; };   // the identifier is withdrawn while the first request is answered
  const res2 = await runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, readIdentifier: () => record, consume: consumeOnce(), version: '1.0.0', fetchImpl: wrapped, now: () => NOW, sleep: c.sleep, clock: c.clock });
  assert.equal(r2.calls.length, 1); assert.deepEqual(res2.stopped, { seq: 2, code: 'identifier-inactive' });
  await assert.rejects(runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, version: '1.0.0', fetchImpl: r.fetchImpl, now: () => NOW }), /no single-use ledger/, 'no run without a ledger to spend the approval in');
});

test('E7 nothing in the repository starts the tool', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(pkg.scripts || {}).includes('inspect-easa'), 'no npm script runs it');
  for (const f of readdirSync(new URL('../.github/workflows/', import.meta.url))) assert.ok(!readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8').includes('inspect-easa-structure-personal'), `${f} does not run it`);
});

test('E11 an approval is bound to one Personal home: the same approval in another home is refused before any request, and spends nothing there', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'easa-homes-')), approval = join(dir, 'approval.json'), A = home(), B = home(); writeFileSync(approval, JSON.stringify(APPROVAL({ homeId: A.homeId })));
  const r = responder(OK()), c = simClock(), opts = { fetchImpl: r.fetchImpl, out: () => {}, now: () => NOW, sleep: c.sleep, clock: c.clock, allowFictionalHome: true };
  await assert.rejects(main(['--run', '--approval', approval, '--home', B.home, '--out-dir', join(dir, 'b')], opts), /approval is for another Personal home/);
  assert.equal(r.calls.length, 0); assert.ok(!(readJson(B, APPROVALS_FILE, { used: {} }).used || {})['easa-structure:easa-structure-fictional-1'], 'nothing spent in the other home');
  assert.equal((await main(['--run', '--approval', approval, '--home', A.home, '--out-dir', join(dir, 'a')], opts)).requestsMade, 3, 'the intended home runs it');
});

test('E12 an existing suspension or back-off of the EASA origin is respected: before the first request, and again after a spacing wait', async () => {
  const origin = { review: { code: 'suspended-http-403', at: '2026-12-09T00:00:00Z' } };
  const r = responder(OK());
  await assert.rejects(runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, readOrigin: () => origin, consume: consumeOnce(), version: '1.0.0', fetchImpl: r.fetchImpl, now: () => NOW, sleep: async () => {} }), /suspended or held for review/);
  await assert.rejects(runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, readOrigin: () => ({ blockedUntil: NOW.getTime() + 60_000 }), consume: consumeOnce(), version: '1.0.0', fetchImpl: r.fetchImpl, now: () => NOW, sleep: async () => {} }), /back-off until/);
  assert.equal(r.calls.length, 0, 'no request');
  let o = null; const r2 = responder(OK()), c = simClock();
  const wrapped = async (url, opts) => { const x = await r2.fetchImpl(url, opts); o = { blockedUntil: NOW.getTime() + 3600_000 }; return x; };   // another run's Retry-After lands while robots.txt is answered
  const res = await runInspection({ approval: loadApproval(APPROVAL()).approval, identifierRecord: ID, homeId: HOME_ID, readOrigin: () => o, consume: consumeOnce(), version: '1.0.0', fetchImpl: wrapped, now: () => NOW, sleep: c.sleep, clock: c.clock });
  assert.equal(r2.calls.length, 1); assert.deepEqual(res.stopped, { seq: 2, code: 'origin-in-back-off' });
  const ctx = home(), dir = mkdtempSync(join(tmpdir(), 'easa-held-')), approval = join(dir, 'approval.json'); writeFileSync(approval, JSON.stringify(APPROVAL({ homeId: ctx.homeId })));
  atomicWrite(ctx, 'state/fetch-state.json', { sources: {}, origins: { 'https://www.easa.europa.eu': origin } });
  const r3 = responder(OK()); await assert.rejects(main(['--run', '--approval', approval, '--home', ctx.home, '--out-dir', join(dir, 'x')], { fetchImpl: r3.fetchImpl, out: () => {}, now: () => NOW, allowFictionalHome: true }), /suspended or held for review/); assert.equal(r3.calls.length, 0, 'the command reads the home\'s own fetch state');
});
