// A contender process for the rapid-turnover test (not itself a test file): takes and releases the collection lock `rounds` times as fast as it
// can, and while it holds the lock checks that no other contender believes it holds it too (a marker file per holder in the shared folder).
//   node lock-loop-child.mjs <home> <name> <shared-dir> <rounds>
import http from 'node:http';
import { writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from '../src/personal/app/home.mjs';
import { acquireCollectionLock, holdsCollection } from '../src/personal/app/collection-lock.mjs';

const [home, name, dir, roundsText] = process.argv.slice(2), ctx = openHome(home), instance = `${name}-${process.pid}`, rounds = Number(roundsText);
let mine = null;
const server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'), id = u.searchParams.get('ownerId'); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ instance, homeId: ctx.homeId, ownerId: id, holding: holdsCollection(String(id), ctx.homeId) })); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
let got = 0, busy = 0, overlaps = 0;
while (got < rounds) {
  let l; try { l = await acquireCollectionLock(ctx, { instance, port: server.address().port, mode: 'standing' }); } catch (e) { if (e.code === 'busy') { busy++; await new Promise(r => setTimeout(r, 1 + Math.floor(Math.random() * 5))); continue; } throw e; }
  mine = l.ownerId; got++;
  writeFileSync(join(dir, `holding-${name}`), String(l.epoch));
  if (readdirSync(dir).filter(f => f.startsWith('holding-')).length !== 1) overlaps++;
  await new Promise(r => setTimeout(r, Math.floor(Math.random() * 3)));
  rmSync(join(dir, `holding-${name}`), { force: true });
  await l.release(); mine = null;
}
writeFileSync(join(dir, `${name}-done.json`), JSON.stringify({ got, busy, overlaps }));
server.close(); process.exit(0);
