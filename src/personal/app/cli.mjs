// Observable Personal: local fictional preview. `npm run personal:<command> [--home DIR] [--port N]`
// Commands: init | refresh | build | start | stop | status | config | clean | demo
// This version collects nothing from the internet: every feed response comes from the fictional fixtures. It never touches the real
// Personal home (%LOCALAPPDATA%\Observable\personal); the preview home is %LOCALAPPDATA%\Observable\personal-preview (or ~/.observable/personal-preview).
import { existsSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { installNetworkGuard } from './guard.mjs';
installNetworkGuard();
const { initPreviewHome, openHome, loadConfig, loadHealth, loadStore, PREVIEW_PACK, PREVIEW_FEEDS } = await import('./home.mjs');
const { previewTransport } = await import('./feeds.mjs');
const { refresh } = await import('./refresh.mjs');
const { buildGeneration, currentGeneration } = await import('./build.mjs');
const { startServer } = await import('./server.mjs');

const args = process.argv.slice(2), cmd = args[0] || 'help';
const flag = n => { const i = args.indexOf('--' + n); return i > 0 ? args[i + 1] : null; };
const base = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Observable') : join(homedir(), '.observable');
const home = resolve(flag('home') || join(base, 'personal-preview'));
const port = Number(flag('port') || 4399);
const pid = join(home, 'state', 'server.pid');
const transport = () => previewTransport(JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')), JSON.parse(readFileSync(PREVIEW_FEEDS, 'utf8')), Date.now());
const open = () => { if (!existsSync(join(home, 'config'))) throw new Error(`no preview home at ${home}; run: npm run personal:init`); return openHome(home); };
const say = s => console.log(s);

switch (cmd) {
  case 'init': { if (existsSync(join(home, 'config'))) { say(`Preview home already exists: ${home}`); break; } initPreviewHome(home, { harness: !!process.env.CI }); say(`Fictional preview home created: ${home}`); break; }
  case 'config': { const c = loadConfig(open()); say(c.sources.map(s => `${s.id}\t${s.name}`).join('\n')); break; }
  case 'refresh': { const r = await refresh(open(), { transport: transport(), force: true }); say(JSON.stringify({ transient: r.transient.length, sources: r.sources }, null, 1)); break; }
  case 'build': { const r = await buildGeneration(open()); say(`Built ${r.id} (${r.itemCount} stories)`); break; }
  case 'status': { const ctx = open(); say(JSON.stringify({ home, generation: (currentGeneration(ctx) || {}).id || null, items: loadStore(ctx).items.length, lastSuccessfulRefresh: loadHealth(ctx).lastSuccessfulRefresh }, null, 1)); break; }
  case 'start': case 'demo': {
    if (cmd === 'demo' && !existsSync(join(home, 'config'))) initPreviewHome(home, { harness: !!process.env.CI });
    const ctx = open(); const s = await startServer(ctx, { port, transport: transport(), log: m => console.error(m) });
    writeFileSync(pid, String(process.pid) + '\n');
    say(`Observable Personal (fictional preview) is running.\nOpen: ${s.url}/\nStop: Ctrl+C here, or  npm run personal:stop`);
    const down = async () => { try { rmSync(pid, { force: true }); } catch {} await s.close(); process.exit(0); };
    process.on('SIGINT', down); process.on('SIGTERM', down);
    break;
  }
  case 'stop': { if (!existsSync(pid)) { say('Not running.'); break; } const p = Number(readFileSync(pid, 'utf8')); try { process.kill(p, 'SIGTERM'); say(`Stopped ${p}.`); } catch { say('Process was not running.'); } rmSync(pid, { force: true }); break; }
  case 'clean': { const open0 = existsSync(join(home, 'config')); if (!open0) { say('Nothing to remove.'); break; } const ctx = open(); if (!ctx.fictionalPreview) throw new Error('not a preview home; refusing to delete'); rmSync(home, { recursive: true, force: true }); say(`Removed ${home}`); break; }
  default: say('Commands: init | refresh | build | start | stop | status | config | clean | demo   (options: --home DIR --port N)');
}
