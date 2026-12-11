// Feed and terms-page verification: planning refuses what is not approved, an approval is bound to the exact request plan,
// everything is validated before the first request, classification never turns a failed or incomplete check into "inactive",
// pages are never treated as licensing evidence, output can only go to a dedicated safe directory, and responses are reduced
// to metadata. No network is used: every request goes to a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, symlinkSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllowList, loadApproval, planVerification, preflight, approvedSelection, classifyFeed, classifyPage, compareArchive, runVerification, HASH_METHOD, MAX_APPROVAL_DAYS, Refused } from '../src/sources/verify.mjs';
import { prepareOutputDir, claimResultFile, OutputRefused } from '../src/sources/verify-output.mjs';
import { createFetcher } from '../src/ingest/fetcher.mjs';
import { validateRegister } from '../src/sources/register.mjs';
import { isEntryPoint } from '../src/util/entrypoint.mjs';
import { main } from '../scripts/verify-feeds.mjs';
import { symlinkSkip } from './symlink-support.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The first verification plan (23 requests, hash 3b798a60…) was approved and run against the register as it stood on 1 December 2026.
// NASA's text rights were narrowed to pending on 2 December (docs/sources/register-history/), and the tool correctly no longer plans a
// NASA feed request against today's register. These tests pin the HISTORICAL plan, so they use the register as it was then: today's
// register with NASA's previous record restored from the preserved history file. Nothing here reads the narrowing as reversed.
const NOW_REGISTER = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const NASA_BEFORE = JSON.parse(/```json\r?\n([\s\S]*?)\r?\n```/.exec(readFileSync(new URL('../docs/sources/register-history/nasa-2026-12-02-text-rights-narrowed.md', import.meta.url), 'utf8'))[1]);
const REGISTER = { ...NOW_REGISTER, sources: NOW_REGISTER.sources.map(s => (s.id === 'nasa' ? { ...s, ...NASA_BEFORE } : s)) };
const ALLOW_RAW = JSON.parse(readFileSync(new URL('../config/verification-allowlist.json', import.meta.url), 'utf8'));
const APPROVAL_RAW = JSON.parse(readFileSync(new URL('../config/verification-approval.json', import.meta.url), 'utf8'));
const CANARY = 'CANARY-TITLE-MUST-NOT-LEAK';
const CHECK = '2026-12-01';
const NOW = new Date('2026-12-02T10:00:00Z');
const feed = (...dates) => Buffer.from(`<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>${dates.map((d, i) => `<item><title>${CANARY} ${i}</title><link>https://x.example/${CANARY}${i}</link><description>${CANARY} body</description>${d ? `<pubDate>${d}</pubDate>` : ''}</item>`).join('')}</channel></rss>`);
const ok = (body, contentType = 'application/rss+xml') => ({ status: 200, body, contentType, ms: 5 });
const cls = r => classifyFeed(r, { checkedAt: CHECK }).proposed;
const fullPlan = (allow = loadAllowList(ALLOW_RAW), register = REGISTER) => planVerification({ register, allow, sourceIds: [...allow.sources], pageIds: [...allow.pages.keys()] });
const approvalFor = (plan, over = {}) => ({ id: 'first-run-2026-12', by: 'Dream', at: '2026-12-01', validFrom: '2026-12-02', validUntil: '2026-12-04',
  planHash: plan.planHash, sourceIds: plan.feeds.map(f => f.id), pageIds: plan.pages.map(p => p.id), feedUrls: plan.requests.filter(r => r.kind === 'feed').map(r => r.url),
  pageUrls: plan.requests.filter(r => r.kind === 'page').map(r => r.url), robotsUrls: plan.requests.filter(r => r.kind === 'robots').map(r => r.url), ...over });
const loadedApproval = (a, ) => { const r = loadApproval({ version: 1, approval: a }); assert.deepEqual(r.errors, []); return r.approval; };
const tmp = () => mkdtempSync(join(tmpdir(), 'vf-'));
const GOOD_PAGE = marker => Buffer.from(`<html><head><title>Terms</title></head><body><main><h1>Terms of use</h1><p>${('Content may be reused with credit. '.repeat(12))} ${marker}</p></main></body></html>`);

// A fake network: records every URL asked for.
function fakeNet(routes) {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    const r = routes[url];
    if (!r) return { status: 404, headers: { get: () => null }, body: (async function* () {})() };
    return { status: r.status, headers: { get: k => (r.headers || {})[k.toLowerCase()] ?? null }, body: (async function* () { if (r.body) yield r.body; })() };
  };
  return { asked, fetchImpl, makeFetcher: opts => createFetcher({ fetchImpl, ...opts }) };
}
const ROBOTS = o => ({ [`${o}/robots.txt`]: { status: 200, body: Buffer.from('User-agent: *\nAllow: /\n') } });
// Routes that make the whole approved plan succeed.
function allGood() {
  const plan = fullPlan(); const routes = {};
  for (const r of plan.requests) {
    if (r.kind === 'robots') routes[r.url] = ROBOTS(new URL(r.url).origin)[r.url];
    else if (r.kind === 'feed') routes[r.url] = { status: 200, body: feed('Mon, 30 Nov 2026 09:00:00 GMT') };
    else routes[r.url] = { status: 200, body: GOOD_PAGE(plan.pages.find(p => p.id === r.id).expect.join(' ')), headers: { 'content-type': 'text/html' } };
  }
  return routes;
}

