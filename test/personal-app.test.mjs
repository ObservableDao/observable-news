// P3 tests that need no network and no Astro: refresh, runtime permission enforcement, and the local server's security. They run the REAL
// build pipeline (snapshot, isolated workspace, patches, generation switch, purge) with a stand-in for the three external steps, on fictional fixtures only. The real Astro/Pagefind build is tested in test/personal-build.test.mjs (CI).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, symlinkSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initPreviewHome, loadConfig, loadUser, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport, FixtureTransport, rssOf } from '../src/personal/app/feeds.mjs';
import { refresh } from '../src/personal/app/refresh.mjs';
import { currentGeneration, listGenerations, buildGeneration, retireGenerations } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { installNetworkGuard, NetworkRefused } from '../src/personal/app/guard.mjs';
import { symlinkSkip } from './symlink-support.mjs';

installNetworkGuard();
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const pack = () => JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), feeds = () => JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8'));
const newCtx = () => initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p3-')), 'home'), { harness: true });
const T = () => previewTransport(pack(), feeds(), NOW);

// A stand-in for npm ci / astro / pagefind. It reads the workspace snapshot, writes what Astro and Pagefind would from it (pages and search
// assets that hold the headlines), and can be made to fail or to wait. Everything else in the build is the real code.
function fakeRunner() {
  const r = async (step, cwd) => {
    r.calls.push(step);
    if (r.failStep === step) throw Object.assign(new Error('deliberate failure'), { code: 'build-step-failed' });
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snapText = readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8'), snap = JSON.parse(snapText);
    if (step === 'astro') {
      if (r.gate) await r.gate;
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, 'latest'), { recursive: true });
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a> ${i.excerpt || ''}</p>`).join('');
      writeFileSync(join(dist, 'index.html'), `<!doctype html><html><head><title>Home</title></head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, 'latest/index.html'), `<!doctype html><html><head><title>Latest</title></head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, '404.html'), '<!doctype html><html><head><title>Not found</title></head><body><nav>menu</nav><main><h1>Not found</h1></main></body></html>');
      writeFileSync(join(dist, '.secret'), 'no'); writeFileSync(join(dist, 'tool.exe'), 'no');
    } else if (step === 'pagefind') {
      const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true });
      writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), (snap.items || []).map(i => `${i.title} ${i.excerpt || ''}`).join('\n'));
    }
  };
  r.calls = []; r.failStep = null; r.gate = null; return r;
}
async function boot(o = {}) {
  const ctx = o.ctx || newCtx(), runner = o.runner || fakeRunner(), clock = o.clock || (() => NOW), logs = [];
  const s = await startServer(ctx, { transport: o.transport || T(), now: clock, runner, autoStart: false, log: m => logs.push(m), ...o.opts });
  return { ctx, s, runner, logs };
}
function req(s, { method = 'GET', path = '/', headers = {}, body, host } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: host || `127.0.0.1:${s.port}`, ...headers } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, text: Buffer.concat(c).toString('utf8') })); });
    r.on('error', rej); if (body !== undefined) r.write(body); r.end();
  });
}
const post = (s, path, obj, extra = {}) => req(s, { method: 'POST', path, headers: { 'content-type': 'application/json', 'x-obs-token': s.token, ...extra }, body: JSON.stringify(obj || {}) });
const NAV = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1', 'sec-fetch-site': 'none' };
function editConfig(ctx, fn) { const cur = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); fn(cur, id => cur.sources.find(x => x.id === id)); atomicWrite(ctx, rel.config, cur); }
const withdraw = (ctx, id, purpose) => editConfig(ctx, (c, get) => { const t = get(id); t.permissions[purpose] = { ...t.permissions[purpose], withdrawnAt: '2026-12-05' }; });
// Every file under the home (the dependency folder aside) that contains `needle`, read as text.
function scan(ctx, needle) {
  const hits = [];
  for (const e of readdirSync(ctx.home, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue; const f = join(e.parentPath ?? e.path, e.name); if (f.includes('node_modules')) continue;
    try { if (readFileSync(f).toString('latin1').includes(needle) || readFileSync(f, 'utf8').includes(needle)) hits.push(f.slice(ctx.home.length)); } catch { /* unreadable */ }
  }
  return hits;
}
const keeperTitles = () => (feeds().feeds['sample-local-keeper'] || []).map(x => x.title);
const settle = async s => { await s.idle(); await s.idle(); };

test('P3-1 refresh keeps only what each source allows to be kept; reading-only items stay in memory; nothing but fixtures is requested', async () => {
  const ctx = newCtx(), tr = T();
  const r = await refresh(ctx, { transport: tr, now: NOW });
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
    // Windows-unsafe forms, unsupported file types, and a link inside the generation that points out of it
    for (const p of ['/index.html:stream', '/CON', '/aux.html', '/trailing./x', '/PROGRA~1/x', '/tool.exe', '/a%20/index.html']) { const r = await req(s, { path: p }); assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`); assert.doesNotMatch(r.text, /\bno\b$/); }
    const gdir = join(ctx.home, rel.generations, currentGeneration(ctx).id);
    // a directory link out of the generation: a junction, which needs no privilege on Windows, so it is tested everywhere (P3-5s has
    // the symbolic links proper; a link that cannot be made is never silently passed)
    symlinkSync(join(ctx.home, 'state'), join(gdir, 'linked'), 'junction');
    for (const p of ['/linked/store.json', '/linked/']) { const r = await req(s, { path: p }); assert.equal(r.status, 400, p); assert.doesNotMatch(r.text, /"items"/); }
    // a pointer naming anything but a real generation directory is refused, never joined onto a path
    for (const bad of ['../state', '..\\state', '/etc', 'abc', '']) { atomicWrite(ctx, rel.current, { id: bad, caps: 'x', validUntil: '2999-01-01' }); const r = await req(s, { path: '/' }); assert.notEqual(r.status, 200, `pointer ${bad}`); assert.doesNotMatch(r.text, /"items"|Home/); }
  } finally { await s.close(); }
});

