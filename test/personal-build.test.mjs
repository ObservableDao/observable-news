// P3: the real isolated Astro + Pagefind build of the Personal application, and the live server on top of it. CI only (needs the registry):
// run with PERSONAL_BUILD=1. Fictional content and a temporary preview home only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { gunzipSync, gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import http from 'node:http';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { initPreviewHome, loadStore, loadConfig, atomicWrite, rel, PREVIEW_PACK, PREVIEW_FEEDS } from '../src/personal/app/home.mjs';
import { REPO_ROOT } from '../src/product/context.mjs';
import { previewTransport } from '../src/personal/app/feeds.mjs';
import { buildGeneration, currentGeneration, listGenerations, personalSnapshot, realRunner } from '../src/personal/app/build.mjs';
import { startServer } from '../src/personal/app/server.mjs';
import { captureShell, verifyStoredShell } from '../src/personal/app/shell.mjs';

const ON = process.env.PERSONAL_BUILD === '1';
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const REPORT = process.env.PERSONAL_REPORT_DIR || mkdtempSync(join(tmpdir(), 'obs-p3-report-'));
const git = a => execFileSync('git', a, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
const walk = d => readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath ?? e.path, e.name));
const textOf = f => { let b = readFileSync(f); if (/\.pf_/.test(f)) { try { b = gunzipSync(b); } catch { /* not gzipped */ } } return b.toString('latin1') + b.toString('utf8'); };
const get = (s, path) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port: s.port, path, headers: { host: `127.0.0.1:${s.port}` } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, bytes: Buffer.concat(c).length, text: Buffer.concat(c).toString('utf8') })); }).on('error', rej));