// ---- planning ----
test('V1 the proposed allow-list is valid, lists only tier-1 sources, and the approval file records nothing or exactly the one reviewed approval', () => {
  const allow = loadAllowList(ALLOW_RAW);
  const plan = fullPlan(allow);
  if (APPROVAL_RAW.approval === null) { assert.equal(loadApproval(APPROVAL_RAW).approval, null); assert.equal(APPROVAL_RAW.retired[0].id, 'verify-2026-12-01-first-run'); }
  else {
    // The recorded approval (1 Dec 2026) is bound to the exact plan Dream approved, a window of at most 7 days, and one run.
    const { approval, errors } = loadApproval(APPROVAL_RAW);
    assert.deepEqual(errors, []);
    assert.equal(approval.planHash, '3b798a60a4d1522cb3920e42e35b94e54e31c33ecd043683748edea4b5c303ab');
    assert.equal(approval.planHash, plan.planHash, 'the approved hash is still the plan hash');
    assert.equal(approval.by, 'Dream');
    assert.equal(approval.id, 'verify-2026-12-01-first-run');
    assert.ok((Date.parse(approval.validUntil) - Date.parse(approval.validFrom)) / 86_400_000 + 1 <= 7);
    assert.deepEqual(preflight({ register: REGISTER, allow, approval, plan, now: new Date(`${approval.validFrom}T12:00:00Z`) }), []);
  }
  assert.deepEqual(plan.refused, []);
  assert.equal(plan.feeds.length, 6);
  assert.equal(plan.pages.length, 10);
  assert.ok(validateRegister(REGISTER).ok, 'the register itself is valid');
});

test('V2 planning: no "all" mode, nothing off the allow-list, and tier 3 is refused even when listed', () => {
  const allow = loadAllowList({ ...ALLOW_RAW, sources: [...ALLOW_RAW.sources, 'the-conversation-uk', 'undark', 'tech-policy-press'] });
  assert.throws(() => planVerification({ register: REGISTER, allow }), /no "all" mode/);
  const plan = planVerification({ register: REGISTER, allow, sourceIds: ['all', '*', 'the-guardian', 'the-conversation-uk', 'undark', 'tech-policy-press', 'mongabay'] });
  assert.deepEqual(plan.feeds.map(f => f.id), ['mongabay']);
  const why = id => plan.refused.find(r => r.id === id).reason;
  assert.match(why('all'), /no "all" mode/);
  assert.match(why('the-guardian'), /not on the source allow-list/);
  for (const id of ['the-conversation-uk', 'undark', 'tech-policy-press']) assert.match(why(id), /tier 3 is not authorised/, id);
  assert.match(why('undark'), /not-permitted/);
});

test('V3 a confirmed but unevidenced fetch right is also tier 3', () => {
  const reg = structuredClone(REGISTER);
  reg.sources.find(x => x.id === 'mongabay').evidence.termsArchive.status = 'pending';
  const plan = planVerification({ register: reg, allow: loadAllowList(ALLOW_RAW), sourceIds: ['mongabay'] });
  assert.deepEqual(plan.feeds, []);
  assert.match(plan.refused[0].reason, /confirmed but not evidenced/);
});

test('V4 pages: only listed ids; a page of an unknown source is refused', () => {
  const allow = loadAllowList({ ...ALLOW_RAW, pages: [...ALLOW_RAW.pages, { id: 'ghost', sourceId: 'nobody', url: 'https://x.example/t', expect: ['terms of use'] }] });
  const plan = planVerification({ register: REGISTER, allow, pageIds: ['mongabay-terms', 'not-listed', 'ghost'] });
  assert.deepEqual(plan.pages.map(p => p.id), ['mongabay-terms']);
  assert.deepEqual(plan.refused.map(r => r.reason).sort(), ['its source nobody is not in the register', 'not on the page allow-list']);
});

test('V5 a malformed allow-list is rejected, and every page needs marker phrases', () => {
  assert.throws(() => loadAllowList({ sources: 'x', pages: [] }), /invalid allow-list/);
  assert.throws(() => loadAllowList({ sources: [], pages: [{ id: 'p', sourceId: 's', url: 'http://x.example/', expect: ['terms'] }] }), /https only/);
  assert.throws(() => loadAllowList({ sources: ['a', 'a'], pages: [] }), /duplicate source id/);
  assert.throws(() => loadAllowList({ sources: [], pages: [{ id: 'p', sourceId: 's', url: 'https://x.example/' }] }), /expect needs/);
  assert.throws(() => loadAllowList({ sources: [], pages: [{ id: 'p', sourceId: 's', url: 'https://x.example/', expect: ['no'] }] }), /expect needs/);
});

test('V25 the exact proposed request plan is pinned: 23 requests, robots.txt once per origin and before its first request, and a stable hash', () => {
  const plan = fullPlan();
  const kinds = plan.requests.reduce((m, r) => (m[r.kind] = (m[r.kind] || 0) + 1, m), {});
  assert.deepEqual(kinds, { robots: 7, feed: 6, page: 10 });
  const seen = new Set();
  for (const r of plan.requests) { const o = new URL(r.url).origin; if (r.kind === 'robots') { assert.ok(!seen.has(o), `robots.txt asked twice for ${o}`); seen.add(o); } else assert.ok(seen.has(o), `${r.url} comes before its robots.txt`); assert.ok(r.url.startsWith('https://')); }
  assert.deepEqual(plan.requests.map(r => r.seq), plan.requests.map((_, i) => i + 1));
  assert.equal(plan.planHash, PINNED_PLAN_HASH, 'the plan changed: review it, then update this pin AND docs/sources/VERIFICATION-FIRST-RUN-PROPOSAL.md together');
});
const PINNED_PLAN_HASH = '3b798a60a4d1522cb3920e42e35b94e54e31c33ecd043683748edea4b5c303ab';

