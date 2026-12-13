// A child process for the interruption tests (not itself a test file). It runs one collection against a local fictional publisher on loopback and
// is killed by the parent while a request is in flight, as a crash or a forced close would end it. Usage:
//   node crash-child.mjs trial <home> <port> [hold-lock]        the single-use trial entry's own logic (the offline seam), real clock and spacing
//   node crash-child.mjs standing <home> <port> [hold-lock]      the standing Refresh (the offline seam), real clock; with hold-lock it first takes
//                                                                the collection lock, as a session would, and never releases it (it is killed)
import http from 'node:http';
import { openHome, readJson } from '../src/personal/app/home.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import * as run from '../src/personal/app/real-run.mjs';

const [mode, home, port, extra] = process.argv.slice(2);
const connect = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const q = http.request({ host: '127.0.0.1', port: Number(port), path: u.pathname + u.search, method: 'GET', headers: { ...headers, host: u.host }, agent: false, signal }, res => resolve({ status: res.statusCode, headers: { get: k => { const v = res.headers[k.toLowerCase()]; return v === undefined ? null : String(v); } }, body: res }));
  q.on('error', reject); q.end();
});
const ctx = openHome(home);
if (extra === 'hold-lock') {   // as a session would: the collection lock first, never released here (the process is killed)
  const { acquireCollectionLock } = await import('../src/personal/app/collection-lock.mjs');
  await acquireCollectionLock(ctx, { instance: 'c'.repeat(16), port: 1, mode });
}
if (mode === 'trial') {
  const saved = readJson(ctx, 'state/trial-plan.json', null);
  await run.__executeWithTransportFactory(ctx, { plan: saved.plan, nonce: saved.nonce, now: () => Date.now() }, a => createTransportCore({ ...a, fetchImpl: connect }));
} else if (mode === 'standing') {
  await run.__runStandingForTests(ctx, { transportFactory: a => createTransportCore({ ...a, fetchImpl: connect }) });
}
process.stdout.write('finished\n');