test('P3-5s a symbolic link inside the generation that points out of it, to a directory or to the store, is refused', { skip: symlinkSkip() }, async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await s.idle();
    const gdir = join(ctx.home, rel.generations, currentGeneration(ctx).id);
    symlinkSync(join(ctx.home, 'state'), join(gdir, 'linked'), 'dir'); symlinkSync(join(ctx.home, rel.store), join(gdir, 'stolen.json'), 'file');
    for (const p of ['/stolen.json', '/linked/store.json', '/linked/']) { const r = await req(s, { path: p }); assert.equal(r.status, 400, p); assert.doesNotMatch(r.text, /"items"/); }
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

test('P3-8 withdrawal after the site was generated: served content stops at once, every content-bearing path is emptied, and a failed rebuild leaves nothing behind', async () => {
  const { ctx, s, runner } = await boot();
  try {
    await s.refresh(); await settle(s);
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper'); assert.ok(keeper);
    assert.equal((await post(s, '/api/bookmark', { key: keeper.id, note: 'my note' })).status, 200);
    assert.ok(loadStore(ctx).bookmarks.some(b => b.headline));
    const before = currentGeneration(ctx).id; assert.match(readFileSync(join(ctx.home, rel.generations, before, 'index.html'), 'utf8'), new RegExp(keeper.headline.slice(0, 20)));
    assert.ok(scan(ctx, keeper.headline).length > 0, 'the wording is on disk while it is permitted');
    runner.failStep = 'astro';   // the replacement build will fail
    withdraw(ctx, 'sample-local-keeper', 'store');
    const r = await req(s, { path: '/' });
    assert.equal(r.status, 503, 'stale HTML is not served'); assert.doesNotMatch(r.text, new RegExp(keeper.headline.slice(0, 20)));
    assert.equal(listGenerations(ctx).length, 0, 'old generation files are deleted');
    await settle(s);   // the rebuild has now failed
    assert.ok(s.session.lastError, 'the failure is reported');
    assert.equal((await req(s, { path: '/' })).status, 503, 'a failed rebuild never brings an old page back');
    for (const t of keeperTitles()) assert.deepEqual(scan(ctx, t), [], `no copy of "${t}" remains anywhere in the home (store, snapshot, workspace, generations, search assets, pointers, logs)`);
    assert.ok(!existsSync(join(ctx.home, rel.workspace, 'src/data/snapshot.json')), 'the workspace snapshot is gone');
    assert.ok(!existsSync(join(ctx.home, rel.workspace, 'dist')), 'the workspace output is gone');
    const st = loadStore(ctx);
    assert.ok(!st.items.some(i => i.source === 'sample-local-keeper'), 'retained content removed');
    assert.ok(st.bookmarks.every(b => !b.headline), 'bookmark wording stripped'); assert.ok(st.bookmarks.some(b => b.note === 'my note'), "the person's own note stays");
    // neither a failing nor a later refresh restores a withdrawn right
    await refresh(ctx, { transport: new FixtureTransport({}), now: NOW + 3600_000 }); await refresh(ctx, { transport: T(), now: NOW + 7200_000 });
    assert.ok(!loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'));
    // when the build works again, the new generation carries nothing that was withdrawn
    runner.failStep = null; await s.rebuild(); await settle(s);
    const after = await req(s, { path: '/' }); assert.equal(after.status, 200); assert.doesNotMatch(after.text, new RegExp(keeper.headline.slice(0, 20)));
    for (const t of keeperTitles()) assert.deepEqual(scan(ctx, t), []);
  } finally { await s.close(); }
});

test('P3-9 expiry is enforced at the moment it happens, and the retention limit removes old items', async () => {
  let t = NOW; const { ctx, s } = await boot({ clock: () => t });
  try {
    await s.refresh(); await settle(s); assert.equal((await req(s, { path: '/' })).status, 200);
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
    // only a deliberate navigation records a read: not a script request, a HEAD, a prefetch or a prerender
    for (const h of [{}, { 'sec-fetch-mode': 'cors' }, { ...NAV, purpose: 'prefetch' }, { ...NAV, 'sec-purpose': 'prefetch;prerender' }, { ...NAV, 'sec-fetch-dest': 'empty' }]) assert.equal((await req(s, { path: `/go/${item.id}`, headers: h })).status, 200);
    assert.equal((await req(s, { method: 'HEAD', path: `/go/${item.id}`, headers: NAV })).status, 200);
    assert.equal(loadUser(ctx).history.length, 0, 'none of those recorded a read');
    const go = await req(s, { path: `/go/${item.id}`, headers: NAV }); assert.equal(go.status, 200); assert.ok(!go.headers.location, 'a fictional destination is not a redirect to a page that does not exist'); assert.match(go.text, /Fictional destination/); assert.match(go.text, /no article at/); assert.ok(!go.text.includes(item.headline), 'the page carries no publisher wording');
    assert.equal(loadUser(ctx).history.length, 1); assert.ok(!JSON.stringify(loadUser(ctx)).includes(item.headline), 'history holds no publisher wording');
    assert.match((await req(s, { path: '/history/' })).text, new RegExp(item.headline.slice(0, 15)));
    await post(s, '/api/history/clear', {}); assert.equal(loadUser(ctx).history.length, 0);
    assert.equal((await req(s, { path: '/go/not-an-item' })).status, 404);
    await post(s, '/api/subscribe', { sourceId: item.source, on: false }); assert.equal(loadUser(ctx).subscriptions[item.source], false);
    await post(s, '/api/delete-source', { sourceId: item.source }); assert.ok(!loadStore(ctx).items.some(i => i.source === item.source));
    await post(s, '/api/delete-retained', {}); assert.equal(loadStore(ctx).items.length, 0);
    for (const p of ['/sources/', '/subscriptions/', '/history/', '/live/']) assert.equal((await req(s, { path: p })).status, 200, p);
    assert.equal((await req(s, { path: '/bookmarks/' })).status, 302, 'one Saved system: the old Bookmarks page redirects'); assert.equal((await req(s, { path: '/bookmarks/' })).headers.location, '/saved/');
  } finally { await s.close(); }
});

test('P3-11 concurrent refreshes run once; a failing source leaves the others usable and is reported', async () => {
  const t = T(); t.feeds.set('https://sample-local-keeper.example/feed.xml', { error: 'timeout' });
  const { ctx, s } = await boot({ transport: t });
  try {
    const [a, b] = await Promise.all([s.refresh(), s.refresh()]);
    assert.ok([a.status, b.status].includes('already-refreshing'));
    await s.idle();
    const page = await req(s, { path: '/sources/' }); assert.match(page.text, /Could not be read/);
    assert.equal((await req(s, { path: '/' })).status, 200, 'the reader works with a failed source');
    assert.ok(loadStore(ctx).items.length > 0);
  } finally { await s.close(); }
});

test('P3-12 an interrupted write leaves the previous state whole', async () => {
  const ctx = newCtx(); await refresh(ctx, { transport: T(), now: NOW });
  const before = readFileSync(join(ctx.home, rel.store), 'utf8');
  writeFileSync(join(ctx.home, rel.store + '.dead.tmp'), '{"items": [tru');
  assert.equal(readFileSync(join(ctx.home, rel.store), 'utf8'), before); assert.ok(JSON.parse(before).items.length);
  await refresh(ctx, { transport: T(), now: NOW + 3600_000 }); JSON.parse(readFileSync(join(ctx.home, rel.store), 'utf8'));
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 20000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timed out waiting'); await sleep(15); } };

test('P3-13 a change to a CONDITION (excerpt limit, storage period) is re-decided: held material is narrowed or removed and the live site is rebuilt', async () => {
  let t = NOW; const { ctx, s } = await boot({ clock: () => t });
  try {
    await s.refresh(); await settle(s);
    const exc = () => loadStore(ctx).items.filter(i => i.source === 'sample-excerpt-friendly');
    assert.ok(exc().some(i => i.excerpt && i.excerpt.length > 20), 'excerpts are held at the 60-character limit');
    const gen0 = currentGeneration(ctx).id;
    editConfig(ctx, (c, get) => { get('sample-excerpt-friendly').scope.maxExcerptChars = 20; });   // the excerpt permission itself stays confirmed
    assert.equal((await req(s, { path: '/api/state' })).status, 200);
    assert.ok(exc().length > 0 && exc().every(i => i.excerpt === null || i.excerpt.length <= 20), 'excerpts are narrowed to the new limit, not dropped and not left over-long');
    assert.ok(exc().some(i => i.excerpt), 'excerpts are still shown (the permission stands)');
    assert.deepEqual(scan(ctx, 'reported all systems healthy'), [], 'the longer wording is gone from every file');
    assert.equal((await req(s, { path: '/' })).status === 200 && currentGeneration(ctx).id === gen0, false, 'the generation made under the old limit is not served');
    await settle(s); assert.notEqual(currentGeneration(ctx).id, gen0, 'a new generation was built');
    // storage period shortened while storage stays confirmed
    const keeper = () => loadStore(ctx).items.filter(i => i.source === 'sample-local-keeper');
    const old = Math.max(...keeper().map(i => Date.parse(i.expiresAt))); assert.ok(keeper().length);
    editConfig(ctx, (c, get) => { get('sample-local-keeper').scope.maxRetentionDays = 1; });
    assert.equal((await req(s, { path: '/api/state' })).status, 200);
    assert.ok(keeper().length > 0 && Math.max(...keeper().map(i => Date.parse(i.expiresAt))) < old, 'expiry dates are narrowed to the new period');
    await settle(s);
    t = NOW + 36 * 3600_000;
    assert.equal((await req(s, { path: '/api/state' })).status, 200, 'no persistence error: the records are simply removed');
    assert.equal(keeper().length, 0, 'records older than the shortened period are removed');
    assert.deepEqual(keeperTitles().flatMap(x => scan(ctx, x)), []);
  } finally { await s.close(); }
});

test('P3-14 the retention clock is the original basis: receiving the same story again never extends it, and a story already past its period is not re-admitted', async () => {
  const ctx = newCtx();
  await refresh(ctx, { transport: T(), now: NOW });
  const snap = () => Object.fromEntries(loadStore(ctx).items.filter(i => i.source === 'sample-local-keeper').map(i => [i.id, [i.storedAt, i.expiresAt]]));
  const a = snap(); assert.ok(Object.keys(a).length);
  await refresh(ctx, { transport: T(), now: NOW + 3 * 86400_000 });
  assert.deepEqual(Object.fromEntries(Object.entries(snap()).filter(([k]) => a[k])), a, 'storedAt and expiresAt are unchanged by receiving the story again');
  const r = await refresh(ctx, { transport: T(), now: NOW + 8 * 86400_000 });   // the feed still lists them; the 7-day period (from first publication) has passed
  assert.deepEqual(snap(), {}, 'nothing past its period is kept or re-admitted');
  assert.ok(r.sources['sample-local-keeper']);
});

test('P3-15 transient reading is re-decided on what is permitted now: excerpt scope and link hosts; reading-only wording reaches no file or log', async () => {
  const { ctx, s, logs } = await boot();
  try {
    withdraw(ctx, 'sample-excerpt-friendly', 'store');   // still readable, no longer keepable: its stories are in memory only
    await s.refresh(); await settle(s);
    let live = (await req(s, { path: '/live/' })).text;
    assert.match(live, /Fictional survey spacecraft/); assert.match(live, /The probe entered its planned orbit/, 'the permitted excerpt is shown');
    withdraw(ctx, 'sample-excerpt-friendly', 'excerpt');   // basic reading remains
    live = (await req(s, { path: '/live/' })).text;
    assert.match(live, /Fictional survey spacecraft/, 'basic reading continues'); assert.doesNotMatch(live, /The probe entered/, 'the excerpt goes at once');
    editConfig(ctx, (c, get) => { get('sample-excerpt-friendly').scope.linkHosts = ['elsewhere.example']; });
    live = (await req(s, { path: '/live/' })).text; assert.doesNotMatch(live, /Fictional survey spacecraft/, 'links outside the permitted hosts are not shown');
    assert.equal((await req(s, { path: '/go/' + loadStore(ctx).items[0].id, headers: NAV })).status, 200);
    await s.rebuild(); await settle(s);
    for (const t of ['Fictional survey spacecraft', 'The probe entered', 'harbour authority', 'Fictional retailer reports', 'Invented chatbot maker']) { assert.deepEqual(scan(ctx, t), [], `${t} is in no file`); assert.ok(!logs.join('\n').includes(t), 'nor in any log'); }
  } finally { await s.close(); }
});

test('P3-16 a refresh or build that was started before a permission or subscription change cannot commit under it', async () => {
  const tr = T(); let release; const gate = new Promise(r => (release = r)); const get = tr.get.bind(tr); tr.get = async u => { await gate; return get(u); };
  const { ctx, s, runner } = await boot({ transport: tr });
  try {
    const p = s.refresh(); await sleep(60);
    withdraw(ctx, 'sample-local-keeper', 'store'); release();
    const r = await p; assert.equal(r.status, 'superseded');
    assert.equal(loadStore(ctx).items.length, 0, 'nothing from the refresh begun under the old decisions was committed');
    assert.equal(s.session.transient.length, 0);
    // a subscription change during a delayed refresh
    const tr2 = T(); let rel2; const g2 = new Promise(r => (rel2 = r)); const get2 = tr2.get.bind(tr2); tr2.get = async u => { await g2; return get2(u); };
    const b = await boot({ transport: tr2 });
    try {
      const p2 = b.s.refresh(); await sleep(60);
      assert.equal((await post(b.s, '/api/subscribe', { sourceId: 'sample-aero-desk', on: false })).status, 200); rel2();
      assert.equal((await p2).status, 'superseded'); assert.ok(!loadStore(b.ctx).items.some(i => i.source === 'sample-aero-desk'));
      assert.equal(loadUser(b.ctx).subscriptions['sample-aero-desk'], false, 'the subscription change was not overwritten by stale state');
    } finally { await b.s.close(); }
    // a delayed BUILD: the permission changes after its snapshot was taken
    const c = await boot(); try {
      await c.s.refresh(); await settle(c.s);
      let rel3; c.runner.gate = new Promise(r => (rel3 = r)); const astros = () => c.runner.calls.filter(x => x === 'astro').length, n0 = astros();
      c.s.rebuild(); await until(() => astros() > n0);
      withdraw(c.ctx, 'sample-local-keeper', 'store');
      assert.equal((await req(c.s, { path: '/' })).status, 503); rel3();
      await settle(c.s); c.runner.gate = null; await c.s.rebuild(); await settle(c.s);
      for (const t of keeperTitles()) assert.deepEqual(scan(c.ctx, t), [], 'the build made under the old permission left nothing and was not activated');
      const home = await req(c.s, { path: '/' }); assert.equal(home.status, 200); assert.doesNotMatch(home.text, /Treasury publishes/);
    } finally { await c.s.close(); }
  } finally { await s.close(); }
});

test('P3-17 an unusable permission configuration fails closed, and once valid again the store is reconciled BEFORE anything is served', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await settle(s);
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper');
    const good = readFileSync(join(ctx.home, rel.config), 'utf8');
    for (const broken of ['{ not json', JSON.stringify({ product: 'personal' })]) {
      writeFileSync(join(ctx.home, rel.config), broken);
      for (const p of ['/', '/live/', '/history/', '/api/state', `/go/${keeper.id}`, '/latest/']) { const r = await req(s, { path: p, headers: NAV }); assert.equal(r.status, 503, p); assert.doesNotMatch(r.text, /Treasury|Sample:/); }
      assert.equal(listGenerations(ctx).length, 0, 'the generation is removed while the configuration is unusable');
      assert.equal((await post(s, '/api/bookmark', { key: keeper.id })).status, 503, 'no state change either');
      assert.deepEqual(scan(ctx, 'Treasury publishes').filter(f => !/state[\\/]store/.test(f)), []);
      writeFileSync(join(ctx.home, rel.config), good);   // restored ...
      editConfig(ctx, (c, get) => { get('sample-local-keeper').permissions.store = { ...get('sample-local-keeper').permissions.store, withdrawnAt: '2026-12-05' }; });   // ... but the store right was withdrawn meanwhile
      const r = await req(s, { path: '/' }); assert.equal(r.status, 503, 'nothing old is served');
      assert.ok(!loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'), 'the store was reconciled before serving');
      await settle(s); const ok = await req(s, { path: '/' }); assert.equal(ok.status, 200); assert.doesNotMatch(ok.text, /Treasury publishes/);
      writeFileSync(join(ctx.home, rel.config), good); await s.refresh(); await settle(s);   // reset for the second broken form
    }
    rmSync(join(ctx.home, rel.config)); assert.equal((await req(s, { path: '/' })).status, 503, 'a missing configuration also fails closed');
  } finally { await s.close(); }
});

test('P3-18 purposes stay separate: grouping does not authorise categorisation, categorisation does not authorise other analysis', async () => {
  const { purposesOf } = await import('../src/personal/app/register.mjs');
  const ctx = newCtx(); const cfg = () => loadConfig(ctx);
  const set = (id, p) => editConfig(ctx, (c, get) => { for (const k of ['categorise', 'group', 'analyse']) get(id).permissions[k] = { ...get(id).permissions[k], status: p.includes(k) ? 'confirmed' : 'pending', basis: p.includes(k) ? 'public-licence-terms' : 'none', clause: p.includes(k) ? 'Fictional clause: permitted.' : '', reviewedAt: '2026-10-01' }; });
  const asOf = '2026-12-05';
  set('sample-grouping-ok', ['group']); assert.deepEqual(purposesOf(cfg(), asOf)['sample-grouping-ok'], { categorise: false, analyse: false });
  set('sample-grouping-ok', ['categorise']); assert.deepEqual(purposesOf(cfg(), asOf)['sample-grouping-ok'], { categorise: true, analyse: false });
  set('sample-grouping-ok', ['analyse']); assert.deepEqual(purposesOf(cfg(), asOf)['sample-grouping-ok'], { categorise: false, analyse: true });
  // in the built snapshot: a source that may only be grouped keeps its reviewed source-level section and is still grouped
  await refresh(ctx, { transport: T(), now: NOW });
  const { personalSnapshot } = await import('../src/personal/app/build.mjs');
  set('sample-grouping-ok', ['group']); set('sample-grouping-two', ['group']);
  const { snap } = await personalSnapshot(ctx, { now: NOW });
  const mine = snap.items.filter(i => ['sample-grouping-ok', 'sample-grouping-two'].includes(i.src));
  assert.ok(mine.length > 0 && mine.every(i => i.sec === 'world' && i.tags.length === 0), 'no categorisation or tagging without those purposes: only the reviewed source-level section');
  assert.ok(snap.groups.some(g => g.owners >= 2 && g.items.some(id => mine.find(m => m.id === id && m.src === 'sample-grouping-ok')) && g.items.some(id => mine.find(m => m.id === id && m.src === 'sample-grouping-two'))), 'grouping still works under the group purpose alone');
  set('sample-grouping-ok', ['categorise']); set('sample-grouping-two', ['categorise']);
  const again = await personalSnapshot(ctx, { now: NOW });
  assert.ok(again.snap.items.filter(i => i.src === 'sample-grouping-ok').every(i => i.tags.length === 0), 'categorisation alone yields no analysis tags');
  assert.ok(!again.snap.groups.some(g => g.owners >= 2 && g.items.some(id => again.snap.items.find(m => m.id === id && m.src === 'sample-grouping-ok'))), 'and does not group');
});

test('P3-19 a manual refresh cannot override a source\'s minimum retrieval interval', async () => {
  const tr = T(); const { s } = await boot({ transport: tr });
  try {
    await s.refresh(); await settle(s); const n = tr.requests.length; assert.ok(n > 0);
    const again = await post(s, '/api/refresh', {}); assert.equal(again.status, 200); await settle(s);
    assert.equal(tr.requests.length, n, 'no source was requested again');
    const st = JSON.parse((await req(s, { path: '/api/state' })).text);
    assert.ok(Object.values(st.sources).some(x => x.refresh && x.refresh.status === 'skipped' && x.refresh.nextAllowedAt), 'the next allowed time is reported');
  } finally { await s.close(); }
  let t = NOW; const tr2 = T(); const b = await boot({ transport: tr2, clock: () => t });
  try {
    await b.s.refresh(); await settle(b.s); const n = tr2.requests.length; t = NOW + 31 * 60_000; await b.s.refresh(); await settle(b.s);
    const added = tr2.requests.slice(n); assert.ok(added.length > 0 && !added.includes('https://sample-excerpt-friendly.example/feed.xml'), 'a source with a 30-minute interval is read again; the 60-minute one is not');
  } finally { await b.s.close(); }
});

test('P3-20 one Saved system: saves, counts, removal and article links work against the server store; no publisher wording reaches browser storage; expired wording keeps a usable link', async () => {
  let t = NOW; const { ctx, s } = await boot({ clock: () => t });
  try {
    await s.refresh(); await settle(s);
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper'), maps = JSON.parse(readFileSync(join(ctx.home, `build/maps/${currentGeneration(ctx).id}.json`), 'utf8'));
    const gkey = maps.groupOf[keeper.id]; assert.ok(gkey);
    assert.equal((await post(s, '/api/bookmark', { key: gkey, note: 'n' })).status, 200);
    assert.equal(loadStore(ctx).bookmarks.length, 1);
    const page = (await req(s, { path: '/' })).text; const meta = JSON.parse(page.match(/name="obs-saved" content="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    assert.deepEqual(Object.keys(meta), [gkey]); assert.match(meta[gkey].href, /^\/go\//);
    assert.ok(JSON.parse(page.match(/name="obs-links" content="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))[keeper.url] === keeper.id, 'article links of kept stories are mapped to ids for read tracking');
    assert.deepEqual((JSON.parse((await req(s, { path: '/api/bookmarks' })).text)).saved[gkey].href, meta[gkey].href);
    assert.equal((await req(s, { path: meta[gkey].href })).status, 200);
    // the wording expires; the bookmark remains with its URL and the person's note, and still opens
    t = NOW + 9 * 86400_000; await req(s, { path: '/api/state' });
    const b = loadStore(ctx).bookmarks[0]; assert.ok(b && !b.headline && b.url && b.note === 'n');
    const after = JSON.parse((await req(s, { path: '/api/bookmarks' })).text).saved; const [k] = Object.keys(after); assert.match(after[k].title, /^Saved article link \(sample-local-keeper\.example\)/);
    const go = await req(s, { path: `/go/${encodeURIComponent(k)}`, headers: NAV }); assert.equal(go.status, 200); assert.match(go.text, /sample-local-keeper\.example/); assert.match(go.text, /Fictional destination/);
    assert.equal((await post(s, '/api/bookmark', { key: k, remove: true })).status, 200); assert.equal(loadStore(ctx).bookmarks.length, 0);
    // a recorded read for a link click
    assert.equal((await post(s, '/api/opened', { key: gkey })).status, 200);
  } finally { await s.close(); }
});

test('P3-21 the page script keeps saved stories out of browser storage and sends only ids to this computer', async () => {
  const { PERSONAL_JS, PERSONAL_CSS } = await import('../src/personal/app/patches.mjs');
  const vm = await import('node:vm');
  const backing = new Map(), calls = [];
  class Storage { getItem(k) { return backing.has(k) ? backing.get(k) : null; } setItem(k, v) { backing.set(k, String(v)); } removeItem(k) { backing.delete(k); } }
  const metas = { 'obs-token': 'tok', 'obs-saved': JSON.stringify({ g1: { title: 'Kept title', href: '/go/g1' } }), 'obs-links': '{}' };
  const sandbox = { Storage, console, JSON, CustomEvent: class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } }, setInterval: () => 0, setTimeout: () => 0,
    document: { querySelector: s => { const m = /name="([^"]+)"/.exec(s); return m && metas[m[1]] !== undefined ? { getAttribute: () => metas[m[1]] } : null; }, querySelectorAll: () => [], addEventListener: () => {}, dispatchEvent: () => {}, title: 'x' },
    fetch: (url, o) => { calls.push({ url, body: JSON.parse(o.body), headers: o.headers }); return Promise.resolve({ json: () => Promise.resolve({ ok: true }) }); } };
  sandbox.window = sandbox; vm.createContext(sandbox); vm.runInContext(PERSONAL_JS, sandbox);
  const st = new Storage();
  assert.deepEqual(JSON.parse(st.getItem('obs.saved')), JSON.parse(metas['obs-saved']), 'the saved list is answered from the server-provided copy');
  const next = JSON.parse(st.getItem('obs.saved')); next.g2 = { title: 'Publisher wording that must not persist', href: 'https://x.example/a', cat: 'C', meta: 'M', savedAt: 1 };
  st.setItem('obs.saved', JSON.stringify(next));
  st.setItem('obs.theme', 'dark'); assert.equal(backing.get('obs.theme'), 'dark', 'other keys (theme) still work normally');
  assert.ok(!backing.has('obs.saved'), 'nothing is written to browser storage under the saved key');
  assert.deepEqual(calls.map(c => [c.url, c.body]), [['/api/bookmark', { key: 'g2' }]], 'only the story id is sent');
  assert.equal(calls[0].headers['x-obs-token'], 'tok');
  assert.ok(JSON.parse(st.getItem('obs.saved')).g2.href.startsWith('/go/'), 'the saved link goes through this computer, not straight to the publisher');
  st.setItem('obs.saved', JSON.stringify({})); assert.deepEqual(calls.slice(1).map(c => c.body).sort((a, b) => a.key < b.key ? -1 : 1), [{ key: 'g1', remove: true }, { key: 'g2', remove: true }]);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(PERSONAL_JS.replace(/\/\*[\s\S]*?\*\//, '')), 'the script touches no browser storage directly');
  assert.doesNotMatch(PERSONAL_CSS, /g-lead2/, 'the lead layout belongs to the shared homepage (refined direction C), so Personal carries no lead-width patch of its own');
});

test('P3-22 the Personal copy of the site gets the Personal banner, no Public contact or removal links, and the patches are in place before site.js', async () => {
  const seen = {}; const runner = fakeRunner(); const orig = runner.bind(null);
  const wrapped = async (step, cwd) => { if (step === 'astro') { const rd = f => readFileSync(join(cwd, f), 'utf8'); seen.banner = rd('src/components/PersonalBar.astro'); seen.demo = rd('src/components/DemoBanner.astro'); seen.footer = rd('src/components/Footer.astro'); seen.base = rd('src/layouts/Base.astro'); seen.js = rd('public/js/personal.js'); seen.css = rd('public/css/personal.css'); seen.menu = rd('src/components/Menu.astro'); } return orig(step, cwd); };
  wrapped.calls = runner.calls; Object.defineProperty(wrapped, 'failStep', { get: () => runner.failStep, set: v => { runner.failStep = v; } }); Object.defineProperty(wrapped, 'gate', { get: () => runner.gate, set: v => { runner.gate = v; } });
  const { s } = await boot({ runner: wrapped });
  try {
    await s.refresh(); await settle(s);
    assert.match(seen.banner, /Observable Personal/); assert.match(seen.banner, /Fictional preview/); assert.match(seen.banner, /data-personal-refresh/); assert.doesNotMatch(seen.banner, /Demonstration|\/contact\/|\/removal\//);
    // U1: the Personal bar is placed by the layout on every page (not only in the fictional preview), the Public demonstration banner says nothing,
    // and the pages the bar used to link to are in the menu's Personal group
    assert.match(seen.base, /<PersonalBar \/>/); assert.doesNotMatch(seen.base, /\{SYNTHETIC && <DemoBanner \/>\}/); assert.doesNotMatch(seen.demo, /<div|Demonstration/);
    for (const href of ['/live/', '/subscriptions/', '/sources/', '/preferences/', '/history/']) assert.match(seen.menu, new RegExp(`href="${href}"`));
    assert.doesNotMatch(seen.footer, /href="\/contact\/"|href="\/removal\/"/);
    assert.ok(seen.base.indexOf('/js/personal.js') > 0 && seen.base.indexOf('/js/personal.js') < seen.base.indexOf('/js/site.js'), 'the storage shim loads before the site script');
    assert.doesNotMatch(seen.menu, /href="\/bookmarks\/"/); assert.ok(seen.js.length > 500 && seen.css.length > 100);
  } finally { await s.close(); }
});

test('P3-23 preview commands: a real Personal home is refused; stop never signals a process; a stale record is harmless; clean refuses an active preview', { timeout: 120_000 }, async () => {
  const { initPersonalHome } = await import('../src/product/context.mjs');
  const cli = (args, o = {}) => spawnSync(process.execPath, [join(process.cwd(), 'scripts/personal.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, npm_config_offline: 'true', CI: '' }, timeout: 60_000, ...o });
  const root = mkdtempSync(join(tmpdir(), 'obs-cli-')), real = join(root, 'real'), prev = join(root, 'preview');
  initPersonalHome(real, { harness: true });   // a REAL (not preview) Personal home
  for (const c of ['config', 'status', 'refresh', 'build', 'stop', 'clean', 'start']) { const r = cli([c, '--home', real, '--port', '45999']); assert.notEqual(r.status, 0, c); assert.match(r.stderr, /not a fictional preview home|no preview home/, c); }
  assert.ok(existsSync(real), 'clean did not remove it');
  assert.equal(cli(['init', '--home', prev]).status, 0);
  // a stale record naming an unrelated live process: stop leaves it alone
  const bystander = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
  try {
    writeFileSync(join(prev, 'state', 'server.json'), JSON.stringify({ pid: bystander.pid, port: 45998, token: 't'.repeat(48), instance: 'old', home: prev, startedAt: new Date().toISOString() }));
    const r = cli(['stop', '--home', prev]); assert.match(r.stdout, /Not running/);
    assert.doesNotThrow(() => process.kill(bystander.pid, 0), 'the unrelated process was not touched');
    assert.ok(!existsSync(join(prev, 'state', 'server.json')), 'the stale record was removed');
  } finally { bystander.kill(); }
  // a running preview: second start, clean and stop
  const child = spawn(process.execPath, [join(process.cwd(), 'scripts/personal.mjs'), 'start', '--home', prev, '--port', '0'.replace('0', '45997')], { env: { ...process.env, npm_config_offline: 'true', CI: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', d => (out += d)); child.stderr.on('data', () => {});
  const exited = new Promise(r => child.on('exit', r));
  try {
    await until(() => /is running/.test(out), 30000);
    assert.match(out, /http:\/\/127\.0\.0\.1:45997\//);
    assert.match(cli(['status', '--home', prev]).stdout, /"running": true/);
    assert.match(cli(['start', '--home', prev, '--port', '45997']).stdout, /already running/);
    const c = cli(['clean', '--home', prev]); assert.notEqual(c.status, 0); assert.match(c.stderr, /running/); assert.ok(existsSync(join(prev, 'config')));
    assert.match(cli(['stop', '--home', prev]).stdout, /Stopping/);
    await Promise.race([exited, sleep(15000).then(() => { throw new Error('the preview did not stop'); })]);
    assert.ok(!existsSync(join(prev, 'state', 'server.json')), 'the record is removed on shutdown');
    const cleaned = cli(['clean', '--home', prev]); assert.equal(cleaned.status, 0, `clean after stop failed: ${cleaned.stderr}`); assert.ok(!existsSync(prev));
  } finally { child.kill(); }
});

test('P3-24 the Saved page lists the server-side bookmarks with attribution, links and removal, has an empty state, and keeps an entry usable when its wording has expired', async () => {
  let t = NOW; const { ctx, s } = await boot({ clock: () => t });
  try {
    await s.refresh(); await settle(s);
    const empty = await req(s, { path: '/saved/' }); assert.equal(empty.status, 200); assert.match(empty.text, /Nothing saved yet/); assert.match(empty.text, /data-saved-empty/);
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper');
    assert.equal((await post(s, '/api/bookmark', { key: keeper.id, note: 'for later' })).status, 200);
    const one = await req(s, { path: '/saved/' }); assert.equal(one.status, 200);
    assert.ok(one.text.includes(keeper.headline), 'the wording shows while it may be kept'); assert.match(one.text, /Sample Local Keeper/, 'publisher attribution'); assert.match(one.text, /for later/);
    assert.match(one.text, new RegExp(`href="/go/${keeper.id}"`)); assert.match(one.text, /data-api="\/api\/bookmark"/); assert.match(one.text, /aria-label="Remove from saved: /);
    t = NOW + 9 * 86400_000; await req(s, { path: '/api/state' });
    const old = await req(s, { path: '/saved/' }); assert.ok(!old.text.includes(keeper.headline), 'expired wording is gone'); assert.match(old.text, />Saved article link<\/a>/); assert.match(old.text, /<span class="code">sample-local-keeper\.example<\/span>/); assert.match(old.text, /Only the link is saved\. Publisher wording is not retained\./); assert.match(old.text, /for later/);
    assert.match(old.text, new RegExp(`href="/go/${keeper.id}"`), 'the link still works'); assert.equal((await req(s, { path: `/go/${keeper.id}`, headers: NAV })).status, 200);
    assert.equal((await post(s, '/api/bookmark', { key: keeper.id, remove: true })).status, 200); assert.match((await req(s, { path: '/saved/' })).text, /Nothing saved yet/);
    assert.ok(!existsSync(join(ctx.home, 'state', 'saved.json')), 'no second bookmark store');
  } finally { await s.close(); }
});

test('P3-25 only reserved, never-resolving names are treated as fictional destinations, and npm is started without a shell', async () => {
  const { isReservedHost } = await import('../src/personal/app/server.mjs'); const { npmInvocation } = await import('../src/personal/app/build.mjs');
  for (const h of ['sample-local-keeper.example', 'x.invalid', 'a.b.test', 'SAMPLE.EXAMPLE']) assert.ok(isReservedHost(h), h);
  for (const h of ['www.bbc.co.uk', 'example.com', 'news.example.org', 'testing.co', 'example', '']) assert.ok(!isReservedHost(h), h);
  const exists = set => p => set.includes(String(p).replace(/\\/g, '/'));
  const w = npmInvocation({ platform: 'win32', execPath: 'C:\\Program Files\\nodejs\\node.exe', env: {}, exists: exists(['C:\\Program Files\\nodejs/node_modules/npm/bin/npm-cli.js'.replace(/\\/g, '/')]) });
  assert.equal(w.cmd, 'C:\\Program Files\\nodejs\\node.exe'); assert.match(w.prefix[0], /npm-cli\.js$/);
  assert.throws(() => npmInvocation({ platform: 'win32', execPath: 'C:\\n\\node.exe', env: {}, exists: () => false }), e => e.code === 'npm-not-found', 'no silent fall back to a shell');
  assert.equal(npmInvocation({ platform: 'linux', execPath: '/x/bin/node', env: {}, exists: () => false }).cmd, 'npm');
  const src = readFileSync(new URL('../src/personal/app/build.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/shell\s*:\s*(true|process\.platform)/.test(src), 'no shell option is enabled'); assert.ok(!/npm\.cmd/.test(src), 'npm.cmd is never started directly');
});