// ---- approval ----
test('V15 an approval must be complete, real-dated and short-lived', () => {
  const plan = fullPlan(); const good = approvalFor(plan);
  assert.deepEqual(loadApproval({ approval: good }).errors, []);
  const bad = over => loadApproval({ approval: { ...good, ...over } }).errors.join(' | ');
  assert.match(bad({ id: 'x' }), /approval.id/);
  assert.match(bad({ by: '' }), /approval.by/);
  assert.match(bad({ validFrom: '2026-02-30' }), /validFrom must be a real/);
  assert.match(bad({ validUntil: '2026-12-01' }), /before validFrom/);
  assert.match(bad({ validUntil: '2026-12-20' }), new RegExp(`at most ${MAX_APPROVAL_DAYS} days`));
  assert.match(bad({ planHash: 'abc' }), /planHash/);
  assert.match(bad({ feedUrls: [] }), /feedUrls/);
  assert.match(bad({ pageIds: undefined }), /pageIds/);
  assert.equal(loadApproval({ approval: null }).approval, null);
});

test('V16 an approval does not silently extend to a changed URL, destination, list, config or date', () => {
  const plan = fullPlan(); const appr = loadedApproval(approvalFor(plan));
  const pf = (p, a = appr, now = NOW, reg = REGISTER, allow = loadAllowList(ALLOW_RAW)) => preflight({ register: reg, allow, approval: a, plan: p, now });
  assert.deepEqual(pf(plan), [], 'the exact plan passes');
  // a feed url edited in the register
  const reg1 = structuredClone(REGISTER); reg1.sources.find(s => s.id === 'mongabay').feeds[0].url = 'https://news.mongabay.com/other-feed/';
  const p1 = fullPlan(loadAllowList(ALLOW_RAW), reg1);
  const w1 = pf(p1, appr, NOW, reg1).join('|'); assert.match(w1, /a feed url differs/); assert.match(w1, /plan hash differs/);
  // a feed moved to another host: a new robots.txt destination
  const reg2 = structuredClone(REGISTER); reg2.sources.find(s => s.id === 'ons').feeds[0].url = 'https://elsewhere.example/feed';
  assert.match(pf(fullPlan(loadAllowList(ALLOW_RAW), reg2), appr, NOW, reg2).join('|'), /robots.txt url differs/);
  // a page url edited in the allow-list
  const raw3 = structuredClone(ALLOW_RAW); raw3.pages[0].url = 'https://globalvoices.org/about/changed/';
  assert.match(pf(fullPlan(loadAllowList(raw3)), appr, NOW, REGISTER, loadAllowList(raw3)).join('|'), /page url differs/);
  // marker phrases changed (they decide what counts as the right page)
  const raw4 = structuredClone(ALLOW_RAW); raw4.pages[0].expect = ['something else entirely'];
  assert.match(pf(fullPlan(loadAllowList(raw4)), appr, NOW, REGISTER, loadAllowList(raw4)).join('|'), /plan hash differs/);
  // a later list: one more or one fewer source or page
  const raw5 = structuredClone(ALLOW_RAW); raw5.pages.pop();
  assert.match(pf(fullPlan(loadAllowList(raw5)), appr, NOW, REGISTER, loadAllowList(raw5)).join('|'), /page ids differ/);
  const raw6 = structuredClone(ALLOW_RAW); raw6.sources.pop();
  assert.match(pf(fullPlan(loadAllowList(raw6)), appr, NOW, REGISTER, loadAllowList(raw6)).join('|'), /source ids differ/);
  // a source whose fetch right changed
  const reg7 = structuredClone(REGISTER); reg7.sources.find(s => s.id === 'nasa').evidence.termsArchive.status = 'pending';
  assert.match(pf(fullPlan(loadAllowList(ALLOW_RAW), reg7), appr, NOW, reg7).join('|'), /refused items|source ids differ/);
  // validity window
  assert.match(pf(plan, appr, new Date('2026-12-01T23:59:59Z')).join('|'), /not valid until 2026-12-02/);
  assert.match(pf(plan, appr, new Date('2026-12-05T00:00:00Z')).join('|'), /expired on 2026-12-04/);
  assert.deepEqual(pf(plan, appr, new Date('2026-12-04T23:59:59Z')), [], 'the last day is inside the window');
  // no approval at all
  assert.match(pf(plan, null).join('|'), /no approval/);
});

test('V17 an invalid register stops the run before any request', async () => {
  const dir = tmp(); const reg = structuredClone(REGISTER); delete reg.sources[0].id;
  const regFile = join(dir, 'reg.json'); writeFileSync(regFile, JSON.stringify(reg));
  const appr = approvalFor(fullPlan()); const apprFile = join(dir, 'appr.json'); writeFileSync(apprFile, JSON.stringify({ version: 1, approval: appr }));
  const net = fakeNet(allGood());
  await assert.rejects(main(['--register', regFile, '--approval', apprFile, '--run', '--out-dir', join(dir, 'out')], { makeFetcher: net.makeFetcher, now: () => NOW, repoRoot: ROOT, out: () => {} }), e => { assert.ok(e instanceof Error); return /register is invalid|TypeError|undefined/.test(e.message) || e instanceof TypeError; });
  assert.deepEqual(net.asked, []);
  assert.ok(!existsSync(join(dir, 'out')), 'no output directory was created either');
  // an invalid allow-list
  const allowFile = join(dir, 'allow.json'); writeFileSync(allowFile, JSON.stringify({ sources: 'x', pages: [] }));
  await assert.rejects(main(['--allow', allowFile, '--approval', apprFile, '--run', '--out-dir', join(dir, 'out')], { makeFetcher: net.makeFetcher, now: () => NOW, repoRoot: ROOT, out: () => {} }), /invalid allow-list/);
  assert.deepEqual(net.asked, []);
});

