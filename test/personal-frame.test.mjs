// U1 (usability milestone, 13 December 2026): the Personal frame. Today's date and the freshness line written when each page is served, every manual
// Refresh state, the content-free last-attempt record in health.json (with older and malformed files), readiness from the persisted record with no
// request, Europe/London times across the clock changes, the phone navigation and identity patches, and the corrected grant and renew wording.
// Fictional sources, temporary homes and stand-in site builders only: nothing here reaches a publisher.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import * as F from '../src/personal/app/frame.mjs';
import { PATCHES, PERSONAL_BAR, PERSONAL_JS, PERSONAL_CSS, applyPatches } from '../src/personal/app/patches.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { initPreviewHome, loadHealth, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { source, standingHome, fictionalNetwork, cli } from './standing-refresh-support.mjs';
import { __startRealSessionForTests } from '../src/personal/app/real-session.mjs';
import { __runStandingForTests } from '../src/personal/app/real-run.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { FETCH_STATE_FILE, readFetchState } from '../src/personal/app/fetch-state.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { REPO_ROOT } from '../src/product/context.mjs';

installNetworkGuard();
const at = s => Date.parse(s);
const NOW = at('2026-12-05T12:00:00Z');

// ---- the bar as a generated page carries it: the component's markup with the build-time fallback words, and a stale build date ----
const BAR_AS_BUILT = PERSONAL_BAR.split('---\n')[2].replace(/\{SYNTHETIC && [^\n]*\n/, '');
const STALE = '<span data-obs="today">Friday 11 December 2026</span><span class="mhead-date" data-obs="today-short">Fri 11 Dec 2026</span>';
const page = (title, body) => `<!doctype html><html><head><title>${title}</title><link rel="stylesheet" href="/_astro/a.css"></head><body><header>${STALE}</header>${BAR_AS_BUILT}<main>${body}</main></body></html>`;
// A stand-in site builder whose pages carry the frame's markers as the Personal layout does (npm, Astro and Pagefind are not run).
function frameRunner({ fail = () => false } = {}) {
  const r = async (step, cwd) => {
    if (fail(step)) throw Object.assign(new Error('deliberate failure'), { code: 'build-step-failed' });
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8'));
    if (step === 'astro') {
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true }); mkdirSync(join(dist, '_astro'), { recursive: true });
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a></p>`).join('');
      writeFileSync(join(dist, 'index.html'), page('Home', body)); writeFileSync(join(dist, 'latest/index.html'), page('Latest', body));
      writeFileSync(join(dist, '_astro/a.css'), 'body{margin:0}'); writeFileSync(join(dist, '404.html'), page('Not found', '<h1>Not found</h1>'));
    } else if (step === 'pagefind') { const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), 'x'); }
  };
  return r;
}
const get = (s, path) => new Promise((ok, bad) => { http.get({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}` } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => ok({ status: m.statusCode, text: Buffer.concat(c).toString('utf8') })); }).on('error', bad); });
const post = (s, path, body = {}) => new Promise((ok, bad) => {
  const q = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path, headers: { host: `127.0.0.1:${s.port}`, origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-obs-token': s.token } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => ok(JSON.parse(Buffer.concat(c).toString('utf8') || '{}'))); });
  q.on('error', bad); q.end(JSON.stringify(body));
});
const state = async s => JSON.parse((await get(s, '/api/state')).text);
// The whole bar: the slim row (date, short status, flag, Details and its content, Refresh). U1 refinement: the full account is inside Details.
const barOf = html => { const m = html.match(/<div class="pbar" role="region"[\s\S]*?<\/button>/); return m ? m[0] : null; };
const shortOf = html => { const m = html.match(/<span class="pbar-short" data-obs="short">([^<]*)<\/span>/); return m ? m[1] : null; };
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------------------------------------------------------
test('FR-U1-1 Europe/London times: GMT and BST from the offset, the spring and autumn changes, calendar days across them, and the serve-time date words', () => {
  assert.equal(F.londonWhen(at('2026-12-13T01:55:00Z')), '13 Dec 2026, 01:55 GMT');
  assert.equal(F.londonWhen(at('2026-07-01T12:00:00Z')), '1 Jul 2026, 13:00 BST');
  // spring forward: 01:00 GMT becomes 02:00 BST on Sunday 28 March 2027
  assert.equal(F.londonWhen(at('2027-03-28T00:59:00Z')), '28 Mar 2027, 00:59 GMT'); assert.equal(F.londonWhen(at('2027-03-28T01:00:00Z')), '28 Mar 2027, 02:00 BST');
  // fall back: 01:30 happens twice on Sunday 25 October 2026, first in BST and then in GMT
  assert.equal(F.londonWhen(at('2026-10-25T00:30:00Z')), '25 Oct 2026, 01:30 BST'); assert.equal(F.londonWhen(at('2026-10-25T01:30:00Z')), '25 Oct 2026, 01:30 GMT');
  assert.equal(F.clockTime(at('2026-10-25T01:30:00Z')), '01:30 GMT');
  // relative words count London calendar days, not 24-hour periods
  assert.equal(F.relativeWhen(at('2027-03-28T00:30:00Z'), at('2027-03-28T23:30:00Z')), 'yesterday, 00:30 GMT', '23:30 UTC on 28 March is already 29 March in London (BST)');
  assert.equal(F.relativeWhen(at('2026-10-25T23:30:00Z'), at('2026-10-25T00:10:00Z')), 'today, 23:30 GMT');
  assert.equal(F.relativeWhen(at('2026-12-14T00:10:00Z'), at('2026-12-13T23:00:00Z')), 'tomorrow, 00:10 GMT');
  assert.equal(F.relativeWhen(at('2026-12-09T08:00:00Z'), at('2026-12-13T08:00:00Z')), '9 Dec 2026, 08:00 GMT');
  // today's date at serve time, in London: 23:30 UTC on 30 June is 1 July
  assert.equal(F.todayLong(at('2026-06-30T23:30:00Z')), 'Wednesday 1 July 2026'); assert.equal(F.todayShort(at('2026-06-30T23:30:00Z')), 'Wed 1 Jul');
  assert.equal(F.todayLong(at('2026-12-13T18:23:00Z')), 'Sunday 13 December 2026');
});

test('FR-U1-2 the attempt record: every outcome class, honest words (a source inside its interval is "not due", never a failure), and strict validation', () => {
  const c = o => ({ read: 0, notDue: 0, failed: 0, deferred: 0, held: 0, blocked: 0, cancelled: 0, ...o });
  const t = at('2026-12-13T02:10:00Z');
  const cases = [
    [c({ read: 2 }), 'refreshed', /^Refreshed 2 of 2 eligible sources$/],
    [c({ read: 1, failed: 1 }), 'partial', /^Refreshed 1 of 2 eligible sources; 1 failed$/],
    [c({ read: 1, notDue: 1 }), 'refreshed', /^Refreshed 1 of 1 eligible source; 1 not due yet$/],
    [c({ notDue: 2 }), 'not-due', /^No sources were due, so nothing was requested$/],
    [c({ failed: 1, notDue: 1 }), 'unsuccessful', /^Refresh unsuccessful; 1 not due yet, 1 failed$/],
    [c({ deferred: 1, read: 1 }), 'partial', /1 deferred to the next refresh/],
    [c({ held: 1 }), 'unavailable', /^No source could be refreshed; 1 suspended or held for review$/],
    [c({ blocked: 1 }), 'unavailable', /1 not permitted now/],
    [c({}), 'none', /^No source is set up for refreshing$/],
  ];
  for (const [counts, outcome, words] of cases) {
    const r = F.attemptRecord({ at: t, counts }); assert.equal(r.outcome, outcome, JSON.stringify(counts)); assert.match(F.attemptWords(r), words);
    assert.deepEqual(F.validAttempt(JSON.parse(JSON.stringify(r))), r, 'the record reads back exactly');
    if (outcome !== 'refreshed' && outcome !== 'partial') assert.doesNotMatch(F.attemptWords(r), /failed/.test(F.attemptWords(r)) && counts.failed ? /^$/ : /\bfailed\b/, 'nothing but a real failure is called one');
  }
  const refused = F.attemptRecord({ at: t, refused: 'another-collection-running' });
  assert.equal(refused.outcome, 'refused'); assert.equal(F.attemptWords(refused), 'Refresh did not run: another Observable window was collecting for this home');
  // a reason is a fixed code: anything else is dropped, never stored
  assert.equal(F.attemptRecord({ at: t, refused: 'Headline: something happened' }).reason, undefined);
  // strict reading: anything not exactly the record reads as "no attempt recorded"
  const good = F.attemptRecord({ at: t, counts: c({ read: 1 }) });
  for (const bad of [null, 'x', [], { ...good, extra: 1 }, { ...good, at: '2026-12-13' }, { ...good, outcome: 'great' }, { ...good, outcome: 'partial' }, { ...good, counts: { ...good.counts, read: -1 } },
    { ...good, counts: { ...good.counts, read: 1.5 } }, { ...good, counts: { read: 1 } }, { ...good, reason: 'Not a code' }, { ...good, counts: { ...good.counts, title: 'x' } }]) assert.equal(F.validAttempt(bad), null, JSON.stringify(bad));
  assert.equal(F.readLastAttempt({ sources: {}, lastSuccessfulRefresh: null }), null, 'an older health file has no attempt: not an error');
  assert.equal(F.readLastSuccess({ lastSuccessfulRefresh: 'yesterday' }), null);
});

test('FR-U1-3 every Refresh state of the bar, with no invented time and no "up to date" claim', () => {
  const now = at('2026-12-13T02:10:00Z'), success = '2026-12-13T01:55:00.000Z';
  const ready = F.readinessFrom({ a: { state: 'due' }, b: { state: 'not-due', until: '2026-12-13T02:55:00.000Z' } }, { kind: 'standing' });
  const notDue = F.readinessFrom({ a: { state: 'not-due', until: '2026-12-13T02:55:00.000Z' }, b: { state: 'not-due', until: '2026-12-13T03:30:00.000Z' } }, { kind: 'standing' });
  const held = F.readinessFrom({ a: { state: 'held', reason: 'suspended-http-403' } }, { kind: 'standing' });
  const blocked = F.readinessFrom({ a: { state: 'blocked', reason: 'no-standing-approval' } }, { kind: 'standing' });
  const none = F.readinessFrom({}, { kind: 'standing' });
  const noTime = F.readinessFrom({ a: { state: 'not-due' } }, { kind: 'standing' });
  const attempt = o => F.attemptRecord({ at: now, counts: { read: 0, notDue: 0, failed: 0, deferred: 0, held: 0, blocked: 0, cancelled: 0, ...o } });
  // Each state is read as the bar shows it: the line, its key fact, the warnings shown in full, and the rest under Details (U1 corrections, finding C).
  const v = o => { const x = F.frameView({ now, lastSuccess: success, ...o }); const p = F.frameParts(x); return { ...x, p, text: `${x.line} ${F.subHtml(x)}` }; };
  const cases = {
    ready: v({ readiness: ready }), notDue: v({ readiness: notDue }), held: v({ readiness: held }), blocked: v({ readiness: blocked }), none: v({ readiness: none }), unknown: v({ readiness: noTime }),
    collecting: v({ refreshing: true, progress: { read: 1, eligible: 2 } }), progressive: v({ refreshing: true, progress: { read: 1, eligible: 2 }, adopted: 20 }), building: v({ building: true }),
    refreshed: v({ readiness: notDue, attempt: F.attemptRecord({ at: at('2026-12-13T01:55:05Z'), counts: { read: 2, notDue: 0, failed: 0, deferred: 0, held: 0, blocked: 0, cancelled: 0 } }) }),
    partial: v({ readiness: notDue, attempt: attempt({ read: 1, failed: 1 }) }), withdrawn: v({ readiness: notDue, attempt: attempt({ read: 2, cancelled: 1 }) }), deferred: v({ readiness: ready, attempt: attempt({ read: 1, deferred: 1 }) }), pressNotDue: v({ readiness: notDue, attempt: attempt({ notDue: 2 }) }),
    unsuccessful: v({ readiness: ready, attempt: attempt({ failed: 1 }) }), refused: v({ readiness: ready, attempt: F.attemptRecord({ at: now, refused: 'collection-lock-ambiguous' }) }),
    trial: v({ readiness: { kind: 'trial', state: 'trial' } }), trialUsed: v({ readiness: { kind: 'trial', state: 'trial' }, trialUsed: true }), never: v({ readiness: ready, lastSuccess: null }),
  };
  const c = cases;
  assert.equal(c.ready.line, 'Ready to refresh.'); assert.equal(c.ready.key, 'Last successful refresh: today, 01:55 GMT.'); assert.deepEqual(c.ready.warn, []); assert.deepEqual(c.ready.more, ['1 source is due now.']); assert.equal(c.ready.alert, false);
  assert.equal(c.notDue.line, 'No sources are due yet.'); assert.equal(c.notDue.key, 'Next eligible refresh: today, 02:55 GMT.', 'the EARLIEST time any source becomes due'); assert.deepEqual(c.notDue.more, ['Last successful refresh: today, 01:55 GMT.']); assert.equal(c.notDue.alert, false, 'waiting for an interval is not a problem');
  assert.equal(c.held.line, 'No source can be refreshed now.'); assert.deepEqual(c.held.warn, ['1 suspended or held for review.']); assert.match(c.held.p.warn, /href="\/sources\/"/); assert.equal(c.held.alert, true); assert.equal(c.held.lineAlert, true);
  assert.equal(c.blocked.key, '1 not refreshable: no standing approval.'); assert.equal(c.blocked.alert, false); assert.match(c.blocked.p.more, /See Sources/);
  assert.equal(c.none.line, 'No source is set up for refreshing.');
  assert.equal(c.unknown.line, 'Refresh status is not available.'); assert.match(c.unknown.warn[0], /^The next eligible time cannot be worked out/); assert.doesNotMatch(c.unknown.text, /Next eligible refresh:/, 'no time is invented'); assert.equal(c.unknown.lineAlert, true);
  assert.equal(c.collecting.busy, true); assert.equal(c.collecting.line, 'Refreshing your sources…'); assert.equal(c.collecting.key, '1 of 2 planned sources read so far.');
  assert.match(c.progressive.p.key, /20 stories ready to read\. <a class="hl" href="\/live\/">Open Reading now<\/a>/);
  assert.equal(c.building.line, 'Updating your pages…'); assert.match(c.building.key, /^Last successful refresh/);
  assert.equal(c.refreshed.key, 'Next eligible refresh: today, 02:55 GMT.'); assert.deepEqual(c.refreshed.more, ['Last successful refresh: today, 01:55 GMT. Refreshed 2 of 2 eligible sources.']); assert.equal(c.refreshed.alert, false);
  assert.deepEqual(c.partial.warn, ['Last attempt: today, 02:10 GMT. Refreshed 1 of 2 eligible sources; 1 failed.'], 'a failure is shown in full, not folded away'); assert.match(c.partial.p.warn, /See Sources/); assert.equal(c.partial.alert, true);
  assert.equal(c.partial.lineAlert, false, 'a failure in the last attempt does not mark the line that says when the next refresh is'); assert.equal(c.partial.key, 'Next eligible refresh: today, 02:55 GMT.');
  assert.deepEqual(c.withdrawn.warn, []); assert.match(c.withdrawn.more[0], /Refreshed 2 of 3 eligible sources; 1 cancelled\./); assert.equal(c.withdrawn.alert, false, 'a source cancelled by its withdrawal is not a failure'); assert.match(c.withdrawn.p.more, /See Sources/);
  assert.match(c.deferred.text, /1 deferred to the next refresh/); assert.equal(c.deferred.alert, false);
  assert.equal(c.pressNotDue.key, 'Next eligible refresh: today, 02:55 GMT.'); assert.equal(c.pressNotDue.more[0], 'Last attempt: today, 02:10 GMT. No sources were due, so nothing was requested.'); assert.equal(c.pressNotDue.alert, false);
  assert.match(c.unsuccessful.warn[0], /^Last attempt: today, 02:10 GMT\. Refresh unsuccessful; 1 failed\.$/); assert.equal(c.unsuccessful.alert, true);
  assert.match(c.refused.warn[0], /Refresh did not run: an earlier collection lock could not be proved abandoned/); assert.equal(c.refused.alert, true);
  assert.equal(c.trial.line, 'Single-use trial session.'); assert.equal(c.trial.key, 'Refresh runs the approved plan once.'); assert.equal(c.trialUsed.line, 'The approved trial run has been used.');
  assert.equal(c.never.key, 'Not refreshed successfully yet.');
  for (const [k, x] of Object.entries(cases)) {
    assert.doesNotMatch(x.text, /up to date/i, `${k}: no "up to date" claim`); assert.doesNotMatch(x.text, /UTC/, `${k}: London time`); assert.equal(x.busy, k === 'collecting' || k === 'progressive', k);
    assert.ok(x.line && (x.key || x.warn.length), `${k}: a state and either its key fact or a warning are always visible`);
    if (x.alert) assert.ok(x.warn.length || x.lineAlert, `${k}: whatever flags the bar is visible without opening Details`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
async function preview({ runner = frameRunner(), clock } = {}) {
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-u1-')), 'home'), { harness: true }), tr = previewTransport(pack(), feeds(), NOW);
  const s = await startServer(ctx, { transport: tr, now: () => clock.t, runner, autoStart: false });
  return { ctx, tr, s };
}

test('FR-U1-4 every served page carries today\'s date and the frame: generated pages built on an earlier day, dynamic pages, 404, the updating page after a failed build, and the first-run page', async () => {
  const clock = { t: NOW };
  { // the first-run page: no generated layout and no shell yet, and the build failing: it still has the bar and its Refresh control
    const { s } = await preview({ runner: frameRunner({ fail: step => step === 'astro' }), clock });
    try {
      const r = await get(s, '/'); assert.equal(r.status, 503); assert.ok(barOf(r.text), 'the bar is on the first-run page'); assert.match(r.text, /data-personal-refresh/); assert.match(r.text, /\/_personal\/personal\.js/);
      assert.equal((await get(s, '/_personal/personal.js')).text, PERSONAL_JS);
      assert.match(plain(barOf(r.text)), /(Ready to refresh\.|Updating your pages…) Not refreshed successfully yet\./); assert.doesNotMatch(plain(barOf(r.text)), /yet\..*Not refreshed successfully yet/, 'said once');
    } finally { await s.close(); }
  }
  const failing = { astro: false };
  const { ctx, s } = await preview({ clock, runner: frameRunner({ fail: step => step === 'astro' && failing.astro }) });
  try {
    await s.refresh(); await s.idle();
    // two days later, with no rebuild in between: the pages still say what they were built with, and the server writes today over it
    clock.t = NOW + 2 * 86_400_000 + 3 * 3600_000;
    for (const p of ['/', '/latest/', '/no-such-page/', '/live/', '/sources/', '/saved/', '/subscriptions/', '/preferences/', '/history/']) {
      const r = await get(s, p), b = barOf(r.text);
      assert.ok(b, `${p}: the bar is there`); assert.doesNotMatch(r.text, /Friday 11 December 2026|Fri 11 Dec 2026/, `${p}: the build's date is never shown as today`);
      if (p === '/' || p === '/latest/' || p === '/no-such-page/') { assert.match(r.text, /<span data-obs="today">Monday 7 December 2026<\/span>/, p); assert.match(r.text, /data-obs="today-short">Mon 7 Dec</, p); }
      assert.match(plain(b), /Last successful refresh: 5 Dec 2026, 12:00 GMT\. Refreshed \d+ of \d+ eligible sources/, `${p}: the last success and attempt, dated (${plain(b)})`);
      assert.match(r.text, /data-obs="refresh"/, p);
    }
    // the dynamic pages get the frame from the stored shell, which the layout made; the shell stays content-free
    assert.match((await get(s, '/sources/')).text, /<title>Sources and health · Observable Personal<\/title>/);
    const st = await state(s); assert.equal(st.today, 'Monday 7 December 2026'); assert.ok(st.frame && st.frame.line && Array.isArray(st.frame.sub));
    // a failed rebuild after a permission change: the site is withdrawn, and the updating page (from the stored shell) still has the frame
    failing.astro = true;
    const cfg = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const keeper = cfg.sources.find(x => x.permissions.store && x.permissions.store.status === 'confirmed');
    keeper.permissions.store = { ...keeper.permissions.store, withdrawnAt: '2026-12-05' }; atomicWrite(ctx, rel.config, cfg);
    const u = await get(s, '/'); assert.equal(u.status, 503); assert.match(u.text, /Updating/); assert.ok(barOf(u.text), 'the updating page has the bar'); assert.match(u.text, /data-obs="today">Monday 7 December 2026</);
    await s.idle(); const u2 = await get(s, '/'); assert.equal(u2.status, 503); assert.ok(barOf(u2.text), 'and so does the page after the build failed'); assert.match(u2.text, /data-obs="refresh"/);
  } finally { await s.close(); }
});

test('FR-U1-5 the preview Refresh: a not-due press sends nothing and is recorded as "not due"; a failed source is recorded and flagged; the record survives a restart; older and malformed health files', async () => {
  const clock = { t: NOW };
  const { ctx, tr, s } = await preview({ clock });
  let s2 = null;
  try {
    const first = await post(s, '/api/refresh'); await s.idle();
    assert.equal(first.attempt.outcome, 'refreshed', JSON.stringify(first.attempt)); assert.match(first.words, /^Refreshed \d+ of \d+ eligible sources/);
    const h1 = loadHealth(ctx); assert.deepEqual(F.validAttempt(h1.lastRefreshAttempt), h1.lastRefreshAttempt, 'a valid record'); assert.equal(h1.lastSuccessfulRefresh, new Date(NOW).toISOString(), 'the last success keeps its meaning');
    // ten minutes later nothing is due: the press sends nothing at all, says so, and the bar gives the next eligible time
    clock.t = NOW + 10 * 60_000; const n = tr.requests.length;
    const second = await post(s, '/api/refresh'); await s.idle();
    assert.equal(tr.requests.length, n, 'a not-due press made no request'); assert.equal(second.attempt.outcome, 'not-due'); assert.equal(second.words, 'No sources were due, so nothing was requested');
    const f2 = (await state(s)).frame; assert.equal(f2.state, 'not-due', JSON.stringify(f2)); assert.match(f2.sub.join(' '), /^Next eligible refresh: today, 12:30 GMT\. Last attempt: today, 12:10 GMT\. No sources were due/); assert.equal(f2.alert, false);
    assert.equal(loadHealth(ctx).lastSuccessfulRefresh, h1.lastSuccessfulRefresh, 'a not-due press is not a success');
    // an hour later one source fails: recorded, and the bar says it plainly and points to Sources
    clock.t = NOW + 70 * 60_000; const url = [...tr.feeds.keys()][0]; tr.feeds.set(url, { error: 'timeout' });
    const third = await post(s, '/api/refresh'); await s.idle();
    assert.equal(third.attempt.outcome, 'partial'); assert.equal(third.attempt.counts.failed, 1);
    const f3 = (await state(s)).frame; assert.equal(f3.alert, true); assert.match(f3.sub.join(' '), /Refreshed \d+ of \d+ eligible sources; 1 failed\./); assert.deepEqual(f3.link, { href: '/sources/', text: 'See Sources' });
    // a second press while one runs is refused and not recorded as an attempt
    clock.t = NOW + 3 * 3600_000; const g = tr.get.bind(tr); tr.get = async u => { await new Promise(r => setTimeout(r, 300)); return g(u); };   // slow enough to overlap
    const [a, b] = await Promise.all([post(s, '/api/refresh'), new Promise(r => setTimeout(r, 50)).then(() => post(s, '/api/refresh'))]); await s.idle(); tr.get = g;
    assert.ok([a.status, b.status].includes('already-refreshing'), `${a.status} ${b.status}`);
    const recorded = loadHealth(ctx).lastRefreshAttempt;
    await s.close();
    // a restart: the last attempt is still shown, from health.json
    s2 = await startServer(ctx, { transport: tr, now: () => clock.t, runner: frameRunner(), autoStart: false });
    const f4 = (await state(s2)).frame; assert.equal(recorded.outcome, 'partial'); assert.match(f4.sub.join(' '), new RegExp(`today, ${F.clockTime(Date.parse(recorded.at))}\\. Refreshed \\d+ of \\d+ eligible sources; 1 failed\\.`), JSON.stringify(f4)); assert.equal(f4.alert, true);
    // an older health file (before U1) has no attempt: it reads as before, and opening and polling do not rewrite it
    const old = { sources: h1.sources, lastSuccessfulRefresh: h1.lastSuccessfulRefresh }; atomicWrite(ctx, rel.health, old);
    const m0 = statSync(join(ctx.home, rel.health)).mtimeMs;
    for (let i = 0; i < 3; i++) { await get(s2, '/'); await state(s2); }
    assert.equal(statSync(join(ctx.home, rel.health)).mtimeMs, m0, 'reading never rewrites health.json'); assert.deepEqual(loadHealth(ctx), old);
    assert.match((await state(s2)).frame.sub.join(' '), /^Last successful refresh: today, 12:00 GMT\.$|Last successful refresh: today, 12:00 GMT\./);
    // a malformed attempt record is ignored (no attempt shown), left as it is until the next attempt replaces it, and nothing else changes
    const bad = { ...old, lastRefreshAttempt: { at: 'not a time', outcome: 'refreshed', counts: {} } }; atomicWrite(ctx, rel.health, bad);
    assert.doesNotMatch((await state(s2)).frame.sub.join(' '), /Last attempt/); assert.deepEqual(loadHealth(ctx), bad);
    clock.t = NOW + 5 * 3600_000; await post(s2, '/api/refresh'); await s2.idle();
    const h5 = loadHealth(ctx); assert.ok(F.validAttempt(h5.lastRefreshAttempt), 'replaced by a valid record'); assert.ok(h5.sources && Object.keys(h5.sources).length, 'the per-source health is kept');
  } finally { await s.close(); if (s2) await s2.close(); }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// A standing session on the offline seam, with one clock for the server and the run, moved by the test.
async function standingSession(ctx, net, clock) {
  return __startRealSessionForTests(ctx, { standingEntry: (x, { pressedAt, ...o }) => __runStandingForTests(x, { ...o, now: () => clock.t, mono: () => performance.now(), pressedAtMono: pressedAt, transportFactory: a => createTransportCore({ ...a, fetchImpl: net.fetchImpl }) }), runner: frameRunner(), now: () => clock.t, log: () => {} });
}

test('FR-U1-6 a standing session: opening, navigating, waiting past the eligible time and polling make no request; readiness comes from the persisted record; a not-due press sends nothing', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), source('beta', { host: 'two.example' })]);
  const net = fictionalNetwork(), clock = { t: Date.now() + 1000 }; let s = await standingSession(h.ctx, net, clock);
  try {
    await s.idle();
    for (const p of ['/', '/live/', '/sources/', '/latest/']) assert.ok(barOf((await get(s, p)).text), p);
    let st = await state(s); assert.equal(st.frame.state, 'ready', JSON.stringify(st.frame)); assert.equal(st.frame.line, 'Ready to refresh.');
    clock.t += 5 * 3600_000; for (let i = 0; i < 20; i++) await state(s); await get(s, '/'); await new Promise(r => setTimeout(r, 300));
    assert.equal(net.log.length, 0, 'opening, navigating, waiting and polling made no request');
    // a press collects; afterwards the next eligible time is the end of the 60-minute interval, from the persisted retrieval record
    const r1 = await post(s, '/api/refresh'); await s.idle();
    assert.equal(r1.attempt.outcome, 'refreshed', JSON.stringify(r1.attempt)); assert.equal(r1.attempt.counts.read, 2); const sent = net.log.length; assert.ok(sent >= 2);
    st = await state(s); assert.equal(st.frame.state, 'not-due'); const lr = Math.max(...Object.values(readFetchState(h.ctx).sources).map(x => x.lastRequestAt || 0));
    assert.match(st.frame.key, new RegExp(`^Next eligible refresh: (today|tomorrow), ${F.clockTime(Math.min(...Object.values(readFetchState(h.ctx).sources).map(x => x.lastRequestAt)) + 3600_000)}\\.$`));
    assert.ok(lr > 0);
    // pressing again before then sends nothing and is recorded as "not due", never as a failure
    clock.t += 10 * 60_000; const r2 = await post(s, '/api/refresh'); await s.idle();
    assert.equal(net.log.length, sent, 'a not-due press made no request'); assert.equal(r2.attempt.outcome, 'not-due'); assert.equal(r2.words, 'No sources were due, so nothing was requested');
    st = await state(s); assert.equal(st.frame.alert, false); assert.doesNotMatch(st.frame.sub.join(' '), /fail/i);
    // a back-off at one origin that ends after its interval: the next eligible time is the latest end that applies to that source
    const until = clock.t + 3 * 3600_000; const fs0 = readFetchState(h.ctx); fs0.origins['https://one.example'] = { ...(fs0.origins['https://one.example'] || {}), blockedUntil: until };
    fs0.origins['https://two.example'] = { ...(fs0.origins['https://two.example'] || {}), blockedUntil: until + 600_000 }; atomicWrite(h.ctx, FETCH_STATE_FILE, fs0);
    st = await state(s); assert.match(st.frame.key, new RegExp(`^Next eligible refresh: (today|tomorrow), ${F.clockTime(until)}\\.$`), JSON.stringify(st.frame));
    // a hold on one source: said apart from waiting, and pointing to Sources
    const fs1 = readFetchState(h.ctx); fs1.sources.alpha = { ...fs1.sources.alpha, hold: { code: 'suspended-http-403', httpStatus: 403, at: new Date(clock.t).toISOString() } }; atomicWrite(h.ctx, FETCH_STATE_FILE, fs1);
    st = await state(s); assert.deepEqual(st.frame.warn, ['1 source suspended or held for review.'], 'a hold is a warning, shown in full'); assert.equal(st.frame.alert, true); assert.match(st.frame.key, /^Next eligible refresh/, 'the other source still has its time');
    // an unreadable retrieval record: no time is invented, and nothing rewrites the file
    writeFileSync(join(h.home, FETCH_STATE_FILE), '{ not json'); const m0 = statSync(join(h.home, FETCH_STATE_FILE)).mtimeMs;
    st = await state(s); assert.equal(st.frame.state, 'unknown'); assert.equal(st.frame.line, 'Refresh status is not available.'); assert.match(st.frame.sub.join(' '), /retrieval record on this computer cannot be read/); assert.doesNotMatch(st.frame.sub.join(' '), /Next eligible/);
    await get(s, '/'); assert.equal(readFileSync(join(h.home, FETCH_STATE_FILE), 'utf8'), '{ not json'); assert.equal(statSync(join(h.home, FETCH_STATE_FILE)).mtimeMs, m0);
    assert.equal(net.log.length, sent, 'still no request');
    // a restart keeps the last attempt (from health.json) and still makes no request on opening
    atomicWrite(h.ctx, FETCH_STATE_FILE, fs1);   // repaired (as a person would, from a backup) before reopening
    await s.close(); s = await standingSession(h.ctx, net, clock); await s.idle();
    assert.match((await state(s)).frame.sub.join(' '), /Last attempt: today, \d\d:\d\d (GMT|BST)\. No sources were due, so nothing was requested\./);
    assert.equal(net.log.length, sent, 'reopening made no request');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
test('FR-U1-7 the Personal copy of the layout: the bar on every page, phone tabs Home | Latest | Saved | Search | Menu, no second Menu or Search, today\'s date marker, identity and wording; the Public files are untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'obs-u1-ws-')); cpSync(join(REPO_ROOT, 'site'), dir, { recursive: true, filter: f => !f.includes('node_modules') && !f.includes(`${join('site', 'dist')}`) });
  const publicBefore = Object.fromEntries(['src/layouts/Base.astro', 'src/components/Menu.astro', 'src/components/Footer.astro', 'src/pages/index.astro', 'src/pages/latest/index.astro'].map(f => [f, readFileSync(join(REPO_ROOT, 'site', f), 'utf8')]));
  applyPatches(dir);
  const rd = f => readFileSync(join(dir, f), 'utf8'), base = rd('src/layouts/Base.astro'), menu = rd('src/components/Menu.astro');
  for (const [f, text] of Object.entries(publicBefore)) assert.equal(readFileSync(join(REPO_ROOT, 'site', f), 'utf8'), text, `the tracked Public file is unchanged: ${f}`);
  assert.ok(existsSync(join(dir, 'src/components/PersonalBar.astro'))); assert.match(base, /<PersonalBar \/>/);
  assert.equal(base.split('<PersonalBar />').length, 2, 'placed once, for every width'); assert.ok(base.indexOf('<PersonalBar />') < base.indexOf('class="utility no-phone"'), 'above the date strip and masthead on wider screens');
  assert.ok(base.indexOf('<PersonalBar />') > base.indexOf('<header class="mhead only-phone">'), 'below the phone header');
  // phone navigation (decision D2): five tabs in this order, Menu and Search only there
  const tab = base.slice(base.indexOf('<nav aria-label="Main" class="tabbar only-phone grid-d">'), base.indexOf('</nav>', base.indexOf('class="tabbar')));
  assert.match(tab, /d\.name === 'Briefing' \|\| d\.name === 'Explore'\) \? null/); assert.match(tab, /<a href="\/search\/" aria-current=\{Astro\.url\.pathname\.startsWith\('\/search'\)/); assert.doesNotMatch(tab, /data-menu-open="search"/, 'Search is its own page (U2), not the Menu again'); assert.match(tab, /data-menu-open="panel"[^>]*aria-controls="menu"[^>]*><Icon name="menu"/);
  assert.ok(tab.indexOf('Search</a>') < tab.indexOf('Menu</a>'));
  const mhead = base.slice(base.indexOf('<header class="mhead only-phone">'), base.indexOf('</header>', base.indexOf('<header class="mhead only-phone">')));
  assert.doesNotMatch(mhead, /data-menu-open|mhead-search|mhead-menu/, 'the phone header has no second Menu or Search'); assert.match(mhead, /data-obs="today-short"/); assert.match(mhead, /class="plabel">Personal</);
  assert.doesNotMatch(base, /msec-top/, 'the phone date row is gone (the header carries the date)');
  // dates and wording
  assert.match(base, /<span data-obs="today">\{dateLong\(snap\.generatedAt\)\}<\/span>/); assert.match(base, /Private reader · No background collection\./);
  assert.doesNotMatch(base, /Free to read|This morning|The world, in perspective|Page updated|nothing leaves this computer/i);
  assert.match(base, /Your private news reader\./); assert.match(base, /Kept stories as of/); assert.match(base, /'Observable Personal'/);
  assert.doesNotMatch(rd('src/components/Footer.astro'), /The world, in perspective|Free to read/); assert.doesNotMatch(rd('src/pages/index.astro'), /This morning|Space &amp; Science Weekly planned/);
  // adaptive sections (decision D7): the prominent lists follow kept coverage; the menu keeps every section
  assert.match(base, /inSection\(s\.id\)\.groups\.length > 0/); assert.match(base, /\.filter\(id => inSection\(id\)\.groups\.length > 0\)/); assert.match(base, /No news section has kept stories yet/);
  assert.match(menu, /\{news\.map\(s => \(/, 'the menu lists every news section, unfiltered');
  // the menu: titles and descriptions on separate lines, no Refresh or status in it, planned roundups hidden
  const personal = menu.slice(menu.indexOf('aria-labelledby="mg-personal"'), menu.indexOf('aria-labelledby="mg-you"'));
  assert.match(personal, /<ul class="mlist mstart">/); assert.equal((personal.match(/<span class="hl hE">[^<]+<\/span><span class="meta">[^<]+<\/span>/g) || []).length, 5);
  assert.doesNotMatch(personal, /data-personal-refresh|data-personal-status/); assert.match(menu, /<div class="bt roundups-m" hidden>/); assert.match(PERSONAL_CSS, /\.roundups-m,#roundups\{display:none !important\}/);
  // Latest points to Reading now
  assert.match(rd('src/pages/latest/index.astro'), /href="\/live\/">Reading now<\/a>/);
  // the bar: content-free, the frame's markers, an accessible name, comfortable targets, and no motion under reduced motion
  for (const m of ['data-obs="status"', 'data-obs="today"', 'data-obs="short"', 'data-obs="flag"', 'data-obs="line"', 'data-obs="key"', 'data-obs="warn"', 'data-obs="more"', 'data-obs="moretext"', '<summary>Details<span class="sr"> about refreshing</span></summary>', 'data-obs="refresh"', 'data-obs="label"', 'role="status"', 'aria-label="Observable Personal: refresh and status"']) assert.ok(PERSONAL_BAR.includes(m), m);
  // the live region holds only the short status and its flag (the Details text is not announced on every change)
  const live = PERSONAL_BAR.match(/<div class="pbar-status"[^>]*role="status"[^>]*>([\s\S]*?)<\/div>/); assert.ok(live); assert.doesNotMatch(live[1], /data-obs="(line|key|warn|moretext)"/);
  assert.doesNotMatch(PERSONAL_CSS, /line-clamp/, 'nothing in the bar is clipped (U1 corrections, finding C)');
  assert.match(PERSONAL_CSS, /\.pbtn\{[^}]*min-height:36px;min-width:44px/, 'U1 refinement: a slim row; the target stays well above the 24 px minimum'); assert.match(PERSONAL_CSS, /\.pbtn\{padding:0 12px;min-height:40px\}/, 'and 40 px on a phone'); assert.match(PERSONAL_CSS, /@media \(prefers-reduced-motion:reduce\)\{\.pbtn\[aria-disabled="true"\] \.pbtn-i\{animation:none\}\}/);
  assert.match(PERSONAL_CSS, /\.pbtn:focus-visible\{outline:3px solid var\(--focus\)/);
  assert.match(PERSONAL_CSS, /@media \(max-width:359px\)\{\.mhead \.mhead-date\{display:none\}\}/, 'below 360 px the date gives way to the name and label (they collided at 320 px in CI screenshots)');
  assert.ok(PATCHES.every(p => !/[\r\n]/.test(p[1])), 'no anchor spans a line');
});

test('FR-U1-8 the bar\'s colours meet WCAG AA in light and dark (from the site\'s own tokens)', () => {
  const css = readFileSync(join(REPO_ROOT, 'site/src/styles/site.css'), 'utf8');
  const tokens = block => Object.fromEntries([...block.matchAll(/--([a-zA-Z0-9]+):(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
  const light = tokens(css.slice(css.indexOf(':root, html.lt {'), css.indexOf('}', css.indexOf(':root, html.lt {'))));
  const darkStart = css.indexOf('--bg:#111317'), dark = { ...light, ...tokens(css.slice(darkStart - 200, css.indexOf('}', darkStart))) };
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    for (const [fg, bg, min, what] of [['ink', 'band', 4.5, 'status line'], ['ink2', 'band', 4.5, 'detail line'], ['vert', 'band', 4.5, 'status needing attention'], ['bg', 'ink', 4.5, 'Refresh button'], ['ink3', 'bg', 4.5, 'phone date'], ['ink', 'bg', 4.5, 'Personal label']]) {
      const r = ratio(t[fg], t[bg]); assert.ok(r >= min, `${name}: ${what} ${fg} on ${bg} is ${r.toFixed(2)}:1`);
    }
  }
});

test('FR-U1-9 grant and renew say what a standing approval now does, without promising a request at the next press', async () => {
  const h = await standingHome([source('alpha')], { grant: [] });
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  const r = await cli(['renew', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  for (const x of [g, r]) {
    assert.equal(x.r.recorded, true, x.text);
    assert.match(x.text, /Future refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied\. With Refresh on open turned on, starting Observable counts as starting one\. Nothing has been requested\./);
    assert.doesNotMatch(x.text, /does not use standing approvals yet|next press|next refresh will/i);
  }
  const head = readFileSync(join(REPO_ROOT, 'src/personal/app/cli-real.mjs'), 'utf8'); assert.doesNotMatch(head, /Refresh does not use them yet|Refresh does not use standing approvals yet/);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
test('FR-U1-10 the compact bar (U1 refinement): a short status and one flag on the bar, everything else in Details; not-due feedback; counts of one are singular', () => {
  const now = at('2026-12-14T01:30:00Z'), success = '2026-12-14T01:06:00Z';
  const notDue = F.readinessFrom({ a: { state: 'not-due', until: '2026-12-14T02:06:00Z' } }, { kind: 'standing' }), ready = F.readinessFrom({ a: { state: 'due' } }, { kind: 'standing' });
  const counts = o => ({ read: 0, notDue: 0, failed: 0, deferred: 0, held: 0, blocked: 0, cancelled: 0, ...o });
  const v = o => F.frameView({ now, lastSuccess: success, readiness: notDue, ...o });
  // the principal text is the last successful refresh, never "No sources are due yet"
  const idle = v({}); assert.equal(idle.short, 'Refreshed 01:06'); assert.equal(idle.flag, ''); assert.equal(idle.flagLevel, ''); assert.deepEqual(idle.details, ['No sources are due yet.', 'Next eligible refresh: today, 02:06 GMT.', 'Last successful refresh: today, 01:06 GMT.']);
  assert.equal(v({ readiness: ready }).short, 'Refreshed 01:06'); assert.equal(v({ lastSuccess: null, readiness: ready }).short, 'Not refreshed yet');
  assert.equal(F.shortWhen(at('2026-12-13T22:07:00Z'), now), 'yesterday 22:07'); assert.equal(F.shortWhen(at('2026-12-05T12:00:00Z'), now), '5 Dec 12:00'); assert.equal(F.shortWhen(at('2026-07-01T11:00:00Z'), at('2026-07-01T12:00:00Z')), '12:00', 'London time in summer');
  assert.equal(v({ refreshing: true, progress: { read: 1, eligible: 2 } }).short, 'Refreshing news…'); assert.equal(v({ building: true }).short, 'Updating pages…');
  // a not-due press: answered on the bar for 90 s, with the time it becomes due; then the bar shows the last success again
  const press = F.attemptRecord({ at: now - 20_000, counts: counts({ notDue: 1 }) });
  const fb = v({ attempt: press }); assert.equal(fb.short, 'Nothing due until 02:06'); assert.equal(fb.flag, ''); assert.equal(fb.alert, false);
  assert.equal(F.frameView({ now: now + 2 * 60_000, lastSuccess: success, readiness: notDue, attempt: press }).short, 'Refreshed 01:06');
  assert.equal(v({ attempt: press, readiness: F.readinessFrom({ a: { state: 'not-due' } }, { kind: 'standing' }) }).short, 'Nothing due yet', 'no time is invented');
  // warnings: a few words on the bar, the full account first in Details; collection success and page build failure stay apart
  const built = v({ attempt: F.attemptRecord({ at: at(success), counts: counts({ read: 2 }) }), buildProblem: { code: 'build-failed' }, pagesBuiltAt: success });
  assert.equal(built.short, 'Refreshed 01:06'); assert.equal(built.flag, 'Pages not updated'); assert.equal(built.flagLevel, 'warn'); assert.match(built.details[1], /^Pages not updated: the rebuild failed\./);
  assert.match(built.details.join(' '), /Refreshed 2 of 2 eligible sources\./, 'the collection is reported as the success it was');
  const stopped = v({ attempt: F.attemptRecord({ at: at(success), counts: counts({ read: 1, deferred: 1 }), reason: 'retrieval-state-write-failed' }) });
  assert.equal(stopped.flag, 'Refresh stopped: retrieval record could not be saved'); assert.match(stopped.details.join(' '), /Stopped early: the retrieval record on this computer could not be saved, so nothing more was requested/);
  const both = v({ attempt: F.attemptRecord({ at: at(success), counts: counts({ read: 1, failed: 1 }) }), buildProblem: { code: 'build-failed' } });
  assert.equal(both.flag, 'Pages not updated (1 more in Details)', 'a second warning is counted, never dropped');
  assert.equal(v({ attempt: F.attemptRecord({ at: now - 60_000, refused: 'collection-lock-ambiguous' }) }).flag, 'Refresh did not run');
  assert.equal(v({ attempt: F.attemptRecord({ at: now - 60_000, counts: counts({ failed: 2 }) }) }).flag, 'Refresh failed');
  assert.equal(v({ attempt: F.attemptRecord({ at: at(success), counts: counts({ read: 2, failed: 1 }) }) }).flag, '1 source failed');
  assert.equal(v({ readiness: F.readinessFrom({ a: { state: 'held' }, b: { state: 'not-due', until: '2026-12-14T02:06:00Z' } }, { kind: 'standing' }) }).flag, '1 source held for review');
  const cancelled = v({ attempt: F.attemptRecord({ at: at(success), counts: counts({ read: 2, cancelled: 1 }) }) }); assert.equal(cancelled.flag, '', 'a withdrawal is not a warning'); assert.match(cancelled.details.join(' '), /1 cancelled/);
  const unknown = v({ readiness: { state: 'unknown', unknown: 'retrieval-state-unreadable' } }); assert.equal(unknown.flag, 'Refresh status unavailable'); assert.equal(unknown.flagLevel, 'warn');
  const none = v({ readiness: F.readinessFrom({ a: { state: 'blocked', reason: 'no-standing-approval' } }, { kind: 'standing' }) }); assert.equal(none.flag, 'No source can be refreshed now'); assert.equal(none.flagLevel, 'info');
  // the bar as served: the short status and flag in the live region, the account in Details
  const html = F.fillFrame(F.BAR_INNER, built, now);
  assert.match(html, /<div class="pbar-status" data-obs="status" data-personal-status role="status" data-state="not-due" data-bad><span class="pbar-short" data-obs="short">Refreshed 01:06<\/span><span class="pbar-flag" data-obs="flag" data-level="warn">Pages not updated<\/span><\/div>/);
  assert.match(html, /<details class="pbar-more" data-obs="more"><summary>Details<span class="sr"> about refreshing<\/span><\/summary><div class="pbar-panel"><p class="pbar-state" data-obs="line">No sources are due yet\.<\/p><p class="pbar-warn" data-obs="warn">Pages not updated: the rebuild failed/);
  assert.match(F.fillFrame(F.BAR_INNER, idle, now), /<span class="pbar-flag" data-obs="flag" hidden><\/span>/);
  for (const x of [idle, fb, built, stopped, both]) { assert.ok(x.short.length <= 32, x.short); assert.ok(x.flag.length <= 60, x.flag); assert.doesNotMatch(`${x.short} ${x.flag}`, /up to date|UTC/i); }
  // the page script: the live region is rewritten only when its words change; Details is never closed or rebuilt by a poll; a page update waits while it is open
  assert.match(PERSONAL_JS, /if \(short && short\.textContent !== \(f\.short \|\| ''\)\) short\.textContent = f\.short \|\| '';/);
  assert.doesNotMatch(PERSONAL_JS.slice(PERSONAL_JS.indexOf('function renderFrame'), PERSONAL_JS.indexOf('// Escape closes')), /\.open\s*=|innerHTML|removeChild|focus\(/, 'renderFrame never touches the disclosure or the focus');
  assert.match(PERSONAL_JS, /function holding\(\) \{ return document\.querySelector\('\[data-confirm\]:not\(\[hidden\]\)'\) \|\| document\.querySelector\('\.pbar details\[open\]'\); \}/);
  // "1 story", not "1 stories", in the Personal copy; the Public files are untouched
  const dir = mkdtempSync(join(tmpdir(), 'obs-u1-ws-')); cpSync(join(REPO_ROOT, 'site'), dir, { recursive: true, filter: f => !f.includes('node_modules') && !f.includes(`${join('site', 'dist')}`) });
  const files = ['src/layouts/Base.astro', 'src/pages/index.astro', 'src/components/Edition.astro', 'src/pages/latest/index.astro'], before = files.map(f => readFileSync(join(REPO_ROOT, 'site', f), 'utf8'));
  applyPatches(dir);
  const all = files.map(f => readFileSync(join(dir, f), 'utf8')).join('\n');
  assert.doesNotMatch(all, /\.length\} stories/, 'every count of stories in these files chooses story or stories');
  assert.equal((all.match(/=== 1 \? 'story' : 'stories'/g) || []).length, 7);
  files.forEach((f, i) => assert.equal(readFileSync(join(REPO_ROOT, 'site', f), 'utf8'), before[i], `Public ${f} unchanged`));
});
