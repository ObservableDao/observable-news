// P3 local server. Binds only to 127.0.0.1; validates Host, Origin and Sec-Fetch-Site; needs a per-launch token for every state change;
// serves only the live generation (no path outside it); sets a strict CSP and no-store caching; has no analytics, fonts or third-party requests.
// Permissions are re-checked on every request: when they have changed since the live generation was built, the generation is retired at once,
// disallowed retained content is removed, and the content routes answer "updating" until a new generation replaces it.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, sep, extname, resolve as pathResolve } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { loadConfig, loadStore, loadUser, saveUser, loadHealth, atomicWrite, rel, pathIn } from './home.mjs';
import { refresh, reconcileStore, persistStore, isoDate } from './refresh.mjs';
import { buildGeneration, retireGenerations, currentGeneration, capsDigest } from './build.mjs';
import { opts } from './register.mjs';
import { capabilities, featureStatus, viewItem } from '../permissions.mjs';
import { bookmark, deleteSource } from '../retention.mjs';

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const SECURITY = {
  'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()', 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.pf_meta': 'application/octet-stream', '.pf_index': 'application/octet-stream', '.pf_fragment': 'application/octet-stream', '.pf_filter': 'application/octet-stream' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_BODY = 16 * 1024;

export async function startServer(ctx, { port = 0, transport, now = () => Date.now(), autoStart = true, builder = buildGeneration, log = () => {} } = {}) {
  if (!transport) throw new Error('the server needs an injected fixture transport (P3 allows no real collection)');
  const token = randomBytes(24).toString('hex');
  const session = { transient: [], refreshing: false, building: false, lastError: null, lastRefresh: null };
  let boundPort = 0;
  const allowedHosts = () => new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
  const allowedOrigins = () => new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);
  const byId = cfg => Object.fromEntries(cfg.sources.map(s => [s.id, s]));

  // ---- permissions at request time ----
  function reconcile() {
    const t = now(), asOf = isoDate(t);
    let cfg, user; try { cfg = loadConfig(ctx); user = loadUser(ctx); } catch (e) { return { ok: false, error: e.code || e.message }; }
    const cur = currentGeneration(ctx), O = opts(cfg, asOf);
    // transient items obey the permissions of the moment too
    const S = byId(cfg);
    session.transient = session.transient.filter(x => S[x.source] && user.subscriptions[x.source] === true && featureStatus(S[x.source], 'read-headlines', O).available && !featureStatus(S[x.source], 'local-retention', O).available);
    const stale = cur && cur.id && (cur.caps !== capsDigest(cfg, user, asOf) || asOf >= cur.validUntil);
    if (stale) { reconcileStore(ctx, t); retireGenerations(ctx); session.transient = session.transient.filter(x => S[x.source] && featureStatus(S[x.source], 'read-headlines', O).available); scheduleBuild(); }
    return { ok: true, cfg, user, O, S, generation: stale ? null : cur };
  }
  let buildPromise = null;
  function scheduleBuild() {
    if (buildPromise) return buildPromise;
    session.building = true;
    buildPromise = (async () => { try { await builder(ctx, { now: now() }); session.lastError = null; } catch (e) { session.lastError = `build failed: ${String(e.message).slice(0, 200)}`; log(session.lastError); } finally { session.building = false; buildPromise = null; } })();
    return buildPromise;
  }
  async function doRefresh({ force = true } = {}) {
    if (session.refreshing) return { status: 'already-refreshing' };
    session.refreshing = true;
    try {
      const r = await refresh(ctx, { transport, now: now(), force });
      session.transient = r.transient; session.lastRefresh = r.at; session.lastError = null;
      await scheduleBuild();
      return { status: 'ok', sources: r.sources, transient: r.transient.length };
    } catch (e) { session.lastError = `refresh failed: ${String(e.message).slice(0, 200)}`; return { status: 'error', error: session.lastError }; }
    finally { session.refreshing = false; }
  }

  // ---- responses ----
  const send = (res, code, body, type = 'text/html; charset=utf-8', extra = {}) => { res.writeHead(code, { ...SECURITY, 'Content-Type': type, ...extra }); res.end(body); };
  const json = (res, code, obj) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8');
  const deny = (res, code, why) => json(res, code, { ok: false, error: why });

  function shell(gen, title, bodyHtml) {
    let page = null;
    if (gen) { const f = join(ctx.home, rel.generations, gen.id, '404.html'); if (existsSync(f)) page = readFileSync(f, 'utf8'); }
    const main = `<main id="main" class="wrap page-pad stack gap22 personal-page"><header class="ph"><div class="hr2"></div><div class="ph-row"><div><span class="kk c-ink3">Observable Personal</span><h1 class="h1p">${esc(title)}</h1></div></div></header><div class="prose">${bodyHtml}</div></main>`;
    if (page && /<main[\s>][\s\S]*<\/main>/.test(page)) return injectToken(page.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)} · Observable Personal</title>`).replace(/<main[\s>][\s\S]*<\/main>/, () => main));
    return injectToken(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${esc(title)} · Observable Personal</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${main}<script src="/js/personal.js" defer></script></body></html>`);
  }
  const injectToken = html => html.replace(/<head[^>]*>/, m => `${m}<meta name="obs-token" content="${token}">`);
  const updatingPage = () => shell(null, 'Updating', '<p class="body-s">Observable Personal is rebuilding after a change to what may be shown. This page refreshes itself.</p><script src="/js/personal.js" defer></script>');

  function sourceChips(s, O) {
    const cap = capabilities(s, O); const names = { 'read-headlines': 'Reads', 'auto-refresh': 'Refreshes', 'local-retention': 'Keeps', 'show-excerpts': 'Excerpts', categorise: 'Categorises', group: 'Groups', analyse: 'Analyses' };
    return Object.entries(names).map(([k, n]) => `<span class="meta-s ${cap[k].available ? 'c-grn' : 'c-ink3'}">${esc(n)}: ${cap[k].available ? 'yes' : esc(cap[k].missing.map(m => m.reason).join(', '))}</span>`).join(' · ');
  }
  const when = iso => iso ? esc(new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC') : 'never';

  function dynamicPage(path, st) {
    const { cfg, user, O, S, generation } = st; const store = loadStore(ctx), health = loadHealth(ctx);
    const status = `<p class="meta" data-personal-status>${session.refreshing ? 'Refreshing now' : health.lastSuccessfulRefresh ? `Last successful refresh ${when(health.lastSuccessfulRefresh)}` : 'Not refreshed yet'}</p>${session.lastError ? `<p class="body-s c-red" role="alert">${esc(session.lastError)}</p>` : ''}`;
    if (path === '/live/') {
      const rows = session.transient.map(x => `<li class="saved-row"><div class="stack gap2"><span class="kk-s c-ink3">${esc(S[x.source].name)} · reading only · ${when(x.publishedAt)}</span><a class="hl hD" href="/go/${esc(x.id)}">${esc(x.title)}</a>${x.excerpt ? `<span class="body-s">${esc(x.excerpt)}</span>` : ''}</div></li>`);
      return shell(generation, 'Reading now', `${status}<p class="body-s">These stories come from sources you may read here but not keep. They live in memory only and are gone when this program stops or the permission changes.</p>${rows.length ? `<ul class="stack gap16">${rows.join('')}</ul>` : '<p class="body-s">Nothing to read right now. Use Refresh now to fetch the sources.</p>'}`);
    }
    if (path === '/bookmarks/') {
      const rows = store.bookmarks.map(b => `<li class="saved-row"><div class="stack gap2"><span class="kk-s c-ink3">${esc(S[b.source] ? S[b.source].name : b.source)}</span><a class="hl hD" href="/go/${esc(b.itemId || '')}">${esc(b.headline || b.url)}</a>${b.note ? `<span class="body-s">${esc(b.note)}</span>` : ''}</div><button type="button" class="toggle" data-api="/api/bookmark" data-body="${esc(JSON.stringify({ itemId: b.itemId, remove: true }))}">Remove</button></li>`);
      return shell(generation, 'Bookmarks', `<p class="body-s">A bookmark keeps the link and your own note. The publisher's wording is kept only while its source allows it to be stored.</p>${rows.length ? `<ul class="stack gap16">${rows.join('')}</ul>` : '<p class="body-s">No bookmarks yet. Use Save on any story.</p>'}`);
    }
    if (path === '/history/') {
      const byItem = new Map(store.items.map(i => [i.id, i]));
      const rows = user.history.slice().reverse().map(h => { const it = byItem.get(h.id); return `<li class="saved-row"><div class="stack gap2"><span class="kk-s c-ink3">${esc(S[h.source] ? S[h.source].name : h.source)} · ${when(h.at)}</span><span class="hl hD">${esc(it ? it.headline : 'Story no longer kept')}</span></div></li>`; });
      return shell(generation, 'Reading history', `<p class="body-s">Only the story's identity and the time are recorded here, never the publisher's wording.</p>${rows.length ? `<p><button type="button" class="toggle" data-api="/api/history/clear" data-body="{}">Clear reading history</button></p><ul class="stack gap16">${rows.join('')}</ul>` : '<p class="body-s">Nothing read yet.</p>'}`);
    }
    if (path === '/subscriptions/') {
      const rows = cfg.sources.map(s => { const on = user.subscriptions[s.id] === true; return `<li class="saved-row"><div class="stack gap2"><span class="hl hD">${esc(s.name)}</span><span>${sourceChips(s, O)}</span></div><div class="row gap16"><button type="button" class="toggle" aria-pressed="${on}" data-api="/api/subscribe" data-body="${esc(JSON.stringify({ sourceId: s.id, on: !on }))}">${on ? 'Subscribed' : 'Subscribe'}</button><button type="button" class="toggle" data-api="/api/delete-source" data-body="${esc(JSON.stringify({ sourceId: s.id }))}">Delete kept stories</button></div></li>`; });
      const feeds = user.customFeeds.map(f => `<li class="body-s">${esc(f.url)} — requested ${when(f.addedAt)}; not fetched (this version collects nothing from the internet)</li>`);
      return shell(generation, 'Subscriptions', `<ul class="stack gap16">${rows.join('')}</ul><h2 class="hl hC">Add a feed address</h2><p class="body-s">In this version an address you add is only written down, as pending. Nothing is requested, and it gains no permission until its terms are assessed.</p><form class="row gap16" data-custom-feed><label class="gh" for="cf">Feed address</label><input id="cf" name="url" type="url" placeholder="https://" required><button class="btnk" type="submit">Add</button></form><ul class="stack gap8">${feeds.join('')}</ul><p><button type="button" class="toggle" data-api="/api/delete-retained" data-body="{}">Delete all kept stories</button></p>`);
    }
    if (path === '/sources/') {
      const rows = cfg.sources.map(s => { const h = health.sources[s.id] || {}; const sub = user.subscriptions[s.id] === true; const state = !sub ? 'not subscribed' : h.error ? `problem: ${esc(h.error)}` : h.lastOk ? `ok, ${when(h.lastOk)}` : 'not fetched yet'; return `<li class="saved-row"><div class="stack gap2"><span class="hl hD">${esc(s.name)}</span><span class="meta">${state}</span><span>${sourceChips(s, O)}</span></div></li>`; });
      return shell(generation, 'Sources and health', `${status}<ul class="stack gap16">${rows.join('')}</ul>`);
    }
    return null;
  }

  function serveStatic(res, gen, urlPath, headOnly) {
    let p; try { p = decodeURIComponent(urlPath); } catch { return deny(res, 400, 'bad-path'); }
    if (p.includes('\0') || p.includes('\\') || p.split('/').some(seg => seg === '..' || (seg.startsWith('.') && seg !== ''))) return deny(res, 400, 'bad-path');
    const root = pathResolve(join(ctx.home, rel.generations, gen.id));
    let f = pathResolve(join(root, p));
    if (f !== root && !f.startsWith(root + sep)) return deny(res, 400, 'bad-path');
    try { if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html'); if (!existsSync(f) && existsSync(f + '.html')) f += '.html'; } catch { /* fall through */ }
    if (!existsSync(f) || !statSync(f).isFile()) { const nf = join(root, '404.html'); return send(res, 404, existsSync(nf) ? injectToken(readFileSync(nf, 'utf8')) : '<!doctype html><title>Not found</title><p>Not found.</p>'); }
    const type = TYPES[extname(f).toLowerCase()] || 'application/octet-stream';
    let body = readFileSync(f);
    if (type.startsWith('text/html')) body = Buffer.from(injectToken(body.toString('utf8')));
    res.writeHead(200, { ...SECURITY, 'Content-Type': type, 'Content-Length': body.length }); res.end(headOnly ? undefined : body);
  }

  async function api(req, res, path, body, st) {
    const { cfg, user, O, S } = st;
    const needItem = id => { const rec = loadStore(ctx).items.find(i => i.id === id); if (rec) return { id: rec.id, title: rec.headline, url: rec.url, source: rec.source }; const t = session.transient.find(x => x.id === id); return t ? { id: t.id, title: null, url: t.url, source: t.source } : null; };
    switch (path) {
      case '/api/state': { const h = loadHealth(ctx); return json(res, 200, { refreshing: session.refreshing, building: session.building, lastSuccessfulRefresh: h.lastSuccessfulRefresh, generation: (currentGeneration(ctx) || {}).id || null, error: session.lastError }); }
      case '/api/bookmarks': return json(res, 200, { bookmarks: loadStore(ctx).bookmarks.map(b => ({ itemId: b.itemId, url: b.url, source: b.source, note: b.note, headline: b.headline })) });
      case '/api/refresh': { const r = await doRefresh({ force: true }); return json(res, 200, { ok: r.status === 'ok' || r.status === 'already-refreshing', ...r }); }
      case '/api/subscribe': { if (!S[body.sourceId] || typeof body.on !== 'boolean') return deny(res, 400, 'bad-request'); user.subscriptions[body.sourceId] = body.on; saveUser(ctx, user); reconcile(); scheduleBuild(); return json(res, 200, { ok: true }); }
      case '/api/bookmark': {
        const store = loadStore(ctx);
        if (typeof body.itemId !== 'string') return deny(res, 400, 'bad-request');
        if (body.remove) { store.bookmarks = store.bookmarks.filter(b => b.itemId !== body.itemId); persistStore(ctx, store, cfg, O); return json(res, 200, { ok: true }); }
        const it = needItem(body.itemId); if (!it) return deny(res, 404, 'unknown-item');
        const note = typeof body.note === 'string' ? body.note.slice(0, 500) : '', tags = Array.isArray(body.tags) ? body.tags.filter(t => typeof t === 'string').slice(0, 10).map(t => t.slice(0, 40)) : [];
        try { bookmark(store, it, S, { note, tags }, O); } catch (e) { return deny(res, 400, e.code || 'refused'); }
        persistStore(ctx, store, cfg, O); return json(res, 200, { ok: true });
      }
      case '/api/history/clear': { user.history = []; saveUser(ctx, user); return json(res, 200, { ok: true }); }
      case '/api/delete-source': { if (!S[body.sourceId]) return deny(res, 400, 'bad-request'); const store = loadStore(ctx); deleteSource(store, body.sourceId); persistStore(ctx, store, cfg, O); session.transient = session.transient.filter(x => x.source !== body.sourceId); retireGenerations(ctx); scheduleBuild(); return json(res, 200, { ok: true }); }
      case '/api/delete-retained': { const store = loadStore(ctx); for (const s of cfg.sources) deleteSource(store, s.id); persistStore(ctx, store, cfg, O); retireGenerations(ctx); scheduleBuild(); return json(res, 200, { ok: true }); }
      case '/api/custom-feed': {
        const u = typeof body.url === 'string' ? body.url.trim() : ''; let ok = false; try { const x = new URL(u); ok = x.protocol === 'https:' && !x.username && !x.password && u.length <= 300; } catch { /* invalid */ }
        if (!ok) return deny(res, 400, 'not-an-https-address');
        if (!user.customFeeds.some(f => f.url === u)) user.customFeeds.push({ url: u, addedAt: new Date(now()).toISOString(), status: 'pending' });
        saveUser(ctx, user); return json(res, 200, { ok: true, status: 'pending-not-fetched' });
      }
      case '/api/stop': json(res, 200, { ok: true }); setTimeout(() => api.stop && api.stop(), 20); return;
      default: return deny(res, 404, 'not-found');
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '').toLowerCase();
      if (!allowedHosts().has(host)) return deny(res, 421, 'bad-host');
      const origin = req.headers.origin; if (origin !== undefined && !allowedOrigins().has(origin)) return deny(res, 403, 'bad-origin');
      const sfs = req.headers['sec-fetch-site']; if (sfs !== undefined && !['same-origin', 'none'].includes(sfs)) return deny(res, 403, 'cross-site');
      if (!['GET', 'HEAD', 'POST'].includes(req.method)) return deny(res, 405, 'method');
      const u = new URL(req.url, `http://${host}`); const path = u.pathname;
      const st = reconcile();
      if (!st.ok) return send(res, 503, shell(null, 'Configuration problem', `<p class="body-s">The permission configuration cannot be used (${esc(st.error)}). Nothing is shown until it is fixed.</p>`));
      if (req.method === 'POST') {
        const t = Buffer.from(String(req.headers['x-obs-token'] || '')), tk = Buffer.from(token);
        if (t.length !== tk.length || !timingSafeEqual(t, tk)) return deny(res, 403, 'token');
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return deny(res, 415, 'content-type');
        const chunks = []; let n = 0;
        for await (const c of req) { n += c.length; if (n > MAX_BODY) return deny(res, 413, 'too-large'); chunks.push(c); }
        let body = {}; try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { return deny(res, 400, 'bad-json'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return deny(res, 400, 'bad-json');
        if (!path.startsWith('/api/')) return deny(res, 404, 'not-found');
        return await api(req, res, path, body, st);
      }
      if (path.startsWith('/api/')) { if (!['/api/state', '/api/bookmarks'].includes(path)) return deny(res, 404, 'not-found'); return await api(req, res, path, {}, st); }
      if (path.startsWith('/go/')) {
        const id = decodeURIComponent(path.slice(4)); const rec = loadStore(ctx).items.find(i => i.id === id); const tr = session.transient.find(x => x.id === id);
        const target = rec ? { url: rec.url, source: rec.source } : tr ? { url: tr.url, source: tr.source } : null;
        const s = target && st.S[target.source]; let ok = false;
        try { const x = new URL(target.url); ok = x.protocol === 'https:' && !!s && ((s.scope && s.scope.linkHosts) || []).includes(x.hostname); } catch { /* invalid */ }
        if (!ok) return send(res, 404, shell(st.generation, 'Not found', '<p class="body-s">That story is no longer available here.</p>'));
        st.user.history.push({ id, source: target.source, at: new Date(now()).toISOString() }); st.user.history = st.user.history.slice(-500); saveUser(ctx, st.user);
        res.writeHead(302, { ...SECURITY, Location: target.url }); return res.end();
      }
      const dyn = ['/live/', '/bookmarks/', '/history/', '/subscriptions/', '/sources/'].includes(path) ? dynamicPage(path, st) : null;
      if (dyn) return send(res, 200, dyn);
      if (!st.generation) return send(res, 503, updatingPage(), 'text/html; charset=utf-8', { 'Retry-After': '3' });
      return serveStatic(res, st.generation, path, req.method === 'HEAD');
    } catch (e) { log(`request error: ${e && e.message}`); if (!res.headersSent) deny(res, 500, 'internal'); else res.end(); }
  });
  api.stop = () => server.close();
  await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, '127.0.0.1', ok); });
  boundPort = server.address().port;
  if (autoStart) (async () => { await doRefresh({ force: false }); })();
  return {
    port: boundPort, url: `http://127.0.0.1:${boundPort}`, token, session,
    refresh: doRefresh, rebuild: scheduleBuild, reconcile,
    idle: async () => { while (session.refreshing || buildPromise) await (buildPromise || new Promise(r => setTimeout(r, 10))); },
    close: () => new Promise(r => { server.closeAllConnections?.(); server.close(() => r()); }),
  };
}
