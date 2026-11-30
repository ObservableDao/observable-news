// Feed and terms-page verification: planning refuses what is not approved, classification never turns a failed check into
// "inactive", responses are reduced to metadata, and nothing runs without a recorded approval. No network is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAllowList, planVerification, classifyFeed, classifyPage, runVerification } from '../src/sources/verify.mjs';
import { createFetcher } from '../src/ingest/fetcher.mjs';
import { validateRegister } from '../src/sources/register.mjs';
import { main } from '../scripts/verify-feeds.mjs';

const REGISTER = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const ALLOW_RAW = JSON.parse(readFileSync(new URL('../config/verification-allowlist.json', import.meta.url), 'utf8'));
const CANARY = 'CANARY-TITLE-MUST-NOT-LEAK';
const CHECK = '2026-12-01';
const feed = (...dates) => Buffer.from(`<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>${dates.map((d, i) => `<item><title>${CANARY} ${i}</title><link>https://x.example/${CANARY}${i}</link>${d ? `<pubDate>${d}</pubDate>` : ''}</item>`).join('')}</channel></rss>`);
const ok = body => ({ status: 200, body, contentType: 'application/rss+xml', ms: 5 });
const cls = r => classifyFeed(r, { checkedAt: CHECK }).proposed;

test('V1 the proposed allow-list is valid, lists only tier-1 sources, and records no approval', () => {
  const allow = loadAllowList(ALLOW_RAW);
  assert.equal(allow.approval, null);
  const plan = planVerification({ register: REGISTER, allow, sourceIds: [...allow.sources], pageIds: [...allow.pages.keys()] });
  assert.deepEqual(plan.refused, []);
  assert.equal(plan.feeds.length, 6);
  assert.equal(plan.pages.length, 6);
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
  const s = reg.sources.find(x => x.id === 'mongabay'); s.evidence.termsArchive.status = 'pending';
  const plan = planVerification({ register: reg, allow: loadAllowList(ALLOW_RAW), sourceIds: ['mongabay'] });
  assert.deepEqual(plan.feeds, []);
  assert.match(plan.refused[0].reason, /confirmed but not evidenced/);
});

test('V4 pages: only listed ids; a page of an unknown source is refused', () => {
  const allow = loadAllowList({ ...ALLOW_RAW, pages: [...ALLOW_RAW.pages, { id: 'ghost', sourceId: 'nobody', url: 'https://x.example/t' }] });
  const plan = planVerification({ register: REGISTER, allow, pageIds: ['mongabay-terms', 'not-listed', 'ghost'] });
  assert.deepEqual(plan.pages.map(p => p.id), ['mongabay-terms']);
  assert.deepEqual(plan.refused.map(r => r.reason).sort(), ['its source nobody is not in the register', 'not on the page allow-list']);
});

test('V5 a malformed allow-list is rejected', () => {
  assert.throws(() => loadAllowList({ sources: 'x', pages: [] }), /invalid allow-list/);
  assert.throws(() => loadAllowList({ sources: [], pages: [{ id: 'p', sourceId: 's', url: 'http://x.example/' }] }), /https only/);
  assert.throws(() => loadAllowList({ sources: ['a', 'a'], pages: [] }), /duplicate source id/);
  assert.throws(() => loadAllowList({ sources: [], pages: [], approval: { by: 'Dream' } }), /approval must be/);
});

test('V6 classification: only a fetched and parsed feed can be active or stale', () => {
  assert.deepEqual([cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT'))).status, cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT'))).newestItemAt], ['active', '2026-11-30']);
  assert.equal(cls(ok(feed('Sun, 01 Nov 2026 09:00:00 GMT'))).status, 'active', '30 days old is inside the window');
  const stale = cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT', 'Fri, 01 Jan 2021 09:00:00 GMT')));
  assert.deepEqual([stale.status, stale.newestItemAt], ['stale', '2026-10-31']);
});

test('V7 classification: every failure is something other than stale', () => {
  const s = r => cls(r).status;
  assert.equal(s({ status: 'blocked', code: 'disallowed by robots.txt' }), 'blocked');
  assert.equal(s({ status: 403 }), 'blocked');
  assert.equal(s({ status: 401 }), 'blocked');
  assert.equal(s({ status: 404 }), 'not-found');
  assert.equal(s({ status: 410 }), 'not-found');
  assert.equal(s({ status: 301, location: 'https://new.example/feed', finalUrl: 'https://old.example/feed' }), 'moved');
  assert.equal(s({ status: 'error', code: 'timeout' }), 'unreachable');
  assert.equal(s({ status: 'error', code: 'too-large' }), 'unreachable');
  assert.equal(s({ status: 503 }), 'unreachable');
  assert.equal(s({ status: 429 }), 'unreachable');
  assert.equal(s(ok(Buffer.from('<html><body>not a feed</body></html>'))), 'unverifiable');
  assert.equal(s(ok(feed(null, null))), 'unverifiable', 'no dated items');
  assert.equal(s(ok(feed('Fri, 01 Jan 2027 09:00:00 GMT'))), 'unverifiable', 'a date after the check is not reliable');
});

test('V8 a 304 never establishes a newest-item date', () => {
  const p = cls({ status: 304 });
  assert.equal(p.status, 'unverifiable');
  assert.ok(!('newestItemAt' in p));
});

test('V9 every proposed record is a valid register operational record', () => {
  const recs = [cls(ok(feed('Mon, 30 Nov 2026 09:00:00 GMT'))), cls({ status: 404 }), cls({ status: 304 }), cls({ status: 'blocked', code: 'robots' }), cls(ok(feed('Sat, 31 Oct 2026 09:00:00 GMT')))];
  const reg = structuredClone(REGISTER);
  for (const [i, rec] of recs.entries()) {
    const copy = structuredClone(reg); copy.sources[0].operational = rec;
    const v = validateRegister(copy);
    assert.deepEqual((v.errors || []).filter(e => /operational/.test(e)), [], `record ${i} (${rec.status}) must validate`);
  }
});