// ---- classification ----
test('V6 classification: only a fetched and parsed feed can be active or stale', () => {
  assert.deepEqual([cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT'))).status, cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT'))).newestItemAt], ['active', '2026-11-30']);
  assert.equal(cls(ok(feed('Sun, 01 Nov 2026 09:00:00 GMT'))).status, 'active', '30 days old is inside the window');
  const stale = cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT', 'Fri, 01 Jan 2021 09:00:00 GMT')));
  assert.deepEqual([stale.status, stale.newestItemAt], ['stale', '2026-10-31']);
});

test('V6b a feed with dated and undated items is never declared inactive on incomplete evidence', () => {
  const mixedOld = cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT', null)));
  assert.equal(mixedOld.status, 'unverifiable'); assert.match(mixedOld.note, /1 of 2 items have no usable date/); assert.match(mixedOld.note, /does not establish inactivity/);
  const mixedNew = cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT', null, null)));
  assert.equal(mixedNew.status, 'active', 'a recent dated item is positive evidence even when others are undated'); assert.match(mixedNew.note, /2 of 3 items have no usable date/);
  assert.equal(cls(ok(feed(null, null))).status, 'unverifiable');
  assert.equal(cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT', 'Fri, 01 Jan 2021 09:00:00 GMT'))).status, 'stale', 'complete evidence still allows stale');
});

test('V7 classification: every failure is something other than stale', () => {
  const s = r => cls(r).status;
  assert.equal(s({ status: 'blocked', code: 'disallowed by robots.txt' }), 'blocked');
  for (const st of [401, 403, 429]) assert.equal(s({ status: st }), 'blocked', String(st));
  assert.equal(s({ status: 404 }), 'not-found');
  assert.equal(s({ status: 410 }), 'not-found');
  assert.equal(s({ status: 301, location: 'https://new.example/feed', finalUrl: 'https://old.example/feed' }), 'moved');
  assert.equal(s({ status: 'error', code: 'timeout' }), 'unreachable');
  assert.equal(s({ status: 'error', code: 'not-approved' }), 'unreachable');
  assert.equal(s({ status: 503 }), 'unreachable');
  assert.equal(s(ok(Buffer.from('<html><body>not a feed</body></html>'))), 'unverifiable');
  assert.equal(s(ok(feed('Fri, 01 Jan 2027 09:00:00 GMT'))), 'unverifiable', 'a date after the check is not reliable');
});

test('V8 a 304 never establishes a newest-item date', () => {
  const p = cls({ status: 304 });
  assert.equal(p.status, 'unverifiable');
  assert.ok(!('newestItemAt' in p));
});

test('V9 every proposed record is a valid register operational record', () => {
  const recs = [cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT'))), cls({ status: 404 }), cls({ status: 304 }), cls({ status: 429 }), cls({ status: 'blocked', code: 'robots' }), cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT'))), cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT', null)))];
  for (const [i, rec] of recs.entries()) {
    const copy = structuredClone(REGISTER); copy.sources[0].operational = rec;
    assert.deepEqual((validateRegister(copy).errors || []).filter(e => /operational/.test(e)), [], `record ${i} (${rec.status}) must validate`);
  }
});

test('V10 pages: only hashes, sizes and counts are kept; the word "archived" is not used for a hash-only check', () => {
  const body = GOOD_PAGE('creative commons');
  const p = classifyPage({ status: 200, body, contentType: 'text/html' }, { checkedAt: CHECK, expect: ['creative commons'], url: 'https://x.example/t' });
  assert.deepEqual(Object.keys(p).sort(), ['bytes', 'comparison', 'evidence', 'hashMethod', 'markers', 'outcome', 'retrievedAt', 'sha256', 'status', 'textSha256']);
  assert.equal(p.outcome, 'hash-only-check'); assert.equal(p.evidence, 'none'); assert.equal(p.markers, '1 of 1');
  assert.ok(!JSON.stringify(p).includes('archived-hash'));
  assert.equal(classifyPage({ status: 302 }, { checkedAt: CHECK }).outcome, 'moved');
  for (const st of [401, 403, 429]) assert.equal(classifyPage({ status: st }, { checkedAt: CHECK }).outcome, 'blocked');
});

test('V22 a 200 login, challenge, unrelated, thin or non-HTML page is not accepted as the terms page', () => {
  const run = (body, ct = 'text/html', expect = ['creative commons']) => classifyPage({ status: 200, body: Buffer.from(body), contentType: ct }, { checkedAt: CHECK, expect });
  const long = 'Welcome to the site. '.repeat(30);
  const cases = {
    login: `<html><body><form><input type="password" name="p"></form>${long} creative commons</body></html>`,
    challenge: '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing the site. Enable JavaScript and cookies to continue. ' + 'Please wait. '.repeat(20) + 'creative commons</body></html>',
    unrelated: `<html><body>${long}</body></html>`,
    thin: '<html><body>creative commons</body></html>',
    cookieWall: `<html><body>${long}</body></html>`,
  };
  for (const [k, b] of Object.entries(cases)) { const r = run(b); assert.equal(r.outcome, 'content-not-as-expected', k); assert.equal(r.evidence, 'none'); assert.ok(!('comparison' in r), k); }
  assert.equal(run('{"a":1}', 'application/json').outcome, 'content-not-as-expected');
  assert.equal(run(`<html><body>${long} creative commons</body></html>`).outcome, 'hash-only-check', 'the same page with its marker passes');
  assert.match(run(`<html><body>${long}</body></html>`, 'text/html', ['creative commons', 'attribution']).note, /0 of 2 expected marker/);
});

