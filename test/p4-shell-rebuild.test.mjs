// P4 acceptance defects A and B: the interface must keep its layout, say what is happening and recover by itself while the site is rebuilt; a change of
// topic levels must not withdraw a still-permitted site; a change to what may be shown must still withdraw it at once. No network, no Astro: the three
// external build steps are stood in for, everything else is the real code. The real browser lifecycle is tested in test/personal-interactions.test.mjs (CI).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initPreviewHome, loadUser, loadStore, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { currentGeneration } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { shellFileList, MAIN_MARK, verifyStoredShell } from '../src/personal/app/shell.mjs';
import { decisionDigest } from '../src/personal/app/decision.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

installNetworkGuard();
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const J = f => JSON.parse(readFileSync(f, 'utf8'));
const newCtx = () => initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p4s-')), 'home'), { harness: true });

// Stands in for npm ci / astro / pagefind. The site it writes has a layout (a stylesheet that names a font, scripts, a manifest) and pages that hold the
// stories; `gate` holds the "astro" step so a test can look at the state while a build is running.
function runner() {
  const r = async (step, cwd) => {
    r.calls.push(step);
    if (r.failStep === step) throw Object.assign(new Error('deliberate failure'), { code: 'build-step-failed' });
    if (step === 'install') { mkdirSync(join(cwd, 'node_modules'), { recursive: true }); return; }
    const snap = J(join(cwd, 'src/data/snapshot.json'));
    if (step === 'astro') {
      if (r.gate) await r.gate;
      const dist = join(cwd, 'dist'); mkdirSync(join(dist, '_astro'), { recursive: true }); mkdirSync(join(dist, 'js'), { recursive: true }); mkdirSync(join(dist, 'latest'), { recursive: true });
      writeFileSync(join(dist, '_astro/app.css'), '@font-face{font-family:T;src:url(/_astro/face.woff2)}body{margin:0}'); writeFileSync(join(dist, '_astro/face.woff2'), 'FONT');
      writeFileSync(join(dist, 'js/prefs.js'), '/*prefs*/'); writeFileSync(join(dist, 'js/personal.js'), '/*personal*/'); writeFileSync(join(dist, 'manifest.webmanifest'), '{"name":"x","icons":[{"src":"/icon.png"}]}'); writeFileSync(join(dist, 'icon.png'), 'PNG');
      writeFileSync(join(dist, '_astro/other.css'), 'nothing links this');
      const head = '<link rel="stylesheet" href="/_astro/app.css"><link rel="manifest" href="/manifest.webmanifest"><script src="/js/prefs.js"></script><script src="/js/personal.js"></script>';
      const body = (snap.items || []).map(i => `<p><a href="${i.url}">${i.title}</a> ${i.excerpt || ''}</p>`).join('');
      writeFileSync(join(dist, 'index.html'), `<!doctype html><html><head><title>Home</title>${head}</head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, 'latest/index.html'), `<!doctype html><html><head><title>Latest</title>${head}</head><body><main>${body}</main></body></html>`);
      writeFileSync(join(dist, '404.html'), `<!doctype html><html lang="en-GB" data-now="x" data-edition="2026-12-05"><head><title>Not found</title>${head}</head><body><div class="pbar">Observable Personal</div><nav>menu</nav><main><h1>Not found</h1>${body}</main><footer>foot</footer></body></html>`);
    } else if (step === 'pagefind') {
      const d = join(cwd, 'dist/pagefind/index'); mkdirSync(d, { recursive: true }); writeFileSync(join(cwd, 'dist/pagefind/pagefind.js'), 'x'); writeFileSync(join(d, 'en.pf_index'), (snap.items || []).map(i => `${i.title} ${i.excerpt || ''}`).join('\n'));
    }
  };
  r.calls = []; r.failStep = null; r.gate = null; return r;
}
function gateOn(r) { let open; r.gate = new Promise(res => { open = res; }); return () => { r.gate = null; open(); }; }
async function boot() {
  const ctx = newCtx(), run = runner(), s = await startServer(ctx, { transport: previewTransport(J(PREVIEW_PACK), J(PREVIEW_FEEDS), NOW), now: () => NOW, runner: run, autoStart: false, log: () => {} });
  return { ctx, s, run };
}
const req = (s, { method = 'GET', path = '/', body } = {}) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...(method === 'POST' ? { 'content-type': 'application/json', 'x-obs-token': s.token } : {}) } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, text: Buffer.concat(c).toString('utf8') })); });
  r.on('error', rej); if (body !== undefined) r.write(JSON.stringify(body)); r.end();
});
const state = async s => JSON.parse((await req(s, { path: '/api/state' })).text);
const prefs = (s, topic, level) => req(s, { method: 'POST', path: '/api/preferences', body: { topic, level } });
const keeper = () => J(PREVIEW_FEEDS).feeds['sample-local-keeper'].map(x => x.title);
const allText = ctx => { const out = []; const walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else out.push(readFileSync(f).toString('latin1')); } }; walk(join(ctx.home, rel.shell)); return out.join('\n'); };
const STYLED = /<link rel="stylesheet" href="\/_astro\/app\.css">/;

test('S1 the application shell is cut from the built site, holds only layout files, and holds no story, headline, excerpt or publisher name', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await s.idle(); assert.ok(loadStore(ctx).items.length > 0);
    const files = shellFileList(ctx);
    assert.deepEqual(files, ['files/_astro/app.css', 'files/_astro/face.woff2', 'files/icon.png', 'files/js/personal.js', 'files/js/prefs.js', 'files/manifest.webmanifest', 'shell.html', 'shell.json'], 'the stylesheet, its font, the scripts and the manifest with its icon, and the integrity record of exactly these; not an unlinked file');
    const tpl = readFileSync(join(ctx.home, rel.shell, 'shell.html'), 'utf8'); assert.ok(tpl.includes(MAIN_MARK)); assert.doesNotMatch(tpl, /data-edition|data-now/);
    const text = allText(ctx);
    for (const i of loadStore(ctx).items) { assert.ok(!text.includes(i.headline), `headline in the shell: ${i.headline}`); if (i.excerpt) assert.ok(!text.includes(i.excerpt)); assert.ok(!text.includes(i.url)); }
    for (const src of J(join(ctx.home, rel.config)).sources) assert.ok(!text.includes(src.name), `publisher name in the shell: ${src.name}`);
  } finally { await s.close(); }
});

test('S2 a change to what may be shown withdraws the site at once, yet every page keeps the shared layout and recovers by itself', async () => {
  const { ctx, s, run } = await boot();
  try {
    await s.refresh(); await s.idle(); assert.equal((await req(s, { path: '/' })).status, 200);
    const open = gateOn(run);
    const r = await req(s, { method: 'POST', path: '/api/subscribe', body: { sourceId: 'sample-local-keeper', on: false } }); assert.equal(r.status, 200);
    const st = await state(s); assert.equal(st.pending, true); assert.equal(st.building, true);
    const home = await req(s, { path: '/' }); assert.equal(home.status, 503, 'the stories are withdrawn at once'); assert.match(home.text, STYLED, 'the updating page has the layout'); assert.match(home.text, /Observable Personal/); assert.match(home.text, /updates by itself/);
    for (const t of keeper()) assert.ok(!home.text.includes(t));
    for (const p of ['/saved/', '/history/', '/live/', '/sources/', '/subscriptions/', '/preferences/']) { const x = await req(s, { path: p }); assert.equal(x.status, 200, p); assert.match(x.text, STYLED, `${p} keeps the layout`); assert.match(x.text, /<div class="pbar">/, `${p} keeps the banner`); assert.match(x.text, /<footer>foot/, `${p} keeps the footer`); }
    for (const [p, type] of [['/_astro/app.css', /text\/css/], ['/_astro/face.woff2', /font\/woff2/], ['/js/prefs.js', /javascript/], ['/js/personal.js', /javascript/]]) { const x = await req(s, { path: p }); assert.equal(x.status, 200, p); assert.match(x.headers['content-type'], type); }
    for (const p of ['/_astro/other.css', '/latest/', '/pagefind/pagefind.js', '/index.html', '/404.html']) { const x = await req(s, { path: p }); assert.equal(x.status, 503, `${p} is not served while rebuilding`); for (const t of keeper()) assert.ok(!x.text.includes(t)); }
    assert.ok(!existsSync(join(ctx.home, rel.generations, 'x')) && currentGeneration(ctx).id === null, 'no generation is live');
    assert.ok(shellFileList(ctx).length > 0, 'the shell was not retired with the generation'); assert.ok(!allText(ctx).includes(keeper()[0]));
    open(); await s.idle();
    const after = await state(s); assert.equal(after.pending, false); assert.equal(after.building, false);
    const ok = await req(s, { path: '/' }); assert.equal(ok.status, 200); for (const t of keeper()) assert.ok(!ok.text.includes(t), 'the unsubscribed source stays out');
  } finally { await s.close(); }
});

test('S3 a change of topic levels keeps the still-permitted site up while the new one is built, then switches; a subscription change still withdraws', async () => {
  const { ctx, s, run } = await boot();
  try {
    await s.refresh(); await s.idle(); const g0 = currentGeneration(ctx).id; assert.ok(g0);
    const open = gateOn(run);
    assert.equal((await prefs(s, 'defence-aerospace', 'more')).status, 200);
    const st = await state(s); assert.equal(st.pending, true, 'the page can tell the new site is not ready'); assert.equal(st.building, true);
    const home = await req(s, { path: '/' }); assert.equal(home.status, 200, 'the permitted site stays up during the rebuild'); assert.equal(currentGeneration(ctx).id, g0);
    assert.deepEqual(loadUser(ctx).preferences, { topics: { 'defence-aerospace': 'more' } });
    assert.equal((await req(s, { path: '/preferences/' })).status, 200);
    open(); await s.idle();
    const g1 = currentGeneration(ctx); assert.notEqual(g1.id, g0, 'a new generation replaced it'); assert.equal(g1.caps, decisionDigest(J(join(ctx.home, rel.config)), loadUser(ctx), '2026-12-05'));
    const after = await state(s); assert.equal(after.pending, false); assert.equal(after.generation, g1.id);
    assert.deepEqual(readdirSync(join(ctx.home, rel.generations)).filter(n => !n.endsWith('.tmp')), [g1.id], 'the old generation was removed once the new one was live');
    // a permission-side change is not softened: an unsubscribe retires the generation even though preferences are set
    const open2 = gateOn(run); await req(s, { method: 'POST', path: '/api/subscribe', body: { sourceId: 'sample-local-keeper', on: false } });
    assert.equal((await req(s, { path: '/' })).status, 503); assert.equal(currentGeneration(ctx).id, null); open2(); await s.idle(); assert.equal((await req(s, { path: '/' })).status, 200);
  } finally { await s.close(); }
});

test('S4 changes made in a row are all applied, in order, and the site is rebuilt to the final state', async () => {
  const { ctx, s, run } = await boot();
  try {
    await s.refresh(); await s.idle();
    const open = gateOn(run);
    await Promise.all([prefs(s, 'defence-aerospace', 'more'), prefs(s, 'uk', 'less')]); await prefs(s, 'nuclear-energy', 'more'); await prefs(s, 'uk', 'more'); await prefs(s, 'defence-aerospace', 'normal');
    assert.equal((await state(s)).pending, true); assert.equal((await req(s, { path: '/' })).status, 200);
    open(); await s.idle();
    assert.deepEqual(loadUser(ctx).preferences, { topics: { uk: 'more', 'nuclear-energy': 'more' } });
    const g = currentGeneration(ctx), final = decisionDigest(J(join(ctx.home, rel.config)), loadUser(ctx), '2026-12-05'); assert.equal(g.caps, final, 'the live site was made under the final choices'); assert.equal((await state(s)).pending, false);
    assert.equal((await req(s, { method: 'POST', path: '/api/preferences', body: { topic: 'not-a-topic', level: 'more' } })).status, 400, 'an invalid choice is refused, not applied');
    assert.deepEqual(loadUser(ctx).preferences, { topics: { uk: 'more', 'nuclear-energy': 'more' } });
  } finally { await s.close(); }
});

test('S5 when the rebuild fails the person is told, the permitted site stays, and a retry recovers', async () => {
  const { ctx, s, run } = await boot();
  try {
    await s.refresh(); await s.idle(); const g0 = currentGeneration(ctx).id;
    run.failStep = 'astro'; await prefs(s, 'uk', 'more'); await s.idle();
    const st = await state(s); assert.equal(st.pending, true); assert.equal(st.building, false); assert.match(st.error, /could not be rebuilt/); assert.match(st.error, /still permitted/);
    assert.equal((await req(s, { path: '/' })).status, 200); assert.equal(currentGeneration(ctx).id, g0);
    run.failStep = null; await s.rebuild(); await s.idle(); const ok = await state(s); assert.equal(ok.pending, false); assert.equal(ok.error, null); assert.notEqual(currentGeneration(ctx).id, g0);
    // a failure with NO site (after a withdrawal) says nothing is shown, and still keeps the layout
    run.failStep = 'astro'; await req(s, { method: 'POST', path: '/api/subscribe', body: { sourceId: 'sample-local-keeper', on: false } }); await s.idle();
    const bad = await state(s); assert.match(bad.error, /Nothing was shown/); const page = await req(s, { path: '/' }); assert.equal(page.status, 503); assert.match(page.text, STYLED);
  } finally { await s.close(); }
});

test('S6 before any site has been built the page still has a style and a script of this program, and no story', async () => {
  const { ctx, s, run } = await boot(); const open = gateOn(run);
  try {
    const x = await req(s, { path: '/subscriptions/' }); assert.equal(x.status, 200); assert.match(x.text, /href="\/_personal\/first-run\.css"/); assert.match(x.text, /src="\/_personal\/first-run\.js"/);
    assert.equal((await req(s, { path: '/_personal/first-run.css' })).status, 200); assert.match((await req(s, { path: '/_personal/first-run.js' })).headers['content-type'], /javascript/);
    const h = await req(s, { path: '/' }); assert.equal(h.status, 503); assert.match(h.text, /Updating/); open(); await s.idle();
  } finally { await s.close(); }
});

test('S7 the Permissions-Policy names only directives Chrome knows, keeps the other policies, and the status and API answer in JSON when the configuration is unusable', async () => {
  const { ctx, s } = await boot();
  try {
    const r = await req(s, { path: '/api/state' }); const pp = r.headers['permissions-policy'];
    assert.doesNotMatch(pp, /interest-cohort/); assert.deepEqual(pp.split(',').map(x => x.trim().split('=')[0]).sort(), ['camera', 'geolocation', 'microphone', 'payment', 'usb']); assert.ok(pp.split(',').every(x => /^[a-z-]+=\(\)$/.test(x.trim())));
    for (const h of ['content-security-policy', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'cross-origin-opener-policy', 'cross-origin-resource-policy', 'x-robots-tag', 'cache-control', 'pragma']) assert.ok(r.headers[h], `${h} is kept`);
    assert.match(r.headers['cache-control'], /no-store/); assert.match(r.headers['content-security-policy'], /default-src 'self'/);
    writeFileSync(join(ctx.home, rel.config), '{ not json'); const bad = await req(s, { path: '/api/state' }); assert.equal(bad.status, 503); assert.equal(JSON.parse(bad.text).ok, false);
    assert.equal((await req(s, { path: '/saved/' })).status, 503);
  } finally { await s.close(); }
});

test('S8 a saved link\'s own label is the person\'s words, not held publisher content: a label that matches layout text leaves the shell in place', async () => {
  const { ctx, s } = await boot();
  try {
    await s.refresh(); await s.idle(); const shellFile = join(ctx.home, rel.shell, 'shell.html'); assert.ok(existsSync(shellFile));
    const key = loadStore(ctx).items[0].id;
    assert.equal((await req(s, { method: 'POST', path: '/api/bookmark', body: { key } })).status, 200);
    assert.equal((await req(s, { method: 'POST', path: '/api/bookmark-label', body: { key, label: 'Observable Personal' } })).status, 200);
    assert.equal(loadStore(ctx).bookmarks[0].label, 'Observable Personal');
    assert.ok(readFileSync(shellFile, 'utf8').includes('Observable Personal'), 'the label really is layout text');
    const home = await req(s, { path: '/' }); assert.match(home.text, STYLED, 'the page keeps its layout');
    assert.equal(verifyStoredShell(ctx, { remove: true }).ok, true, 'the stored shell still verifies'); assert.ok(existsSync(shellFile), 'the stored shell is not removed');
  } finally { await s.close(); }
});