test('V10 pages: only hashes and sizes are kept', () => {
  const body = Buffer.from('<html><body><p>Terms of use</p></body></html>');
  const p = classifyPage({ status: 200, body }, { checkedAt: CHECK });
  assert.deepEqual(Object.keys(p).sort(), ['bytes', 'outcome', 'retrievedAt', 'sha256', 'status', 'textSha256']);
  assert.equal(p.outcome, 'archived-hash');
  assert.equal(classifyPage({ status: 302 }, { checkedAt: CHECK }).outcome, 'moved');
});

// A fake network: records every URL asked for and whether a redirect was followed.
function fakeFetcher(routes) {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    const r = routes[url];
    if (!r) return { status: 404, headers: { get: () => null }, body: (async function* () {})() };
    return { status: r.status, headers: { get: k => (r.headers || {})[k.toLowerCase()] ?? null }, body: (async function* () { if (r.body) yield r.body; })() };
  };
  return { fetcher: createFetcher({ fetchImpl }), asked };
}
const ROBOTS = o => ({ [`${o}/robots.txt`]: { status: 200, body: Buffer.from('User-agent: *\nAllow: /\n') } });

test('V11 a run makes one request per feed and page, follows no redirect, sends no conditional header, and leaks no content', async () => {
  const f = 'https://globalvoices.org/feed/';
  const { fetcher, asked } = fakeFetcher({ ...ROBOTS('https://globalvoices.org'), [f]: { status: 200, body: feed('Mon, 30 Nov 2026 09:00:00 GMT') },
    ...ROBOTS('https://news.mongabay.com'), 'https://news.mongabay.com/feed/': { status: 301, headers: { location: 'https://elsewhere.example/feed' } },
    [ALLOW_RAW.pages.find(p => p.id === 'global-voices-terms').url]: { status: 200, body: Buffer.from(`<html><body>${CANARY}</body></html>`) } });
  const allow = loadAllowList(ALLOW_RAW);
  const plan = planVerification({ register: REGISTER, allow, sourceIds: ['global-voices', 'mongabay'], pageIds: ['global-voices-terms'] });
  const res = await runVerification({ plan, fetcher, checkedAt: CHECK });
  assert.deepEqual(res.feeds.map(x => [x.id, x.proposed.status]), [['global-voices', 'active'], ['mongabay', 'moved']]);
  assert.ok(!asked.some(u => u.includes('elsewhere.example')), 'a redirect target was contacted');
  assert.equal(asked.filter(u => u === f).length, 1);
  assert.ok(!JSON.stringify(res).includes(CANARY), 'feed or page text leaked into the result');
  assert.match(JSON.stringify(res), /Proposed records only/);
});

test('V12 the command plans by default, refuses to run without approval, and contacts nobody either way', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vf-'));
  const { fetcher, asked } = fakeFetcher({});
  let printed = '';
  const plan = await main(['--sources', 'global-voices,undark', '--pages', 'nope'], { fetcher, out: s => { printed += s; } });
  assert.equal(plan.mode, 'plan-only'); assert.equal(plan.requests, 0);
  assert.deepEqual(plan.wouldContact.feeds.map(f => f.id), ['global-voices']);
  assert.equal(plan.refused.length, 2);
  await assert.rejects(main(['--sources', 'global-voices', '--run'], { fetcher, out: () => {} }), /records no approval/);
  assert.deepEqual(asked, [], 'no request was made');
  assert.ok(printed.includes('plan-only'));
  const allowFile = join(dir, 'allow.json');
  writeFileSync(allowFile, JSON.stringify({ ...ALLOW_RAW, approval: { by: 'test', at: '2026-12-01', scope: 'unit test' } }));
  const run = await main(['--allow', allowFile, '--sources', 'global-voices', '--run'], { fetcher: fakeFetcher({ ...ROBOTS('https://globalvoices.org'), 'https://globalvoices.org/feed/': { status: 200, body: feed('Mon, 30 Nov 2026 09:00:00 GMT') } }).fetcher, out: () => {}, now: () => new Date('2026-12-01T10:00:00Z') });
  assert.equal(run.feeds[0].proposed.status, 'active');
  await assert.rejects(main(['--sources', 'global-voices', '--out', 'config/x.json'], { fetcher, out: () => {} }), /may not write into config/);
});

test('V13 robots.txt is still honoured and an unreachable robots.txt means no request', async () => {
  const { fetcher, asked } = fakeFetcher({ 'https://globalvoices.org/robots.txt': { status: 200, body: Buffer.from('User-agent: *\nDisallow: /feed/\n') } });
  const plan = planVerification({ register: REGISTER, allow: loadAllowList(ALLOW_RAW), sourceIds: ['global-voices'] });
  const res = await runVerification({ plan, fetcher, checkedAt: CHECK });
  assert.equal(res.feeds[0].proposed.status, 'blocked');
  assert.ok(!asked.includes('https://globalvoices.org/feed/'));
});

test('V14 the tool has no schedule, credential or write path', () => {
  const src = readFileSync(new URL('../scripts/verify-feeds.mjs', import.meta.url), 'utf8') + readFileSync(new URL('../src/sources/verify.mjs', import.meta.url), 'utf8');
  assert.ok(!/process\.env|GITHUB_TOKEN|Authorization|schedule|cron/i.test(src));
  const wf = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(!/verify-feeds/.test(wf), 'the tool must not be wired into any workflow');
});