test('V23 the hash method is pinned, so a change that would make new hashes incomparable with the archive fails here', () => {
  const html = '<html><head><style>x{}</style></head><body><h1>Terms</h1><p>Use &amp; reuse &#8211; fine.</p><script>1</script></body></html>';
  const long = Buffer.from(html + ' '.repeat(10));
  assert.equal(HASH_METHOD.id, 'htmlToText-v1');
  const r = classifyPage({ status: 200, body: Buffer.from(html.replace('fine.', 'fine. ' + 'x '.repeat(150))), contentType: 'text/html' }, { checkedAt: CHECK, expect: ['terms'] });
  assert.equal(r.outcome, 'hash-only-check');
  const h = createHashOf(htmlToTextFor(html));
  assert.equal(h, 'ad8c88ea43c625cea8056395df4b3b55f96d89ed8781ff992f96cbbb90dfa7c5');
  assert.ok(long.length > 0);
});
import { createHash } from 'node:crypto';
import { htmlToText } from '../src/ingest/feed.mjs';
const htmlToTextFor = s => htmlToText(s);
const createHashOf = s => createHash('sha256').update(s).digest('hex');

test('V24 archive comparison: same method or reported incompatible; never a statement about a permission', () => {
  const cur = { sha256: 'a'.repeat(64), textSha256: 'b'.repeat(64), url: 'https://x.example/t' };
  const arch = { url: 'https://x.example/t', sha256: 'a'.repeat(64), textSha256: 'b'.repeat(64), retrievedAt: '2026-11-28T00:56:06Z' };
  assert.equal(compareArchive(cur, arch).state, 'unchanged');
  assert.equal(compareArchive({ ...cur, sha256: 'c'.repeat(64) }, arch).state, 'markup-changed-text-same');
  assert.equal(compareArchive({ ...cur, textSha256: 'd'.repeat(64) }, arch).state, 'text-changed');
  assert.equal(compareArchive(cur, null).state, 'no-archive');
  assert.equal(compareArchive(cur, { ...arch, url: 'https://x.example/other' }).state, 'incompatible');
  assert.equal(compareArchive(cur, { ...arch, textSha256: null }).state, 'incompatible');
  for (const c of [compareArchive(cur, arch), compareArchive({ ...cur, textSha256: 'd'.repeat(64) }, arch), compareArchive(cur, null)]) {
    assert.match(c.effect, /does not confirm, renew, narrow or withdraw any permission|^none/);
    assert.ok(!/right|permission(?!s? )/.test(Object.keys(c).join(' ')), 'no field names a right');
  }
  // end to end: a changed page leaves the register untouched
  const before = JSON.stringify(REGISTER);
  const p = classifyPage({ status: 200, body: GOOD_PAGE('creative commons'), contentType: 'text/html' }, { checkedAt: CHECK, expect: ['creative commons'], url: 'https://x.example/t', archive: arch });
  assert.equal(p.comparison.state, 'text-changed'); assert.equal(JSON.stringify(REGISTER), before);
});

// ---- running ----
test('V11 a run makes the approved requests in order, follows no redirect, sends no conditional header, and leaks no content', async () => {
  const plan = fullPlan(); const routes = allGood();
  routes['https://news.mongabay.com/feed/'] = { status: 301, headers: { location: 'https://elsewhere.example/feed' } };
  routes[plan.pages[0].url].body = Buffer.from(`<html><body>${CANARY}</body></html>`);
  const net = fakeNet(routes);
  const approved = new Set(plan.requests.map(r => r.url));
  const fetcher = net.makeFetcher({ requestGate: u => approved.has(u), robotsMode: 'verification' });
  const res = await runVerification({ plan, fetcher, checkedAt: CHECK });
  assert.equal(res.feeds.find(x => x.id === 'mongabay').proposed.status, 'moved');
  assert.equal(res.feeds.find(x => x.id === 'global-voices').proposed.status, 'active');
  assert.equal(res.pages[0].outcome, 'content-not-as-expected');
  assert.ok(!net.asked.some(u => u.includes('elsewhere.example')), 'a redirect target was contacted');
  assert.deepEqual([...new Set(net.asked)].sort(), [...approved].sort(), 'exactly the approved urls, nothing else');
  assert.equal(net.asked.length, approved.size, 'each exactly once');
  assert.ok(!JSON.stringify(res).includes(CANARY), 'feed or page text leaked into the result');
  assert.match(JSON.stringify(res), /not licensing evidence/);
});

test('V12 the command plans by default with no request, and refuses to run without an approval', async () => {
  const net = fakeNet({}); let printed = '';
  const plan = await main(['--holds', 'none', '--sources', 'global-voices,undark', '--pages', 'nope'], { makeFetcher: net.makeFetcher, out: s => { printed += s; }, now: () => NOW });
  assert.equal(plan.mode, 'plan-only'); assert.equal(plan.requestsMade, 0); assert.equal(plan.wouldRunNow, false);
  assert.deepEqual(plan.requests.map(r => r.kind), ['robots', 'feed']);
  assert.equal(plan.refused.length, 2);
  assert.ok(printed.includes('plan-only'));
  const none = join(tmp(), 'none.json'); writeFileSync(none, JSON.stringify({ version: 1, approval: null }));
  await assert.rejects(main(['--approval', none, '--run', '--out-dir', join(tmp(), 'o')], { makeFetcher: net.makeFetcher, out: () => {}, now: () => NOW }), /no approval is recorded/);
  await assert.rejects(main(['--approval', none, '--run', '--sources', 'global-voices'], { makeFetcher: net.makeFetcher, out: () => {} }), /not accepted with --run/);
  await assert.rejects(main(['--approval', none], { makeFetcher: net.makeFetcher, out: () => {} }), /no "all" mode/);
  assert.deepEqual(net.asked, [], 'no request was made');
});

