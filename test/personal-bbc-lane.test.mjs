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
import { readLane, laneUnresolved, laneBrandingState } from '../src/personal/app/lane.mjs';
import { withdrawStanding, prepareGrant } from '../src/personal/app/standing-ledger.mjs';
import { updateFetchState } from '../src/personal/app/fetch-state.mjs';
import { atomicWrite, readJson, rel } from '../src/personal/app/home.mjs';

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
const route = (body = LANE_RSS) => url => (new URL(url).host === FEED && url.endsWith('/feed.xml') ? { body } : {});
const net = () => fictionalNetwork(route());
const laneHome = (opts = {}) => standingHome([source('alpha', { host: 'one.example' }), laneSource()], { routes: route(), ...opts });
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

test('BL-2 the lane on Reading now: its own credited block, every item in the feed\'s order, the words shown as text, direct links; nowhere else, and never written', async () => {
  const h = await laneHome();
  const n = net(), st = await startCli(h, n, ['--no-refresh']);
  try {
    const r = JSON.parse((await req(st.s, '/api/refresh', { method: 'POST', body: {} })).text); await st.s.idle();
    assert.equal(r.status, "ok", JSON.stringify(r)); assert.ok(n.log.some(e => e.host === FEED && e.path === '/feed.xml'), 'the lane feed was read');
    const live = (await req(st.s, '/live/', { headers: NAV })).text;
    const m = /<section class="ro-lane"[^>]*data-ro-lane="lanefic">([\s\S]*?)<\/section>/.exec(live); assert.ok(m, 'one lane block on Reading now');
    const lane = m[1];
    assert.match(lane, new RegExp(`<h2 id="ro-lane-0" class="ro-lane-h"><a class="hl" href="https://${LINKS}/news" rel="noreferrer">Lane Fictional News</a>, from its feed</h2><p class="meta-s ro-lane-n">In the feed's order, shown as text: formatting is not shown and article images are not loaded.</p>`), 'credited with a link; no claim that it is shown exactly as supplied');
    const pos = ['Lane first in the feed', 'Lane second in the feed', 'Lane third in the feed'].map(t => lane.indexOf(t));
    assert.ok(pos.every(p => p > 0) && pos[0] < pos[1] && pos[1] < pos[2], `the feed's own order, not date order (${pos})`);
    assert.match(lane, /<p class="ro-lane-d">Plain words &amp; a figure of 12%\.<\/p>/, 'the description\'s words');
    assert.match(lane, /<p class="ro-lane-d">Marked up words<\/p>/, 'markup is not acted on: its words are shown as text, a script never');
    assert.doesNotMatch(lane, /alert\(1\)|<script|<b>/);
    assert.match(lane, new RegExp(`<a class="hl" href="https://${LINKS}/news/3" rel="noreferrer">Lane third in the feed</a></h3></li>`), 'an item without a description shows title and link only');
    assert.doesNotMatch(lane, /\/go\/|data-save-link|<time|<img/, 'direct links; no Save link, date or image');
    assert.equal((lane.match(/<li class="ro-lane-item" data-ro-item="k[0-9a-f]{16}">/g) || []).length, 3, 'each lane story carries a content key, as other reading-only stories do');
    assert.ok(live.indexOf('Fictional story from one.example') < live.indexOf('<section class="ro-lane"'), 'kept apart from the other stories, after them');
    // Nowhere else: not on the home page (Read now), not in the counts, keys or the reading-now answers for the home page.
    const home = (await req(st.s, '/', { headers: NAV })).text;
    for (const w of WORDS) assert.ok(!home.includes(w), `home page: ${w}`);
    const s0 = JSON.parse((await req(st.s, '/api/state')).text); assert.equal(s0.readingCount, 1, 'a lane story is not counted');
    assert.equal(s0.readingKeys.length, 4, 'but its keys are listed, so the page removes it when it may no longer be shown'); for (const k of s0.readingKeys) assert.ok(live.includes(`data-ro-item="${k}"`));
    // The home page (approved 17 December 2026): the lane has its own credited column beside the other stories, its items whole and in order;
    // beside kept stories (the band) it is not shown.
    { const a = JSON.parse((await req(st.s, '/api/reading-now?variant=lead')).text); assert.match(a.html, /Fictional story from one\.example/, 'lead: the other story is there');
      const side = a.html.slice(a.html.indexOf('<aside class="rf-side"')); assert.ok(side.startsWith('<aside'), 'lead: the lane has its own column');
      assert.ok(side.indexOf('Lane first in the feed') < side.indexOf('Lane second in the feed') && side.indexOf('Lane second in the feed') < side.indexOf('Lane third in the feed'), 'lead: in feed order');
      assert.ok(side.includes('Plain words &amp; a figure of 12%.'), 'lead: descriptions whole'); assert.doesNotMatch(side, /\/go\/|data-save-link|<time|<img/, 'lead: direct links, no Save link, date or image');
      assert.doesNotMatch(a.html.slice(0, a.html.indexOf('<aside class="rf-side"')), /Lane first in the feed/, 'lead: never mixed into the other stories'); }
    { const a = JSON.parse((await req(st.s, '/api/reading-now?variant=band')).text); for (const w of WORDS) assert.ok(!a.html.includes(w), `band: ${w}`); }
    const pg = JSON.parse((await req(st.s, '/api/reading-now?variant=page')).text); assert.match(pg.html, /data-ro-lane="lanefic"/); assert.equal(pg.sig, s0.readingSig, 'the change signal covers the lane'); assert.deepEqual(pg.keys, s0.readingKeys);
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

// Review of #71, finding 1: a lane story goes from the page at once (the U2 mechanism: its key leaves the list, and the page script removes every story
// whose key is not listed, Details open or not) when the source is withdrawn, suspended or narrowed. The page script itself is RN-U2-9/10's.
test('BL-3 withdrawal, suspension and narrowing each remove the lane: its keys leave /api/state and the section answer, and the block leaves Reading now', async () => {
  const laneKeys = st => st.readingKeys.filter(k => !st0.readingKeys.slice(0, 1).includes(k));
  let st0;
  const cases = {
    'standing approval withdrawn': async h => { const r = await withdrawStanding(h.ctx, 'lanefic', { now: Date.now(), by: 'command' }); assert.ok(r); },
    'suspended (a source hold)': async h => { updateFetchState(h.ctx, st => { st.sources.lanefic = { ...(st.sources.lanefic || {}), hold: { code: 'http-403', httpStatus: 403, at: new Date().toISOString() } }; }); },
    'narrowed (reading permission withdrawn)': async h => { const c = readJson(h.ctx, rel.config, null); c.sources.find(s => s.id === 'lanefic').permissions['read-display'].withdrawnAt = new Date().toISOString().slice(0, 10); atomicWrite(h.ctx, rel.config, c); },
  };
  for (const [name, change] of Object.entries(cases)) {
    const h = await laneHome(), st = await startCli(h, net(), ['--no-refresh']);
    try {
      await req(st.s, '/api/refresh', { method: 'POST', body: {} }); await st.s.idle();
      st0 = JSON.parse((await req(st.s, '/api/state')).text); assert.equal(st0.readingKeys.length, 4, `${name}: before`);
      await change(h);
      const s1 = JSON.parse((await req(st.s, '/api/state')).text), pg = JSON.parse((await req(st.s, '/api/reading-now?variant=page')).text);
      for (const k of st0.readingKeys.slice(1)) { assert.ok(!s1.readingKeys.includes(k), `${name}: a lane key is still listed`); assert.ok(!pg.keys.includes(k), `${name}: section answer`); }
      assert.notEqual(s1.readingSig, st0.readingSig, `${name}: the change signal moves`);
      assert.doesNotMatch((await req(st.s, '/live/', { headers: NAV })).text, /ro-lane|Lane first in the feed/, `${name}: Reading now`);
      assert.deepEqual(laneKeys(s1), [], name);
    } finally { await st.down(); }
  }
});

// Review of #71, finding 2: what the lane does to a feed, exactly; and the trial's structure counts, which decide a standing approval.
test('BL-4 the lane reads every item in order with links unchanged and words intact; flags what text cannot show; the trial records structure and a grant waits on it', async () => {
  const long = 'word '.repeat(6000).trim();   // 29,999 characters: over the shared 20,000-character quarantine, shown whole here
  const body = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Lane Fictional News</title><image><url>https://${LINKS}/logo.png</url><title>Lane</title><link>https://${LINKS}/</link></image>
<item><title>Undated &amp; tracked</title><description>multi&lt;b&gt;part&lt;/b&gt; word&lt;br/&gt;next</description><link>https://${LINKS}/a?utm_source=rss&amp;at_medium=x#frag</link><media:thumbnail url="https://${LINKS}/t.jpg"/></item>
<item><title>Long</title><description>${long}</description><link>https://${LINKS}/b</link><pubDate>Mon, 01 Jan 2001 00:00:00 GMT</pubDate></item>
<item><title>Picture only</title><description>&lt;img src="https://${LINKS}/p.jpg"&gt;</description><link>http://${LINKS}/c</link></item>
<item><title>Elsewhere</title><link>https://other.example/d</link></item></channel></rss>`;
  const { items, facts } = readLane(body, laneSource());
  assert.deepEqual(items.map(x => x.title), ['Undated & tracked', 'Long', 'Picture only', 'Elsewhere'], 'every item, in order: none dropped for a missing or old date');
  assert.equal(items[0].url, `https://${LINKS}/a?utm_source=rss&at_medium=x#frag`, 'the link exactly as supplied: no parameter or fragment removed');
  assert.equal(items[0].description, 'multipart word next', 'an inline tag joins nothing and splits nothing; a line break is a space');
  assert.equal(items[1].description, long, 'no length limit: a long description is shown whole');
  assert.equal(items[2].url, null, 'a link that is not https is not made a link (the title is still shown)'); assert.equal(items[2].partial, true);
  assert.equal(items[3].url, null, 'a link off the reviewed hosts is not made a link');
  assert.deepEqual(facts, { items: 4, shown: 4, unlinked: 2, markupTitles: 0, markupDescriptions: 2, partialDescriptions: 1, channelImage: true, itemImages: 1 });

  // A trial of a feed that embeds a channel image and item images: the record holds the counts (never a value), and no standing approval is possible.
  const h = await standingHome([laneSource()], { routes: route(body), grant: [] });
  const rec = readdirSync(join(h.home, 'state/runs')).map(f => JSON.parse(readFileSync(join(h.home, 'state/runs', f), 'utf8'))).find(r => r.kind === 'trial');
  assert.deepEqual(rec.sources.lanefic.lane, facts, 'the trial record carries the structure counts');
  assert.ok(!JSON.stringify(rec).includes('logo.png') && !JSON.stringify(rec).includes('Picture only'), 'and nothing of the feed\'s content');
  assert.throws(() => prepareGrant(h.ctx, 'lanefic'), e => e.code === 'lane-structure-unresolved' && /channel image/.test(e.message) && /1 item\(s\) carry images/.test(e.message) && /1 description/.test(e.message));
  // A plain feed (BL-2's) leaves nothing unresolved: its grant was recorded by laneHome.
});

// The BBC branding decision of 17 December 2026 (PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md section 6): the feed's own channel image shown from ONE reviewed
// address, never a host or domain; item images not loaded; anything else in the feed's branding withholds the lane's stories.
const LOGO = `https://img.${LINKS}/branding/lane_logo_120x60.gif`;
const DECIDED = { channelImage: { url: LOGO, basis: 'Fictional: the feed embeds this channel image; shown as supplied so no embedded branding is removed.', reviewedAt: '2026-12-17' }, itemImages: { mode: 'not-loaded', basis: 'Fictional: article images are not branding; not loaded, each story links to the publisher.', reviewedAt: '2026-12-17' } };
const branded = s => { s.scope.laneBranding = JSON.parse(JSON.stringify(DECIDED)); return s; };
const imageRss = logo => LANE_RSS.replace('<channel>', `<channel><image><url>${logo}</url><title>Lane Fictional News</title><link>https://${LINKS}/news</link></image>`).replace('</item>', `<media:thumbnail xmlns:media="http://search.yahoo.com/mrss/" url="https://img.${LINKS}/t/1.jpg"/></item>`);

test('BL-5 the branding decision: one exact reviewed image address, refused for any other shape; the guard accepts it only for what it decides', () => {
  validatePersonalConfig(configOf([branded(laneSource())]), { today: '2026-12-17' });
  const refusals = {
    'not a lane': s => { delete s.lane; },
    'plain http': s => { s.scope.laneBranding.channelImage.url = LOGO.replace('https:', 'http:'); },
    'a whole host': s => { s.scope.laneBranding.channelImage.url = `https://img.${LINKS}/`; },
    'a query': s => { s.scope.laneBranding.channelImage.url = `${LOGO}?size=2`; },
    'a fragment': s => { s.scope.laneBranding.channelImage.url = `${LOGO}#x`; },
    'a wildcard host': s => { s.scope.laneBranding.channelImage.url = `https://*.${LINKS}/x.gif`; },
    'a port': s => { s.scope.laneBranding.channelImage.url = `https://img.${LINKS}:8443/x.gif`; },
    'item images loaded': s => { s.scope.laneBranding.itemImages.mode = 'loaded'; },
    'no basis': s => { s.scope.laneBranding.channelImage.basis = ''; },
    'a future review': s => { s.scope.laneBranding.channelImage.reviewedAt = '2027-01-01'; },
    'an unknown key': s => { s.scope.laneBranding.hosts = ['x']; },
  };
  for (const [why, f] of Object.entries(refusals)) { const s = branded(laneSource()); f(s); assert.throws(() => validatePersonalConfig(configOf([s]), { today: '2026-12-17' }), e => ['bad-lane-branding', 'unexpected-field'].includes(e.code), why); }
  const facts = { items: 38, shown: 38, unlinked: 0, markupTitles: 0, markupDescriptions: 0, partialDescriptions: 0, channelImage: true, itemImages: 38 };
  assert.equal(laneUnresolved(facts).length, 2, 'undecided: both refused');
  assert.deepEqual(laneUnresolved(facts, DECIDED), [], 'decided: the channel image and the item images are resolved');
  assert.equal(laneUnresolved({ ...facts, partialDescriptions: 1 }, DECIDED).length, 1, 'but not descriptions text cannot show');
  assert.equal(laneUnresolved(facts, { itemImages: DECIDED.itemImages }).length, 1, 'item images alone do not settle the channel image');
  // The reader takes the address, in memory; the state compares it exactly.
  assert.deepEqual(readLane(imageRss(LOGO), laneSource()).channelImage, { url: LOGO });
  assert.equal(laneBrandingState({ url: LOGO }, DECIDED).state, 'shown');
  assert.equal(laneBrandingState({ url: `${LOGO}?v=2` }, DECIDED).state, 'withheld', 'another address');
  assert.equal(laneBrandingState({ url: null }, DECIDED).state, 'withheld', 'branding that cannot be read');
  assert.equal(laneBrandingState({ url: LOGO }, null).state, 'withheld', 'no decision');
  assert.equal(laneBrandingState(null, DECIDED).state, 'none', 'no channel image: nothing to show or remove');
});

test('BL-6 Reading now: the reviewed channel image shown as supplied, exactly that file allowed, article images never; a changed image withholds the stories', async () => {
  for (const [name, logo] of [['reviewed', LOGO], ['changed', `https://img.${LINKS}/branding/other.gif`]]) {
    const r = route(imageRss(logo)), h = await standingHome([source('alpha', { host: 'one.example' }), branded(laneSource())], { routes: r });
    const st = await startCli(h, fictionalNetwork(r), ['--no-refresh']);
    try {
      await req(st.s, '/api/refresh', { method: 'POST', body: {} }); await st.s.idle();
      const page = await req(st.s, '/live/', { headers: NAV }), csp = page.headers['content-security-policy'], live = page.text, s1 = JSON.parse((await req(st.s, '/api/state')).text);
      assert.match(csp, new RegExp(`img-src 'self' ${LOGO.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')};`), `${name}: the policy allows exactly the reviewed file`);
      assert.doesNotMatch(live, /\/t\/1\.jpg/, `${name}: an article image is never named`);
      if (name === 'reviewed') {
        assert.ok(live.includes(`<p class="ro-lane-b"><img src="${LOGO}" alt="Lane Fictional News, the feed's own image" referrerpolicy="no-referrer"`), 'the image as supplied, no referrer');
        assert.ok(live.includes("The image above is the feed's own Lane Fictional News branding, loaded from Lane Fictional News; article images are not loaded."));
        assert.equal(s1.readingKeys.length, 4);
      } else {
        assert.doesNotMatch(live, /<img|Lane first in the feed/, 'withheld: no image, no story');
        assert.ok(live.includes("stories are not shown: the branding in its feed is not the reviewed branding"));
        assert.equal(s1.readingKeys.length, 1, 'no lane story key is listed');
      }
      const home = await req(st.s, '/', { headers: NAV });
      assert.doesNotMatch(home.headers['content-security-policy'], /lane_logo/, 'only Reading now carries the exception');
    } finally { await st.down(); }
  }
});
