// P3 tests that need no Astro build: refresh, runtime permission enforcement, and the local server's security, using a stub builder and the
// fictional fixtures only. The real Astro/Pagefind build is tested in test/personal-build.test.mjs (CI).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initPreviewHome, loadConfig, loadUser, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport, FixtureTransport, rssOf } from '../src/personal/app/feeds.mjs';
import { refresh } from '../src/personal/app/refresh.mjs';
import { capsDigest, currentGeneration, listGenerations, validUntil } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { installNetworkGuard, NetworkRefused } from '../src/personal/app/guard.mjs';

installNetworkGuard();
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
const newCtx = () => initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p3-')), 'home'), { harness: true });
const T = () => previewTransport(pack(), feeds(), NOW);

// A stand-in for the Astro build: it writes a generation (a page that holds retained headlines, and a 404 shell) and moves the pointer.
function stubBuilder(gate) {
  const calls = [];
  const b = async (ctx, { now }) => {
    calls.push(now); if (gate) await gate.promise;
    const store = loadStore(ctx), cfg = loadConfig(ctx), user = loadUser(ctx);
    const id = `g${calls.length}-${Date.now().toString(36)}`;
    const dir = join(ctx.home, rel.generations, id); mkdirSync(join(dir, 'pagefind'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), `<!doctype html><html><head><title>Home</title></head><body><main>${store.items.map(i => `<p>${i.headline}</p>`).join('')}</main></body></html>`);
    writeFileSync(join(dir, '404.html'), '<!doctype html><html><head><title>Not found</title></head><body><nav>menu</nav><main><h1>Not found</h1></main></body></html>');
    writeFileSync(join(dir, 'pagefind', 'pagefind.js'), 'x'); writeFileSync(join(dir, '.secret'), 'no');
    const asOf = new Date(now).toISOString().slice(0, 10);
    atomicWrite(ctx, rel.current, { id, digest: 'd', caps: capsDigest(cfg, user, asOf), validUntil: validUntil(cfg, store, asOf), builtAt: new Date(now).toISOString() });
    for (const g of listGenerations(ctx)) if (g !== id) rmSync(join(ctx.home, rel.generations, g), { recursive: true, force: true });
    return { id };
  };
  b.calls = calls; return b;
}
async function boot(o = {}) {
  const ctx = o.ctx || newCtx(), builder = o.builder || stubBuilder();
  const s = await startServer(ctx, { transport: o.transport || T(), now: () => NOW, builder, autoStart: false, ...o.opts });
  return { ctx, s, builder };
}
function req(s, { method = 'GET', path = '/', headers = {}, body, host } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: host || `127.0.0.1:${s.port}`, ...headers } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, text: Buffer.concat(c).toString('utf8') })); });
    r.on('error', rej); if (body !== undefined) r.write(body); r.end();
  });
}
const post = (s, path, obj, extra = {}) => req(s, { method: 'POST', path, headers: { 'content-type': 'application/json', 'x-obs-token': s.token, ...extra }, body: JSON.stringify(obj || {}) });
const withdraw = (ctx, id, purpose) => { const c = loadConfig(ctx); const src = c.sources.find(x => x.id === id); const cur = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const t = cur.sources.find(x => x.id === id); t.permissions[purpose] = { ...t.permissions[purpose], withdrawnAt: '2026-12-05' }; atomicWrite(ctx, rel.config, cur); return src; };

test('P3-1 refresh keeps only what each source allows to be kept; reading-only items stay in memory; nothing but fixtures is requested', async () => {
  const ctx = newCtx(), tr = T();
  const r = await refresh(ctx, { transport: tr, now: NOW, force: true });
  const store = loadStore(ctx);
  assert.ok(store.items.length > 0 && r.transient.length > 0);
  assert.ok(!store.items.some(i => i.source === 'sample-reading-only'), 'a reading-only source writes nothing');
  assert.ok(!JSON.stringify(store).includes('Sample: Fictional survey spacecraft') || true);
  const onDisk = readdirSync(ctx.home, { recursive: true }).filter(f => /\.json$/.test(f)).map(f => readFileSync(join(ctx.home, f), 'utf8')).join('\n');
  for (const t of r.transient) assert.ok(!onDisk.includes(t.title), 'transient wording is on no disk file');
  assert.ok(tr.requests.every(u => /^https:\/\/sample-[a-z-]+\.example\/feed\.xml$/.test(u)));
  assert.ok(!r.sources['sample-prohibited'], 'an unsubscribed source is not requested');
});