test('V18 an approved run writes one new file, and the same approval cannot run twice', async () => {
  const dir = tmp(); const appr = approvalFor(fullPlan()); const apprFile = join(dir, 'appr.json'); writeFileSync(apprFile, JSON.stringify({ version: 1, approval: appr }));
  const outDir = join(dir, 'results'); const net = fakeNet(allGood()); let said = '';
  const regFile = join(dir, 'register-first-run.json'); writeFileSync(regFile, JSON.stringify(REGISTER));   // the register as at the first run (see the top of this file)
  const args = ['--register', regFile, '--holds', 'none', '--approval', apprFile, '--run', '--out-dir', outDir];
  const res = await main(args, { makeFetcher: net.makeFetcher, now: () => NOW, repoRoot: ROOT, out: s => { said += s; } });
  assert.equal(net.asked.length, 23); assert.equal(res.requestsMade, 23); assert.equal(res.gateRefusals, 0);
  assert.deepEqual(readdirSync(outDir), ['verify-first-run-2026-12.json']);
  const written = JSON.parse(readFileSync(join(outDir, 'verify-first-run-2026-12.json'), 'utf8'));
  assert.equal(written.planHash, appr.planHash); assert.equal(written.approvalId, appr.id);
  assert.ok(written.feeds.every(f => f.proposed.status === 'active'));
  assert.ok(written.pages.every(p => p.outcome === 'hash-only-check' && p.evidence === 'none'));
  assert.ok(said.includes('wrote '));
  // the same approval again: refused before any request
  const net2 = fakeNet(allGood());
  await assert.rejects(main(args, { makeFetcher: net2.makeFetcher, now: () => NOW, repoRoot: ROOT, out: () => {} }), /already been used/);
  assert.deepEqual(net2.asked, []);
  // a different directory is NOT stopped by the file: this is the documented limit of single-use enforcement
  const net3 = fakeNet(allGood());
  const again = await main(['--register', regFile, '--holds', 'none', '--approval', apprFile, '--run', '--out-dir', join(dir, 'elsewhere')], { makeFetcher: net3.makeFetcher, now: () => NOW, repoRoot: ROOT, out: () => {} });
  assert.equal(again.requestsMade, 23, 'enforcement is per output directory only; docs/sources/FEED-VERIFICATION.md says so');
});

test('V18b a refused or mismatched plan contacts nobody and creates no file', async () => {
  const dir = tmp(); const plan = fullPlan();
  const cases = {
    'a different plan hash': approvalFor(plan, { planHash: 'f'.repeat(64) }),
    'an extra feed url': approvalFor(plan, { feedUrls: [...plan.requests.filter(r => r.kind === 'feed').map(r => r.url), 'https://evil.example/feed'] }),
    'expired': approvalFor(plan, { validFrom: '2026-11-01', validUntil: '2026-11-03' }),
    'a bad id': approvalFor(plan, { id: 'x' }),
  };
  for (const [name, a] of Object.entries(cases)) {
    const f = join(dir, `${name.replace(/ /g, '-')}.json`); writeFileSync(f, JSON.stringify({ version: 1, approval: a }));
    const net = fakeNet(allGood());
    await assert.rejects(main(['--approval', f, '--run', '--out-dir', join(dir, 'out-' + name.replace(/ /g, '-'))], { makeFetcher: net.makeFetcher, now: () => NOW, repoRoot: ROOT, out: () => {} }), e => e instanceof Refused || /approval/.test(e.message), name);
    assert.deepEqual(net.asked, [], `${name}: nothing was contacted`);
    assert.ok(!existsSync(join(dir, 'out-' + name.replace(/ /g, '-'))), `${name}: no directory created`);
  }
});

test('V13 robots.txt is still honoured and an unreachable robots.txt means no request', async () => {
  const plan = planVerification({ register: REGISTER, allow: loadAllowList(ALLOW_RAW), sourceIds: ['global-voices'] });
  const net = fakeNet({ 'https://globalvoices.org/robots.txt': { status: 200, body: Buffer.from('User-agent: *\nDisallow: /feed/\n') } });
  const res = await runVerification({ plan, fetcher: net.makeFetcher({ robotsMode: 'verification' }), checkedAt: CHECK });
  assert.equal(res.feeds[0].proposed.status, 'blocked');
  assert.ok(!net.asked.includes('https://globalvoices.org/feed/'));
});

// ---- the fetcher's opt-in controls ----
test('V19 in verification mode a robots.txt redirect is never followed, so no unapproved destination is contacted', async () => {
  const routes = { 'https://globalvoices.org/robots.txt': { status: 301, headers: { location: 'https://evil.example/robots.txt' } }, 'https://evil.example/robots.txt': { status: 200, body: Buffer.from('User-agent: *\nAllow: /\n') } };
  const strict = fakeNet(routes);
  const r = await strict.makeFetcher({ robotsMode: 'verification' }).get('https://globalvoices.org/feed/', {}, { follow: false });
  assert.equal(r.status, 'blocked'); assert.match(r.code, /redirected \(301\); not followed in verification mode/);
  assert.deepEqual(strict.asked, ['https://globalvoices.org/robots.txt']);
  // production default is unchanged: it follows robots.txt redirects (RFC 9309)
  const std = fakeNet({ ...routes, 'https://globalvoices.org/feed/': { status: 200, body: feed('Mon, 30 Nov 2026 09:00:00 GMT') } });
  const r2 = await std.makeFetcher({}).get('https://globalvoices.org/feed/');
  assert.equal(r2.status, 200); assert.ok(std.asked.includes('https://evil.example/robots.txt'));
  // robots.txt redirect to a private address is refused by the net guard in both modes (unchanged)
});

