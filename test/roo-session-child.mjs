// A standing session started at the command line in its own process, with Refresh on open on (not itself a test file): the stop and kill cases of
// RO-13. Its fictional network answers the robots.txt at once and holds the first feed open, so the opening Refresh is collecting when the parent
// stops or kills this process. Usage: node roo-session-child.mjs <home> <barrier-dir>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from '../src/personal/app/home.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { fictionalNetwork } from './standing-refresh-support.mjs';
import { startCli } from './refresh-on-open-support.mjs';

installNetworkGuard();
const [home, dir] = process.argv.slice(2);
const net = fictionalNetwork(url => (/\/feed\.xml$/.test(url) ? { stall: true, latencyMs: 50 } : {}));
const st = await startCli({ home, ctx: openHome(home) }, net);
writeFileSync(join(dir, 'started.json'), JSON.stringify({ pid: process.pid, port: st.s.port, text: st.text }));
const seen = setInterval(() => { if (net.log.some(e => /\/feed\.xml$/.test(e.path))) { clearInterval(seen); writeFileSync(join(dir, 'requested.json'), JSON.stringify(net.log.map(e => e.path))); } }, 20);
const r = await st.opening;   // settles when the session is stopped (the stop case); the kill case never gets here
writeFileSync(join(dir, 'opening.json'), JSON.stringify({ status: r.status, attempt: r.attempt || null, aborted: net.log.filter(e => e.aborted).map(e => e.path) }));
process.exit(0);