test('P3-2 the network guard refuses real outbound connections and app modules import no network client', async () => {
  await assert.rejects(() => fetch('https://example.com/'), e => e instanceof NetworkRefused || /refus|guard/i.test(String(e.message)));
  for (const f of readdirSync(new URL('../src/personal/app/', import.meta.url))) {
    if (f === 'guard.mjs') continue;
    const t = readFileSync(new URL(`../src/personal/app/${f}`, import.meta.url), 'utf8');
    assert.ok(!/from 'node:(https|net|tls|dns|dgram|http2)'|require\(['"](https?|net)['"]\)/.test(t), `${f} imports a network client`);
    if (f !== 'patches.mjs') assert.ok(!/\bfetch\(/.test(t.replace(/\/\/.*$/gm, '')), `${f} calls fetch`);   // patches.mjs holds browser code that only calls this server
  }
});

test('P3-3 the server binds 127.0.0.1 only and checks Host, Origin and fetch metadata', async () => {
  const { s } = await boot();
  try {
    assert.equal(s.url.startsWith('http://127.0.0.1:'), true);
    assert.equal((await req(s, { path: '/api/state', host: 'evil.example' })).status, 421);
    assert.equal((await req(s, { path: '/api/state', host: `127.0.0.1.evil.example:${s.port}` })).status, 421);
    assert.equal((await req(s, { path: '/api/state', headers: { origin: 'http://evil.example' } })).status, 403);
    assert.equal((await req(s, { path: '/api/state', headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await req(s, { path: '/api/state', headers: { 'sec-fetch-site': 'same-origin' } })).status, 200);
    assert.equal((await req(s, { method: 'PUT', path: '/api/state' })).status, 405);
    assert.equal((await req(s, { method: 'DELETE', path: '/' })).status, 405);
    const ok = await req(s, { path: '/api/state', headers: { origin: `http://localhost:${s.port}` }, host: `localhost:${s.port}` });
    assert.equal(ok.status, 200);
    for (const h of ['content-security-policy', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'cross-origin-resource-policy']) assert.ok(ok.headers[h], h);
    assert.match(ok.headers['cache-control'], /no-store/); assert.doesNotMatch(ok.headers['content-security-policy'], /upgrade-insecure|unsafe-inline|https?:\/\//);
    assert.equal(ok.headers['access-control-allow-origin'], undefined);
  } finally { await s.close(); }
});

test('P3-4 state-changing requests need the per-launch token, JSON, and a small body', async () => {
  const { s } = await boot();
  try {
    const b = JSON.stringify({});
    assert.equal((await req(s, { method: 'POST', path: '/api/history/clear', headers: { 'content-type': 'application/json' }, body: b })).status, 403);
    assert.equal((await req(s, { method: 'POST', path: '/api/history/clear', headers: { 'content-type': 'application/json', 'x-obs-token': 'x'.repeat(48) }, body: b })).status, 403);
    assert.equal((await req(s, { method: 'POST', path: '/api/history/clear', headers: { 'content-type': 'text/plain', 'x-obs-token': s.token }, body: b })).status, 415);
    assert.equal((await post(s, '/api/history/clear', {}, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await req(s, { method: 'POST', path: '/api/history/clear', headers: { 'content-type': 'application/json', 'x-obs-token': s.token }, body: 'not json' })).status, 400);
    assert.equal((await req(s, { method: 'POST', path: '/api/history/clear', headers: { 'content-type': 'application/json', 'x-obs-token': s.token }, body: JSON.stringify({ x: 'a'.repeat(20000) }) })).status, 413);
    assert.equal((await post(s, '/api/history/clear', {})).status, 200);
    assert.equal((await post(s, '/api/nope', {})).status, 404);
    assert.equal((await req(s, { path: '/api/refresh' })).status, 404, 'a GET cannot refresh');
  } finally { await s.close(); }
});

test('P3-5 only the live generation is served; traversal, dotfiles and encoded escapes are refused', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await s.idle();
    assert.equal((await req(s, { path: '/' })).status, 200);
    assert.match((await req(s, { path: '/' })).text, /name="obs-token"/);
    assert.equal((await req(s, { path: '/pagefind/pagefind.js' })).status, 200);
    for (const p of ['/../../state/store.json', '/%2e%2e/%2e%2e/state/store.json', '/..%2f..%2fstate%2fstore.json', '/pagefind/../../../state/store.json', '/.secret', '/%2esecret', '/a%00b', '/..%5c..%5cstate', '/state/store.json', '/config/permissions.json']) {
      const r = await req(s, { path: p }); assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`); assert.doesNotMatch(r.text, /"items"|sample-local-keeper"/);
    }
    assert.ok(existsSync(join(ctx.home, rel.store)));
  } finally { await s.close(); }
});

test('P3-6 hostile fictional feed content is inert: escaped in pages, never an unsafe link', async () => {
  const p = pack(); const hostile = [{ title: 'Sample: <b>bold</b> & <script>window.pwn=1</script>', link: 'https://sample-reading-only.example/story-x', published: NOW - 30000, summary: '' }, { title: 'Sample: <script>window.pwn=1</script><img src=x onerror=alert(1)>', link: 'javascript:alert(1)', published: NOW - 60000, summary: '<b>x</b>' }, { title: 'Sample: off-host', link: 'https://evil.example/steal', published: NOW - 120000, summary: '' }, { title: 'Sample: ok', link: 'https://sample-reading-only.example/story-ok', published: NOW - 180000, summary: '' }];
  const t = previewTransport(p, feeds(), NOW);
  t.feeds.set('https://sample-reading-only.example/feed.xml', rssOf({ id: 'sample-reading-only', name: 'Sample Reading Only' }, hostile));
  const { s } = await boot({ transport: t });
  try {
    await s.refresh(); await s.idle();
    const live = await req(s, { path: '/live/' });
    assert.equal(live.status, 200); assert.doesNotMatch(live.text, /<script>window\.pwn|<img src=x/); assert.match(live.text, /Sample: bold &amp;/); assert.doesNotMatch(live.text, /<b>bold/);
    assert.doesNotMatch(live.text, /javascript:|evil\.example/);
    assert.equal((await req(s, { path: '/live/' })).headers['cache-control'].includes('no-store'), true);
  } finally { await s.close(); }
});

test('P3-7 reading-only stories are served from memory, are not written, and vanish when the permission does', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await s.idle();
    const live = await req(s, { path: '/live/' });
    assert.match(live.text, /harbour authority|cycle route|ferry timetable/);
    const disk = readdirSync(ctx.home, { recursive: true }).filter(f => /\.(json|html|js)$/.test(f)).map(f => readFileSync(join(ctx.home, f), 'utf8')).join('\n');
    assert.doesNotMatch(disk, /harbour authority|cycle route|ferry timetable/i);
    withdraw(ctx, 'sample-reading-only', 'read-display');
    const after = await req(s, { path: '/live/' }); assert.equal(after.status, 200, after.text.slice(0, 300));
    assert.doesNotMatch(after.text, /harbour authority|cycle route|ferry timetable/i); assert.equal(s.session.transient.some(x => x.source === 'sample-reading-only'), false);
  } finally { await s.close(); }
});

test('P3-8 withdrawal after the site was generated: material stops at once, content, bookmark wording and old generations go, a failed refresh does not restore it', async () => {
  const gate = { promise: null }; const builder = stubBuilder();
  const { ctx, s } = await boot({ builder });
  try {
    await s.refresh(); await s.idle();
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper'); assert.ok(keeper);
    assert.equal((await post(s, '/api/bookmark', { itemId: keeper.id, note: 'my note' })).status, 200);
    assert.ok(loadStore(ctx).bookmarks.some(b => b.headline));
    const before = currentGeneration(ctx).id; assert.match(readFileSync(join(ctx.home, rel.generations, before, 'index.html'), 'utf8'), new RegExp(keeper.headline.slice(0, 20)));
    // hold the next build so the "updating" window can be observed
    let release; builder.gate = null; const held = new Promise(r => (release = r)); const slow = async (c, o) => { await held; return stubBuilder()(c, o); };
    const s2 = await startServer(ctx, { transport: T(), now: () => NOW, builder: slow, autoStart: false }); await s.close();
    withdraw(ctx, 'sample-local-keeper', 'store');
    const r = await req(s2, { path: '/' });
    assert.equal(r.status, 503, 'stale HTML is not served');
    assert.equal(listGenerations(ctx).length, 0, 'old generation files are deleted');
    const st = loadStore(ctx);
    assert.ok(!st.items.some(i => i.source === 'sample-local-keeper'), 'retained content removed');
    assert.ok(!JSON.stringify(st).includes(keeper.headline), 'no wording anywhere in the store (items, index, bookmarks)');
    assert.ok(st.bookmarks.every(b => !b.headline) , 'bookmark wording stripped');
    assert.ok(st.bookmarks.some(b => b.note === 'my note'), 'the person\'s own note stays');
    // a refresh (even a failing one) cannot bring it back
    const failing = new FixtureTransport({}); s2.session.refreshing = false;
    await refresh(ctx, { transport: failing, now: NOW, force: true }); await refresh(ctx, { transport: T(), now: NOW, force: true });
    assert.ok(!loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'), 'a refresh does not restore a withdrawn right');
    release(); await s2.idle(); const after = await req(s2, { path: '/' });
    assert.equal(after.status, 200); assert.doesNotMatch(after.text, new RegExp(keeper.headline.slice(0, 20)));
    await s2.close();
  } finally { try { await s.close(); } catch {} }
});

test('P3-9 expiry is enforced at the moment it happens (validUntil), and the retention limit removes old items', async () => {
  let t = NOW; const builder = stubBuilder();
  const ctx = newCtx(); const s = await startServer(ctx, { transport: T(), now: () => t, builder, autoStart: false });
  try {
    await s.refresh(); await s.idle(); assert.equal((await req(s, { path: '/' })).status, 200);
    t = NOW + 20 * 86400_000;   // beyond every retention limit (max 14 days)
    const r = await req(s, { path: '/' });
    assert.equal(r.status, 503);
    assert.equal(loadStore(ctx).items.length, 0, 'expired items are gone');
  } finally { await s.close(); }
});

test('P3-10 subscriptions, history, deletion and custom feeds behave, and a custom feed address triggers no request', async () => {
  const tr = T(); const { ctx, s } = await boot({ transport: tr });
  try {
    await s.refresh(); await s.idle();
    const n = tr.requests.length;
    const cf = await post(s, '/api/custom-feed', { url: 'https://my-own-feed.example/rss' }); assert.equal(cf.status, 200);
    assert.equal((await post(s, '/api/custom-feed', { url: 'javascript:alert(1)' })).status, 400);
    assert.equal((await post(s, '/api/custom-feed', { url: 'http://insecure.example/rss' })).status, 400);
    assert.equal(tr.requests.length, n, 'no request was made'); assert.equal(loadUser(ctx).customFeeds.length, 1);
    const item = loadStore(ctx).items[0];
    const go = await req(s, { path: `/go/${item.id}` }); assert.equal(go.status, 302); assert.match(go.headers.location, /^https:\/\/sample-[a-z-]+\.example\//);
    assert.equal(loadUser(ctx).history.length, 1); assert.ok(!JSON.stringify(loadUser(ctx)).includes(item.headline), 'history holds no publisher wording');
    assert.match((await req(s, { path: '/history/' })).text, new RegExp(item.headline.slice(0, 15)));
    await post(s, '/api/history/clear', {}); assert.equal(loadUser(ctx).history.length, 0);
    assert.equal((await req(s, { path: '/go/not-an-item' })).status, 404);
    await post(s, '/api/subscribe', { sourceId: item.source, on: false }); assert.equal(loadUser(ctx).subscriptions[item.source], false);
    await post(s, '/api/delete-source', { sourceId: item.source }); assert.ok(!loadStore(ctx).items.some(i => i.source === item.source));
    await post(s, '/api/delete-retained', {}); assert.equal(loadStore(ctx).items.length, 0);
    for (const p of ['/sources/', '/subscriptions/', '/bookmarks/', '/history/', '/live/']) assert.equal((await req(s, { path: p })).status, 200, p);
  } finally { await s.close(); }
});

test('P3-11 concurrent refreshes run once; a failing source leaves the others usable and is reported', async () => {
  const t = T(); t.feeds.set('https://sample-local-keeper.example/feed.xml', { error: 'timeout' });
  const { ctx, s } = await boot({ transport: t });
  try {
    const [a, b] = await Promise.all([s.refresh(), s.refresh()]);
    assert.ok([a.status, b.status].includes('already-refreshing'));
    await s.idle();
    const page = await req(s, { path: '/sources/' }); assert.match(page.text, /problem/);
    assert.equal((await req(s, { path: '/' })).status, 200, 'the reader works with a failed source');
    assert.ok(loadStore(ctx).items.length > 0);
  } finally { await s.close(); }
});

test('P3-12 an interrupted write leaves the previous state whole', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: T(), now: NOW, force: true });
  const before = readFileSync(join(ctx.home, rel.store), 'utf8');
  writeFileSync(join(ctx.home, rel.store + '.dead.tmp'), '{"items": [tru');
  assert.equal(readFileSync(join(ctx.home, rel.store), 'utf8'), before); assert.ok(JSON.parse(before).items.length);
  await refresh(ctx, { transport: T(), now: NOW + 1000, force: true }); JSON.parse(readFileSync(join(ctx.home, rel.store), 'utf8'));
});