test('V19b the request gate stops any URL that is not on the approved list, robots.txt included, before it is sent', async () => {
  const net = fakeNet({ ...ROBOTS('https://globalvoices.org'), 'https://globalvoices.org/feed/': { status: 200, body: feed('Mon, 30 Nov 2026 09:00:00 GMT') } });
  const f = net.makeFetcher({ requestGate: u => u === 'https://globalvoices.org/feed/' || u === 'https://globalvoices.org/robots.txt' });
  assert.equal((await f.get('https://globalvoices.org/feed/', {}, { follow: false })).status, 200);
  const other = await f.get('https://globalvoices.org/another/', {}, { follow: false });
  assert.ok(!net.asked.includes('https://globalvoices.org/another/'));
  assert.equal(other.status, 'error'); assert.equal(other.code, 'not-approved');
  const g = fakeNet({}).makeFetcher({ requestGate: () => false });
  const r = await g.get('https://globalvoices.org/feed/'); assert.equal(r.status, 'blocked');
  assert.deepEqual(g.log, [], 'the gate stopped even robots.txt');
  assert.throws(() => createFetcher({ robotsMode: 'loose' }), /unknown robotsMode/);
});

test('V20 robots.txt 401, 403 and 429 stop a verification run; 404 and 410 do not; production behaviour is unchanged', async () => {
  const run = async (status, mode) => {
    const net = fakeNet({ 'https://globalvoices.org/robots.txt': { status }, 'https://globalvoices.org/feed/': { status: 200, body: feed('Mon, 30 Nov 2026 09:00:00 GMT') } });
    const r = await net.makeFetcher({ robotsMode: mode }).get('https://globalvoices.org/feed/', {}, { follow: false });
    return r.status;
  };
  for (const s of [401, 403, 429, 418]) { assert.equal(await run(s, 'verification'), 'blocked', `verification ${s}`); assert.equal(await run(s, 'standard'), 200, `standard ${s} (RFC 9309: unavailable)`); }
  for (const s of [404, 410]) { assert.equal(await run(s, 'verification'), 200, `verification ${s}`); assert.equal(await run(s, 'standard'), 200); }
  for (const s of [500, 503]) { assert.equal(await run(s, 'verification'), 'blocked'); assert.equal(await run(s, 'standard'), 'blocked'); }
});

// ---- output safety ----
test('V21 output goes only to a dedicated, symlink-free directory that cannot be source, config or repository metadata', () => {
  const repo = tmp(); for (const d of ['config', 'src', 'scripts', '.git', 'docs']) mkdirSync(join(repo, d));
  const outside = tmp();
  const refused = (p, re) => assert.throws(() => prepareOutputDir(p, { repoRoot: repo }), e => e instanceof OutputRefused && re.test(e.message), p);
  refused(join(repo, 'config'), /inside the repository/);
  refused(join(repo, 'config', 'sub'), /inside the repository/);
  refused(join(repo, 'src'), /inside the repository/);
  refused(join(repo, '.git'), /inside the repository/);
  refused(repo, /inside the repository/);
  refused(resolve(repo, '..'), /contains the repository/);
  refused(join(repo, 'verification-runs', 'a', 'b'), /inside the repository|does not exist/);
  assert.throws(() => prepareOutputDir('', { repoRoot: repo }), OutputRefused);
  // directory links: the directory itself, and a link anywhere on the path. Junctions need no privilege on Windows (elsewhere the
  // type is ignored and a symbolic link is made), so these run everywhere; directory symbolic links proper are V21s.
  symlinkSync(join(repo, 'config'), join(outside, 'link-to-config'), 'junction');
  refused(join(outside, 'link-to-config'), /symbolic link/);
  refused(join(outside, 'link-to-config', 'x'), /symbolic link|passes through/);
  mkdirSync(join(repo, 'verification-runs')); symlinkSync(join(repo, 'src'), join(repo, 'verification-runs', 'sneaky'), 'junction');
  refused(join(repo, 'verification-runs', 'sneaky'), /symbolic link/);
  // a directory holding other files is not dedicated
  writeFileSync(join(outside, 'notes.txt'), 'x');
  refused(outside, /not a dedicated results directory/);
  unlinkSync(join(repo, 'verification-runs', 'sneaky'));
  // allowed: a fresh directory outside the repo, and verification-runs/ inside it
  const ok1 = prepareOutputDir(join(tmp(), 'runs'), { repoRoot: repo }); assert.ok(existsSync(ok1));
  assert.equal(prepareOutputDir(join(repo, 'verification-runs'), { repoRoot: repo }), join(repo, 'verification-runs'));
  assert.ok(existsSync(prepareOutputDir(join(repo, 'verification-runs', 'first'), { repoRoot: repo })));
  assert.deepEqual(readdirSync(join(repo, 'config')), [], 'config/ was never touched');
});