test('P3-B1 the real Personal build runs isolated, the Public worktree is unchanged, and the live server serves it', { skip: !ON, timeout: 900_000 }, async () => {
  installNetworkGuard();
  const before = git(['status', '--porcelain', '--ignored']), headBefore = git(['rev-parse', 'HEAD']);
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p3-build-')), 'home'), { harness: true });
  const m = {};
  const tr = previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(PREVIEW_FEEDS)), NOW);
  let t0 = Date.now();
  // the real npm / Astro / Pagefind steps, timed; the isolated workspace is read just before Astro (it holds no content once a build ends)
  const seen = {}, steps = [];
  const runner = async (step, cwd) => {
    if (step === 'astro' && !seen.marker) { seen.marker = JSON.parse(readFileSync(join(cwd, 'src/lib/expected-product.json'), 'utf8')); seen.snap = JSON.parse(readFileSync(join(cwd, 'src/data/snapshot.json'), 'utf8')); seen.banner = readFileSync(join(cwd, 'src/components/PersonalBar.astro'), 'utf8'); }
    const t = Date.now(); try { return await realRunner(step, cwd); } finally { steps.push([step, Date.now() - t]); }
  };
  const s = await startServer(ctx, { transport: tr, now: () => NOW, autoStart: false, runner, log: m => console.error('server:', m) });   // the REAL builder
  try {
    const first = await s.refresh(); assert.equal(first.status, 'ok'); m.refreshMs = Date.now() - t0;
    await s.idle(); m.refreshToReadableMs = Date.now() - t0;
    m.firstBuildMs = m.refreshToReadableMs - m.refreshMs;
    const gen = currentGeneration(ctx); assert.ok(gen && gen.id, `a generation is live (${s.session.lastError})`);
    const root = join(ctx.home, rel.generations, gen.id), files = walk(root);
    for (const f of ['index.html', 'latest/index.html', 'search/index.html', 'pagefind/pagefind.js']) assert.ok(existsSync(join(root, f)), f);
    // the generated site holds kept stories and no reading-only wording, anywhere (pages, search index, fragments)
    const kept = loadStore(ctx).items.map(i => i.headline), cfg = loadConfig(ctx);
    const feedFix = JSON.parse(readFileSync(PREVIEW_FEEDS)).feeds;
    const transientTitles = ['sample-reading-only', 'sample-categorise-only', 'sample-lapsed'].flatMap(id => (feedFix[id] || []).map(x => x.title));
    const all = files.map(textOf).join('\n');
    assert.ok(kept.some(h => all.includes(h)), 'kept headlines are in the generated site');
    for (const t of transientTitles) assert.ok(!all.includes(t), `reading-only wording is absent from the generated site: ${t}`);
    // P5A runtime safeguard, against THIS real output: the shell cut from the real build passes the check, and a copy of the real site whose
    // layout page also carries a kept headline (or whose stylesheet does) is refused, with the stored shell left exactly as it was
    {
      const stored = join(ctx.home, rel.shell, 'shell.html'), before = readFileSync(stored, 'utf8');
      assert.deepEqual(verifyStoredShell(ctx), { ok: true, present: true }, 'the shell cut from the real build passes the runtime check');
      const headline = kept.find(h => h && h.length >= 12); assert.ok(headline, 'a kept headline to plant');
      const copy = () => { const d = join(mkdtempSync(join(tmpdir(), 'obs-p5a-shell-')), 'dist'); cpSync(root, d, { recursive: true }); return d; };
      const d1 = copy(), p404 = join(d1, '404.html'); writeFileSync(p404, readFileSync(p404, 'utf8').replace('</body>', () => `<p>${headline}</p></body>`));
      assert.throws(() => captureShell(ctx, d1), e => e.name === 'ShellNotContentFree', 'a headline in the real layout page is refused');
      const d2 = copy(), css = readdirSync(join(d2, '_astro')).find(f => f.endsWith('.css')); assert.ok(css, 'the real build has a stylesheet to plant in');
      writeFileSync(join(d2, '_astro', css), `/* ${headline} */` + readFileSync(join(d2, '_astro', css), 'utf8'));
      assert.throws(() => captureShell(ctx, d2), e => e.name === 'ShellNotContentFree', 'a headline in a real stylesheet is refused');
      assert.equal(readFileSync(stored, 'utf8'), before, 'the stored shell is unchanged by the refusals');
    }
    // the persistent application shell, cut from THIS real Astro output, is content-free (P4 follow-up verification, not a new feature)
    {
      const shellRoot = join(ctx.home, rel.shell), shellAll = walk(shellRoot), shellHtml = readFileSync(join(shellRoot, 'shell.html'), 'utf8');
      const MARK = '<!--obs-main-->', asRel = f => f.slice(shellRoot.length).replace(/\\/g, '/');
      assert.ok(shellAll.length > 1, 'a shell was captured from the real build');
      assert.equal(shellHtml.split(MARK).length, 2, 'the page body is one marker');
      assert.ok(!/<main[\s>]/.test(shellHtml), 'the template holds no main element, so no page content');
      assert.ok(!/\sdata-(?:now|build|edition)=/.test(shellHtml), 'the per-build facts are blanked');
      const layout = /\.(css|js|woff2?|svg|png|ico|webmanifest)$/i;
      const kept2 = loadStore(ctx).items, feedAll = Object.values(feedFix).flat();
      const needles = [...new Set([
        ...kept2.flatMap(i => [i.headline, i.url, i.excerpt && i.excerpt.length >= 30 ? i.excerpt.slice(0, 30) : null]),
        ...feedAll.flatMap(x => [x.title, x.link || x.url || null]),
        ...cfg.sources.flatMap(x => [x.name, x.feeds && x.feeds[0] && x.feeds[0].url]),
      ].filter(x => typeof x === 'string' && x.length >= 12))];
      assert.ok(needles.length >= 10, 'the check has real headlines, addresses and publisher names to look for');
      const names = [];
      for (const f of shellAll) {
        const r = asRel(f); if (r === '/shell.html' || r === '/shell.json') continue;   // the template, and the integrity record of exactly these files names.push(r);
        assert.ok(r.startsWith('/files/') && layout.test(r), `only layout files: ${r}`);
        assert.ok(!/pagefind\/(index|fragment|filter|pagefind\.pf_|pagefind-entry)|\.pf_(meta|index|fragment|filter)|snapshot|\/data\//i.test(r), `no search index, fragment or data page: ${r}`);
        const twin = join(root, r.slice('/files/'.length)); assert.ok(existsSync(twin), `a layout file of the generation: ${r}`);
        const body = readFileSync(f); assert.ok(body.equals(readFileSync(twin)), `byte-identical to the generated layout file: ${r}`);
        assert.ok(body.length <= 2_000_000, `within the file cap: ${r}`);
      }
      assert.ok(names.length <= 120 && shellAll.reduce((n, f) => n + statSync(f).size, 0) <= 12_000_000, 'within the shell caps');
      const shellText = shellAll.map(f => readFileSync(f).toString('latin1') + '\n' + readFileSync(f).toString('utf8')).join('\n');
      for (const n of needles) assert.ok(!shellText.includes(n), `no story, address or publisher name in the shell: ${n.slice(0, 40)}`);
      m.shell = { files: names.length, bytes: shellAll.reduce((n, f) => n + statSync(f).size, 0), needlesChecked: needles.length, names: names.slice(0, 40) };
    }
    // the isolated workspace
    assert.equal(seen.marker.product, 'personal'); const snap = seen.snap; assert.equal(snap.product, 'personal'); assert.match(seen.banner, /Observable Personal/);
    m.buildStepsMs = Object.fromEntries(steps.slice(0, 3));
    // the workspace holds no content once a build has ended: only the reusable dependencies remain
    assert.deepEqual(readdirSync(join(ctx.home, 'build/site')), ['node_modules'], 'the isolated workspace holds nothing but its dependencies');
    // Public output rejects the Personal snapshot, and the tracked Public site holds no Personal controls
    const { assertSnapshotBoundary } = await import(new URL('../site/src/lib/boundary.mjs', import.meta.url));
    assert.throws(() => assertSnapshotBoundary(snap, 'public'));
    for (const f of git(['ls-files', 'site']).split('\n').filter(Boolean)) { if (/\.(webp|png|jpe?g|woff2?|ico)$|package-lock/.test(f)) continue; assert.ok(!/data-personal|Observable Personal|personal\.js|\/api\/refresh/.test(readFileSync(join(REPO_ROOT, f), 'utf8')), `${f} holds a Personal control`); }
    assert.equal(git(['status', '--porcelain', '--ignored']), before, 'the Public worktree (tracked, untracked and ignored files) is unchanged by a Personal build');
    assert.equal(git(['rev-parse', 'HEAD']), headBefore);
    // pages through the real server
    for (const p of ['/', '/latest/', '/search/', '/uk/', '/live/', '/sources/', '/subscriptions/', '/history/', '/explore/', '/saved/']) { const r = await get(s, p); assert.equal(r.status, 200, p); assert.match(r.headers['content-security-policy'], /default-src 'self'/); }
    const home = await get(s, '/'); assert.match(home.text, /data-personal-refresh/, 'the Personal bar is in the page'); assert.match(home.text, /Observable Personal/);
    // U1, against the ACTUAL Astro output: the server writes today's date (Europe/London) and the frame into the markers the real layout produced
    assert.match(home.text, /<span data-obs="today">Saturday 5 December 2026<\/span>/, 'today, written when served'); assert.match(home.text, /data-obs="today-short">Sat 5 Dec</);
    assert.match(home.text, /<span class="pbar-short" data-obs="short">Refreshed 12:00<\/span>/, 'the slim row: the last successful refresh'); assert.match(home.text, /<p class="pbar-state" data-obs="line">[^<]+<\/p>/); assert.match(home.text, /<p class="pbar-key" data-obs="key">[^<]+/);
    assert.match(home.text, /class="pbar-status"[\s\S]*?Last successful refresh: today, 12:00 GMT\.[\s\S]*?data-personal-refresh/, 'the last success is in the bar (its key fact or its Details)');
    assert.doesNotMatch(home.text, /data-obs="sub"/, 'the earlier flat status line is gone');
    assert.match(home.text, /<button type="button" class="pbtn" data-personal-refresh data-obs="refresh">/);
    for (const p of ['/sources/', '/live/', '/no-such-page/']) assert.match((await get(s, p)).text, /<p class="pbar-state" data-obs="line">[^<]+<\/p>/, `the frame on ${p}`);
    m.pages = { home: (await get(s, '/')).bytes, latest: (await get(s, '/latest/')).bytes, live: (await get(s, '/live/')).bytes, briefing: (await get(s, '/briefing/')).bytes, preferences: (await get(s, '/preferences/')).bytes };
    // compressed sizes of the same pages, as a static host would send them (the local server itself does not compress)
    m.compressed = {};
    for (const [k, p] of [['home', '/'], ['latest', '/latest/'], ['live', '/live/'], ['briefing', '/briefing/'], ['preferences', '/preferences/'], ['saved', '/saved/'], ['history', '/history/'], ['subscriptions', '/subscriptions/'], ['sources', '/sources/']]) {
      const b = Buffer.from((await get(s, p)).text); m.compressed[k] = { gzip: gzipSync(b, { level: 9 }).length, brotli: brotliCompressSync(b, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }).length };
      assert.ok(m.compressed[k].gzip <= 80_000 && m.compressed[k].brotli <= 80_000, `${p} is within the 80 kB compressed page budget (gzip ${m.compressed[k].gzip}, brotli ${m.compressed[k].brotli})`);
    }
    m.stateBytes = statSync(join(ctx.home, rel.store)).size; m.generationBytes = walk(root).reduce((n, f) => n + statSync(f).size, 0); m.generationFiles = files.length;
    // withdrawal after generation
    const keeper = loadStore(ctx).items.find(i => i.source === 'sample-local-keeper'); assert.ok(keeper);
    assert.ok(all.includes(keeper.headline));
    const cur = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const src = cur.sources.find(x => x.id === 'sample-local-keeper'); src.permissions.store = { ...src.permissions.store, withdrawnAt: '2026-12-05' }; atomicWrite(ctx, rel.config, cur);
    t0 = Date.now(); const stale = await get(s, '/'); assert.equal(stale.status, 503, 'stale HTML is not served'); m.withdrawalToStopMs = Date.now() - t0;
    assert.ok(!existsSync(root), 'the old generation is gone at once');
    await s.idle(); m.rebuildAfterWithdrawalMs = Date.now() - t0;
    const gen2 = currentGeneration(ctx); assert.ok(gen2.id && gen2.id !== gen.id);
    const all2 = walk(join(ctx.home, rel.generations, gen2.id)).map(textOf).join('\n');
    assert.ok(!all2.includes(keeper.headline), 'withdrawn wording is absent from the rebuilt pages and search assets');
    assert.equal((await get(s, '/')).status, 200);
    // the workspace dependencies were reused (no second install) and are outside the repository
    assert.ok(existsSync(join(ctx.home, 'build/site/node_modules')));
    writeFileSync(join(REPORT, 'personal-measurements.json'), JSON.stringify({ ...m, note: 'synthetic fictional environment on a CI runner; not a Windows-laptop measurement' }, null, 1));
    console.log('MEASUREMENTS ' + JSON.stringify(m));
    // browser checks on the first rebuilt generation (screenshots, axe, widths, themes)
    if (process.env.PERSONAL_BROWSER === '1') {
      const r = await new Promise(res => { const c = spawn(process.execPath, [join(REPO_ROOT, 'scripts/personal-browser-checks.mjs'), '--url', s.url, '--workspace', join(ctx.home, 'build/site'), '--shots', join(REPORT, 'shots'), '--log-shots', process.env.LOG_SHOTS || ''], { stdio: ['ignore', 'pipe', 'pipe'] }); let o = '', e = ''; c.stdout.on('data', d => (o += d)); c.stderr.on('data', d => (e += d)); c.on('close', code => res({ status: code, stdout: o, stderr: e })); });
      process.stdout.write(r.stdout + r.stderr);
      assert.equal(r.status, 0, `browser checks passed: ${(r.stdout.replace(/^SHOT .*$/gm, '') + r.stderr).slice(-3000)}`);
      // U1: the frame at 320 to 1440 px, light and dark, 200% zoom and the keyboard, with layout measurements (personal-frame-shots.mjs)
      const f = await new Promise(res => { const c = spawn(process.execPath, [join(REPO_ROOT, 'scripts/personal-frame-shots.mjs'), '--url', s.url, '--workspace', join(ctx.home, 'build/site'), '--out', join(REPORT, 'frame'), '--label', `${process.env.FRAME_LABEL || 'after'}-preview`]); let out = '', err = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d); c.on('close', status => res({ status, stdout: out, stderr: err })); });
      process.stdout.write(f.stdout + f.stderr);
      assert.equal(f.status, 0, `frame shots passed: ${(f.stdout + f.stderr).slice(-3000)}`);
    }
  } finally { await s.close(); }
});

test('P3-B2 a refresh cannot restore an expired or withdrawn item, with the real build in place', { skip: !ON, timeout: 600_000 }, async () => {
  installNetworkGuard();
  const ctx = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-p3-build2-')), 'home'), { harness: true });
  const tr = previewTransport(JSON.parse(readFileSync(PREVIEW_PACK)), JSON.parse(readFileSync(PREVIEW_FEEDS)), NOW);
  const s = await startServer(ctx, { transport: tr, now: () => NOW, autoStart: false });
  try {
    await s.refresh(); await s.idle();
    const cur = JSON.parse(readFileSync(join(ctx.home, rel.config), 'utf8')); const src = cur.sources.find(x => x.id === 'sample-local-keeper'); src.permissions.store = { ...src.permissions.store, withdrawnAt: '2026-12-05' }; atomicWrite(ctx, rel.config, cur);
    await s.refresh(); await s.idle();
    assert.ok(!loadStore(ctx).items.some(i => i.source === 'sample-local-keeper'));
    assert.ok(listGenerations(ctx).length <= 1, 'at most one generation exists');
  } finally { await s.close(); }
});
