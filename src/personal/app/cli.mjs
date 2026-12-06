// Observable Personal: local fictional preview. `npm run personal:<command> [--home DIR] [--port N]`
// Commands: init | refresh | build | start | stop | status | config | clean | demo
// This version collects nothing from the internet: every feed response comes from the fictional fixtures. Every command works only on a home
// marked as a fictional preview; the real Personal home (%LOCALAPPDATA%\Observable\personal) is refused. The preview home is
// %LOCALAPPDATA%\Observable\personal-preview (or ~/.observable/personal-preview). `stop` never signals a process: it asks the recorded server,
// by its own port and private token, to shut itself down.
import { existsSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import http from 'node:http';
import { installNetworkGuard } from './guard.mjs';
installNetworkGuard();
const { initPreviewHome, openHome, loadConfig, loadHealth, loadStore, PREVIEW_PACK, PREVIEW_FEEDS } = await import('./home.mjs');
const { previewTransport } = await import('./feeds.mjs');
const { refresh } = await import('./refresh.mjs');
const { buildGeneration, currentGeneration, stopBuildChildren } = await import('./build.mjs');
const { startServer } = await import('./server.mjs');

const args = process.argv.slice(2), cmd = args[0] || 'help';
const flag = n => { const i = args.indexOf('--' + n); return i > 0 ? args[i + 1] : null; };
const base = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Observable') : join(homedir(), '.observable');
const home = resolve(flag('home') || join(base, 'personal-preview'));
const port = Number(flag('port') || 4399);
const record = join(home, 'state', 'server.json');
const transport = () => previewTransport(JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8')), Date.now());
const say = s => console.log(s);
const fail = s => { console.error(s); process.exitCode = 1; };

// Every home goes through ProductContext, and only a home marked as a fictional preview is ever used.
function open() {
  if (!existsSync(join(home, 'config'))) throw new Error(`no preview home at ${home}; run: npm run personal:init`);
  const ctx = openHome(home);
  if (!ctx.fictionalPreview) throw new Error(`${home} is not a fictional preview home. These commands only work on a preview home and refuse a real Personal home.`);
  return ctx;
}
const readRecord = () => { try { const r = JSON.parse(readFileSync(record, 'utf8')); return r && Number.isInteger(r.port) && typeof r.token === 'string' && typeof r.instance === 'string' ? r : null; } catch { return null; } };
function call(rec, method, path, withToken) {
  return new Promise(res => {
    const r = http.request({ host: '127.0.0.1', port: rec.port, method, path, timeout: 2000, headers: { host: `127.0.0.1:${rec.port}`, ...(withToken ? { 'content-type': 'application/json', 'x-obs-token': rec.token } : {}) } }, m => { const c = []; m.on('data', d => c.push(d)); m.on('end', () => { try { res({ status: m.statusCode, json: JSON.parse(Buffer.concat(c).toString('utf8')) }); } catch { res({ status: m.statusCode, json: null }); } }); });
    r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); });
    if (withToken) r.write('{}'); r.end();
  });
}
// Is the recorded server alive, and is it the same instance that wrote the record? A recycled port or a different program never matches.
const active = async rec => { if (!rec) return false; const r = await call(rec, 'GET', '/api/state', false); return !!(r && r.status === 200 && r.json && r.json.instance === rec.instance); };

try {
  switch (cmd) {
    case 'init': { if (existsSync(join(home, 'config'))) { open(); say(`Preview home already exists: ${home}`); break; } initPreviewHome(home, { harness: !!process.env.CI }); say(`Fictional preview home created: ${home}`); break; }
    case 'config': { const c = loadConfig(open()); say(c.sources.map(s => `${s.id}\t${s.name}`).join('\n')); break; }
    case 'refresh': { const r = await refresh(open(), { transport: transport() }); say(JSON.stringify({ transient: r.transient.length, sources: r.sources }, null, 1)); break; }
    case 'build': { const r = await buildGeneration(open()); say(r.superseded ? 'Permissions changed during the build; nothing was published. Run it again.' : `Built ${r.id} (${r.itemCount} stories)`); break; }
    case 'status': { const ctx = open(); say(JSON.stringify({ home, running: await active(readRecord()), generation: (currentGeneration(ctx) || {}).id || null, items: loadStore(ctx).items.length, lastSuccessfulRefresh: loadHealth(ctx).lastSuccessfulRefresh }, null, 1)); break; }
    case 'start': case 'demo': {
      if (cmd === 'demo' && !existsSync(join(home, 'config'))) initPreviewHome(home, { harness: !!process.env.CI });
      const ctx = open();
      const old = readRecord();
      if (await active(old)) { say(`Observable Personal is already running: http://127.0.0.1:${old.port}/\nStop it with:  npm run personal:stop`); break; }
      rmSync(record, { force: true });   // a record that no server answers for is stale
      let down;
      const s = await startServer(ctx, { port, transport: transport(), log: m => console.error(m), onStop: () => down() }).catch(e => { if (e && e.code === 'EADDRINUSE') throw new Error(`port ${port} is in use by another program. Choose another with:  npm run personal:demo -- --port 4400`); throw e; });
      mkdirSync(dirname(record), { recursive: true });
      writeFileSync(record, JSON.stringify({ port: s.port, token: s.token, instance: s.instance, home, startedAt: new Date().toISOString() }), { mode: 0o600 });
      say(`Observable Personal (fictional preview) is running.\nOpen: ${s.url}/\nStop: Ctrl+C here, or  npm run personal:stop`);
      down = async () => { try { rmSync(record, { force: true }); } catch { /* ignore */ } stopBuildChildren(); await s.close(); process.exit(0); };
      process.on('SIGINT', down); process.on('SIGTERM', down);
      break;
    }
    case 'stop': {
      open();
      const rec = readRecord(); if (!rec) { say('Not running.'); rmSync(record, { force: true }); break; }
      if (!(await active(rec))) { rmSync(record, { force: true }); say('Not running (the old record was removed). No process was touched.'); break; }
      const r = await call(rec, 'POST', '/api/stop', true);
      say(r && r.status === 200 ? 'Stopping Observable Personal.' : 'The preview did not accept the stop request. Close its window or press Ctrl+C there.');
      break;
    }
    case 'clean': {
      if (!existsSync(home)) { say('Nothing to remove.'); break; }
      const ctx = openHome(home);   // refuses a folder that is not a Personal home
      if (!ctx.fictionalPreview) throw new Error(`${home} is not a fictional preview home. These commands only work on a preview home and refuse a real Personal home.`);
      if (await active(readRecord())) { fail('The preview is running. Stop it first:  npm run personal:stop'); break; }
      rmSync(home, { recursive: true, force: true }); say(`Removed ${home}`); break;
    }
    default: say('Commands: init | refresh | build | start | stop | status | config | clean | demo   (options: --home DIR --port N)');
  }
} catch (e) { fail(e.message); }