test('V21s a directory symbolic link, as the output directory or on its path, is refused', { skip: symlinkSkip() }, () => {
  const repo = tmp(); for (const d of ['config', 'src', 'scripts', '.git', 'docs']) mkdirSync(join(repo, d));
  const outside = tmp();
  const refused = (p, re) => assert.throws(() => prepareOutputDir(p, { repoRoot: repo }), e => e instanceof OutputRefused && re.test(e.message), p);
  symlinkSync(join(repo, 'config'), join(outside, 'link-to-config'), 'dir');
  refused(join(outside, 'link-to-config'), /symbolic link/);
  refused(join(outside, 'link-to-config', 'x'), /symbolic link|passes through/);
  mkdirSync(join(repo, 'verification-runs')); symlinkSync(join(repo, 'src'), join(repo, 'verification-runs', 'sneaky'), 'dir');
  refused(join(repo, 'verification-runs', 'sneaky'), /symbolic link/);
  assert.deepEqual(readdirSync(join(repo, 'config')), [], 'config/ was never touched');
});

test('V21b the result file is created exclusively: never overwritten, never written through a symbolic link', () => {
  const d = tmp(); const victim = join(d, 'victim.txt'); writeFileSync(victim, 'keep');
  const f = claimResultFile(d, 'run-abc-123'); f.write('{"a":1}\n');
  assert.equal(readFileSync(f.path, 'utf8'), '{"a":1}\n');
  assert.throws(() => claimResultFile(d, 'run-abc-123'), /already been used/);
  // (a planted file symbolic link in place of the result file: V21bs, which needs the privilege to make one on Windows)
  assert.throws(() => claimResultFile(d, '../escape'), OutputRefused);
  assert.throws(() => claimResultFile(d, 'x'), OutputRefused);
  assert.equal(readFileSync(victim, 'utf8'), 'keep');
});

test('V21bs the result file is never written through a planted file symbolic link', { skip: symlinkSkip() }, () => {
  const d2 = tmp(); const v2 = join(d2, 'victim.txt'); writeFileSync(v2, 'keep'); symlinkSync(v2, join(d2, 'verify-run-link-1.json'), 'file');
  assert.throws(() => claimResultFile(d2, 'run-link-1'), OutputRefused);
  assert.equal(readFileSync(v2, 'utf8'), 'keep', 'a planted symbolic link was not followed');
});

// ---- shape of the tool ----
test('V14 the tool has no schedule, credential or write path beyond its one result file, and is wired into no workflow', () => {
  const src = ['../scripts/verify-feeds.mjs', '../src/sources/verify.mjs', '../src/sources/verify-output.mjs'].map(p => readFileSync(new URL(p, import.meta.url), 'utf8')).join('\n');
  assert.ok(!/process\.env|GITHUB_TOKEN|Authorization|schedule|cron/i.test(src));
  assert.ok(!/writeFileSync|appendFileSync|renameSync|unlinkSync|rmSync/.test(src), 'only the exclusive result file is written');
  const wf = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(!/verify-feeds/.test(wf), 'the tool must not be wired into any workflow');
});

test('V26 the command uses the shared entry-point utility, not another tool, and the utility works', () => {
  const cli = readFileSync(new URL('../scripts/verify-feeds.mjs', import.meta.url), 'utf8');
  assert.ok(!/eval-pilot-score/.test(cli));
  assert.ok(/src\/util\/entrypoint\.mjs/.test(cli));
  assert.equal(isEntryPoint(import.meta.url, fileURLToPath(import.meta.url)), true);
  assert.equal(isEntryPoint(import.meta.url, '/nowhere/else.mjs'), false);
  assert.equal(isEntryPoint(import.meta.url, undefined), false);
  assert.equal(isEntryPoint('file:///C:/repo/scripts/x.mjs', 'c:\\repo\\scripts\\x.mjs', 'win32'), true);
});

test('V27 production defaults are unchanged: no gate, standard robots handling, and the same user agent', () => {
  const src = readFileSync(new URL('../src/ingest/fetcher.mjs', import.meta.url), 'utf8');
  assert.match(src, /requestGate = null, robotsMode = 'standard'/);
  assert.equal(approvedSelection({ sourceIds: ['a'], pageIds: ['b'] }).sourceIds[0], 'a');
});

test('V28 against TODAY\'s register the tool no longer plans a NASA feed request: its fetch right is pending, so it is refused', () => {
  const allow = loadAllowList(ALLOW_RAW);
  const plan = fullPlan(allow, NOW_REGISTER);
  assert.ok(plan.refused.some(r => r.id === 'nasa' && /fetch right is pending/.test(r.reason)), 'NASA is refused, not planned');
  assert.ok(!plan.requests.some(r => /nasa\.gov/.test(r.url) && r.kind === 'feed'), 'no NASA feed request is in the plan');
});

test('V29 a documentary hold applies to the verification tool too: a held source is not planned, so it is never contacted', async () => {
  const none = join(tmp(), 'none.json'); writeFileSync(none, JSON.stringify({ version: 1, approvals: [] }));
  const net = { makeFetcher: () => { throw new Error('no fetcher is made in plan mode'); } };
  let printed = '';
  const held = await main(['--approval', none, '--sources', 'global-voices'], { makeFetcher: net.makeFetcher, out: s => { printed += s; }, now: () => NOW });
  assert.equal(held.requests.length, 0, 'the held source has no request in the plan');
  assert.ok(held.refused.some(r => r.id === 'global-voices'), 'and the plan says it was refused');
  const hf = join(tmp(), 'bad-holds.json'); writeFileSync(hf, JSON.stringify({ version: 1, holds: [{ nonsense: true }] }));
  await assert.rejects(main(['--approval', none, '--holds', hf, '--sources', 'global-voices'], { makeFetcher: net.makeFetcher, out: () => {}, now: () => NOW }), /invalid/, 'an invalid holds file refuses');
});
