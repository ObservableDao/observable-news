// The pass-through reading lane (BBC News; docs/sources/PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md, approved for implementation 16 December 2026), with a
// fictional publisher shaped like it, a real harness home and the standing session on the offline seams. No real publisher is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { source, standingHome, fictionalNetwork, configOf } from './standing-refresh-support.mjs';
import { startCli, req } from './refresh-on-open-support.mjs';
import { validatePersonalConfig, LANE_EXCLUDED } from '../src/personal/config.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { urlHash } from '../src/ingest/normalise.mjs';

installNetworkGuard();
const FEED = 'feeds.lane-fictional.example', LINKS = 'www.lane-fictional.example';
const ago = m => new Date(Date.now() - m * 60_000).toUTCString();
// Deliberately not in date order: the lane keeps the feed's own order. One description carries markup and a script; one item has none.
const LANE_RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Lane Fictional News</title>
<item><title>Lane first in the feed</title><description>Plain words &amp; a figure of 12%.</description><link>https://${LINKS}/news/1</link><pubDate>${ago(50)}</pubDate></item>
<item><title>Lane second in the feed</title><description>&lt;p&gt;Marked &lt;b&gt;up&lt;/b&gt;&lt;script&gt;alert(1)&lt;/script&gt; words&lt;/p&gt;</description><link>https://${LINKS}/news/2</link><pubDate>${ago(5)}</pubDate></item>
<item><title>Lane third in the feed</title><link>https://${LINKS}/news/3</link><pubDate>${ago(90)}</pubDate></item>
</channel></rss>`;
const WORDS = ['Lane first in the feed', 'Lane second in the feed', 'Lane third in the feed', 'Plain words', 'Marked', 'a figure of 12%'];
function laneSource() {
  const s = source('lanefic', { host: FEED });
  s.name = 'Lane Fictional (pass-through)'; s.lane = 'pass-through'; s.sections = []; s.homepage = `https://${LINKS}/news`;
  s.scope.linkHosts = [LINKS]; s.scope.attribution = [`Lane Fictional News (https://${LINKS}/news)`];
  return s;
}
const net = () => fictionalNetwork(url => (new URL(url).host === FEED && url.endsWith('/feed.xml') ? { body: LANE_RSS } : {}));
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
const filesUnder = dir => readdirSync(dir, { recursive: true }).map(f => join(dir, f)).filter(f => statSync(f).isFile());

test('BL-1 a pass-through lane is reading-only by configuration: keeping, excerpts, analysis, images, an item policy or another lane value are refused', () => {
  const ok = configOf([laneSource()]); validatePersonalConfig(ok, { today: '2026-12-16' });
  const conf = { status: 'confirmed', basis: 'published-guidelines', clause: 'x', reviewedAt: '2026-10-01' };
  for (const p of LANE_EXCLUDED) {
    const s = laneSource(); s.permissions[p] = conf; if (p === 'store') s.scope.maxRetentionDays = 7; if (p === 'excerpt') s.scope.maxExcerptChars = 240;
    assert.throws(() => validatePersonalConfig(configOf([s]), { today: '2026-12-16' }), e => e.code === 'pass-through-lane-is-reading-only', p);
  }
  const bad = laneSource(); bad.lane = 'analyse'; assert.throws(() => validatePersonalConfig(configOf([bad]), { today: '2026-12-16' }), e => e.code === 'bad-lane');
  const pol = laneSource(); pol.scope.itemRestrictions = { mode: 'policy-required', basis: 'x' };
  assert.throws(() => validatePersonalConfig(configOf([pol]), { today: '2026-12-16' }), e => e.code === 'pass-through-lane-takes-no-item-policy');
});

