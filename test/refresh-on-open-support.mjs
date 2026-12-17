// Refresh on open (15 December 2026), shared by its tests (not itself a test file): `start` at the command line with the run entries' offline seams,
// so the session, its one opening Refresh and every gate run against in-process fictional servers. Fictional sources and temporary homes only.
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { main } from '../src/personal/app/cli-real.mjs';
import { __startRealSessionForTests } from '../src/personal/app/real-session.mjs';
import { __runStandingForTests } from '../src/personal/app/real-run.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { fakeRunner } from './standing-refresh-support.mjs';

// The session `start` opens, on the offline seams. `runner` null: the ACTUAL site builder (Astro and Pagefind), as the real-build tests use.
// `now`: the server's clock (the frame and the attempt record); the run keeps its own wall clock, which moves with the spacing waits.
export function sessionFactory(net, { runner = fakeRunner(), now = null } = {}) {
  let c = null; const clock = () => (c === null ? (c = Date.now() + 1000) : c);
  return (ctx, o) => __startRealSessionForTests(ctx, {
    ...o,
    ...(o.mode === 'standing'
      ? { standingEntry: (x, { pressedAt, ...r }) => __runStandingForTests(x, { ...r, now: clock, mono: () => performance.now(), pressedAtMono: pressedAt, transportFactory: a => createTransportCore({ ...a, fetchImpl: net.fetchImpl, sleep: async ms => { clock(); c += ms; } }) }) }
      : { runEntry: () => { throw new Error('no trial run in these tests'); } }),
    ...(runner ? { runner } : {}), ...(now ? { now } : {}), log: () => {},
  });
}

// `npm run personal:real -- start [args]` on a harness home. Returns { s, down, opening, text }: `opening` settles with the opening Refresh's result.
export async function startCli(h, net, args = [], factoryOptions = {}) {
  const lines = [];
  const r = await main(['start', '--home', h.home, '--port', '0', ...args], { env: {}, out: x => lines.push(x), harness: true, startSession: sessionFactory(net, factoryOptions), onSession: (s, down, opening) => ({ s, down, opening }) });
  return { ...r, lines, get text() { return lines.join('\n'); } };
}

export const req = (s, path, { method = 'GET', body, token = true, headers = {} } = {}) => new Promise((ok, bad) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const q = http.request({ host: '127.0.0.1', port: s.port, method, path, headers: { host: `127.0.0.1:${s.port}`, ...(method === 'POST' ? { origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(token ? { 'x-obs-token': s.token } : {}) } : {}), ...headers } }, m => { let b = ''; m.on('data', d => b += d); m.on('end', () => ok({ status: m.statusCode, text: b, headers: m.headers })); });
  q.on('error', bad); if (data) q.write(data); q.end();
});
export const until = async (f, ms = 20_000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 20)); } };
