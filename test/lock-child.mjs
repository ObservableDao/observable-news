// A contender process for the collection-lock tests (not itself a test file). It serves the lock's loopback challenge as a session would, takes the
// lock with deterministic pause points driven by files in a barrier folder, reports the outcome, and releases when told. Usage:
//   node lock-child.mjs <home> <name> <barrier-dir>
import http from 'node:http';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from '../src/personal/app/home.mjs';
import { __acquireCollectionLockForTests, challengeOwner, holdsCollection } from '../src/personal/app/collection-lock.mjs';

const [home, name, dir] = process.argv.slice(2), ctx = openHome(home), instance = `${name}-${process.pid}`;
const waitFor = async f => { while (!existsSync(join(dir, f))) await new Promise(r => setTimeout(r, 20)); };
let mine = null;
const server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ instance, homeId: ctx.homeId, ownerId: u.searchParams.get('ownerId'), holding: holdsCollection(String(u.searchParams.get('ownerId')), ctx.homeId) })); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const hold = process.argv.includes('--decide-and-wait');
try {
  const l = await __acquireCollectionLockForTests(ctx, { instance, port: server.address().port, mode: 'standing', challenge: challengeOwner,
    hooks: { afterDecision: async d => { writeFileSync(join(dir, `${name}-decided.json`), JSON.stringify(d)); if (hold) await waitFor(`${name}-go`); } } });
  mine = l.ownerId;
  writeFileSync(join(dir, `${name}-result.json`), JSON.stringify({ acquired: true, ownerId: l.ownerId, epoch: l.epoch, recovered: l.recovered }));
  if (process.argv.includes('--exit-holding')) process.exit(0);   // ends with the lock held: its process is then gone
  await waitFor(`${name}-release`);
  const r = await l.release();
  writeFileSync(join(dir, `${name}-released.json`), JSON.stringify(r));
} catch (e) { writeFileSync(join(dir, `${name}-result.json`), JSON.stringify({ acquired: false, code: e.code, detail: e.detail })); }
server.close(); process.exit(0);