test('BL-2 the lane on Reading now: its own credited block, the feed\'s order, words as supplied shown as text, direct links; nowhere else, and never written', async () => {
  const h = await standingHome([source('alpha', { host: 'one.example' }), laneSource()]);
  const n = net(), st = await startCli(h, n, ['--no-refresh']);
  try {
    const r = JSON.parse((await req(st.s, '/api/refresh', { method: 'POST', body: {} })).text); await st.s.idle();
    assert.equal(r.status, "ok", JSON.stringify(r)); assert.ok(n.log.some(e => e.host === FEED && e.path === '/feed.xml'), 'the lane feed was read');
    const live = (await req(st.s, '/live/', { headers: NAV })).text;
    const m = /<section class="ro-lane"[^>]*data-ro-lane="lanefic">([\s\S]*?)<\/section>/.exec(live); assert.ok(m, 'one lane block on Reading now');
    const lane = m[1];
    assert.match(lane, new RegExp(`<h2 id="ro-lane-0" class="ro-lane-h"><a class="hl" href="https://${LINKS}/news" rel="noreferrer">Lane Fictional News</a>, as supplied in its feed</h2>`), 'credited with a link in the heading');
    const pos = ['Lane first in the feed', 'Lane second in the feed', 'Lane third in the feed'].map(t => lane.indexOf(t));
    assert.ok(pos.every(p => p > 0) && pos[0] < pos[1] && pos[1] < pos[2], `the feed's own order, not date order (${pos})`);
    assert.match(lane, /<p class="ro-lane-d">Plain words &amp; a figure of 12%\.<\/p>/, 'the description as supplied');
    assert.match(lane, /<p class="ro-lane-d">Marked up words<\/p>/, 'markup is not acted on: its words are shown as text, a script never');
    assert.doesNotMatch(lane, /alert\(1\)|<script|<b>/);
    assert.match(lane, new RegExp(`<a class="hl" href="https://${LINKS}/news/3" rel="noreferrer">Lane third in the feed</a></h3></li>`), 'an item without a description shows title and link only');
    assert.doesNotMatch(lane, /\/go\/|data-save-link|<time|data-ro-item|<img/, 'direct links; no Save link, date, image or story key');
    assert.ok(live.indexOf('Fictional story from one.example') < live.indexOf('<section class="ro-lane"'), 'kept apart from the other stories, after them');
    // Nowhere else: not on the home page (Read now), not in the counts, keys or the reading-now answers for the home page.
    const home = (await req(st.s, '/', { headers: NAV })).text;
    for (const w of WORDS) assert.ok(!home.includes(w), `home page: ${w}`);
    const s0 = JSON.parse((await req(st.s, '/api/state')).text); assert.equal(s0.readingCount, 1, 'a lane story is not counted'); assert.equal(s0.readingKeys.length, 1);
    for (const v of ['lead', 'band']) { const a = JSON.parse((await req(st.s, `/api/reading-now?variant=${v}`)).text); assert.match(a.html, /Fictional story from one\.example/, `${v}: the other story is there`); for (const w of WORDS) assert.ok(!a.html.includes(w), `${v}: ${w}`); }
    const pg = JSON.parse((await req(st.s, '/api/reading-now?variant=page')).text); assert.match(pg.html, /data-ro-lane="lanefic"/); assert.equal(pg.sig, s0.readingSig, 'the change signal covers the lane');
    // Not addressable: no redirect through Observable, no Save link, no reading history.
    const id = urlHash(`https://${LINKS}/news/1`);
    assert.equal((await req(st.s, `/go/${id}`, { headers: NAV })).status, 404, 'no /go/ for a lane story');
    assert.equal((await req(st.s, '/api/bookmark', { method: 'POST', body: { key: id } })).status, 404, 'a lane story cannot be saved');
    // Never written: no file of the home (store, state, health, run records, generations, search index) holds any of its wording.
    for (const f of filesUnder(h.home)) { const t = readFileSync(f, 'latin1'); for (const w of WORDS) assert.ok(!t.includes(w), `${f} holds "${w}"`); }
    // Unsubscribing removes the lane at once.
    assert.equal((await req(st.s, '/api/subscribe', { method: 'POST', body: { sourceId: 'lanefic', on: false } })).status, 200); await st.s.idle();
    assert.doesNotMatch((await req(st.s, '/live/', { headers: NAV })).text, /ro-lane|Lane first in the feed/);
  } finally { await st.down(); }
});
